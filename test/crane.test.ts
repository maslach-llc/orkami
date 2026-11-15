// The traditional crane (doc 13): the script compiles to the study's steps, every step ends
// flat-folded, every sampled frame is rigid, joined and free of faces passing through faces, the
// crease pattern is the one the study worked out (docs/study/04-models-in-steps.md, section 6,
// and the bird base checked against a reference pattern, D8), it unfolds exactly flat, the WebGL
// driver builds it and the CSS driver refuses it by name.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { modelFromFOLD, modelToFOLD } from '../src/core/fold-format.ts'
import { jointGap, keyFold, modelPose, type Model } from '../src/core/model.ts'
import { crane, craneScript } from '../src/core/models/index.ts'
import { creaseDuration } from '../src/core/schedule.ts'
import { playModel } from '../src/core/script/play.ts'
import { transform } from '../src/core/space.ts'
import { hingeTree, reach } from '../src/core/tree.ts'
import { flatFoldable } from '../src/core/vertex.ts'
import { treeCreases } from '../src/core/fold.ts'
import { cssModelRefusal, mountModel } from '../src/css/model.ts'
import { buildModel } from '../src/three/index.ts'
import { block } from './fake-dom.ts'

const S = 240
const root = join(import.meta.dirname, '..')
const t0 = performance.now()
const m: Model = crane(S)
const built = performance.now() - t0
const tree = hingeTree(m)
const T = Math.tan(Math.PI / 8) / 2

const STEPS = [
  'square', 'preliminaryBase', 'kiteFrontLeft', 'kiteFrontRight', 'unfoldKiteFrontRight', 'unfoldKiteFrontLeft', 'petalFront',
  'turnOverBack', 'kiteBackLeft', 'kiteBackRight', 'unfoldKiteBackRight', 'unfoldKiteBackLeft', 'petalBack',
  'narrowBackLeft', 'narrowBackRight', 'turnOverFront', 'narrowFrontLeft', 'narrowFrontRight', 'neck', 'tail', 'head',
  'wingFront', 'turnOverWing', 'wingBack', 'crane',
]
const K = (name: string) => STEPS.indexOf(name) + 1

test('the script in models/ is the one the library compiles, and it compiles to the study\'s steps', () => {
  const json = JSON.parse(readFileSync(join(root, 'models/crane.orkami.json'), 'utf8'))
  assert.deepEqual(craneScript, json)
  assert.equal(m.name, 'crane')
  assert.deepEqual(m.steps.map(s => s.name), STEPS)
  for (const s of m.steps) assert.ok(s.caption && s.caption.length > 10, `step ${s.name} has a caption`)
  // The library builds it once per size
  assert.equal(crane(S), m)
  // Each petal fold folds on the kite creases made and unfolded before it (s3, s4; s9, s10), cutting no new ones there
  assert.ok(Object.keys(m.steps[K('petalFront') - 1]!.moves).some(id => id.startsWith('s3.')))
  assert.ok(Object.keys(m.steps[K('petalBack') - 1]!.moves).some(id => id.startsWith('s9.')))
  assert.ok(!m.creases.some(c => /^s7a\.|^s7b\.|^s13a\.|^s13b\./.test(c.id)), 'a petal cut a kite line again')
  console.log(`# the crane: ${m.faces.length} faces, ${m.creases.length} creases, ${m.steps.length} steps, compiled in ${(built / 1000).toFixed(1)} s`)
})

test('every step\'s duration comes from its reach, a short hold rests after it, and it plays both ways', () => {
  for (const s of m.steps) {
    assert.equal(s.hold, 300)
    if (s.view) { assert.equal(s.duration, 700); continue }
    const moved = treeCreases(m).filter(c => c.id in s.moves || (s.via && c.id in s.via.moves))
    const far = moved.reduce((r, c) => Math.max(r, reach(m, c.id, tree)), 0)
    assert.equal(s.duration, creaseDuration(far), s.name)
  }
  const up = playModel(m), down = playModel(m, { from: m.steps.length, to: 0 })
  assert.equal(up.duration, down.duration)
  assert.equal(up.frame(up.duration).s, m.steps.length)
  assert.equal(down.frame(down.duration).s, 0)
  assert.equal(down.frame(0).caption, m.steps[m.steps.length - 1]!.caption)
})

