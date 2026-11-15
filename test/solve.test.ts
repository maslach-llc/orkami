// The general closure (D20, D21; src/core/solve.ts): the loop constraint at every interior
// vertex, Newton on the unknown creases, a model's step played along the solved path.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Pt } from '../src/core/affine.ts'
import { assertValid, treeCreases, type Crease, type Fold } from '../src/core/fold.ts'
import { waterbomb } from '../src/core/folds/waterbomb.ts'
import { preliminary } from '../src/core/folds/preliminary.ts'
import { pose } from '../src/core/pose.ts'
import { closeFold, closeLoops, loopsResidual, SOLVER, vertexLoops, type VertexLoop } from '../src/core/solve.ts'
import { jointGap, model, modelAngles, modelPose } from '../src/core/model.ts'
import { preliminaryKitePattern, preliminaryKiteSteps } from '../src/core/models/preliminary-kite.ts'
import { modelFromFOLD, modelToFOLD } from '../src/core/fold-format.ts'

const PI = Math.PI
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

// --- single vertex: the D10 bases, the general solver against the bisection

for (const make of [waterbomb, preliminary]) {
  const f = make(100)
  test(`${f.name}: the bisection's pose closes the vertex loop, and the general solver lands on the same angles at 20 sampled t`, () => {
    const cl = f.closures![0]!
    const unknowns = [...cl.solved, cl.closing]
    const loops = vertexLoops(f)
    assert.equal(loops.length, 1)
    assert.equal(loops[0]!.rays.length, 8)
    const angles: Record<string, number> = {}
    for (const c of f.creases) angles[c.id] = 0
    let worst = 0
    // From the flat sheet toward the closed base, each frame warm-started from the last; t = 0
    // itself is a continuum of closed loops (every driven crease at pi), so the samples stop short
    for (let k = 1; k <= 20; k++) {
      const t = 1 - (k - 0.5) / 20
      const ref = pose(f, t)
      assert.ok(loopsResidual(loops, ref.angles).residual < 1e-9, `the bisection's loop at t = ${t}`)
      for (const c of treeCreases(f)) if (!unknowns.includes(c.id)) angles[c.id] = ref.angles[c.id]!
      const r = closeFold(f, angles, unknowns)
      assert.ok(r.ok, `t = ${t}: residual ${r.residual}`)
      assert.ok(r.iterations <= SOLVER.iterations)
      for (const id of unknowns) worst = Math.max(worst, Math.abs(wrap(angles[id]! - ref.angles[id]!)))
    }
    assert.ok(worst < 1e-7, `the general solver is ${worst} from the bisection`)
  })
}

// --- two vertices: the crane's petal fold (study 04, section 1; docs/study/scripts/petal.ts)

// Unit square, y down: A (0, 0), B (1, 0), O (0.5, 0.5), m1 (0.5, 0), m4 (0, 0.5), D (0, 1). The
// kite creases from A meet the midlines at p (on O-m1) and q (on O-m4); the petal line p-q joins
// the two vertices. The preliminary base holds p-O and q-O at pi and p-m1, q-m4 at pi; the petal
// fold ends at the half bird base: the kite creases and p-q at pi, p-m1 and q-m4 flat.
const tk = Math.tan(PI / 8) / 2
const loopAt = (v: Pt, rays: [string, Pt][]): VertexLoop =>
  ({ vertex: v, rays: rays.map(([crease, q]) => ({ crease, dir: Math.atan2(q[1] - v[1], q[0] - v[0]) })).sort((a, b) => a.dir - b.dir) })
const P: Pt = [0.5, tk], Q: Pt = [tk, 0.5]
const petal = [
  loopAt(P, [['pq2', [1 - tk, 0.5]], ['pO', [0.5, 0.5]], ['pq', Q], ['pA', [0, 0]], ['pm1', [0.5, 0]], ['pB', [1, 0]]]),
  loopAt(Q, [['qp2', [0.5, 1 - tk]], ['qO', [0.5, 0.5]], ['pq', P], ['qA', [0, 0]], ['qm4', [0, 0.5]], ['qD', [0, 1]]]),
]

