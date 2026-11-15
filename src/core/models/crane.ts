// The traditional crane (doc 13; docs/models/crane.md; docs/study/04-models-in-steps.md, section
// 6), the first model written as a script (D23): `craneScript` compiled by `compile()`. The
// steps are the study's K1 to K13 as moves on landmarks, every fold line an axiom:
//
//   square, preliminary base, kite folds front (and unfold), petal front, turn over, kite folds
//   back (and unfold), petal back (the bird base), narrowing back, turn over, narrowing front,
//   neck, tail, head (inside reverse folds), front wing, turn over, back wing, turn over.
//
// Fold order: the steps as listed. Unfold order: the same backwards (`playModel(m, { from: 25,
// to: 0 })`), every reverse fold passing back through its flat waypoint.
//
// Compiling replays the engine's solver for every step (seconds in Node, longer in a browser), so
// the model is built once per size and kept; the drivers read a model and never change it.
import { compile } from '../script/compile.ts'
import type { Model } from '../model.ts'
import { craneScript } from './crane-script.ts'

export { craneScript }

const built = new Map<number, Model>()

/** The traditional crane folded from a square of side `size`: 25 steps, built once per size. */
export function crane(size = 240): Model {
  let m = built.get(size)
  if (!m) {
    m = compile(craneScript, size)
    built.set(size, m)
  }
  return m
}