test('every step ends flat-folded: each crease at 0 or a half turn, Maekawa and Kawasaki at every vertex', () => {
  for (let k = 1; k <= m.steps.length; k++) {
    for (const [id, a] of Object.entries(m.keys[k]!)) assert.ok(Math.abs(a) < 1e-9 || Math.abs(Math.abs(a) - Math.PI) < 1e-9, `keyframe ${k}: crease ${id} at ${a}`)
    assert.deepEqual(flatFoldable(keyFold(m, k)), [], `keyframe ${k} (${m.steps[k - 1]!.name})`)
  }
})

/** Faces' corners in 3D at s. */
const posed = (s: number) => {
  const p = modelPose(m, s, tree)
  return { p, pts: new Map(m.faces.map(f => [f.id, f.pts.map(q => transform(p.faces[f.id]!.matrix, [q[0], q[1], 0]))])) }
}
const SAMPLES = 8

test('every sampled frame is rigid and joined: no face changes shape, the sheet never comes apart', () => {
  let gap = 0, shape = 0
  for (let k = 0; k < m.steps.length; k++) for (let i = 0; i <= SAMPLES; i++) {
    const { p, pts } = posed(k + i / SAMPLES)
    gap = Math.max(gap, jointGap(m, p).gap)
    for (const f of m.faces) {
      const q = pts.get(f.id)!
      for (let a = 0; a < q.length; a++) for (let b = a + 1; b < q.length; b++) {
        const d0 = Math.hypot(f.pts[a]![0] - f.pts[b]![0], f.pts[a]![1] - f.pts[b]![1])
        shape = Math.max(shape, Math.abs(Math.hypot(q[a]![0] - q[b]![0], q[a]![1] - q[b]![1], q[a]![2] - q[b]![2]) - d0))
      }
    }
  }
  assert.ok(gap < 1e-6 * S, `the sheet comes apart by ${gap}`)
  assert.ok(shape < 1e-6 * S, `a face changes shape by ${shape}`)
})

// --- faces passing through faces: a triangle-triangle test over the posed faces, coarse

