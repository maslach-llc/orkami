<script setup lang="ts">
// A model folded in steps (D19) under a step scrubber: s = 0 is the flat sheet, k the end of
// step k. The step list (each step's name and caption) plays to a step from wherever the paper is
// (backwards is the unfold); "fold up" plays from the flat sheet to the finished model and
// "unfold" from the model back to a flat sheet; the slow toggle stretches every step four times.
// The crease pattern beside it shows the creases made so far with the layer order of the nearest
// rest state. The CSS driver draws a model through the Vue adapter's <FoldModel>; one it refuses
// (`cssModelRefusal`: the crane) is drawn by the WebGL driver only, and the page says why. A view
// step (turn over, rotate) turns the stage as the visitor's view (`viewAt`). The print switch
// prints the sample picture across the fronts on either driver (doc 15), so the flat sheet is the
// whole picture. Below, "unfold into the picture" plays the library's <FoldModel3D> on the swan,
// the crane and the fox face all at once, each from the finished model to the flat picture, its
// canvas freed at the landing.
import { computed, ref, shallowRef, watch } from 'vue'
import { creasesMade, keyAt, keyFold, models, modelAngles, viewAt, captionAt, type Model, type NamedModel } from 'orkami'
import { cssModelRefusal } from 'orkami/css'
import { FoldModel, FoldModel3D } from 'orkami/vue'
import CreasePattern from '../components/CreasePattern.vue'
import Model3D from '../components/Model3D.vue'
import { deg } from '../shared'

const NAMES = Object.keys(models) as NamedModel[]
const query = location.hash.split('?')[1] ?? ''
const initial = query.match(/model=(\w+)/)?.[1] as NamedModel | undefined
// Opened from the Library page (#models?model=swan&play=1): fold it up from the flat sheet once built
let autoplay = /(^|&)play=1(&|$)/.test(query)
const name = ref<NamedModel>(initial && NAMES.includes(initial) ? initial : 'preliminaryKite')
const SIZE = 240
const slow = ref(false)
const building = ref(false)
const built = shallowRef<Model>(models.preliminaryKite(SIZE))
// Compiling a script model replays the solver for every step (seconds for the crane): let the
// page paint "building" first
watch(name, (v) => {
  building.value = true
  setTimeout(() => { built.value = models[v](SIZE); building.value = false }, 30)
}, { immediate: true })
const n = computed(() => built.value.steps.length)
const refusal = computed(() => cssModelRefusal(built.value))
const want = ref<'css' | 'webgl'>('css')
const driver = computed(() => refusal.value ? 'webgl' : want.value)
const printOn = ref(false)
const SAMPLE = { image: `${import.meta.env.BASE_URL}sample/print.svg` }
const print = computed(() => printOn.value ? SAMPLE : undefined)

// Three models at once on <FoldModel3D>, unfolding to the picture (doc 15)
const TRIO = ['swan', 'crane', 'foxFace'] as const
const trio = shallowRef<Model[] | null>(null)
const trioBuilding = ref(false)
const trioRun = ref(0)
const trioDone = ref(0)
const playTrio = () => {
  trioDone.value = 0
  if (trio.value) { trioRun.value++; return }
  trioBuilding.value = true
  setTimeout(() => { trio.value = TRIO.map(t => models[t](SIZE)); trioBuilding.value = false; trioRun.value++ }, 30)
}

type Player = { s: number; playing?: boolean; play: (to?: number) => Promise<void>; set: (s: number) => void }
const fm = ref<Player | null>(null)
const s = computed(() => fm.value?.s ?? 0)
const scrub = ref(0)
const onScrub = () => fm.value?.set(scrub.value)
const playTo = async (k: number) => { await fm.value?.play(k); scrub.value = fm.value?.s ?? k }
const foldUp = async () => { fm.value?.set(0); await playTo(n.value) }
watch(fm, (v) => { if (v && autoplay) { autoplay = false; void foldUp() } }, { flush: 'post' })
const unfold = async () => { fm.value?.set(n.value); await playTo(0) }

const key = computed(() => keyAt(built.value, s.value))
const made = computed(() => creasesMade(built.value, Math.ceil(s.value - 1e-9)))
/** The pattern as it stands: the creases made so far, each with the assignment it has at the nearest rest state. */
const pattern = computed(() => {
  const f = keyFold(built.value, key.value)
  return { ...f, creases: f.creases.filter(c => made.value.has(c.id)) }
})
const angles = computed(() => {
  const a = modelAngles(built.value, s.value)
  return built.value.creases.map(c => ({ id: c.id, closing: !!c.closing, angle: a[c.id], layer: built.value.stacks[key.value]!.step[c.id] }))
})
const view = computed(() => viewAt(built.value, s.value))
/** The visitor's view: turned on the page counterclockwise as seen, turned over about the page's vertical. */
const turn = computed(() => `rotateY(${view.value.turn}deg) rotate(${-view.value.rotate}deg)`)
const caption = computed(() => captionAt(built.value, s.value))
</script>

