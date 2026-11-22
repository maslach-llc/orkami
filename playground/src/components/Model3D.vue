<script setup lang="ts">
// A model folded in steps (D19) drawn by the WebGL driver: the stage's model, lit and shadowed,
// with the same handle as the Vue adapter's <FoldModel> (s, play(to), set(s)) so the Models page
// drives either. three.js loads on mount. Used for a model the CSS driver refuses (the crane).
// `print` prints a picture across the fronts (D17), joining into it at the flat sheet.
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { ImagePrint, Model } from 'orkami'

const props = withDefaults(defineProps<{ model: Model; pace?: number; at?: number; print?: ImagePrint }>(), { pace: 1, at: 0, print: undefined })
const canvas = ref<HTMLCanvasElement | null>(null)
const failed = ref('')
const s = ref(props.at)
const playing = ref(false)
let sm: { s: number; playing: boolean; set(s: number): void; play(from?: number, to?: number): Promise<void>; destroy(): void } | undefined
let disposeStage = () => {}
let raf = 0

const track = () => { if (sm) { s.value = sm.s; playing.value = sm.playing } raf = requestAnimationFrame(track) }

async function build(at: number) {
  sm?.destroy()
  disposeStage()
  try {
    const three = await import('orkami/three')
    const m = props.model
    const W = m.sheet.width, H = m.sheet.height
    const bleed: [number, number] = [W * 0.6, H * 0.6]
    const stage = three.stage(canvas.value!, { width: W, height: H, bleed })
    stage.resize(W + 2 * bleed[0], H + 2 * bleed[1])
    sm = stage.model(m, { at, pace: props.pace, ...(props.print ? { print: props.print } : {}) })
    void sm.handle.ready.then(() => stage.render())
    disposeStage = () => stage.dispose()
    s.value = sm.s
  } catch (e) {
    failed.value = e instanceof Error ? e.message : String(e)
  }
}

/** Plays from where the paper is to `to` (the model's end by default); resolves on arrival. */
async function play(to?: number) {
  if (!sm) return
  await sm.play(sm.s, to ?? props.model.steps.length)
  s.value = sm.s
}
function set(v: number) { sm?.set(v); if (sm) s.value = sm.s }

onMounted(() => { void build(props.at); raf = requestAnimationFrame(track) })
onBeforeUnmount(() => { cancelAnimationFrame(raf); sm?.destroy(); disposeStage() })
watch(() => [props.model, props.pace, props.print] as const, () => void build(s.value))

defineExpose({ s, playing, play, set })
</script>

<template>
  <div class="model3d">
    <canvas ref="canvas" />
    <p v-if="failed" class="pg-muted">WebGL unavailable: {{ failed }}</p>
  </div>
</template>

<style>
.model3d canvas { display: block; max-width: 100%; height: auto; }
</style>
