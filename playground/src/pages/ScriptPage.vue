<script setup lang="ts">
// A model script (D23) read, compiled and played: pick a bundled .orkami.json or load one from
// disk, edit it in place, and the page compiles it as you type. A script that does not compile
// says why next to the editor and marks the step it failed in (the step list comes from the JSON
// itself, so it is there even when the compiler is not happy); the paper keeps showing the last
// script that did compile until the new one does. The paper plays both ways at the steps' own
// pace, the caption of the step being played under it, and a view step (turn over, rotate) turns
// the whole sheet in front of the visitor without folding anything.
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { captionAt, compile, ScriptError, STEP_KINDS, stepPlaying, viewAt, type Model } from 'orkami'
import { FoldModel } from 'orkami/vue'

// The scripts at the repo root, by file name
const files = import.meta.glob('../../../models/*.orkami.json', { eager: true, import: 'default' }) as Record<string, unknown>
const BUNDLED: Record<string, unknown> = Object.fromEntries(Object.entries(files).map(([p, json]) => [p.split('/').pop()!, json]))
const NAMES = Object.keys(BUNDLED).sort()
const SIZE = 240
const CUSTOM = ''

const chosen = ref<string>(NAMES.includes('preliminary-kite.orkami.json') ? 'preliminary-kite.orkami.json' : NAMES[0] ?? CUSTOM)
const text = ref(chosen.value ? JSON.stringify(BUNDLED[chosen.value], null, 2) : '{\n  "orkami": 1,\n  "steps": []\n}\n')
const loaded = ref(chosen.value || 'untitled')

const pick = () => {
  if (!chosen.value) return
  text.value = JSON.stringify(BUNDLED[chosen.value], null, 2)
  loaded.value = chosen.value
}
const onFile = async (e: Event) => {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  text.value = await file.text()
  loaded.value = file.name
  chosen.value = CUSTOM
  input.value = ''
}

// --- the script as it stands: parsed, its steps listed, compiled (debounced while typing)

const parsed = computed<{ json?: unknown; error?: string }>(() => {
  try { return { json: JSON.parse(text.value) } } catch (e) { return { error: e instanceof Error ? e.message : String(e) } }
})
/** Each step's caption (or its move, when it has none), straight from the JSON. */
const listed = computed(() => {
  const j = parsed.value.json as { steps?: unknown } | undefined
  if (!j || !Array.isArray(j.steps)) return []
  return j.steps.map((st: unknown) => {
    if (typeof st !== 'object' || st === null) return '(not a step)'
    const o = st as Record<string, unknown>
    if (typeof o.caption === 'string' && o.caption) return o.caption
    return `(${STEP_KINDS.find(k => k in o) ?? 'no move'}, no caption)`
  })
})

const model = shallowRef<Model | null>(null)
const error = ref<{ message: string; step: number | null } | null>(null)
/** Bumped on every compile that succeeds: the paper is rebuilt, at the s it was at (clamped to the new model). */
const version = ref(0)
const resumeAt = ref(0)

function build() {
  if (parsed.value.error !== undefined) { error.value = { message: `JSON: ${parsed.value.error}`, step: null }; return }
  try {
    const m = compile(parsed.value.json, SIZE)
    resumeAt.value = Math.min(s.value, m.steps.length)
    model.value = m
    error.value = null
    version.value++
    scrub.value = resumeAt.value
  } catch (e) {
    if (e instanceof ScriptError) error.value = { message: e.message, step: e.step }
    else error.value = { message: e instanceof Error ? e.message : String(e), step: null }
  }
}
let timer: ReturnType<typeof setTimeout> | undefined
watch(text, () => { clearTimeout(timer); timer = setTimeout(build, 300) })
onBeforeUnmount(() => clearTimeout(timer))

// --- playback

const fm = ref<{ s: number; playing: boolean; play: (to?: number) => Promise<void>; set: (s: number) => void } | null>(null)
const s = computed(() => fm.value?.s ?? resumeAt.value)
const n = computed(() => model.value?.steps.length ?? 0)
/** The direction of play: 1 folding, -1 unfolding; the caption at a keyframe depends on it. */
const dir = ref<1 | -1>(1)
const scrub = ref(0)
const onScrub = () => {
  dir.value = scrub.value >= s.value ? 1 : -1
  fm.value?.set(scrub.value)
}
const playTo = async (k: number) => {
  if (!fm.value) return
  dir.value = k >= s.value ? 1 : -1
  await fm.value.play(k)
  scrub.value = fm.value?.s ?? k
}

/** The paper shows the script in the editor (not the last one that compiled). */
const current = computed(() => !error.value && model.value !== null)
const caption = computed(() => model.value ? captionAt(model.value, s.value, dir.value) : '')
const playing = computed(() => model.value ? stepPlaying(model.value, s.value, dir.value) : -1)
const view = computed(() => model.value ? viewAt(model.value, s.value) : { turn: 0, rotate: 0 })
// Turned over about the page's vertical (outermost), turned on the page counterclockwise as seen
const turn = computed(() => `rotateY(${view.value.turn}deg) rotate(${-view.value.rotate}deg)`)

build()
</script>

