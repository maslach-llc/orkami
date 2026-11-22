// A model folded in steps (docs/design/01-decisions.md D19; docs/study/04-models-in-steps.md
// section 3): one crease pattern holding every crease the model ever makes, and an ordered list
// of steps, each naming the creases it moves and the signed angle each one ends at. A crease a
// step does not name holds the angle the previous step left, so a step starts where the last one
// stopped and unfolding a model is its steps played backwards. The faces never change identity:
// a driver builds them once and a step only changes angles.
//
// Time is `s` in [0, steps.length]: 0 the flat sheet, k the end of step k (a keyframe), the
// fraction between the progress through the next step on that step's schedule. Each step reuses
// the fold's hinge composition (`poseAngles`); a closure (D10's bases) is solved by its bisection
// in a step that drives it. Any other step whose interpolated angles would tear the sheet is
// closed by the general solver (D20, `solve.ts`): the step's driven creases follow its schedule,
// its dependent creases (`solve`, else every moved crease at the loops it touches but the one that
// travels farthest, plus every closing crease there) are solved by Newton at each frame, warm
// started from a table of the step's path built here, frame by frame from its start. A step with
// no rigid path on its own creases is played over a relaxed set (D21): creases of the flaps it acts
// on, widened toward the root, which may open during the step and are back at their start angle at
// its end. `model()` samples every step and refuses one that would tear the sheet anyway.
//
// The layer order (D12 generalized): at each keyframe the faces that overlap in the folded image
// are ordered from the paper itself, a pair that moved together in the step keeping its order in
// its own frame, any other pair by which side it landed from, read from the pose just before the
// landing. A driver separates coplanar faces by those layers, and swaps from one keyframe's order
// to the next half way through the step, where the moving paper is in the air and the swap cannot
// show; at every keyframe the layers are exactly that rest state's.
import type { Pt } from './affine.ts'
import { assertValid, convex, sign, tolerance, treeCreases, type Crease, type CreaseId, type FaceId, type Fold } from './fold.ts'
import { poseAngles, solveClosure, type Pose } from './pose.ts'
import { creaseDuration, progress, type Entry } from './schedule.ts'
import { closeLoops, loopsResidual, SOLVER, touchedLoops, vertexLoops, type VertexLoop } from './solve.ts'
import { invertRigid as invert4, multiply, transform, type Mat4 } from './space.ts'
import type { StackOrder } from './stack.ts'
import { hingeTree, reach, type HingeTree } from './tree.ts'

export interface Step {
  /** What the step is called in a diagram ("kite fold, right"). */
  name: string
  /** The creases the step moves, each to the signed angle it ends at (radians, valley positive, in [-pi, pi]). Every other crease holds. */
  moves: Record<CreaseId, number>
  /** Per moved crease, its start and duration as fractions of the step (every crease over the whole step by default), on the paper easing. */
  schedule?: Record<CreaseId, Entry>
  /** The step's length in ms at the default pace; from the longest flap it moves by default (D4). */
  duration?: number
  /** The tree creases the general solver finds the angles of (D20), the rest of `moves` driven by the schedule. A solved crease named in `moves` must land on its target; one not named ends where the paper puts it. By default, when the step's interpolated angles would tear the sheet, every moved crease at the loops it touches is solved but the one that travels farthest (one per group of loops joined by moving creases). */
  solve?: CreaseId[]
  /** Tree creases the step may open on its way and must bring back to their start angle by its end (D21's relaxed set), when its own creases have no rigid path. Widened toward the root by `model()` when needed. */
  relax?: CreaseId[]
  /** Creases the general solver's predictor moves ahead of the rest as the step leaves its start (D20): where the start is a singular point with several branches (a flat vertex), the creases whose turning picks the step's branch. A reverse fold on a spine that already holds one names its creases off the spine, so both vertices leave flat on their reverse branch. Only a branch choice: every frame is still closed by Newton. */
  lead?: CreaseId[]
  /** A rest state the step passes through on its way (D21 as doc 11 confirms it): the paper goes from the step's start to the waypoint over the first `at` of the step, then from the waypoint to the step's end. A reverse fold passes its flat vertex this way (the flap's spine opens flat, then the reverse branch folds), a squash its flap standing up. `solve` and `relax` above are the second part's; the waypoint's own are here. A step with a waypoint takes no schedule. */
  via?: Waypoint
  /** What the step does, in plain words, for a caption beside the paper (a script's step's `caption`, D23). */
  caption?: string
  /** How long playback rests at the step's end, ms (`playModel`). */
  hold?: number
  /** A view step (D19, D23): the visitor's view of the paper turns, no crease moves. `turnOver` turns it over left to right (a half turn about the vertical), `rotate` turns it on the page by that many degrees counterclockwise. */
  view?: StepView
}

/** How a view step turns the visitor's view of the paper. */
export interface StepView {
  turnOver?: boolean
  rotate?: number
}

