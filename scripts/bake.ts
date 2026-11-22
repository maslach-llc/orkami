// The bake (doc 15, D24), the last step of `npm run build` (or `npm run bake` alone): every model
// of the library built once at the library's size and written as its baked form (`bakeModel`) to
// `dist/models/<name>.json`, with `dist/models/index.json` naming them. A page loads one with
// `loadModel` (the `orkami/models/<name>.json` export) in milliseconds instead of folding it
// again, which replays the closure solver over every step (seconds for the crane).
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { bakeModel } from '../src/core/load.ts'
import { LIBRARY_NAMES, libraryModel } from '../src/core/library.ts'

/** The side of the square every baked model is folded from, px: the library's default. */
const SIZE = 240
const kebab = (name: string) => name.replace(/[A-Z]/g, c => '-' + c.toLowerCase())

const out = join(import.meta.dirname, '..', 'dist', 'models')
mkdirSync(out, { recursive: true })
const t0 = performance.now()
const index: { name: string; file: string; size: number; steps: number; faces: number }[] = []
for (const name of LIBRARY_NAMES) {
  const m = libraryModel(name, SIZE)
  const file = `${kebab(name)}.json`
  writeFileSync(join(out, file), JSON.stringify(bakeModel(m)))
  index.push({ name, file, size: SIZE, steps: m.steps.length, faces: m.faces.filter(f => !f.page).length })
}
writeFileSync(join(out, 'index.json'), JSON.stringify({ orkami: 'models', size: SIZE, models: index }, null, 2) + '\n')
console.log(`bake: ${index.length} models in dist/models (${((performance.now() - t0) / 1000).toFixed(1)} s)`)
