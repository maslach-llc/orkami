// Folding through layers (docs/design/01-decisions.md D22; docs/study/04-models-in-steps.md
// section 5): a fold line given in the folded image of a model's keyframe is one segment on
// every layer it crosses, each the chord mapped back to the sheet through that layer's own
// isometry. `throughFold` splits those faces, adds the segments to the pattern as creases (one
// per layer, flat until the step that moves them), and rebuilds the model so its earlier steps
// play exactly as before. `splitPattern` is the pattern surgery under it (and under the moves,
// whose creases are not always one line), `keyImage` the keyframe's flat image it reads from.
//
//   the folded image (two layers)        the sheet (each layer's segment)
//
//        line                               +-----------+-----+
//         \  +------+                       |  F        .  F' |   F' = F.<tag>, the moving
//          \ |  F   |                       |          .      |   piece; the new crease
//           \|  G   |       ->              +---------.-------+   <tag>.F between them,
//            \      |                       |  G     .   G'   |   another for G: they
//            |\     |                       |       .         |   coincide in the image
//            +-\----+                       +------.----------+
//
// What it keeps. A face that is cut keeps its id for the piece on the side that stays; a crease
// that is cut keeps its id for its first piece. The hinge tree is rebuilt over the pieces
// preferring the creases the tree already had, then the new creases, then the other pieces;
// a crease left out is a closing crease with a closure of its own (no solved crease: its loop
// closes by the steps' own targets, as D19's kite vertices do). The steps are carried over: a
// crease a step names names all its pieces.
import { apply, direction, invert, type Affine, type Pt } from './affine.ts'
import { area, assertValid, centroid, convex, cross, inside, onEdge, onOrInside, onSegment, tolerance, treeCreases, type Assignment, type Closure, type Crease, type CreaseId, type Face, type FaceId, type Fold } from './fold.ts'
import { model, type Model, type Step } from './model.ts'
import { poseAngles } from './pose.ts'
import { hingeTree } from './tree.ts'
import { interiorVertices } from './vertex.ts'

/** A line in the folded image: a point on it and its unit direction. */
export interface ImageLine {
  point: Pt
  dir: Pt
}

/** The line through two image points. */
export const lineThrough = (a: Pt, b: Pt): ImageLine => ({ point: a, dir: direction(a, b) })

/** Where a face lies in a keyframe's flat image: the isometry from the sheet, which way it faces (+1 its front toward the visitor), its layer and its outline in the image. */
export interface FaceImage {
  map: Affine
  up: 1 | -1
  layer: number
  pts: Pt[]
}

/** Signed distance of p from the line (positive on the left of its direction, in page coordinates). */
export const sideOf = (l: ImageLine, p: Pt) => cross(l.dir, [p[0] - l.point[0], p[1] - l.point[1]])

/** Every face's place in the flat image of keyframe k. Throws when the keyframe is not flat-folded (a fold line is drawn on a flat-folded state, D22). */
export function keyImage(m: Model, k: number): Record<FaceId, FaceImage> {
  const key = m.keys[k]
  if (!key) throw new Error(`the model has no keyframe ${k}`)
  const p = poseAngles(m, key, hingeTree(m))
  const tol = tolerance(m) * 1e3
  const stack = m.stacks[k]!
  const out: Record<FaceId, FaceImage> = {}
  for (const f of m.faces) {
    const fp = p.faces[f.id]!
    if (!f.page && (Math.abs(Math.abs(fp.normal[2]) - 1) > 1e-6 || fp.pts.some(q => Math.abs(q[2]) > tol))) {
      throw new Error(`keyframe ${k} is not flat-folded (face ${f.id} stands out of the plane): a fold through layers is drawn on a flat-folded state`)
    }
    const mt = fp.matrix
    const map: Affine = [mt[0]!, mt[1]!, mt[4]!, mt[5]!, mt[12]!, mt[13]!]
    out[f.id] = { map, up: fp.normal[2] < 0 ? -1 : 1, layer: stack.layer[f.id] ?? 0, pts: f.pts.map(q => apply(map, q)) }
  }
  return out
}