/** A step's waypoint: the creases it names at their angles there (every other crease holds), where in the step it falls, and the first part's solved and relaxed creases (as `Step`'s). */
export interface Waypoint {
  moves: Record<CreaseId, number>
  /** The fraction of the step at the waypoint, in (0, 1); half way by default. */
  at?: number
  solve?: CreaseId[]
  relax?: CreaseId[]
}

/** One part of a step with a waypoint, as the model plays it: the part as a step of its own (its closure when the general solver plays it) and every crease's angle where it starts. */
export interface StepPart {
  step: Step & { closure?: StepClosure }
  from: Record<CreaseId, number>
}

/** How the general solver plays a step (D20, D21): the driven creases, the unknowns Newton solves (dependent, relaxed and closing creases), the relaxed ones, and the unknowns' angles at `TABLE + 1` evenly spaced progresses, the warm start of every frame. */
export interface StepClosure {
  driven: CreaseId[]
  unknowns: CreaseId[]
  relaxed: CreaseId[]
  table: number[][]
}

/** A step as a model holds it: its duration resolved, its closure when the general solver plays it, and, with a waypoint, its two parts (the waypoint's `at` resolved). */
export type ModelStep = Step & { duration: number; closure?: StepClosure; parts?: { at: number; first: StepPart; second: StepPart } }

/** A keyframe's layer order: the stack the drivers lift flaps by (D12), and the overlapping pairs it was read from, the first face over the second (what FOLD's `faceOrders` records). */
export interface ModelStack extends StackOrder {
  over: [FaceId, FaceId][]
}

/** A model: one crease pattern (a sound `Fold`) and its steps. Built by `model()`, which fills `keys` and `stacks`. */
export interface Model extends Fold {
  steps: ModelStep[]
  /** Every crease's signed angle at each keyframe: index 0 the flat sheet, index k the end of step k. */
  keys: Record<CreaseId, number>[]
  /** The layer order at each keyframe, index as `keys`. */
  stacks: ModelStack[]
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const ANGLE_TOL = 1e-6
/** Where in each step the joints are checked by `model()`. */
const SAMPLES = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1]

/** The closures a step drives: those with a solved crease and a driven crease (a tree crease at its vertex that is not solved) among the step's moves. */
function drivenClosures(fold: Fold, step: Step) {
  const tol = tolerance(fold)
  const at = (p: Pt, v: Pt) => Math.hypot(p[0] - v[0], p[1] - v[1]) < tol
  return (fold.closures ?? []).filter(cl => cl.solved.length > 0 && treeCreases(fold).some(c =>
    c.id in step.moves && !cl.solved.includes(c.id) && (at(c.a, cl.vertex) || at(c.b, cl.vertex))))
}

/** The tree creases' angles at a progress through a step that starts from `from`, closures solved: by the general solver when the step has a closure (D20), else D10's bisection for a base it drives. */
function stepAngles(fold: Fold, step: Step & { closure?: StepClosure; parts?: ModelStep['parts'] }, from: Record<CreaseId, number>, x: number, tree: HingeTree): Record<CreaseId, number> {
  const parts = step.parts
  if (parts) {
    // A step through a waypoint: the part x falls in, at its own progress
    const v = Math.min(1, Math.max(0, x))
    return v < parts.at || (v === parts.at && parts.at > 0)
      ? stepAngles(fold, parts.first.step, parts.first.from, v / parts.at, tree)
      : stepAngles(fold, parts.second.step, parts.second.from, (v - parts.at) / (1 - parts.at), tree)
  }
  const angles = drivenAngles(fold, step, from, x)
  const cl = step.closure
  if (!cl) {
    for (const c of drivenClosures(fold, step)) solveClosure(fold, c, angles, tree)
    return angles
  }
  // The warm start: the step's table at x, exact at its samples
  const pos = Math.min(1, Math.max(0, x)) * TABLE
  const k = Math.min(TABLE - 1, Math.floor(pos)), f = pos - k
  const lo = cl.table[k]!, hi = cl.table[k + 1]!
  cl.unknowns.forEach((id, i) => { angles[id] = f === 0 ? lo[i]! : f === 1 ? hi[i]! : lo[i]! + (hi[i]! - lo[i]!) * f })
  if (f === 0 || f === 1) return angles
  const r = closeHard(stepLoops(fold, cl), angles, cl.unknowns)
  if (!r.ok) throw new Error(`step ${step.name} does not close at vertex ${at(r.vertex)} at ${x} of the step (residual ${r.residual.toExponential(2)} after ${r.iterations} iterations)`)
  return angles
}

/** Newton's cap is raised for a frame it does not close in the usual count: near a flat end the Jacobian loses rank and Newton slows to a crawl, the last frames before a squash lies flat need a few hundred iterations. The angles it starts from are kept for the second try. */
function closeHard(loops: VertexLoop[], angles: Record<CreaseId, number>, unknowns: CreaseId[]) {
  const start = unknowns.map(id => angles[id])
  const r = closeLoops(loops, angles, unknowns)
  if (r.ok) return r
  unknowns.forEach((id, i) => { angles[id] = start[i]! })
  return closeLoops(loops, angles, unknowns, { iterations: SOLVER.iterations * 16 })
}

