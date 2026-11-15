# API: the core

`import { ... } from 'orkami'`: everything under `src/core/` and the glyphs under `src/glyphs/`.
Pure TypeScript, no DOM, no dependency. Coordinates are page coordinates: x right, y down, origin
at the sheet's top left, z toward the visitor; angles in radians, valley positive (FOLD's sign).
The model is fixed by `docs/design/01-decisions.md` (D1 to D23) and the study in `docs/study/`.
One line per export; the file each lives in is the heading.

## affine.ts: plane maps

- `Pt`: `[x, y]`.
- `Affine`: `[a, b, c, d, e, f]` in CSS `matrix()` order; `IDENTITY`.
- `compose(p, q)`: p after q. `apply(m, pt)`. `toCss(m)`: the `matrix()` string.
- `reflect(h, u)`: reflection across the line through `h` along unit `u`: where a flap's content lands folded flat over that crease.
- `invert(m)`: the inverse map (`compose(m, invert(m))` is the identity); throws on a map that collapses the plane.
- `direction(a, b)`: unit direction from a to b.

## space.ts: space geometry

- `Vec3`, `Mat4` (16 numbers, column major: `matrix3d()` and `Matrix4.fromArray()` take it as is); `IDENTITY4`.
- `vec`, `add`, `sub`, `scale`, `dot`, `cross3`, `length`, `normalize`.
- `multiply(a, b)`: a after b. `transform(m, v)` a point; `transformDir(m, v)` a direction.
- `rotation(point, axis, angle)`: the rotation about the line through `point` along `axis`.
- `invertRigid(m)`: the inverse of a rotation and a translation.
- `isIdentity(m, eps)`.

## fold.ts: the model

- `Sheet`: `{ width, height, cut? }`; `cut` says the faces need not tile the box (a glyph's strip).
- `Face`: `{ id, pts, slot?, page?, seam? }`; `slot` is the print tone class (`'lit' | 'lit2' | 'shade' | 'shade2'`); `page` marks a lift's root, the host's page outside the box; `seam` names the crease a shade face's gradient falls from when not the one it hangs on (on an edge of the face; FOLD `faces_orkami:seam`). `seamOf(fold, faceId)` gives that crease (the seam, else the face's hinge, else null); `shadeSeams(fold)` the creases drawn `onShade`.
- `Crease`: `{ id, a, b, assignment: 'M' | 'V' | 'F', parent, child, closed, closing? }`; `closed` is the angle magnitude the child sits at when fully folded (`Math.PI` for a flap lying flat over, `0` for F); the assignment gives the sign; `closing` marks a crease left out of the hinge tree (D3).
- `Closure`: `{ vertex, closing, solved, across }`: an interior vertex's loop: the closing crease, the creases whose shared magnitude is solved so it closes, and the unit direction in the sheet the gap is measured along (the mirror plane's normal) (D10).
- `Fold`: `{ name?, sheet, faces, creases, root, schedule?, closures?, suits?, extra? }`; `suits` from D7's table; `extra` holds FOLD keys the engine does not read.
- `validate(fold)`: the problems, as strings; empty when sound: unique ids, the non-closing creases a tree rooted at `root` reaching every face, every crease on an edge both its faces share (a crease hinged on a `page` face need only lie inside or on it, D13), faces inside the sheet, never overlapping, tiling it unless `cut`, F creases closing at 0, closing creases backed by a closure.
- `assertValid(fold)`: `validate`, throwing on the first problem; returns the fold.
- `sign(assignment)`: +1 valley, -1 mountain, 0 flat. `face(fold, id)`, `crease(fold, id)`, `treeCreases(fold)`, `tolerance(fold)`.
- Polygon helpers: `area` (signed), `centroid`, `cross` (2D), `onSegment`, `onEdge`, `onOrInside` (a segment inside a polygon or on its outline), `convex`, `inside`, `overlaps`.

## tree.ts: the hinge tree

- `hingeTree(fold)`: `{ order, parent, hinge, children, chain }`: faces parent first from the root, each face's parent and hinge crease, the creases hinged on each face, and the root-first chain of creases to each face. A driver nests transforms down `order` or composes `chain`.
- `flap(fold, creaseId)`: the child face and everything hinged beyond it.
- `reach(fold, creaseId)`: the flap's farthest point from the crease line, in sheet units. Sets the duration (D4) and the shadow's height (D5).

## stack.ts: the flat-state stacking (D12)

- `stackOrder(fold)`: `{ layer, up, step }`: each face's integer layer in the closed state (root 0, positive toward the visitor; a pleat's panels 0, 1, 2, ...), which way each face's front faces when closed (`up`, +1 like the root, -1 face down), and each tree crease's step in its parent's frame (+1 over for a valley closing at pi, -1 under for a mountain, 0 for a crease that does not close flat; past an earlier sibling's whole flap where the child, folded, overlaps it on the same side). The same rule `toFOLD` writes as `faceOrders`, composed down the tree; the CSS driver separates coplanar faces by `layer` so they never fight for the same pixels.

