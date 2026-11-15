// The moves (doc 11; study 01 3.11; D21, D22): inside and outside reverse fold, squash, petal and
// rabbit ear, each on its textbook case, each ending flat-folded (Maekawa and Kawasaki at every
// vertex), every sampled frame rigid and joined, the layer order read from the paper.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply, reflect, type Pt } from '../src/core/affine.ts'
import { sign, treeCreases } from '../src/core/fold.ts'
import { diagonal } from '../src/core/folds/diagonal.ts'
import { kite } from '../src/core/folds/kite.ts'
import { preliminary } from '../src/core/folds/preliminary.ts'
import { modelFromFOLD, modelToFOLD } from '../src/core/fold-format.ts'
import { jointGap, keyFold, model, modelPose, stepsOf, type Model } from '../src/core/model.ts'
import { flaps, flatFold, petalFold, rabbitEar, reverseFold, squashFold } from '../src/core/moves.ts'
import { keyImage, lineThrough } from '../src/core/through.ts'
import { flatFoldable, interiorVertices, maekawa } from '../src/core/vertex.ts'
import { transform } from '../src/core/space.ts'

const S = 240

/** The kite base folded in half on its diagonal (mountain, the flaps outside): the flap to reverse is the half off the root. */
function kiteInHalf(): Model {
  const m0 = model(kite(S, S), [{ name: 'kite base', moves: { c1: Math.PI, c2: Math.PI } }])
  return flatFold(m0, 1, lineThrough([0, 0], [S, S]), { side: [S, 0], sense: 'M', tag: 'h', name: 'fold in half' }).model
}
/** The preliminary base, collapsed in one step. */
function prelim(): Model {
  const p = preliminary(S)
  const moves: Record<string, number> = {}
  for (const c of treeCreases(p)) if (c.closed > 0) moves[c.id] = sign(c.assignment) * c.closed
  return model(p, [{ name: 'collapse', moves }])
}
const half = kiteInHalf()
const pre = prelim()
const spineFlap = flaps(half, 2).find(f => f.hinges.includes('h.kite'))!
// Through v = (60, 60) on the spine, leaning toward the tip A (60 degrees with the spine there) or away (120)
const acute = lineThrough([60, 60], [60 - 96.6, 60 + 25.9])
const obtuse = lineThrough([60, 60], [60 - 25.9, 60 + 96.6])

/** Every frame of step k (40 samples): faces keep their shape (the distance between every two corners) and the sheet stays joined at every crease left out of the tree. */
function rigidAndJoined(m: Model, k: number) {
  let gap = 0, shape = 0
  for (let i = 0; i <= 40; i++) {
    const p = modelPose(m, k - 1 + i / 40)
    gap = Math.max(gap, jointGap(m, p).gap)
    for (const f of m.faces) {
      const mt = p.faces[f.id]!.matrix
      for (let a = 0; a < f.pts.length; a++) for (let b = a + 1; b < f.pts.length; b++) {
        const u = transform(mt, [f.pts[a]![0], f.pts[a]![1], 0]), v = transform(mt, [f.pts[b]![0], f.pts[b]![1], 0])
        const d0 = Math.hypot(f.pts[a]![0] - f.pts[b]![0], f.pts[a]![1] - f.pts[b]![1])
        shape = Math.max(shape, Math.abs(Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]) - d0))
      }
    }
  }
  assert.ok(gap < 1e-6, `the sheet comes apart by ${gap}`)
  assert.ok(shape < 1e-6, `a face changes shape by ${shape}`)
}

/** The end of step k is flat-folded and its layer order is the paper's: every overlapping pair over in the order its layers say (D12 generalized, D19). */
function flatEnd(m: Model, k: number) {
  assert.deepEqual(flatFoldable(keyFold(m, k)), [])
  for (const a of Object.values(m.keys[k]!)) assert.ok(Math.abs(a) < 1e-9 || Math.abs(Math.abs(a) - Math.PI) < 1e-9, `a crease ends at ${a}`)
  const st = m.stacks[k]!
  for (const [a, b] of st.over) assert.ok(st.layer[a]! > st.layer[b]!, `${a} lies over ${b} but its layer is not higher`)
}

