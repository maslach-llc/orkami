// Folding through layers (D22, doc 11): a line in a keyframe's flat image, one segment per
// layer it crosses, the faces split and the model rebuilt with its earlier steps unchanged.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply, type Pt } from '../src/core/affine.ts'
import { assertValid, sign, treeCreases } from '../src/core/fold.ts'
import { preliminary } from '../src/core/folds/preliminary.ts'
import { kite } from '../src/core/folds/kite.ts'
import { model, modelPose, keyFold, type Model } from '../src/core/model.ts'
import { flatFold } from '../src/core/moves.ts'
import { keyImage, lineThrough, splitPattern, throughFold, chord } from '../src/core/through.ts'
import { flatFoldable } from '../src/core/vertex.ts'

const S = 240
const near = (p: Pt, q: Pt, tol = 1e-6) => Math.hypot(p[0] - q[0], p[1] - q[1]) < tol

/** The preliminary base as a one-step model: the collapse. */
function base(): Model {
  const p = preliminary(S)
  const moves: Record<string, number> = {}
  for (const c of treeCreases(p)) if (c.closed > 0) moves[c.id] = sign(c.assignment) * c.closed
  return model(p, [{ name: 'collapse', moves }])
}

// The line cutting off the corner m1 of the base's image (quadrant A, O at the centre): it crosses
// the four layers stacked on the half O A m1
const corner = lineThrough([60, 0], [120, 60])

test('the keyframe image: every face of the collapsed base lies on quadrant A, four layers to a half', () => {
  const m = base()
  const im = keyImage(m, 1)
  const half = ['T1', 'T2', 'Tr', 'Tr2']
  for (const id of half) for (const p of im[id]!.pts) assert.ok(p[0] >= p[1] - 1e-6, `${id} lies on the half under the diagonal`)
  assert.deepEqual(half.map(id => im[id]!.layer).sort(), [0, 1, 2, 3])
  assert.throws(() => keyImage(model(kite(S, S), [{ name: 'half way', moves: { c1: Math.PI / 2 } }]), 1), /not flat-folded/)
})

test('throughFold on a 4-layer flap adds 4 segments that coincide in the folded pose', () => {
  const m = base()
  const r = throughFold(m, 1, corner, 'V', { side: [120, 0], tag: 'x' })
  assert.deepEqual(Object.keys(r.creases).sort(), ['T1', 'T2', 'Tr', 'Tr2'])
  const m2 = r.model
  assertValid(m2)
  const im = keyImage(m2, 1)
  for (const id of Object.values(r.creases)) {
    const c = m2.creases.find(c => c.id === id)!
    const a = apply(im[c.parent]!.map, c.a), b = apply(im[c.parent]!.map, c.b)
    const ok = (near(a, [60, 0]) && near(b, [120, 60])) || (near(b, [60, 0]) && near(a, [120, 60]))
    assert.ok(ok, `${id} maps onto the line's chord, not (${a}) - (${b})`)
    // Its two faces agree on where it lies: the segment is one crease of the sheet
    assert.ok(near(apply(im[c.child]!.map, c.a), a) && near(apply(im[c.child]!.map, c.b), b))
  }
  // Four segments in four different directions on the sheet: one line, a different segment per layer
  const dirs = new Set(Object.values(r.creases).map(id => { const c = m2.creases.find(c => c.id === id)!; return Math.round(Math.atan2(c.b[1] - c.a[1], c.b[0] - c.a[0]) * 180 / Math.PI + 360) % 180 }))
  assert.ok(dirs.size >= 2)
  // The moving side: the four corner pieces
  assert.equal(r.moving.length, 4)
  for (const id of r.moving) assert.ok(id.endsWith('.x'))
})

