// npm run models (doc 14): reads every script in models/, checks its catalogue entry against its
// steps, and writes what the library is built from:
//
//   models/index.json                  the catalogue, easiest first
//   src/core/models/library-data.ts    the scripts as data the core imports (no JSON from outside src/)
//   docs/img/library/<name>.svg        a still of each finished model (docs, README)
//
// `node scripts/models.mjs --check` writes nothing and exits 1 when any of them is out of date.
// test/library.test.ts runs the same generation in memory and compares.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { generate } from './models-gen.ts'

const root = join(import.meta.dirname, '..')
const check = process.argv.includes('--check')
const t0 = performance.now()
const out = generate(root)
const stale = []
for (const [path, text] of Object.entries(out.files)) {
  const full = join(root, path)
  const now = existsSync(full) ? readFileSync(full, 'utf8') : null
  if (now === text) continue
  stale.push(path)
  if (!check) {
    mkdirSync(join(full, '..'), { recursive: true })
    writeFileSync(full, text)
  }
}
const names = out.catalogue.map(e => e.name).join(', ')
console.log(`models: ${out.catalogue.length} in the library (${names}); ${stale.length ? (check ? 'out of date: ' : 'wrote ') + stale.join(', ') : 'all up to date'} (${((performance.now() - t0) / 1000).toFixed(1)} s)`)
if (check && stale.length) process.exit(1)
