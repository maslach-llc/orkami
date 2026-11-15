// The general closure (docs/design/01-decisions.md D20; docs/study/04-models-in-steps.md
// section 4): around every interior vertex the product of the rotations about its creases, axes
// in the flat sheet's frame and taken counterclockwise, is the identity (Belcastro and Hull, as
// Tachi 2009 uses it). The residual is all nine entries of the product minus the identity (at a
// rotation by pi the skew part vanishes while the product is not the identity, and every folded
// state is full of those). Newton (Gauss-Newton with a Levenberg damping) solves the unknown
// creases' angles with every other crease held, warm-started from a guess the caller gives (the
// previous frame, carried toward the step's targets), under a fixed iteration cap and a residual
// tolerance. The Jacobian is exact (prefix and suffix products around each loop) and the normal
// equations are summed loop by loop, so a crane-sized step stays well under a millisecond a
// frame. Small dense linear algebra, written here: no dependency (D20).
//
// The order around a vertex and the global sign do not matter: the solutions of the clockwise
// product are the mirror images of the counterclockwise ones, and the mirror of a folded state
// (every angle negated) is a folded state. What matters is that every crease's angle is its own
// signed fold angle, valley positive, which the engine's angles are (D3).
import type { Pt } from './affine.ts'
import { onSegment, tolerance, type CreaseId, type Fold } from './fold.ts'
import { interiorVertices } from './vertex.ts'

/** One crease leaving an interior vertex: its direction from the vertex, radians in the sheet. A crease that runs through the vertex leaves it twice. */
export interface LoopRay {
  crease: CreaseId
  dir: number
}

/** An interior vertex and its creases in counterclockwise order of direction. */
export interface VertexLoop {
  vertex: Pt
  rays: LoopRay[]
}

export interface SolveOptions {
  /** The iteration cap (default `SOLVER.iterations`). */
  iterations?: number
  /** The residual the loops must close to, the largest entry of any product minus the identity (default `SOLVER.tolerance`). */
  tolerance?: number
}

export interface SolveResult {
  ok: boolean
  iterations: number
  /** The largest entry of any loop's product minus the identity. */
  residual: number
  /** The vertex with the largest residual, null when no loop was constrained. */
  vertex: Pt | null
}

/** The solver's defaults: a closed loop is one whose product is the identity to 1e-10; at most 64 Newton iterations a frame. */
export const SOLVER = { iterations: 64, tolerance: 1e-10 }

const loopCache = new WeakMap<Fold, VertexLoop[]>()

/** Every interior vertex of the fold's sheet with its creases in counterclockwise order (page faces and their hinges left out: the page is the ground, D13). Cached per fold object. */
export function vertexLoops(fold: Fold): VertexLoop[] {
  const known = loopCache.get(fold)
  if (known) return known
  const tol = tolerance(fold)
  const page = new Set(fold.faces.filter(f => f.page).map(f => f.id))
  const creases = fold.creases.filter(c => !page.has(c.parent) && !page.has(c.child))
  const same = (p: Pt, q: Pt) => Math.hypot(p[0] - q[0], p[1] - q[1]) < tol
  const out: VertexLoop[] = []
  for (const v of interiorVertices({ ...fold, faces: fold.faces.filter(f => !f.page), creases })) {
    const rays: LoopRay[] = []
    for (const c of creases) {
      const dirTo = (p: Pt) => Math.atan2(p[1] - v[1], p[0] - v[0])
      if (same(c.a, v)) rays.push({ crease: c.id, dir: dirTo(c.b) })
      else if (same(c.b, v)) rays.push({ crease: c.id, dir: dirTo(c.a) })
      else if (onSegment(v, c.a, c.b, tol)) rays.push({ crease: c.id, dir: dirTo(c.a) }, { crease: c.id, dir: dirTo(c.b) })
    }
    rays.sort((a, b) => a.dir - b.dir)
    if (rays.length) out.push({ vertex: v, rays })
  }
  loopCache.set(fold, out)
  return out
}

// --- 3x3 matrices, row major

type M3 = Float64Array

const I3 = () => { const m = new Float64Array(9); m[0] = m[4] = m[8] = 1; return m }

/** Rotation by `rho` about the unit axis (cos a, sin a, 0). */
function rot(out: M3, a: number, rho: number): M3 {
  const x = Math.cos(a), y = Math.sin(a)
  const c = Math.cos(rho), s = Math.sin(rho), t = 1 - c
  out[0] = t * x * x + c; out[1] = t * x * y; out[2] = y * s
  out[3] = t * x * y; out[4] = t * y * y + c; out[5] = -x * s
  out[6] = -y * s; out[7] = x * s; out[8] = c
  return out
}

