// The model script (docs/design/01-decisions.md D23, docs/api/script.md): a model written the
// way a diagram speaks, as moves on named landmarks, each fold line given by a Huzita-Hatori
// axiom. This file is the format and its checks, written by hand (the core has no dependency):
// `validateScript` takes parsed JSON and returns it typed, or throws a `ScriptError` that names
// the step and what is wrong with it. Unknown keys and versions are refused, never ignored, so a
// script written for a later engine fails loudly here instead of folding something else.

/** The script format's version this engine reads. */
export const SCRIPT_VERSION = 1

/** An error in a script: the step it is in (1-based, `null` for the script as a whole) and what failed. */
export class ScriptError extends Error {
  readonly step: number | null
  readonly reason: string
  constructor(step: number | null, reason: string) {
    super(`${step === null ? 'script' : `step ${step}`}: ${reason}`)
    this.name = 'ScriptError'
    this.step = step
    this.reason = reason
  }
}

/**
 * A point, resolved in the folded image of the step that uses it. A string names a landmark: a
 * built-in one of the sheet (`corner.tl`, `corner.tr`, `corner.br`, `corner.bl`, `mid.top`,
 * `mid.right`, `mid.bottom`, `mid.left`, `center`), one from the script's `landmarks`, or one a
 * step's `marks` pinned to the paper. The objects build points from others.
 */
export type PointRef =
  | string
  | { mid: [PointRef, PointRef] }
  | { along: [PointRef, PointRef, number] }
  | { meet: [LineRef, LineRef] }
  /** A point of the sheet by its fractions of the width and height: the escape hatch for an imported pattern, flagged in the reference (D23). */
  | { sheet: [number, number] }

/** A line through two points, in the folded image. */
export type LineRef = [PointRef, PointRef]

/**
 * A fold line by a Huzita-Hatori axiom (or, for a step of taste, by an angle). The point or line
 * named first in `to`, `edgeTo` and `onto` is the one that moves.
 */
export type Axiom =
  /** O1: the line through two points. */
  | { through: [PointRef, PointRef] }
  /** O2: the line that brings the first point onto the second. */
  | { to: [PointRef, PointRef] }
  /** O3: the line that lays the first line onto the second (the bisector of the angle between them). */
  | { edgeTo: [LineRef, LineRef] }
  /** O4: the line through a point, perpendicular to a line. */
  | { through: PointRef; perpendicular: LineRef }
  /** O5: the line through a point that brings another point onto a line; `pick` chooses between the two solutions (0 the first along the line). */
  | { through: PointRef; onto: [PointRef, LineRef]; pick?: 0 | 1 }
  /** O7: the line perpendicular to a line that brings a point onto another line. */
  | { onto: [PointRef, LineRef]; perpendicular: LineRef }
  /** A line through a point at an angle (degrees, counterclockwise as the visitor sees the page) from a line. */
  | { through: PointRef; angle: number; from: LineRef }

/** The layers a fold acts on: the top one under its moving point (with all paper joined to it beyond the line), every layer, or the top n. */
export type Layers = 'top' | 'all' | number

export type BaseName = 'preliminary' | 'waterbomb' | 'kite' | 'bird' | 'frog' | 'fish'
export const BASES: readonly BaseName[] = ['preliminary', 'waterbomb', 'kite', 'bird', 'frog', 'fish']

interface StepCommon {
  /** What the step does, in plain words (our own, never a diagram's text). */
  caption: string
  /** A name a later step (`unfold`) can refer to the step by. */
  id?: string
  /** How long the step plays, ms (by default the engine's pace for its reach). */
  duration?: number
  /** How long playback rests at the step's end, ms. */
  hold?: number
  /** Landmarks pinned to the paper where the step ends: each point found in the image there and fixed to the top layer under it. */
  marks?: Record<string, PointRef>
}

export type ScriptStep = StepCommon & (
  | { fold: 'valley' | 'mountain'; line: Axiom; layers?: Layers; moving?: PointRef }
  | { unfold: string | number }
  | { reverse: 'inside' | 'outside'; flap: PointRef; line: Axiom }
  | { squash: PointRef }
  | { petal: PointRef }
  | { rabbitEar: [PointRef, PointRef, PointRef] }
  | { turnOver: true }
  | { rotate: number }
  | { collapse: BaseName }
)

