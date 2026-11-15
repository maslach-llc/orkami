// The model script (doc 12, D23): the format's checks, every axiom on the flat square and on a
// folded pose, the first script against the TypeScript model it replaces, playback both ways
// back to flat, the captions, the view steps, the FOLD frames, and every invalid script in
// test/scripts/invalid/ failing at its step with its message.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import type { Pt } from '../src/core/affine.ts'
import { modelFromFOLD, modelToFOLD } from '../src/core/fold-format.ts'
import { jointGap, modelPose, type Model } from '../src/core/model.ts'
import { preliminaryKite } from '../src/core/models/preliminary-kite.ts'
import { compile, resolveAxiom, resolvePoint } from '../src/core/script/compile.ts'
import { captionAt, playModel, stepPlaying, viewAt } from '../src/core/script/play.ts'
import { ScriptError, validateScript, type Axiom } from '../src/core/script/schema.ts'
import { transform } from '../src/core/space.ts'
import type { ImageLine } from '../src/core/through.ts'

const S = 240
const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const kiteScript = read('../models/preliminary-kite.orkami.json')
const flat = compile({ orkami: 1, steps: [{ rotate: 90, caption: 'Turn the paper a quarter.' }] }, S)

/** Two image lines are one: parallel, and a point of the second on the first. */
function sameLine(l: ImageLine, a: Pt, dir: Pt, what: string) {
  const d = Math.hypot(dir[0], dir[1])
  const u: Pt = [dir[0] / d, dir[1] / d]
  assert.ok(Math.abs(l.dir[0] * u[1] - l.dir[1] * u[0]) < 1e-9, `${what}: direction ${l.dir} is not ${u}`)
  assert.ok(Math.abs(l.dir[0] * (a[1] - l.point[1]) - l.dir[1] * (a[0] - l.point[0])) < 1e-6, `${what}: ${a} is not on the line through ${l.point}`)
}
const near = (p: Pt, q: Pt, what: string) => assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6, `${what}: ${p} is not ${q}`)

test('every axiom resolves to its line on the flat square', () => {
  const cases: [Axiom, Pt, Pt, Pt | undefined, string][] = [
    [{ through: ['corner.tl', 'corner.br'] }, [0, 0], [1, 1], undefined, 'O1, the diagonal'],
    [{ to: ['corner.bl', 'corner.tr'] }, [120, 120], [1, 1], [0, 240], 'O2, corner to corner'],
    [{ edgeTo: [['corner.tl', 'corner.bl'], ['corner.tl', 'corner.tr']] }, [0, 0], [1, 1], [0, 120], 'O3, an edge onto the next one'],
    [{ edgeTo: [['corner.bl', 'corner.br'], ['corner.tl', 'corner.tr']] }, [0, 120], [1, 0], [120, 240], 'O3, an edge onto the one opposite'],
    [{ through: 'center', perpendicular: ['corner.tl', 'corner.tr'] }, [120, 0], [0, 1], undefined, 'O4'],
    [{ through: 'corner.bl', onto: ['corner.br', ['corner.tl', 'corner.tr']] }, [0, 240], [1, -1], [240, 240], 'O5'],
    [{ onto: ['corner.tr', ['corner.tl', 'corner.bl']], perpendicular: ['corner.tl', 'corner.tr'] }, [120, 0], [0, 1], [240, 0], 'O7'],
    [{ through: 'corner.tl', angle: 45, from: ['corner.tl', 'corner.tr'] }, [0, 0], [1, -1], undefined, 'an angle, counterclockwise as seen'],
    [{ to: [{ mid: ['corner.tl', 'corner.bl'] }, { along: ['corner.tr', 'corner.br', 0.5] }] }, [120, 0], [0, 1], [0, 120], 'O2 on points built from others'],
    [{ to: ['corner.tl', { meet: [['corner.tl', 'corner.br'], ['corner.tr', 'corner.bl']] }] }, [60, 60], [1, -1], [0, 0], 'O2 to where two lines meet'],
  ]
  for (const [ax, p, d, moving, what] of cases) {
    const r = resolveAxiom(flat, 1, ax)
    sameLine(r.line, p, d, what)
    if (moving) near(r.moving!, moving, `${what}, the moving point`)
    else assert.equal(r.moving, undefined, `${what} names no moving point`)
  }
  // Turned over, the visitor's counterclockwise is the page's clockwise
  sameLine(resolveAxiom(flat, 1, { through: 'corner.tl', angle: 45, from: ['corner.tl', 'corner.tr'] }, { flipped: true }).line, [0, 0], [1, 1], 'an angle, turned over')
})

