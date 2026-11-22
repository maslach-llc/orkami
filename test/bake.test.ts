// Baked models (doc 15, D24): a model written by `bakeModel` loads back with `loadModel` as the
// model `model()` built (faces, creases, steps, every keyframe's angles and layer order, every
// pose at every s), solving nothing, so the crane loads in milliseconds rather than seconds.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BAKE_VERSION, bakeModel, loadModel } from '../src/core/load.ts'
import { libraryModel } from '../src/core/library.ts'
import { modelPose, type Model } from '../src/core/model.ts'
import { preliminaryKite } from '../src/core/models/index.ts'
import { hingeTree } from '../src/core/tree.ts'

/** Every face's matrix at s, the loaded model's against the compiled one's. */
function samePoses(a: Model, b: Model) {
  const ta = hingeTree(a), tb = hingeTree(b)
  const n = a.steps.length
  for (let k = 0; k <= n; k++) {
    for (const s of k < n ? [k, k + 0.125, k + 0.37, k + 0.5, k + 0.81] : [k]) {
      const pa = modelPose(a, s, ta), pb = modelPose(b, s, tb)
      for (const f of a.faces) {
        const ma = pa.faces[f.id]!.matrix, mb = pb.faces[f.id]!.matrix
        ma.forEach((v, i) => assert.ok(Math.abs(v - mb[i]!) < 1e-9, `face ${f.id} at s = ${s}: ${v} is not ${mb[i]}`))
      }
    }
  }
}

function roundTrip(m: Model) {
  const text = JSON.stringify(bakeModel(m))
  const back = loadModel(text)
  assert.deepEqual(back.faces, m.faces)
  assert.deepEqual(back.creases, m.creases)
  assert.equal(back.root, m.root)
  assert.deepEqual(back.sheet, m.sheet)
  assert.equal(back.steps.length, m.steps.length)
  back.steps.forEach((s, i) => {
    assert.equal(s.name, m.steps[i]!.name)
    assert.equal(s.duration, m.steps[i]!.duration)
    assert.deepEqual(s.moves, m.steps[i]!.moves)
  })
  // The keyframes' angles and layer orders exactly; JSON keeps every double (and writes -0 as 0)
  assert.equal(JSON.stringify(back.keys), JSON.stringify(m.keys))
  assert.equal(JSON.stringify(back.stacks), JSON.stringify(m.stacks))
  assert.equal(JSON.stringify(back), JSON.stringify(m))
  samePoses(back, m)
  return text
}

test('a baked model loads back as the model built: the kite, the fox face and the swan', () => {
  roundTrip(preliminaryKite(240))
  roundTrip(libraryModel('foxFace', 240))
  roundTrip(libraryModel('swan', 240))
})

test('the crane loads back equal to the compiled one, in under 50 ms', () => {
  const crane = libraryModel('crane', 240)
  const text = roundTrip(crane)
  // Timed from the text: parsing, the checks, the pattern's validation; the fastest of three (the first carries the JIT's warm-up too)
  const times: number[] = []
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now()
    const m = loadModel(text)
    times.push(performance.now() - t0)
    assert.equal(m.steps.length, crane.steps.length)
  }
  const best = Math.min(...times)
  assert.ok(best < 50, `the crane loads in ${best.toFixed(1)} ms (runs ${times.map(t => t.toFixed(1)).join(', ')})`)
  // Posing the loaded crane needs no solver set-up: a pose mid-step is the compiled one's
  const m = loadModel(text)
  const t0 = performance.now()
  for (let i = 0; i <= 60; i++) modelPose(m, (i / 60) * m.steps.length)
  assert.ok(performance.now() - t0 < 1000)
})

test('loadModel refuses what is not a baked model, saying why', () => {
  const kite = bakeModel(preliminaryKite(240))
  assert.equal(kite.orkami, 'model')
  assert.equal(kite.version, BAKE_VERSION)
  assert.throws(() => loadModel({ file_spec: 1.2 }), /not a baked orkami model/)
  assert.throws(() => loadModel({ ...kite, version: BAKE_VERSION + 1 }), /version/)
  assert.throws(() => loadModel({ ...kite, model: { ...kite.model, keys: kite.model.keys.slice(1) } }), /keyframes/)
  assert.throws(() => loadModel({ ...kite, model: { ...kite.model, stacks: [] } }), /layer orders/)
  const step = kite.model.steps[0]!
  assert.throws(() => loadModel({ ...kite, model: { ...kite.model, steps: [{ ...step, moves: { nope: 1 } }, ...kite.model.steps.slice(1)] } }), /nope/)
  assert.throws(() => loadModel({ ...kite, model: { ...kite.model, faces: [] } }), /invalid fold/)
})

test('bakeModel refuses a schedule with an easing function, which a file cannot carry', () => {
  const m = preliminaryKite(240)
  const first = m.steps[0]!
  const id = Object.keys(first.moves)[0]!
  const eased: Model = { ...m, steps: [{ ...first, schedule: { [id]: { start: 0, duration: 1, ease: (x: number) => x } } }, ...m.steps.slice(1)] }
  assert.throws(() => bakeModel(eased), /easing/)
})
