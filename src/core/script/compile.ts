// The script compiler (D23): a model script read step by step against the paper as it lies.
// Each step's landmarks resolve in the flat image of the keyframe the step starts from, its fold
// line comes from its axiom there, and the step becomes one step of D19's model through the
// engine's own moves (`flatFold`, `reverseFold`, `squashFold`, `petalFold`, `rabbitEar`, D22's
// `throughFold` under them) or a collapse onto a base the engine knows the path of. The model it
// returns is checked by `model()` like any other: every frame rigid, the sheet whole. Unfolding
// is the same model played back; nothing in a script is written twice.
//
//   script step                 ->  model step
//   fold valley, line: {to: ..}     flatFold on the axiom's line, through the layers under the
//                                   moving point (and every face joined to them beyond the line)
//   unfold <step>                   that step's creases back to the angles it found them at
//   reverse / squash / petal        the move on the flap that holds the named point
//   rabbitEar [a, b, c]             the move on the triangle's image
//   collapse <base>                 the base's pattern and its one coupled motion (D10)
//   turnOver / rotate               a view step: no crease moves
//
// Every error is a `ScriptError` naming the step it is in.
import { apply, invert, type Pt } from '../affine.ts'
import { area, cross, sign, treeCreases, tolerance, type FaceId, type Fold } from '../fold.ts'
import { kite } from '../folds/kite.ts'
import { preliminary } from '../folds/preliminary.ts'
import { waterbomb } from '../folds/waterbomb.ts'
import { model, stepsOf, type Model, type Step } from '../model.ts'
import { flaps, flatFold, petalFold, rabbitEar, reverseFold, spineFlap, squashFold, type Flap } from '../moves.ts'
import { beyond, keyImage, lineThrough, sideOf, type FaceImage, type ImageLine } from '../through.ts'
import { BUILT_IN, ScriptError, stepKind, validateScript, type Axiom, type LineRef, type PointRef, type Script, type ScriptStep } from './schema.ts'

/** How long a view step plays by default, ms. */
export const VIEW_DURATION = 700

/** A resolved point: where it lies in the image, where on the sheet when it is a point of the paper, and how to name it in an error. */
interface Resolved {
  img: Pt
  sheet?: Pt
  label: string
}

interface Ctx {
  m: Model
  k: number
  image: Record<FaceId, FaceImage>
  script: Script
  marks: Map<string, Pt>
  flipped: boolean
  tol: number
}

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]]
const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]]
const mul = (a: Pt, s: number): Pt => [a[0] * s, a[1] * s]
const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1]
const len = (a: Pt) => Math.hypot(a[0], a[1])
const norm = (a: Pt): Pt => { const l = len(a); return l ? [a[0] / l, a[1] / l] : [0, 0] }
const perp = (a: Pt): Pt => [-a[1], a[0]]
const fmt = (p: Pt) => `(${p.map(v => +v.toFixed(2)).join(', ')})`

/** p inside the convex polygon or on its outline, within tol. */
function holds(pts: Pt[], p: Pt, tol: number): boolean {
  const wind = Math.sign(area(pts)) || 1
  return pts.every((q, i) => {
    const r = pts[(i + 1) % pts.length]!
    const e = sub(r, q)
    return cross(e, sub(p, q)) * wind / (len(e) || 1) >= -tol
  })
}

/** The reflection of p in a line. */
const mirror = (l: ImageLine, p: Pt): Pt => {
  const d = sideOf(l, p)
  return [p[0] + 2 * d * l.dir[1], p[1] - 2 * d * l.dir[0]]
}

/** Where two lines meet, or null when parallel. */
function meet(l: ImageLine, k: ImageLine): Pt | null {
  const den = cross(l.dir, k.dir)
  if (Math.abs(den) < 1e-12) return null
  const t = cross(sub(k.point, l.point), k.dir) / den
  return add(l.point, mul(l.dir, t))
}

const BUILT_IN_AT: Record<(typeof BUILT_IN)[number], [number, number]> = {
  'corner.tl': [0, 0], 'corner.tr': [1, 0], 'corner.br': [1, 1], 'corner.bl': [0, 1],
  'mid.top': [0.5, 0], 'mid.right': [1, 0.5], 'mid.bottom': [0.5, 1], 'mid.left': [0, 0.5], center: [0.5, 0.5],
}

