# API: the model script

A model's source is a script (D23): one JSON file, `*.orkami.json`, that says what each step does
the way a diagram does ("fold the lower right edge of the front flap in to the centre line"), in
moves on named landmarks, every fold line given by a Huzita-Hatori axiom. The engine compiles it
into D19's model, one model step per script step, and plays it both ways: the unfold is the same
script read backwards. Scripts are data: a model can be written and contributed without touching
the engine. All of this is in the core (`orkami`), with no DOM and no dependency.

```ts
import { compile, playModel } from 'orkami'
import kite from 'orkami/models/preliminary-kite.orkami.json' with { type: 'json' }

const m = compile(kite, 240)          // a Model, checked like any other
const run = playModel(m)              // flat to finished; { from: 3, to: 0 } unfolds
run.frame(500)                        // { s, step, caption, view }
```

The scripts the package ships are in `models/` at its root (`orkami/models/*.orkami.json`).

## The file

```json
{
  "orkami": 1,
  "name": "preliminaryKite",
  "title": "Preliminary base with kite folds",
  "source": "Traditional: ...",
  "paper": { "shape": "square", "front": "colour", "back": "white" },
  "landmarks": { "centreLine": { "mid": ["center", "corner.br"] } },
  "steps": [ ... ]
}
```

| key | | |
|---|---|---|
| `orkami` | required | the format's version, `1`. Any other value is refused ("version 2 is not one this engine reads"). |
| `name`, `title`, `source` | optional strings | `name` becomes the model's `name`; `title` and `source` (where the model comes from, in our own words) go to `model.extra['orkami:script']`. |
| `paper` | optional | `shape`: `square` (the default) or `w:h`, the sheet's width to height, `compile`'s `size` being the width. `front`, `back`: what each side of the sheet is (the colour roles a page gives them; front is the side up at the start). Kept in `model.extra['orkami:script'].paper`. |
| `landmarks` | optional | named points, resolved where they are used (see Points). A built-in name may not be reused. |
| `library` | optional; required for a script in `models/` | the model's catalogue entry (doc 14, [`docs/library.md`](../library.md)): `kind` (`animal`, `flower`, `object`, `base`), `base` (`square`, `triangle`, or a base: `preliminary`, `waterbomb`, `kite`, `bird`, `frog`, `fish`), `moves` (the step kinds used, view steps left out, in this page's order), `steps` (their count), `difficulty` (`easy`, `intermediate`, `complex`, from the steps and moves: `difficultyOf`), `traditional` (`true`, or `false` with the designer's written `permission` named), `references` (https URLs the step order was checked against). Closed like every object here; `catalogueEntry` checks it against the steps. |
| `steps` | required | at least one step. |

Every object in a script is closed: an unknown key anywhere (the script, `paper`, a step, an
axiom, a point) is refused by name, so a script written for a later engine fails here instead of
folding something else.

## Points

A point is resolved in the **flat image of the keyframe the step starts from**: where it lies on
the folded paper as the page shows it, not where it was on the flat sheet.

- **Built in**, the sheet's own points: `corner.tl`, `corner.tr`, `corner.br`, `corner.bl`,
  `mid.top`, `mid.right`, `mid.bottom`, `mid.left` (edge midpoints), `center`. A point of the sheet
  has one place in the image however many layers lie over it: the paper is one piece.
- **Named** in `landmarks`: any point expression below, resolved at use (`a` defined by `b`
  defined by `a` is refused: "defined by itself").
- **Marked** by a step: `"marks": { "tip": <point> }` resolves the point in the image where the
  step ends and pins it to the paper there (the top layer under it, as the visitor sees it).
  Later steps refer to `tip` and find it wherever that piece of paper has gone. A mark may not
  reuse a built-in or `landmarks` name; marking a name again moves it.
- `{ "mid": [p, q] }`: half way between two points in the image.
- `{ "along": [p, q, f] }`: the fraction `f` of the way from p to q (any real `f`).
- `{ "meet": [line, line] }`: where two lines cross (parallel lines are refused).
- `{ "sheet": [u, v] }`: a point of the sheet by its fractions of the width and height. The escape
  hatch for an imported pattern (D23): a traditional model is written in landmarks, not
  coordinates.

A **line** is two points, `[p, q]`, through both in the image (two points in one place are
refused).

## Fold lines: the axioms

A fold step's `line` (and a reverse fold's) is one of these. The point or line named first in
`to`, `edgeTo` and `onto` is the one that moves; the others leave the moving side to the step's
`moving` point.

