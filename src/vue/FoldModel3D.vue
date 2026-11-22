<script setup lang="ts">
// <FoldModel3D :model="craneUrl" :print="{ image }" />: a model folded in steps (D19) on the
// WebGL driver, built like <Unfold3D>. By default it plays from the finished model (s = steps)
// to the flat sheet (s = 0): the creature unfolds into a square, and with a `print` the square
// lands as the picture (D17: each face carries its part of it, so the faces join with no seam).
// three.js and the model are loaded on the first play, the tones resolved at the box, and once
// the paper lands flat the canvas fades out over the flat fallback (the picture placed as the
// paper lands it, else plain paper in the style's lit tone) and the WebGL context is freed, so a
// page with several of them holds a context only while one plays (D24). Reduced motion, no WebGL
// and no JavaScript all show the flat fallback. Emits `done` on arrival.
//
// `model` is a baked model (`orkami/models/<name>.json`, as parsed JSON or a URL to fetch, read
// by `loadModel` in milliseconds), a `Model`, or a library model's name (folded in the page:
// seconds for the crane, so bake it instead). The model's view steps (turn over, rotate) are not
// applied: the paper is drawn as it lies.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { loadModel, type BakedModel } from '../core/load.ts'
import type { Model } from '../core/model.ts'
import { models, type NamedModel } from '../core/models/index.ts'
import type { ImagePrint } from '../core/print.ts'
import { style as makeStyle, type Style, type StyleOverrides } from '../core/style.ts'
import type { Palette, PaintFn } from '../three/scene.ts'

const props = withDefaults(defineProps<{
  model: Model | BakedModel | NamedModel | string
  /** A picture printed across the fronts, in sheet coordinates. */
  print?: ImagePrint
  /** The s the play starts at; the finished model (the step count) by default. */
  from?: number
  /** The s the play ends at; the flat sheet (0) by default. */
  to?: number
  /** ms the whole play takes, linear in s; by default each step takes its own duration times `pace`. */
  duration?: number
  /** A multiplier on every step's duration when `duration` is not given. */
  pace?: number
  /** ms before an autoplay starts, so the page can settle first. */
  delay?: number
  /** Plays on mount; false shows the flat fallback until `play()`. */
  autoplay?: boolean
  /** Shows the flat fallback with no motion; `play()` still plays. */
  still?: boolean
  palette?: Palette | PaintFn
  style?: Style | StyleOverrides
  /** Accessible name; empty hides it from assistive tech. */
  label?: string
}>(), { print: undefined, from: undefined, to: 0, duration: undefined, pace: 1, delay: 200, autoplay: true, still: false, palette: undefined, style: undefined, label: '' })

const emit = defineEmits<{ done: [] }>()

/** The printed picture as the flat fallback: placed as the paper lands it (`printRect`'s fit and position). */
const printStyle = computed(() => {
  const p = props.print
  if (!p) return undefined
  const [x, y] = p.position ?? [0.5, 0.5]
  return { objectFit: p.fit ?? 'cover', objectPosition: `${x * 100}% ${y * 100}%` }
})
/** Plain paper as the flat fallback without a picture: the style's lit tone. */
const paperStyle = computed(() => {
  const t = makeStyle(props.style as StyleOverrides | undefined).tones.lit[0]
  return { background: `linear-gradient(${t.top}, ${t.bottom})` }
})

const box = ref<HTMLElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const playing = ref(false)
const landing = ref(false)
/** The flat fallback is showing (landed flat, or never played). */
const open = ref(!props.autoplay)
const frame = ref<{ left: number; top: number; width: number; height: number } | null>(null)
const canvasStyle = computed(() => frame.value && {
  left: `${frame.value.left}px`, top: `${frame.value.top}px`, width: `${frame.value.width}px`, height: `${frame.value.height}px`,
})
// Without JavaScript nothing plays: the flat fallback is forced visible
const noscript = '<style>.ori-3d .ori-3d-flat{visibility:visible!important}</style>'

type Three = typeof import('../three/index.ts')
let three: Three | undefined
const scene = shallowRef<{ stage: ReturnType<Three['stage']>; sm: ReturnType<ReturnType<Three['stage']>['model']> } | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined
/** Each play's number: a later play, show or unmount makes an earlier one stop where it is. */
let run = 0

const isNamed = (m: unknown): m is NamedModel => typeof m === 'string' && Object.prototype.hasOwnProperty.call(models, m)
let loaded: { source: unknown; model: Model } | undefined

/** The model, read once per `model` prop: a baked file loaded, a URL fetched and loaded, a name folded. */
async function resolveModel(): Promise<Model> {
  const src = props.model
  if (loaded?.source === src) return loaded.model
  let m: Model
  if (isNamed(src)) m = models[src]()
  else if (typeof src === 'string') {
    const res = await fetch(src)
    if (!res.ok) throw new Error(`FoldModel3D: ${src} answered ${res.status}`)
    m = loadModel(await res.text())
  } else if ((src as BakedModel).orkami === 'model') m = loadModel(src)
  else m = src as Model
  loaded = { source: src, model: m }
  return m
}