## schedule.ts: time

- `Ease`: `(x) => y` on [0, 1]. `cubicBezier(x1, y1, x2, y2)`: a CSS timing function solved numerically. `paper`: `cubic-bezier(.22, .75, .25, 1)`, the one easing for all paper (D4).
- `Entry`: `{ start, duration, ease?, follow? }` in units of t; `follow: { crease, ratio }` couples the crease to another (its folded fraction is `ratio` times the other's, capped at 1; start, duration and ease are then not read; no chains), the pleat's motion (D4). `Schedule`: `{ creases: Record<CreaseId, Entry>, total }` with `total` the whole motion's length in milliseconds at the default pace (D11).
- `BASE` 640 ms, `REACH` 240 px, `STEP` 60 ms. `creaseDuration(reach, base)`: `base * clamp(sqrt(reach / 240), .6, 1.6)` ms.
- `together(fold)`: every crease from 0, Origami Simulator's slider; the only schedule a coupled base takes.
- `sequence(fold, order, { step, base })`: the creases in `order` (the unfold order: outermost flap first) start `step` ms apart and overlap: a hand's gesture; over sibling flaps, the seed's stagger.
- `stepwise(fold, order, { gap, base })`: each crease starts when the one before has finished plus `gap` ms: a list read one step at a time.
- `timed(fold, starts, { base })`: each crease starting at its given ms (unlisted ones at 0), running for its reach's duration: the builder the three above are cases of, for a choreography of its own (the word fold's letters).
- `progress(entry, t)`: the eased progress. `foldedAt(schedule, creaseId, t)`: the folded fraction, 1 closed, 0 flat, a follower's from its leader. `angleAt(fold, creaseId, schedule, t)`: `sign * closed * foldedAt(...)`.
- `transitionable(schedule)`: whether every crease keeps its own time on the one easing (no follow, no custom ease), so the CSS driver may play it on per-flap transitions.

## pose.ts: the pose at t

