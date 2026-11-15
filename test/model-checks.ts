// The paper checks every model of the library passes (doc 14), shared by the library suite and
// `test/crane.test.ts`'s ways of looking: every step end flat-folded, every sampled frame rigid
// and joined, no two faces passing through each other, the model unfolding exactly flat.
import { treeCreases } from '../src/core/fold.ts'
import { jointGap, keyFold, modelPose, type Model } from '../src/core/model.ts'
import { playModel } from '../src/core/script/play.ts'
import { transform } from '../src/core/space.ts'
import { hingeTree } from '../src/core/tree.ts'
import { flatFoldable } from '../src/core/vertex.ts'

type V = [number, number, number]
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** Segment p-q crosses the plane of triangle abc strictly and meets it strictly inside (eps from every edge): one sheet passing through another. Paper lying on paper (coplanar) and faces meeting on a crease or a corner do not count. */
export function pierces(p: V, q: V, a: V, b: V, c: V, eps: number): boolean {
  const n = cross(sub(b, a), sub(c, a))
  const nl = Math.hypot(...n)
  if (nl < 1e-12) return false
  const dp = dot(n, sub(p, a)) / nl, dq = dot(n, sub(q, a)) / nl
  if (!((dp > eps && dq < -eps) || (dp < -eps && dq > eps))) return false
  const t = dp / (dp - dq)
  const x: V = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]
  for (const [u, w] of [[a, b], [b, c], [c, a]] as [V, V][]) {
    const e = sub(w, u)
    if (dot(cross(e, sub(x, u)), n) / nl / Math.hypot(...e) < eps) return false
  }
  return true
}
export const trianglesCross = (A: [V, V, V], B: [V, V, V], eps: number) =>
  [0, 1, 2].some(i => pierces(A[i]!, A[(i + 1) % 3]!, B[0], B[1], B[2], eps) || pierces(B[i]!, B[(i + 1) % 3]!, A[0], A[1], A[2], eps))

/** Every step end flat-folded: each crease at 0 or a half turn, and Maekawa and Kawasaki at every vertex. The faults, empty when it is. */
export function flatEnds(m: Model): string[] {
  const bad: string[] = []
  for (let k = 1; k <= m.steps.length; k++) {
    for (const [id, a] of Object.entries(m.keys[k]!)) if (!(Math.abs(a) < 1e-9 || Math.abs(Math.abs(a) - Math.PI) < 1e-9)) bad.push(`keyframe ${k}: crease ${id} at ${a}`)
    for (const v of flatFoldable(keyFold(m, k))) bad.push(`keyframe ${k} (${m.steps[k - 1]!.name}): ${JSON.stringify(v)}`)
  }
  return bad
}

/** The worst joint gap and change of a face's shape over every sampled frame. */
export function rigidity(m: Model, samples = 8): { gap: number; shape: number } {
  const tree = hingeTree(m)
  let gap = 0, shape = 0
  for (let k = 0; k < m.steps.length; k++) for (let i = 0; i <= samples; i++) {
    const p = modelPose(m, k + i / samples, tree)
    gap = Math.max(gap, jointGap(m, p).gap)
    for (const f of m.faces) {
      const q = f.pts.map(pt => transform(p.faces[f.id]!.matrix, [pt[0], pt[1], 0]))
      for (let a = 0; a < q.length; a++) for (let b = a + 1; b < q.length; b++) {
        const d0 = Math.hypot(f.pts[a]![0] - f.pts[b]![0], f.pts[a]![1] - f.pts[b]![1])
        shape = Math.max(shape, Math.abs(Math.hypot(q[a]![0] - q[b]![0], q[a]![1] - q[b]![1], q[a]![2] - q[b]![2]) - d0))
      }
    }
  }
  return { gap, shape }
}

/** Every pair of faces passing through each other at a sampled frame inside a step, named. */
export function crossings(m: Model, samples = 8): string[] {
  const tree = hingeTree(m)
  const eps = 1e-6 * m.sheet.width
  const bad: string[] = []
  for (let k = 0; k < m.steps.length; k++) for (let i = 1; i < samples; i++) {
    const p = modelPose(m, k + i / samples, tree)
    const tris: { f: string; t: [V, V, V]; lo: V; hi: V }[] = []
    for (const f of m.faces) {
      const q = f.pts.map(pt => transform(p.faces[f.id]!.matrix, [pt[0], pt[1], 0]) as V)
      for (let j = 1; j + 1 < q.length; j++) {
        const t: [V, V, V] = [q[0]!, q[j]!, q[j + 1]!]
        const lo = [0, 1, 2].map(d => Math.min(...t.map(v => v[d]!)) - eps) as V
        const hi = [0, 1, 2].map(d => Math.max(...t.map(v => v[d]!)) + eps) as V
        tris.push({ f: f.id, t, lo, hi })
      }
    }
    for (let a = 0; a < tris.length; a++) for (let b = a + 1; b < tris.length; b++) {
      const A = tris[a]!, B = tris[b]!
      if (A.f === B.f) continue
      if (A.lo[0] > B.hi[0] || B.lo[0] > A.hi[0] || A.lo[1] > B.hi[1] || B.lo[1] > A.hi[1] || A.lo[2] > B.hi[2] || B.lo[2] > A.hi[2]) continue
      if (trianglesCross(A.t, B.t, eps)) bad.push(`${m.steps[k]!.name} at ${i}/${samples}: ${A.f} and ${B.f}`)
    }
  }
  return bad
}

/** Played back from the finished model to s = 0, every face lies exactly flat where it started and every crease is open. */
export function unfoldsFlat(m: Model): boolean {
  const down = playModel(m, { from: m.steps.length, to: 0 })
  const end = down.frame(down.duration)
  if (end.s !== 0) return false
  const p = modelPose(m, end.s, hingeTree(m))
  for (const f of m.faces) {
    const mt = p.faces[f.id]!.matrix
    for (let i = 0; i < 16; i++) if (mt[i] !== (i % 5 === 0 ? 1 : 0)) return false
  }
  return Object.values(p.angles).every(a => Math.abs(a) < 1e-12)
}

/** The creases a model's steps move, by step: used to read which crease each step made. */
export const movedBy = (m: Model, k: number) => treeCreases(m).filter(c => c.id in m.steps[k]!.moves).map(c => c.id)
