// The models folded in steps (D19). The first is the opening of the crane the engine could close
// in doc 09 (built in TypeScript, and the same as its script); every other one is a script of
// the library (doc 14, `../library.ts`): the crane (doc 13) and the traditional creatures.
import type { Model } from '../model.ts'
import { LIBRARY_NAMES, libraryModel, type LibraryName } from '../library.ts'
import { crane, craneScript } from './crane.ts'
import { preliminaryKite, preliminaryKitePattern, preliminaryKiteSteps } from './preliminary-kite.ts'

export { crane, craneScript, preliminaryKite, preliminaryKitePattern, preliminaryKiteSteps }

export type NamedModel = 'preliminaryKite' | LibraryName

/** The named models, each a factory from the square's side: `preliminaryKite` and every model of the library, compiled when first asked for. */
export const models: Record<NamedModel, (size?: number) => Model> = {
  ...Object.fromEntries(LIBRARY_NAMES.map(n => [n, (size?: number) => libraryModel(n, size)])) as Record<LibraryName, (size?: number) => Model>,
  preliminaryKite,
}