test('landmarks and axioms resolve in the folded image of the step that uses them', () => {
  const m = compile({ orkami: 1, steps: [{ fold: 'valley', line: { to: ['corner.bl', 'corner.tl'] }, caption: 'Fold the bottom edge up to the top.' }] }, S)
  near(resolvePoint(m, 1, 'corner.bl'), [0, 0], 'the folded corner')
  near(resolvePoint(m, 1, 'mid.bottom'), [120, 0], 'the folded edge midpoint')
  near(resolvePoint(m, 0, 'corner.bl'), [0, 240], 'the corner before the fold')
  sameLine(resolveAxiom(m, 1, { to: ['corner.br', 'corner.bl'] }).line, [120, 0], [0, 1], 'O2 on the folded pose')
  sameLine(resolveAxiom(m, 1, { edgeTo: [['corner.bl', 'center'], ['corner.tl', 'corner.tr']] }).line, [0, 0], [Math.cos(Math.PI / 8), Math.sin(Math.PI / 8)], 'O3 on the folded pose')
  near(resolvePoint(m, 1, 'q', { landmarks: { q: { mid: ['corner.bl', 'corner.br'] } } }), [120, 0], 'a named landmark')
  assert.throws(() => resolvePoint(m, 1, 'nowhere'), /no landmark `nowhere`/)
  assert.throws(() => resolvePoint(m, 1, 'a', { landmarks: { a: { mid: ['b', 'center'] }, b: { mid: ['a', 'center'] } } }), /defined by itself/)
  assert.throws(() => resolveAxiom(m, 1, { edgeTo: [['corner.bl', 'corner.br'], ['corner.tl', 'corner.tr']] }), /are one line/)
})

/** Where every sample point of the sheet is in 3D at s: a grid off every crease. */
function samples(m: Model, s: number): [number, number, number][] {
  const pose = modelPose(m, s)
  const out: [number, number, number][] = []
  for (let i = 0; i < 13; i++) for (let j = 0; j < 13; j++) {
    const p: Pt = [S * (i + 0.37) / 13, S * (j + 0.61) / 13]
    const f = m.faces.find(f => {
      const pts = f.pts
      let wind = 0
      for (let a = 0; a < pts.length; a++) { const b = (a + 1) % pts.length; wind += (pts[a]![0] * pts[b]![1] - pts[b]![0] * pts[a]![1]) }
      const sg = Math.sign(wind)
      return pts.every((q, a) => { const r = pts[(a + 1) % pts.length]!; return ((r[0] - q[0]) * (p[1] - q[1]) - (r[1] - q[1]) * (p[0] - q[0])) * sg >= -1e-9 })
    })!
    const q = transform(pose.faces[f.id]!.matrix, [p[0], p[1], 0])
    out.push([q[0]!, q[1]!, q[2]!])
  }
  return out
}

test('the preliminary-kite script compiles to the same model as the TypeScript one from doc 09', () => {
  const m = compile(kiteScript, S)
  const ref = preliminaryKite(S)
  assert.equal(m.steps.length, ref.steps.length)
  assert.equal(m.faces.length, ref.faces.length)
  assert.equal(m.creases.length, ref.creases.length)
  assert.equal(m.name, 'preliminaryKite')
  // Every point of the paper in the same place, at every keyframe and through every step
  let worst = 0
  for (let s = 0; s <= 3 + 1e-9; s += 0.125) {
    const a = samples(m, s), b = samples(ref, s)
    a.forEach((p, i) => { worst = Math.max(worst, Math.hypot(p[0] - b[i]![0], p[1] - b[i]![1], p[2] - b[i]![2])) })
  }
  assert.ok(worst < 1e-6, `a point of the paper is ${worst} from where the TypeScript model puts it`)
  // The same layer order at every keyframe: the layers of the faces under each sample point
  for (let k = 0; k <= 3; k++) {
    const count = (x: Model) => Object.values(x.stacks[k]!.layer).sort((p, q) => p - q).join(',')
    assert.equal(count(m), count(ref), `the layers at keyframe ${k}`)
  }
  assert.deepEqual(m.steps.map(s => s.caption), kiteScript.steps.map((s: { caption: string }) => s.caption))
})