/** The chord a line cuts across a convex polygon, or null when the line misses it or only touches it. */
export function chord(pts: Pt[], l: ImageLine, tol: number): [Pt, Pt] | null {
  const d = pts.map(p => sideOf(l, p))
  if (d.every(v => v > -tol) || d.every(v => v < tol)) return null
  const hits: Pt[] = []
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!, b = pts[(i + 1) % pts.length]!, da = d[i]!, db = d[(i + 1) % pts.length]!
    if (Math.abs(da) <= tol) hits.push(a)
    else if ((da > tol && db < -tol) || (da < -tol && db > tol)) {
      const t = da / (da - db)
      hits.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
    }
  }
  if (hits.length < 2) return null
  const along = (p: Pt) => (p[0] - l.point[0]) * l.dir[0] + (p[1] - l.point[1]) * l.dir[1]
  hits.sort((p, q) => along(p) - along(q))
  const a = hits[0]!, b = hits[hits.length - 1]!
  return Math.hypot(b[0] - a[0], b[1] - a[1]) > tol ? [a, b] : null
}

// --- the pattern surgery

/** New segments to add inside one face, in sheet coordinates: each ends on the face's outline or on another of the face's segments. `keep` is a point inside the piece that keeps the face's id; `assignment` the new creases' (V by default). */
export interface Cut {
  face: FaceId
  segments: [Pt, Pt][]
  keep?: Pt
  assignment?: Assignment
}

export interface SplitResult {
  pattern: Fold
  /** Each face of the old pattern and the faces it became (itself when not cut), the one keeping its id first. */
  pieces: Record<FaceId, FaceId[]>
  /** The new creases made in each cut face. */
  creases: Record<FaceId, CreaseId[]>
  /** Each old crease and its pieces (itself when not cut), the one keeping its id first. */
  split: Record<CreaseId, CreaseId[]>
}

const same = (p: Pt, q: Pt, tol: number) => Math.hypot(p[0] - q[0], p[1] - q[1]) < tol

/** Where segments p-q and r-s meet, when they do (touching counts). */
function meet(p: Pt, q: Pt, r: Pt, s: Pt, tol: number): Pt | null {
  const d1: Pt = [q[0] - p[0], q[1] - p[1]], d2: Pt = [s[0] - r[0], s[1] - r[1]]
  const den = cross(d1, d2)
  if (Math.abs(den) < 1e-15) return null
  const w: Pt = [r[0] - p[0], r[1] - p[1]]
  const t = cross(w, d2) / den, u = cross(w, d1) / den
  const l1 = Math.hypot(d1[0], d1[1]), l2 = Math.hypot(d2[0], d2[1])
  if (t < -tol / l1 || t > 1 + tol / l1 || u < -tol / l2 || u > 1 + tol / l2) return null
  return [p[0] + d1[0] * t, p[1] + d1[1] * t]
}