- `pose(fold, t, schedule?)`: `{ t, faces, angles }`; per face a `FacePose` `{ id, matrix, chain, pts, normal }`: the rigid transform (`Mat4`), the hinges from the root down as `Hinge3` `{ axisPoint, axisDir, angle }` in the parent's flat frame, the posed vertices and the unit normal (`(0, 0, 1)` flat). Closures are solved first (D10). `t = 1` is the identity for every face; `t = 0` the closed state.
- `closedPose(fold)`: `pose(fold, 0)`.
- `poseAngles(fold, angles)`: the pose for explicit signed angles by crease id (closing creases' angles are measured, not taken).
- `hingeAxis(fold, crease)`: the crease's axis through `a`, oriented so a positive angle lifts the child toward the visitor.
- `dihedral(fold, crease, faces)`: the signed angle between a crease's two faces in a pose, about the hinge axis as the parent carries it (right when the parent has turned over).
- `solveClosure(fold, closure, angles, tree?)`: solves a closure's shared magnitude in `angles` by bisection (D10); a closure with no solved crease is left alone (a model's loop its steps close, D19). Where both ends of the bisection close, it takes the closed one when the driven creases at its vertex that are off flat are more than half folded on average (a model's later creases there, flat while the base folds, do not count).
- `flatBack(fold, creaseId)`: the `Affine` that says where the child's content lands folded flat over that crease, composed down the tree: the CSS driver paints the back with the sheet under this map (02, cue 2).

## solve.ts: the general closure (D20)

- `VertexLoop`: `{ vertex, rays }`, an interior vertex and its creases as `LoopRay` `{ crease, dir }` in counterclockwise order of direction (radians in the sheet); a crease that runs through the vertex leaves it twice. `vertexLoops(fold)`: every interior vertex's loop (page faces and their hinges left out), cached per fold object.
- `loopResidual(loop, angles)`: the nine entries of the product of the rotations about the loop's creases, by their signed angles, minus the identity. `loopsResidual(loops, angles)`: `{ residual, vertex }`, the largest entry and where.
- `touchedLoops(loops, creases)`: the loops with a ray on one of the creases.
- `closeLoops(loops, angles, unknowns, options?)`: Newton (Gauss-Newton with Levenberg damping, an exact Jacobian, the normal equations summed loop by loop, Cholesky) on the `unknowns`' angles in `angles`, in place, from the values they hold; every other crease held; angles kept in [-pi, pi]. `options`: `{ iterations?, tolerance? }`, defaults `SOLVER` (64 iterations, residual 1e-10). Returns `SolveResult` `{ ok, iterations, residual, vertex }`; on failure the angles are the solver's best, to report, not to pose.
- `closeFold(fold, angles, unknowns, options?)`: `closeLoops` over the fold's loops the unknowns touch: the general form of `solveClosure`, which lands on the same angles on the waterbomb and the preliminary (`test/solve.test.ts`).

## model.ts: a model folded in steps (D19)

- `Step`: `{ name, moves, schedule?, duration?, solve?, relax?, via?, caption?, hold?, view? }`: the creases the step moves, each to its signed target angle (radians, valley positive, in [-pi, pi]); every other crease holds. `schedule` gives a driven crease its `{ start, duration }` as fractions of the step (all over the whole step by default, on `paper`); `duration` the step's ms at the default pace (default: `creaseDuration` of the farthest flap it moves). `solve`: tree creases the general solver finds the angles of (D20), the rest of `moves` driven; a solved crease named in `moves` must land on its target, one not named ends where the paper puts it (its pattern assignment and `closed` say which way it heads). `relax`: tree creases the step may open on its way and must bring back to their start angle (D21). Neither may name a closing crease (the solver closes those itself) or carry a schedule. `via`: a `Waypoint` the step passes, `{ moves, at?, solve?, relax? }`: the creases it names at their angles there (every other crease holds), `at` the fraction of the step it falls at (half way by default, in (0, 1)), `solve` and `relax` the first part's (the step's own are the second part's). The step plays start to waypoint over `[0, at]`, then waypoint to end, each part eased and played as a step of its own (interpolated, else the general solver); a crease the waypoint names and the step's `moves` do not ends where the waypoint left it. A step with a waypoint takes no `schedule`. The reverse fold passes its flat vertex this way, the squash its flap standing up (D21 as doc 11 confirms it). `caption`: what the step does in plain words, shown beside the paper (a script step's, D23); `hold`: ms playback rests at its end (`playModel`); `view`: a view step's `StepView` `{ turnOver?, rotate? }`, the visitor's view turning over or around while no crease moves (`model()` refuses a view step with moves or a waypoint). `throughFold`'s `carrySteps` keeps all three. `ModelStep`: a step with its duration resolved and, when the general solver plays it, its `closure`; with a waypoint, its `parts` `{ at, first, second }`, each a `StepPart` `{ step, from }` (the part as a step, with its own closure, and the angles it starts from).
- `StepClosure`: `{ driven, unknowns, relaxed, table }`: the creases the schedule drives, the ones Newton solves (dependent, relaxed and closing creases at the loops the step touches), the relaxed ones, and the unknowns' angles at 65 even progresses (the warm start of every frame).
- `Model`: a `Fold` (the one crease pattern, every crease the model makes) plus `steps`, `keys` (every crease's signed angle at each keyframe: 0 the flat sheet, k the end of step k) and `stacks` (the `ModelStack` at each keyframe).
- `model(pattern, steps)`: builds and checks a model: the pattern is sound; every step's creases exist and its targets are in range. Each step is played the first way that closes: (1) a step with neither `solve` nor `relax` whose interpolated angles keep the faces joined at every crease left out of the tree at sampled progress (a tree, a loop its targets close, or a D10 base it drives, solved by bisection) is played as interpolated; (2) otherwise the general solver (D20): the dependent creases are `solve`, else every moved tree crease at the loops the step touches but the one that travels farthest (one per group of loops joined by moving creases; the first named wins a tie), and every closing crease at those loops is solved too; the path is tabled frame by frame from the step's start, each warm-started from the last and carried toward the targets, a frame that moves a crease more than 0.1 rad taken again in 8 substeps; (3) if that does not close or does not reach the step's end, the same over D21's relaxed sets, `relax` and then the creases up the hinge chains of the faces the step moves, one hinge further toward the root at a time. A step none of these closes throws, naming the step and the vertex ("does not close at vertex (x, y) at p of the step ... no relaxed set ... gives it a rigid path"). A D10 base step that tears (something else moved with the base) throws "tears the sheet". A left-out crease a step names lands at its target.
- A step's path from the flat sheet is chosen at a singular point (the flat and flat-folded states have several branches), so a step must name enough creases to pick one: a Miura sheet drives a crease in every zigzag column, since a column left flat while the rows fold straight through it closes too; the petal fold drives the petal line, since driving a kite crease takes the kite branch.
- `modelPose(m, s)`: the `Pose` at s in `[0, steps.length]`: the step is `ceil(s) - 1`, its progress the fraction; the tree angles interpolate from the last keyframe to the step's targets on its schedule, a solved step's unknowns by Newton from its table. `s = 0` flat; a keyframe is the steps' accumulated angles; continuous at every boundary. Reversed s is the unfold. `modelAngles(m, s)`: the angles alone (tree creases, solved closures, and a solved step's closing creases). `stepAt(m, s)`: `{ step, x }`.
- `ModelStack`: a `StackOrder` (`layer`, `up`, `step`, as D12) plus `over`, the overlapping pairs, first over second. Read from the paper per keyframe: held apart by height, at rest by the previous keyframe's order for a pair that moved together (inverted if it turned over; together means the same relative placement at the step's start, at a quarter, a half and three quarters of it and at its end: a pair folded a half turn either way has one placement at both ends, and only the way there tells, as a reverse fold's tip shows), else by the side one landed from (read 2 percent of a step before the end, further back, to 35 percent, when the paper is still too close to tell). `modelStack(m, s)`: the stack of `keyAt(m, s)`, the nearer keyframe, so a driver swaps orders half way through a step.
- `keyFold(m, k)`: keyframe k as a `Fold`, each crease's assignment from its angle there (F at 0), for `flatFoldable`. `creasesMade(m, k)`: the creases folded at some keyframe up to k (a crease exists from the step that makes it). `jointGap(fold, pose)`: the worst distance between where a crease's two faces put its ends, and which crease.
- `stepsOf(m)`: a model's steps as `model()` takes them (what each says, durations kept, without its resolved `closure` or `parts`), for building a model with a step added.
- Newton's cap is raised sixteen fold for a frame it does not close in the usual 64 iterations (near a flat end the Jacobian loses rank and Newton slows), at build and at play.
- `modelDuration(m, from?, to?)`: ms between two s values at the steps' pace. `modelTime(m, from, to, ms)`: s after `ms` of play from `from` toward `to`, each step at its own duration.