/** Where a point of the sheet lies in the image: the paper is one piece, so every face holding it puts it in one place. */
function sheetToImage(c: Ctx, p: Pt, label: string): Pt {
  const f = c.m.faces.find(f => !f.page && holds(f.pts, p, c.tol))
  if (!f) throw new Error(`\`${label}\` ${fmt(p)} is not on the sheet`)
  return apply(c.image[f.id]!.map, p)
}

/** The faces whose image holds p, the top layer as the visitor sees it first. */
function under(c: Ctx, p: Pt): FaceId[] {
  const ids = c.m.faces.filter(f => !f.page && holds(c.image[f.id]!.pts, p, c.tol)).map(f => f.id)
  return ids.sort((a, b) => (c.image[b]!.layer - c.image[a]!.layer) * (c.flipped ? -1 : 1))
}

function point(c: Ctx, ref: PointRef, seen: string[] = []): Resolved {
  if (typeof ref === 'string') {
    if (ref in BUILT_IN_AT) {
      const [u, v] = BUILT_IN_AT[ref as keyof typeof BUILT_IN_AT]
      const sheet: Pt = [u * c.m.sheet.width, v * c.m.sheet.height]
      return { img: sheetToImage(c, sheet, ref), sheet, label: ref }
    }
    const mark = c.marks.get(ref)
    if (mark) return { img: sheetToImage(c, mark, ref), sheet: mark, label: ref }
    const def = c.script.landmarks?.[ref]
    if (def === undefined) throw new Error(`no landmark \`${ref}\` (built in: ${BUILT_IN.join(', ')}; or name one in landmarks or a step's marks)`)
    if (seen.includes(ref)) throw new Error(`landmark \`${ref}\` is defined by itself (${[...seen, ref].join(' -> ')})`)
    const r = point(c, def, [...seen, ref])
    return { ...r, label: ref }
  }
  if ('sheet' in ref) {
    const sheet: Pt = [ref.sheet[0] * c.m.sheet.width, ref.sheet[1] * c.m.sheet.height]
    return { img: sheetToImage(c, sheet, `sheet ${ref.sheet.join(', ')}`), sheet, label: `sheet(${ref.sheet.join(', ')})` }
  }
  if ('mid' in ref) {
    const a = point(c, ref.mid[0], seen), b = point(c, ref.mid[1], seen)
    return { img: mul(add(a.img, b.img), 0.5), label: `mid(${a.label}, ${b.label})` }
  }
  if ('along' in ref) {
    const a = point(c, ref.along[0], seen), b = point(c, ref.along[1], seen), t = ref.along[2]
    return { img: add(a.img, mul(sub(b.img, a.img), t)), label: `along(${a.label}, ${b.label}, ${t})` }
  }
  const l1 = line(c, ref.meet[0], seen), l2 = line(c, ref.meet[1], seen)
  const p = meet(l1.line, l2.line)
  if (!p) throw new Error(`lines ${l1.label} and ${l2.label} are parallel: they do not meet`)
  return { img: p, label: `meet(${l1.label}, ${l2.label})` }
}

function line(c: Ctx, ref: LineRef, seen: string[] = []): { line: ImageLine; a: Pt; b: Pt; label: string } {
  const a = point(c, ref[0], seen), b = point(c, ref[1], seen)
  if (len(sub(b.img, a.img)) <= c.tol) throw new Error(`the line ${a.label}-${b.label} has its two points in one place ${fmt(a.img)} in the folded image`)
  return { line: lineThrough(a.img, b.img), a: a.img, b: b.img, label: `${a.label}-${b.label}` }
}