/** A polygon cut by segments into the faces of the planar graph they make with its outline (each a polygon in the outline's winding). Throws when a segment leaves the polygon or does not cut it. */
function subdivide(pts: Pt[], segments: [Pt, Pt][], tol: number, label: string): Pt[][] {
  const nodes: Pt[] = []
  const node = (p: Pt) => {
    const i = nodes.findIndex(q => same(p, q, tol))
    if (i >= 0) return i
    nodes.push(p)
    return nodes.length - 1
  }
  for (const p of pts) node(p)
  for (const [a, b] of segments) {
    for (const p of [a, b]) {
      if (!inside(p, pts) && !pts.some((q, i) => onSegment(p, q, pts[(i + 1) % pts.length]!, tol))) throw new Error(`${label}: a new crease leaves the face at (${+p[0].toFixed(6)}, ${+p[1].toFixed(6)})`)
    }
    node(a); node(b)
  }
  // Where segments meet one another
  for (let i = 0; i < segments.length; i++) for (let j = i + 1; j < segments.length; j++) {
    const x = meet(segments[i]![0], segments[i]![1], segments[j]![0], segments[j]![1], tol)
    if (x) node(x)
  }
  // Every edge, outline and segments, cut at every node lying on it
  const edges = new Set<string>()
  const add = (a: Pt, b: Pt) => {
    const on = nodes.map((p, i) => ({ p, i })).filter(({ p }) => onSegment(p, a, b, tol))
    const t = (p: Pt) => (p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])
    on.sort((u, v) => t(u.p) - t(v.p))
    for (let k = 0; k + 1 < on.length; k++) {
      const u = on[k]!.i, v = on[k + 1]!.i
      if (u !== v) edges.add(u < v ? `${u},${v}` : `${v},${u}`)
    }
  }
  pts.forEach((p, i) => add(p, pts[(i + 1) % pts.length]!))
  for (const [a, b] of segments) add(a, b)
  const out = new Map<number, number[]>()
  for (const e of edges) {
    const [u, v] = e.split(',').map(Number) as [number, number]
    ;(out.get(u) ?? out.set(u, []).get(u)!).push(v)
    ;(out.get(v) ?? out.set(v, []).get(v)!).push(u)
  }
  const ang = (u: number, v: number) => Math.atan2(nodes[v]![1] - nodes[u]![1], nodes[v]![0] - nodes[u]![0])
  for (const [u, list] of out) list.sort((a, b) => ang(u, a) - ang(u, b))
  // Trace the faces: from u -> v, turn to the neighbour of v next after u, one way round
  const used = new Set<string>()
  const cycles: number[][] = []
  for (const [u0, list] of out) for (const v0 of list) {
    if (used.has(`${u0},${v0}`)) continue
    const cyc: number[] = []
    let u = u0, v = v0
    for (let guard = 0; guard < 4 * edges.size + 8; guard++) {
      used.add(`${u},${v}`)
      cyc.push(u)
      const around = out.get(v)!
      const k = around.indexOf(u)
      const w = around[(k - 1 + around.length) % around.length]!
      u = v; v = w
      if (u === u0 && v === v0) break
    }
    cycles.push(cyc)
  }
  const polys = cycles.map(c => c.map(i => nodes[i]!))
  const areas = polys.map(area)
  let outer = 0
  areas.forEach((a, i) => { if (Math.abs(a) > Math.abs(areas[outer]!)) outer = i })
  const faces = polys.filter((_, i) => i !== outer && Math.sign(areas[i]!) !== Math.sign(areas[outer]!))
  if (faces.length < 2) throw new Error(`${label}: the new creases do not cut the face`)
  for (const f of faces) {
    if (new Set(f.map(p => node(p))).size !== f.length) throw new Error(`${label}: a new crease ends inside the face without meeting another`)
    if (Math.abs(area(f)) < tol * tol) throw new Error(`${label}: the new creases leave a piece with no area`)
  }
  // Each piece in the outline's own winding
  const wind = Math.sign(area(pts))
  return faces.map(f => Math.sign(area(f)) === wind ? f : [...f].reverse())
}

/** Inserts every point of `extra` that lies strictly inside one of the polygon's edges. */
function conform(pts: Pt[], extra: Pt[], tol: number): Pt[] {
  const out: Pt[] = []
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!, b = pts[(i + 1) % pts.length]!
    out.push(a)
    const on = extra.filter(p => !same(p, a, tol) && !same(p, b, tol) && onSegment(p, a, b, tol))
    const t = (p: Pt) => (p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])
    on.sort((p, q) => t(p) - t(q))
    for (const p of on) if (!same(out[out.length - 1]!, p, tol)) out.push(p)
  }
  return out
}

/**
 * The pattern with new creases: each cut face split along its segments (pieces convex), every
 * crease on an edge a cut moved split where the pieces' corners fall on it, the hinge tree
 * rebuilt over the pieces (the old tree's creases first, so a face hangs where it hung) and a
 * closure for every crease left out of it. Ids: a cut face keeps its id for the piece holding
 * `keep` (else its old hinge, else the largest), the others `<face>.<tag>`; the new creases are
 * `<tag>.<face>`; a cut crease keeps its id for its first piece, the others `<crease>.<tag>`
 * (a second of either adds `.2`, and so on).
 */
