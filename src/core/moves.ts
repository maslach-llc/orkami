// The moves (docs/study/01-how-paper-folds.md 3.11; docs/study/04-models-in-steps.md sections 1,
// 2 and 5; docs/design/01-decisions.md D21, D22): folds made on a flap that is already folded,
// each written as one step of a model for an author who names only the flap and the line. A move
// cuts its creases through the layers it acts on (`throughFold`, `splitPattern`), works out where
// every face ends in the flat image (each part of the paper turned about its crease, a half turn
// toward the visitor or away), reads every crease's end angle from those places, and hands the
// step to `model()`, which finds the rigid path (D20) or refuses the move.
//
//   inside reverse fold                    squash fold                 petal fold
//
//        spine                                  H (hinge)               P* (the point)
//   -----*======= tip    ->   ----*                 |                   /|\
//         \  pushed in             \\ tip           |  b (bisector)    / | \    K1, K2 the kite
//          line                     between         | /               /  |  \   lines from P*,
//   the tip turns between its own   layers          |/  S (spine)    P1--+--P2  L the line the
//   layers; the spine reverses over                 O                    O      point lifts on
//   the pushed part: one degree-4
//   vertex v per spine, the spine     the flap stands up on H, opens on
//   first opening flat at v (D21)     S and is pressed flat with S on H
//
//   rabbit ear on triangle a b c: the bisectors a-I, b-I, c-I to the incenter I and I-F, F the
//   foot on b-c: corner b lies down on a-c, the ear (on b-c) stands on I-F and lies toward c.
//
// Fold and unfold order: each move is one step; unfolding it is the step played back. A reverse
// fold and a squash pass a waypoint (`Step.via`): the reverse fold its flat vertex (the flap's
// spine opened flat, the only place the spine-folded and the reversed branches of a degree-4
// vertex meet), the squash its flap standing up on its hinge. The petal and the rabbit ear are
// one rigid motion each (study 04, section 1).
import { apply, invert, reflect, type Pt } from './affine.ts'
import { area, centroid, cross, overlaps, tolerance, treeCreases, type Crease, type CreaseId, type Face, type FaceId, type Fold } from './fold.ts'
import { faceNormal } from './light.ts'
import { model, modelPose, stepsOf, type Model, type Step } from './model.ts'
import { dihedral, poseAngles, type FacePose, type Pose } from './pose.ts'
import { multiply, rotation, type Mat4 } from './space.ts'
import { carrySteps, chord, keyImage, lineThrough, sideOf, splitPattern, throughFold, type Cut, type FaceImage, type ImageLine } from './through.ts'
import { hingeTree } from './tree.ts'

/** A flap of a folded state: faces hinged to the rest of the model by creases on one line of the image, at least one of them folded. */
export interface Flap {
  /** Its faces, joined by `+`, the top layer first: how an author or the playground names it. */
  id: string
  /** Its faces, the top layer first. */
  faces: FaceId[]
  /** The creases on the line joining it to the rest. */
  hinges: CreaseId[]
  /** The hinge line in the image, and the extent of its hinges along it. */
  line: ImageLine
  ends: [Pt, Pt]
  /** Whether it can turn toward the visitor (nothing outside it lies over it) or away (nothing under it). */
  free: { front: boolean; back: boolean }
}

/** What a move gives: its step, the model extended with its creases and the step (inserted at `atStep`), and the creases it made. */
export interface MoveResult {
  step: Step
  model: Model
  creases: CreaseId[]
}

/** A flap given by its id (`flaps()`), its faces, or itself. */
export type FlapRef = Flap | string | FaceId[]

const FLAT = 1e-6
/** How short of a half turn the end state's parts are turned to read each crease's sign, and how near a half turn or flat each end angle must be to count as one. */
const NEAR = 1e-3, SNAP = 0.02

const collinear = (l: ImageLine, p: Pt, tol: number) => Math.abs(sideOf(l, p)) <= tol
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]]
const along = (l: ImageLine, p: Pt) => (p[0] - l.point[0]) * l.dir[0] + (p[1] - l.point[1]) * l.dir[1]

/** The faces whose images share area with `id`'s and lie over it (`dir` 1) or under it (-1). */
function covering(image: Record<FaceId, FaceImage>, id: FaceId, others: FaceId[], dir: 1 | -1, tol: number): FaceId | null {
  const me = image[id]!
  for (const o of others) {
    const im = image[o]!
    if ((im.layer - me.layer) * dir > 0 && overlaps(me.pts, im.pts, tol)) return o
  }
  return null
}

/**
 * The flaps of keyframe `atStep`: for every line of the image holding a folded crease, the face
 * sets the creases on it cut off from the root, each with its hinges and whether it is free to
 * turn toward the visitor or away (a flap with a face outside it lying over one of its faces is
 * pinned on that side). A move names one of them.
 */
export function flaps(m: Model, atStep: number, options: { root?: boolean } = {}): Flap[] {
  const image = keyImage(m, atStep)
  const key = m.keys[atStep]!
  const tol = tolerance(m) * 10
  const sheet = m.faces.filter(f => !f.page)
  const segs = m.creases.filter(c => image[c.parent] && image[c.child]).map(c => ({ c, a: apply(image[c.parent]!.map, c.a), b: apply(image[c.parent]!.map, c.b) }))
  const lines: ImageLine[] = []
  const out: Flap[] = []
  const seen = new Set<string>()
  for (const s of segs) {
    if (Math.abs(Math.abs(key[s.c.id] ?? 0) - Math.PI) > FLAT) continue
    if (lines.some(l => collinear(l, s.a, tol) && collinear(l, s.b, tol))) continue
    const line = lineThrough(s.a, s.b)
    lines.push(line)
    const on = new Set(segs.filter(t => collinear(line, t.a, tol) && collinear(line, t.b, tol)).map(t => t.c.id))
    // The faces the rest of the creases join
    const comp = new Map<FaceId, number>()
    let n = 0
    for (const f of m.faces) {
      if (comp.has(f.id)) continue
      const q = [f.id]
      comp.set(f.id, n)
      while (q.length) {
        const id = q.shift()!
        for (const c of m.creases) {
          if (on.has(c.id)) continue
          const o = c.parent === id ? c.child : c.child === id ? c.parent : null
          if (o && !comp.has(o)) { comp.set(o, n); q.push(o) }
        }
      }
      n++
    }
    const rootComp = comp.get(m.root)!
    for (let k = 0; k < n; k++) {
      if (k === rootComp && !options.root) continue
      const faces = m.faces.filter(f => comp.get(f.id) === k).map(f => f.id)
      const hinges = [...on].filter(id => { const c = m.creases.find(c => c.id === id)!; return (comp.get(c.parent) === k) !== (comp.get(c.child) === k) })
      // A flap hangs on a folded hinge: paper cut off only by flat creases on the line (a crease made
      // and unfolded) lies in the sheet, it is no flap
      if (!hinges.some(h => Math.abs(Math.abs(key[h] ?? 0) - Math.PI) <= FLAT)) continue
      faces.sort((a, b) => image[b]!.layer - image[a]!.layer)
      const id = faces.join('+')
      if (seen.has(id)) continue
      seen.add(id)
      const pts = hinges.flatMap(h => { const s2 = segs.find(t => t.c.id === h)!; return [s2.a, s2.b] })
      pts.sort((p, q) => along(line, p) - along(line, q))
      const rest = sheet.map(f => f.id).filter(f => comp.get(f) !== k)
      const free = {
        front: faces.every(f => !covering(image, f, rest, 1, tol)),
        back: faces.every(f => !covering(image, f, rest, -1, tol)),
      }
      out.push({ id, faces, hinges, line, ends: [pts[0]!, pts[pts.length - 1]!], free })
    }
  }
  return out
}