test('a script played forward then backward returns exactly to flat, its captions following the step being played', () => {
  const m = compile(kiteScript, S)
  const fold = playModel(m)
  assert.equal(fold.duration, m.steps.reduce((t, s) => t + s.duration, 0))
  const seen: string[] = []
  for (let ms = 0; ms <= fold.duration; ms += 16) {
    const f = fold.frame(ms)
    if (seen[seen.length - 1] !== f.caption) seen.push(f.caption)
    assert.equal(f.caption, m.steps[f.step]!.caption)
  }
  assert.deepEqual(seen, m.steps.map(s => s.caption))
  assert.equal(fold.frame(fold.duration).s, 3)
  const unfold = playModel(m, { from: 3, to: 0 })
  const back: string[] = []
  for (let ms = 0; ms <= unfold.duration; ms += 16) {
    const f = unfold.frame(ms)
    if (back[back.length - 1] !== f.caption) back.push(f.caption)
  }
  assert.deepEqual(back, [...seen].reverse())
  const end = unfold.frame(unfold.duration)
  assert.equal(end.s, 0)
  const pose = modelPose(m, end.s)
  for (const f of m.faces) {
    const mt = pose.faces[f.id]!.matrix
    const id = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    mt.forEach((v, i) => assert.ok(Math.abs(v - id[i]!) < 1e-12, `face ${f.id} is not back flat`))
  }
  for (const a of Object.values(m.keys[0]!)) assert.equal(a, 0)
  // At a keyframe the caption is the step about to play in the direction of play
  assert.equal(stepPlaying(m, 1, 1), 1)
  assert.equal(stepPlaying(m, 1, -1), 0)
  assert.equal(captionAt(m, 2.5), m.steps[2]!.caption)
})

test('holds rest between steps, the same both ways', () => {
  const sc = structuredClone(kiteScript)
  sc.steps[0].hold = 400
  sc.steps[2].hold = 999
  const m = compile(sc, S)
  const fold = playModel(m), unfold = playModel(m, { from: 3, to: 0 })
  const steps = m.steps.reduce((t, s) => t + s.duration, 0)
  // The last step's hold is at the end of the run, not between steps
  assert.equal(fold.duration, steps + 400)
  assert.equal(unfold.duration, fold.duration)
  const at = m.steps[0]!.duration
  assert.equal(fold.frame(at + 200).s, 1)
  assert.equal(unfold.frame(unfold.duration - at - 200).s, 1)
  assert.equal(playModel(m, { pace: 2 }).duration, 2 * fold.duration)
})

test('fold and unfold: a step\'s creases open back to flat, and a later fold on them folds the paper on its own crease', () => {
  const m = compile({
    orkami: 1,
    steps: [
      { id: 'diagonal', fold: 'valley', line: { to: ['corner.br', 'corner.tl'] }, caption: 'Fold the square in half on the diagonal.' },
      { unfold: 'diagonal', caption: 'Unfold it.' },
      { fold: 'mountain', line: { through: ['corner.tl', 'corner.br'] }, moving: 'corner.tr', caption: 'Mountain fold on the other diagonal.' },
      { unfold: 3, caption: 'Unfold that too.' },
      { fold: 'valley', line: { to: ['corner.br', 'corner.tl'] }, caption: 'Fold the first diagonal again, on its crease.' },
    ],
  }, S)
  assert.equal(m.steps.length, 5)
  for (const k of [2, 4]) for (const [id, a] of Object.entries(m.keys[k]!)) assert.equal(a, 0, `crease ${id} at keyframe ${k}`)
  const diag = Object.keys(m.steps[0]!.moves)
  assert.deepEqual(Object.keys(m.steps[4]!.moves), diag, 'the refold moves the first fold\'s crease, no new one')
  for (const id of diag) assert.equal(m.keys[5]![id], m.keys[1]![id])
  assert.ok(Object.values(m.steps[2]!.moves).every(a => a < 0), 'a mountain fold')
  assert.equal(m.steps[1]!.name, 'unfold step 1')
  for (let s = 0; s <= 5; s += 0.25) assert.ok(jointGap(m, modelPose(m, s)).gap < 1e-6)
})