export function splitPattern(fold: Fold, cuts: Cut[], tag: string): SplitResult {
  const tol = tolerance(fold)
  const faceById = new Map(fold.faces.map(f => [f.id, f]))
  const tree0 = hingeTree(fold)
  const byFace = new Map<FaceId, Cut>()
  for (const c of cuts) {
    const f = faceById.get(c.face)
    if (!f) throw new Error(`no face ${c.face} to cut`)
    if (f.page) throw new Error(`face ${c.face} is the page: the ground is never folded`)
    const prev = byFace.get(c.face)
    byFace.set(c.face, prev ? { ...prev, segments: [...prev.segments, ...c.segments] } : c)
  }
  const fresh = (base: string, taken: Set<string>) => {
    let id = `${base}.${tag}`
    for (let n = 2; taken.has(id); n++) id = `${base}.${tag}.${n}`
    taken.add(id)
    return id
  }
  const faceIds = new Set(fold.faces.map(f => f.id))
  const creaseIds = new Set(fold.creases.map(c => c.id))

  // The pieces of every face
  const newPts: Pt[] = []
  for (const c of byFace.values()) for (const s of c.segments) newPts.push(s[0], s[1])
  const pieces: Record<FaceId, FaceId[]> = {}
  const faces: Face[] = []
  for (const f of fold.faces) {
    const cut = byFace.get(f.id)
    if (!cut) {
      faces.push(f.page ? f : { ...f, pts: conform(f.pts, newPts, tol) })
      pieces[f.id] = [f.id]
      continue
    }
    const polys = subdivide(f.pts, cut.segments, tol, `face ${f.id}`)
    for (const p of polys) if (!convex(p)) throw new Error(`face ${f.id}: the new creases leave a piece that is not convex`)
    const hinge = tree0.hinge[f.id] ? fold.creases.find(c => c.id === tree0.hinge[f.id]) : undefined
    const holds = (p: Pt[], q: Pt) => inside(q, p) || p.some((v, i) => onSegment(q, v, p[(i + 1) % p.length]!, tol))
    let keeper = cut.keep ? polys.findIndex(p => inside(cut.keep!, p)) : -1
    if (keeper < 0 && hinge) keeper = polys.findIndex(p => holds(p, [(hinge.a[0] + hinge.b[0]) / 2, (hinge.a[1] + hinge.b[1]) / 2]))
    if (keeper < 0) polys.forEach((p, i) => { if (keeper < 0 || Math.abs(area(p)) > Math.abs(area(polys[keeper]!))) keeper = i })
    const ids: FaceId[] = []
    polys.forEach((p, i) => {
      const id = i === keeper ? f.id : fresh(f.id, faceIds)
      const { seam: _seam, ...rest } = f
      faces.push({ ...rest, id, pts: conform(p, newPts, tol) })
      if (i === keeper) ids.unshift(id)
      else ids.push(id)
    })
    pieces[f.id] = ids
  }
  const pieceById = new Map(faces.map(f => [f.id, f]))
  const onFace = (id: FaceId, a: Pt, b: Pt) => {
    const f = pieceById.get(id)!
    return f.page ? onOrInside(f.pts, a, b, tol) : onEdge(f.pts, a, b, tol)
  }
  const pieceWith = (old: FaceId, a: Pt, b: Pt): FaceId | null => pieces[old]!.find(id => onFace(id, a, b)) ?? null

  // The creases: old ones cut where the pieces' corners fall on them, then the new ones
  interface Draft { c: Crease; weight: number }
  const drafts: Draft[] = []
  const split: Record<CreaseId, CreaseId[]> = {}
  const treeOld = new Set(treeCreases(fold).map(c => c.id))
  for (const c of fold.creases) {
    const corners = [...pieces[c.parent]!, ...pieces[c.child]!].flatMap(id => pieceById.get(id)!.page ? [] : pieceById.get(id)!.pts)
    const cuts2 = [c.a, ...corners.filter(p => !same(p, c.a, tol) && !same(p, c.b, tol) && onSegment(p, c.a, c.b, tol)), c.b]
    const t = (p: Pt) => (p[0] - c.a[0]) * (c.b[0] - c.a[0]) + (p[1] - c.a[1]) * (c.b[1] - c.a[1])
    cuts2.sort((p, q) => t(p) - t(q))
    const segs: [Pt, Pt][] = []
    for (let i = 0; i + 1 < cuts2.length; i++) if (!same(cuts2[i]!, cuts2[i + 1]!, tol)) segs.push([cuts2[i]!, cuts2[i + 1]!])
    const ids: CreaseId[] = []
    const made: Draft[] = []
    for (const [a, b] of segs) {
      const p = pieceWith(c.parent, a, b), ch = pieceWith(c.child, a, b)
      if (!p || !ch) throw new Error(`crease ${c.id}: no piece of ${!p ? c.parent : c.child} holds its part from (${a.join(', ')}) to (${b.join(', ')})`)
      made.push({ c: { ...c, a, b, parent: p, child: ch }, weight: c.closing ? 3 : 2 })
    }
    // The piece joining the two kept pieces keeps the id, else the first
    let k = made.findIndex(d => d.c.parent === c.parent && d.c.child === c.child)
    if (k < 0) k = 0
    made.forEach((d, i) => {
      d.c.id = i === k ? c.id : fresh(c.id, creaseIds)
      if (i === k && !c.closing && treeOld.has(c.id)) d.weight = 0
      if (i === k) ids.unshift(d.c.id)
      else ids.push(d.c.id)
    })
    split[c.id] = ids
    drafts.push(...made)
  }
  const creases: Record<FaceId, CreaseId[]> = {}
  for (const cut of byFace.values()) {
    const ids: CreaseId[] = []
    // Each sub-edge of a segment lies between two pieces of the face; a run between the same two is one crease
    for (const [a, b] of cut.segments) {
      const marks = [a, b, ...faces.filter(f => pieces[cut.face]!.includes(f.id)).flatMap(f => f.pts).filter(p => !same(p, a, tol) && !same(p, b, tol) && onSegment(p, a, b, tol))]
      const t = (p: Pt) => (p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])
      marks.sort((p, q) => t(p) - t(q))
      let run: { a: Pt; b: Pt; pair: [FaceId, FaceId] } | null = null
      const flush = () => {
        if (!run) return
        const id = ids.length === 0 ? `${tag}.${cut.face}` : `${tag}.${cut.face}.${ids.length + 1}`
        if (creaseIds.has(id)) throw new Error(`crease id ${id} is taken: pick another tag`)
        creaseIds.add(id)
        ids.push(id)
        const asg = cut.assignment ?? 'V'
        drafts.push({ c: { id, a: run.a, b: run.b, assignment: asg, parent: run.pair[0], child: run.pair[1], closed: asg === 'F' ? 0 : Math.PI }, weight: 1 })
        run = null
      }
      for (let i = 0; i + 1 < marks.length; i++) {
        const u = marks[i]!, v = marks[i + 1]!
        if (same(u, v, tol)) continue
        const pair = pieces[cut.face]!.filter(id => onFace(id, u, v))
        if (pair.length !== 2) throw new Error(`face ${cut.face}: a new crease from (${u.join(', ')}) to (${v.join(', ')}) does not lie between two of its pieces`)
        const key: [FaceId, FaceId] = [pair[0]!, pair[1]!]
        if (run && ((run.pair[0] === key[0] && run.pair[1] === key[1]) || (run.pair[0] === key[1] && run.pair[1] === key[0])) && Math.abs(cross(direction(run.a, run.b), direction(u, v))) < 1e-9 && same(run.b, u, tol)) run.b = v
        else { flush(); run = { a: u, b: v, pair: key } }
      }
      flush()
    }
    creases[cut.face] = ids
  }

  // The hinge tree over the pieces: Prim from the root, cheapest crease first (the old tree, the new creases, the old tree's other pieces, the old closing creases)
  const visited = new Set<FaceId>([fold.root])
  const chosen = new Set<number>()
  for (;;) {
    let best = -1
    drafts.forEach((d, i) => {
      if (chosen.has(i)) return
      const inP = visited.has(d.c.parent), inC = visited.has(d.c.child)
      if (inP === inC) return
      if (best < 0 || d.weight < drafts[best]!.weight) best = i
    })
    if (best < 0) break
    const d = drafts[best]!
    chosen.add(best)
    if (!visited.has(d.c.parent)) d.c = { ...d.c, parent: d.c.child, child: d.c.parent }
    visited.add(d.c.child)
  }
  for (const f of faces) if (!visited.has(f.id)) throw new Error(`face ${f.id} is cut off from the sheet by the new creases`)
  const out: Crease[] = drafts.map((d, i) => {
    const { closing: _closing, ...rest } = d.c
    return chosen.has(i) ? rest : { ...rest, closing: true }
  })
  const outById = new Map(out.map(c => [c.id, c]))

  // The closures: the old ones on the pieces at their vertex, a measured one for every other crease left out
  const closures: Closure[] = []
  const at = (c: Crease, v: Pt) => same(c.a, v, tol) || same(c.b, v, tol) || onSegment(v, c.a, c.b, tol)
  for (const cl of fold.closures ?? []) {
    const closing = split[cl.closing]!.map(id => outById.get(id)!).find(c => c.closing && at(c, cl.vertex))
    if (!closing) throw new Error(`closure at (${cl.vertex.join(', ')}): its closing crease ${cl.closing} has no closing piece there`)
    const solved = cl.solved.flatMap(id => {
      const ps = split[id]!.map(p => outById.get(p)!).filter(c => !c.closing)
      const near = ps.filter(c => at(c, cl.vertex))
      return (near.length ? near : ps).map(c => c.id)
    })
    closures.push({ ...cl, closing: closing.id, solved })
  }
  const claimed = new Set(closures.map(cl => cl.closing))
  const draft: Fold = { ...fold, faces, creases: out, closures: [] }
  delete draft.schedule
  const interior = interiorVertices(draft)
  for (const c of out) {
    if (!c.closing || claimed.has(c.id)) continue
    const v = [c.a, c.b].find(p => interior.some(q => same(p, q, tol))) ?? c.a
    const u = direction(c.a, c.b)
    closures.push({ vertex: v, closing: c.id, solved: [], across: [-u[1], u[0]] })
  }
  const pattern: Fold = { ...draft, closures }
  if (!closures.length) delete pattern.closures
  assertValid(pattern)
  return { pattern, pieces, creases, split }
}