test('the petal fold: two vertices sharing the petal line close at every frame from the preliminary base to the half bird base', () => {
  const start: Record<string, number> = { pq2: 0, pO: PI, pq: 0, pA: 0, pm1: PI, pB: 0, qp2: 0, qO: PI, qA: 0, qm4: PI, qD: 0 }
  const goal: Record<string, number> = { pA: PI, pm1: 0, pB: PI, qA: PI, qm4: 0, qD: PI }
  const unknowns = Object.keys(goal)
  assert.ok(loopsResidual(petal, start).residual < 1e-12, 'the preliminary base closes')
  const end = { ...start, ...goal, pq: -PI }
  assert.ok(loopsResidual(petal, end).residual < 1e-12, 'the half bird base closes')
  const a = { ...start }
  const N = 200
  let worst = 0, iterations = 0
  for (let k = 1; k <= N; k++) {
    a.pq = -PI * k / N
    for (const id of unknowns) a[id] = a[id]! + (goal[id]! - start[id]!) / N
    const r = closeLoops(petal, a, unknowns)
    assert.ok(r.ok, `frame ${k}: residual ${r.residual} at ${r.vertex}`)
    worst = Math.max(worst, r.residual)
    iterations = Math.max(iterations, r.iterations)
  }
  for (const id of unknowns) assert.ok(Math.abs(wrap(a[id]! - goal[id]!)) < 1e-4, `${id} ends at ${a[id]}, not ${goal[id]}`)
  // The mirror across the diagonal O-A: the two vertices fold alike
  for (const [x, y] of [['pA', 'qA'], ['pB', 'qD'], ['pm1', 'qm4']] as const) assert.ok(Math.abs(a[x]! - a[y]!) < 1e-6)
  console.log(`petal fold: ${N} frames, worst residual ${worst.toExponential(1)}, at most ${iterations} Newton iterations a frame`)
})

// --- Miura-ori: a sheet of parallelograms with one degree of freedom, as a model

/** An m x n Miura-ori sheet: rows straight, columns zigzag. Vertex (i, j) at (i a + (j odd ? s : 0), j b). The tree runs along the bottom row and up every column; every other column crease is a closing crease. */
function miura(m: number, n: number, a = 20, b = 20, s = 8): Fold {
  const V = (i: number, j: number): Pt => [i * a + (j % 2) * s, j * b]
  const F = (i: number, j: number) => `f${i}_${j}`
  const faces = []
  for (let j = 0; j < n; j++) for (let i = 0; i < m; i++) faces.push({ id: F(i, j), pts: [V(i, j), V(i + 1, j), V(i + 1, j + 1), V(i, j + 1)] })
  const creases: Crease[] = []
  // The zigzag columns: one assignment down each, alternating column to column; the rows alternate along their length
  for (let j = 0; j < n; j++) for (let i = 1; i < m; i++) {
    creases.push({ id: `z${i}_${j}`, a: V(i, j), b: V(i, j + 1), assignment: i % 2 ? 'M' : 'V', parent: F(i - 1, j), child: F(i, j), closed: PI, ...(j > 0 ? { closing: true } : {}) })
  }
  for (let j = 1; j < n; j++) for (let i = 0; i < m; i++) {
    creases.push({ id: `h${i}_${j}`, a: V(i, j), b: V(i + 1, j), assignment: (i + j) % 2 ? 'V' : 'M', parent: F(i, j - 1), child: F(i, j), closed: PI })
  }
  const fold: Fold = {
    name: `miura${m}x${n}`,
    sheet: { width: m * a + s, height: n * b, cut: true },
    faces,
    creases,
    root: F(0, 0),
    closures: creases.filter(c => c.closing).map(c => ({ vertex: c.a, closing: c.id, solved: [], across: [1, 0] as Pt })),
  }
  return assertValid(fold)
}

/**
 * One step: the bottom crease of every zigzag column driven to `angle` on its assignment, every
 * other tree crease solved. Driving one column alone leaves the path undetermined: a column whose
 * zigzag stays flat while the rows fold straight through it is a closed state too, so the flat
 * Miura has a branch per column, and a step must name enough creases to pick one.
 */
function miuraModel(m: number, n: number, angle = PI / 2) {
  const f = miura(m, n)
  const moves: Record<string, number> = {}
  for (let i = 1; i < m; i++) moves[`z${i}_0`] = (i % 2 ? -1 : 1) * angle
  const solve = treeCreases(f).map(c => c.id).filter(id => !(id in moves))
  return model(f, [{ name: 'fold the miura', moves, solve }])
}