function mul(out: M3, p: M3, q: M3): M3 {
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    out[i * 3 + j] = p[i * 3]! * q[j]! + p[i * 3 + 1]! * q[3 + j]! + p[i * 3 + 2]! * q[6 + j]!
  }
  return out
}

/** The nine entries of a loop's product minus the identity at the given angles (a crease not listed at 0). */
export function loopResidual(loop: VertexLoop, angles: Record<CreaseId, number>): number[] {
  let m = I3()
  const r = new Float64Array(9), tmp = new Float64Array(9)
  for (const ray of loop.rays) { mul(tmp, m, rot(r, ray.dir, angles[ray.crease] ?? 0)); m = tmp.slice() }
  return Array.from(m, (v, i) => v - (i % 4 === 0 ? 1 : 0))
}

/** The largest residual entry over the loops, and the loop it is at. */
export function loopsResidual(loops: VertexLoop[], angles: Record<CreaseId, number>): { residual: number, vertex: Pt | null } {
  let worst = 0, at: Pt | null = null
  for (const l of loops) {
    const r = loopResidual(l, angles).reduce((m, v) => Math.max(m, Math.abs(v)), 0)
    if (r > worst || at === null) { worst = Math.max(worst, r); at = l.vertex }
  }
  return { residual: worst, vertex: at }
}

/** The loops a set of moving creases touches: every loop with a ray on one of them. */
export function touchedLoops(loops: VertexLoop[], moving: Set<CreaseId>): VertexLoop[] {
  return loops.filter(l => l.rays.some(r => moving.has(r.crease)))
}

/** Solve the symmetric positive definite system A x = b (n x n, row major) by Cholesky; A is overwritten. */
function cholesky(A: Float64Array, b: Float64Array, n: number): Float64Array | null {
  for (let j = 0; j < n; j++) {
    let d = A[j * n + j]!
    for (let k = 0; k < j; k++) d -= A[j * n + k]! ** 2
    if (!(d > 0)) return null
    const l = Math.sqrt(d)
    A[j * n + j] = l
    for (let i = j + 1; i < n; i++) {
      let s = A[i * n + j]!
      for (let k = 0; k < j; k++) s -= A[i * n + k]! * A[j * n + k]!
      A[i * n + j] = s / l
    }
  }
  const x = b.slice()
  for (let i = 0; i < n; i++) {
    let s = x[i]!
    for (let k = 0; k < i; k++) s -= A[i * n + k]! * x[k]!
    x[i] = s / A[i * n + i]!
  }
  for (let i = n - 1; i >= 0; i--) {
    let s = x[i]!
    for (let k = i + 1; k < n; k++) s -= A[k * n + i]! * x[k]!
    x[i] = s / A[i * n + i]!
  }
  return x
}

/**
 * Close the loops by Newton on the `unknowns` creases' angles, written into `angles` in place
 * from the values it holds (the warm start); every other crease is held. Angles stay in
 * [-pi, pi]: the solver never crosses a flat fold (D20, R5). The result says whether every
 * loop closed to the tolerance within the iteration cap, and where it is worst; on failure the
 * angles are the best the solver found, for the caller to report, never to pose.
 */