/** A model's steps carried onto a split pattern: a crease a step names names all its pieces (a solved, relaxed or scheduled crease only its pieces in the tree). Durations are kept, so every earlier step plays as before. */
export function carrySteps(m: Model, s: SplitResult): Step[] {
  const tree = new Set(treeCreases(s.pattern).map(c => c.id))
  const moves = (mv: Record<CreaseId, number>) => {
    const out: Record<CreaseId, number> = {}
    for (const [id, a] of Object.entries(mv)) for (const p of s.split[id] ?? [id]) out[p] = a
    return out
  }
  const list = (l: CreaseId[] | undefined) => l ? l.flatMap(id => (s.split[id] ?? [id]).filter(p => tree.has(p))) : undefined
  return m.steps.map(st => {
    const out: Step = { name: st.name, moves: moves(st.moves), duration: st.duration }
    if (st.caption !== undefined) out.caption = st.caption
    if (st.hold !== undefined) out.hold = st.hold
    if (st.view) out.view = { ...st.view }
    const solve = list(st.solve), relax = list(st.relax)
    if (solve) out.solve = solve
    if (relax) out.relax = relax
    if (st.lead) out.lead = st.lead.flatMap(id => s.split[id] ?? [id])
    if (st.schedule) {
      out.schedule = {}
      for (const [id, e] of Object.entries(st.schedule)) for (const p of s.split[id] ?? [id]) if (tree.has(p)) out.schedule[p] = e
    }
    if (st.via) {
      out.via = { moves: moves(st.via.moves), ...(st.via.at !== undefined ? { at: st.via.at } : {}) }
      const vs = list(st.via.solve), vr = list(st.via.relax)
      if (vs) out.via.solve = vs
      if (vr) out.via.relax = vr
    }
    return out
  })
}

