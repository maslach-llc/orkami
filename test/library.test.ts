// The library (doc 14): one table-driven suite over every script in models/. Each compiles, plays
// flat to finished to flat (exactly flat at both ends), every sampled frame is rigid and joined
// with no two faces passing through each other, every step ends flat-folded (Maekawa and Kawasaki
// at every vertex), its catalogue entry agrees with its steps, and the generated files
// (models/index.json, the core's copy of the scripts, the stills) are what `npm run models` makes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { catalogueEntry, difficultyOf, library, libraryModel, LIBRARY_NAMES, libraryScripts, movesOf, type LibraryName } from '../src/core/library.ts'
import type { Model } from '../src/core/model.ts'
import { models } from '../src/core/models/index.ts'
import { playModel } from '../src/core/script/play.ts'
import { ScriptError, validateScript } from '../src/core/script/schema.ts'
import { modelStill } from '../src/core/still.ts'
import { generate } from '../scripts/models-gen.ts'
import { crossings, flatEnds, rigidity, unfoldsFlat } from './model-checks.ts'

const root = join(import.meta.dirname, '..')
const S = 240
const files = readdirSync(join(root, 'models')).filter(f => f.endsWith('.orkami.json')).sort()
const read = (f: string) => JSON.parse(readFileSync(join(root, 'models', f), 'utf8'))
const built: Record<string, Model> = {}

test('the library is every script in models/, and importing it compiles nothing', () => {
  const t0 = performance.now()
  const all = library()
  assert.ok(performance.now() - t0 < 200, 'library() compiled models')
  assert.equal(all.length, files.length)
  assert.deepEqual(all.map(e => e.file).sort(), files.map(f => `models/${f}`).sort())
  assert.ok(all.filter(e => e.kind !== 'base').length >= 8, 'at least eight models')
  for (const e of all) {
    assert.ok(e.traditional, `${e.name} is traditional`)
    assert.deepEqual(libraryScripts[e.name as LibraryName], read(e.file.slice('models/'.length)), `${e.name}: the core's copy is the script`)
  }
  console.log(`# the library: ${all.length} models (${all.map(e => e.name).join(', ')})`)
})

for (const f of files) {
  const json = read(f)
  const name = json.name as LibraryName
  test(`${f}: compiles, its catalogue entry agrees with its steps, and it plays both ways`, () => {
    const t0 = performance.now()
    const m = libraryModel(name, S)
    built[name] = m
    const e = catalogueEntry(json, `models/${f}`)
    assert.equal(m.steps.length, e.steps)
    assert.deepEqual(e.moves, movesOf(validateScript(json)))
    assert.equal(e.difficulty, difficultyOf(e.steps, e.moves))
    for (const s of m.steps) assert.ok(s.caption && s.caption.length > 10, `${name}: step ${s.name} has a caption`)
    const up = playModel(m), down = playModel(m, { from: m.steps.length, to: 0 })
    assert.equal(up.duration, down.duration)
    assert.equal(up.frame(up.duration).s, m.steps.length)
    assert.equal(down.frame(down.duration).s, 0)
    assert.equal(libraryModel(name, S), m, 'built once per size')
    // models.preliminaryKite is doc 09's TypeScript build of the same model (test/script.test.ts proves them equal)
    if (name !== 'preliminaryKite') assert.equal(models[name](S), m)
    console.log(`# ${name}: ${m.steps.length} steps, ${m.faces.length} faces, ${m.creases.length} creases, compiled in ${((performance.now() - t0) / 1000).toFixed(1)} s`)
  })
  test(`${f}: every step ends flat-folded, Maekawa and Kawasaki at every vertex`, () => {
    assert.deepEqual(flatEnds(built[name] ?? libraryModel(name, S)), [])
  })
  test(`${f}: every sampled frame is rigid and joined, and no two faces pass through each other`, () => {
    const m = built[name] ?? libraryModel(name, S)
    const { gap, shape } = rigidity(m)
    assert.ok(gap < 1e-6 * S, `the sheet comes apart by ${gap}`)
    assert.ok(shape < 1e-6 * S, `a face changes shape by ${shape}`)
    assert.deepEqual(crossings(m), [])
  })
  test(`${f}: it unfolds exactly flat`, () => {
    assert.ok(unfoldsFlat(built[name] ?? libraryModel(name, S)))
  })
}

test('models/index.json, the core\'s copy of the scripts and the stills are what npm run models makes', () => {
  const out = generate(root, { models: Object.fromEntries(LIBRARY_NAMES.map(n => [n, libraryModel(n, S)])) })
  for (const [path, text] of Object.entries(out.files)) assert.equal(readFileSync(join(root, path), 'utf8'), text, `${path} is out of date: run npm run models`)
  const index = JSON.parse(out.files['models/index.json']!)
  assert.deepEqual(index.models.map((e: { name: string }) => e.name), [...LIBRARY_NAMES])
  assert.deepEqual(library().map(e => e.name), [...LIBRARY_NAMES])
})

test('a catalogue entry that disagrees with its script, or a model that is not traditional without permission, is refused', () => {
  const cup = read('cup.orkami.json')
  const lie = (lib: object) => ({ ...cup, library: { ...cup.library, ...lib } })
  assert.throws(() => catalogueEntry(lie({ steps: 6 }), 'x'), (e: unknown) => e instanceof ScriptError && /library.steps says 6, the script has 7/.test(e.message))
  assert.throws(() => catalogueEntry(lie({ moves: ['fold', 'petal'] }), 'x'), /library.moves says/)
  assert.throws(() => catalogueEntry(lie({ difficulty: 'complex' }), 'x'), /library.difficulty says complex, the steps and moves give easy/)
  assert.throws(() => validateScript(lie({ traditional: false })), /needs its designer's written permission/)
  assert.doesNotThrow(() => validateScript(lie({ traditional: false, permission: 'Written permission from the designer, 2026-11-15, kept in docs/permissions/x.md' })))
  assert.throws(() => validateScript(lie({ references: ['origami.guide'] })), /https URL/)
  assert.throws(() => validateScript(lie({ kind: 'robot' })), /library.kind must be one of/)
  assert.throws(() => validateScript(lie({ colour: 'red' })), /library has an unknown key `colour`/)
  const { library: _l, ...bare } = cup
  assert.throws(() => catalogueEntry(bare, 'x'), /needs a `library` entry/)
})

test('a still is the flat image of the finished model, turned as its view steps turn it', () => {
  const m = libraryModel('cup', S)
  const svg = modelStill(m, m.steps.length, { title: 'The <cup>' })
  assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/)
  assert.match(svg, /<title>The &lt;cup&gt;<\/title>/)
  assert.equal((svg.match(/<polygon /g) ?? []).length, m.faces.length)
  // At s = 0 every face lies where the sheet has it, unturned: the drawing is the square, with its margin
  const flat = modelStill(m, 0)
  const box = flat.match(/viewBox="([^"]+)"/)![1]!.split(' ').map(Number)
  assert.ok(Math.abs(box[2]! - S * 1.12) < 0.1, `the square fills ${box[2]}`)
  // At the end of the cup's first step (a quarter and an eighth turn) it stands on its corner
  const turned = modelStill(m, 1).match(/viewBox="([^"]+)"/)![1]!.split(' ').map(Number)
  assert.ok(Math.abs(turned[2]! - S * Math.SQRT2 * 1.12) < 0.1, `the square on its corner fills ${turned[2]}`)
})