/** The fold line an axiom gives, and the point it moves (when the axiom says). */
function axiomLine(c: Ctx, ax: Axiom): { line: ImageLine; moving?: Resolved } {
  if ('to' in ax) {
    // O2: the perpendicular bisector of the two points
    const p = point(c, ax.to[0]), q = point(c, ax.to[1])
    if (len(sub(q.img, p.img)) <= c.tol) throw new Error(`\`${p.label}\` already lies on \`${q.label}\`: there is no fold that brings it there`)
    const mid = mul(add(p.img, q.img), 0.5)
    return { line: { point: mid, dir: perp(norm(sub(q.img, p.img))) }, moving: p }
  }
  if ('edgeTo' in ax) {
    // O3: the bisector of the angle the two lines make, the first laid onto the second
    const l1 = line(c, ax.edgeTo[0]), l2 = line(c, ax.edgeTo[1])
    const x = meet(l1.line, l2.line)
    if (!x) {
      const off = sideOf(l1.line, l2.a)
      if (Math.abs(off) <= c.tol) throw new Error(`lines ${l1.label} and ${l2.label} are one line`)
      const pt = add(l1.a, mul(perp(l1.line.dir), off / 2))
      return { line: { point: pt, dir: l1.line.dir }, moving: { img: mul(add(l1.a, l1.b), 0.5), label: l1.label } }
    }
    const far = (l: { a: Pt; b: Pt }) => len(sub(l.a, x)) >= len(sub(l.b, x)) ? l.a : l.b
    const u1 = norm(sub(far(l1), x)), u2 = norm(sub(far(l2), x))
    let dir = add(u1, u2)
    if (len(dir) < 1e-9) dir = perp(u1)
    const mid = mul(add(l1.a, l1.b), 0.5)
    const on = len(sub(mid, x)) > c.tol ? mid : far(l1)
    return { line: { point: x, dir: norm(dir) }, moving: { img: on, label: l1.label } }
  }
  if ('angle' in ax) {
    const p = point(c, ax.through), from = line(c, ax.from)
    // Counterclockwise as the visitor sees the page (y runs down): mirrored when the paper is turned over
    const t = (ax.angle * (c.flipped ? 1 : -1)) * Math.PI / 180
    const d = from.line.dir
    return { line: { point: p.img, dir: [d[0] * Math.cos(t) - d[1] * Math.sin(t), d[0] * Math.sin(t) + d[1] * Math.cos(t)] } }
  }
  if ('onto' in ax) {
    const q = point(c, ax.onto[0]), l = line(c, ax.onto[1])
    if ('perpendicular' in ax) {
      // O7: perpendicular to a line, bringing q onto l: q slides along the other line's direction
      const k = line(c, ax.perpendicular)
      const den = cross(k.line.dir, l.line.dir)
      if (Math.abs(den) < 1e-12) throw new Error(`axiom 7 has no fold: ${l.label} runs parallel to ${k.label}`)
      const t = cross(sub(l.line.point, q.img), l.line.dir) / den
      if (Math.abs(t) <= c.tol) throw new Error(`\`${q.label}\` already lies on ${l.label}`)
      const q2 = add(q.img, mul(k.line.dir, t))
      return { line: { point: mul(add(q.img, q2), 0.5), dir: perp(k.line.dir) }, moving: q }
    }
    // O5: through p, bringing q onto l: q lands where the circle about p through q meets l
    const p = point(c, ax.through)
    const r = len(sub(q.img, p.img))
    const foot = add(l.line.point, mul(l.line.dir, dot(sub(p.img, l.line.point), l.line.dir)))
    const h = len(sub(p.img, foot))
    if (h > r + c.tol) throw new Error(`axiom 5 has no fold: ${l.label} lies farther from \`${p.label}\` than \`${q.label}\` does`)
    const s = Math.sqrt(Math.max(0, r * r - h * h))
    const sols = [add(foot, mul(l.line.dir, -s)), add(foot, mul(l.line.dir, s))].filter(x => len(sub(x, q.img)) > c.tol)
    if (!sols.length) throw new Error(`\`${q.label}\` already lies on ${l.label}`)
    const q2 = sols[Math.min(sols.length - 1, ax.pick ?? 0)]!
    return { line: { point: p.img, dir: perp(norm(sub(q2, q.img))) }, moving: q }
  }
  if ('perpendicular' in ax) {
    // O4: through a point, perpendicular to a line
    const p = point(c, ax.through), l = line(c, ax.perpendicular)
    return { line: { point: p.img, dir: perp(l.line.dir) } }
  }
  // O1: through two points
  const l = line(c, ax.through)
  return { line: l.line }
}