<template>
  <section>
    <h1>Models</h1>
    <p class="pg-muted">A model is one crease pattern and a list of steps; each step starts where the last one stopped. Scrub s from the flat sheet (0) to the finished model, or pick a step to play to it (backwards is the unfold).</p>
    <div class="pg-row mod-controls">
      <label>model <select v-model="name"><option v-for="m in NAMES" :key="m" :value="m">{{ m }}</option></select></label>
      <label>driver
        <select v-model="want" :disabled="!!refusal"><option value="css">CSS</option><option value="webgl">WebGL</option></select>
      </label>
      <label>s <input v-model.number="scrub" type="range" min="0" :max="n" step="0.001" @input="onScrub"> <code>{{ s.toFixed(3) }}</code></label>
      <button type="button" :aria-pressed="slow" @click="slow = !slow">slow</button>
      <button type="button" :aria-pressed="printOn" @click="printOn = !printOn">print</button>
      <button type="button" @click="foldUp">fold up</button>
      <button type="button" @click="unfold">unfold</button>
    </div>
    <p v-if="refusal" class="pg-muted mod-note">WebGL only: {{ refusal }}.</p>
    <p v-if="building" class="pg-muted">building {{ name }}…</p>
    <div v-else class="mod-body">
      <div class="mod-stage">
        <div class="mod-view" :style="{ transform: turn }">
          <FoldModel v-if="driver === 'css'" ref="fm" :key="`css-${name}-${printOn}`" :model="built" :size="SIZE" :pace="slow ? 4 : 1" :print="print" class="pg-card" />
          <Model3D v-else ref="fm" :key="`gl-${name}-${printOn}`" :model="built" :pace="slow ? 4 : 1" :print="print" />
        </div>
        <p class="mod-caption">{{ caption }}</p>
      </div>
      <div class="mod-side">
        <ol class="mod-steps" start="0">
          <li><button type="button" :aria-current="key === 0 ? 'step' : undefined" @click="playTo(0)">the flat sheet</button></li>
          <li v-for="(st, i) in built.steps" :key="i">
            <button type="button" :aria-current="key === i + 1 ? 'step' : undefined" @click="playTo(i + 1)">{{ st.name }}</button>
            <span class="pg-muted">{{ Math.round(st.duration) }} ms</span>
            <div v-if="st.caption" class="pg-muted mod-step-caption">{{ st.caption }}</div>
          </li>
        </ol>
        <CreasePattern :fold="pattern" :width="160" />
        <table class="mod-angles">
          <thead><tr><th>crease</th><th>angle</th><th>layer step</th></tr></thead>
          <tbody>
            <tr v-for="a in angles" :key="a.id"><td><code>{{ a.id }}</code>{{ a.closing ? ' (closing)' : '' }}</td><td><code>{{ deg(a.angle ?? 0) }}°</code></td><td><code>{{ a.layer ?? '' }}</code></td></tr>
          </tbody>
        </table>
      </div>
    </div>
    <h2>Unfold into the picture</h2>
    <p class="pg-muted">The swan, the crane and the fox face on <code>&lt;FoldModel3D&gt;</code> with the sample picture printed on them, all three at once: each plays from the finished model to the flat sheet, which lands as the picture with no seam; then the canvas fades out over the flat picture and is removed. Under reduced motion they show the flat picture.</p>
    <div class="pg-row mod-controls">
      <button type="button" :disabled="trioBuilding" @click="playTrio">{{ trio ? 'play again' : 'build and play' }}</button>
      <span v-if="trioBuilding" class="pg-muted">building the swan, the crane and the fox face…</span>
      <span v-else-if="trio" class="pg-muted">landed: {{ trioDone }} of 3</span>
    </div>
    <div v-if="trio" class="mod-trio">
      <FoldModel3D v-for="(m, i) in trio" :key="`${TRIO[i]}-${trioRun}`" :model="m" :print="SAMPLE" :pace="slow ? 4 : 1" :delay="0" :label="`${TRIO[i]} unfolding into the picture`" class="mod-trio-item" @done="trioDone++" />
    </div>
  </section>
</template>

<style>
.mod-controls { margin: 16px 0 24px; }
.mod-controls input[type='range'] { width: min(320px, 60vw); }
.mod-note { margin-top: -12px; }
.mod-body { display: flex; flex-wrap: wrap; gap: 32px; align-items: flex-start; }
.mod-stage { flex: 1 1 360px; min-height: 360px; display: grid; place-items: center; padding: 40px 0; max-width: 100%; }
.mod-view { transition: none; transform-style: preserve-3d; max-width: 100%; }
.mod-caption { max-width: 36em; text-align: center; min-height: 3em; }
.mod-side { flex: 0 1 300px; min-width: 0; }
.mod-steps { padding-left: 0; list-style: none; margin: 0 0 16px; }
.mod-steps li { margin: 6px 0; }
.mod-step-caption { font-size: 13px; margin: 2px 0 0; }
.mod-steps button[aria-current='step'] { border-color: var(--pg-accent); }
.mod-angles { border-collapse: collapse; margin: 12px 0; font-size: 13px; }
.mod-trio { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 32px; max-width: 760px; margin: 32px 0 64px; }
.mod-trio-item { width: 100%; }
.mod-angles th, .mod-angles td { text-align: left; padding: 2px 12px 2px 0; }
</style>