/**
 * The flap a reverse fold on `line` acts on when no flap of `flaps()` holds it: the paper on the
 * tip's side of the line (the side of `at`), folded on a spine the line crosses (creases at a half
 * turn on one image line), one side of that spine. A neck reverse folded up out of a bird base is
 * one: its layers are joined to the body across the line it was reversed on, so no line of the image
 * cuts it off whole, but its tip hangs on its spine like any flap. Null when the line crosses no
 * folded spine there. Of two spines the line crosses, the one nearest `at`.
 */
export function spineFlap(m: Model, atStep: number, line: ImageLine, at: Pt, onSheet?: Pt): Flap | null {
  const image = keyImage(m, atStep)
  const key = m.keys[atStep]!
  const tol = tolerance(m) * 10
  const s = Math.sign(sideOf(line, at))
  if (!s) return null
  const seg = (c: { parent: FaceId; a: Pt; b: Pt }) => [apply(image[c.parent]!.map, c.a), apply(image[c.parent]!.map, c.b)] as [Pt, Pt]
  // Folded creases the line crosses, nearest `at` first
  const crossing = m.creases.filter(c => image[c.parent] && image[c.child] && Math.abs(Math.abs(key[c.id] ?? 0) - Math.PI) <= FLAT).map(c => {
    const [a, b] = seg(c)
    const da = sideOf(line, a), db = sideOf(line, b)
    if (!((da > tol && db < -tol) || (da < -tol && db > tol))) return null
    const x = meetLines(line, lineThrough(a, b))!
    return { c, a, b, d: Math.hypot(x[0] - at[0], x[1] - at[1]) }
  }).filter(<T>(v: T | null): v is T => v !== null)
  // A sheet point on a crease names that crease's line of the sheet as the spine
  const holdsPt = (c: Crease) => !!onSheet && Math.abs(cross(sub(c.b, c.a), sub(onSheet, c.a))) / (Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]) || 1) <= tol
  // nearest the point along the sheet first (two legs' spines lie on one diagonal of the sheet)
  const sheetGap = (c: Crease) => {
    if (!onSheet) return 0
    const u = sub(c.b, c.a), l2 = u[0] * u[0] + u[1] * u[1] || 1
    const t = Math.max(0, Math.min(1, ((onSheet[0] - c.a[0]) * u[0] + (onSheet[1] - c.a[1]) * u[1]) / l2))
    return Math.hypot(c.a[0] + u[0] * t - onSheet[0], c.a[1] + u[1] * t - onSheet[1])
  }
  crossing.sort((u, w) => Number(holdsPt(w.c)) - Number(holdsPt(u.c)) || sheetGap(u.c) - sheetGap(w.c) || u.d - w.d)
  const sheet = m.faces.filter(f => !f.page)
  for (const first of crossing) {
    const S = lineThrough(first.a, first.b)
    // The spine: the creases on its image line that are also on its line of the sheet (others folded
    // onto the same image line, a narrowed edge, join the layers of one side)
    const sheetLine = lineThrough(first.c.a, first.c.b)
    // (cut along the whole of that line of the sheet: a tip reversed on it before lies elsewhere in the image)
    const onSheetLine = new Set(m.creases.filter(c => collinear(sheetLine, c.a, tol) && collinear(sheetLine, c.b, tol)).map(c => c.id))
    const onS = new Set([...onSheetLine].filter(id => { const c = m.creases.find(c => c.id === id)!; if (!image[c.parent] || !image[c.child]) return false; const [a, b] = seg(c); return collinear(S, a, tol) && collinear(S, b, tol) }))
    // The tip region: faces with paper on the tip's side, joined there by creases off the spine line
    const inTip = (id: FaceId) => { const im = image[id]; return !!im && (chord(im.pts, line, tol) !== null || Math.sign(sideOf(line, centroid(im.pts))) === s) }
    const comp = new Map<FaceId, number>()
    let n = 0
    for (const f of sheet) {
      if (comp.has(f.id) || !inTip(f.id)) continue
      const q = [f.id]
      comp.set(f.id, n)
      while (q.length) {
        const id = q.shift()!
        for (const c of m.creases) {
          if (onSheetLine.has(c.id)) continue
          const o = c.parent === id ? c.child : c.child === id ? c.parent : null
          if (!o || comp.has(o) || !inTip(o)) continue
          const [a, b] = seg(c)
          if (!(sideOf(line, a) * s > tol || sideOf(line, b) * s > tol)) continue
          comp.set(o, n)
          q.push(o)
        }
      }
      n++
    }
    const c0 = first.c
    const k0 = comp.get(c0.parent), k1 = comp.get(c0.child)
    if (k0 === undefined || k1 === undefined || k0 === k1) continue
    // The flap: the side of the spine away from the root, else the one on top
    const sideFaces = (k: number) => sheet.filter(f => comp.get(f.id) === k).map(f => f.id)
    const A = sideFaces(k0), B = sideFaces(k1)
    const layerOf = (ids: FaceId[]) => ids.reduce((v, id) => v + image[id]!.layer, 0) / ids.length
    const faces = A.includes(m.root) ? B : B.includes(m.root) ? A : layerOf(A) >= layerOf(B) ? A : B
    const other = faces === A ? B : A
    const hinges = [...onS].filter(id => { const c = m.creases.find(c => c.id === id)!; return (faces.includes(c.parent) && other.includes(c.child)) || (faces.includes(c.child) && other.includes(c.parent)) })
    if (!hinges.length) continue
    faces.sort((a, b) => image[b]!.layer - image[a]!.layer)
    const pts = hinges.flatMap(h => seg(m.creases.find(c => c.id === h)!))
    pts.sort((p, q) => along(S, p) - along(S, q))
    // Free on a side when no paper of the tip's side outside the two halves lies over it there (the
    // tip turns in between the halves or around them, not through the rest of the model)
    const rest = sheet.map(f => f.id).filter(id => !faces.includes(id) && !other.includes(id) && inTip(id))
    const tipPart: Record<FaceId, FaceImage> = {}
    for (const id of [...faces, ...rest]) tipPart[id] = { ...image[id]!, pts: halfPlane(image[id]!.pts, line, s) }
    const shown = (ids: FaceId[]) => ids.filter(id => tipPart[id]!.pts.length >= 3)
    const free = { front: shown(faces).every(f => !covering(tipPart, f, shown(rest), 1, tol)), back: shown(faces).every(f => !covering(tipPart, f, shown(rest), -1, tol)) }
    return { id: faces.join('+'), faces, hinges, line: S, ends: [pts[0]!, pts[pts.length - 1]!], free }
  }
  return null
}

/** The part of a convex polygon on side `s` of a line (Sutherland-Hodgman against one edge). */
function halfPlane(pts: Pt[], l: ImageLine, s: number): Pt[] {
  const out: Pt[] = []
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!, b = pts[(i + 1) % pts.length]!
    const da = sideOf(l, a) * s, db = sideOf(l, b) * s
    if (da >= 0) out.push(a)
    if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]) }
  }
  return out
}