type V = [number, number, number]
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** Segment p-q crosses the plane of triangle abc strictly and meets it strictly inside (eps from every edge): one sheet passing through another. Paper lying on paper (coplanar) and faces meeting on a crease or a corner do not count. */
function pierces(p: V, q: V, a: V, b: V, c: V, eps: number): boolean {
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
const trianglesCross = (A: [V, V, V], B: [V, V, V], eps: number) =>
  [0, 1, 2].some(i => pierces(A[i]!, A[(i + 1) % 3]!, B[0], B[1], B[2], eps) || pierces(B[i]!, B[(i + 1) % 3]!, A[0], A[1], A[2], eps))

test('the triangle test sees one sheet through another, and not paper lying on paper or meeting on a crease', () => {
  const flat: [V, V, V] = [[0, 0, 0], [10, 0, 0], [0, 10, 0]]
  assert.ok(trianglesCross(flat, [[2, 2, -5], [2, 2, 5], [6, 1, 0]], 1e-6))
  assert.ok(!trianglesCross(flat, [[1, 1, 0], [5, 1, 0], [1, 5, 0]], 1e-6))
  assert.ok(!trianglesCross(flat, [[0, 0, 0], [10, 0, 0], [0, 0, 10]], 1e-6))
  assert.ok(!trianglesCross(flat, [[20, 20, -5], [20, 20, 5], [26, 21, 0]], 1e-6))
})

test('no two faces pass through each other at any sampled frame', () => {
  const eps = 1e-6 * S
  const bad: string[] = []
  for (let k = 0; k < m.steps.length; k++) for (let i = 1; i < SAMPLES; i++) {
    const { pts } = posed(k + i / SAMPLES)
    const tris: { f: string; t: [V, V, V] }[] = []
    for (const f of m.faces) {
      const q = pts.get(f.id)! as V[]
      for (let j = 1; j + 1 < q.length; j++) tris.push({ f: f.id, t: [q[0]!, q[j]!, q[j + 1]!] })
    }
    for (let a = 0; a < tris.length; a++) for (let b = a + 1; b < tris.length; b++) {
      if (tris[a]!.f !== tris[b]!.f && trianglesCross(tris[a]!.t, tris[b]!.t, eps)) bad.push(`${m.steps[k]!.name} at ${i}/${SAMPLES}: ${tris[a]!.f} and ${tris[b]!.f}`)
    }
  }
  assert.deepEqual(bad, [])
})

// --- the crease pattern against the study's (section 6) and the reference bird base

type Seg = { a: [number, number]; b: [number, number]; asg: 'M' | 'V' }
const seg = (a: [number, number], b: [number, number], asg: 'M' | 'V'): Seg => ({ a, b, asg })
const swap = (s: Seg): Seg => ({ ...s, a: [s.a[1], s.a[0]], b: [s.b[1], s.b[0]] })
const turn = (s: Seg): Seg => ({ ...s, a: [1 - s.a[1], 1 - s.a[0]], b: [1 - s.b[1], 1 - s.b[0]] })
const four = (list: Seg[]) => [...list, ...list.map(swap), ...list.map(turn), ...list.map(s => turn(swap(s)))]

/** The folded creases at keyframe k that lie on reference segment r, the covered length, and any whose assignment differs. */
function cover(k: number, r: Seg, tol = 1e-6 * S) {
  const key = m.keys[k]!
  const A: [number, number] = [r.a[0] * S, r.a[1] * S], B: [number, number] = [r.b[0] * S, r.b[1] * S]
  const L = Math.hypot(B[0] - A[0], B[1] - A[1])
  const u = [(B[0] - A[0]) / L, (B[1] - A[1]) / L]
  const off = (p: [number, number]) => Math.abs((p[0] - A[0]) * u[1] - (p[1] - A[1]) * u[0])
  const at = (p: [number, number]) => (p[0] - A[0]) * u[0] + (p[1] - A[1]) * u[1]
  const spans: [number, number][] = []
  const wrong: string[] = []
  for (const c of m.creases) {
    const angle = key[c.id] ?? 0
    if (Math.abs(Math.abs(angle) - Math.PI) > 1e-9 || off(c.a) > tol || off(c.b) > tol) continue
    const lo = Math.max(0, Math.min(at(c.a), at(c.b))), hi = Math.min(L, Math.max(at(c.a), at(c.b)))
    if (hi - lo <= tol) continue
    spans.push([lo, hi])
    if ((angle > 0 ? 'V' : 'M') !== r.asg) wrong.push(c.id)
  }
  spans.sort((p, q) => p[0] - q[0])
  let covered = 0, end = 0
  for (const [lo, hi] of spans) { if (hi > end) { covered += hi - Math.max(lo, end); end = hi } }
  return { covered: covered / L, wrong }
}

// The bird base (study K9): the four inner midlines and the diagonal B-D valley and mountain as
// the collapse made them, the petal lines p-q and pC-qC mountain, the eight kite creases valley,
// as seen from the sheet's front; the outer midlines and the diagonal A-C flat
const BIRD: Seg[] = [
  ...four([seg([0.5, 0.5], [0.5, T], 'V'), seg([0, 0], [0.5, T], 'V'), seg([1, 0], [0.5, T], 'V')]),
  seg([1, 0], [0, 1], 'M'), seg([0.5, T], [T, 0.5], 'M'), seg([1 - T, 0.5], [0.5, 1 - T], 'M'),
]

test('the bird base is the study\'s: 16 folded creases on its lines with its assignments, and nothing else folded', () => {
  const k = K('petalBack')
  const lines = [...new Map(BIRD.map(s => [JSON.stringify([s.a, s.b].sort()), s])).values()]
  assert.equal(lines.length, 15) // the diagonal B-D is one line through O: 16 creases
  for (const r of lines) {
    const { covered, wrong } = cover(k, r)
    assert.ok(covered > 1 - 1e-9, `(${r.a}) - (${r.b}) is ${(covered * 100).toFixed(1)}% folded`)
    assert.deepEqual(wrong, [], `(${r.a}) - (${r.b}) should be ${r.asg}`)
  }
  // Every folded crease lies on one of them
  const tol = 1e-6 * S
  const onBird = (c: { a: number[]; b: number[] }) => BIRD.some(r => [c.a, c.b].every(p => {
    const A = [r.a[0] * S, r.a[1] * S], B = [r.b[0] * S, r.b[1] * S], L = Math.hypot(B[0]! - A[0]!, B[1]! - A[1]!)
    return Math.abs((p[0]! - A[0]!) * (B[1]! - A[1]!) - (p[1]! - A[1]!) * (B[0]! - A[0]!)) / L < tol
  }))
  const extra = m.creases.filter(c => Math.abs(Math.abs(m.keys[k]![c.id] ?? 0) - Math.PI) < 1e-9 && !onBird(c)).map(c => c.id)
  assert.deepEqual(extra, [])
})

// The reference: Origami Simulator's bird base (MIT; assets/Bases/birdBase.svg, read 2026-11-15 at
// raw.githubusercontent.com/amandaghassaei/OrigamiSimulator/master/assets/Bases/birdBase.svg; facts
// only, nothing copied, D8). Its sheet runs from (432, 288) to (2448, 2304); its 16 lines, in
// those units: 8 from the corners to the four points (1440, 720), (2016, 1296), (1440, 1872),
// (864, 1296) on the midlines, the two midlines' inner parts between those points, their four
// outer parts, and both diagonals. It rounds the points to a quarter of the half side (0.2143 of
// the side where the construction gives 0.2071) and draws the folded state its simulator starts
// from, so it is compared line for line on the sheet, to within that rounding, not by assignment.
const REF_SIDE = 2016, REF_O: [number, number] = [432, 288]
const REF_LINES: [number, number, number, number][] = [
  [432, 288, 2448, 2304], [864, 1296, 2016, 1296], [1440, 720, 1440, 1872], [432, 288, 1440, 720],
  [2448, 288, 1440, 720], [2448, 288, 2016, 1296], [2448, 2304, 2016, 1296], [2448, 2304, 1440, 1872],
  [432, 2304, 1440, 1872], [432, 2304, 864, 1296], [432, 288, 864, 1296], [864, 1296, 432, 1296],
  [2016, 1296, 2448, 1296], [1440, 720, 1440, 288], [1440, 1872, 1440, 2304], [432, 2304, 2448, 288],
]

test('every line of the reference bird base carries creases of the crane by the bird base, to within its rounding', () => {
  // Every crease of the pattern counts, folded or not: the diagonal A-C is never folded in this
  // sequence (the collapse does the traditional pre-creasing in one motion), yet it is a line of it
  const made = m.creases
  const tol = 0.0075 * S
  for (const [x1, y1, x2, y2] of REF_LINES) {
    const a: [number, number] = [(x1 - REF_O[0]) / REF_SIDE * S, (y1 - REF_O[1]) / REF_SIDE * S]
    const b: [number, number] = [(x2 - REF_O[0]) / REF_SIDE * S, (y2 - REF_O[1]) / REF_SIDE * S]
    const L = Math.hypot(b[0] - a[0], b[1] - a[1])
    // A crease of ours with both ends within the rounding of the reference line, and between its ends
    const near = made.filter(c => [c.a, c.b].every(p => {
      const off = Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / L
      const t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (L * L)
      return off < tol && t > -0.03 && t < 1.03
    }))
    const len = near.reduce((s, c) => s + Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]), 0)
    assert.ok(len > L * 0.95, `the reference line (${x1}, ${y1}) - (${x2}, ${y2}) has ${(len / L * 100).toFixed(0)}% of its length in creases of ours`)
  }
})

