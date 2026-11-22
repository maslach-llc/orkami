// Baked models (doc 15, D24): a model as `model()` built it, written as plain JSON so a page loads
// it without folding it again. Building a model replays the closure solver over every step (the
// crane takes seconds); reading it back from FOLD (`modelFromFOLD`) still builds it, since a FOLD
// file carries the steps, not the solved paths. The bake carries what building resolved: every
// step's duration, its closure (the driven and solved creases and the tabled path the solver
// warm-starts from at each frame), its waypoint's two parts, every keyframe's angles and layer
// order. `loadModel` checks the shape and the pattern and hands the model back as it was built:
// the same numbers, so every pose at every s is the compiled model's.
//
// `npm run build` bakes every model of the library into `dist/models/<name>.json` (the
// `orkami/models/<name>.json` export); `scripts/bake.ts` is the bake.
import { assertValid } from './fold.ts'
import { CLOSURE_TABLE_ROWS, type Model } from './model.ts'

/** The baked form's version: a loader refuses a file from a later one. */
export const BAKE_VERSION = 1

/** A model as `bakeModel` writes it: a header and the model as built. */
export interface BakedModel {
  orkami: 'model'
  version: number
  /** The model's name, when it has one. */
  name?: string
  model: Model
}

/** Whether a step's schedule holds an easing function, which JSON cannot carry. */
const eased = (m: Model) => m.steps.some(s => Object.values(s.schedule ?? {}).some(e => e.ease !== undefined))
  || Object.values(m.schedule?.creases ?? {}).some(e => e.ease !== undefined)

/**
 * A model as plain JSON data: everything `model()` resolved, kept, so `loadModel` reads it back
 * without solving a step. Throws on a model a file cannot carry (an easing function in a schedule).
 * The result is plain data: `JSON.stringify` it to write the file.
 */
export function bakeModel(m: Model): BakedModel {
  if (eased(m)) throw new Error(`${m.name ? `the ${m.name} model` : 'the model'} has an easing function in a schedule: a baked model carries data only`)
  // A round trip through JSON: a plain copy, no shared references, exactly what a file holds
  const model = JSON.parse(JSON.stringify(m)) as Model
  return { orkami: 'model', version: BAKE_VERSION, ...(m.name !== undefined ? { name: m.name } : {}), model }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * A model from its baked form (`bakeModel`), as text or as parsed JSON. Checks the header, that
 * the pattern is a sound fold, and that the steps, keyframes and layer orders agree in number and
 * name only creases the pattern has; solves nothing. Throws, saying what is wrong, on anything else.
 */
export function loadModel(json: string | BakedModel | unknown): Model {
  const data: unknown = typeof json === 'string' ? JSON.parse(json) : json
  if (!isObject(data) || data.orkami !== 'model') throw new Error('not a baked orkami model (no "orkami": "model")')
  if (typeof data.version !== 'number' || data.version > BAKE_VERSION) throw new Error(`a baked model of version ${String(data.version)}: this orkami reads version ${BAKE_VERSION} and earlier`)
  const m = data.model
  if (!isObject(m) || !Array.isArray(m.steps) || !Array.isArray(m.keys) || !Array.isArray(m.stacks) || !Array.isArray(m.faces) || !Array.isArray(m.creases)) throw new Error('a baked model needs its model\'s faces, creases, steps, keys and stacks')
  const model = m as unknown as Model
  assertValid(model)
  const n = model.steps.length
  if (model.keys.length !== n + 1) throw new Error(`a baked model of ${n} steps has ${model.keys.length} keyframes, not ${n + 1}`)
  if (model.stacks.length !== n + 1) throw new Error(`a baked model of ${n} steps has ${model.stacks.length} layer orders, not ${n + 1}`)
  const ids = new Set(model.creases.map(c => c.id))
  model.keys.forEach((key, k) => {
    for (const id of ids) if (typeof key[id] !== 'number') throw new Error(`keyframe ${k} of the baked model has no angle for crease ${id}`)
  })
  model.steps.forEach((s, i) => {
    if (typeof s.duration !== 'number') throw new Error(`step ${i + 1} of the baked model has no duration`)
    for (const id of Object.keys(s.moves ?? {})) if (!ids.has(id)) throw new Error(`step ${i + 1} of the baked model moves crease ${id}, which the pattern does not have`)
    const parts = s.parts ? [s.parts.first.step, s.parts.second.step] : [s]
    for (const p of parts) {
      const cl = p.closure
      if (!cl) continue
      if (!Array.isArray(cl.table) || cl.table.length !== CLOSURE_TABLE_ROWS || cl.table.some(row => row.length !== cl.unknowns.length)) throw new Error(`step ${i + 1} of the baked model has a malformed closure table`)
      for (const id of [...cl.unknowns, ...cl.driven]) if (!ids.has(id)) throw new Error(`step ${i + 1} of the baked model solves crease ${id}, which the pattern does not have`)
    }
  })
  return model
}
