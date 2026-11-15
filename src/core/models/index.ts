// The library of models folded in steps (D19). The first is the opening of the crane the engine
// can close today; the crane (doc 13) is the first written as a script; doc 14 adds the
// traditional creatures.
import { crane, craneScript } from './crane.ts'
import { preliminaryKite, preliminaryKitePattern, preliminaryKiteSteps } from './preliminary-kite.ts'

export { crane, craneScript, preliminaryKite, preliminaryKitePattern, preliminaryKiteSteps }

/** The named models, each a factory from the square's side. */
export const models = {
  preliminaryKite,
  crane,
}

export type NamedModel = keyof typeof models