## through.ts: folding through layers (D22)

- `ImageLine`: `{ point, dir }`, a line in a keyframe's flat image (`dir` unit). `lineThrough(a, b)`. `sideOf(line, p)`: the signed distance of p from it (positive on the left of `dir`, page coordinates).
- `FaceImage`: `{ map, up, layer, pts }`: where a face lies in a flat image: its isometry from the sheet (an `Affine`), which way it faces (+1 its front toward the visitor), its layer and its outline there. `keyImage(m, k)`: every face's at keyframe k; throws "keyframe k is not flat-folded" when a face stands out of the plane.
- `chord(pts, line, tol)`: the segment a line cuts across a convex polygon, null when it misses or only touches.
- `Cut`: `{ face, segments, keep?, assignment? }`: new creases for one face in sheet coordinates, each ending on the face's outline or on another of its segments; `keep` a point inside the piece that keeps the face's id. `splitPattern(fold, cuts, tag)` -> `SplitResult` `{ pattern, pieces, creases, split }`: each cut face split into the faces of the planar graph its segments make with its outline (convex, or it throws), every crease cut where a piece's corner falls on it (the cut points inserted in the neighbouring faces too, so the mesh stays conforming), the hinge tree rebuilt over the pieces (Prim from the root: the old tree's creases first, then the new creases, then the old tree's other pieces, the old closing creases last), and a closure for every crease left out of it (the old closures on their pieces at their vertex; a measured one, with no solved crease, for the rest). Ids: a cut face keeps its id for the piece holding `keep` (else its old hinge, else the largest), the others are `<face>.<tag>`; new creases `<tag>.<face>`; a cut crease keeps its id for the piece joining the kept pieces, the others are `<crease>.<tag>` (`.2` and on for a second). Throws, naming the face, on a segment leaving the face, one ending inside it without meeting another, or a piece with no area.
- `carrySteps(m, split)`: the model's steps on the split pattern: a crease a step names names all its pieces (in `moves` and a waypoint's), a solved, relaxed or scheduled crease its pieces in the tree; durations kept, so every earlier step plays as before.
- `ThroughOptions`: `{ faces?, side?, tag?, check? }`. `ThroughResult`: `{ model, creases, pieces, moving, split, line }`.
- `throughFold(m, atStep, line, assignment, options?)`: the fold line in keyframe `atStep`'s flat image mapped back through every layer it crosses (`faces`; by default every face the line crosses, with every face joined to them beyond it) to a chord in each, which becomes a crease: one per layer, all coincident in the image. `side` is a point on the side that moves (default: the root's centroid mirrored in the line). `assignment` is the fold as the visitor sees it, `'V'` the moving side turning toward the visitor and `'M'` away, each layer's crease that through its own facing (a layer showing its back gets the opposite), or a `Record<FaceId, 'V' | 'M'>` per layer. Returns the extended model (the same steps, the new creases flat in all of them), each layer's new crease (`creases`, keyed by its id before the cut), its `pieces` `{ stay, moving }`, every face on the moving side joined to the layers (`moving`, what a flat fold on the line turns) and the crease `split`. With `check` (the default) a selection that leaves out a face joined beyond the line to a moving one throws "the fold would tear the sheet: face X is joined beyond the line ..."; a line crossing none of the layers throws, and so does one that would move the root whole.
- `beyond(m, k, line, side, seeds?)`: what a line cuts off at keyframe k from `seeds`: the faces it crosses (with their chords) and every face part on `side` joined to them by a crease that does not lie on the line.

## moves.ts: the moves (study 01 3.11, D21, D22)

