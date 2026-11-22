// The WebGL driver's stage: a renderer on a canvas, a camera at arm's length, the one light, an
// ambient fill and a shadow floor at the sheet plane (docs/study/02-paper-on-a-screen.md cues 1,
// 3 and 4; D5, D14, D15). `stage(canvas, { width, height })` frames a sheet of that size with a bleed
// around it (a flap swinging about its crease reaches past the box); `add(handle)` puts a
// `buildFold` handle on it, centered; `play(handle)` runs the handle's t on
// requestAnimationFrame, the schedule's easing being applied per crease by `pose()`;
// `model(m)` builds a model (D19) once and plays its s, step by step, at the steps' own pace.
//
// The light is the style's direction (page coordinates, toward the light) with ka and kd as the
// ambient and directional intensities (times pi: three's Lambert divides by it), and the canvas
// is drawn with no output encoding, so a face shows `tone()` exactly (scene.ts). The shadow is
// contact hardening (contact.ts, D15): sharp where a flap meets the sheet, softening and paling
// with the gap, by `penumbra()`, the law the CSS driver draws with.
import {
  AmbientLight,
  DirectionalLight,
  Group,
  LinearSRGBColorSpace,
  Mesh,
  NoToneMapping,
  BasicShadowMap,
  PCFShadowMap,
  type ShadowMapType,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShadowMaterial,
  WebGLRenderer,
} from 'three'
import type { Fold } from '../core/fold.ts'
import type { Loop } from '../core/loop.ts'
import { modelPose, modelTime, type Model } from '../core/model.ts'
import { pose, type Pose } from '../core/pose.ts'
import { hingeTree } from '../core/tree.ts'
import { together, type Schedule } from '../core/schedule.ts'
import { penumbra, shadowAt, style as makeStyle, type Style, type StyleOverrides } from '../core/style.ts'
import { contactMaterial, contactUniforms } from './contact.ts'
import { buildFold, buildModel, type BuildOptions, type FoldHandle, type ModelBuildOptions, type ModelHandle } from './scene.ts'

export interface StageOptions {
  /** The sheet's size in sheet units (px): what the canvas frames, plus the bleed. */
  width: number
  height: number
  /** The margin around the sheet the canvas also shows, [x, y] per side; `bleedFor(fold)` computes one. */
  bleed?: [number, number]
  /** The light and the shadows come from the style. */
  style?: Style | StyleOverrides
  /** The camera's distance; 2.2 times the width, never under 1000, as the CSS driver's perspective. */
  perspective?: number
  /** Capped at 2; the window's devicePixelRatio by default. */
  pixelRatio?: number
  /** The shadow map's size. 1024 by default. */
  shadowMap?: number
  /** The shadow filter: 'soft' (contact hardening, the default: sharp at the crease, softer with the gap, D15) or 'pcf' (three's PCFShadowMap with one radius from the highest face, cheaper). */
  shadowFilter?: 'soft' | 'pcf'
  /** A renderer to draw with instead of making one on the canvas (a test, a shared context). */
  renderer?: WebGLRenderer
}

export interface Stage {
  readonly renderer: WebGLRenderer
  readonly scene: Scene
  readonly camera: PerspectiveCamera
  readonly light: DirectionalLight
  readonly ambient: AmbientLight
  readonly floor: Mesh
  /** The group the handles hang in: the sheet's top left corner, so the sheet's center is the scene's origin. */
  readonly content: Group
  readonly style: Style
  add(handle: FoldHandle): void
  remove(handle: FoldHandle): void
  /** Sets the drawing buffer to w x h CSS px (the canvas's box). */
  resize(w: number, h: number): void
  render(): void
  /** Runs the handle from its t to `to` (1 open, 0 closed) over `duration` ms (the schedule's total by default, scaled by the distance), then calls `onDone`; resolves at the end. Under reduced motion it jumps. */
  play(handle: FoldHandle, duration?: number, onDone?: () => void, to?: 0 | 1): Promise<void>
  /** Stops a running play where it is. */
  stop(): void
  /** Plays a loop (D18): each step built with `buildFold`, driven by `set(t)` and rendered every frame, the groups rebuilt at the flat swap between steps. Starts at once. The loop's sheet must be the stage's. */
  loop(loop: Loop, options?: StageLoopOptions): StageLoop
  /** Puts a model (D19) on the stage: built once with `buildModel`, at `options.at` (0, flat, by default), played step by step with the returned `play`. The model's sheet must be the stage's. */
  model(model: Model, options?: StageModelOptions): StageModel
  /** Disposes the renderer (when the stage made it), the floor and the shadow map, and destroys a running loop or model; the handles are their own. */
  dispose(): void
}