/** How much faster the predictor moves a step's lead creases. */
const LEAD = 6
/** The table's resolution: the unknowns are solved at this many even steps of progress when a model is built. */
const TABLE = 64
/** The rows of a step's closure table (`StepClosure.table`): one per 1 / 64 of the step, both ends included. */
export const CLOSURE_TABLE_ROWS = TABLE + 1
/** How near the general solver must end to a step's targets before they are taken exactly (radians: a flat fold is a singular point, where Newton closes the loop to the tolerance with the angle only to about its square root). */
const END_TOL = 1e-4
/** A table frame that moves any unknown further than this (radians) is solved again in `SUBSTEPS` steps. */
const STRIDE = 0.1
const SUBSTEPS = 8

const at = (v: Pt | null) => v ? `(${+v[0].toFixed(6)}, ${+v[1].toFixed(6)})` : '(none)'

/** Every crease's angle a step's schedule gives at x: moved tree creases interpolated from `from` toward their targets, every other crease held. */
function drivenAngles(fold: Fold, step: Step, from: Record<CreaseId, number>, x: number): Record<CreaseId, number> {
  const angles: Record<CreaseId, number> = {}
  for (const c of fold.creases) angles[c.id] = from[c.id] ?? 0
  for (const c of treeCreases(fold)) {
    const a0 = from[c.id] ?? 0
    const a1 = step.moves[c.id]
    if (a1 !== undefined) angles[c.id] = a0 + (a1 - a0) * progress(step.schedule?.[c.id] ?? { start: 0, duration: 1 }, x)
  }
  return angles
}

/** The loops a step's closure constrains: every loop with an unknown or a driven crease. */
function stepLoops(fold: Fold, cl: StepClosure): VertexLoop[] {
  return touchedLoops(vertexLoops(fold), new Set([...cl.unknowns, ...cl.driven]))
}

/**
 * Plan the general solver's path through a step (D20): which creases are driven and which
 * solved, and the table of the unknowns' angles at every 1 / TABLE of the step, each frame
 * warm-started from the last and carried toward the step's targets. Throws, naming the step and
 * the vertex, when a frame does not close or the path does not reach the step's end.
 */