/** What a model of the library is (doc 14): `animal`, `flower`, `object`, or `base` (a base shown on its own). */
export type ModelKind = 'animal' | 'flower' | 'object' | 'base'
export const MODEL_KINDS: readonly ModelKind[] = ['animal', 'flower', 'object', 'base']
/** The shape a model is folded from before its own moves: a named base, the triangle (one diagonal fold), or the plain square. */
export type ModelBase = BaseName | 'triangle' | 'square'
export const MODEL_BASES: readonly ModelBase[] = ['square', 'triangle', ...BASES]
export type Difficulty = 'easy' | 'intermediate' | 'complex'
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'intermediate', 'complex']

/**
 * A script's entry in the library catalogue (doc 14; `docs/library.md`). `moves`, `steps` and
 * `difficulty` restate what the steps say (the library checks they agree); `traditional` is the
 * rights rule of `docs/study/05-model-sources.md`: a model is traditional (anonymous), or it
 * carries the designer's written `permission`. `references` are the sources the step order was
 * checked against, by URL: facts only, nothing copied.
 */
export interface LibraryMeta {
  kind: ModelKind
  base: ModelBase
  moves: string[]
  steps: number
  difficulty: Difficulty
  traditional: boolean
  /** Required when `traditional` is false: who gave written permission, when, and where it is kept. */
  permission?: string
  references: string[]
}

export interface Script {
  orkami: typeof SCRIPT_VERSION
  /** The model's name (an identifier) and title (for people). */
  name?: string
  title?: string
  /** Where the model comes from, in our words (traditional, the study's section, ...). */
  source?: string
  paper?: {
    /** `square` or `w:h` (a rectangle, its width to height). */
    shape?: string
    /** What each side of the sheet is: the colour roles a page gives them (front: the side up at the start). */
    front?: string
    back?: string
  }
  /** Named points, resolved where they are used. */
  landmarks?: Record<string, PointRef>
  /** The model's catalogue entry, for a script of the library (`models/`). */
  library?: LibraryMeta
  steps: ScriptStep[]
}

export const BUILT_IN = ['corner.tl', 'corner.tr', 'corner.br', 'corner.bl', 'mid.top', 'mid.right', 'mid.bottom', 'mid.left', 'center'] as const

// --- the checks

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const NAME = /^[A-Za-z_][\w.-]*$/

function keys(v: Record<string, unknown>, allowed: readonly string[], where: string, step: number | null) {
  for (const k of Object.keys(v)) if (!allowed.includes(k)) throw new ScriptError(step, `${where} has an unknown key \`${k}\` (allowed: ${allowed.join(', ')})`)
}

function point(v: unknown, where: string, step: number | null): void {
  if (typeof v === 'string') {
    if (!v) throw new ScriptError(step, `${where} is an empty landmark name`)
    return
  }
  if (!isObj(v)) throw new ScriptError(step, `${where} must be a landmark name or a point object (mid, along, meet, sheet)`)
  const k = Object.keys(v)
  if (k.length !== 1) throw new ScriptError(step, `${where} must have exactly one of mid, along, meet, sheet (it has ${k.join(', ') || 'none'})`)
  const kind = k[0]!
  const arg = v[kind]
  if (kind === 'mid') {
    if (!Array.isArray(arg) || arg.length !== 2) throw new ScriptError(step, `${where}.mid must be two points`)
    arg.forEach((p, i) => point(p, `${where}.mid[${i}]`, step))
  } else if (kind === 'along') {
    if (!Array.isArray(arg) || arg.length !== 3 || typeof arg[2] !== 'number' || !Number.isFinite(arg[2])) throw new ScriptError(step, `${where}.along must be two points and a fraction`)
    point(arg[0], `${where}.along[0]`, step)
    point(arg[1], `${where}.along[1]`, step)
  } else if (kind === 'meet') {
    if (!Array.isArray(arg) || arg.length !== 2) throw new ScriptError(step, `${where}.meet must be two lines`)
    arg.forEach((l, i) => line(l, `${where}.meet[${i}]`, step))
  } else if (kind === 'sheet') {
    if (!Array.isArray(arg) || arg.length !== 2 || !arg.every(x => typeof x === 'number' && x >= 0 && x <= 1)) throw new ScriptError(step, `${where}.sheet must be two fractions in [0, 1]`)
  } else throw new ScriptError(step, `${where} has an unknown key \`${kind}\` (allowed: mid, along, meet, sheet)`)
}