export function closeLoops(loops: VertexLoop[], angles: Record<CreaseId, number>, unknowns: CreaseId[], options: SolveOptions = {}): SolveResult {
  const cap = options.iterations ?? SOLVER.iterations
  const tol = options.tolerance ?? SOLVER.tolerance
  const n = unknowns.length
  const index = new Map(unknowns.map((id, i) => [id, i]))
  // Each ray's unknown, or -1 for a held crease
  const rayIdx = loops.map(l => l.rays.map(r => index.get(r.crease) ?? -1))
  const axes = loops.map(l => l.rays.map(r => [Math.cos(r.dir), Math.sin(r.dir)] as const))
  const maxR = loops.reduce((m, l) => Math.max(m, l.rays.length), 0)
  const pre = Array.from({ length: maxR + 1 }, () => new Float64Array(9))
  const suf = Array.from({ length: maxR + 1 }, () => new Float64Array(9))
  const rots = Array.from({ length: maxR }, () => new Float64Array(9))
  const tmp = new Float64Array(9), col = new Float64Array(9)
  const val = (k: CreaseId) => angles[k] ?? 0

  // The residual, and with `normal` the normal equations J^T J and J^T r, loop by loop
  const JtJ = new Float64Array(n * n), Jtr = new Float64Array(n)
  const evaluate = (normal: boolean): { residual: number, vertex: Pt | null, sq: number } => {
    if (normal) { JtJ.fill(0); Jtr.fill(0) }
    let worst = 0, sq = 0, at: Pt | null = null
    for (let li = 0; li < loops.length; li++) {
      const l = loops[li]!, ids = rayIdx[li]!, m = l.rays.length
      for (let k = 0; k < m; k++) rot(rots[k]!, l.rays[k]!.dir, val(l.rays[k]!.crease))
      pre[0]!.set(I3())
      for (let k = 0; k < m; k++) mul(pre[k + 1]!, pre[k]!, rots[k]!)
      const P = pre[m]!
      const r = new Float64Array(9)
      let lw = 0
      for (let i = 0; i < 9; i++) { r[i] = P[i]! - (i % 4 === 0 ? 1 : 0); lw = Math.max(lw, Math.abs(r[i]!)); sq += r[i]! ** 2 }
      if (lw > worst || at === null) { worst = Math.max(worst, lw); at = l.vertex }
      if (!normal || !ids.some(i => i >= 0)) continue
      suf[m]!.set(I3())
      for (let k = m - 1; k >= 0; k--) mul(suf[k]!, rots[k]!, suf[k + 1]!)
      // dP / d rho_k = pre_k K_k suf_k, K_k the cross-product matrix of the ray's axis
      const cols: { u: number, c: Float64Array }[] = []
      for (let k = 0; k < m; k++) {
        const u = ids[k]!
        if (u < 0) continue
        const [x, y] = axes[li]![k]!
        const S = suf[k]!
        // K S, K = [[0, 0, y], [0, 0, -x], [-y, x, 0]]
        for (let j = 0; j < 3; j++) {
          tmp[j] = y * S[6 + j]!
          tmp[3 + j] = -x * S[6 + j]!
          tmp[6 + j] = -y * S[j]! + x * S[3 + j]!
        }
        mul(col, pre[k]!, tmp)
        const same = cols.find(e => e.u === u)
        if (same) for (let i = 0; i < 9; i++) same.c[i]! += col[i]!
        else cols.push({ u, c: col.slice() })
      }
      for (const a of cols) {
        let g = 0
        for (let i = 0; i < 9; i++) g += a.c[i]! * r[i]!
        Jtr[a.u]! += g
        for (const b of cols) {
          let s = 0
          for (let i = 0; i < 9; i++) s += a.c[i]! * b.c[i]!
          JtJ[a.u * n + b.u]! += s
        }
      }
    }
    return { residual: worst, vertex: at, sq }
  }

  let cur = evaluate(n > 0)
  let it = 0
  let lambda = 1e-12
  const clamp = (a: number) => Math.min(Math.PI, Math.max(-Math.PI, a))
  while (cur.residual > tol && it < cap && n > 0) {
    it++
    let scale = 0
    for (let i = 0; i < n; i++) scale = Math.max(scale, JtJ[i * n + i]!)
    const A0 = JtJ.slice(), g = Jtr.slice()
    const x0 = unknowns.map(val)
    let accepted = false
    for (let tries = 0; tries < 12 && !accepted; tries++) {
      const A = A0.slice()
      for (let i = 0; i < n; i++) A[i * n + i]! += lambda * Math.max(scale, 1e-12) + 1e-300
      const rhs = new Float64Array(n)
      for (let i = 0; i < n; i++) rhs[i] = -g[i]!
      const d = cholesky(A, rhs, n)
      if (!d) { lambda *= 10; continue }
      unknowns.forEach((id, i) => { angles[id] = clamp(x0[i]! + d[i]!) })
      const next = evaluate(true)
      if (next.sq <= cur.sq * (1 + 1e-12) || next.residual <= tol) {
        cur = next
        accepted = true
        lambda = Math.max(1e-15, lambda / 10)
      } else {
        unknowns.forEach((id, i) => { angles[id] = x0[i]! })
        lambda *= 10
      }
    }
    if (!accepted) { cur = evaluate(true); break }
  }
  return { ok: cur.residual <= tol, iterations: it, residual: cur.residual, vertex: cur.vertex }
}

/** Close a fold's loops around the creases in `unknowns`: the loops they touch, each at its vertex (`vertexLoops`), solved by `closeLoops`. The general solver's form of `solveClosure` (D10): either may close a base. */
export function closeFold(fold: Fold, angles: Record<CreaseId, number>, unknowns: CreaseId[], options: SolveOptions = {}): SolveResult {
  return closeLoops(touchedLoops(vertexLoops(fold), new Set(unknowns)), angles, unknowns, options)
}
