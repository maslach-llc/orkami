// A still of a model at rest (doc 14): the flat image of a keyframe as an SVG string, no DOM.
// Every face is drawn where the image puts it, bottom layer first, in the colour of the side the
// visitor sees (the sheet's front or back), turned and rotated by the model's view steps the way
// the playground's stage turns them (rotate counterclockwise as seen, then turn over left to
// right). It is a picture of the paper lying flat, so a face never changes shape here either.
// `npm run models` draws one per library model for the docs and the README.
import type { Pt } from './affine.ts'
import type { Model } from './model.ts'
import { viewAt } from './script/play.ts'
import { keyImage } from './through.ts'

export interface StillOptions {
  /** The colour of the sheet's front (the side up at the start) and back. */
  front?: string
  back?: string
  /** The colour of the paper's edges and creases as drawn. */
  edge?: string
  /** The SVG's width and height, px; the drawing is fitted inside with a margin. */
  size?: number
  /** A `<title>` for the image. */
  title?: string
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Keyframe `k` of a model (its last by default) as an SVG still. */
export function modelStill(m: Model, k = m.steps.length, options: StillOptions = {}): string {
  const { front = '#d9633b', back = '#f6f1e7', edge = '#5a4636', size = 240 } = options
  const img = keyImage(m, k)
  const view = viewAt(m, k)
  const turned = Math.round(view.turn / 180) % 2 !== 0
  const r = view.rotate * Math.PI / 180
  const c: Pt = [m.sheet.width / 2, m.sheet.height / 2]
  const place = (p: Pt): Pt => {
    const x = p[0] - c[0], y = p[1] - c[1]
    const q: Pt = [x * Math.cos(r) + y * Math.sin(r), -x * Math.sin(r) + y * Math.cos(r)]
    return turned ? [-q[0], q[1]] : q
  }
  const faces = m.faces.filter(f => !f.page && img[f.id]).map(f => ({ id: f.id, im: img[f.id]! }))
  faces.sort((a, b) => (a.im.layer - b.im.layer) * (turned ? -1 : 1))
  const drawn = faces.map(f => ({ pts: f.im.pts.map(place), up: f.im.up * (turned ? -1 : 1) }))
  const all = drawn.flatMap(f => f.pts)
  const lo = [Math.min(...all.map(p => p[0])), Math.min(...all.map(p => p[1]))]
  const hi = [Math.max(...all.map(p => p[0])), Math.max(...all.map(p => p[1]))]
  const span = Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!) || 1
  const margin = 0.06 * span
  const box = span + 2 * margin
  const ox = (lo[0]! + hi[0]!) / 2 - box / 2, oy = (lo[1]! + hi[1]!) / 2 - box / 2
  const n = (v: number) => +v.toFixed(2)
  const sw = n(box / 240)
  const polys = drawn.map(f => `<polygon points="${f.pts.map(p => `${n(p[0])},${n(p[1])}`).join(' ')}" fill="${f.up > 0 ? front : back}"/>`)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${n(ox)} ${n(oy)} ${n(box)} ${n(box)}" role="img">` +
    (options.title ? `<title>${esc(options.title)}</title>` : '') +
    `<g stroke="${edge}" stroke-width="${sw}" stroke-linejoin="round">${polys.join('')}</g></svg>\n`
}