function line(v: unknown, where: string, step: number | null): void {
  if (!Array.isArray(v) || v.length !== 2) throw new ScriptError(step, `${where} must be a line: two points`)
  v.forEach((p, i) => point(p, `${where}[${i}]`, step))
}

function axiom(v: unknown, where: string, step: number): void {
  if (!isObj(v)) throw new ScriptError(step, `${where} must be an axiom object (through, to, edgeTo, onto, perpendicular, angle)`)
  const has = (k: string) => k in v
  const pair = (k: string, f: (x: unknown, w: string, s: number) => void) => {
    const a = v[k]
    if (!Array.isArray(a) || a.length !== 2) throw new ScriptError(step, `${where}.${k} must be a pair`)
    a.forEach((x, i) => f(x, `${where}.${k}[${i}]`, step))
  }
  if (has('to')) { keys(v, ['to'], where, step); pair('to', point); return }
  if (has('edgeTo')) { keys(v, ['edgeTo'], where, step); pair('edgeTo', line); return }
  if (has('angle')) {
    keys(v, ['through', 'angle', 'from'], where, step)
    point(v.through, `${where}.through`, step)
    if (typeof v.angle !== 'number' || !Number.isFinite(v.angle)) throw new ScriptError(step, `${where}.angle must be a number of degrees`)
    line(v.from, `${where}.from`, step)
    return
  }
  if (has('onto')) {
    const onto = v.onto
    if (!Array.isArray(onto) || onto.length !== 2) throw new ScriptError(step, `${where}.onto must be a point and a line`)
    point(onto[0], `${where}.onto[0]`, step)
    line(onto[1], `${where}.onto[1]`, step)
    if (has('perpendicular')) { keys(v, ['onto', 'perpendicular'], where, step); line(v.perpendicular, `${where}.perpendicular`, step); return }
    keys(v, ['through', 'onto', 'pick'], where, step)
    if (!has('through')) throw new ScriptError(step, `${where}.onto needs \`through\` (axiom 5) or \`perpendicular\` (axiom 7)`)
    point(v.through, `${where}.through`, step)
    if (has('pick') && v.pick !== 0 && v.pick !== 1) throw new ScriptError(step, `${where}.pick must be 0 or 1`)
    return
  }
  if (has('perpendicular')) {
    keys(v, ['through', 'perpendicular'], where, step)
    point(v.through, `${where}.through`, step)
    line(v.perpendicular, `${where}.perpendicular`, step)
    return
  }
  if (has('through')) {
    keys(v, ['through'], where, step)
    if (!Array.isArray(v.through)) throw new ScriptError(step, `${where}.through alone must be two points (axiom 1)`)
    pair('through', point)
    return
  }
  throw new ScriptError(step, `${where} names no axiom (through, to, edgeTo, onto, perpendicular, angle)`)
}

const KINDS = ['fold', 'unfold', 'reverse', 'squash', 'petal', 'rabbitEar', 'turnOver', 'rotate', 'collapse'] as const
const COMMON = ['caption', 'id', 'duration', 'hold', 'marks']
const OWN: Record<(typeof KINDS)[number], string[]> = {
  fold: ['fold', 'line', 'layers', 'moving'],
  unfold: ['unfold'],
  reverse: ['reverse', 'flap', 'line'],
  squash: ['squash'],
  petal: ['petal'],
  rabbitEar: ['rabbitEar'],
  turnOver: ['turnOver'],
  rotate: ['rotate'],
  collapse: ['collapse'],
}

/** Moves of the diagram vocabulary the format does not take, each refused by name with what to write instead. */
const REFUSED: Record<string, string> = {
  sink: 'a sink is not a move this engine makes (D23): it turns paper inside out through layers no rigid path reaches; fold the model another way',
  pleat: 'a pleat is two steps here: a valley fold and a mountain fold beside it',
  crimp: 'a crimp is not a step of its own yet: write it as two reverse folds, one on each side',
}

/** The step kinds, in the order the reference lists them. */
export const STEP_KINDS: readonly string[] = KINDS