function planStep(fold: Fold, step: Step, label: string, from: Record<CreaseId, number>, relaxed: CreaseId[], holdClosing = false): StepClosure {
  const loops = vertexLoops(fold)
  const closing = new Set(fold.creases.filter(c => c.closing).map(c => c.id))
  const tree = new Set(treeCreases(fold).map(c => c.id))
  const moved = Object.keys(step.moves)
  const travel = (id: CreaseId) => Math.abs((step.moves[id] ?? 0) - (from[id] ?? 0))
  let dependent: CreaseId[]
  if (step.solve) dependent = [...step.solve]
  else {
    // Every moved tree crease at the loops the step touches, but one per group of loops joined by moving creases: the one that travels farthest
    const active = new Set([...moved, ...relaxed])
    const touched = touchedLoops(loops, active)
    const parent = touched.map((_, i) => i)
    const root = (i: number): number => parent[i] === i ? i : (parent[i] = root(parent[i]!))
    const joins = new Set([...active, ...closing])
    touched.forEach((l, i) => touched.forEach((m, j) => {
      if (j > i && l.rays.some(r => joins.has(r.crease) && m.rays.some(q => q.crease === r.crease))) parent[root(j)] = root(i)
    }))
    const candidates = new Map<number, CreaseId[]>()
    for (const id of moved) {
      if (!tree.has(id)) continue
      const i = touched.findIndex(l => l.rays.some(r => r.crease === id))
      if (i < 0) continue
      const g = root(i)
      candidates.set(g, [...(candidates.get(g) ?? []), id])
    }
    dependent = []
    for (const ids of candidates.values()) {
      const lead = ids.reduce((a, b) => travel(b) > travel(a) ? b : a)
      dependent.push(...ids.filter(id => id !== lead))
    }
  }
  // The unknowns: the dependent and relaxed creases, and every closing crease at a loop the step touches, grown until no new loop is reached
  const unknowns = new Set([...dependent, ...relaxed])
  const driven = moved.filter(id => tree.has(id) && !unknowns.has(id))
  for (;;) {
    const touched = touchedLoops(loops, new Set([...unknowns, ...driven]))
    const before = unknowns.size
    for (const l of touched) for (const r of l.rays) if (closing.has(r.crease) && (!holdClosing || r.crease in step.moves)) unknowns.add(r.crease)
    if (unknowns.size === before) break
  }
  const ids = [...unknowns]
  const cl: StepClosure = { driven, unknowns: ids, relaxed: [...relaxed], table: [] }
  const constrained = stepLoops(fold, cl)
  // Where each unknown is headed: its target, else its start (a relaxed or an unnamed closing crease), else the pattern's folded angle (a solved crease the step does not name)
  const relaxedSet = new Set(relaxed)
  const goal = ids.map(id => {
    const named = step.moves[id]
    if (named !== undefined) return named
    if (relaxedSet.has(id) || closing.has(id)) return from[id] ?? 0
    const c = fold.creases.find(c => c.id === id)!
    return sign(c.assignment) * c.closed
  })
  const start = ids.map(id => from[id] ?? 0)
  // The predictor: each unknown along the straight path from its start to its goal; a lead crease
  // LEAD times as fast until it gets there, so a singular start leaves on the branch it turns
  const lead = new Set(step.lead ?? [])
  const hint = (x: number) => { const p = progress({ start: 0, duration: 1 }, x); return ids.map((id, i) => start[i]! + (goal[i]! - start[i]!) * (lead.has(id) ? Math.min(1, p * LEAD) : p)) }
  // One frame from (x0, its angles) to x1: the warm start carried toward the targets, then Newton
  const frame = (x0: number, x1: number, before: number[]) => {
    const angles = drivenAngles(fold, step, from, x1)
    const h0 = hint(x0), h1 = hint(x1)
    ids.forEach((id, i) => { angles[id] = Math.min(Math.PI, Math.max(-Math.PI, before[i]! + h1[i]! - h0[i]!)) })
    const r = closeHard(constrained, angles, ids)
    if (!r.ok) throw new Error(`${label} does not close at vertex ${at(r.vertex)} at ${+x1.toFixed(6)} of the step (residual ${r.residual.toExponential(2)} after ${r.iterations} iterations)`)
    return { angles, row: ids.map(id => angles[id]!) }
  }
  cl.table.push(start)
  let prev = start
  for (let k = 1; k <= TABLE; k++) {
    const x = k / TABLE, x0 = (k - 1) / TABLE
    let { angles, row } = frame(x0, x, prev)
    // A frame that moves a crease far is taken again in small steps, so the path cannot leave its branch between two samples
    if (row.some((v, i) => Math.abs(v - prev[i]!) > STRIDE)) {
      row = prev
      for (let j = 1; j <= SUBSTEPS; j++) {
        const next = frame(x0 + (j - 1) / (SUBSTEPS * TABLE), x0 + j / (SUBSTEPS * TABLE), row)
        angles = next.angles
        row = next.row
      }
    }
    if (k === TABLE) {
      // The end: the named targets and the relaxed creases' start, taken exactly once the path is there
      const fixed = ids.map((id, i) => step.moves[id] !== undefined || relaxedSet.has(id) ? goal[i]! : null)
      const off = ids.findIndex((id, i) => fixed[i] !== null && Math.abs(row[i]! - fixed[i]!) > END_TOL)
      if (off >= 0) throw new Error(`${label} does not reach its end: crease ${ids[off]} ends at ${row[off]!} on the closing path, not ${fixed[off]}${relaxedSet.has(ids[off]!) ? ' (a relaxed crease must be back at its start)' : ''}`)
      row = row.map((v, i) => fixed[i] ?? v)
      const exact: Record<CreaseId, number> = { ...angles }
      ids.forEach((id, i) => { exact[id] = row[i]! })
      const free = ids.filter((_, i) => fixed[i] === null)
      const rr = free.length ? closeLoops(constrained, exact, free) : { ok: true, ...loopsResidual(constrained, exact) }
      if (!rr.ok || loopsResidual(constrained, exact).residual > SOLVER.tolerance * 10) throw new Error(`${label} does not close at vertex ${at(rr.vertex)} at its end, with its targets`)
      row = ids.map(id => exact[id]!)
    }
    cl.table.push(row)
    prev = row
  }
  return cl
}

/** D21's relaxed sets for a step, smallest first: the creases of the flaps it acts on, one hinge further up toward the root each time (each face at a moving crease contributes the k nearest creases of its chain), until every chain reaches the root. */
function relaxRings(fold: Fold, step: Step, tree: HingeTree): CreaseId[][] {
  const moving = new Set([...Object.keys(step.moves), ...(step.solve ?? [])])
  const faces = new Set<FaceId>()
  for (const c of fold.creases) if (moving.has(c.id)) { faces.add(c.parent); faces.add(c.child) }
  const own = new Set(step.relax ?? [])
  const rings: CreaseId[][] = []
  let last = -1
  for (let k = 1; ; k++) {
    const ring = new Set(own)
    for (const f of faces) for (const id of [...(tree.chain[f] ?? [])].reverse().slice(0, k)) if (!moving.has(id)) ring.add(id)
    if (ring.size === last) break
    if (ring.size > own.size) rings.push([...ring])
    last = ring.size
  }
  return rings
}

/** The worst distance, over the creases left out of the tree, between where the crease's two faces put its ends: 0 when the sheet is whole. */
export function jointGap(fold: Fold, pose: Pose): { crease: CreaseId | null; gap: number } {
  let worst: { crease: CreaseId | null; gap: number } = { crease: null, gap: 0 }
  for (const c of fold.creases) {
    const p = pose.faces[c.parent], ch = pose.faces[c.child]
    if (!p || !ch) continue
    for (const e of [c.a, c.b]) {
      const u = transform(p.matrix, [e[0], e[1], 0]), v = transform(ch.matrix, [e[0], e[1], 0])
      const g = Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2])
      if (g > worst.gap) worst = { crease: c.id, gap: g }
    }
  }
  return worst
}

