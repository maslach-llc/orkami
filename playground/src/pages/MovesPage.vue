<script setup lang="ts">
// Moves on a folded model: pick a base, pick one of its flaps, apply a move (reverse, squash,
// petal, rabbit ear) and play the result. The move's step is the last one of the model it
// gives. A move the paper cannot make throws with the reason; the page shows that reason and
// the base as it was. Building a move takes up to a tenth of a second, so each choice is built
// once and cached, never per frame.
import { computed, ref, watch } from 'vue'
import {
  creasesMade, diagonal, flaps, flatFold, keyAt, keyFold, kite, lineThrough, model, petalFold, preliminary,
  rabbitEar, reverseFold, sign, squashFold, treeCreases, type CreaseId, type Flap, type ImageLine, type Model,
} from 'orkami'
import { FoldModel } from 'orkami/vue'
import CreasePattern from '../components/CreasePattern.vue'

const S = 240
type MoveKey = 'reverse' | 'squash' | 'petal' | 'rabbit'
type BaseKey = 'half' | 'pre' | 'diag'

interface Base { model: Model; k: number; moves: MoveKey[]; flap: string }

/** The kite base folded in half along its spine: the flap on the spine is the one a reverse fold pushes. */
function kiteHalf(): Base {
  const m0 = model(kite(S, S), [{ name: 'kite base', moves: { c1: Math.PI, c2: Math.PI } }])
  const half = flatFold(m0, 1, lineThrough([0, 0], [S, S]), { side: [S, 0], sense: 'M', tag: 'h', name: 'fold in half' }).model
  const spine = flaps(half, 2).find(f => f.hinges.includes('h.kite'))
  return { model: half, k: 2, moves: ['reverse'], flap: spine?.id ?? '' }
}

/** The preliminary base collapsed in one step: its two front flaps take a squash or a petal fold. */
function preBase(): Base {
  const p = preliminary(S)
  const moves: Record<string, number> = {}
  for (const c of treeCreases(p)) if (c.closed > 0) moves[c.id] = sign(c.assignment) * c.closed
  return { model: model(p, [{ name: 'collapse', moves }]), k: 1, moves: ['squash', 'petal'], flap: 'T8+T7' }
}

/** A square folded on its diagonal: the triangle it makes takes a rabbit ear. */
function diagBase(): Base {
  const d = model(diagonal(S, S), [{ name: 'diagonal', moves: { c1: Math.PI } }])
  return { model: d, k: 1, moves: ['rabbit'], flap: flaps(d, 1)[0]?.id ?? '' }
}

const BUILD: Record<BaseKey, () => Base> = { half: kiteHalf, pre: preBase, diag: diagBase }
const BASE_KEYS = Object.keys(BUILD) as BaseKey[]
const baseCache = new Map<BaseKey, Base>()
const baseOf = (k: BaseKey) => { let b = baseCache.get(k); if (!b) baseCache.set(k, b = BUILD[k]()); return b }
const BASE_LABELS: Record<BaseKey, string> = { half: 'kite folded in half', pre: 'preliminary base', diag: 'diagonal fold' }

const MOVE_LABELS: Record<MoveKey, string> = { reverse: 'reverse fold', squash: 'squash fold', petal: 'petal fold', rabbit: 'rabbit ear' }
const SAYS: Record<MoveKey, string> = {
  reverse: 'A reverse fold pushes the tip of a flap folded on its spine in between its own layers (inside) or wraps it around them (outside), along a line across the spine.',
  squash: 'A squash fold lifts a flap upright, opens its layers and presses them flat with its spine on the line it was hinged on, one layer to each side.',
  petal: 'A petal fold lifts the top layer of a flap along a line across it while its two edges fold in to meet the middle, making a long diamond.',
  rabbit: 'A rabbit ear folds the three corners of a triangle in along their bisectors, so the small flap they make stands up and lies down to one side.',
}

const baseKey = ref<BaseKey>('half')
const base = computed(() => baseOf(baseKey.value))
const flapList = computed<Flap[]>(() => flaps(base.value.model, base.value.k))
const flapId = ref(base.value.flap)
const move = ref<MoveKey>(base.value.moves[0]!)
watch(baseKey, () => { flapId.value = base.value.flap; move.value = base.value.moves[0]! })

// The reverse fold's options: inside or outside, the push point on the spine and the slant of the line through it
const inside = ref(true)
const slant = ref<'acute' | 'obtuse'>('acute')
const push = ref(60)
/** The two directions of the textbook line through v = [t, t]: one meets the spine at 60 degrees on the tip's side, the other at 120. */
const DIRS: Record<'acute' | 'obtuse', [number, number]> = { acute: [-96.6, 25.9], obtuse: [-25.9, 96.6] }
const reverseLine = (t: number, sl: 'acute' | 'obtuse'): ImageLine => lineThrough([t, t], [t + DIRS[sl][0], t + DIRS[sl][1]])

interface Built { key: string; model: Model; creases: CreaseId[]; error?: string }
const cache = new Map<string, Built>()
/** The base with the chosen move appended, or the base as it was and the reason the move refuses. */
const built = computed<Built>(() => {
  const b = base.value, k = b.k, f = flapId.value, mv = move.value
  const opts = mv === 'reverse' ? `${inside.value ? 'in' : 'out'}:${slant.value}:${push.value}` : ''
  const key = `${baseKey.value}|${mv}|${mv === 'rabbit' ? '' : f}|${opts}`
  const hit = cache.get(key)
  if (hit) return hit
  let out: Built
  try {
    const at = b.model.steps.length
    const r = mv === 'reverse' ? reverseFold(b.model, at, f, reverseLine(push.value, slant.value), { inside: inside.value })
      : mv === 'squash' ? squashFold(b.model, at, f)
      : mv === 'petal' ? petalFold(b.model, at, f)
      : rabbitEar(b.model, at, [[0, 0], [0, S], [S, S]])
    out = { key, model: r.model, creases: r.creases }
  } catch (e) {
    out = { key, model: b.model, creases: [], error: e instanceof Error ? e.message : String(e) }
  }
  cache.set(key, out)
  return out
})
const m = computed(() => built.value.model)
const n = computed(() => m.value.steps.length)