test('a Miura-ori of two interior vertices folds as one model step: every frame closes, faces rigid and joined', () => {
  const mm = miuraModel(3, 2)
  assert.equal(vertexLoops(mm).length, 2)
  const cl = mm.steps[0]!.closure!
  assert.deepEqual(cl.driven, ['z1_0', 'z2_0'])
  const loops = vertexLoops(mm)
  for (let k = 0; k <= 50; k++) {
    const s = k / 50
    const angles = modelAngles(mm, s)
    assert.ok(loopsResidual(loops, angles).residual <= SOLVER.tolerance * 10, `s = ${s}`)
    const p = modelPose(mm, s)
    const g = jointGap(mm, p)
    assert.ok(g.gap < 1e-7 * 100, `the sheet comes apart at ${g.crease} at s = ${s} (${g.gap})`)
    // Rigid: every face's posed edges keep their flat lengths
    for (const f of mm.faces) {
      const pts = p.faces[f.id]!.pts
      f.pts.forEach((q, i) => {
        const r = f.pts[(i + 1) % f.pts.length]!, u = pts[i]!, v = pts[(i + 1) % pts.length]!
        assert.ok(Math.abs(Math.hypot(q[0] - r[0], q[1] - r[1]) - Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2])) < 1e-9)
      })
    }
  }
  assert.ok(Math.abs(mm.keys[1]!.z1_0! + PI / 2) < 1e-12)
  // Every zigzag crease folds alike, every row crease alike: the Miura's one motion
  const z = Object.entries(mm.keys[1]!).filter(([id]) => id.startsWith('z')).map(([, a]) => Math.abs(a))
  const h = Object.entries(mm.keys[1]!).filter(([id]) => id.startsWith('h')).map(([, a]) => Math.abs(a))
  assert.ok(Math.max(...z) - Math.min(...z) < 1e-9 && Math.max(...h) - Math.min(...h) < 1e-9)
})

test('a step that names every crease\'s target and would tear when interpolated is solved without being told which creases to solve', () => {
  const explicit = miuraModel(3, 3)
  const f = miura(3, 3)
  const moves = Object.fromEntries(treeCreases(f).map(c => [c.id, explicit.keys[1]![c.id]!]))
  const auto = model(f, [{ name: 'fold the miura, every target named', moves }])
  const cl = auto.steps[0]!.closure!
  assert.equal(cl.driven.length, 1, 'one driven crease for the one group of loops')
  for (const c of f.creases) assert.ok(Math.abs(auto.keys[1]![c.id]! - explicit.keys[1]![c.id]!) < 1e-9, c.id)
  const loops = vertexLoops(auto)
  for (let k = 1; k < 20; k++) assert.ok(loopsResidual(loops, modelAngles(auto, k / 20)).residual <= SOLVER.tolerance * 10)
})

test('a solved step round-trips through FOLD with its solved and relaxed creases', () => {
  const mm = miuraModel(3, 2)
  const back = modelFromFOLD(JSON.parse(JSON.stringify(modelToFOLD(mm))))
  assert.deepEqual(back.steps[0]!.solve, mm.steps[0]!.solve)
  assert.equal(back.steps[0]!.relax, undefined)
  for (const c of mm.creases) assert.ok(Math.abs(back.keys[1]![c.id]! - mm.keys[1]![c.id]!) < 1e-9, c.id)
})

test('continuity: consecutive frames of a solved step differ smoothly, no branch flip', () => {
  const mm = miuraModel(4, 3)
  const ids = mm.creases.map(c => c.id)
  const N = 400
  let prev = modelAngles(mm, 0)
  const jumps: number[] = []
  for (let k = 1; k <= N; k++) {
    const a = modelAngles(mm, k / N)
    jumps.push(Math.max(...ids.map(id => Math.abs((a[id] ?? 0) - (prev[id] ?? 0)))))
    prev = a
  }
  // The driven crease moves at most pi / 2 * (the easing's steepest slope) / N a frame; no solved crease jumps past a few times that
  const driven = Math.max(...Array.from({ length: N }, (_, k) => Math.abs(modelAngles(mm, (k + 1) / N).z1_0! - modelAngles(mm, k / N).z1_0!)))
  const worst = Math.max(...jumps)
  assert.ok(worst < 4 * driven, `a frame jumps ${worst} (the driven crease at most ${driven})`)
})