function teardown() {
  scene.value?.sm.destroy()
  scene.value?.stage.dispose()
  scene.value = null
}

/** Shows the flat fallback with no motion. */
function show() {
  run++
  clearTimeout(timer)
  teardown()
  playing.value = false
  landing.value = false
  open.value = true
}

/** Plays from `from` to `to` (the props' by default: the finished model to the flat sheet); resolves on arrival. Falls back to the flat sheet when WebGL or the model is not available. */
async function play(from?: number, to?: number): Promise<void> {
  const mine = ++run
  clearTimeout(timer)
  teardown()
  landing.value = false
  open.value = false
  const el = box.value
  if (!el) return
  let m: Model
  try {
    three ??= await import('../three/index.ts')
    m = await resolveModel()
  } catch (e) { console.error(e); if (mine === run) show(); return }
  if (mine !== run) return
  const n = m.steps.length
  const a = Math.min(n, Math.max(0, from ?? props.from ?? n)), b = Math.min(n, Math.max(0, to ?? props.to))
  // The tones as the page computes them here: a host's tokens (var(), color-mix()) become numbers
  let style: Style, palette: Palette | PaintFn | undefined
  try {
    style = three.resolveStyle(props.style, el)
    palette = props.palette && typeof props.palette !== 'function' ? three.resolvePalette(props.palette, el) : props.palette
  } catch (e) { console.error(e); show(); return }
  const W = m.sheet.width, H = m.sheet.height
  const scale = el.clientWidth / W || 1
  const [bx, by] = three.bleedForModel(m, { style })
  frame.value = { left: -bx * scale, top: -by * scale, width: (W + 2 * bx) * scale, height: (H + 2 * by) * scale }
  playing.value = true
  await nextTick()
  if (!canvas.value || mine !== run) return
  try {
    const stage = three.stage(canvas.value, { width: W, height: H, bleed: [bx, by], style })
    const sm = stage.model(m, { style, palette, at: a, pace: props.pace, ...(props.print ? { print: props.print } : {}) })
    // The drawing buffer at the canvas's rendered size, as <Unfold3D>
    const shown = canvas.value.getBoundingClientRect()
    stage.resize(shown.width || frame.value.width, shown.height || frame.value.height)
    scene.value = { stage, sm }
  } catch (e) { console.error(e); show(); return }
  const { stage, sm } = scene.value
  // The picture loaded before the paper moves; one that fails is reported and the flat fallback shown
  try { await sm.handle.ready } catch (e) { console.error('FoldModel3D: the print did not load', e); show(); return }
  if (mine !== run) return
  stage.render()
  await sm.play(a, b, props.duration)
  if (mine !== run) return
  emit('done')
  if (b !== 0) return
  // Landed flat: the flat fallback takes over under a short cross-fade, and the canvas goes
  open.value = true
  landing.value = true
  timer = setTimeout(() => { if (mine !== run) return; teardown(); playing.value = false; landing.value = false }, 320)
}

onMounted(() => {
  if (props.still) { open.value = true; return }
  if (!props.autoplay) return
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { open.value = true; return }
  timer = setTimeout(() => { void play() }, props.delay)
})
onBeforeUnmount(() => { run++; clearTimeout(timer); teardown() })

defineExpose({ play, show, playing, open })
</script>

<template>
  <div
    ref="box"
    class="ori-3d ori-3d-model"
    :class="{ playing, landing }"
    :role="label ? 'img' : undefined"
    :aria-label="label || undefined"
    :aria-hidden="label ? undefined : 'true'"
  >
    <div class="ori-3d-flat" :class="{ hidden: !open }">
      <slot name="flat">
        <img v-if="print" class="ori-3d-print" :src="print.image" alt="" :style="printStyle">
        <div v-else class="ori-3d-paper" :style="paperStyle" />
      </slot>
    </div>
    <canvas v-if="playing" ref="canvas" class="ori-3d-scene" aria-hidden="true" :style="canvasStyle" />
    <noscript v-html="noscript" />
  </div>
</template>

<style>
.ori-3d { position: relative; }
.ori-3d-flat.hidden { visibility: hidden; }
/* A library model is folded from a square: the box is one unless the page sizes it */
.ori-3d-model { aspect-ratio: 1 / 1; }
.ori-3d-model .ori-3d-flat { width: 100%; height: 100%; }
.ori-3d-print, .ori-3d-paper { display: block; width: 100%; height: 100%; }
.ori-3d-scene { position: absolute; pointer-events: none; }
.ori-3d.landing .ori-3d-scene { opacity: 0; transition: opacity .3s ease; }
</style>