const slow = ref(false)
const fm = ref<{ s: number; playing: boolean; play: (to?: number) => Promise<void>; set: (s: number) => void } | null>(null)
const s = computed(() => fm.value?.s ?? 0)
const scrub = ref(0)
watch(() => built.value.key, () => { scrub.value = 0 })
const onScrub = () => fm.value?.set(scrub.value)
const playTo = async (k: number) => { await fm.value?.play(k); scrub.value = fm.value?.s ?? k }

const key = computed(() => keyAt(m.value, s.value))
const made = computed(() => creasesMade(m.value, Math.ceil(s.value - 1e-9)))
/** The pattern as it stands: the creases made so far, each with the assignment it has at the nearest rest state. */
const pattern = computed(() => {
  const f = keyFold(m.value, key.value)
  return { ...f, creases: f.creases.filter(c => made.value.has(c.id)) }
})
const freeText = (f: Flap) => f.free.front && f.free.back ? 'free both ways' : f.free.front ? 'free in front' : f.free.back ? 'free behind' : 'pinned'
</script>

<template>
  <section>
    <h1>Moves</h1>
    <p class="pg-muted">A move takes a folded model, one of its flaps and a line, and adds the step that makes it. Pick a base, a flap and a move; the move's step is the last in the list. A move the paper cannot make says why.</p>
    <div class="pg-row mv-controls">
      <label>base <select v-model="baseKey"><option v-for="b in BASE_KEYS" :key="b" :value="b">{{ BASE_LABELS[b] }}</option></select></label>
      <label>flap
        <select v-model="flapId" :disabled="move === 'rabbit'">
          <option v-for="f in flapList" :key="f.id" :value="f.id" :disabled="!f.free.front && !f.free.back">{{ f.id }} ({{ freeText(f) }})</option>
        </select>
      </label>
      <label>move <select v-model="move"><option v-for="mv in base.moves" :key="mv" :value="mv">{{ MOVE_LABELS[mv] }}</option></select></label>
    </div>
    <div v-if="move === 'reverse'" class="pg-row mv-controls">
      <label>kind <select v-model="inside"><option :value="true">inside</option><option :value="false">outside</option></select></label>
      <label>slant <select v-model="slant"><option value="acute">acute (60° on the tip's side)</option><option value="obtuse">obtuse (120°)</option></select></label>
      <label>push point <input v-model.number="push" type="range" min="30" max="110" step="5"> <code>[{{ push }}, {{ push }}]</code></label>
    </div>
    <p class="pg-muted mv-says">{{ SAYS[move] }}<template v-if="move === 'rabbit'"> It takes the triangle [0, 0], [0, {{ S }}], [{{ S }}, {{ S }}], not a flap.</template></p>
    <p v-if="built.error" class="mv-error" role="alert">{{ built.error }}</p>
    <div class="pg-row mv-controls">
      <label>s <input v-model.number="scrub" type="range" min="0" :max="n" step="0.001" @input="onScrub"> <code>{{ s.toFixed(3) }}</code></label>
      <button type="button" :aria-pressed="slow" @click="slow = !slow">slow</button>
      <button type="button" @click="playTo(s < n / 2 ? n : 0)">{{ s < n / 2 ? 'fold' : 'unfold' }}</button>
    </div>
    <div class="mv-body">
      <div class="mv-stage">
        <FoldModel ref="fm" :key="built.key" :model="m" :size="S" :pace="slow ? 4 : 1" class="pg-card" />
      </div>
      <div class="mv-side">
        <ol class="mv-steps" start="0">
          <li><button type="button" :aria-current="key === 0 ? 'step' : undefined" @click="playTo(0)">the flat sheet</button></li>
          <li v-for="(st, i) in m.steps" :key="i">
            <button type="button" :aria-current="key === i + 1 ? 'step' : undefined" @click="playTo(i + 1)">{{ st.name }}</button>
            <span class="pg-muted"> {{ Math.round(st.duration) }} ms{{ !built.error && i === n - 1 ? ', the move' : '' }}</span>
          </li>
        </ol>
        <CreasePattern :fold="pattern" :width="160" />
        <p v-if="built.creases.length" class="pg-muted mv-made">the move's creases: <code>{{ built.creases.join(', ') }}</code></p>
      </div>
    </div>
  </section>
</template>

<style>
.mv-controls { margin: 12px 0; }
.mv-controls input[type='range'] { width: min(240px, 60vw); }
.mv-controls select { max-width: 100%; }
.mv-controls label { max-width: 100%; }
.mv-says { max-width: 68ch; }
.mv-error { border-left: 3px solid var(--pg-accent); padding: 6px 12px; background: var(--pg-card); color: var(--pg-card-ink); max-width: 68ch; overflow-wrap: anywhere; }
.mv-made { font-size: 13px; overflow-wrap: anywhere; }
.mv-body { display: flex; flex-wrap: wrap; gap: 32px; align-items: flex-start; }
.mv-stage { flex: 1 1 300px; min-height: 360px; display: grid; place-items: center; padding: 40px 0; }
.mv-side { flex: 0 1 300px; }
.mv-steps { padding-left: 0; list-style: none; margin: 0 0 16px; }
.mv-steps li { margin: 4px 0; }
.mv-steps button[aria-current='step'] { border-color: var(--pg-accent); }
</style>