/**
 * A model from its crease pattern and steps. Checks: the pattern is a sound fold; every step's
 * creases exist and its targets are in [-pi, pi]; every step keeps the sheet whole at every
 * sampled progress (its moving set is one the hinge tree and D10's closures can close); and a
 * crease outside the tree that a step names lands where the step says.
 */
export function model(pattern: Fold, steps: Step[]): Model {
  assertValid(pattern)
  const tree = hingeTree(pattern)
  const tol = tolerance(pattern) * 1e3
  const byId = new Map(pattern.creases.map(c => [c.id, c]))
  const check = (s: Step, i: number, part = '') => {
    const label = `step ${i + 1} (${s.name})${part}`
    for (const [id, a] of Object.entries(s.moves)) {
      if (!byId.has(id)) throw new Error(`${label} moves crease ${id}, which the pattern does not have`)
      if (!Number.isFinite(a) || Math.abs(a) > Math.PI + 1e-9) throw new Error(`${label} moves crease ${id} to ${a}, outside [-pi, pi]`)
    }
    for (const id of Object.keys(s.schedule ?? {})) if (!(id in s.moves)) throw new Error(`${label} schedules crease ${id}, which it does not move`)
    for (const [key, list] of [['solves', s.solve], ['relaxes', s.relax]] as const) {
      for (const id of list ?? []) {
        const c = byId.get(id)
        if (!c) throw new Error(`${label} ${key} crease ${id}, which the pattern does not have`)
        if (c.closing) throw new Error(`${label} ${key} crease ${id}, a closing crease: the solver closes those itself`)
        if (s.schedule?.[id]) throw new Error(`${label} schedules crease ${id}, which the solver ${key === 'solves' ? 'solves' : 'relaxes'}: only a driven crease has a schedule`)
      }
    }
    for (const id of s.relax ?? []) if (id in s.moves || s.solve?.includes(id)) throw new Error(`${label} relaxes crease ${id}, which it also moves: a relaxed crease ends where it started`)
  }
  const resolved: Model['steps'] = steps.map((s, i) => {
    check(s, i)
    if (s.view && (Object.keys(s.moves).length || s.via)) throw new Error(`step ${i + 1} (${s.name}) is a view step and moves creases: turning the view over or around folds nothing`)
    if (s.hold !== undefined && !(Number.isFinite(s.hold) && s.hold >= 0)) throw new Error(`step ${i + 1} (${s.name}) holds for ${s.hold} ms, not a non-negative time`)
    if (s.via) {
      if (s.schedule) throw new Error(`step ${i + 1} (${s.name}) passes a waypoint and has a schedule: a step through a waypoint plays each part whole`)
      const at = s.via.at ?? 0.5
      if (!(at > 0 && at < 1)) throw new Error(`step ${i + 1} (${s.name}) puts its waypoint at ${at}, outside (0, 1)`)
      check({ name: s.name, moves: s.via.moves, solve: s.via.solve, relax: s.via.relax }, i, ', to its waypoint')
    }
    const moved = treeCreases(pattern).filter(c => c.id in s.moves || (s.via && c.id in s.via.moves))
    const far = moved.reduce((m, c) => Math.max(m, reach(pattern, c.id, tree)), 0)
    return { ...s, duration: s.duration ?? creaseDuration(far) }
  })

  /** Play one step (or one part of a step with a waypoint) from `from`: as it is when its interpolated path closes, else by the general solver (D20) over D21's relaxed sets; returns the keyframe it ends at. */
  const play = (s: Step & { closure?: StepClosure }, from: Record<CreaseId, number>, label: string): Record<CreaseId, number> => {
    // The interpolated path closes (a tree, a loop the targets close) or a D10 base is driven: play it as it is
    const sampled = (): { torn?: { crease: CreaseId | null; gap: number; x: number }; end?: Pose } => {
      let end: Pose | undefined
      for (const x of SAMPLES) {
        const p = poseAngles(pattern, stepAngles(pattern, s, from, x, tree), tree)
        const g = jointGap(pattern, p)
        if (g.gap > tol) return { torn: { ...g, x } }
        if (x === 1) end = p
      }
      return { end: end! }
    }
    let run = s.solve || s.relax ? null : sampled()
    if (!run || run.torn) {
      if (!s.solve && !s.relax && drivenClosures(pattern, s).length) {
        const g = run!.torn!
        throw new Error(`${label} tears the sheet at crease ${g.crease} (${g.gap.toExponential(2)} apart at ${g.x} of the step): a D10 base is closed by its bisection and nothing else may move with it`)
      }
      // The general solver (D20), on the step's own creases, then over D21's relaxed sets
      const attempts = [s.relax ?? [], ...relaxRings(pattern, s, tree)]
      let first: Error | null = null
      // Each set first with every closing crease at the loops it touches free, then with the ones the
      // step does not name held where they are: a closing crease at a flat-folded vertex the step only
      // passes by (the centre of a bird base, where a petal's hinge is a closing crease) is free to
      // first order there, and Newton lets it drift off the path
      search: for (const relaxed of attempts) {
        for (const hold of [false, true]) {
          try {
            s.closure = planStep(pattern, s, label, from, relaxed, hold)
          } catch (e) {
            first ??= e as Error
            continue
          }
          run = sampled()
          if (!run.torn) break search
          first ??= new Error(`${label} tears the sheet at crease ${run.torn.crease} (${run.torn.gap.toExponential(2)} apart at ${run.torn.x} of the step)`)
          delete s.closure
        }
      }
      if (!s.closure || !run || run.torn) throw new Error(`${first!.message}; no relaxed set of the flaps it acts on, up to the root, gives it a rigid path either (D21)`)
    }
    const end = run.end!
    const key: Record<CreaseId, number> = {}
    for (const c of pattern.creases) {
      const measured = end!.angles[c.id] ?? 0
      const target = s.moves[c.id]
      if (target !== undefined && Math.abs(wrap(measured - target)) > ANGLE_TOL) throw new Error(`${label} sends crease ${c.id} to ${target}, but the paper puts it at ${measured}`)
      // A crease folded flat reads as +-pi either way: keep the sign the steps gave it
      const named = target ?? (c.closing ? from[c.id] : undefined)
      key[c.id] = named !== undefined && Math.abs(wrap(measured - named)) <= ANGLE_TOL ? named : measured
    }
    return key
  }

  const keys: Record<CreaseId, number>[] = []
  const flat: Record<CreaseId, number> = {}
  for (const c of pattern.creases) flat[c.id] = 0
  keys.push(flat)
  resolved.forEach((s, i) => {
    const from = keys[i]!
    const label = `step ${i + 1} (${s.name})`
    if (!s.via) { keys.push(play(s, from, label)); return }
    // Through the waypoint: two parts, each played as a step of its own
    const first: StepPart = { step: { name: s.name, moves: s.via.moves, ...(s.via.solve ? { solve: s.via.solve } : {}), ...(s.via.relax ? { relax: s.via.relax } : {}) }, from }
    const mid = play(first.step, from, `${label}, to its waypoint`)
    const second: StepPart = { step: { name: s.name, moves: s.moves, ...(s.solve ? { solve: s.solve } : {}), ...(s.relax ? { relax: s.relax } : {}), ...(s.lead ? { lead: s.lead } : {}) }, from: mid }
    keys.push(play(second.step, mid, `${label}, from its waypoint`))
    s.parts = { at: s.via.at ?? 0.5, first, second }
  })

  const m: Model = { ...pattern, steps: resolved, keys, stacks: [] }
  for (let k = 0; k < keys.length; k++) m.stacks.push(keyStack(m, k, tree))
  return m
}