<template>
  <section>
    <h1>Script</h1>
    <p class="pg-muted">A model written as a script (<code>.orkami.json</code>): moves on named landmarks, each fold line by an axiom, a caption per step. Edit it and it compiles as you type; a step that does not compile is named and marked in the list. Pick a step to play to it from wherever the paper is (backwards is the unfold).</p>
    <div class="pg-row scr-controls">
      <label>script
        <select v-model="chosen" @change="pick">
          <option v-for="f in NAMES" :key="f" :value="f">{{ f }}</option>
          <option :value="CUSTOM" disabled>{{ chosen ? 'from disk...' : loaded }}</option>
        </select>
      </label>
      <label>load <input type="file" accept=".json,application/json" @change="onFile"></label>
      <label>s <input v-model.number="scrub" type="range" min="0" :max="n" step="0.001" :disabled="!model" @input="onScrub"> <code>{{ s.toFixed(3) }}</code></label>
      <button type="button" :disabled="!model" @click="playTo(n)">fold</button>
      <button type="button" :disabled="!model" @click="playTo(0)">unfold</button>
    </div>
    <div class="scr-body">
      <div class="scr-play">
        <div class="scr-stage pg-card">
          <div class="scr-view" :style="{ transform: turn }">
            <FoldModel v-if="model" ref="fm" :key="version" :model="model" :at="resumeAt" :size="SIZE" />
          </div>
        </div>
        <p class="scr-caption" aria-live="polite">{{ caption || ' ' }}</p>
        <p v-if="model && !current" class="pg-muted scr-stale">The paper shows the last version that compiled.</p>
        <ol class="scr-steps">
          <li class="scr-flat"><button type="button" :disabled="!current" :aria-current="current && s < 1e-9 ? 'step' : undefined" @click="playTo(0)">the flat sheet</button></li>
          <li v-for="(c, i) in listed" :key="i" :class="{ 'scr-bad': error?.step === i + 1 }">
            <span class="scr-num">{{ i + 1 }}</span>
            <button type="button" :disabled="!current" :aria-current="current && playing === i ? 'step' : undefined" @click="playTo(i + 1)">{{ c }}</button>
          </li>
        </ol>
      </div>
      <div class="scr-edit">
        <p class="pg-muted scr-file"><code>{{ loaded }}</code></p>
        <div v-if="error" class="scr-error" role="alert">{{ error.message }}</div>
        <textarea v-model="text" class="scr-text" spellcheck="false" aria-label="The script, JSON" />
      </div>
    </div>
  </section>
</template>

<style>
.scr-controls { margin: 16px 0 24px; }
.scr-controls input[type='range'] { width: min(320px, 60vw); }
.scr-controls input[type='file'] { max-width: 100%; font: inherit; }
.scr-controls label { max-width: 100%; }
.scr-body { display: flex; flex-wrap: wrap; gap: 32px; align-items: flex-start; }
.scr-play { flex: 1 1 340px; min-width: 0; }
.scr-edit { flex: 1 1 340px; min-width: 0; }
/* The view turns the whole sheet: perspective here, the turn on .scr-view, and the 3D carried
   through the paper's own host so the back of every face shows when it is turned over */
.scr-stage { perspective: 1200px; min-height: 320px; display: grid; place-items: center; padding: 40px 0; border-radius: 10px; overflow: hidden; }
.scr-view { transform-style: preserve-3d; transition: none; }
.scr-view > .ori-fold-model { transform-style: preserve-3d; }
.scr-caption { font-size: 1.1rem; line-height: 1.4; min-height: 3em; margin: 16px 0 8px; }
.scr-stale { font-size: 13px; margin: 0 0 8px; }
.scr-steps { padding-left: 0; list-style: none; margin: 8px 0 16px; }
.scr-steps li { display: flex; gap: 8px; align-items: baseline; margin: 4px 0; }
.scr-flat { padding-left: 28px; }
.scr-num { flex: 0 0 20px; text-align: right; color: var(--pg-muted); font-variant-numeric: tabular-nums; }
.scr-steps button { text-align: left; min-width: 0; overflow-wrap: anywhere; }
.scr-steps button[aria-current='step'] { border-color: var(--pg-accent); color: var(--pg-accent); }
.scr-steps button:disabled { cursor: default; opacity: .75; }
.scr-bad button, .scr-bad button:disabled { border-color: #d0342c; opacity: 1; }
.scr-bad .scr-num { color: #d0342c; font-weight: 600; }
.scr-file { margin: 0 0 8px; overflow-wrap: anywhere; }
.scr-error { border: 1px solid #d0342c; border-left-width: 4px; background: color-mix(in srgb, #d0342c 10%, var(--pg-bg)); color: var(--pg-ink); border-radius: 6px; padding: 8px 12px; margin: 0 0 8px; overflow-wrap: anywhere; }
.scr-text { width: 100%; min-height: 420px; resize: vertical; font: 13px/1.45 ui-monospace, monospace; color: var(--pg-ink); background: var(--pg-bg); border: 1px solid var(--pg-line); border-radius: 6px; padding: 10px; tab-size: 2; }
.scr-text:focus { outline: none; border-color: var(--pg-accent); }
</style>