// --- the fold through layers

export interface ThroughOptions {
  /** The layers the fold acts on (face ids at the keyframe). By default every layer the line crosses, with every face joined to them beyond it. */
  faces?: FaceId[]
  /** A point of the image on the side of the line that moves. By default the side away from the root's image. */
  side?: Pt
  /** The tag the new ids are made with (`throughFold` documents them). Default `f<k>`, k the keyframe. */
  tag?: string
  /** Refuse a selection that leaves out a face joined beyond the line to a moving one (the fold would tear the sheet, D22). Default true; the moves, whose motion is not one flat fold, turn it off and let `model()` check the motion. */
  check?: boolean
}

export interface ThroughResult {
  /** The extended model: the new pattern and the same steps. */
  model: Model
  /** Each layer cut (its face id before the cut) and the new crease made in it: one segment per layer. */
  creases: Record<FaceId, CreaseId>
  /** Each layer cut and its two pieces: the one that stays (keeps the id) and the one on the moving side. */
  pieces: Record<FaceId, { stay: FaceId; moving: FaceId }>
  /** Every face (new ids) on the moving side joined to the layers: what a flat fold on the line turns. */
  moving: FaceId[]
  /** Each old crease and its pieces. */
  split: Record<CreaseId, CreaseId[]>
  line: ImageLine
}