test('the earlier steps play exactly as before: a cut face\'s pieces move as the face did, the new creases stay flat', () => {
  const m = base()
  const r = throughFold(m, 1, corner, 'V', { side: [120, 0], tag: 'x' })
  for (const s of [0, 0.25, 0.5, 0.75, 1]) {
    const p0 = modelPose(m, s), p1 = modelPose(r.model, s)
    for (const f of m.faces) {
      const pieces = [f.id, ...(r.pieces[f.id] ? [r.pieces[f.id]!.moving] : [])]
      for (const id of pieces) for (let i = 0; i < 16; i++) assert.ok(Math.abs(p0.faces[f.id]!.matrix[i]! - p1.faces[id]!.matrix[i]!) < 1e-7, `${id} at s = ${s}`)
    }
    for (const id of Object.values(r.creases)) assert.ok(Math.abs(p1.angles[id] ?? 0) < 1e-9)
  }
  for (const id of Object.values(r.creases)) for (const key of r.model.keys) assert.equal(key[id], 0)
})

test('a flat fold on the line folds the corner of all four layers flat (Maekawa and Kawasaki at every new vertex)', () => {
  const r = flatFold(base(), 1, corner, { side: [120, 0], tag: 'x' })
  const m = r.model
  assert.equal(m.steps.length, 2)
  assert.deepEqual(flatFoldable(keyFold(m, 2)), [])
  for (const id of r.creases) assert.ok(Math.abs(Math.abs(m.keys[2]![id]!) - Math.PI) < 1e-9)
  // The corner m1 of the image lands on its reflection in the line, (60, 0) to (120, 60) its mirror
  const im = keyImage(m, 2)
  const moved = m.faces.filter(f => f.id.endsWith('.x'))
  for (const f of moved) for (const p of im[f.id]!.pts) assert.ok(p[0] - p[1] <= 60 + 1e-6, `${f.id} is folded over the line`)
})

test('a selection that leaves out a layer joined beyond the line refuses: the sheet would tear', () => {
  const m = base()
  assert.throws(() => throughFold(m, 1, corner, 'V', { side: [120, 0], faces: ['Tr2'] }), /tear the sheet: face Tr is joined beyond the line/)
  assert.throws(() => throughFold(m, 1, lineThrough([300, 0], [300, 10]), 'V', { side: [400, 0] }), /crosses none/)
  // Unchecked (the moves' own use), the one layer is cut alone
  const r = throughFold(m, 1, corner, 'V', { side: [120, 0], faces: ['Tr2'], check: false })
  assert.deepEqual(Object.keys(r.creases), ['Tr2'])
})

test('throughFold names its pieces: the stay piece keeps the id, the moving piece and the crease carry the tag', () => {
  const m0 = model(kite(S, S), [{ name: 'kite', moves: { c1: Math.PI, c2: Math.PI } }])
  const r = throughFold(m0, 1, lineThrough([0, 0], [S, S]), 'V', { side: [S, 0], tag: 'h' })
  assert.deepEqual(r.pieces, { kite: { stay: 'kite', moving: 'kite.h' } })
  assert.deepEqual(r.creases, { kite: 'h.kite' })
  assert.deepEqual(r.moving.sort(), ['kite.h', 'right'])
  // The cut along the kite's own diagonal: the root keeps its half, the other half hangs on the new crease
  const c = r.model.creases.find(c => c.id === 'h.kite')!
  assert.equal(c.parent, 'kite')
  assert.equal(c.assignment, 'V')
})

test('splitPattern cuts a face along segments meeting inside it, and refuses one that ends in the paper', () => {
  const k = kite(S, S)
  const I: Pt = [150, 150]
  // Two segments meeting at I, from corner A and from C: a polyline through the kite face
  const s = splitPattern(k, [{ face: 'kite', segments: [[[0, 0], I], [I, [S, S]]] }], 'y')
  assert.equal(s.pieces.kite!.length, 2)
  assert.equal(s.creases.kite!.length, 2)
  assertValid(s.pattern)
  assert.throws(() => splitPattern(k, [{ face: 'kite', segments: [[[0, 0], I]] }], 'y'), /ends inside the face|do not cut/)
  assert.equal(chord([[0, 0], [10, 0], [10, 10]], lineThrough([20, 0], [20, 1]), 1e-9), null)
})