/** The free flap that holds a point: the smallest of the flaps whose faces hold it, the top one on a tie. */
function flapAt(c: Ctx, ref: PointRef, move: string): Flap {
  const p = point(c, ref)
  const all = flaps(c.m, c.k)
  const free = all.filter(f => f.free.front || f.free.back)
  const holding = free.filter(f => f.faces.some(id => p.sheet
    ? holds(c.m.faces.find(x => x.id === id)!.pts, p.sheet, c.tol)
    : holds(c.image[id]!.pts, p.img, c.tol)))
  if (!holding.length) throw new Error(`no free flap holds \`${p.label}\` for the ${move} (the free flaps here hold ${free.length ? free.map(f => f.faces.length + ' faces').join(', ') : 'nothing: none is free'})`)
  const top = (f: Flap) => Math.max(...f.faces.map(id => c.image[id]!.layer * (c.flipped ? -1 : 1)))
  return holding.sort((a, b) => a.faces.length - b.faces.length || top(b) - top(a))[0]!
}

/** The base patterns the engine knows a one-step collapse for, and why the others are not yet. */
function basePattern(name: string, w: number, h: number): Fold {
  if (name === 'preliminary') return preliminary(w, h)
  if (name === 'waterbomb') return waterbomb(w, h)
  if (name === 'kite') return kite(w, h)
  const how: Record<string, string> = {
    bird: 'a preliminary base, then a petal fold on the front and, turned over, on the back',
    frog: 'a preliminary base, a squash on each of its four flaps, then a petal fold on each',
    fish: 'a kite base on both diagonals, then a rabbit ear on each side',
  }
  throw new Error(`the engine knows no one-step path for the ${name} base yet: write it as its moves (${how[name]})`)
}

/** A step's moving point nudged a little toward where it lands, so it falls inside the paper it moves, and the layers there. */
function selection(c: Ctx, l: ImageLine, at: Resolved, layers: 'top' | 'all' | number): { faces: FaceId[]; side: Pt } {
  const d = sideOf(l, at.img)
  if (Math.abs(d) <= c.tol) throw new Error(`the moving point \`${at.label}\` lies on the fold line`)
  const side = add(at.img, mul(sub(mirror(l, at.img), at.img), 0.05))
  let seeds: FaceId[]
  if (layers === 'all') seeds = c.m.faces.filter(f => !f.page).map(f => f.id)
  else {
    const ids = under(c, side)
    if (!ids.length) throw new Error(`there is no paper under \`${at.label}\` ${fmt(at.img)} for the fold line to move`)
    const n = layers === 'top' ? 1 : layers
    const levels = [...new Set(ids.map(id => c.image[id]!.layer))]
    const keep = new Set(levels.slice(0, n))
    if (levels.length < n) throw new Error(`the fold acts on ${n} layers, but there are ${levels.length} under \`${at.label}\``)
    seeds = ids.filter(id => keep.has(c.image[id]!.layer))
  }
  const { moving } = beyond(c.m, c.k, l, side, seeds, c.image)
  if (!moving.size) throw new Error(`the fold line misses the layers under \`${at.label}\``)
  return { faces: [...moving], side }
}