export interface StageModelOptions extends ModelBuildOptions {
  /** A multiplier on every step's duration, as the CSS driver's: 4 plays four times as slow (the playground's slow toggle), 0.5 twice as fast. 1 by default. */
  pace?: number
  /** The clock, ms; `performance.now` by default (a test passes a fake). */
  now?: () => number
}

export interface StageModel {
  readonly handle: ModelHandle
  /** The model's s: 0 the flat sheet, k the end of step k. */
  readonly s: number
  readonly playing: boolean
  /** Puts the model at s and renders, cancelling a running play. */
  set(s: number): void
  /** Runs s from `from` (the current s by default) to `to` (the last step's end by default), each step at its own duration over the pace, or linearly over `duration` ms when given; resolves on arrival. Under reduced motion it jumps. A new play, set or stop cancels it, resolving it where it stands. */
  play(from?: number, to?: number, duration?: number): Promise<void>
  /** Stops a running play where it is. */
  stop(): void
  /** Cancels a play, removes and disposes the handle. */
  destroy(): void
}

export interface StageLoopOptions extends BuildOptions {
  /** The clock, ms; `performance.now` by default (a test passes a fake). */
  now?: () => number
}

export interface StageLoop {
  /** The index of the step on the stage. */
  readonly step: number
  /** The step's t: 1 flat, 0 closed. */
  readonly t: number
  /** The step's handle; undefined once destroyed. */
  readonly handle: FoldHandle | undefined
  readonly running: boolean
  /** Lets the playing step run to the loop's next flat moment and resolves there, flat; at once when not running. */
  stop(): Promise<void>
  /** Cancels the loop, removes and disposes its handle. */
  destroy(): void
}

/** The camera distance for a sheet of width w: 2.2 widths, never under 1000 (02, cue 4). */
export const distanceFor = (w: number) => Math.max(1000, 2.2 * w)

/**
 * The bleed a fold needs on each side so every face stays on the canvas through the motion:
 * the poses at `samples` times, projected from the camera's distance onto the sheet plane,
 * plus the shadow's drift under the light and its blur at the highest lift. From the core's poses; nothing guessed.
 */
export function bleedFor(fold: Fold, { schedule = fold.schedule ?? together(fold), perspective, samples = 24, style }: { schedule?: Schedule; perspective?: number; samples?: number; style?: Style | StyleOverrides } = {}): [number, number] {
  return bleedOf(fold, Array.from({ length: samples + 1 }, (_, i) => pose(fold, i / samples, schedule)), perspective, style)
}

/** `bleedFor` for a model (D19): its poses at `samples` points through every step, from the flat sheet to the finished model. */
export function bleedForModel(m: Model, { perspective, samples = 8, style }: { perspective?: number; samples?: number; style?: Style | StyleOverrides } = {}): [number, number] {
  const tree = hingeTree(m)
  const poses: Pose[] = [modelPose(m, 0, tree)]
  for (let k = 0; k < m.steps.length; k++) for (let i = 1; i <= samples; i++) poses.push(modelPose(m, k + i / samples, tree))
  return bleedOf(m, poses, perspective, style)
}

function bleedOf(fold: Fold, poses: Pose[], perspective: number | undefined, style: Style | StyleOverrides | undefined): [number, number] {
  const W = fold.sheet.width, H = fold.sheet.height
  const s = makeStyle(style as StyleOverrides | undefined)
  const d = perspective ?? distanceFor(W)
  const [lx, ly, lz] = s.light.direction
  const cx = W / 2, cy = H / 2
  let mx = 0, my = 0, top = 0
  for (const p of poses) {
    for (const f of fold.faces) {
      if (f.page) continue
      for (const [x, y, z] of p.faces[f.id]!.pts) {
        const k = d / Math.max(1, d - z)
        const px = cx + (x - cx) * k, py = cy + (y - cy) * k
        // Where the point's shadow falls on the sheet
        const hz = Math.max(0, z)
        top = Math.max(top, hz)
        const sx = x - lx / lz * hz, sy = y - ly / lz * hz
        for (const [ax, ay] of [[px, py], [sx, sy]] as const) {
          mx = Math.max(mx, -ax, ax - W)
          my = Math.max(my, -ay, ay - H)
        }
      }
    }
  }
  // The shadow's soft edge reaches about three standard deviations past its shape at the highest lift
  const blur = 3 * shadowSoftness(top, s)
  return [Math.ceil(mx + blur), Math.ceil(my + blur)]
}