/** The flap a move names, checked free to move. */
function resolveFlap(m: Model, atStep: number, ref: FlapRef, move: string): Flap {
  const all = flaps(m, atStep)
  const want = typeof ref === 'string' ? ref : Array.isArray(ref) ? [...ref].sort().join('+') : ref.id
  const flap = all.find(f => f.id === want || [...f.faces].sort().join('+') === want) ?? (typeof ref === 'object' && !Array.isArray(ref) ? ref : undefined)
  if (!flap) throw new Error(`${move}: no flap ${want} at keyframe ${atStep} (the flaps there: ${all.map(f => f.id).join(', ') || 'none'})`)
  if (!flap.free.front && !flap.free.back) {
    const image = keyImage(m, atStep)
    const rest = m.faces.filter(f => !f.page && !flap.faces.includes(f.id)).map(f => f.id)
    const over = flap.faces.map(f => covering(image, f, rest, 1, tolerance(m) * 10)).find(Boolean)
    throw new Error(`${move}: flap ${flap.id} is pinned at keyframe ${atStep}: face ${over} lies over it and the paper under it holds it from behind`)
  }
  return flap
}

/** Where two image lines meet, or null when they are parallel. */
function meetLines(l: ImageLine, k: ImageLine): Pt | null {
  const den = cross(l.dir, k.dir)
  if (Math.abs(den) < 1e-12) return null
  const w: Pt = [k.point[0] - l.point[0], k.point[1] - l.point[1]]
  const t = cross(w, k.dir) / den
  return [l.point[0] + l.dir[0] * t, l.point[1] + l.dir[1] * t]
}

/** A half turn (short by NEAR, so the side reads) or a quarter turn of the image about a line, toward the visitor (`toward` 1) or away for a part whose image holds `at`. */
function turn(l: ImageLine, at: Pt, toward: number, angle = Math.PI - NEAR): Mat4 {
  const s = Math.sign(sideOf(l, at))
  if (!s) throw new Error('a part to turn lies on its own crease line')
  return rotation([l.point[0], l.point[1], 0], [l.dir[0], l.dir[1], 0], toward * s * angle)
}

/** Every crease's signed angle with the faces placed by `mats` (each face's matrix from the flat sheet). */
function anglesOf(fold: Fold, mats: Record<FaceId, Mat4>): Record<CreaseId, number> {
  const faces: Pose['faces'] = {}
  for (const f of fold.faces) faces[f.id] = { id: f.id, matrix: mats[f.id]!, chain: [], pts: [], normal: faceNormal(f.pts, mats[f.id]!) } as FacePose
  const out: Record<CreaseId, number> = {}
  for (const c of fold.creases) out[c.id] = dihedral(fold, c, faces)
  return out
}

/** End angles read off a state turned short of flat: each snapped to 0 or +-pi, or the move does not end flat. */
function snapFlat(angles: Record<CreaseId, number>, move: string): Record<CreaseId, number> {
  const out: Record<CreaseId, number> = {}
  for (const [id, a] of Object.entries(angles)) {
    if (Math.abs(a) < SNAP) out[id] = 0
    else if (Math.abs(a) > Math.PI - SNAP) out[id] = Math.sign(a) * Math.PI
    else throw new Error(`${move} does not end flat: crease ${id} ends at ${(a * 180 / Math.PI).toFixed(2)} degrees`)
  }
  return out
}

/** The creases whose end angle differs from keyframe k's. */
function changed(m: Model, k: number, target: Record<CreaseId, number>): Record<CreaseId, number> {
  const key = m.keys[k]!
  const out: Record<CreaseId, number> = {}
  for (const c of m.creases) {
    const t = target[c.id]!
    const d = t - (key[c.id] ?? 0)
    // A crease at a half turn reads as either sign: unchanged unless it really turned
    if (Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) > 1e-6) out[c.id] = t
  }
  return out
}

/** The pose matrices at keyframe k. */
const keyMats = (m: Model, k: number): Record<FaceId, Mat4> => {
  const p = poseAngles(m, m.keys[k]!, hingeTree(m))
  return Object.fromEntries(m.faces.map(f => [f.id, p.faces[f.id]!.matrix]))
}

/** The image centroid of face `id` at keyframe k of `m`. */
const imageCentroid = (image: Record<FaceId, FaceImage>, id: FaceId) => centroid(image[id]!.pts)

/** The tree creases a step moves, but its driver: the general solver finds them (D20), and a D10 base the step crosses is not closed by bisection. */
const solveAllBut = (m: Model, moves: Record<CreaseId, number>, drivers: CreaseId[]) => treeCreases(m).map(c => c.id).filter(id => id in moves && !drivers.includes(id))

/** The model with `step` inserted at `atStep`, built and so checked. */
function withStep(m: Model, atStep: number, step: Step, move: string): Model {
  const steps = stepsOf(m)
  steps.splice(atStep, 0, step)
  const { steps: _s, keys: _k, stacks: _st, ...pattern } = m
  try {
    return model(pattern, steps)
  } catch (e) {
    throw new Error(`${move}: the paper has no rigid path for it: ${(e as Error).message}`)
  }
}

const checkStep = (m: Model, atStep: number) => {
  if (!Number.isInteger(atStep) || atStep < 0 || atStep > m.steps.length) throw new Error(`no keyframe ${atStep}: the model has ${m.steps.length} steps`)
}

/** Which of the faces of `after` came from each face of the model before a cut: a map from every new id to its old one. */
function lineage(pieces: Record<FaceId, FaceId[]>, prev?: Map<FaceId, FaceId>): Map<FaceId, FaceId> {
  const out = new Map<FaceId, FaceId>()
  for (const [old, ids] of Object.entries(pieces)) for (const id of ids) out.set(id, prev?.get(old) ?? old)
  return out
}
const through2pieces = (p: Record<FaceId, { stay: FaceId; moving: FaceId }>, faces: Face[]): Record<FaceId, FaceId[]> => {
  const out: Record<FaceId, FaceId[]> = {}
  for (const f of faces) out[f.id] = [f.id]
  for (const [old, { stay, moving }] of Object.entries(p)) out[old] = [stay, moving]
  return out
}

// --- a plain fold through layers

export interface FlatFoldOptions {
  /** A point of the image on the side that turns (default: away from the root). */
  side?: Pt
  /** The layers it acts on (default every layer the line crosses, and what is joined to them beyond it). */
  faces?: FaceId[]
  /** V the moving side turns toward the visitor (default), M away. */
  sense?: 'V' | 'M'
  tag?: string
  name?: string
}

/** A valley or mountain fold through layers along an image line (D22): the moving side turns a half turn about it. The fold every move is made of, and a step of its own (a kite fold, folding a model in half). */
export function flatFold(m: Model, atStep: number, line: ImageLine, options: FlatFoldOptions = {}): MoveResult {
  checkStep(m, atStep)
  const sense = options.sense ?? 'V'
  const toward = sense === 'V' ? 1 : -1
  // On a crease made before (a fold and unfold): the line runs along the layers' own creases and cuts
  // none, so the paper folds on them as it is
  if (options.faces?.length && options.side) {
    const image = keyImage(m, atStep)
    const tol = tolerance(m) * 10
    if (options.faces.every(id => image[id] && !chord(image[id]!.pts, line, tol))) {
      const s = Math.sign(sideOf(line, options.side))
      const moving = options.faces.filter(id => Math.sign(sideOf(line, centroid(image[id]!.pts))) === s)
      if (!moving.length) throw new Error('the fold line crosses none of the layers it acts on, and none lies on its moving side')
      if (moving.includes(m.root)) throw new Error(`the fold would move the root ${m.root} whole: give the other side, or a line that cuts the flap off`)
      const mats = keyMats(m, atStep)
      for (const id of moving) mats[id] = multiply(turn(line, imageCentroid(image, id), toward), mats[id]!)
      const moves = changed(m, atStep, snapFlat(anglesOf(m, mats), 'the fold'))
      if (!Object.keys(moves).length) throw new Error('the fold moves no crease')
      const step: Step = { name: options.name ?? (sense === 'V' ? 'valley fold' : 'mountain fold'), moves }
      return { step, model: withStep(m, atStep, step, 'the fold'), creases: [] }
    }
  }
  const r = throughFold(m, atStep, line, sense, { faces: options.faces, side: options.side, tag: options.tag ?? `v${atStep}` })
  const m2 = r.model
  const image = keyImage(m2, atStep)
  const mats = keyMats(m2, atStep)
  for (const id of r.moving) mats[id] = multiply(turn(line, imageCentroid(image, id), toward), mats[id]!)
  const moves = changed(m2, atStep, snapFlat(anglesOf(m2, mats), 'the fold'))
  const step: Step = { name: options.name ?? (sense === 'V' ? 'valley fold' : 'mountain fold'), moves }
  return { step, model: withStep(m2, atStep, step, 'the fold'), creases: Object.values(r.creases) }
}

