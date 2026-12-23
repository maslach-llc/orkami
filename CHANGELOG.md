# Changelog

All notable changes to orkami. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versions follow [semantic versioning](https://semver.org/) (before 1.0, a minor bump may break the API).

## [Unreleased]

## [0.3.0] - 2026-11-22

### Added

- `<FoldModel3D>` (doc 15, D24), `orkami/vue`: a model on the WebGL driver, playing by default from
  the finished model to the flat sheet, with three.js and the model loaded on the first play and
  the canvas freed once the paper lands flat, the flat fallback (the printed picture, else plain
  paper) left in its place; the flat fallback under reduced motion, without WebGL and without
  JavaScript. `model` is a baked model (parsed or a URL), a `Model` or a library name.
- A picture printed on a model (D17 on D19): `mountModel(el, model, { print })` on the CSS driver
  (with `ready` and `printRect` on its handle) and `print` through `buildModel` and
  `stage().model` on the WebGL driver; at s = 0 the faces join into the whole picture. `<FoldModel>`
  takes `print` too.
- Baked models (D24): `bakeModel` and `loadModel` (`src/core/load.ts`, `BAKE_VERSION`); `npm run
  build` bakes every library model into `dist/models/<name>.json` (`scripts/bake.ts`, also `npm run
  bake`), exported as `orkami/models/<name>.json`. The crane loads in about 30 ms cold (under 10 warm), where building it
  takes seconds and reading its FOLD file about one. `<FoldModel>` accepts a baked model.
- `bleedForModel(model)` (`orkami/three`): the canvas bleed a model needs through all its steps.
- `CLOSURE_TABLE_ROWS`: the rows of a step's closure table.
- The playground's Models page: a print switch (the sample picture, either driver) and "unfold into
  the picture", the swan, the crane and the fox face unfolding at once on `<FoldModel3D>`.

- The general closure (D20): `src/core/solve.ts`, Newton on the loop constraint of every interior
  vertex (the product of the rotations about its creases is the identity), with an exact Jacobian,
  a warm start, a 64-iteration cap and a 1e-10 residual; `vertexLoops`, `loopResidual`,
  `loopsResidual`, `touchedLoops`, `closeLoops`, `closeFold`, `SOLVER`. On the waterbomb and the
  preliminary it lands on the bisection's angles, which those bases keep.
- `Step.solve` and `Step.relax`: a model's step names the creases the solver finds (the rest
  driven by its schedule) and the creases it may open and bring back (D21's relaxed set); both
  round-trip through FOLD as `frame_orkami:solve` and `frame_orkami:relax`. A solved step carries
  its `closure` (`StepClosure`: driven, unknowns, relaxed and the tabled path).
- Folding through layers (D22): `src/core/through.ts`, `throughFold` (a line in a keyframe's flat
  image, one crease per layer it crosses, the model rebuilt with its earlier steps unchanged),
  `keyImage`, `splitPattern`, `carrySteps`, `beyond`, `chord`, `lineThrough`, `sideOf`.
- The moves (doc 11): `src/core/moves.ts`, `reverseFold` (inside and outside), `squashFold`,
  `petalFold`, `rabbitEar` and the plain `flatFold`, each writing one step on a flap a model holds
  folded and refusing, by name, a flap that is pinned, a line that misses it or a slant the paper
  cannot make; `flaps(model, k)` lists a keyframe's flaps and the side each is free on.
- `Step.via`, a waypoint the step passes (D21 as doc 11 confirms it): the reverse fold its flat
  vertex, the squash its flap standing up; round-trips through FOLD as `frame_orkami:via`.
  `stepsOf(model)` gives a model's steps back as `model()` takes them.
- The playground's Moves page: pick a base, a flap and a move, then scrub it.
- The model script (D23, doc 12): `*.orkami.json`, a model written as moves on named landmarks
  with every fold line given by a Huzita-Hatori axiom (O1 to O5, O7, or an angle), validated by
  hand-written checks that refuse unknown keys and versions (`validateScript`, `ScriptError`
  naming the step). Steps: `fold` (valley or mountain, through the top, n or all layers),
  `unfold`, `reverse`, `squash`, `petal`, `rabbitEar`, `turnOver`, `rotate`, `collapse` (the
  preliminary, waterbomb and kite bases), each with a caption, and `duration`, `hold`, `marks`.
  `compile(script, size)` gives the model; `playModel`, `captionAt`, `stepPlaying` and `viewAt`
  play it both ways with its captions; `resolvePoint` and `resolveAxiom` for tools.
- `models/preliminary-kite.orkami.json`, the first script, shipped as
  `orkami/models/*.orkami.json`; it compiles to doc 09's `preliminaryKite`, point for point.
- `Step.caption`, `Step.hold` and `Step.view` (view steps move no crease); in FOLD the caption is
  the step frame's `frame_title`, with `frame_orkami:name`, `frame_orkami:hold` and
  `frame_orkami:view`.
- `flatFold` folds on a crease made before when its line runs along the selected layers' creases.
- The playground's Script page: load or edit a script, its steps and captions, the compiler's
  errors in place, scrub and play both ways.
- The traditional crane (doc 13): `models/crane.orkami.json`, 25 steps from the square through
  the bird base, narrowing, neck, tail and head reverse folds to the wings, compiled into
  `models.crane(size)` (`craneScript` beside it); every step ends flat-folded, every sampled frame
  is rigid, joined and free of faces passing through faces, and its creases are the study's.
  Its FOLD export is `docs/models/crane.fold` (`npm run models:fold`), its pattern and steps
  `docs/models/crane.md`. WebGL only.
- `spineFlap`: the flap a reverse fold acts on when none of `flaps()` holds it (a neck reversed
  out of a body); a script's reverse step falls back to it. `Step.lead`, creases the solver's
  predictor moves first, to pick a branch at a singular start (FOLD's `frame_orkami:lead`).
- `CSS_MODEL_BUDGET` and `cssModelRefusal`: the CSS driver refuses a model past 48 faces or 16
  layers by name (the crane), the WebGL driver draws it.
- A script's marks are kept on the model (`extra['orkami:script'].marks`).
- The playground's Models page: the crane (WebGL), each step's caption, fold up and unfold
  buttons, the view steps turning the stage; `#models?model=crane` opens it.
- The library (doc 14, `docs/library.md`): ten traditional models as scripts in `models/`, the
  flat tulip, the cup, the dog, cat and fox faces, the cicada, the swan, the samurai helmet, the
  flapping bird and the crane, each checked by one table-driven suite (`test/library.test.ts`):
  compiles, plays flat to finished to flat, every sampled frame rigid and joined with no faces
  passing through each other, every step end flat-folded. A script's `library` entry (kind,
  base, moves, steps, difficulty, traditional or the designer's permission, references by URL);
  `library()`, `libraryModel`, `catalogueEntry`, `movesOf`, `difficultyOf`, `difficultyScore`.
  `npm run models` writes `models/index.json`, the core's copy of the scripts
  (`src/core/models/library-data.ts`) and a still of each model (`modelStill`, an SVG with no
  DOM, in `docs/img/library/`). `models` holds every library model by name, so
  `<FoldModel model="swan">` works. The fish, the frog and the lily are left for later with the
  engine's reasons (the root face never moves).
- The playground's Library page (`#library`): every model's still, filtered by kind and base,
  opening on the Models page folding it up from the square; each links to its script.
- `CONTRIBUTING.md`: adding a model, and the rights rule.

### Changed

- The crane's script starts white side up (`paper.front: white`), so the finished crane shows its
  colour outside, as the engine's preliminary collapse folds it; its first caption says so.
- `playModel(...).frame(duration)` lands exactly on `to` (it could stop a rounding short).

- `model()` accepts any step the solver closes: a step whose interpolated angles would tear the
  sheet is solved over its loops (several interior vertices at once: the petal fold, a Miura
  sheet), and when it has no rigid path on its own creases, over relaxed sets widened up the hinge
  chains toward the root. The "a tree or a D10 base" restriction is gone; a step nothing closes
  throws "does not close at vertex (x, y)", naming the step. Steps the interpolation closes play
  exactly as before.
- A model's layer order counts a pair as moved together only when its relative placement holds
  along the step, not just at its two ends, and reads a landing side further back when the paper
  is still too close to tell at 2 percent before the end. A frame Newton does not close in 64
  iterations is tried again with a cap sixteen times higher. D10's bisection counts only the
  driven creases off flat when it picks the closed or the flat end.
- The moves fold real sequences (doc 13): a petal fold folds on kite creases made and unfolded
  before and may have the root's side as its mirror (the back of a preliminary base); a reverse
  fold acts on the folded part of a flap's hinge (a bird base's leg), reverses every spine crease
  over its tip, and on a spine that carries an earlier reverse fold passes that fold's waypoint;
  it is driven by whichever of its new creases plays. `flaps()` lists only flaps hanging on a
  folded hinge. `model()` tries each solver set again with the closing creases the step does not
  name held. `flatFoldable` skips a vertex no folded crease reaches.
- The playground's Script page turns the view over about the page's vertical and rotates it
  counterclockwise as seen, as the script reference says (it rotated clockwise, about the
  paper's own axis).

### Fixed

- `mountModel` and `<FoldModel>` on the CSS driver: no hairlines across the flat sheet. Faces that
  meet where the paper has no crease yet overlap by 1 px, so a printed picture lands whole.

## [0.2.0] - 2026-11-10

### Added

- Models folded in steps (D19): `model(pattern, steps)` in `src/core/model.ts` holds one crease
  pattern and a list of steps, each naming the creases it moves and their target angles, every
  other crease holding; `modelPose(m, s)` with s from 0 (the flat sheet) to `steps.length` (the
  finished model), each step starting where the last stopped, read backwards to unfold. Each
  keyframe has a layer order read from the paper (`modelStack`), `keyFold` for the
  flat-foldability checks, `creasesMade`, `modelDuration` and `modelTime` for the pace.
- The first model, `models.preliminaryKite(size)`: the preliminary base and the two kite folds on
  its front flap, the crane's opening.
- `modelToFOLD` / `modelFromFOLD`: a model as a FOLD `diagrams` file, the crease pattern as the
  key frame and one inheriting `foldedForm` frame per step end.
- `mountModel(el, model)` in the CSS driver, `buildModel` and `stage.model(model)` in the WebGL
  driver: `set(s)` and `play(from, to, duration?)` at the steps' own pace, the layer order swapping
  half way through a step; `<FoldModel :model :step>` in the Vue adapter.
- The playground's Models page: a step scrubber, the step list, a slow toggle, the crease pattern
  made so far and every crease's angle and layer step.
- Printed faces (D17): `print: { image, fit?, position? }` on the CSS driver's `mount` and the
  WebGL driver's `buildFold` prints a picture across every front in sheet coordinates, so it is
  folded inside the paper and the faces join into the whole picture when flat; the backs stay the
  sheet. The CSS driver also prints `'content'` (a hidden clone of the element on up to 12
  faces); `'landed'` stays the default. The placement is the core's: `printRect`, `facePrint`,
  `printUv`, `printPolygon` in `src/core/print.ts`.
- `Handle.ready` and `FoldHandle.ready` resolve once the picture is decoded; the Vue adapter waits
  for it before opening.
- A still mount: `still: true` on `mount` mounts flat and landed with no transition and builds no
  flap until it folds; `v-unfold`, `<Unfold>` and `<Unfold3D>` take `still` (and `print`).
- The playground's Folds page has a print switch (landed, image, content) and a still toggle over
  a bundled sample picture; the Page page prints it on its tall columns.
- A fold that loops (D18): `loop(steps, { hold, gap })` in `src/core/loop.ts` plays real folds
  on one sheet in turn, each folding in (its unfold backwards), holding at closed, unfolding and
  resting flat, so the steps meet at flat; `at(ms)` gives the step and its t, `nextFlat(ms)` where
  a stop lands. `loopSteps(size)` builds the default steps from the square bases (`LOOP_BASES`:
  waterbomb, preliminary, blintz); `LOOP_HOLD` 240 ms, `LOOP_GAP` 160 ms.
- `mountLoop(el, loop, options)` in the CSS driver plays a loop on `requestAnimationFrame` with
  `set(t)`, swapping the mounted step's flaps at flat; `stop()` lets the playing step land flat
  and resolves there.
- `stage.loop(loop, options)` in the WebGL driver does the same, rebuilding the groups at each
  flat swap, with the same `stop()` contract.
- `<FoldLoader>` in the Vue adapter: a square of paper looping until `ready`, then landing flat
  and emitting `done`; `role="status"`, client only, never flashes (`minMs`), renders nothing when
  ready early (`skipWithin`), the flat square still under reduced motion. Its timing is the pure
  `loaderPlan(readyAt, now, opts)`.
- The playground has a Loader page: the default loop, a step picker, a `hold` slider, a ready
  button that shows the stop landing flat, and the slow toggle.
- The study's section 5 (loops: paper folding itself) and decision D18 (a loop is a sequence of
  real folds that meet at flat; stop lands flat).

### Fixed

- `dihedral` (the measured angle of a crease left out of the hinge tree) had the wrong sign when
  the crease's parent face had turned over; it now uses the hinge axis as the parent carries it.

## [0.1.2] - 2026-11-05

### Fixed

- A lifted block with no background of its own no longer keeps the sheet paint once it has
  landed: the paint was measured where the block lay when it mounted, so a page that moved after
  (fonts, images) showed it as a patch of misplaced sheet. It now drops `.ori-paper` at the
  landing and the page's own sheet shows through.
- `<Unfold3D>` draws at the canvas's rendered size, so a box scaled up by a transform no longer
  shows a blurred, blocky canvas.
- `wordSvg` writes a tone that is not a hex in the stop's `style` instead of its `stop-color`
  attribute, where browsers ignore a `var()`.

### Added

- Tones may be any CSS color in every driver: `resolveStyle`, `resolvePalette` and `cssColor`
  in `orkami/three` turn them into the colors they compute to at an element, `parseColor` reads
  `color(srgb ...)`, and `<Unfold3D>` resolves its style and palette at its box on each play. A
  host can give its tones as its own tokens (`var(--brand)`, `color-mix()`) and have a theme or
  a palette recolor the word in every driver.

## [0.1.1] - 2026-11-05

### Fixed

- The `waterbomb` and `preliminary` bases no longer sink below the page as they open. Their
  assignments were the ones seen from below, so every layer but the root turned under the sheet:
  the CSS driver's ground painted over them (one triangle showed) and WebGL drew a dish sunk into
  the page. They are now modelled from the side that faces the visitor, rising toward them as one
  coupled motion; the closed pose takes the folded end of the closure, so the closed base stacks
  as `stackOrder` says.
- The CSS driver no longer draws a hole where a face stays in the sheet beside the root (the
  waterbomb's T2, the preliminary's Tl): such a face gets no ground to fight its flap for depth.
- The CSS driver's cast shadows no longer run ahead of the paper on the transition drive: the
  clock that paints them now starts with the flaps' transitions (the browser's next style pass,
  which on a fresh mount can come 100 ms or more after `open()`), not with the call.