/** The model with step `n` of the script added. */
function compileStep(c: Ctx, s: ScriptStep, n: number, sheet: { width: number; height: number }): Model {
  const kind = stepKind(s)
  const tag = `s${n}`
  const m = c.m, k = c.k
  switch (kind) {
    case 'fold': {
      const st = s as Extract<ScriptStep, { fold: string }>
      const { line: l, moving } = axiomLine(c, st.line)
      const at = st.moving !== undefined ? point(c, st.moving) : moving
      const layers = st.layers ?? 'top'
      if (!at && layers !== 'all') throw new Error('this axiom does not say which side moves: give the step a `moving` point on that side')
      const valley = (st.fold === 'valley') !== c.flipped
      const opts = at ? selection(c, l, at, layers) : {}
      return flatFold(m, k, l, { ...opts, sense: valley ? 'V' : 'M', tag, name: st.id ?? `${st.fold} fold` }).model
    }
    case 'unfold': {
      const st = s as Extract<ScriptStep, { unfold: unknown }>
      const j = typeof st.unfold === 'number' ? st.unfold : c.script.steps.findIndex(x => x.id === st.unfold) + 1
      if (j < 1) throw new Error(`no step has the id \`${st.unfold}\``)
      if (j >= n) throw new Error(`step ${j} is not an earlier step: unfold opens a step already folded`)
      const done = m.steps[j - 1]!
      const before = m.keys[j - 1]!, now = m.keys[k]!
      const moves: Step['moves'] = {}
      for (const id of new Set([...Object.keys(done.moves), ...Object.keys(done.via?.moves ?? {})])) {
        const t = before[id] ?? 0
        if (Math.abs((now[id] ?? 0) - t) > 1e-9) moves[id] = t
      }
      if (!Object.keys(moves).length) throw new Error(`step ${j} has nothing left to unfold: its creases are where it found them`)
      return withStep(m, { name: st.id ?? `unfold step ${j}`, moves })
    }
    case 'reverse': {
      const st = s as Extract<ScriptStep, { reverse: string }>
      const { line: l } = axiomLine(c, st.line)
      const move = `${st.reverse} reverse fold`
      const inside = st.reverse === 'inside'
      // The flap of the keyframe that holds the point; when none holds it that the line can reverse
      // (a neck reversed out of a body is joined to it across its first line, so no line of the image
      // cuts it off whole), the paper on the point's side of the line, folded on the spine it crosses
      let first: Error
      try {
        return reverseFold(m, k, flapAt(c, st.flap, move).id, l, { inside, tag }).model
      } catch (e) {
        first = e as Error
        if (!/no free flap holds|does not cross|is pinned|not folded on its spine/.test(first.message)) throw first
      }
      const at = point(c, st.flap)
      const spine = spineFlap(m, k, l, at.img, at.sheet)
      if (!spine) throw first
      return reverseFold(m, k, spine, l, { inside, tag, tip: at.img }).model
    }
    case 'squash': {
      const f = flapAt(c, (s as Extract<ScriptStep, { squash: unknown }>).squash, 'squash fold')
      return squashFold(m, k, f.id, { tag }).model
    }
    case 'petal': {
      const f = flapAt(c, (s as Extract<ScriptStep, { petal: unknown }>).petal, 'petal fold')
      return petalFold(m, k, f.id, undefined, { tag }).model
    }
    case 'rabbitEar': {
      if (c.flipped) throw new Error('a rabbit ear is made on the side toward the visitor, and the paper is turned over: turn it back first')
      const tri = (s as Extract<ScriptStep, { rabbitEar: unknown }>).rabbitEar.map(p => point(c, p).img) as [Pt, Pt, Pt]
      return rabbitEar(m, k, tri, { tag }).model
    }
    case 'turnOver':
      return withStep(m, { name: s.id ?? 'turn over', moves: {}, view: { turnOver: true }, duration: VIEW_DURATION })
    case 'rotate':
      return withStep(m, { name: s.id ?? 'rotate', moves: {}, view: { rotate: (s as Extract<ScriptStep, { rotate: number }>).rotate }, duration: VIEW_DURATION })
    case 'collapse': {
      const name = (s as Extract<ScriptStep, { collapse: string }>).collapse
      const folded = m.steps.findIndex(x => !x.view)
      if (folded >= 0) throw new Error(`a collapse onto a base starts from the flat sheet, and step ${folded + 1} has folded it already`)
      const base = { ...basePattern(name, sheet.width, sheet.height) }
      const moves: Step['moves'] = {}
      for (const cr of treeCreases(base)) if (cr.closed > 0) moves[cr.id] = sign(cr.assignment) * cr.closed
      return model(base, [...stepsOf(m), { name: s.id ?? `collapse to the ${name} base`, moves }])
    }
  }
}

const withStep = (m: Model, step: Step): Model => {
  const { steps: _s, keys: _k, stacks: _st, ...pattern } = m
  return model(pattern, [...stepsOf(m), step])
}

/** The flat sheet a script starts from: one face, no crease. */
function sheetOf(script: Script, size: number): { width: number; height: number } {
  const shape = script.paper?.shape ?? 'square'
  if (shape === 'square') return { width: size, height: size }
  const [w, h] = shape.split(':').map(Number) as [number, number]
  return { width: size, height: size * h / w }
}