// --- inside and outside reverse fold

export interface ReverseOptions {
  /** Inside (the tip pushed in between the flap's own layers, default) or outside (wrapped around them). */
  inside?: boolean
  /** A point of the image on the tip's side of the line (default: the side the line cuts the smaller part off). */
  tip?: Pt
  tag?: string
}

/**
 * Inside or outside reverse fold (study 01, 3.11): `flap` is folded on its spine (every hinge at
 * a half turn); the line crosses the spine and cuts off its tip, through the flap and the layers
 * it is folded on. The spine reverses sign over the pushed part, each layer gets the line's
 * segment, the flap's half turning toward its partner (inside) or away (outside) and the
 * partner's half the other way. The step passes its flat vertex (D21): the flap's spine opens
 * flat, then the reverse branch folds and the spine closes again.
 */
export function reverseFold(m: Model, atStep: number, flap: FlapRef, line: ImageLine, options: ReverseOptions = {}): MoveResult {
  const inside = options.inside ?? true
  const move = `${inside ? 'inside' : 'outside'} reverse fold`
  checkStep(m, atStep)
  const f = resolveFlap(m, atStep, flap, move)
  const key = m.keys[atStep]!
  const tol = tolerance(m) * 10
  const image = keyImage(m, atStep)
  // The spine: the flap's hinges folded at a half turn. A flap may also hang on a hinge lying flat
  // further along the line (a leg of the bird base hangs on its folded spine and on the petal's
  // flat centre line); the line must cross the folded part, and only that part reverses and opens
  const spine = f.hinges.filter(h => Math.abs(Math.abs(key[h] ?? 0) - Math.PI) <= FLAT)
  const loose = f.hinges.find(h => !spine.includes(h))
  if (!spine.length) throw new Error(`${move}: flap ${f.id} is not folded on its spine (hinge ${loose} is at ${((key[loose!] ?? 0) * 180 / Math.PI).toFixed(2)} degrees)`)
  const spineAt = spine.flatMap(h => { const c = m.creases.find(c => c.id === h)!; return [along(f.line, apply(image[c.parent]!.map, c.a)), along(f.line, apply(image[c.parent]!.map, c.b))] })
  const v = meetLines(line, f.line)
  const t0 = Math.min(...spineAt), t1 = Math.max(...spineAt)
  if (!v || along(f.line, v) <= t0 + tol || along(f.line, v) >= t1 - tol) {
    if (loose && v && along(f.line, v) > along(f.line, f.ends[0]) + tol && along(f.line, v) < along(f.line, f.ends[1]) - tol) throw new Error(`${move}: flap ${f.id} is not folded on its spine where the line crosses it (hinge ${loose} is at ${((key[loose] ?? 0) * 180 / Math.PI).toFixed(2)} degrees)`)
    throw new Error(`${move}: the line does not cross flap ${f.id}'s spine between its ends`)
  }
  const n: Pt = [-line.dir[1], line.dir[0]]
  const sides: Pt[] = [[v[0] + n[0], v[1] + n[1]], [v[0] - n[0], v[1] - n[1]]]
  // The tip: the side whose part, the flap and what it is joined to there, is the smaller
  const cutOff = (side: Pt) => {
    const s = Math.sign(sideOf(line, side))
    let a = 0
    for (const id of m.faces.map(x => x.id)) {
      const im = image[id]
      if (!im) continue
      const c = chord(im.pts, line, tol)
      const pts = im.pts.filter(p => sideOf(line, p) * s > tol)
      if (c) a += Math.abs(area([...pts, c[0], c[1]].sort((p, q) => Math.atan2(p[1] - v[1], p[0] - v[0]) - Math.atan2(q[1] - v[1], q[0] - v[0]))))
    }
    return a
  }
  // A flap hanging on a flat hinge too: the tip is the free end of its folded spine, away from the flat part
  const flatAt = loose ? (() => { const c = m.creases.find(c => c.id === loose)!; const a = apply(image[c.parent]!.map, c.a), b = apply(image[c.parent]!.map, c.b); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as Pt })() : null
  const tip = options.tip ?? (flatAt
    ? (Math.sign(sideOf(line, sides[0]!)) !== Math.sign(sideOf(line, flatAt)) ? sides[0]! : sides[1]!)
    : cutOff(sides[0]!) <= cutOff(sides[1]!) ? sides[0]! : sides[1]!)
  // The slant: at the flat vertex the spine-folded and the reversed branches of the degree-4 vertex
  // meet, and the reversed branch keeps the tip inside when the line leans toward the tip (an acute
  // angle with the spine on the tip's side), outside when it leans away
  const fc = centroid(f.faces.map(id => centroid(image[id]!.pts)))
  const into: Pt = Math.sign(sideOf(f.line, [v[0] + line.dir[0], v[1] + line.dir[1]])) === Math.sign(sideOf(f.line, fc)) ? line.dir : [-line.dir[0], -line.dir[1]]
  const toTip: Pt = Math.sign(sideOf(line, [v[0] + f.line.dir[0], v[1] + f.line.dir[1]])) === Math.sign(sideOf(line, tip)) ? f.line.dir : [-f.line.dir[0], -f.line.dir[1]]
  const cos = into[0] * toTip[0] + into[1] * toTip[1]
  const deg = Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI
  if (Math.abs(cos) < 1e-6) throw new Error(`${move}: the line meets flap ${f.id}'s spine square; a reverse fold's line slants across it`)
  if (inside !== cos > 0) throw new Error(`${move}: the line meets flap ${f.id}'s spine at ${deg.toFixed(1)} degrees on the tip's side; an inside reverse fold needs under 90 and an outside one over 90, or the paper has no rigid path through the flat vertex (D21)`)
  const flapLayer = f.faces.reduce((s, id) => s + image[id]!.layer, 0) / f.faces.length
  // The partner: what the flap is folded on, under or over it
  const partnerOf = (ids: FaceId[]) => ids.filter(id => !f.faces.includes(id))
  const probe = throughProbe(m, atStep, line, tip, f.faces)
  const partner = partnerOf(probe)
  if (!partner.length) throw new Error(`${move}: the line cuts flap ${f.id} alone; a reverse fold cuts the flap and the layers it is folded on`)
  const partnerLayer = partner.reduce((s, id) => s + image[id]!.layer, 0) / partner.length
  const flapAbove = flapLayer > partnerLayer
  // Toward the partner is away from the visitor for a flap on top
  const flapSense = (inside ? (flapAbove ? -1 : 1) : (flapAbove ? 1 : -1))
  const senses: Record<FaceId, 'V' | 'M'> = {}
  for (const id of probe) senses[id] = (f.faces.includes(id) ? flapSense : -flapSense) > 0 ? 'V' : 'M'
  const r = throughFold(m, atStep, line, senses, { faces: probe, side: tip, tag: options.tag ?? `r${atStep}` })
  const m2 = r.model
  const im2 = keyImage(m2, atStep)
  const mats = keyMats(m2, atStep)
  const origin = lineage(through2pieces(r.pieces, m.faces))
  for (const id of r.moving) {
    const sense = f.faces.includes(origin.get(id) ?? id) ? flapSense : -flapSense
    mats[id] = multiply(turn(line, imageCentroid(im2, id), sense), mats[id]!)
  }
  const target = snapFlat(anglesOf(m2, mats), move)
  // The spine over the pushed part reverses: its two layers each turned a half turn, opposite ways, so their own placing cannot tell the sign
  const key2 = m2.keys[atStep]!
  const movingSet = new Set(r.moving)
  // (all of the spine's line of the sheet over the tip: a head reversed on it before lies elsewhere in the image, and turns over with it)
  const spineLines = spine.map(h => { const c = m.creases.find(c => c.id === h)!; return lineThrough(c.a, c.b) })
  for (const c of m2.creases) {
    if (!spineLines.some(l => collinear(l, c.a, tol) && collinear(l, c.b, tol))) continue
    if (Math.abs(key2[c.id] ?? 0) > FLAT && movingSet.has(c.parent) && movingSet.has(c.child)) target[c.id] = -(key2[c.id] ?? 0)
  }
  const moves = changed(m2, atStep, target)
  // The waypoint: the flap opened flat on its spine, the new creases still flat; from there every crease it opened goes to its end
  const via: Record<CreaseId, number> = {}
  for (const h of spine) for (const p of r.split[h] ?? [h]) { via[p] = 0; moves[p] = target[p]! }
  // A spine made of an earlier reverse fold's tip (a head on a neck) opens on through that fold's
  // vertex, where the spine runs straight on and its other two creases cannot stay folded with it
  // flat: the earlier fold opens back to its own waypoint, every crease it moved as it was there
  const made = new Set(Object.values(r.creases))
  const forced = openOnSpine(m2, key2, Object.keys(via)).filter(id => !made.has(id) && Math.abs(key2[id] ?? 0) > FLAT)
  for (let j = 1; j <= atStep; j++) {
    const st = m2.steps[j - 1]!
    if (!st.parts || !forced.some(id => id in st.moves)) continue
    const there = modelPose(m2, j - 1 + st.parts.at).angles
    for (const id of new Set([...Object.keys(st.moves), ...Object.keys(st.parts.first.step.moves)])) {
      if (id in via) continue
      via[id] = there[id] ?? 0
      moves[id] = target[id]!
    }
  }
  for (const id of forced) if (!(id in via)) { via[id] = 0; moves[id] = target[id]! }
  // Two reverse vertices on one spine leave the flat waypoint together, each on its reverse branch:
  // the creases off the spine lead (on the spine-folded branch they stay flat)
  let lead: CreaseId[] | undefined
  if (forced.length) {
    const sheetLines = Object.keys(via).filter(id => spine.some(h => (r.split[h] ?? [h]).includes(id))).map(id => { const c = m2.creases.find(c => c.id === id)!; return lineThrough(c.a, c.b) })
    const onSpine = (id: CreaseId) => { const c = m2.creases.find(c => c.id === id)!; return sheetLines.some(l => collinear(l, c.a, tol) && collinear(l, c.b, tol)) }
    lead = Object.keys(moves).filter(id => !onSpine(id))
  }
  // Driven by one of its new creases: the first layer's, else the next whose path the paper plays
  const madeIds = Object.values(r.creases)
  const first = r.creases[f.faces.find(id => r.creases[id])!]!
  const sets = [first, ...madeIds.filter(id => id !== first)].map(id => [id])
  return played(m2, atStep, move, sets, drivers => ({ name: move, via: { moves: via }, moves, solve: solveAllBut(m2, moves, drivers), ...(lead ? { lead } : {}) }), madeIds)
}