/** A model's steps as `model()` takes them: what each step says, without what building it resolved (its closure, its parts); durations kept. */
export function stepsOf(m: Model): Step[] {
  return m.steps.map(({ closure: _c, parts: _p, ...s }) => s)
}

/** Which step `s` is in and how far through it: the step index (0-based) and the progress, 0..1. At a keyframe k > 0 it is the end of step k. */
export function stepAt(m: Model, s: number): { step: number; x: number } {
  const n = m.steps.length
  if (n === 0) return { step: -1, x: 0 }
  const v = Math.min(n, Math.max(0, s))
  if (v === 0) return { step: 0, x: 0 }
  const k = Math.ceil(v) - 1
  return { step: k, x: v - k }
}

/** Every crease's angle at s (tree creases set, closures solved; creases left out of the tree are measured by the pose). */
export function modelAngles(m: Model, s: number, tree: HingeTree = hingeTree(m)): Record<CreaseId, number> {
  const { step, x } = stepAt(m, s)
  if (step < 0) return { ...m.keys[0] }
  return stepAngles(m, m.steps[step]!, m.keys[step]!, x, tree)
}

/** The pose at s in [0, steps.length]: 0 flat, k the end of step k. */
export function modelPose(m: Model, s: number, tree: HingeTree = hingeTree(m)): Pose {
  const v = Math.min(m.steps.length, Math.max(0, s))
  return poseAngles(m, modelAngles(m, v, tree), tree, v)
}

/** The keyframe whose layer order holds at s: the nearer rest state, so the order swaps half way through a step, with the paper in the air. */
export const keyAt = (m: Model, s: number) => Math.min(m.steps.length, Math.max(0, Math.round(Math.min(m.steps.length, Math.max(0, s)))))

/** The layer order at s (the nearer keyframe's). */
export const modelStack = (m: Model, s: number): ModelStack => m.stacks[keyAt(m, s)]!

/** The creases made by keyframe k: folded at some keyframe up to k. A crease exists on the paper from the step that first folds it (R7) and stays. */
export function creasesMade(m: Model, k: number): Set<CreaseId> {
  const out = new Set<CreaseId>()
  for (let i = 1; i <= Math.min(k, m.keys.length - 1); i++) {
    for (const [id, a] of Object.entries(m.keys[i]!)) if (Math.abs(a) > ANGLE_TOL) out.add(id)
  }
  return out
}