### Changed

- Shadows are contact hardening in both drivers (D15): sharp and dark where a flap meets the sheet,
  softer and paler with the gap, by the new `penumbra()`. WebGL uses percentage-closer soft
  shadows on a plain depth map in place of VSM's one radius per frame; the CSS driver casts each
  flap along the light onto its parent's plane, meeting its crease, with a contact layer and a
  penumbra layer masked along the flap. Before, a lifted flap's shadow was as soft and faint at its
  crease as at its tip.
- The accordion opens as a pleat: all creases at once, the inner ones at twice the first, so it
  stands up on its first crease and fans out along the table instead of swinging each opened run
  through the air.
- The blintz and the kite open their flaps together; `sequence(...)` still gives a hand's order.
- The wordmark unfolds from packets that lie in each letter's own place: every glyph is rooted in
  its middle facet (the M folded in half on its centre crease, the S and the C folded in onto their
  middles, the H's stems over its bar) and opens its flaps one after the other, the top of the
  packet first (`Glyph.order`), each starting most of the way into the one before (`OVERLAP`,
  `wordFold`'s `overlap`). Before, the whole folded packet swung through the air on each crease
  with the next flaps still opening on it, and pieces of the C and the H flew out of their letters.
  `step` still gives the seed's fixed 60 ms step. The resting lockup is unchanged.
- `shadowSoftness(height)` is now `penumbra(height).sigma`.

### Added

- `Entry.follow` (a crease coupled to another), `foldedAt` and `transitionable` in the schedule;
  FOLD carries a follow as `edges_orkami:follow`.
- `penumbra()` in the core; `castShadow()` in the CSS driver; `contactUniforms`,
  `contactMaterial` and `contactChunk` in the WebGL driver.
- `Face.seam`, `seamOf()` and `shadeSeams()`: the crease a shade face's gradient and hairline
  colour come from when it is not the one the face hangs on (FOLD `faces_orkami:seam`).
- `stackOrder` stacks overlapping siblings folded onto the same side, the later over the whole of
  the earlier (D12).
- `Style.shadows.on` (default true) turns shadows off in every driver: the CSS driver makes no
  shadow layers and paints none per frame, the WebGL stage has no shadow map and no floor, and
  `wordSvg` (and `<Word>`) drops the resting pair unless `shadow` is given. The playground's Word
  page has a shadows toggle.

## [0.1.0] - 2026-11-02

The first release: the engine, two drivers, the Vue adapter and the playground.

### Added

- The core (`orkami`): the fold model (faces, creases with mountain and valley assignment, a hinge
  tree rooted on the face that stays put), per-crease schedules over a global `t` (`together`,
  `sequence`, `stepwise`, `timed`), the pose at any `t` with the single-vertex closure for the two
  bases, the layer order of a closed fold, one Lambert light, a themable style, FOLD 1.2 import and
  export, and the Maekawa and Kawasaki checks. No runtime dependency, no DOM.
- Nine named folds: `book`, `lift`, `cupboard`, `accordion`, `blintz`, `diagonal`, `kite`,
  `waterbomb`, `preliminary`, each with the rectangles it suits.
- The glyphs: the wordmark's letters as folds (`wordFold`, `layout`, `wordSvg`).
- The CSS driver (`orkami/css`, `orkami/orkami.css`): two-sided clipped flaps on a registered
  `<angle>`, the sheet paint that makes a folded block read as the page's own paper, per-frame
  shadows, a CSS-transition drive and a frame drive; a word mounts with every letter facet as a flap.
- The WebGL driver (`orkami/three`): the same fold as lit facets in three.js, one directional light,
  a soft shadow floor, a camera at the CSS driver's perspective.
- The Vue adapter (`orkami/vue`): `v-unfold`, `<Unfold>`, `<Unfold3D>`, `<Word>`, `<Mark>`,
  `useFold()`.
- The playground (`npm run play`): Folds, Sequence, Page, Word and Look pages.
- The study (`docs/study/`), the vocabulary and decisions D1 to D16 (`docs/design/`), and the API
  reference (`docs/api/`).

[Unreleased]: https://github.com/maslach-llc/orkami/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/maslach-llc/orkami/compare/v0.1.2...v0.2.0
[0.1.2]: https://github.com/maslach-llc/orkami/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/maslach-llc/orkami/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/maslach-llc/orkami/releases/tag/v0.1.0