/** The study prints its points to four decimals: within half a unit of the last place. */
const ROUNDED = 6e-5 * S

test('the narrowing folds and the neck and tail are the study\'s creases (K10, K11)', () => {
  // K10, front right around p, the other three by the square's symmetry
  const narrow = four([
    seg([0.3244, 0.1344], [1, 0], 'M'), seg([1, 0], [0.5, 0.3341], 'V'),
    seg([0.3244, 0.1344], [0.4239, 0.2832], 'V'), seg([0.5, 0.3341], [0.4239, 0.2832], 'M'),
  ])
  for (const r of narrow) {
    const { covered, wrong } = cover(K('narrowFrontRight'), r, ROUNDED)
    assert.ok(covered > 1 - 2e-3, `narrowing (${r.a}) - (${r.b}) is ${(covered * 100).toFixed(1)}% folded`)
    assert.deepEqual(wrong, [], `narrowing (${r.a}) - (${r.b}) should be ${r.asg}`)
  }
  // K11: the neck's line through each layer; the reverse vertex on the diagonal B-D at (0.6818, 0.3182)
  const neck = [
    seg([0.5728, 0.0850], [0.55, 0], 'V'), seg([0.6378, 0.2420], [0.6818, 0.3182], 'M'),
    seg([0.6818, 0.3182], [0.7580, 0.3622], 'M'), seg([0.9150, 0.4272], [1, 0.45], 'V'),
  ]
  for (const r of [...neck, ...neck.map(swap)]) {
    const { covered, wrong } = cover(K('tail'), r, ROUNDED)
    assert.ok(covered > 1 - 2e-3, `neck or tail (${r.a}) - (${r.b}) is ${(covered * 100).toFixed(1)}% folded`)
    assert.deepEqual(wrong, [], `neck or tail (${r.a}) - (${r.b}) should be ${r.asg}`)
  }
})