/** Keyframe k as a fold of its own: each crease's assignment from its angle there (flat when at 0), closed at its magnitude. For the flat-foldability checks (`flatFoldable`). */
export function keyFold(m: Model, k: number): Fold {
  const key = m.keys[k]
  if (!key) throw new Error(`the model has no keyframe ${k}`)
  return {
    sheet: m.sheet,
    faces: m.faces,
    root: m.root,
    creases: m.creases.map((c): Crease => {
      const a = key[c.id] ?? 0
      const folded = Math.abs(a) > ANGLE_TOL
      return { ...c, assignment: folded ? (a > 0 ? 'V' : 'M') : 'F', closed: folded ? Math.abs(a) : 0 }
    }),
    closures: m.closures,
  }
}

/** The total length of steps `from`..`to` (s values) in ms at the default pace, each step counted by the part of it covered. */
export function modelDuration(m: Model, from = 0, to = m.steps.length): number {
  const lo = Math.max(0, Math.min(from, to)), hi = Math.min(m.steps.length, Math.max(from, to))
  let ms = 0
  for (let k = 0; k < m.steps.length; k++) ms += Math.max(0, Math.min(hi, k + 1) - Math.max(lo, k)) * m.steps[k]!.duration
  return ms
}

/** s after `ms` of play from `from` toward `to`, at the steps' own pace (each step takes its own duration). */
export function modelTime(m: Model, from: number, to: number, ms: number): number {
  const dir = to >= from ? 1 : -1
  let s = from, left = ms
  while (left > 0 && (dir > 0 ? s < to : s > to)) {
    const k = dir > 0 ? Math.floor(s + 1e-12) : Math.ceil(s - 1e-12) - 1
    const step = m.steps[Math.min(m.steps.length - 1, Math.max(0, k))]
    const d = step?.duration || 1
    const edge = dir > 0 ? Math.min(to, k + 1) : Math.max(to, k)
    const need = Math.abs(edge - s) * d
    if (left >= need) { s = edge; left -= need } else { s += dir * left / d; left = 0 }
  }
  return dir > 0 ? Math.min(s, to) : Math.max(s, to)
}

// --- the layer order at a keyframe

/** The 2D part of a face's matrix (column major), its image in the sheet plane. */
const image = (mat: Mat4, p: Pt): Pt => { const v = transform(mat, [p[0], p[1], 0]); return [v[0], v[1]] }

/** Clips convex polygon `p` by convex polygon `q` (Sutherland-Hodgman); empty when they do not overlap. */
function clip(p: Pt[], q: Pt[]): Pt[] {
  // Orient q counterclockwise for the inside test
  let area2 = 0
  for (let i = 0; i < q.length; i++) { const a = q[i]!, b = q[(i + 1) % q.length]!; area2 += a[0] * b[1] - b[0] * a[1] }
  const qq = area2 < 0 ? [...q].reverse() : q
  let out = p
  for (let i = 0; i < qq.length && out.length; i++) {
    const a = qq[i]!, b = qq[(i + 1) % qq.length]!
    const side = (v: Pt) => (b[0] - a[0]) * (v[1] - a[1]) - (b[1] - a[1]) * (v[0] - a[0])
    const input = out
    out = []
    for (let j = 0; j < input.length; j++) {
      const c = input[j]!, d = input[(j + 1) % input.length]!
      const sc = side(c), sd = side(d)
      if (sc >= 0) out.push(c)
      if ((sc >= 0) !== (sd >= 0)) {
        const k = sc / (sc - sd)
        out.push([c[0] + (d[0] - c[0]) * k, c[1] + (d[1] - c[1]) * k])
      }
    }
  }
  return out
}

function polyArea(p: Pt[]): number {
  let s = 0
  for (let i = 0; i < p.length; i++) { const a = p[i]!, b = p[(i + 1) % p.length]!; s += a[0] * b[1] - b[0] * a[1] }
  return Math.abs(s) / 2
}

/** The relative placement of face b in face a's frame, to tell whether two faces moved together. */
const relative = (a: Mat4, b: Mat4) => multiply(invert4(a), b)
const sameMat = (a: Mat4, b: Mat4, tol: number) => a.every((v, i) => Math.abs(v - b[i]!) < tol)

/** How far before a keyframe the landing side is read: early enough that a face in the air is clear of the paper it lands on, late enough that nothing else has moved past. */
const BEFORE = 0.02
/** Where the landing side is read when the paper is still too close to tell at BEFORE, nearest first. */
const EARLIER = [BEFORE, 0.05, 0.1, 0.2, 0.35]

/**
 * The layer order at keyframe k. Each pair of faces that overlap in the folded image at k is
 * ordered: by height when the keyframe holds them apart (a finishing step's held angle); when
 * they rest on each other, by their order at the previous keyframe, inverted if the pair turned
 * over, if they moved together through the step; else by the side one landed on the other from
 * (the pose a little before k). Layers are then the longest chain from the lowest face, the root
 * counted as 0, and each tree crease's step the child's layer over its parent's along the
 * parent's normal, which is what the drivers lift a flap by (D12).
 */
