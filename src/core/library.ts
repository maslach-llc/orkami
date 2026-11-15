// The library of traditional models (doc 14, docs/library.md): every script in `models/` at the
// package root, each with its catalogue entry (`library` in the script: kind, base, moves, steps,
// difficulty, traditional, references). `npm run models` reads the scripts, checks each entry
// against its steps (`catalogueEntry`) and writes `models/index.json` and the scripts as data the
// core can import (`./models/library-data.ts`: the core imports no JSON from outside `src/`).
//
// `library()` returns the catalogue; each entry's model is compiled on demand and kept per size,
// so importing the library compiles nothing (the crane replays the solver for seconds).
import type { Model } from './model.ts'
import { compile } from './script/compile.ts'
import { ScriptError, STEP_KINDS, stepKind, validateScript, type Difficulty, type LibraryMeta, type Script } from './script/schema.ts'
import { LIBRARY_NAMES, libraryScripts, type LibraryName } from './models/library-data.ts'

export { LIBRARY_NAMES, libraryScripts, type LibraryName }

/** The step kinds that only turn the visitor's view: they are not moves of the paper. */
const VIEW = new Set(['turnOver', 'rotate'])
/** The moves that make a model harder to fold than its count of steps says. */
const HARD = new Set(['reverse', 'squash', 'petal', 'rabbitEar'])

/** The moves a script's steps make, in the order the format lists them (view steps left out). */
export function movesOf(script: Script): string[] {
  const used = new Set(script.steps.map(stepKind))
  return STEP_KINDS.filter(k => used.has(k as never) && !VIEW.has(k))
}

/** The score `difficultyOf` grades and the library is ordered by: one per step, three more per kind of hard move. */
export const difficultyScore = (steps: number, moves: readonly string[]) => steps + 3 * moves.filter(m => HARD.has(m)).length

/**
 * How hard a model is, from its steps and moves: each step counts one, each kind of hard move
 * (reverse, squash, petal, rabbit ear) three more. Up to 10 is easy, up to 20 intermediate,
 * beyond that complex.
 */
export function difficultyOf(steps: number, moves: readonly string[]): Difficulty {
  const score = difficultyScore(steps, moves)
  return score <= 10 ? 'easy' : score <= 20 ? 'intermediate' : 'complex'
}

/** A model's line in the catalogue: what `models/index.json` holds for it. */
export interface CatalogueEntry extends LibraryMeta {
  name: string
  title: string
  /** The script's path in the package. */
  file: string
}

/**
 * A script's catalogue entry, checked: the script must be valid, have a `name`, a `title` and a
 * `library` entry, and the entry's `moves`, `steps` and `difficulty` must be what its steps
 * give. Throws a `ScriptError` naming what disagrees.
 */
export function catalogueEntry(json: unknown, file: string): CatalogueEntry {
  const s = validateScript(json)
  if (!s.name) throw new ScriptError(null, 'a model of the library needs a `name`')
  if (!s.title) throw new ScriptError(null, 'a model of the library needs a `title`')
  const lib = s.library
  if (!lib) throw new ScriptError(null, 'a model of the library needs a `library` entry (docs/library.md)')
  const moves = movesOf(s)
  if (JSON.stringify(lib.moves) !== JSON.stringify(moves)) throw new ScriptError(null, `library.moves says ${JSON.stringify(lib.moves)}, the steps make ${JSON.stringify(moves)}`)
  if (lib.steps !== s.steps.length) throw new ScriptError(null, `library.steps says ${lib.steps}, the script has ${s.steps.length}`)
  const d = difficultyOf(s.steps.length, moves)
  if (lib.difficulty !== d) throw new ScriptError(null, `library.difficulty says ${lib.difficulty}, the steps and moves give ${d}`)
  return { name: s.name, title: s.title, file, ...lib }
}

/** A model of the library: its catalogue entry, its script, and its model compiled on demand. */
export interface LibraryEntry extends CatalogueEntry {
  script: Script
  /** The model folded from a square of side `size` (its height from the script's paper), compiled once per size. */
  model(size?: number): Model
}

const built = new Map<string, Model>()

/** The library model `name` at `size`, compiled the first time it is asked for and kept. */
export function libraryModel(name: LibraryName, size = 240): Model {
  const key = `${name}@${size}`
  let m = built.get(key)
  if (!m) {
    m = compile(libraryScripts[name], size)
    built.set(key, m)
  }
  return m
}

let catalogue: LibraryEntry[] | undefined

/** The catalogue, in the library's order (easiest first, as `docs/study/05-model-sources.md` scopes it). Nothing is compiled until an entry's `model()` is called. */
export function library(): LibraryEntry[] {
  catalogue ??= LIBRARY_NAMES.map(name => ({
    ...catalogueEntry(libraryScripts[name], `models/${fileOf(name)}`),
    script: libraryScripts[name],
    model: (size = 240) => libraryModel(name, size),
  }))
  return catalogue
}

/** The file a model's script is in: its name in kebab case. */
export const fileOf = (name: string) => `${name.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}.orkami.json`