test('the crane unfolds exactly flat', () => {
  const down = playModel(m, { from: m.steps.length, to: 0 })
  const end = down.frame(down.duration)
  assert.equal(end.s, 0)
  const p = modelPose(m, end.s, tree)
  for (const f of m.faces) {
    const mt = p.faces[f.id]!.matrix
    for (let i = 0; i < 16; i++) assert.equal(mt[i], i % 5 === 0 ? 1 : 0, `face ${f.id} is not flat`)
  }
  for (const a of Object.values(p.angles)) assert.ok(Math.abs(a) < 1e-12)
})

test('the WebGL driver builds the crane; the CSS driver refuses it by name', () => {
  const h = buildModel(m)
  assert.equal(h.groups.size, m.faces.length)
  h.set(m.steps.length)
  h.dispose()
  assert.match(cssModelRefusal(m)!, /the crane model has 80 faces and the CSS driver composites at most 48: draw it with the WebGL driver/)
  const { el } = block(S, S)
  assert.throws(() => mountModel(el as unknown as HTMLElement, m), /draw it with the WebGL driver/)
})

test('docs/models/crane.fold is the model\'s FOLD export (npm run models:fold writes it)', () => {
  const file = JSON.parse(readFileSync(join(root, 'docs/models/crane.fold'), 'utf8'))
  assert.deepEqual(file, JSON.parse(JSON.stringify(modelToFOLD(m))))
  assert.equal(file.file_frames.length, m.steps.length)
  // And it reads back as the same model: every keyframe's angles, the steps' names
  const back = modelFromFOLD(file)
  assert.deepEqual(back.steps.map(s => s.name), STEPS)
  for (let k = 0; k < m.keys.length; k++) for (const c of m.creases) assert.ok(Math.abs((back.keys[k]![c.id] ?? 0) - (m.keys[k]![c.id] ?? 0)) < 1e-9, `keyframe ${k}, ${c.id}`)
})