/** The combined opacity of the resting shadow pair, contact over ambient: what the floor shows under a face's full shadow. */
export const restingShadow = (s: Style) => {
  const r = shadowAt(0, s)
  return 1 - (1 - r.contact.opacity) * (1 - r.ambient.opacity)
}

/** How much of a face's direct light a shadow takes: tuned so a shadow on a face darkens it as much as the floor's shadow darkens the page. */
export const SHADOW_INTENSITY = 0.5

/** The shadow's blur radius (a standard deviation, sheet px) a gap of `height` gives, `penumbra()`'s: the contact layer's at touchdown, widening with the gap. */
export function shadowSoftness(height: number, s: Style): number {
  return penumbra(height, s).sigma
}

/** What the stage needs of a handle it draws, a fold's or a model's: its root and how high it reaches. */
type Drawn = Pick<FoldHandle, 'root' | 'height'>

export function stage(canvas: HTMLCanvasElement | OffscreenCanvas, options: StageOptions): Stage {
  const style = makeStyle(options.style as StyleOverrides | undefined)
  const W = options.width, H = options.height
  const [bx, by] = options.bleed ?? [0, 0]
  const vw = W + 2 * bx, vh = H + 2 * by
  const dist = options.perspective ?? distanceFor(W)
  const win = (canvas as HTMLCanvasElement).ownerDocument?.defaultView ?? (typeof window === 'undefined' ? undefined : window)
  const own = !options.renderer
  const renderer = options.renderer ?? new WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true })
  renderer.setPixelRatio(Math.min(2, options.pixelRatio ?? win?.devicePixelRatio ?? 1))
  renderer.setClearColor(0x000000, 0)
  renderer.outputColorSpace = LinearSRGBColorSpace
  renderer.toneMapping = NoToneMapping
  // Off (the style's `shadows.on`), there is no shadow map and no floor to catch one
  const shadowsOn = style.shadows.on
  renderer.shadowMap.enabled = shadowsOn
  const pcf = options.shadowFilter === 'pcf'
  const filter: ShadowMapType = pcf ? PCFShadowMap : BasicShadowMap
  renderer.shadowMap.type = filter

  const scene = new Scene()
  // The camera looks straight at the sheet's center from arm's length; its view of the sheet plane is the bled canvas exactly
  const camera = new PerspectiveCamera(2 * Math.atan(vh / 2 / dist) * 180 / Math.PI, vw / vh, dist / 10, dist * 4)
  camera.position.set(0, 0, dist)
  camera.lookAt(0, 0, 0)

  const [lx, ly, lz] = style.light.direction
  const light = new DirectionalLight(0xffffff, style.light.diffuse * Math.PI)
  light.position.set(lx, -ly, lz).normalize().multiplyScalar(dist)
  light.castShadow = shadowsOn
  const size = options.shadowMap ?? 1024
  light.shadow.mapSize.set(size, size)
  const ext = Math.hypot(vw, vh) / 2
  light.shadow.camera.left = -ext
  light.shadow.camera.right = ext
  light.shadow.camera.top = ext
  light.shadow.camera.bottom = -ext
  light.shadow.camera.near = dist / 4
  light.shadow.camera.far = dist * 2
  light.shadow.bias = -0.0005
  light.shadow.normalBias = 0.5
  light.shadow.intensity = SHADOW_INTENSITY
  light.shadow.blurSamples = 32
  light.shadow.camera.updateProjectionMatrix()
  const ambient = new AmbientLight(0xffffff, style.light.ambient * Math.PI)
  scene.add(light, light.target, ambient)

  // The page under the sheet catches the shadows, a hair below it so a resting face never fights it
  const floor = new Mesh(new PlaneGeometry(vw, vh), new ShadowMaterial({ opacity: Math.min(1, restingShadow(style) / SHADOW_INTENSITY), transparent: true, depthWrite: false }))
  floor.position.z = -0.5
  floor.receiveShadow = shadowsOn
  floor.visible = shadowsOn
  scene.add(floor)
  // The contact-hardening shadow, read by the floor and by each handle's root face (the receivers)
  const contact = contactUniforms(style)
  contact.oriShadowRange.value = light.shadow.camera.far - light.shadow.camera.near
  if (!pcf) contactMaterial(floor.material as ShadowMaterial, contact)
  const receive = (handle: Drawn) => {
    if (pcf) return
    handle.root.traverse((o) => {
      const m = o as Mesh
      if (!m.isMesh || !m.receiveShadow) return
      for (const x of Array.isArray(m.material) ? m.material : [m.material]) contactMaterial(x, contact)
    })
  }

  const content = new Group()
  content.position.set(-W / 2, H / 2, 0)
  scene.add(content)
  const handles = new Set<Drawn>()
  const texel = (2 * ext) / size
  contact.oriShadowTexel.value = texel

  const render = () => {
    let h = 0
    for (const x of handles) h = Math.max(h, x.height)
    // pcf: one radius from the highest face; soft: the blocker search reaches the widest penumbra a face this high casts
    if (pcf) light.shadow.radius = Math.max(1, shadowSoftness(h, style) / texel)
    else contact.oriShadowSoft.value[2] = 2 * shadowSoftness(h, style) + style.shadows.contact.blur
    renderer.render(scene, camera)
  }

  let raf = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let pending: (() => void) | undefined
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())
  const request = (fn: (ms: number) => void) => {
    if (win?.requestAnimationFrame) raf = win.requestAnimationFrame(fn)
    else timer = setTimeout(() => fn(now()), 16)
  }
  const stop = () => {
    if (raf && win?.cancelAnimationFrame) win.cancelAnimationFrame(raf)
    if (timer) clearTimeout(timer)
    raf = 0
    timer = undefined
    const p = pending
    pending = undefined
    p?.()
  }
  const reduced = () => !!win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches

  const play = (handle: FoldHandle, duration = handle.schedule.total, onDone?: () => void, to: 0 | 1 = 1): Promise<void> => {
    stop()
    return new Promise<void>((resolve) => {
      const finish = () => { onDone?.(); resolve() }
      const from = handle.t
      if (reduced() || from === to) { handle.set(to); render(); finish(); return }
      const span = Math.abs(to - from) * duration
      const t0 = now()
      pending = resolve
      const tick = () => {
        const x = Math.min(1, (now() - t0) / Math.max(1, span))
        handle.set(from + (to - from) * x)
        render()
        if (x >= 1) { raf = 0; pending = undefined; finish(); return }
        request(tick)
      }
      request(tick)
    })
  }

  const loops = new Set<StageLoop>()
  const playLoop = (lp: Loop, options: StageLoopOptions = {}): StageLoop => {
    const { now: clock, ...build } = options
    const time = clock ?? now
    for (const s of lp.steps) {
      if (s.fold.sheet.width !== W || s.fold.sheet.height !== H) throw new Error(`the loop's sheet is ${s.fold.sheet.width} x ${s.fold.sheet.height}, the stage's ${W} x ${H}`)
    }
    let step = 0
    let handle: FoldHandle | undefined
    let running = true
    let stopAt: number | undefined
    let stopped: (() => void) | undefined
    let frame = 0
    let wait: ReturnType<typeof setTimeout> | undefined
    const show = (i: number) => {
      if (handle) { handles.delete(handle); content.remove(handle.root); handle.dispose() }
      step = i
      const s = lp.steps[i]!
      handle = buildFold(s.fold, { ...build, schedule: s.schedule })
      handle.set(1)
      handles.add(handle)
      receive(handle)
      content.add(handle.root)
    }
    const cancelFrame = () => {
      if (frame && win?.cancelAnimationFrame) win.cancelAnimationFrame(frame)
      if (wait) clearTimeout(wait)
      frame = 0
      wait = undefined
    }
    const next = (fn: () => void) => {
      if (win?.requestAnimationFrame) frame = win.requestAnimationFrame(fn)
      else wait = setTimeout(fn, 16)
    }
    const finish = () => {
      cancelFrame()
      running = false
      stopAt = undefined
      const done = stopped
      stopped = undefined
      done?.()
    }
    show(0)
    render()
    const t0 = time()
    const tick = () => {
      if (!handle) return
      const ms = time() - t0
      if (stopAt !== undefined && ms >= stopAt) { handle.set(1); render(); finish(); return }
      const a = lp.at(ms)
      if (a.step !== step) show(a.step)
      handle!.set(a.t)
      render()
      next(tick)
    }
    if (reduced()) running = false
    else next(tick)
    const self: StageLoop = {
      get step() { return step },
      get t() { return handle?.t ?? 1 },
      get handle() { return handle },
      get running() { return running },
      stop() {
        if (!running) return Promise.resolve()
        if (stopAt === undefined) stopAt = lp.nextFlat(time() - t0)
        return new Promise<void>((resolve) => {
          const prev = stopped
          stopped = () => { prev?.(); resolve() }
        })
      },
      destroy() {
        finish()
        loops.delete(self)
        if (handle) { handles.delete(handle); content.remove(handle.root); handle.dispose() }
        handle = undefined
      },
    }
    loops.add(self)
    return self
  }

  const models = new Set<StageModel>()
  const showModel = (m: Model, options: StageModelOptions = {}): StageModel => {
    const { now: clock, pace = 1, ...build } = options
    const time = clock ?? now
    if (m.sheet.width !== W || m.sheet.height !== H) throw new Error(`the model's sheet is ${m.sheet.width} x ${m.sheet.height}, the stage's ${W} x ${H}`)
    if (!(pace > 0)) throw new Error(`the pace must be positive, not ${pace}`)
    // Built once: every step is the same faces on the same hinge tree, only the angles change
    const handle = buildModel(m, build)
    const end = m.steps.length
    const clamp = (s: number) => Math.min(end, Math.max(0, s))
    handles.add(handle)
    receive(handle)
    content.add(handle.root)
    render()
    // Its own frame, not the stage's: a model playing does not stop a fold the stage plays beside it
    let frame = 0
    let wait: ReturnType<typeof setTimeout> | undefined
    let pending: (() => void) | undefined
    let alive = true
    const next = (fn: () => void) => {
      if (win?.requestAnimationFrame) frame = win.requestAnimationFrame(fn)
      else wait = setTimeout(fn, 16)
    }
    const cancel = () => {
      if (frame && win?.cancelAnimationFrame) win.cancelAnimationFrame(frame)
      if (wait) clearTimeout(wait)
      frame = 0
      wait = undefined
      const p = pending
      pending = undefined
      p?.()
    }
    const self: StageModel = {
      handle,
      get s() { return handle.s },
      get playing() { return pending !== undefined },
      set(s) {
        cancel()
        handle.set(clamp(s))
        render()
      },
      play(from = handle.s, to = end, duration) {
        cancel()
        const a = clamp(from), b = clamp(to)
        return new Promise<void>((resolve) => {
          if (!alive) { resolve(); return }
          if (reduced() || a === b) { handle.set(b); render(); resolve(); return }
          handle.set(a)
          render()
          const t0 = time()
          pending = resolve
          // At the steps' own pace each step takes its own duration (a long flap slower than a short one, D4); a given
          // duration is linear in s, for a caller that keeps time with something else
          const tick = () => {
            const ms = time() - t0
            const x = duration === undefined ? 0 : Math.min(1, ms / Math.max(1, duration))
            const s = duration === undefined ? modelTime(m, a, b, ms / pace) : x >= 1 ? b : a + (b - a) * x
            handle.set(s)
            render()
            if (s === b) { frame = 0; wait = undefined; pending = undefined; resolve(); return }
            next(tick)
          }
          next(tick)
        })
      },
      stop: cancel,
      destroy() {
        cancel()
        alive = false
        models.delete(self)
        handles.delete(handle)
        content.remove(handle.root)
        handle.dispose()
      },
    }
    models.add(self)
    return self
  }

  return {
    renderer,
    scene,
    camera,
    light,
    ambient,
    floor,
    content,
    style,
    add(handle) { handles.add(handle); receive(handle); content.add(handle.root) },
    remove(handle) { handles.delete(handle); content.remove(handle.root) },
    resize(w, h) {
      renderer.setSize(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)), false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    },
    render,
    play,
    stop,
    loop: playLoop,
    model: showModel,
    dispose() {
      stop()
      for (const l of [...loops]) l.destroy()
      for (const x of [...models]) x.destroy()
      for (const h of handles) content.remove(h.root)
      handles.clear()
      floor.geometry.dispose()
      ;(floor.material as ShadowMaterial).dispose()
      light.shadow.map?.dispose()
      if (own) renderer.dispose()
    },
  }
}