test('view steps turn the paper over or around without folding it; a turned-over valley is the paper\'s mountain', () => {
  const m = compile({
    orkami: 1,
    steps: [
      { turnOver: true, caption: 'Turn the paper over.' },
      { fold: 'valley', line: { to: ['corner.bl', 'corner.tl'] }, caption: 'Fold the bottom edge up to the top.' },
      { rotate: -45, duration: 500, caption: 'Turn it an eighth clockwise.' },
    ],
  }, S)
  assert.deepEqual(m.steps[0]!.moves, {})
  assert.deepEqual(m.steps[0]!.view, { turnOver: true })
  assert.ok(Object.values(m.steps[1]!.moves).every(a => a < 0), 'seen from the back, the valley is a mountain of the paper')
  assert.equal(m.steps[2]!.duration, 500)
  assert.deepEqual(viewAt(m, 0), { turn: 0, rotate: 0 })
  assert.deepEqual(viewAt(m, 0.5), { turn: 90, rotate: 0 })
  assert.deepEqual(viewAt(m, 3), { turn: 180, rotate: -45 })
  // A rabbit ear is made toward the visitor and refuses a turned-over model
  assert.throws(() => compile({ orkami: 1, steps: [{ turnOver: true, caption: 'Over.' }, { rabbitEar: ['corner.tl', 'corner.tr', 'corner.br'], caption: 'Ear.' }] }, S), /step 2: .*turned over/)
})

test('marks pin a point to the paper where a step ends, and later steps fold to it', () => {
  const steps = (to: string) => [
    { fold: 'valley', line: { to: ['corner.bl', 'corner.tl'] }, caption: 'Fold in half upward.', marks: { foot: { mid: ['corner.bl', 'corner.br'] } } },
    { fold: 'valley', line: { to: ['corner.br', to] }, layers: 'all', caption: 'Fold the right edge in to the middle of the bottom edge.' },
  ]
  const a = compile({ orkami: 1, steps: steps('foot') }, S)
  const b = compile({ orkami: 1, steps: steps('mid.bottom') }, S)
  const d = compile({ orkami: 1, landmarks: { foot: { mid: ['corner.bl', 'corner.br'] } }, steps: steps('foot').map((s, i) => i ? s : { ...s, marks: undefined }) }, S)
  for (const m of [a, d]) assert.deepEqual(m.keys[2], b.keys[2])
})

test('the FOLD export titles every step frame with its caption, and reads captions, holds and views back', () => {
  const sc = structuredClone(kiteScript)
  sc.steps[1].hold = 250
  sc.steps.push({ turnOver: true, caption: 'Turn the model over.' })
  const m = compile(sc, S)
  const f = modelToFOLD(m)
  assert.deepEqual(f.file_frames!.map(fr => fr.frame_title), sc.steps.map((s: { caption: string }) => s.caption))
  const back = modelFromFOLD(f)
  assert.deepEqual(back.steps.map(s => s.caption), m.steps.map(s => s.caption))
  assert.deepEqual(back.steps.map(s => s.name), m.steps.map(s => s.name))
  assert.equal(back.steps[1]!.hold, 250)
  assert.deepEqual(back.steps[3]!.view, { turnOver: true })
  assert.deepEqual(back.keys, m.keys)
})

