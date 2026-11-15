// Writes the library's models as FOLD files into docs/models/ (`npm run models:fold`): one
// creasePattern key frame and one foldedForm frame per step (D19), so a model opens step by step
// in any FOLD viewer. `test/crane.test.ts` checks the file is the export of the model as built.
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { modelToFOLD } from '../src/core/fold-format.ts'
import { crane } from '../src/core/models/index.ts'

const out = join(import.meta.dirname, '..', 'docs', 'models')
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'crane.fold'), JSON.stringify(modelToFOLD(crane(240))) + '\n')
console.log('wrote docs/models/crane.fold')