/** The kind of a checked step. */
export const stepKind = (s: ScriptStep): (typeof KINDS)[number] => KINDS.find(k => k in s)!

function scriptStep(v: unknown, n: number, ids: Set<string>): void {
  if (!isObj(v)) throw new ScriptError(n, 'a step must be an object')
  for (const [k, why] of Object.entries(REFUSED)) if (k in v) throw new ScriptError(n, why)
  const kinds = KINDS.filter(k => k in v)
  if (kinds.length !== 1) throw new ScriptError(n, kinds.length ? `a step does one thing; this one has ${kinds.join(' and ')}` : `the step names no move (one of ${KINDS.join(', ')})`)
  const kind = kinds[0]!
  keys(v, [...COMMON, ...OWN[kind]], `the ${kind} step`, n)
  if (typeof v.caption !== 'string' || !v.caption.trim()) throw new ScriptError(n, 'the step has no caption (every step says what it does in plain words)')
  if (v.id !== undefined) {
    if (typeof v.id !== 'string' || !NAME.test(v.id)) throw new ScriptError(n, 'id must be a name (letters, digits, _ . -)')
    if (ids.has(v.id)) throw new ScriptError(n, `id \`${v.id}\` is used by an earlier step`)
    ids.add(v.id)
  }
  for (const k of ['duration', 'hold'] as const) {
    const d = v[k]
    if (d !== undefined && (typeof d !== 'number' || !Number.isFinite(d) || d < 0 || (k === 'duration' && d === 0))) throw new ScriptError(n, `${k} must be a ${k === 'duration' ? 'positive' : 'non-negative'} number of ms`)
  }
  if (v.marks !== undefined) {
    if (!isObj(v.marks)) throw new ScriptError(n, 'marks must be an object of named points')
    for (const [name, p] of Object.entries(v.marks)) {
      if (!NAME.test(name)) throw new ScriptError(n, `mark \`${name}\` is not a name`)
      point(p, `marks.${name}`, n)
    }
  }
  switch (kind) {
    case 'fold':
      if (v.fold !== 'valley' && v.fold !== 'mountain') throw new ScriptError(n, 'fold must be `valley` or `mountain`')
      axiom(v.line, 'line', n)
      if (v.layers !== undefined && v.layers !== 'top' && v.layers !== 'all' && !(Number.isInteger(v.layers) && (v.layers as number) >= 1)) throw new ScriptError(n, 'layers must be `top`, `all` or a count from 1')
      if (v.moving !== undefined) point(v.moving, 'moving', n)
      break
    case 'unfold':
      if (!(typeof v.unfold === 'string' || (Number.isInteger(v.unfold) && (v.unfold as number) >= 1))) throw new ScriptError(n, 'unfold must name an earlier step by its id or its number')
      break
    case 'reverse':
      if (v.reverse !== 'inside' && v.reverse !== 'outside') throw new ScriptError(n, 'reverse must be `inside` or `outside`')
      point(v.flap, 'flap', n)
      axiom(v.line, 'line', n)
      break
    case 'squash': point(v.squash, 'squash', n); break
    case 'petal': point(v.petal, 'petal', n); break
    case 'rabbitEar':
      if (!Array.isArray(v.rabbitEar) || v.rabbitEar.length !== 3) throw new ScriptError(n, 'rabbitEar must be a triangle: three points')
      v.rabbitEar.forEach((p, i) => point(p, `rabbitEar[${i}]`, n))
      break
    case 'turnOver':
      if (v.turnOver !== true) throw new ScriptError(n, 'turnOver must be true')
      break
    case 'rotate':
      if (typeof v.rotate !== 'number' || !Number.isFinite(v.rotate) || v.rotate === 0) throw new ScriptError(n, 'rotate must be a non-zero number of degrees')
      break
    case 'collapse':
      if (!BASES.includes(v.collapse as BaseName)) throw new ScriptError(n, `collapse must name a base: ${BASES.join(', ')}`)
      break
  }
}