test('the moves are steps of a script on the flap that holds a named point, each one rigid and back to flat when played back', () => {
  const scripts: [string, unknown, number][] = [
    ['squash', { orkami: 1, steps: [{ collapse: 'preliminary', caption: 'Collapse to the preliminary base.' }, { squash: 'mid.right', caption: 'Squash the right flap.' }] }, 2],
    ['petal', { orkami: 1, steps: [{ collapse: 'preliminary', caption: 'Collapse to the preliminary base.' }, { petal: 'mid.right', caption: 'Petal fold the front.' }] }, 2],
    ['rabbit ear', { orkami: 1, steps: [{ fold: 'valley', line: { to: ['corner.tr', 'corner.bl'] }, caption: 'Fold in half on the diagonal.' }, { rabbitEar: ['corner.tl', 'corner.bl', 'corner.br'], caption: 'Rabbit ear the triangle.' }] }, 2],
    ['inside reverse', { orkami: 1, steps: [
      { collapse: 'kite', caption: 'Fold a kite base.' },
      { fold: 'mountain', line: { through: ['corner.tl', 'corner.br'] }, moving: 'mid.right', layers: 'all', caption: 'Mountain fold it in half on its long diagonal.' },
      { reverse: 'inside', flap: 'mid.right', line: { through: { sheet: [0.25, 0.25] }, angle: 60, from: ['center', 'corner.tl'] }, caption: 'Inside reverse fold the point.' },
    ] }, 3],
  ]
  for (const [what, sc, n] of scripts) {
    const m = compile(sc, S)
    assert.equal(m.steps.length, n, what)
    for (let s = 0; s <= n; s += 0.125) assert.ok(jointGap(m, modelPose(m, s)).gap < 1e-6, `${what} tears at s = ${s}`)
    const back = playModel(m, { from: n, to: 0 })
    assert.equal(back.frame(back.duration).s, 0, what)
  }
  // The reverse fold passes its flat vertex (D21), as the TypeScript move writes it
  const rev = compile(scripts[3]![1], S)
  assert.ok(rev.steps[2]!.via, 'the reverse fold has its waypoint')
  assert.throws(() => compile({ ...(scripts[3]![1] as object), steps: [...(scripts[3]![1] as { steps: unknown[] }).steps.slice(0, 2), { reverse: 'outside', flap: 'mid.right', line: { through: { sheet: [0.25, 0.25] }, angle: 60, from: ['center', 'corner.tl'] }, caption: 'Outside reverse fold the point.' }] }, S), /step 3: outside reverse fold: the line meets flap .* an outside one over 90/)
})

test('collapse folds the bases the engine knows in one step, and names the ones it does not', () => {
  for (const base of ['preliminary', 'waterbomb', 'kite']) {
    const m = compile({ orkami: 1, steps: [{ collapse: base, caption: `Collapse to the ${base} base.` }] }, S)
    assert.equal(m.steps.length, 1)
    assert.ok(Object.keys(m.steps[0]!.moves).length > 0)
  }
  assert.throws(() => compile({ orkami: 1, steps: [{ collapse: 'frog', caption: 'Frog.' }] }, S), /step 1: the engine knows no one-step path for the frog base/)
})

test('the schema refuses unknown keys and versions by name', () => {
  assert.throws(() => validateScript({ orkami: 2, steps: [] }), (e: ScriptError) => e instanceof ScriptError && e.step === null && /version 2/.test(e.message))
  assert.throws(() => validateScript({ orkami: 1, steps: [{ rotate: 90, caption: 'x' }], extra: 1 }), /script: the script has an unknown key `extra`/)
  assert.throws(() => validateScript({ orkami: 1, steps: [{ rotate: 90, caption: 'x', speed: 2 }] }), (e: ScriptError) => e.step === 1 && /unknown key `speed`/.test(e.reason))
  assert.throws(() => validateScript({ orkami: 1, steps: [{ fold: 'valley', line: { to: ['a', 'b'], tilt: 3 }, caption: 'x' }] }), /step 1: line has an unknown key `tilt`/)
  assert.throws(() => validateScript({ orkami: 1, steps: [{ squash: { centre: [] }, caption: 'x' }] }), /step 1: squash has an unknown key `centre`/)
  assert.throws(() => validateScript({ orkami: 1, paper: { shape: 'square', colour: 'red' }, steps: [{ rotate: 1, caption: 'x' }] }), /paper has an unknown key `colour`/)
  assert.doesNotThrow(() => validateScript(kiteScript))
})

test('every invalid script fails at its step with its message', () => {
  const dir = new URL('./scripts/invalid/', import.meta.url)
  const expected = read('./scripts/invalid/expected.json') as Record<string, { step: number | null; message: string }>
  const files = readdirSync(dir).filter(f => f.endsWith('.orkami.json')).sort()
  assert.deepEqual(files, Object.keys(expected).sort(), 'every invalid script has its expectation, and every expectation its script')
  for (const file of files) {
    const json = JSON.parse(readFileSync(new URL(file, dir), 'utf8'))
    const want = expected[file]!
    assert.throws(() => compile(json, S), (e: unknown) => {
      assert.ok(e instanceof ScriptError, `${file}: not a ScriptError: ${e}`)
      assert.equal(e.step, want.step, `${file}: failed at ${e.step} (${e.message}), not ${want.step}`)
      assert.ok(e.message.includes(want.message), `${file}: "${e.message}" does not say "${want.message}"`)
      return true
    }, file)
  }
})