/** What a line cuts off at keyframe k: the faces it crosses (with their image chords) and, from `seeds`, every face part on the moving side joined to them by a crease that does not lie on the line. */
export function beyond(m: Model, k: number, line: ImageLine, side: Pt, seeds?: FaceId[], image = keyImage(m, k)) {
  const tol = tolerance(m) * 10
  const s = Math.sign(sideOf(line, side))
  if (!s) throw new Error('the side point lies on the fold line')
  const crossed = new Map<FaceId, [Pt, Pt]>()
  const whole = new Map<FaceId, number>()
  for (const f of m.faces) {
    if (f.page) continue
    const im = image[f.id]!
    const ch = chord(im.pts, line, tol)
    if (ch) crossed.set(f.id, ch)
    else whole.set(f.id, Math.sign(sideOf(line, centroid(im.pts))))
  }
  // The face parts on the moving side, joined across creases that are not on the line
  const moving = new Set<FaceId>()
  const q: FaceId[] = []
  const reachable = (id: FaceId) => crossed.has(id) || whole.get(id) === s
  const start = seeds ?? [...crossed.keys()]
  for (const id of start) if (reachable(id) && !moving.has(id)) { moving.add(id); q.push(id) }
  while (q.length) {
    const id = q.shift()!
    for (const c of m.creases) {
      const other = c.parent === id ? c.child : c.child === id ? c.parent : null
      if (!other || moving.has(other) || !reachable(other) || image[other] === undefined || m.faces.find(f => f.id === other)!.page) continue
      const map = image[id]!.map
      const a = apply(map, c.a), b = apply(map, c.b)
      const da = sideOf(line, a), db = sideOf(line, b)
      // On the line: a hinge of the fold, not a join
      if (Math.abs(da) <= tol && Math.abs(db) <= tol) continue
      // Only a crease with a part on the moving side joins the moving parts
      if (!(da * s > tol || db * s > tol)) continue
      moving.add(other)
      q.push(other)
    }
  }
  return { crossed, moving, sign: s }
}

