# The library

Traditional origami models, each one script (`models/*.orkami.json`, [script.md](api/script.md))
that folds a flat square into the finished model and back, every frame one real paper can make:
faces rigid and joined, every crease a fold about a line the paper shares, nothing passing through
anything, and every step that ends flat ending flat (Maekawa and Kawasaki at every vertex). Each
model is also a regression test of the moves, the solver and the drivers: `test/library.test.ts`
runs every script in `models/` through those checks.

Built by doc 14 on 2026-11-15, in the order `docs/study/05-model-sources.md` scoped the first
library (easiest first), with models the engine can fold and that a source marks traditional.

## The catalogue

`npm run models` writes `models/index.json` from the scripts, easiest first (by the difficulty
score: one per step, three more per kind of hard move). `library()` in the core is the same list
with each model compiled on demand.

| | model | kind | base | steps | moves | difficulty | step order checked against |
|---|---|---|---|---|---|---|---|
| ![](img/library/preliminaryKite.svg) | `preliminaryKite`: the preliminary base with kite folds (doc 09) | base | preliminary | 3 | fold, collapse | easy | the crane's opening ([origami.guide](https://origami.guide/animals/birds/traditional-origami-crane/)) |
| ![](img/library/tulip.svg) | `tulip`: the flat tulip | flower | triangle | 5 | fold | easy | [Gilad's database](https://www.giladorigami.com/origami-database/Tulip+Traditional) |
| ![](img/library/cup.svg) | `cup`: the drinking cup | object | triangle | 7 | fold | easy | [origami.guide](https://origami.guide/traditional-origami/origami-drinking-cup/), [origamiheaven](https://origamiheaven.com/historyofthepapercup.htm) |
| ![](img/library/dogFace.svg) | `dogFace`: the dog face | animal | triangle | 7 | fold, unfold | easy | [origami.guide](https://origami.guide/?p=6694) |
| ![](img/library/catFace.svg) | `catFace`: the cat face | animal | triangle | 8 | fold, unfold | easy | [origami.guide](https://origami.guide/?p=3680), [Gilad's database](https://www.giladorigami.com/origami-database/Cat+face+Traditional) |
| ![](img/library/foxFace.svg) | `foxFace`: the fox face | animal | triangle | 9 | fold, unfold | easy | [origamiheaven](https://origamiheaven.com/historyofthefoxface.htm), [Gilad's database](https://www.giladorigami.com/origami-database/Fox+head+Traditional) |
| ![](img/library/cicada.svg) | `cicada`: the cicada | animal | triangle | 10 | fold | easy | [Gilad's database](https://www.giladorigami.com/origami-database/Cicada+Traditional), [origamiheaven](https://www.origamiheaven.com/historyofcicadas.htm) |
| ![](img/library/swan.svg) | `swan`: the simple swan | animal | kite | 8 | fold, reverse, collapse | intermediate | [origami.guide](https://origami.guide/?p=5062), [origamiheaven](https://origamiheaven.com/historyofthesimpleswan.htm) |
| ![](img/library/samuraiHelmet.svg) | `samuraiHelmet`: the samurai helmet (kabuto) | object | triangle | 11 | fold | intermediate | [Gilad's database](https://www.giladorigami.com/origami-database/Samurai+helmet+Traditional) |
| ![](img/library/flappingBird.svg) | `flappingBird`: the flapping bird | animal | bird | 21 | fold, unfold, reverse, petal, collapse | complex | [origami.guide](https://origami.guide/origami-animals/origami-birds/origami-flapping-bird/), [origamiheaven](https://origamiheaven.com/historyoftheflappingbird.htm), [Wikipedia](https://en.wikipedia.org/wiki/Action_origami) |
| ![](img/library/crane.svg) | `crane`: the crane (doc 13) | animal | bird | 25 | fold, unfold, reverse, petal, collapse | complex | [origami.guide](https://origami.guide/animals/birds/traditional-origami-crane/), [Wikipedia](https://en.wikipedia.org/wiki/Orizuru) |

The stills are `modelStill` drawings of each model's last keyframe (`docs/img/library/`, written
by `npm run models`): the paper lying flat, coloured side and white side as the script's `paper`
gives them. Every script starts from the side its `paper.front` names; the models that show their
colour outside start white side up.

Each script's own `source` says, in our words, what the model is and how it is folded; the step
order was checked against the references above (read 2026-11-15), and the geometry is the
engine's own: every fold line an axiom on landmarks, nothing traced from a diagram. Where a
reference gives a step by eye ("fold the ear up on a slant"), the script picks a line and says so
in its caption.

## Not yet, and why

Left out by the engine's reasons, not faked:

| model | why not yet |
|---|---|
| fish (fish base) | the fish base is a rabbit ear on each half of the square, both made from the same side. `rabbitEar` acts on the layer on top as the visitor sees it, and refuses a model turned over; making the second ear on the same side means folding the half that holds the root face over the other, and no move moves the root face. Needs a rabbit ear made from the back (or a re-rooted hinge tree). |
| frog (frog base) | the frog base squashes all four flaps of the preliminary base. Each of three squashes on its own; the fourth holds the root face (`flaps()` lists it as not free), and no move moves the root. Needs a hinge tree that can be re-rooted between steps. |
| lily (frog base) | the frog base, as above; its petals also end curled, a bend the paper rule shows only as D1's held angle. |
| paper boat | opening the hat inside out turns every layer through the others (study 05, "later"). |
| tulip (waterbomb, blown up) | inflated at the end: strain, not a fold; its stem is a second sheet. The flat tulip is in the library instead. |
| penguin | every penguin found is credited (the fish-base penguin to Isao Honda, 1944, "possibly his original design": [origamiheaven](https://origamiheaven.com/historyofthefishbasepenguin.htm)), so it counts as credited until a source says otherwise. |
| jumping frog | possibly credited (Lewis and Oppenheimer, 1963) and its point is a spring. |

Never: a model with a sink (the format refuses `sink` by name), a cut model (kirigami: the
engine's paper is uncut), a modular of several sheets.

## The rights rule

From `docs/study/05-model-sources.md`, in short:

1. **Traditional models only, in our own words.** A model is encoded when a source that marks
   credits marks it traditional (anonymous). Its script is our own expression: our captions, our
   landmarks and axioms, our geometry.
2. **A credited designer's model needs written permission**, named in the script's
   `library.permission` (`traditional: false` without it is refused by `validateScript`). A model
   whose origin is uncertain counts as credited.
3. **Nothing is copied**: no photo, diagram, caption, instruction text or crease-pattern file.
   Only facts (the order of steps, which move a step is), each source named in `references`.

This is a reading of the sources for an MIT repository, not legal advice.

## Adding a model

1. Check the model is traditional: find a source that marks it so (origami.guide's "Copyright"
   field, Gilad's database "Traditional", the Public Paperfolding History Project naming no
   originator). If it is credited, stop, or get the designer's written permission first.
2. Write `models/<name-in-kebab-case>.orkami.json`: `name` (camelCase), `title`, `source` (in your
   own words), `paper`, the steps (every one with a caption of your own) and the `library` entry
   (`kind`, `base`, `moves`, `steps`, `difficulty`, `traditional`, `references`). Fold it in the
   playground's Script page as you go.
3. Run `npm run models` (it checks the entry against the steps and writes the catalogue, the
   core's copy of the scripts and the still) and `npm run verify` (the library suite folds it
   both ways and checks every frame).
4. Look at it in the playground (`npm run play`, `#library`): the still reads as the model, and it
   folds from the square with captions that match the paper, both ways.

[`CONTRIBUTING.md`](../CONTRIBUTING.md) says the same for a pull request.