/**
 * The creases a spine opening flat opens with it: walking from `spine` along its line of the
 * sheet, at every interior vertex of degree 4 where the spine runs straight on (a reverse fold's
 * vertex), the continuation if folded and the vertex's two other creases; the walk stops at a
 * vertex of more creases.
 */
function openOnSpine(m: Model, key: Record<CreaseId, number>, spine: CreaseId[]): CreaseId[] {
  const tol = tolerance(m)
  const same = (p: Pt, q: Pt) => Math.hypot(p[0] - q[0], p[1] - q[1]) < tol
  const byId = new Map(m.creases.map(c => [c.id, c]))
  const boundary = (p: Pt) => p[0] < tol || p[1] < tol || p[0] > m.sheet.width - tol || p[1] > m.sheet.height - tol
  const out = new Set<CreaseId>(spine)
  const queue = [...spine]
  const seenV: Pt[] = []
  while (queue.length) {
    const c = byId.get(queue.shift()!)!
    const dir = [c.b[0] - c.a[0], c.b[1] - c.a[1]] as Pt
    for (const v of [c.a, c.b]) {
      if (boundary(v) || seenV.some(w => same(v, w))) continue
      seenV.push(v)
      const at = m.creases.filter(d => same(d.a, v) || same(d.b, v))
      if (at.length !== 4) continue
      const straight = at.filter(d => d.id !== c.id && Math.abs(cross(dir, [d.b[0] - d.a[0], d.b[1] - d.a[1]])) <= tol * Math.hypot(dir[0], dir[1]))
      if (straight.length !== 1) continue
      const on = straight[0]!
      for (const d of at) {
        if (out.has(d.id)) continue
        if (d.id === on.id && Math.abs(Math.abs(key[d.id] ?? 0) - Math.PI) > FLAT) continue
        out.add(d.id)
        if (d.id === on.id) queue.push(d.id)
      }
    }
  }
  return [...out].filter(id => !spine.includes(id))
}

/** The faces a fold on `line` from `seeds` acts on at keyframe k: the seeds' parts on `side` and every face joined to them there. */
function throughProbe(m: Model, k: number, line: ImageLine, side: Pt, seeds: FaceId[]): FaceId[] {
  // throughFold's own closure, without cutting: the faces it would move or cut
  const image = keyImage(m, k)
  const tol = tolerance(m) * 10
  const s = Math.sign(sideOf(line, side))
  const out = new Set<FaceId>()
  const q: FaceId[] = []
  const reach = (id: FaceId) => { const im = image[id]; return !!im && !m.faces.find(f => f.id === id)!.page && (chord(im.pts, line, tol) !== null || Math.sign(sideOf(line, centroid(im.pts))) === s) }
  for (const id of seeds) if (reach(id)) { out.add(id); q.push(id) }
  while (q.length) {
    const id = q.shift()!
    for (const c of m.creases) {
      const o = c.parent === id ? c.child : c.child === id ? c.parent : null
      if (!o || out.has(o) || !reach(o)) continue
      const a = apply(image[id]!.map, c.a), b = apply(image[id]!.map, c.b)
      const da = sideOf(line, a), db = sideOf(line, b)
      if (Math.abs(da) <= tol && Math.abs(db) <= tol) continue
      if (!(da * s > tol || db * s > tol)) continue
      out.add(o)
      q.push(o)
    }
  }
  return [...out]
}

// --- squash fold