function keyStack(m: Model, k: number, tree: HingeTree): ModelStack {
  const ids = m.faces.filter(f => !f.page).map(f => f.id)
  const layer: StackOrder['layer'] = {}, up: StackOrder['up'] = {}, step: StackOrder['step'] = {}
  if (k === 0) {
    for (const f of m.faces) { layer[f.id] = 0; up[f.id] = 1 }
    for (const c of treeCreases(m)) step[c.id] = 0
    return { layer, up, step, over: [] }
  }
  const tol = tolerance(m)
  const end = poseAngles(m, m.keys[k]!, tree)
  const start = poseAngles(m, m.keys[k - 1]!, tree)
  const near = modelPose(m, k - BEFORE, tree)
  const prev = m.stacks[k - 1]!
  for (const id of ids) up[id] = end.faces[id]!.normal[2] < 0 ? -1 : 1
  const faceById = new Map(m.faces.map(f => [f.id, f]))
  const img = (id: FaceId) => faceById.get(id)!.pts.map(p => image(end.faces[id]!.matrix, p))
  const images = new Map(ids.map(id => [id, img(id)]))
  // above.get(a) holds every face a lies over
  const above = new Map<FaceId, Set<FaceId>>(ids.map(id => [id, new Set()]))
  const over: [FaceId, FaceId][] = []
  const scale = Math.max(m.sheet.width, m.sheet.height, 1)
  // A pair moved together when its relative placement is the same at the step's start, along it and at its end: a pair folded at a half turn either way has one placement at both ends, and only the way there tells whether it kept its order (a reverse fold's tip reverses through flat)
  const along = [0.25, 0.5, 0.75].map(x => modelPose(m, k - 1 + x, tree))
  const together = (a: FaceId, b: FaceId) => {
    const rel = relative(start.faces[a]!.matrix, start.faces[b]!.matrix)
    return [end, ...along].every(p => sameMat(rel, relative(p.faces[a]!.matrix, p.faces[b]!.matrix), 1e-7 * scale))
  }
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = ids[i]!, b = ids[j]!
      const pa = images.get(a)!, pb = images.get(b)!
      if (!convex(pa) || !convex(pb)) throw new Error(`face ${!convex(pa) ? a : b} is not convex: a model's faces must be`)
      const common = clip(pa, pb)
      if (common.length < 3 || polyArea(common) < tol * scale * 10) continue
      // A point inside both, back in each face's own sheet frame
      const cx = common.reduce((s, p) => s + p[0], 0) / common.length, cy = common.reduce((s, p) => s + p[1], 0) / common.length
      const sheetPt = (id: FaceId): Pt => { const v = transform(invert4(end.faces[id]!.matrix), [cx, cy, 0]); return [v[0], v[1]] }
      const sa = sheetPt(a), sb = sheetPt(b)
      const z = (p: Pose, id: FaceId, s: Pt) => transform(p.faces[id]!.matrix, [s[0], s[1], 0])[2]
      let aOver: boolean
      const dz = z(end, a, sa) - z(end, b, sb)
      if (Math.abs(dz) > tol * 10) aOver = dz > 0
      else if (together(a, b)) {
        const before = (prev.layer[a] ?? 0) - (prev.layer[b] ?? 0)
        if (before === 0) throw new Error(`faces ${a} and ${b} overlap at keyframe ${k} and lay level at keyframe ${k - 1}: the layer order is undefined`)
        const turned = (prev.up[a] ?? 1) !== up[a]
        aOver = (before > 0) !== turned
      } else {
        // Read a little before the landing; a path that ends flat very slowly (a petal's kite creases near the end) is read further back
        let dn = 0
        for (let i = 0; i < EARLIER.length && Math.abs(dn) < tol; i++) {
          const p = i === 0 ? near : modelPose(m, k - EARLIER[i]!, tree)
          dn = z(p, a, sa) - z(p, b, sb)
        }
        if (Math.abs(dn) < tol) throw new Error(`faces ${a} and ${b} land on each other at keyframe ${k} from no side: the layer order is undefined`)
        aOver = dn > 0
      }
      if (aOver) above.get(a)!.add(b)
      else above.get(b)!.add(a)
      over.push(aOver ? [a, b] : [b, a])
    }
  }
  // Longest chain from the bottom: a face's layer is one over the highest face it lies on
  const memo = new Map<FaceId, number>()
  const visiting = new Set<FaceId>()
  const depth = (id: FaceId): number => {
    const known = memo.get(id)
    if (known !== undefined) return known
    if (visiting.has(id)) throw new Error(`the faces at keyframe ${k} lie over each other in a cycle through ${id}`)
    visiting.add(id)
    let d = 0
    for (const b of above.get(id)!) d = Math.max(d, depth(b) + 1)
    visiting.delete(id)
    memo.set(id, d)
    return d
  }
  const base = depth(m.root)
  for (const f of m.faces) { layer[f.id] = f.page ? 0 : depth(f.id) - base; up[f.id] ??= 1 }
  for (const c of treeCreases(m)) step[c.id] = (layer[c.child]! - layer[c.parent]!) * up[c.parent]!
  return { layer, up, step, over }
}