test('flaps lists the free flaps of a folded state and which side each can turn to', () => {
  const ids = flaps(pre, 1).map(f => f.id)
  assert.ok(ids.includes('T8+T7') && ids.includes('Tr2+Tr'))
  assert.deepEqual(flaps(pre, 1).filter(f => f.free.front).map(f => f.id).sort(), ['T8+T7', 'Tr2+Tr'])
  // Quadrant B's two triangles lie between quadrant A and C: pinned on both sides
  const pinned = flaps(pre, 1).find(f => f.id === 'Tr+T2')!
  assert.deepEqual(pinned.free, { front: false, back: false })
  assert.deepEqual(spineFlap.faces.sort(), ['kite.h', 'right'])
  assert.deepEqual(spineFlap.hinges, ['h.kite'])
})

test('inside reverse fold on the kite\'s point: through its flat vertex, the tip between its own layers, flat at the end', () => {
  const r = reverseFold(half, 2, spineFlap.id, acute, { inside: true })
  const m = r.model
  assert.equal(m.steps.length, 3)
  assert.equal(r.step.name, 'inside reverse fold')
  // Four layers at the tip (each half of the body and its kite flap): four segments
  assert.equal(r.creases.length, 4)
  // The waypoint: the spine flat, both its parts
  assert.deepEqual(Object.values(r.step.via!.moves), [0, 0])
  // The spine over the pushed part reverses, the rest of it closes again
  const key = m.keys[3]!
  assert.equal(key['h.kite'], m.keys[2]!['h.kite'])
  assert.equal(key['h.kite.r2'], -m.keys[2]!['h.kite.r2']!)
  flatEnd(m, 3)
  rigidAndJoined(m, 3)
  // Between the halves: every tip piece's layer lies strictly between the two halves' stay pieces
  const L = m.stacks[3]!.layer
  const tips = m.faces.filter(f => f.id.endsWith('.r2')).map(f => f.id)
  const front = Math.min(L['kite']!, L['left']!), back = Math.max(L['kite.h']!, L['right']!)
  for (const id of tips) assert.ok(L[id]! < front && L[id]! > back, `${id} at layer ${L[id]} is not between the halves (${back}..${front})`)
  // At the waypoint the vertex is flat: the spine's two parts at 0 half way through the step
  const p = modelPose(m, 2.5)
  assert.ok(Math.abs(p.angles['h.kite']!) < 1e-9 && Math.abs(p.angles['h.kite.r2']!) < 1e-9)
})

test('outside reverse fold: the same vertex, the tip wrapped around the outside of both halves', () => {
  const r = reverseFold(half, 2, spineFlap.id, obtuse, { inside: false })
  const m = r.model
  flatEnd(m, 3)
  rigidAndJoined(m, 3)
  const L = m.stacks[3]!.layer
  const front = Math.max(L['kite']!, L['left']!), back = Math.min(L['kite.h']!, L['right']!)
  const tips = m.faces.filter(f => f.id.endsWith('.r2')).map(f => f.id)
  assert.ok(tips.every(id => L[id]! > front || L[id]! < back), 'every tip piece lies outside the halves')
})

test('without its waypoint the reverse fold has no rigid path, even over D21\'s widened relaxed sets', () => {
  const r = reverseFold(half, 2, spineFlap.id, acute)
  const steps = stepsOf(r.model)
  const { steps: _s, keys: _k, stacks: _st, ...pattern } = r.model
  const bare = { ...steps[2]!, via: undefined, solve: undefined }
  assert.throws(() => model(pattern, [...steps.slice(0, 2), bare]), /no relaxed set of the flaps it acts on, up to the root, gives it a rigid path either/)
})