/**
 * A script compiled to D19's model, `size` the sheet's width (its height from `paper.shape`).
 * The script is checked first (`validateScript`); then each step resolves its landmarks and
 * fold line in the image of the keyframe it starts from and adds one model step. Every error
 * is a `ScriptError` naming the step it is in.
 */
export function compile(script: unknown, size = 240): Model {
  const sc = validateScript(script)
  const sheet = sheetOf(sc, size)
  const flat: Fold = { sheet, faces: [{ id: 'paper', pts: [[0, 0], [sheet.width, 0], [sheet.width, sheet.height], [0, sheet.height]] }], creases: [], root: 'paper' }
  let m = model(flat, [])
  const marks = new Map<string, Pt>()
  let flipped = false
  sc.steps.forEach((s, i) => {
    const n = i + 1
    try {
      const c: Ctx = { m, k: m.steps.length, image: keyImage(m, m.steps.length), script: sc, marks, flipped, tol: tolerance(m) * 10 }
      const next = compileStep(c, s, n, sheet)
      if (next.steps.length !== n) throw new Error(`the step made ${next.steps.length - m.steps.length} model steps, not one`)
      const st = next.steps[n - 1]!
      st.caption = s.caption
      if (s.duration !== undefined) st.duration = s.duration
      if (s.hold !== undefined) st.hold = s.hold
      if (s.id !== undefined) st.name = s.id
      m = next
      if ('turnOver' in s) flipped = !flipped
      if (s.marks) {
        const c2: Ctx = { m, k: n, image: keyImage(m, n), script: sc, marks, flipped, tol: tolerance(m) * 10 }
        for (const [name, ref] of Object.entries(s.marks)) {
          if ((BUILT_IN as readonly string[]).includes(name) || sc.landmarks?.[name] !== undefined) throw new Error(`mark \`${name}\` is already a landmark`)
          const p = point(c2, ref)
          const top = under(c2, p.img)[0]
          if (!top) throw new Error(`mark \`${name}\` ${fmt(p.img)} lies on no paper at the step's end`)
          marks.set(name, p.sheet ?? apply(invert(c2.image[top]!.map), p.img))
        }
      }
    } catch (e) {
      if (e instanceof ScriptError) throw e
      throw new ScriptError(n, (e as Error).message)
    }
  })
  if (sc.name) m.name = sc.name
  m.extra = { ...(m.extra ?? {}), 'orkami:script': { ...(sc.title ? { title: sc.title } : {}), ...(sc.source ? { source: sc.source } : {}), ...(sc.paper ? { paper: { ...sc.paper } } : {}), ...(marks.size ? { marks: Object.fromEntries([...marks].map(([k, p]) => [k, [p[0], p[1]]])) } : {}) } }
  return m
}

/** The context a script resolves points in at keyframe k of a model: its landmarks and pinned marks, and whether the visitor sees the paper turned over. */
export interface ResolveOptions {
  landmarks?: Record<string, PointRef>
  marks?: Record<string, Pt>
  flipped?: boolean
}

const ctxOf = (m: Model, k: number, o: ResolveOptions): Ctx => ({
  m, k, image: keyImage(m, k), script: { orkami: 1, steps: [], ...(o.landmarks ? { landmarks: o.landmarks } : {}) },
  marks: new Map(Object.entries(o.marks ?? {})), flipped: !!o.flipped, tol: tolerance(m) * 10,
})

/** Where a script's point lies in the image of keyframe k (for tools and tests; `compile` does this for every step). */
export const resolvePoint = (m: Model, k: number, ref: PointRef, options: ResolveOptions = {}): Pt => point(ctxOf(m, k, options), ref).img

/** The fold line an axiom gives at keyframe k, and the image point it moves when it says. */
export function resolveAxiom(m: Model, k: number, axiom: Axiom, options: ResolveOptions = {}): { line: ImageLine; moving?: Pt } {
  const r = axiomLine(ctxOf(m, k, options), axiom)
  return { line: r.line, ...(r.moving ? { moving: r.moving.img } : {}) }
}
