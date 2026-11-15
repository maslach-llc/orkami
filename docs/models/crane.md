# The crane

The traditional crane (orizuru), folded from a square in 25 steps: the stream's end-to-end test
(doc 13). Written as a script, `models/crane.orkami.json`, compiled by `compile()` into
`models.crane(size)`; its FOLD export, every step a frame, is `crane.fold` beside this file
(`npm run models:fold` writes it). The steps are the study's K1 to K13
(`docs/study/04-models-in-steps.md`, section 6), in our own words and our own geometry; the
study's numbers are what `test/crane.test.ts` checks the pattern against.

## The crease pattern

The sheet as the drawings show it, the front up (the coloured side), corners A top left, B, C, D
clockwise, O the centre, t = tan(22.5 deg) / 2 = 0.2071 of the side. `p`, `q` are the kite points
on the midlines O-m1 and O-m4 (at t from the edge), `pC`, `qC` their mirrors through O.

```
 A ------------- m1 -------------- B         the bird base (keyframe 13), folded:
 | \ .         / |   \        .  / |           V  the inner midlines O-p, O-q, O-pC, O-qC
 |   \  .    /   p     \   .   /   |           M  the diagonal B-D (O-B, O-D)
 |     \  ./     |  \   \.  /      |           M  the petal lines p-q, pC-qC
 |       q.......|....\./  \       |           V  the eight kite creases A-p, B-p, A-q, D-q,
 |     /   \     |   / \    \      |              C-pC, D-pC, C-qC, B-qC
 m4 - - - - - - - O - - - - - - - - m2         flat: the diagonal A-C, the outer midlines
 |      \    / . |    \   /        |           (p-m1, ...), made by the kite folds and the
 |       \  /    |  .  qC          |           collapse and opened again by the petals
 |        \/   . |    /  \         |
 |        /\     pC  /     \       |         then the narrowing folds (K10, 16 segments, four
 |      /   \  . |  /  .     \     |         layers round each of p, q, pC, qC), the neck and
 |    /     .\   | /     .     \   |         tail (K11: the reverse vertices on B-D at
 |  /    .     \ |/         .    \ |         (0.6818, 0.3182) and (0.3182, 0.6818), 16 segments),
 D ------------- m3 -------------- C         the head (K12, 8 segments near B) and the wings
                                              (K13, a line across each petal and its layers)
```

The finished pattern: 80 faces, 137 creases (every crease is a segment of one sheet, D19).

## Steps

Fold order (each a step of the model, its id the step's name):

| # | id | move |
|---|---|---|
| 1 | `square` | view: rotate 135 (a corner up); marks the spine points the reverse folds name |
| 2 | `preliminaryBase` | collapse onto the preliminary base (D10) |
| 3, 4 | `kiteFrontLeft`, `kiteFrontRight` | valley, O3: the front flap's lower edges to the centre line; each marks its kite point |
| 5, 6 | `unfoldKiteFrontRight`, `unfoldKiteFrontLeft` | unfold: the kite creases stay (R7) |
| 7 | `petalFront` | petal, on the kite creases made before |
| 8 | `turnOverBack` | view: turn over |
| 9 to 12 | `kiteBack...`, `unfoldKiteBack...` | the same kite folds on the back, unfolded |
| 13 | `petalBack` | petal: the bird base |
| 14, 15 | `narrowBackLeft`, `narrowBackRight` | valley, O3: each leg's edge to the centre line, through the layers round its kite point |
| 16 | `turnOverFront` | view: turn over |
| 17, 18 | `narrowFrontLeft`, `narrowFrontRight` | the same in front |
| 19, 20 | `neck`, `tail` | inside reverse, a line 0.05 of the side below the widest line at 15 degrees: each leg turns up to 60 degrees |
| 21 | `head` | inside reverse on the neck, 0.3 of the way from its tip to the neck's spine mark, at 45 degrees to it |
| 22 | `wingFront` | valley, O4: the front wing down on the line across the body half way from the widest line to the centre |
| 23 | `turnOverWing` | view |
| 24 | `wingBack` | the other wing |
| 25 | `crane` | view: turned back to the front |

Unfold order: the same backwards (`playModel(m, { from: 25, to: 0 })`), ending exactly flat.
Every step rests 300 ms at its end; each lasts `creaseDuration` of the farthest flap it moves (a
view step 700 ms).

## What folding it settled

- **The petal on creases made before.** The traditional sequence makes the kite creases first and
  unfolds them; the petal folds on them (`petalFold` cuts only the lines its layers do not hold
  yet). The study's top fold (K4) is left out: through the rigid preliminary it is a fold of all
  four layers at once, and a pre-crease the petal does not need.
- **The neck's flap and Q1.** A leg of the bird base hangs on its folded spine (B-O) and on the
  petal's flat centre line beyond it; `reverseFold` reverses and opens only the folded part, the
  tip being the side away from the flat hinge. The relaxed path of D21 opens the leg's spine flat
  through O and needs no wider set: the wings open with it and close again, every frame rigid,
  joined and free of faces passing through faces at the sampled frames.
- **The head on the neck.** A reverse fold whose spine carries an earlier one (the head on the
  neck) cannot reach its flat vertex alone: with the head's spine flat, the neck's reverse vertex
  has only two folded creases left and must open too. So the head's waypoint is the neck's own
  waypoint (the leg open flat, both folds' creases flat), and from there both vertices fold their
  reverse branch together; the creases off the spine lead the solver's predictor (`Step.lead`), or
  it takes the spine-folded branch at the second vertex. The neck's no longer straight spine is
  found as the paper on the tip's side of the line folded on the spine it crosses (`spineFlap`).
  It reads as the neck dropping back to a leg and rising again with its head: paper-legal, and the
  owner's look check says whether it reads well enough or wants D21's fallback.
- **Proportions (Q4).** The neck and tail are the study's (their creases match K11 to four
  decimals); the head and the wing line are taste: 0.106 of the side from the tip along the spine
  (the study 0.1), the wings 0.104 above the widest line (the study 0.1).
- **The finished pose is flat.** The wings are folded flat down, as a diagram's last step; the
  study's held wings (near 90 degrees) need D1's owner (doc 09) and a held-angle step the script
  format does not have yet, so the crane ends as a flat rest state.
- **The drivers.** The WebGL driver draws it; the CSS driver refuses it by name (80 faces and 39
  layers, past `CSS_MODEL_BUDGET`): WebGL only.
- **Compile time.** About 10 s in Node on the dev box: every step rebuilds the model and replays
  the solver for the steps before it. `models.crane(size)` builds once per size.
