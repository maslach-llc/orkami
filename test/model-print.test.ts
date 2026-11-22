// A picture printed on a model (doc 15, D17 on D19): on both drivers each face carries the part of
// the picture under it on the flat sheet, so at s = 0 the faces join into the whole picture with no
// seam, and folding moves each part with its face. WebGL: the fronts' UVs against the world
// positions at s = 0. CSS: each printed front's paper is the whole sheet at the sheet's origin,
// wearing the picture in its rect.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DataTexture, RGBAFormat, Vector3, type MeshLambertMaterial } from 'three'
import { libraryModel } from '../src/core/library.ts'
import type { Model } from '../src/core/model.ts'
import { preliminaryKite } from '../src/core/models/index.ts'
import { printRect, printUv } from '../src/core/print.ts'
import { cssModelRefusal, mountModel } from '../src/css/model.ts'
import { buildModel, stage } from '../src/three/index.ts'
import type { WebGLRenderer } from 'three'
import { block, type FakeElement } from './fake-dom.ts'

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`)
const fake = () => ({ setPixelRatio() {}, setClearColor() {}, shadowMap: {}, render() {}, setSize() {}, dispose() {} } as unknown as WebGLRenderer)
const px = (n: number) => `${+n.toFixed(4)}px`

/** The UVs of every printed front at s against its world position: the sheet point it lies over, in the picture's rect. */
function checkUvs(m: Model, image: { width: number; height: number }, fit?: 'cover' | 'contain') {
  const tex = new DataTexture(new Uint8Array(image.width * image.height * 4), image.width, image.height, RGBAFormat)
  const h = buildModel(m, { print: { image: tex, ...(fit ? { fit } : {}) } })
  return h.ready.then(() => {
    const r = printRect(m.sheet, image, fit)
    assert.deepEqual(h.printRect, r)
    const sheet = m.faces.filter(f => !f.page)
    let printed = 0
    // At the flat sheet each vertex lies over its own sheet point: the parts tile the picture
    h.set(0)
    const uvs = new Map<string, number[]>()
    for (const f of sheet) {
      const mesh = h.faces.get(f.id)!
      const mat = mesh.material as MeshLambertMaterial
      if (f.slot) { assert.ok(!mat.defines?.ORI_PRINT, `${f.id} has a slot and keeps its tone`); continue }
      assert.ok(mat.defines && 'ORI_PRINT' in mat.defines, `${f.id} is printed`)
      printed++
      const pos = mesh.geometry.getAttribute('position'), uv = mesh.geometry.getAttribute('uv')
      const row: number[] = []
      for (let i = 0; i < pos.count; i++) {
        const v = new Vector3(pos.getX(i), pos.getY(i), 0).applyMatrix4(mesh.matrixWorld)
        const [u, w] = printUv([v.x, -v.y], r)
        near(uv.getX(i), u, 1e-6)
        near(uv.getY(i), w, 1e-6)
        row.push(uv.getX(i), uv.getY(i))
      }
      uvs.set(f.id, row)
    }
    assert.ok(printed > 0)
    // Folded, the picture stays printed on the paper: the UVs do not move
    h.set(m.steps.length)
    for (const [id, row] of uvs) {
      const uv = h.faces.get(id)!.geometry.getAttribute('uv')
      row.forEach((x, i) => near(i % 2 ? uv.getY(i >> 1) : uv.getX(i >> 1), x, 0))
    }
    h.dispose()
  })
}

test('WebGL: at s = 0 the kite\'s printed fronts join into the whole picture, cover and contain', async () => {
  const m = preliminaryKite(240)
  await checkUvs(m, { width: 240, height: 240 })
  await checkUvs(m, { width: 400, height: 200 })
  await checkUvs(m, { width: 400, height: 200 }, 'contain')
})

test('WebGL: the fox face and the swan land on the picture at s = 0', async () => {
  await checkUvs(libraryModel('foxFace', 240), { width: 300, height: 300 })
  await checkUvs(libraryModel('swan', 240), { width: 320, height: 240 })
})

test('WebGL: the stage passes the print to the model it builds', async () => {
  const m = preliminaryKite(240)
  const tex = new DataTexture(new Uint8Array(4 * 120 * 60), 120, 60, RGBAFormat)
  const st = stage({} as HTMLCanvasElement, { width: 240, height: 240, renderer: fake() })
  const sm = st.model(m, { at: 3, print: { image: tex } })
  await sm.handle.ready
  assert.deepEqual(sm.handle.printRect, printRect(m.sheet, { width: 120, height: 60 }))
  const mat = sm.handle.faces.get(m.root)!.material as MeshLambertMaterial
  assert.ok(mat.defines && 'ORI_PRINT' in mat.defines)
  st.dispose()
})

/** The printed fronts' papers: a front side whose paper wears the picture. */
const printedPapers = (el: FakeElement) => el.querySelectorAll('.ori-side.front').map(side => ({ side, paper: side.children.find(c => c.classList.contains('ori-face'))! }))

test('CSS: the fox fits the CSS driver and its fronts wear the picture placed on the whole sheet', async () => {
  const m = libraryModel('foxFace', 240)
  assert.equal(cssModelRefusal(m), null)
  const { el, doc } = block(240, 240)
  doc.imageSize = [480, 240]
  const h = mountModel(el, m, { print: { image: '/sample/print.svg', position: [0, 0.5] } })
  // Before decoding the picture is the sheet itself
  assert.deepEqual(h.printRect, { x: 0, y: 0, w: 240, h: 240 })
  await h.ready
  const r = printRect(m.sheet, { width: 480, height: 240 }, 'cover', [0, 0.5])
  assert.deepEqual(h.printRect, r)
  const fronts = printedPapers(el)
  assert.equal(fronts.length, m.faces.filter(f => !f.page).length)
  for (const { side, paper } of fronts) {
    const face = m.faces.find(f => f.id === side.dataset.face)!
    if (face.slot) continue
    // The paper is the whole sheet with its origin at the sheet's (the side sits at the face's box, the paper back at -box) ...
    near(parseFloat(side.style.left) + parseFloat(paper.style.left), 0, 1e-3)
    near(parseFloat(side.style.top) + parseFloat(paper.style.top), 0, 1e-3)
    assert.equal(paper.style.width, '240px')
    assert.equal(paper.style.height, '240px')
    // ... and the picture lies in its rect on it, the same for every face: the parts join at s = 0
    assert.equal(paper.style.backgroundImage, 'var(--ori-grain), url("/sample/print.svg")')
    assert.equal(paper.style.backgroundSize, `96px 96px, ${px(r.w)} ${px(r.h)}`)
    assert.equal(paper.style.backgroundPosition, `0px 0px, ${px(r.x)} ${px(r.y)}`)
    assert.equal(paper.style.backgroundRepeat, 'repeat, no-repeat')
  }
  // The backs keep the paper's back tone
  for (const back of el.querySelectorAll('.ori-side.back')) {
    const paper = back.children.find(c => c.classList.contains('ori-face'))!
    assert.ok(!paper.style.backgroundImage.includes('url('))
  }
  h.destroy()
})

test('CSS: a picture that fails to decode rejects ready; no print leaves the tones', async () => {
  const m = preliminaryKite(240)
  const { el, doc } = block(240, 240)
  doc.imageFails = true
  const h = mountModel(el, m, { print: { image: 'missing.png' } })
  await assert.rejects(h.ready)
  h.destroy()
  const plain = mountModel(el, m)
  assert.equal(plain.printRect, undefined)
  for (const { paper } of printedPapers(el)) assert.ok(paper.style.backgroundImage.includes('linear-gradient('))
  await plain.ready
  plain.destroy()
})