test('a crane-sized step (40 faces) solves a frame within the iteration cap; the time is printed, not asserted', () => {
  const mm = miuraModel(5, 8)
  assert.equal(mm.faces.length, 40)
  const loops = vertexLoops(mm)
  assert.equal(loops.length, 28)
  const cl = mm.steps[0]!.closure!
  // Frames between the table's samples: a full Newton solve from the interpolated warm start
  const xs = Array.from({ length: 200 }, (_, k) => (k + 0.5) / 200)
  for (const x of xs.slice(0, 20)) modelAngles(mm, x)
  const t0 = performance.now()
  for (const x of xs) modelAngles(mm, x)
  const ms = (performance.now() - t0) / xs.length
  // And one cold frame with its iteration count
  const angles = modelAngles(mm, 0.37)
  const r = closeLoops(loops.filter(l => l.rays.some(q => cl.unknowns.includes(q.crease))), angles, cl.unknowns)
  assert.ok(r.ok && r.iterations <= SOLVER.iterations)
  console.log(`crane-sized step: ${mm.faces.length} faces, ${loops.length} vertices, ${cl.unknowns.length} unknowns, ${ms.toFixed(3)} ms a frame`)
})

// --- refusals: a step that cannot close, and D21's relaxed set

/** A square with one interior vertex of degree 3: three creases, no two in line. It cannot fold at all. */
function tripod(): Fold {
  const O: Pt = [50, 50]
  return assertValid({
    sheet: { width: 100, height: 100 },
    root: 'top',
    faces: [
      { id: 'top', pts: [O, [0, 0], [100, 0]] },
      { id: 'right', pts: [O, [100, 0], [100, 100], [50, 100]] },
      { id: 'left', pts: [O, [50, 100], [0, 100], [0, 0]] },
    ],
    creases: [
      { id: 'OB', a: O, b: [100, 0], assignment: 'V', parent: 'top', child: 'right', closed: PI },
      { id: 'OA', a: O, b: [0, 0], assignment: 'V', parent: 'top', child: 'left', closed: PI },
      { id: 'Om', a: O, b: [50, 100], assignment: 'M', parent: 'right', child: 'left', closed: PI, closing: true },
    ],
    closures: [{ vertex: O, closing: 'Om', solved: [], across: [1, 0] }],
  })
}

test('an over-constrained step (a degree-3 vertex) fails with an error naming the step and the vertex', () => {
  assert.throws(() => model(tripod(), [{ name: 'fold one leg', moves: { OA: PI / 3 } }]), /step 1 \(fold one leg\) does not close at vertex \(50, 50\).*no relaxed set/)
  assert.throws(() => model(tripod(), [{ name: 'solved', moves: { OA: PI / 3 }, solve: ['OB'] }]), /step 1 \(solved\) does not close at vertex \(50, 50\)/)
})

test('a relaxed crease (D21) must be back at its start at the end; the step refuses one it also moves or a closing one', () => {
  const f = miura(3, 2)
  const moves = { z1_0: -PI / 2, z2_0: PI / 2 }
  const solve = treeCreases(f).map(c => c.id).filter(id => !(id in moves) && id !== 'h0_1')
  // h0_1 relaxed rather than solved: the Miura cannot fold with it back at 0
  assert.throws(() => model(f, [{ name: 'relaxed', moves, solve, relax: ['h0_1'] }]), /does not reach its end: crease h0_1.*back at its start/)
  assert.throws(() => model(f, [{ name: 'both', moves: { ...moves, h0_1: 1 }, relax: ['h0_1'] }]), /relaxes crease h0_1, which it also moves/)
  assert.throws(() => model(f, [{ name: 'closing', moves, relax: ['z1_1'] }]), /a closing crease/)
})

test('the general solver plays a step the interpolation already closes the same way: the kite fold, with a far crease relaxed', () => {
  const pattern = preliminaryKitePattern(240)
  const plain = model(pattern, preliminaryKiteSteps())
  const steps = preliminaryKiteSteps()
  steps[1] = { ...steps[1]!, relax: ['DpC'] }
  const solved = model(pattern, steps)
  assert.ok(solved.steps[1]!.closure, 'step 2 is played by the general solver')
  assert.ok(!plain.steps[1]!.closure)
  assert.ok(solved.steps[1]!.closure!.unknowns.includes('CqC'))
  for (let k = 0; k <= 40; k++) {
    const s = 1 + k / 40
    const a = modelAngles(plain, s), b = modelAngles(solved, s)
    for (const c of treeCreases(pattern)) assert.ok(Math.abs(a[c.id]! - b[c.id]!) < 1e-7, `${c.id} at s = ${s}: ${a[c.id]} and ${b[c.id]}`)
    assert.ok(Math.abs(b.DpC!) < 1e-9, 'the relaxed crease the path does not need stays flat')
  }
  for (const c of pattern.creases) assert.equal(solved.keys[2]![c.id], plain.keys[2]![c.id])
  assert.deepEqual(solved.stacks.map(s => s.layer), plain.stacks.map(s => s.layer))
})