test('a reverse fold the paper cannot make rigidly, or on a line that misses the spine, is refused by name', () => {
  assert.throws(() => reverseFold(half, 2, spineFlap.id, obtuse, { inside: true }), /inside reverse fold: the line meets flap kite.h\+right's spine at 120.0 degrees/)
  assert.throws(() => reverseFold(half, 2, spineFlap.id, acute, { inside: false }), /outside reverse fold: .* at 60.0 degrees/)
  assert.throws(() => reverseFold(half, 2, spineFlap.id, lineThrough([400, 0], [400, 10])), /does not cross flap kite.h\+right's spine/)
  assert.throws(() => reverseFold(half, 2, spineFlap.id, lineThrough([60, 60], [120, 0])), /spine square/)
  assert.throws(() => reverseFold(half, 2, 'nothing', acute), /no flap nothing at keyframe 2/)
})

test('squash fold on a preliminary flap: it stands up, opens on its spine and presses flat with the spine on its hinge', () => {
  const r = squashFold(pre, 1, 'T8+T7')
  const m = r.model
  assert.equal(r.creases.length, 2)
  // The waypoint: the flap standing, both hinges a quarter turn
  for (const a of Object.values(r.step.via!.moves)) assert.ok(Math.abs(Math.abs(a) - Math.PI / 2) < 1e-9)
  flatEnd(m, 2)
  rigidAndJoined(m, 2)
  const key = m.keys[2]!
  // The spine opens flat; the top layer opens across the hinge like a page
  assert.equal(key['Om3'], 0)
  assert.ok(Math.abs(Math.abs(key['OC']!) - Math.PI) < 1e-9)
  // Symmetric: the two layers' new creases end alike, the flap's image is symmetric about the hinge line O-A
  assert.equal(key[r.creases[0]!], key[r.creases[1]!])
  const im = keyImage(m, 2)
  const mirror = reflect([120, 120], [-Math.SQRT1_2, -Math.SQRT1_2])
  const flap = m.faces.filter(f => /^T[78]/.test(f.id))
  const pts = flap.flatMap(f => im[f.id]!.pts)
  for (const p of pts) { const q = apply(mirror, p); assert.ok(pts.some(o => Math.hypot(o[0] - q[0], o[1] - q[1]) < 1e-6), `(${p}) has no mirror image`) }
})

test('petal fold on a preliminary: the front point lifts on its line, the sides narrow in, half a bird base', () => {
  const r = petalFold(pre, 1, 'T8+T7')
  const m = r.model
  flatEnd(m, 2)
  rigidAndJoined(m, 2)
  const key = m.keys[2]!
  // The study's petal branch (04, section 1): the kite creases end alike, the line opposite the midline, the midline beyond the kite vertices open
  const kites = r.creases.filter(id => /^p1[ab]\./.test(id))
  const lines = r.creases.filter(id => id.startsWith('p1c.'))
  assert.equal(kites.length, 4)
  assert.equal(lines.length, 2)
  for (const id of kites) assert.equal(key[id], Math.PI)
  for (const id of lines) assert.equal(key[id], -Math.PI)
  assert.equal(key['Om2.p1b'] ?? key['Om2.p1a'], 0)
  // The point (the corner A of the image, where the sheet's corners meet) turns over on the line and lands past O
  const im = keyImage(m, 2)
  const centre = m.faces.find(f => f.id === 'T8.p1c')!
  const tip = im[centre.id]!.pts.reduce((a, b) => Math.hypot(b[0], b[1]) > Math.hypot(a[0], a[1]) ? b : a)
  assert.ok(Math.hypot(tip[0], tip[1]) > Math.hypot(120, 120), 'the lifted point lies beyond O')
  // A flap with no mirror, or pinned, is refused by name
  assert.throws(() => petalFold(pre, 1, 'Tr+T2'), /pinned/)
  assert.throws(() => petalFold(pre, 1, 'T8+T7', lineThrough([0, 100], [100, 100])), /the line must meet the flaps' spines where the kite lines/)
})

test('rabbit ear on a triangle: the three bisectors to the incenter and the ear on one vertex of degree 4', () => {
  const d = model(diagonal(S, S), [{ name: 'diagonal', moves: { c1: Math.PI } }])
  const tri: [Pt, Pt, Pt] = [[0, 0], [0, S], [S, S]]
  const r = rabbitEar(d, 1, tri)
  const m = r.model
  assert.equal(r.creases.length, 4)
  flatEnd(m, 2)
  rigidAndJoined(m, 2)
  // One interior vertex, the incenter, Maekawa's three of one kind and one of the other
  const kf = keyFold(m, 2)
  const vs = interiorVertices(kf)
  assert.equal(vs.length, 1)
  const la = S, lb = S * Math.SQRT2, lc = S, per = la + lb + lc
  const I: Pt = [(la * 0 + lb * 0 + lc * S) / per, (la * 0 + lb * S + lc * S) / per]
  // The top layer b shows the sheet mirrored on the diagonal: the incenter in the sheet is I with x and y swapped
  assert.ok(Math.hypot(vs[0]![0] - I[1], vs[0]![1] - I[0]) < 1e-6, `the vertex (${vs[0]}) is the incenter`)
  const mk = maekawa(kf, vs[0]!)
  assert.equal(Math.abs(mk.mountains - mk.valleys), 2)
  assert.equal(mk.mountains + mk.valleys, 4)
  // Corner b lies down on side a-c: the sheet corner it is (top right) lands on the diagonal
  const im = keyImage(m, 2)
  const holder = m.faces.find(f => f.pts.some(q => q[0] === S && q[1] === 0))!
  const land = apply(im[holder.id]!.map, [S, 0])
  assert.ok(Math.abs(land[0] - land[1]) < 1e-6, `corner b lands at (${land}), off the diagonal`)
  assert.throws(() => rabbitEar(d, 1, [[0, 0], [10, 10], [20, 20]]), /no area/)
  assert.throws(() => rabbitEar(d, 1, [[0, 0], [0, 500], [S, S]]), /not on the layers/)
})

test('a model with moves round-trips through FOLD, its waypoints included', () => {
  const m = reverseFold(half, 2, spineFlap.id, acute).model
  const back = modelFromFOLD(modelToFOLD(m))
  assert.deepEqual(back.steps.map(s => s.name), m.steps.map(s => s.name))
  assert.deepEqual(back.steps[2]!.via, m.steps[2]!.via)
  assert.deepEqual(back.steps[2]!.moves, m.steps[2]!.moves)
  for (let k = 0; k < m.keys.length; k++) for (const c of m.creases) assert.ok(Math.abs((back.keys[k]![c.id] ?? 0) - (m.keys[k]![c.id] ?? 0)) < 1e-9)
  assert.deepEqual(back.stacks[3]!.layer, m.stacks[3]!.layer)
  const sq = squashFold(pre, 1, 'T8+T7').model
  const sq2 = modelFromFOLD(modelToFOLD(sq))
  assert.deepEqual(sq2.stacks[2]!.layer, sq.stacks[2]!.layer)
})

test('a move on a model that already has one: a squash on a front flap pins its neighbour, the back flap squashes behind', () => {
  const a = squashFold(pre, 1, 'Tr2+Tr').model
  // The squashed flap's top layer now lies over the other front flap, as on paper
  assert.throws(() => squashFold(a, 2, 'T8+T7'), /flap T8\+T7 is pinned at keyframe 2: face Tr2.s1 lies over it/)
  const back = flaps(a, 2).find(f => f.id === 'Tl2+Tl')!
  assert.deepEqual(back.free, { front: false, back: true })
  const m = squashFold(a, 2, back.id).model
  assert.equal(m.steps.length, 3)
  flatEnd(m, 3)
  rigidAndJoined(m, 3)
  // Every earlier step plays as it did: the first squash's end is the same keyframe
  for (const c of a.creases) assert.ok(Math.abs(m.keys[2]![c.id]! - a.keys[2]![c.id]!) < 1e-9, c.id)
})