/** A flap's two layers, joined on its spine: the creases inside it folded at a half turn, on one image line, and the faces on each side of them (the top layer, toward the side the flap is free on, first). */
function layersOf(m: Model, k: number, f: Flap, move: string) {
  const image = keyImage(m, k)
  const key = m.keys[k]!
  const tol = tolerance(m) * 10
  const inner = m.creases.filter(c => f.faces.includes(c.parent) && f.faces.includes(c.child) && Math.abs(Math.abs(key[c.id] ?? 0) - Math.PI) <= FLAT)
  if (!inner.length) throw new Error(`${move}: flap ${f.id} has one layer; it needs two, joined on a folded spine`)
  const seg = (id: CreaseId) => { const c = m.creases.find(c => c.id === id)!; return [apply(image[c.parent]!.map, c.a), apply(image[c.parent]!.map, c.b)] as [Pt, Pt] }
  const [a0, b0] = seg(inner[0]!.id)
  const spine = lineThrough(a0, b0)
  for (const c of inner) { const [a, b] = seg(c.id); if (!collinear(spine, a, tol) || !collinear(spine, b, tol)) throw new Error(`${move}: flap ${f.id}'s layers are folded on more than one line`) }
  const cut = new Set(inner.map(c => c.id))
  const group = new Map<FaceId, number>()
  let n = 0
  for (const id of f.faces) {
    if (group.has(id)) continue
    const q = [id]
    group.set(id, n)
    while (q.length) {
      const x = q.shift()!
      for (const c of m.creases) {
        if (cut.has(c.id)) continue
        const o = c.parent === x ? c.child : c.child === x ? c.parent : null
        if (o && f.faces.includes(o) && !group.has(o)) { group.set(o, n); q.push(o) }
      }
    }
    n++
  }
  if (n !== 2) throw new Error(`${move}: flap ${f.id} has ${n} layers on its spine; it needs two`)
  const toward = f.free.front ? 1 : -1
  const layer = (g: number) => { const ids = f.faces.filter(id => group.get(id) === g); return ids.reduce((s, id) => s + image[id]!.layer, 0) / ids.length }
  const top = (layer(0) - layer(1)) * toward > 0 ? 0 : 1
  const spineEnds = inner.flatMap(c => seg(c.id))
  return { spine, spineEnds, top: f.faces.filter(id => group.get(id) === top), under: f.faces.filter(id => group.get(id) !== top), toward, image }
}

/** The end of a set of image points farthest from o. */
const farthest = (pts: Pt[], o: Pt) => pts.reduce((a, b) => Math.hypot(b[0] - o[0], b[1] - o[1]) > Math.hypot(a[0] - o[0], a[1] - o[1]) ? b : a)
const unit = (a: Pt, b: Pt): Pt => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / d, (b[1] - a[1]) / d] }
const reflectLine = (l: ImageLine, axis: ImageLine): ImageLine => {
  const m = reflect(axis.point, axis.dir)
  const p = apply(m, l.point), q = apply(m, [l.point[0] + l.dir[0], l.point[1] + l.dir[1]])
  return lineThrough(p, q)
}
const reflectPt = (p: Pt, axis: ImageLine) => apply(reflect(axis.point, axis.dir), p)

/**
 * Squash fold (study 01, 3.11): `flap`, two layers folded on a spine that meets its hinge line at
 * a point O, stands up on its hinge, opens on its spine and is pressed flat with the spine on the
 * hinge line, symmetric about it. Each layer gets the bisector of the angle between hinge and
 * spine at O; the top layer's part beyond it folds over onto the rest of that layer, the under
 * layer turns across the hinge and its part beyond the bisector folds over the same way. The step
 * passes the flap standing up (its waypoint) and is one motion from there.
 */
export function squashFold(m: Model, atStep: number, flap: FlapRef, options: { tag?: string } = {}): MoveResult {
  const move = 'squash fold'
  checkStep(m, atStep)
  const f = resolveFlap(m, atStep, flap, move)
  const { spine, spineEnds, top, toward } = layersOf(m, atStep, f, move)
  const O = meetLines(f.line, spine)
  if (!O) throw new Error(`${move}: flap ${f.id}'s spine runs parallel to its hinge; a squash needs them to meet at a point`)
  const hd = unit(O, farthest(f.ends, O)), sd = unit(O, farthest(spineEnds, O))
  if (Math.hypot(hd[0] + sd[0], hd[1] + sd[1]) < 1e-9) throw new Error(`${move}: flap ${f.id}'s spine and hinge are one line`)
  const b = lineThrough(O, [O[0] + hd[0] + sd[0], O[1] + hd[1] + sd[1]])
  const sideS: Pt = [O[0] + sd[0], O[1] + sd[1]]
  const r = throughFold(m, atStep, b, 'V', { faces: f.faces, side: sideS, tag: options.tag ?? `s${atStep}`, check: false })
  for (const id of f.faces) if (!r.creases[id]) throw new Error(`${move}: the bisector at O does not cross layer ${id} of flap ${f.id}`)
  const m2 = r.model
  const im2 = keyImage(m2, atStep)
  const origin = lineage(through2pieces(r.pieces, m.faces))
  const base = keyMats(m2, atStep)
  const H = f.line
  const flapFaces = m2.faces.filter(x => f.faces.includes(origin.get(x.id) ?? x.id)).map(x => x.id)
  const movingSet = new Set(r.moving)
  // The waypoint: the flap standing up on its hinge
  const up = { ...base }
  for (const id of flapFaces) up[id] = multiply(turn(H, imageCentroid(im2, id), toward, Math.PI / 2), base[id]!)
  const viaAngles = anglesOf(m2, up)
  const via: Record<CreaseId, number> = {}
  for (const [id, a] of Object.entries(changed(m2, atStep, viaAngles))) via[id] = a
  const viaDriver = treeCreases(m2).find(c => c.id in via)!.id
  // The end: the under layer keeps its place, its part beyond the bisector over it; the top layer opens across the hinge like a page, its part beyond the bisector's mirror over it
  const bMirror = reflectLine(b, H)
  const end = { ...base }
  for (const id of flapFaces) {
    const c = imageCentroid(im2, id)
    const isTop = top.includes(origin.get(id) ?? id)
    if (!isTop) {
      if (movingSet.has(id)) end[id] = multiply(turn(b, c, toward), base[id]!)
    } else {
      const across = multiply(turn(H, c, toward), base[id]!)
      end[id] = movingSet.has(id) ? multiply(turn(bMirror, reflectPt(c, H), toward), across) : across
    }
  }
  const target = snapFlat(anglesOf(m2, end), move)
  const moves = changed(m2, atStep, target)
  // Every crease the waypoint turned goes on from there to its end
  for (const id of Object.keys(via)) moves[id] = target[id]!
  const made = Object.values(r.creases)
  // Two degrees of freedom from the standing flap (the top layer's hinge is a free closing crease): driven by the under layer's hinge and the spine together
  const hingeIds = Object.keys(moves).filter(id => f.hinges.includes(id))
  const spineIds = Object.keys(moves).filter(id => { const c = m2.creases.find(c => c.id === id)!; return flapFaces.includes(c.parent) && flapFaces.includes(c.child) && !made.includes(id) })
  const sets = [made, ...made.flatMap(n => [...hingeIds, ...spineIds].map(o => [o, n])), [...hingeIds, ...spineIds], ...made.map(id => [id]), ...spineIds.map(id => [id])]
  return played(m2, atStep, move, sets, drivers =>
    ({ name: move, via: { moves: via, solve: solveAllBut(m2, via, [viaDriver]) }, moves, solve: solveAllBut(m2, moves, drivers) }), made)
}

