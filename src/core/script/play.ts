// Playing a model both ways (D19, D23): a timeline over the steps, folding from flat to finished
// or unfolding back, the steps at their own durations and rests (`hold`) at the keyframes
// between, and the caption of the step being played at every moment. Pure time: a driver or the
// playground asks for the frame at a time and draws it, the core keeps no clock.
import { stepAt, type Model } from '../model.ts'

/** The visitor's view at s: degrees turned about the vertical (180 per turn over, part way through one) and on the page. */
export interface View {
  turn: number
  rotate: number
}

/** One moment of playback: where the paper is (s), which step plays (0-based, -1 for a model without steps), its caption and the view. */
export interface PlayFrame {
  s: number
  step: number
  caption: string
  view: View
}

export interface Playback {
  from: number
  to: number
  /** The whole run, ms: every step's part covered at its duration times the pace, and the holds at the keyframes passed on the way. */
  duration: number
  /** The frame `ms` into the run (clamped to it). */
  frame(ms: number): PlayFrame
}

/** The caption of a step: its own, or its name. */
const captionOf = (m: Model, i: number) => i < 0 ? '' : m.steps[i]!.caption ?? m.steps[i]!.name

/**
 * The step being played at s, going forward (`dir` 1) or back (-1): inside a step it is that
 * step either way; at a keyframe it is the step about to play, so folding from keyframe k shows
 * step k + 1 and unfolding from it shows step k.
 */
export function stepPlaying(m: Model, s: number, dir: 1 | -1 = 1): number {
  const n = m.steps.length
  if (!n) return -1
  const v = Math.min(n, Math.max(0, s))
  const k = Math.round(v)
  if (Math.abs(v - k) > 1e-9) return Math.floor(v)
  return dir > 0 ? Math.min(n - 1, k) : Math.max(0, k - 1)
}

/** The caption of the step being played at s, in the direction of play. */
export const captionAt = (m: Model, s: number, dir: 1 | -1 = 1) => captionOf(m, stepPlaying(m, s, dir))

/** The view at s: every view step's turn added up, the one s is in part way (eased like a fold). */
export function viewAt(m: Model, s: number): View {
  const out: View = { turn: 0, rotate: 0 }
  const { step, x } = stepAt(m, s)
  for (let i = 0; i < m.steps.length && i <= step; i++) {
    const v = m.steps[i]!.view
    if (!v) continue
    const f = i < step ? 1 : ease(x)
    if (v.turnOver) out.turn += 180 * f
    if (v.rotate) out.rotate += v.rotate * f
  }
  return out
}

const ease = (x: number) => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x)

/**
 * Playback from s = `from` to s = `to` (fold when `to` > `from`, unfold when less), each step at
 * its duration times `pace`, resting `hold` ms at the end of each step passed strictly between
 * the two. The unfold is the fold's timeline run backwards: the same steps, the same rests.
 */
export function playModel(m: Model, options: { from?: number; to?: number; pace?: number } = {}): Playback {
  const n = m.steps.length
  const from = Math.min(n, Math.max(0, options.from ?? 0))
  const to = Math.min(n, Math.max(0, options.to ?? n))
  const pace = options.pace ?? 1
  const lo = Math.min(from, to), hi = Math.max(from, to)
  const dir: 1 | -1 = to >= from ? 1 : -1
  // The forward timeline over [lo, hi]: [s0, s1, ms] pieces, a rest when s0 === s1
  const pieces: [number, number, number][] = []
  for (let k = 0; k < n; k++) {
    const a = Math.max(lo, k), b = Math.min(hi, k + 1)
    if (b <= a) continue
    pieces.push([a, b, (b - a) * m.steps[k]!.duration * pace])
    const hold = m.steps[k]!.hold ?? 0
    if (hold > 0 && k + 1 > lo && k + 1 < hi) pieces.push([k + 1, k + 1, hold * pace])
  }
  const duration = pieces.reduce((t, p) => t + p[2], 0)
  const forwardAt = (ms: number): number => {
    let t = Math.min(duration, Math.max(0, ms))
    for (const [a, b, d] of pieces) {
      if (t <= d) return d > 0 ? a + (b - a) * (t / d) : b
      t -= d
    }
    return hi
  }
  return {
    from, to, duration,
    frame(ms: number): PlayFrame {
      const done = ms >= duration
      // The ends are exact: summing the pieces' durations back off can leave s a rounding short of them
      const s = done ? to : ms <= 0 ? from : dir > 0 ? forwardAt(ms) : forwardAt(duration - ms)
      // At the end of the run the caption is the step just played
      const step = done && n ? (dir > 0 ? Math.max(0, Math.ceil(to - 1e-9) - 1) : Math.min(n - 1, Math.floor(to + 1e-9))) : stepPlaying(m, s, dir)
      return { s, step, caption: captionOf(m, step), view: viewAt(m, s) }
    },
  }
}