/**
 * Fold through layers (D22): the line, in the flat image of keyframe `atStep`, mapped back
 * through every face it crosses in the selection; each such face splits, the chord becoming a
 * new crease (one per layer, coincident in the image). `assignment` is the fold as the visitor
 * sees it: V the moving side turns toward the visitor, M away; each layer's crease is that
 * through the layer's own facing (a layer showing its back gets the opposite), or give one per
 * layer. The new creases are flat in every step of the model, so the returned model plays its
 * steps exactly as before; a step that moves them is the caller's (the moves write one).
 */
export function throughFold(m: Model, atStep: number, line: ImageLine, assignment: 'V' | 'M' | Record<FaceId, 'V' | 'M'>, options: ThroughOptions = {}): ThroughResult {
  if (!Number.isInteger(atStep) || atStep < 0 || atStep > m.steps.length) throw new Error(`no keyframe ${atStep}: the model has ${m.steps.length} steps`)
  const image = keyImage(m, atStep)
  const tol = tolerance(m) * 10
  const rootImg = image[m.root]!
  let side = options.side
  if (!side) {
    const c = centroid(rootImg.pts)
    const d = sideOf(line, c)
    if (Math.abs(d) <= tol) throw new Error('the fold line runs through the middle of the root: give the side that moves')
    // The root's centroid mirrored across the line
    side = [c[0] + 2 * d * line.dir[1], c[1] - 2 * d * line.dir[0]]
  }
  const { crossed, moving, sign } = beyond(m, atStep, line, side, options.faces, image)
  const check = options.check ?? true
  if (options.faces) {
    for (const id of options.faces) if (!image[id]) throw new Error(`no face ${id} at keyframe ${atStep}`)
    if (check) {
      const missing = [...moving].find(id => !options.faces!.includes(id))
      if (missing) throw new Error(`the fold would tear the sheet: face ${missing} is joined beyond the line to the layers it acts on, and is not one of them (D22)`)
    }
  }
  const cutIds = [...crossed.keys()].filter(id => moving.has(id) && (!options.faces || options.faces.includes(id)))
  if (!cutIds.length) throw new Error('the fold line crosses none of the layers it acts on')
  const rootWhole = !crossed.has(m.root) && moving.has(m.root)
  if (rootWhole) throw new Error(`the fold would move the root ${m.root} whole: give the other side, or a line that cuts the flap off`)
  const tag = options.tag ?? `f${atStep}`
  const cuts: Cut[] = cutIds.map(id => {
    const im = image[id]!
    const inv = invert(im.map)
    const [a, b] = crossed.get(id)!
    const sense = typeof assignment === 'string' ? assignment : assignment[id]
    if (!sense) throw new Error(`no assignment for layer ${id}`)
    const s = (sense === 'V' ? 1 : -1) * im.up
    // A point inside the piece that stays: the stay side's corners and the chord, averaged
    const f = m.faces.find(f => f.id === id)!
    const stayPts = f.pts.filter((_, i) => sideOf(line, im.pts[i]!) * sign < -tol)
    const keep = centroid([...stayPts, apply(inv, a), apply(inv, b)])
    return { face: id, segments: [[apply(inv, a), apply(inv, b)]], keep, assignment: s > 0 ? 'V' : 'M' }
  })
  const res = splitPattern(m, cuts, tag)
  const extended = model(res.pattern, carrySteps(m, res))
  const pieces: ThroughResult['pieces'] = {}
  const creases: ThroughResult['creases'] = {}
  for (const id of cutIds) {
    const [stay, mv] = res.pieces[id]!
    pieces[id] = { stay: stay!, moving: mv! }
    creases[id] = res.creases[id]![0]!
  }
  const movingOut = [...moving].flatMap(id => crossed.has(id) ? (pieces[id] ? [pieces[id]!.moving] : []) : [id])
  return { model: extended, creases, pieces, moving: movingOut, split: res.split, line }
}