/** The step a move writes, driven by the first of `drivers` (tree creases it moves) whose path the paper can play (a flat end is singular, and which crease leads decides whether Newton lands on it); the first failure is reported when none plays. */
function played(m: Model, atStep: number, move: string, drivers: CreaseId[][], make: (drivers: CreaseId[]) => Step, creases: CreaseId[]): MoveResult {
  const tree = new Set(treeCreases(m).map(c => c.id))
  let first: Error | null = null
  for (const set of drivers) {
    const d = set.filter(id => tree.has(id))
    if (!d.length) continue
    const step = make(d)
    if (d.some(id => !(id in step.moves))) continue
    try {
      return { step, model: withStep(m, atStep, step, move), creases }
    } catch (e) {
      first ??= e as Error
    }
  }
  throw first ?? new Error(`${move}: it moves no crease`)
}

// --- petal fold

/**
 * Petal fold (study 01, 3.11): two flaps joined on their hinge (the front of a preliminary base),
 * each of two layers on its own spine, the spines meeting the hinge at O. The point P* is the far
 * end of the hinge; the kite lines run from P* along the bisectors between each spine's far end
 * and O, meeting the spines at P1 and P2; the line through P1 and P2 is the one the point lifts
 * on (`line`, checked, or found). The top layer's point turns over on that line toward the
 * visitor, its sides folded in on the kite lines under it; the under layers' sides fold in on the
 * kite lines; the spines beyond P1 and P2 open flat. Two mirrored rabbit-ear vertices at P1 and
 * P2, one parameter by symmetry: one rigid motion (study 04, section 1).
 */
export function petalFold(m: Model, atStep: number, flap: FlapRef, line?: ImageLine, options: { tag?: string } = {}): MoveResult {
  const move = 'petal fold'
  checkStep(m, atStep)
  const f1 = resolveFlap(m, atStep, flap, move)
  const tol = tolerance(m) * 10
  const key = m.keys[atStep]!
  // The mirror flap: on the same hinge line, joined to this one there by a crease lying flat
  const f2 = flaps(m, atStep, { root: true }).find(g => g.id !== f1.id && collinear(f1.line, g.line.point, tol) && Math.abs(cross(f1.line.dir, g.line.dir)) < 1e-9 &&
    m.creases.some(c => Math.abs(key[c.id] ?? 0) < FLAT && ((f1.faces.includes(c.parent) && g.faces.includes(c.child)) || (f1.faces.includes(c.child) && g.faces.includes(c.parent)))))
  if (!f2) throw new Error(`${move}: flap ${f1.id} has no mirror flap joined to it on its hinge; a petal fold acts on two (the front of a preliminary base)`)
  const L1 = layersOf(m, atStep, f1, move), L2 = layersOf(m, atStep, f2, move)
  const toward = f1.free.front && f2.free.front ? 1 : f1.free.back && f2.free.back ? -1 : 0
  if (!toward) throw new Error(`${move}: flaps ${f1.id} and ${f2.id} are not free on the same side`)
  const O = meetLines(f1.line, L1.spine)
  const O2 = meetLines(f1.line, L2.spine)
  if (!O || !O2 || Math.hypot(O[0] - O2[0], O[1] - O2[1]) > tol) throw new Error(`${move}: the two flaps' spines do not meet the hinge at one point`)
  const P = farthest([...f1.ends, ...f2.ends], O)
  const kite = (spineEnds: Pt[], spine: ImageLine, name: string) => {
    const Z = farthest(spineEnds, O)
    const u = unit(P, Z), w = unit(P, O)
    const K = lineThrough(P, [P[0] + u[0] + w[0], P[1] + u[1] + w[1]])
    const Pi = meetLines(K, spine)
    if (!Pi) throw new Error(`${move}: the kite line of ${name} misses its spine`)
    const t = along(lineThrough(O, Z), Pi), len = Math.hypot(Z[0] - O[0], Z[1] - O[1])
    if (t <= tol || t >= len - tol) throw new Error(`${move}: the kite line of ${name} meets its spine outside the flap`)
    return { K, Pi, Z }
  }
  const k1 = kite(L1.spineEnds, L1.spine, f1.id), k2 = kite(L2.spineEnds, L2.spine, f2.id)
  const Lline = lineThrough(k1.Pi, k2.Pi)
  if (line && (!collinear(line, k1.Pi, tol * 10) || !collinear(line, k2.Pi, tol * 10))) {
    throw new Error(`${move}: the line must meet the flaps' spines where the kite lines from the point do, at (${k1.Pi.map(v => +v.toFixed(3)).join(', ')}) and (${k2.Pi.map(v => +v.toFixed(3)).join(', ')})`)
  }
  const tag = options.tag ?? `p${atStep}`
  // The cuts: each kite line through its flap's two layers, then the line through the top layers
  // A line creased before (the kite and top folds made and unfolded first, as a diagram does) is
  // folded on as it is: its layers are already cut there
  const cut = (mm: Model, l: ImageLine, faces: FaceId[], side: Pt, t: string) => {
    const image = keyImage(mm, atStep)
    if (faces.every(id => !image[id] || !chord(image[id]!.pts, l, tol))) return { model: mm, creases: {}, pieces: {}, moving: [], split: {}, line: l } as ReturnType<typeof throughFold>
    return throughFold(mm, atStep, l, 'V', { faces, side, tag: t, check: false })
  }
  const ra = cut(m, k1.K, f1.faces, k1.Z, `${tag}a`)
  const rb = cut(ra.model, k2.K, f2.faces, k2.Z, `${tag}b`)
  const o1 = lineage(through2pieces(ra.pieces, m.faces))
  const o2 = lineage(through2pieces(rb.pieces, ra.model.faces), o1)
  const topFaces = rb.model.faces.filter(x => [...L1.top, ...L2.top].includes(o2.get(x.id) ?? x.id)).map(x => x.id)
  const rc = cut(rb.model, Lline, topFaces, P, `${tag}c`)
  const o3 = lineage(through2pieces(rc.pieces, rb.model.faces), o2)
  const m3 = rc.model
  const im3 = keyImage(m3, atStep)
  const base = keyMats(m3, atStep)
  const end = { ...base }
  const pSide = Math.sign(sideOf(Lline, P))
  for (const x of m3.faces) {
    const old = o3.get(x.id) ?? x.id
    const inF1 = f1.faces.includes(old), inF2 = f2.faces.includes(old)
    if (!inF1 && !inF2) continue
    const c = imageCentroid(im3, x.id)
    const kk = inF1 ? k1 : k2
    const outside = Math.sign(sideOf(kk.K, c)) === Math.sign(sideOf(kk.K, kk.Z))
    const isTop = [...L1.top, ...L2.top].includes(old)
    const beyondL = Math.sign(sideOf(Lline, c)) === pSide
    let mt = base[x.id]!
    // The sides fold in on the kite lines, the under layer's up onto the paper under it, the top layer's down under the point (the two layers' kite creases end alike, study 04 section 1)
    if (outside) mt = multiply(turn(kk.K, c, isTop ? -toward : toward), mt)
    if (isTop && (beyondL || outside)) mt = multiply(turn(Lline, P, toward), mt)
    end[x.id] = mt
  }
  const moves = changed(m3, atStep, snapFlat(anglesOf(m3, end), move))
  // The driver: a top layer's crease on the line the point lifts on, made here or before
  const onL = (id: CreaseId) => { const c = m3.creases.find(c => c.id === id)!; return [c.a, c.b].every(q => collinear(Lline, apply(im3[c.parent]!.map, q), tol)) && (topFaces.includes(c.parent) || topFaces.includes(c.child)) }
  const driver = Object.values(rc.creases)[0] ?? treeCreases(m3).map(c => c.id).find(id => id in moves && onL(id))
  if (!driver) throw new Error(`${move}: no crease of the top layers lies on the line the point lifts on`)
  const step: Step = { name: move, moves, solve: solveAllBut(m3, moves, [driver]) }
  return { step, model: withStep(m3, atStep, step, move), creases: [...Object.values(ra.creases), ...Object.values(rb.creases), ...Object.values(rc.creases)] }
}