Each move takes a model and a keyframe `atStep`, writes one `Step` and returns a `MoveResult` `{ step, model, creases }`: the step, the model extended with its creases and the step inserted at `atStep` (built by `model()`, so a move the paper cannot make throws "the paper has no rigid path for it" with `model()`'s reason), and the creases it made. The end angles are read from where every part of the paper ends in the flat image (each part a half turn about its crease, toward the visitor or away), so every end is flat-folded; the step drives one crease (or a pair) and the general solver (D20) finds the rest, the drivers tried in turn until one plays. Every move names what is wrong with its input. Each move's crease pattern, fold and unfold order are drawn in `src/core/moves.ts`'s header; the K-sketches named are study 04's, section 6.

- `Flap`: `{ id, faces, hinges, line, ends, free: { front, back } }`: faces hinged to the rest of the model by creases on one line of the image, at least one of them folded; `id` its faces joined by `+`, the top layer first; `free.front` whether nothing outside it lies over it (it can turn toward the visitor), `free.back` under it. `flaps(m, atStep)`: every flap of a flat keyframe, for every image line holding a folded crease. `FlapRef`: a flap, its id or its faces. A move on a flap free on neither side throws "flap X is pinned at keyframe k: face Y lies over it ...".
- `flatFold(m, atStep, line, { side?, faces?, sense = 'V', tag?, name? })`: a valley (or mountain) fold through layers on an image line, the moving side a half turn about it: a kite fold, a model folded in half. The fold every move is made of. Given `faces` and `side` and a line that crosses none of them (it runs along their creases: a crease made by a fold and unfold), it folds the faces on the moving side on those creases, making none (`creases` empty).
- `reverseFold(m, atStep, flap, line, { inside = true, tip?, tag? })`: inside or outside reverse fold (K11, K12). `flap` is folded on its spine (every hinge at a half turn, else "is not folded on its spine"); `line` crosses the spine between its ends (else "does not cross ... spine"), at a slant (else "spine square"), and cuts off the tip (by default the smaller part) through the flap and every layer joined to it there. The spine reverses over the tip, each layer gets the line's segment, the flap's tip turns toward its partner (inside) or away (outside) and the partner's the other way, so the tip ends between the halves (inside) or around them (outside). The step passes its flat vertex (`via`: the spine's parts at 0, the new creases still flat): the spine-folded and the reversed branches of the degree-4 vertex meet only there, and D21's widening alone finds no path (tested). The reversed branch keeps the tip inside when the line meets the spine at an acute angle on the tip's side (the neck, the head) and outside when the angle is obtuse; the other pairing has no rigid path through the flat vertex and is refused ("an inside reverse fold needs under 90 and an outside one over 90").
- `squashFold(m, atStep, flap, { tag? })`: squash fold. `flap` is two layers folded on a spine that meets its hinge line at a point O (else "has one layer", "has n layers", "runs parallel"). Each layer gets the bisector of the angle between hinge and spine at O; the flap stands up on its hinge (the waypoint: both hinges a quarter turn), then the top layer opens across the hinge like a page and the spine presses flat onto the hinge line, each layer's part beyond the bisector folding over the rest of it: symmetric about the hinge line, driven by the two new creases together (one parameter by symmetry; the standing flap's free closing crease leaves two degrees of freedom otherwise). Checked on the preliminary base's flaps, front and back: the squash is rigid.
- `petalFold(m, atStep, flap, line?, { tag? })`: petal fold (K6, K9). `flap` and its mirror, the flap joined to it on the same hinge line by a crease lying flat (else "has no mirror flap"), each two layers on a spine meeting the hinge at O. The point P is the hinge's far end; the kite lines run from P along the bisectors between each spine's far end and O, meeting the spines at P1 and P2; the line through those is the one the point lifts on (`line`, checked: "the line must meet the flaps' spines where the kite lines from the point do", else found). Cuts: each kite line through its flap's two layers, the line through the top layers. The point turns over on the line toward the visitor, the top layer's sides fold in on the kite lines, the under layers' sides on theirs, and the spines beyond P1 and P2 open flat: study 04's petal branch (the kite creases end alike, the line opposite the midline), one rigid motion driven by the line.
- `rabbitEar(m, atStep, triangle, { faces?, tag? })`: rabbit ear on the image triangle `[a, b, c]` through its top layer (or `faces`): the bisectors a-I, b-I and c-I to the incenter I, and I-F, F the foot of the perpendicular on b-c. Side a-c stays; a-I and c-I turn their parts over toward the visitor, so corner b lies down on a-c; the ear (the two parts on b-c) stands on I-F and lies over toward c. One vertex of degree 4, one rigid motion. Throws on a triangle with no area, a corner off its layers, or creases that do not cut the layers cleanly (each side must be the layers' own).

## models/: the models (D19)

- `preliminaryKite(size = 240)`: the square collapsed to the preliminary base (D10's coupled motion), then the kite fold on the right and the left of the front flap (each through its two layers, the flap hung as a packet). 12 faces, 14 creases, 3 steps; the crease pattern is drawn in the file's header. `preliminaryKitePattern(size)` and `preliminaryKiteSteps()` give its parts.
- `models`: `{ preliminaryKite }`, factories from the square's side; `NamedModel` their names.
- The same model is the package's first script, `models/preliminary-kite.orkami.json` (doc 12, [script.md](script.md)); `compile` of it gives this model (tested point for point). New models are written as scripts.

## loop.ts: a fold that loops (D18)

- `loop(steps, { hold?, gap? }?)`: a `Loop` over `steps`, played in order and wrapping: each step's fold-in (its schedule from t = 1 to 0, so the first crease undone is the last made), `hold` ms at closed, its unfold (t = 0 to 1), `gap` ms at flat, then the next step. Throws on no steps, a negative `hold` or `gap`, a step that fails `validate`, a step on a sheet of another width or height (a loop is one sheet), or a duration not over 0. Pure: no timers, no clock.
- `LoopStep`: `{ fold, schedule?, duration? }`; `schedule` the unfold schedule (the fold's own, else `together`), `duration` ms for each of the fold-in and the unfold (the schedule's `total` by default).
- `LoopStepResolved`: `{ fold, schedule, duration, start, length }`; `start` where the step begins on the loop's clock, `length` its `2 * duration + hold + gap`.
- `LoopAt`: `{ step, t, phase, cycle }`: the step's index, its t (1 flat, 0 closed), `LoopPhase` (`'fold-in' | 'hold' | 'unfold' | 'gap'`) and how many whole loops have played before.
- `Loop`: `steps` (resolved), `hold`, `gap`, `period` (every step's length, ms), `at(ms)` (the `LoopAt` at `ms` from the loop's start, wrapping past `period`), `nextFlat(ms)` (the first moment at or after `ms` when the sheet is flat: `ms` itself when it is, else the end of the playing step's unfold; never more than one step away: where a stop lands).
- `LOOP_HOLD` 240 ms (a pause, not a stall), `LOOP_GAP` 160 ms (a flat frame for a driver to swap steps on), `LOOP_BASES` `['waterbomb', 'preliminary', 'blintz']`, the default steps (study section 5).
- `loopSteps(size, names = LOOP_BASES)`: the named folds as `LoopStep`s on a `size` x `size` square (the bases need a square).

## light.ts: the one light

- `LIGHT`: `[-0.346, -0.538, 0.769]`, toward the light, page coordinates (D5). `AMBIENT` .35, `DIFFUSE` .85.
- `lambert(normal, light?)`: `max(0, L . N)`. `shade(normal, light?, ambient?, diffuse?)`: `k = ambient + diffuse * lambert`: 1.0035 for a flat face (the print within one 8-bit step), .35 edge-on, 1.2 facing the light; the back of a face uses `-N`.
- `faceNormal(pts, matrix?)`: the unit normal after a transform, `(0, 0, 1)` when flat whatever the winding.

## print.ts: a picture printed on the faces (D17)

- `ImagePrint`: `{ image, fit?, position? }`: a picture on the sheet's front; `image` a url, `fit` a `PrintFit` (`'cover'` by default, `'contain'`, `'fill'`), `position` `[x, y]` fractions where a picture of another shape sits (`[0.5, 0.5]`, as CSS `background-position` percentages). `isImagePrint(p)`: whether a print mode is one.
- `Rect`: `{ x, y, w, h }` in sheet px. `boundsOf(pts)`: a polygon's bounding box.
- `printRect(sheet, image?, fit?, position?)`: where a picture of `image` size (`{ width, height }`) lies on the sheet; the sheet itself without a size (not decoded yet, an SVG with none) or for `'fill'`.
- `facePrint(fold, faceId, rect?)`: a face's part of the picture for a driver drawing the face in a box of its bounds: `box`, `size` (the picture's) and `offset` (the picture's top left in the box: `rect` less the box's origin; `-box` for a picture lying on the sheet, so sheet point (0, 0) is the picture's corner). The CSS driver's `background-size` / `background-position` for each front.
- `printUv(p, rect)`: a sheet point's texture coordinate in the picture, three's convention (u right, v up from the picture's bottom); outside [0, 1] is bare paper. The WebGL driver's UVs.
- `printPolygon(fold, faceId, rect?)`: the face's part of the picture in the picture's own fractions (y down); the faces' parts tile the picture where it covers the sheet (tested on the blintz, cupboard and accordion).

## vertex.ts: flat-foldability

- `interiorVertices(fold)`: crease endpoints not on the sheet's outline (works on cut sheets).
- `maekawa(fold, v)`: `{ mountains, valleys, ok }`, ok iff `|M - V| = 2` over the non-flat creases at v.
- `kawasaki(fold, v)`: `{ sectors, odd, even, ok }`, ok iff the degree is even and the alternating sector sums are 180.
- `flatFoldable(fold)`: the problems at every interior vertex; empty for every named fold.

## style.ts: the look (D9, `docs/design/02-look.md`)

- `Tone`: `{ top, bottom }` colors; `flat(c)` the same color twice.
- `Style`: `tones`, `crease`, `grain`, `shadows`, `edges: 'sharp'`, `light`, `thin`, field for field as 02-look.md. `DEFAULT_STYLE`: the "Paper light" neutral paper with the logo's effects. `style(overrides)`: a deep merge over the default (a host passes its four slot tones). `shadows.on: false` turns every shadow off in both drivers and in `wordSvg` (a low-power page, a busy background); `grain.on` does the same for the grain.
- `StyleOverrides`: a deep partial of `Style`, what `style()` takes.
- `slotTone(style, slot?)`: the slot's Tone (`lit` for a face without one).
- `brightness(face, pose, style?)`: the Lambert factor k of the face in the pose.
- `tone(face, pose, style?)`: the print times k, per channel, as hex. At rest it is the print (within one 8-bit step). `backTone(face, pose, style?)`: the back tone times k of `-N`.
- `creaseGradient(face, crease, style?)`: `{ from, to, stops }`: from the hinge midpoint to 2.2 times the way to the centroid, stops at 0, `depth` and 1 scaled from `strength` so the seed's `.46 / .1 / .18` come back for strength .46.
- `occlusion(angle, style?)`: the per-frame darkening at a crease, `occlusion * |angle| / pi` (02, cue 8).
- `shadowAt(height, style?)`: `{ contact: { offset, blur, opacity }, ambient: { offset, blur, spread, opacity } }` by 02 cue 3: the logo's resting stack at 0, drifting, softening and fading with height; the contact layer gone by `fade` px.
- `penumbra(gap, style?)`: `{ sigma, strength }`, a cast shadow at `gap` px from what casts it (D15): the contact layer's softness at touchdown, widening by `ambient.lift.blur / 4` per px, and the fraction of its strength it keeps (`ambient.lift.opacity` lost over 300 px). Both drivers' contact-hardening shadows follow it.
- `faceHeight(fold, pose, faceId)`: the face's highest point above the sheet plane, 0 when flat or behind.
- `parseHex`, `hex`, `scaleColor`: the color arithmetic.

## fold-format.ts: FOLD import and export (D2)

- `FOLD`: the file's shape (the spec's keys plus an index signature for the rest). `FOLDClosure`: a closure as the file carries it (edge indices). `FromFOLDOptions`: `{ root? }`, a face index or id; given, it forces the breadth-first tree over `faces_orkami:parent`.
- `toFOLD(fold)`: spec 1.2, `file_creator: "orkami"`, `creasePattern` 2D frame with `vertices_coords`, `edges_vertices`, `edges_assignment` (M, V, F, B, U), `edges_foldAngle` (degrees, signed), `faces_vertices`, `faceOrders` (the closed state's parent-child stacking), one `foldedForm` child frame with the closed pose's 3D coordinates, and orkami's own data under `faces_orkami:id/parent/slot/page`, `edges_orkami:id/closing/start/duration`, `frame_orkami:total/sheet/suits/closures`. `fold.extra` is spread under it. A crease endpoint inside another face's edge is inserted as a vertex (T-junctions, the glyphs' strips).
- `fromFOLD(json, { root? })`: resolves `file_frames` inheritance, takes the first `creasePattern` frame, builds faces and creases (assignment from `edges_assignment`, else the sign of `edges_foldAngle`; `closed` from the angle, else pi), the tree from `faces_orkami:parent` or breadth first from `root` (face 0 by default), non-tree creases as closing creases, closures from the orkami key (else a solver-less closure that only reports the dihedral), the schedule and sheet from the orkami keys (else the vertices' extent). Unknown keys land in `extra`. Throws on `C`/`J` edges, an unassigned interior edge, or a 3D frame that is not a crease pattern. A `foldedForm` child frame is not read: the closed state is the angles.
- `fromFOLD(toFOLD(fold))` equals `fold` for every named fold.
- `modelToFOLD(m)`: a model as `file_classes: ["diagrams"]`: the pattern as the `creasePattern` key frame (as `toFOLD`), then one `foldedForm` 3D frame per step end, frame k's `frame_parent` k - 1 with `frame_inherit: true`, carrying that keyframe's `vertices_coords`, `edges_assignment`, `edges_foldAngle` (degrees) and `faceOrders` (from the stack's `over`), the step's caption as `frame_title` (its name when it has none; the name then under `frame_orkami:name`), its `hold` and `view` under `frame_orkami:hold` and `frame_orkami:view`, its moves under `frame_orkami:moves` (radians), `frame_orkami:duration`, `frame_orkami:schedule`, and a step's `solve` and `relax` under `frame_orkami:solve` and `frame_orkami:relax`, and its waypoint under `frame_orkami:via` (`{ moves, at?, solve?, relax? }`).
- `modelFromFOLD(json, { root? })`: the pattern by `fromFOLD`, then one step per `foldedForm` frame along the chain of `frame_parent`s; a frame without `frame_orkami:moves` (a file from elsewhere) moves the creases whose `edges_foldAngle` differs from its parent's. Rebuilt with `model()`, so it is checked the same way. `modelFromFOLD(modelToFOLD(m))` has `m`'s steps (their waypoints, captions, holds and views too), keyframes and layers.

## folds/: the named folds (D7)

Each takes a rectangle and returns a validated `Fold` with `name`, `suits` and its default schedule; the crease pattern, closed state, fold and unfold order are drawn in each file's header from `docs/study/01-how-paper-folds.md` section 3.

| function | pattern | suits | schedule |
|---|---|---|---|
| `book(w, h, side = 'left')` | one midline crease; `side` is the half that stays (`a`), `b` folds over it | wide, tall, square | together |
| `lift(w, h, edge = 'top')` | the block (`block`) hinged on one of its own edges to the page (`page`, the root, outside the box); waits mirrored across the edge, back up | wide, square, tall, list | together |
| `cupboard(w, h, axis = 'vertical')` | quarter-line creases `c1`, `c2`; doors `l`/`r` (or `t`/`b`) onto the middle `c` | vertical: wide; horizontal: tall | sequence c2, c1 |
| `accordion(w, h, n = 3, axis = 'horizontal')` | n creases alternating V, M; panels `p0..pn` as a chain | horizontal: list, tall; vertical: wide | a pleat: c1 on its time, the others following at 2 (stands up on c1, fans out on the table) |
| `blintz(w, h)` | the four corners `tl tr br bl` to the center on `c1..c4`; on a rectangle the corner lands where the reflection puts it | square (to about 5:4) | together |
| `diagonal(w, h, corner = 'tr')` | one corner-to-corner crease; the triangle with `corner` (`b`) over the other (`a`) | square (to about 5:4) | together |
| `waterbomb(w, h = w)` | square only (throws otherwise); eight eighths `T1 T2 Tl Tl2 T7 T8 Tr Tr2`, rays `OA OB OC OD Om1..Om4`; `OC` closing | square | together |
| `preliminary(w, h = w)` | square only; the same faces with the inverse assignment; `OC` closing, flat | square | together |
| `kite(w, h)` | two valleys `c1`, `c2` from the top-left corner bringing the left and top edges onto the diagonal; `left`, `right` over `kite` | square | together |

- `Side` (`book`), `Edge` (`lift`), `CupboardAxis`, `AccordionAxis`, `Corner` (`diagonal`): the option types.
- `NamedFold`: the nine names. `named`: `Record<NamedFold, (w, h) => Fold>` with each function's defaults, for an adapter picking a fold by a block's shape and `suits`.
- `fish` is catalogued (01, 3.10) and not shipped: it needs two closures.

## glyphs/: letters as folds

- `Glyph`: `{ char, width, fold, hinge, order }`: a letter's facets as the faces of a `Fold` on a cut sheet 270 tall, rooted in its middle facet so it folds down onto itself (M on `fold-left`, S on `middle`, C on `spine`, H on `bar`), its hinges as creases (alternating V and M by depth, closed pi), an edge of the root (how it hangs in the word), and `order`, its creases as they open, the top of the folded packet first. Shade facets that are roots carry the seed's hinge as their `seam`, so the resting look is the seed's.
- `GLYPHS`, `glyph(char)`: M, A, S, L, C, H. `HEIGHT` 270, `STRIP` 72, `GAP` 40, `MARK_GAP` 52, `KERN` (`LA: -18`).
- `layout(text = 'MASLACH')`: `Word` `{ text, width, height, letters, faces }` placing the glyphs in a line as the seed did; each `PlacedFace` carries the face, its crease, the absolute polygon and hinge, and the slot.
- `points(pts)`: an SVG `points` string.
- `wordFold(text = 'MASLACH', { packet, letterStep, step, base }?)`: the word as one `Fold` (D13): the root a `page` face (the word's box), each letter's root facet hung on it by its glyph's own hinge on a valley closing at `packet` (`PACKET`, 0.08 pi; 0 lays the packets flat), each letter's facets its glyph's fold beneath, ids `wordId(letter, id)` (`'0.leg-left'`, the root hinge `'0.hinge'`). Schedule `timed`: letter i at `i * letterStep` ms (`LETTER_STEP` 70), its creases in the glyph's `order`, each starting `overlap` (`OVERLAP` 0.8) of the way into the run of the one before, so a flap is off the packet before the one under it lifts; `step` (ms, the seed's `FACET_STEP` 60) gives a fixed step instead. The CSS driver does not mount it yet (a page root with more than one child); `toFOLD` of it does not round-trip (the page face's outline is not a crease pattern edge). `WordFoldOptions` the options.

## glyphs/svg.ts: the flat word

- `wordSvg(text = 'MASLACH', { style, shadow, grain, id, label }?)`: `{ width, height, viewBox, inner, markup }`: the resting lockup as SVG markup, no DOM: every facet a polygon in its slot's print gradient, the crease gradient on shade facets (`creaseGradient`), a hairline per crease (`onLit` / `onShade` by the facet's slot, non-scaling, `crease.width`), the style's grain multiplied over the silhouette, and the resting shadow pair from `shadowAt(0)` (Figma blur halved to `stdDeviation`). `id` prefixes the ids (one per instance on a page); a tone may be any CSS color. `SvgOptions`, `WordSvg` the types.