function libraryMeta(v: unknown): void {
  if (!isObj(v)) throw new ScriptError(null, 'library must be an object (kind, base, moves, steps, difficulty, traditional, references)')
  const all = ['kind', 'base', 'moves', 'steps', 'difficulty', 'traditional', 'permission', 'references']
  keys(v, all, 'library', null)
  for (const k of all) if (k !== 'permission' && !(k in v)) throw new ScriptError(null, `library has no \`${k}\``)
  if (!MODEL_KINDS.includes(v.kind as ModelKind)) throw new ScriptError(null, `library.kind must be one of ${MODEL_KINDS.join(', ')}`)
  if (!MODEL_BASES.includes(v.base as ModelBase)) throw new ScriptError(null, `library.base must be one of ${MODEL_BASES.join(', ')}`)
  if (!Array.isArray(v.moves) || !v.moves.every(m => typeof m === 'string' && (KINDS as readonly string[]).includes(m))) throw new ScriptError(null, `library.moves must be a list of step kinds (${KINDS.join(', ')})`)
  if (!Number.isInteger(v.steps) || (v.steps as number) < 1) throw new ScriptError(null, 'library.steps must be the number of steps')
  if (!DIFFICULTIES.includes(v.difficulty as Difficulty)) throw new ScriptError(null, `library.difficulty must be one of ${DIFFICULTIES.join(', ')}`)
  if (typeof v.traditional !== 'boolean') throw new ScriptError(null, 'library.traditional must be true or false')
  if (v.permission !== undefined && typeof v.permission !== 'string') throw new ScriptError(null, 'library.permission must be a string')
  if (!v.traditional && !(typeof v.permission === 'string' && v.permission.trim())) throw new ScriptError(null, 'a model that is not traditional needs its designer\'s written permission in library.permission (docs/library.md, the rights rule)')
  if (!Array.isArray(v.references) || !v.references.length || !v.references.every(r => typeof r === 'string' && /^https:\/\/\S+$/.test(r))) throw new ScriptError(null, 'library.references must list at least one https URL the step order was checked against')
}

/** The script checked against the format: returned typed, or a `ScriptError` naming the step and the fault. */
export function validateScript(json: unknown): Script {
  if (!isObj(json)) throw new ScriptError(null, 'a script is a JSON object')
  if (!('orkami' in json)) throw new ScriptError(null, 'no `orkami` version (this engine reads `"orkami": 1`)')
  if (json.orkami !== SCRIPT_VERSION) throw new ScriptError(null, `version ${JSON.stringify(json.orkami)} is not one this engine reads (it reads ${SCRIPT_VERSION})`)
  keys(json, ['orkami', 'name', 'title', 'source', 'paper', 'landmarks', 'library', 'steps'], 'the script', null)
  if (json.library !== undefined) libraryMeta(json.library)
  for (const k of ['name', 'title', 'source'] as const) if (json[k] !== undefined && typeof json[k] !== 'string') throw new ScriptError(null, `${k} must be a string`)
  if (json.paper !== undefined) {
    if (!isObj(json.paper)) throw new ScriptError(null, 'paper must be an object')
    keys(json.paper, ['shape', 'front', 'back'], 'paper', null)
    const shape = json.paper.shape
    if (shape !== undefined && (typeof shape !== 'string' || !(shape === 'square' || /^\d+(\.\d+)?:\d+(\.\d+)?$/.test(shape)) || /^0+(\.0+)?:|:0+(\.0+)?$/.test(shape))) throw new ScriptError(null, 'paper.shape must be `square` or `w:h` with positive numbers')
    for (const k of ['front', 'back'] as const) if (json.paper[k] !== undefined && typeof json.paper[k] !== 'string') throw new ScriptError(null, `paper.${k} must be a string`)
  }
  if (json.landmarks !== undefined) {
    if (!isObj(json.landmarks)) throw new ScriptError(null, 'landmarks must be an object of named points')
    for (const [name, p] of Object.entries(json.landmarks)) {
      if (!NAME.test(name)) throw new ScriptError(null, `landmark \`${name}\` is not a name`)
      if ((BUILT_IN as readonly string[]).includes(name)) throw new ScriptError(null, `landmark \`${name}\` is built in; give yours another name`)
      point(p, `landmarks.${name}`, null)
    }
  }
  if (!Array.isArray(json.steps) || !json.steps.length) throw new ScriptError(null, 'steps must be a list of at least one step')
  const ids = new Set<string>()
  json.steps.forEach((s, i) => scriptStep(s, i + 1, ids))
  return json as unknown as Script
}