| axiom | JSON | the line |
|---|---|---|
| O1 | `{ "through": [p, q] }` | through both points |
| O2 | `{ "to": [p, q] }` | the one that brings p onto q (their perpendicular bisector); p moves |
| O3 | `{ "edgeTo": [l1, l2] }` | the one that lays l1 onto l2: the bisector of the angle the two lines make, on the side of their far ends (each line's point farther from where they cross), or the midline when they are parallel; l1 moves |
| O4 | `{ "through": p, "perpendicular": l }` | through p, square to l |
| O5 | `{ "through": p, "onto": [q, l], "pick"?: 0 or 1 }` | through p, bringing q onto l; of the two solutions, `pick` 0 is the first along l (from its first point toward its second) |
| O7 | `{ "onto": [q, l1], "perpendicular": l2 }` | square to l2, bringing q onto l1 |
| angle | `{ "through": p, "angle": deg, "from": l }` | through p at `deg` degrees from l's direction, counterclockwise as the visitor sees the page (mirrored when the paper is turned over): for a step of taste |

O6 (two points onto two lines, a cubic) is not in the format; a model that needs it is written
with O5 or a marked point.

## Steps

Every step has a `caption` (required: what the step does, in plain words, our own, never a
diagram's text), and may have an `id` (a name `unfold` can refer to), `duration` (ms, the step's
length at the default pace; by default the engine's pace for its reach, 700 ms for a view step),
`hold` (ms playback rests at the step's end) and `marks`. A step does exactly one thing:

- `{ "fold": "valley" | "mountain", "line": axiom, "layers"?: "top" | "all" | n, "moving"?: point }`:
  a fold through layers (D22). The moving side is the moving point's (the axiom's, or `moving`,
  which the O1, O4 and angle axioms need unless `layers` is `all`). `layers` (default `top`): the
  top layer under the moving point (as the visitor sees it), the top `n`, or every layer; each
  with all the paper joined to those beyond the line, so the fold never tears the sheet. Valley
  folds the moving side toward the visitor, mountain away. A line along a crease made before (a
  fold and unfold) folds the paper on that crease.
- `{ "unfold": id | n }`: opens step `n` (or the step with that id), an earlier one, back to where
  it found its creases. Fold and unfold, the diagram's pre-crease, is a fold followed by this.
- `{ "reverse": "inside" | "outside", "flap": point, "line": axiom }`: the reverse fold on the flap
  that holds the point, along the line; when no flap holds it that the line can reverse (a neck
  reversed out of a body: joined to it across its first line, no line of the image cuts it off
  whole), the paper on the point's side of the line folded on the spine the line crosses, the
  point naming the spine when it lies on one (`spineFlap`) (the engine's `reverseFold`: inside needs the line to meet
  the flap's spine at under 90 degrees on the tip's side, outside over 90).
- `{ "squash": point }`, `{ "petal": point }`: the squash or petal fold on the flap that holds the
  point (`squashFold`, `petalFold`; the petal finds its own line).
- `{ "rabbitEar": [a, b, c] }`: the rabbit ear on the triangle (`rabbitEar`): corner b lies down
  on side a-c, the ear lies over toward c. Made toward the visitor, so refused on a model turned
  over.
- `{ "turnOver": true }`, `{ "rotate": deg }`: view steps. The visitor's view of the paper turns
  over (left to right) or around (counterclockwise as seen); no crease moves. After a turn over,
  `top` means the layer the visitor now sees on top and a valley is the paper's mountain.
- `{ "collapse": base }`: the sheet collapsed onto a base in one step, by the path the engine knows
  (D10): `preliminary`, `waterbomb`, `kite`. It starts from the flat sheet (only view steps before
  it). `bird`, `frog` and `fish` are refused by name with the moves to write instead: the engine
  has no one-step path for them yet.

**The flap that holds a point**: of the flaps of the keyframe (`flaps()`) free on some side, the
ones with a face holding the point (on the sheet, for a sheet point; in the image otherwise), the
smallest, the top one on a tie.

## Errors

`ScriptError` (an `Error`) carries `step` (1-based, `null` for the script as a whole) and
`reason`; its message is `step 7: <reason>` or `script: <reason>`. The format is checked before
any paper moves (`validateScript`), then each step as it compiles; an engine error inside a step
(a move refusing its flap, a fold that would tear) comes out as that step's `ScriptError` with the
engine's own words. Some of them:

- `script: version 2 is not one this engine reads (it reads 1)`
- `step 2: the rotate step has an unknown key \`angel\` (allowed: ...)`
- `step 1: the step has no caption (every step says what it does in plain words)`
- `step 2: no landmark \`tip\` (built in: ...; or name one in landmarks or a step's marks)`
- `step 2: there is no paper under \`along(corner.tl, corner.tr, 2)\` (480, 0) for the fold line to move`
- `step 1: no free flap holds \`corner.tr\` for the squash fold (...)`
- `step 2: a collapse onto a base starts from the flat sheet, and step 1 has folded it already`
- `step 3: outside reverse fold: the line meets flap ... at 60.0 degrees on the tip's side; ...`

`test/scripts/invalid/` holds one script per error the tests check, with the step and message
each must give in `expected.json`.

## Functions

- `validateScript(json)`: the script checked against the format and returned typed, or a
  `ScriptError`. `SCRIPT_VERSION` (1), `BUILT_IN` (the built-in landmark names), `BASES`,
  `STEP_KINDS`, `stepKind(step)`, and the types `Script`, `ScriptStep`, `PointRef`, `LineRef`, `Axiom`, `Layers`,
  `BaseName`.
- `compile(script, size = 240)`: the model. Validates, starts from the flat sheet (one face,
  `paper`, `size` wide), and adds each step; each model step carries the script step's `caption`,
  `hold` and `duration`, its `id` as its `name` (else the move's name: `valley fold`, `squash
  fold`, `unfold step 1`, ...), and a view step its `view`. The new creases are tagged `s<n>`
  for step n. The marks the steps pinned are in `model.extra['orkami:script'].marks`, each a
  point of the sheet, for tools (`resolvePoint`'s `marks`). `VIEW_DURATION` (700 ms).
- `resolvePoint(m, k, point, { landmarks?, marks?, flipped? })` and `resolveAxiom(m, k, axiom,
  options)`: a point, or an axiom's line `{ line, moving? }`, in the image of keyframe k: what
  `compile` does for each step, for tools and tests.
- `playModel(m, { from = 0, to = steps, pace = 1 })`: a `Playback` `{ from, to, duration, frame(ms) }`.
  The steps play at their durations times `pace`, resting `hold` at the end of each step passed
  strictly between `from` and `to`; to below from is the unfold, the fold's timeline run
  backwards (the same steps, the same rests). `frame(ms)` is a `PlayFrame` `{ s, step, caption,
  view }`: where the paper is, the step being played (0-based), its caption, and the view. Pure
  time: the core keeps no clock, a page asks for the frame at its own time.
- `stepPlaying(m, s, dir = 1)` and `captionAt(m, s, dir = 1)`: the step being played at s, and its
  caption (its name when it has none). Inside a step it is that step either way; at a keyframe it
  is the step about to play, so folding from keyframe k shows step k + 1 and unfolding from it
  step k.
- `viewAt(m, s)`: the `View` `{ turn, rotate }` at s in degrees: 180 per turn over, `rotate` added
  up, the step s is in part way (eased). A page turns the paper's container by it (the
  playground's Script page uses `rotate(<rotate>deg) rotateY(<turn>deg)`).

On the model (`core.md`, `model.ts`): `Step.caption`, `Step.hold` and `Step.view` (`StepView`
`{ turnOver?, rotate? }`; a view step moves no crease, `model()` refuses one that does). In FOLD
(`modelToFOLD`): each step frame's `frame_title` is the step's caption (its name when it has none),
the name under `frame_orkami:name`, `frame_orkami:hold` and `frame_orkami:view`; `modelFromFOLD`
reads them back.

## Worked example: the preliminary base with kite folds

The first model (doc 09), written as `models/preliminary-kite.orkami.json`. The TypeScript model
`models.preliminaryKite` stays in the library and in the tests, and the test proves the two the
same: every point of the paper in the same place at every eighth of every step, the same layers
at every keyframe.

```
 the sheet                                  keyframe 1, collapsed: the image is the top-left
                                            quarter of the page, the four corners at its
 corner.tl    mid.top     corner.tr         corner (0, 0), center at (w/2, w/2)
     +-----------+-----------+
     |\          .          /|               all corners     mid.top, mid.right
     |  \        .        /  |                  (0,0) +-------------+
     |    \      .      /    |                        |\  kite line  |  right half: the front
     |      \    .    /      |                        |  \ . '       |  flap's right layers
mid.left - - - center - - - mid.right                 |    \         |  over the back's; its
     |      /    .    \      |                        | left \       |  top edge is corner.tr
     |    /      .      \    |                        | half   \     |  to mid.right
     |  /        .        \  |                        |   the    \   |
     |/          .          \|                        |  centre    \ |  the diagonal is the
     +-----------+-----------+                        +-------------+  centre line, center
 corner.bl    mid.bottom  corner.br         mid.bottom, mid.left    center  to corner.br
```

```json
{
  "orkami": 1,
  "name": "preliminaryKite",
  "steps": [
    { "collapse": "preliminary",
      "caption": "Collapse the square into a preliminary base: ..." },
    { "fold": "valley",
      "line": { "edgeTo": [["corner.tr", "mid.right"], ["center", "corner.br"]] },
      "layers": "top",
      "caption": "Fold the lower right edge of the front flap in to lie along the centre line." },
    { "fold": "valley",
      "line": { "edgeTo": [["corner.br", "mid.bottom"], ["center", "corner.br"]] },
      "layers": "top",
      "caption": "Do the same on the left: ..." }
  ]
}
```

Fold order: collapse, kite fold right, kite fold left. Unfold order: the same backwards. Step 2's
edge (`corner.tr` to `mid.right`, quadrant B's raw edge) and the centre line (`center` to
`corner.br`) meet at the open point, where all four corners lie; O3's bisector there is the kite
line. Its moving point is the edge's midpoint; the top layer under it is the front flap's top
triangle, and the paper joined to it beyond the line (the flap's under layer, held to it on the
midline at a half turn) folds with it, so the line becomes two creases, one in each layer, the
same two the TypeScript model types by hand (D22).