// --- rabbit ear

/** The segment p-q clipped to a convex polygon, or null when it misses (Cyrus-Beck). */
function clipSegment(p: Pt, q: Pt, poly: Pt[], tol: number): [Pt, Pt] | null {
  let t0 = 0, t1 = 1
  const d: Pt = [q[0] - p[0], q[1] - p[1]]
  const wind = Math.sign(area(poly)) || 1
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!
    const e: Pt = [b[0] - a[0], b[1] - a[1]]
    // inside: cross(e, x - a) * wind >= 0
    const num = cross(e, [p[0] - a[0], p[1] - a[1]]) * wind
    const den = cross(e, d) * wind
    if (Math.abs(den) < 1e-15) { if (num < -tol) return null; continue }
    const t = -num / den
    if (den > 0) t0 = Math.max(t0, t)
    else t1 = Math.min(t1, t)
    if (t0 > t1) return null
  }
  const a: Pt = [p[0] + d[0] * t0, p[1] + d[1] * t0], b: Pt = [p[0] + d[0] * t1, p[1] + d[1] * t1]
  return Math.hypot(b[0] - a[0], b[1] - a[1]) > tol ? [a, b] : null
}

const inTriangle = (p: Pt, a: Pt, b: Pt, c: Pt, tol: number) => {
  const s1 = cross([b[0] - a[0], b[1] - a[1]], [p[0] - a[0], p[1] - a[1]]), s2 = cross([c[0] - b[0], c[1] - b[1]], [p[0] - b[0], p[1] - b[1]]), s3 = cross([a[0] - c[0], a[1] - c[1]], [p[0] - c[0], p[1] - c[1]])
  return (s1 >= -tol && s2 >= -tol && s3 >= -tol) || (s1 <= tol && s2 <= tol && s3 <= tol)
}

/**
 * Rabbit ear (study 01, 3.11) on the triangle a b c of keyframe `atStep`'s image, through its top
 * layer (or `faces`): the bisectors from a, b and c to the incenter I and the crease from I to F,
 * the foot of the perpendicular on b-c. The part at side a-c stays; corner b lies down on a-c
 * (a-I and c-I turn their parts over toward the visitor) and the ear, the two parts on b-c, stands
 * on I-F and lies over toward c. One degree-4 vertex at I, one rigid motion.
 */
export function rabbitEar(m: Model, atStep: number, triangle: [Pt, Pt, Pt], options: { faces?: FaceId[]; tag?: string } = {}): MoveResult {
  const move = 'rabbit ear'
  checkStep(m, atStep)
  const [a, b, c] = triangle
  const tol = tolerance(m) * 10
  if (Math.abs(area(triangle)) < tol * tol) throw new Error(`${move}: the triangle has no area`)
  const la = Math.hypot(b[0] - c[0], b[1] - c[1]), lb = Math.hypot(c[0] - a[0], c[1] - a[1]), lc = Math.hypot(a[0] - b[0], a[1] - b[1])
  const per = la + lb + lc
  const I: Pt = [(la * a[0] + lb * b[0] + lc * c[0]) / per, (la * a[1] + lb * b[1] + lc * c[1]) / per]
  const bc = unit(b, c)
  const tF = (I[0] - b[0]) * bc[0] + (I[1] - b[1]) * bc[1]
  const F: Pt = [b[0] + bc[0] * tF, b[1] + bc[1] * tF]
  const image = keyImage(m, atStep)
  const sheet = m.faces.filter(f => !f.page).map(f => f.id)
  const touching = sheet.filter(id => overlaps(image[id]!.pts, triangle, tol))
  const over = m.stacks[atStep]!.over
  const faces = options.faces ?? touching.filter(id => !over.some(([g, h]) => h === id && touching.includes(g)))
  if (!faces.length) throw new Error(`${move}: the triangle lies on no paper at keyframe ${atStep}`)
  for (const p of [a, b, c]) if (!faces.some(id => overlapsPoint(image[id]!.pts, p, tol))) throw new Error(`${move}: corner (${p.map(v => +v.toFixed(3)).join(', ')}) of the triangle is not on the layers it acts on`)
  const segs: [Pt, Pt][] = [[a, I], [b, I], [c, I], [I, F]]
  const tag = options.tag ?? `e${atStep}`
  const cuts: Cut[] = []
  for (const id of faces) {
    const im = image[id]!
    const inv = invert(im.map)
    const own = segs.map(([p, q]) => clipSegment(p, q, im.pts, tol)).filter((s): s is [Pt, Pt] => !!s).map(([p, q]) => [apply(inv, p), apply(inv, q)] as [Pt, Pt])
    if (!own.length) continue
    const keepImg = centroid([a, I, c])
    cuts.push({ face: id, segments: own, ...(overlapsPoint(im.pts, keepImg, tol) ? { keep: apply(inv, keepImg) } : {}) })
  }
  if (!cuts.length) throw new Error(`${move}: no layer holds the triangle's creases`)
  let split
  try {
    split = splitPattern(m, cuts, tag)
  } catch (e) {
    throw new Error(`${move}: the triangle's creases do not cut its layers cleanly (each corner and side must be the layers' own): ${(e as Error).message}`)
  }
  const m2 = model(split.pattern, carrySteps(m, split))
  const im2 = keyImage(m2, atStep)
  const base = keyMats(m2, atStep)
  const end = { ...base }
  const cutFaces = new Set(cuts.map(x => x.face))
  const AI = lineThrough(a, I), CI = lineThrough(c, I), IF = lineThrough(I, F)
  const IFm = reflectLine(IF, CI)
  const toward = 1
  for (const [old, ids] of Object.entries(split.pieces)) {
    if (!cutFaces.has(old)) continue
    for (const id of ids) {
      const p = imageCentroid(im2, id)
      if (inTriangle(p, a, I, c, tol)) continue
      if (inTriangle(p, a, b, I, tol)) end[id] = multiply(turn(AI, p, toward), base[id]!)
      else if (inTriangle(p, c, I, F, tol)) end[id] = multiply(turn(CI, p, toward), base[id]!)
      else if (inTriangle(p, b, F, I, tol)) end[id] = multiply(turn(IFm, reflectPt(p, CI), toward), multiply(turn(CI, p, toward), base[id]!))
      else throw new Error(`${move}: a piece of ${old} lies outside the triangle`)
    }
  }
  const moves = changed(m2, atStep, snapFlat(anglesOf(m2, end), move))
  const made = Object.values(split.creases).flat()
  const driver = made.find(id => id in moves && !m2.creases.find(x => x.id === id)!.closing)!
  const step: Step = { name: move, moves, solve: solveAllBut(m2, moves, [driver]) }
  return { step, model: withStep(m2, atStep, step, move), creases: made }
}

const overlapsPoint = (pts: Pt[], p: Pt, tol: number) => {
  const wind = Math.sign(area(pts)) || 1
  return pts.every((q, i) => { const r = pts[(i + 1) % pts.length]!; return cross([r[0] - q[0], r[1] - q[1]], [p[0] - q[0], p[1] - q[1]]) * wind >= -tol })
}
