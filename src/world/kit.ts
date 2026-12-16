// Shared building blocks for the 3D world: seeded randomness, noise, canvas textures, terrain, vegetation, buildings, models.
// Only imported (via engine.ts) from a dynamic import, so three stays out of the main bundle.
import * as THREE from 'three'
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Sky } from 'three/addons/objects/Sky.js'

export { THREE }
export const CAST = new THREE.Vector3(2.1, 0, 0) // where the robot + avatar stand
export const EYE = new THREE.Vector3(0.6, 1.55, 5.6) // default camera spot (x is adjusted per aspect)

export const rng = (seed = 1) => () => { // mulberry32: same world every visit
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const perlin = new ImprovedNoise()
export const noise = (x: number, y: number, z = 0.5) => perlin.noise(x, y, z)
export const fbm = (x: number, z: number, oct = 4, y = 0.37) => {
  let a = 1, f = 1, s = 0
  for (let i = 0; i < oct; i++) { s += noise(x * f, y + i * 7.1, z * f) * a; a *= 0.5; f *= 2.03 }
  return s
}
/** HSL in sRGB terms (three's setHSL defaults to linear, which washes colours out). */
export const hsl = (h: number, s: number, l: number) => new THREE.Color().setHSL(h, s, l, THREE.SRGBColorSpace)
export const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
/** 0 near the cast and camera (keeps the stage flat and clear), 1 further out. */
export const away = (x: number, z: number, r0 = 7, r1 = 22) =>
  Math.min(smooth(r0, r1, Math.hypot(x - CAST.x, z - CAST.z)), smooth(r0 * 0.6, r1, Math.hypot(x - EYE.x, z - EYE.z)))

// ---------- canvas textures ----------
type Draw = (g: CanvasRenderingContext2D, w: number, h: number, r: () => number) => void
export function canvasTex(w: number, h: number, draw: Draw, { repeat = [1, 1], color = true, seed = 7 } = {}) {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  draw(c.getContext('2d')!, w, h, rng(seed))
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(repeat[0], repeat[1])
  t.anisotropy = 4
  if (color) t.colorSpace = THREE.SRGBColorSpace
  return t
}
const speckle = (g: CanvasRenderingContext2D, w: number, h: number, r: () => number, n: number, a: number, s = 2) => {
  for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${r() * a})`; g.fillRect(r() * w, r() * h, s * r() + 1, s * r() + 1) }
}
/** Grey grain for bump/roughness maps (makes flat surfaces read as material). */
export const grainTex = (repeat = 40) => canvasTex(256, 256, (g, w, h, r) => {
  g.fillStyle = '#808080'; g.fillRect(0, 0, w, h); speckle(g, w, h, r, 9000, 0.35, 3)
}, { repeat: [repeat, repeat], color: false })
export const blocksTex = (base: string, rows: number, cols: number, mortar: string, jitter = 18, repeat = [1, 1]) => canvasTex(512, 512, (g, w, h, r) => {
  g.fillStyle = mortar; g.fillRect(0, 0, w, h)
  const bh = h / rows, bw = w / cols, c = new THREE.Color(base)
  for (let y = 0; y < rows; y++) for (let x = -1; x < cols; x++) {
    const k = 1 + (r() - 0.5) * jitter / 100, off = y % 2 ? bw / 2 : 0
    g.fillStyle = `rgb(${c.r * 255 * k | 0},${c.g * 255 * k | 0},${c.b * 255 * k | 0})`
    g.fillRect(x * bw + off + 1.5, y * bh + 1.5, bw - 3, bh - 3)
  }
  speckle(g, w, h, r, 6000, 0.18)
}, { repeat })
export const plankTex = (base = '#9a6a3f', repeat = [1, 1]) => canvasTex(512, 512, (g, w, h, r) => {
  const c = new THREE.Color(base)
  for (let i = 0; i < 8; i++) {
    const k = 0.85 + r() * 0.3
    g.fillStyle = `rgb(${c.r * 255 * k | 0},${c.g * 255 * k | 0},${c.b * 255 * k | 0})`; g.fillRect(0, i * h / 8, w, h / 8)
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, i * h / 8, w, 2); g.fillRect(r() * w, i * h / 8, 2, h / 8)
    for (let j = 0; j < 30; j++) { g.fillStyle = `rgba(60,30,10,${r() * 0.15})`; g.fillRect(0, i * h / 8 + r() * h / 8, w, 1) }
  }
}, { repeat })
/** Facade: wall colour with a grid of windows; `lit` gives the emissive twin (night lights). */
export const facadeTex = (wall: string, glass: string, lit: boolean, seed = 3) => canvasTex(256, 256, (g, w, h, r) => {
  g.fillStyle = lit ? '#000' : wall; g.fillRect(0, 0, w, h)
  for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) {
    const on = r() < 0.45
    g.fillStyle = lit ? (on ? (r() < 0.7 ? '#ffd9a0' : '#bfe6ff') : '#000') : glass
    g.fillRect(x * 64 + 10, y * 32 + 7, 44, 20)
  }
  g.fillStyle = lit ? '#000' : wall; g.fillRect(0, 0, 3, 3) // roof sample pixel
}, { seed })
export const glowTex = (inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') => canvasTex(128, 128, (g, w) => {
  const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2)
  gr.addColorStop(0, inner); gr.addColorStop(1, outer); g.fillStyle = gr; g.fillRect(0, 0, w, w)
})
export const puffTex = () => canvasTex(128, 128, (g, w, _h, r) => {
  for (let i = 0; i < 14; i++) {
    const x = w * (0.3 + r() * 0.4), y = w * (0.3 + r() * 0.4), rad = w * (0.12 + r() * 0.18)
    const gr = g.createRadialGradient(x, y, 0, x, y, rad)
    gr.addColorStop(0, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, w)
  }
})
/** Equirectangular planet texture from 3D noise (no seams). */
export function planetTex(kind: 'earth' | 'gas' | 'clouds', w = 512) {
  return canvasTex(w, w / 2, (g, W, H) => {
    const img = g.createImageData(W, H)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const lon = x / W * Math.PI * 2, lat = (y / H - 0.5) * Math.PI
      const px = Math.cos(lat) * Math.cos(lon), py = Math.sin(lat), pz = Math.cos(lat) * Math.sin(lon)
      let c: number[], a = 255
      if (kind === 'earth') {
        const n = noise(px * 1.6 + 3, py * 1.6, pz * 1.6) + 0.5 * noise(px * 4, py * 4 + 9, pz * 4) + 0.25 * noise(px * 9, py * 9, pz * 9 + 2)
        const d = n + 0.12 * noise(px * 22, py * 22, pz * 22), lat2 = Math.abs(py)
        if (lat2 + d * 0.1 > 0.88) c = [232, 238, 244]
        else if (d > 0.08) { // land: green near the equator/coasts, dry/brown inland, darker with detail
          const dry = Math.min(1, Math.max(0, (d - 0.2) * 2.5 + (lat2 < 0.45 && lat2 > 0.2 ? 0.4 : 0))), k = 0.85 + 0.3 * noise(px * 30, py * 30, pz * 30)
          c = [(58 + dry * 110) * k, (92 + dry * 50) * k, (46 + dry * 30) * k]
        } else { const sh = Math.max(0, 1 + d * 5); c = [12 + sh * 25, 40 + sh * 60, 92 + sh * 70] }
      } else if (kind === 'gas') {
        const b = Math.sin(py * 18 + noise(px * 3, py * 3, pz * 3) * 3)
        c = [200 + b * 30, 160 + b * 30, 110 + b * 20]
      } else {
        const n = noise(px * 3, py * 3 + 5, pz * 3) + 0.5 * noise(px * 7, py * 7, pz * 7)
        c = [255, 255, 255]; a = Math.max(0, Math.min(255, (n - 0.05) * 600))
      }
      const i = (y * W + x) * 4
      img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = a
    }
    g.putImageData(img, 0, 0)
  })
}

// ---------- geometry ----------
/** Adds a solid vertex colour (with a little per-vertex variation) and drops uvs so parts can be merged. */
export function paint(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, vary = 0.08, r = Math.random) {
  const g = geo.index ? geo.toNonIndexed() : geo
  g.deleteAttribute('uv')
  const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) { const k = 1 + (r() - 0.5) * vary * 2; a[i * 3] = c.r * k; a[i * 3 + 1] = c.g * k; a[i * 3 + 2] = c.b * k }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3))
  return g
}
/** Noise-displace an (indexed) geometry so shapes look organic, then recompute smooth normals. */
export function lumpy(src: THREE.BufferGeometry, amt: number, freq = 1.5, seed = 0) {
  src.deleteAttribute('normal'); src.deleteAttribute('uv')
  const geo = mergeVertices(src) // shared vertices -> smooth, organic shading instead of facets
  const p = geo.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    p.setXYZ(i, x + noise(x * freq + seed, y * freq, z * freq) * amt, y + noise(y * freq, z * freq + seed, x * freq) * amt, z + noise(z * freq, x * freq, y * freq + seed) * amt)
  }
  geo.computeVertexNormals()
  return geo
}
export const at = (geo: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
  geo.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z)
export const merge = (gs: THREE.BufferGeometry[]) => mergeGeometries(gs)!
export const vcMat = (o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, ...o })

export function pineGeo(r: () => number, h = 1) {
  const parts = [paint(at(new THREE.CylinderGeometry(0.08, 0.14, 1.2, 6), 0, 0.6, 0), '#4a3324', 0.1, r)]
  for (let i = 0; i < 4; i++) {
    const cone = lumpy(new THREE.ConeGeometry(1.25 - i * 0.24, 1.7 - i * 0.2, 20, 5), 0.14, 2, i)
    parts.push(paint(at(cone, 0, 1.4 + i * 0.85, 0), hsl(0.3 + r() * 0.05, 0.5, 0.1 + r() * 0.05), 0.15, r))
  }
  return merge(parts).scale(h, h, h)
}
export function leafyGeo(r: () => number, h = 1, hue = 0.25) {
  const parts = [paint(at(lumpy(new THREE.CylinderGeometry(0.1, 0.2, 2.2, 7, 3), 0.06, 2), 0, 1.1, 0), '#5a4030', 0.1, r)]
  for (let i = 0; i < 5; i++) {
    const s = 0.9 + r() * 0.6, blob = lumpy(new THREE.IcosahedronGeometry(s, 7), 0.32, 1.3, i * 3)
    parts.push(paint(at(blob, (r() - 0.5) * 1.4, 2.6 + r() * 1.3, (r() - 0.5) * 1.4), hsl(hue + r() * 0.06, 0.55, 0.13 + r() * 0.07), 0.18, r))
  }
  return merge(parts).scale(h, h, h)
}
export function palmGeo(r: () => number, h = 1) {
  const bend = 0.6 + r() * 0.8
  const curve = new THREE.CatmullRomCurve3([0, 1, 2, 3].map(i => new THREE.Vector3(bend * (i / 3) ** 2, i * 1.4, 0)))
  const parts = [paint(new THREE.TubeGeometry(curve, 10, 0.13, 6), '#8a6a48', 0.12, r)]
  const top = curve.getPoint(1)
  for (let i = 0; i < 8; i++) {
    const leaf = new THREE.PlaneGeometry(0.55, 2.6, 1, 6), p = leaf.attributes.position
    for (let j = 0; j < p.count; j++) { const y = p.getY(j) + 1.3; p.setXYZ(j, p.getX(j) * (1 - y / 3), y, -0.18 * y * y) }
    leaf.computeVertexNormals()
    parts.push(paint(at(leaf, top.x, top.y, top.z, 1.1, i * 0.785 + r() * 0.3), hsl(0.27 + r() * 0.05, 0.5, 0.22), 0.15, r))
  }
  return merge(parts).scale(h, h, h)
}
export function cactusGeo(r: () => number, h = 1) {
  const col = '#3f6b3a', cap = (len: number) => new THREE.CapsuleGeometry(0.22, len, 4, 10)
  const parts = [paint(at(cap(2.4), 0, 1.4, 0), col, 0.08, r)]
  for (const s of [-1, 1]) if (r() < 0.8) {
    const y = 1 + r() * 0.8
    parts.push(paint(at(cap(0.5), s * 0.45, y, 0, 0, 0, Math.PI / 2), col, 0.08, r), paint(at(cap(0.8), s * 0.68, y + 0.45, 0), col, 0.08, r))
  }
  return merge(parts).scale(h, h, h)
}
export function rockGeo(seed: number, s = 1, color = '#8a8178') {
  return paint(lumpy(new THREE.IcosahedronGeometry(1, 6), 0.35, 1.1, seed).scale(s, s * 0.7, s), color, 0.1)
}
export const bushGeo = (r: () => number, s = 1) => merge([0, 1, 2].map(i =>
  paint(at(lumpy(new THREE.IcosahedronGeometry(0.5 + r() * 0.3, 5), 0.15, 2, i), (r() - 0.5) * 0.8, 0.35, (r() - 0.5) * 0.8), hsl(0.27 + r() * 0.05, 0.5, 0.13), 0.2, r))).scale(s, s, s)

/** Places `geo` copies via instancing. Each item: [x, y, z, scale, rotY]. */
export function instances(geo: THREE.BufferGeometry, mat: THREE.Material, items: number[][], shadow = false) {
  const m = new THREE.InstancedMesh(geo, mat, items.length), o = new THREE.Object3D()
  items.forEach(([x, y, z, s = 1, ry = 0], i) => { o.position.set(x, y, z); o.scale.setScalar(s); o.rotation.set(0, ry, 0); o.updateMatrix(); m.setMatrixAt(i, o.matrix) })
  m.castShadow = shadow; m.receiveShadow = true
  m.computeBoundingSphere()
  return m
}
/** Random spots in a ring around the stage, avoiding the stage itself. */
export function scatter(r: () => number, n: number, rMin: number, rMax: number, ok: (x: number, z: number) => boolean = () => true) {
  const out: [number, number][] = []
  for (let i = 0; i < n * 6 && out.length < n; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(rMin * rMin + r() * (rMax * rMax - rMin * rMin))
    const x = EYE.x + Math.cos(a) * d, z = EYE.z + Math.sin(a) * d
    if (away(x, z, 4, 6) > 0.5 && ok(x, z)) out.push([x, z])
  }
  return out
}

// ---------- terrain ----------
export type Height = (x: number, z: number) => number
const white = new THREE.Color(1, 1, 1)
export function terrain(height: Height, color: (h: number, slope: number, x: number, z: number) => THREE.Color, o: { size?: number; seg?: number; bump?: THREE.Texture; map?: THREE.Texture; rough?: number; tex?: TexName; texSize?: number } = {}) {
  const size = o.size ?? 700, seg = o.seg ?? 160
  const geo = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2).translate(EYE.x, 0, EYE.z)
  const p = geo.attributes.position, col = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i), p.getZ(i)))
  geo.computeVertexNormals()
  const nrm = geo.attributes.normal
  for (let i = 0; i < p.count; i++) {
    const c = color(p.getY(i), 1 - nrm.getY(i), p.getX(i), p.getZ(i))
    if (o.tex) c.lerp(white, 0.55) // the photo texture carries the colour; vertex colour only tints (rock, snow, height)
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  const m = new THREE.Mesh(geo, vcMat(o.tex ? pbr(o.tex, size / (o.texSize ?? 4)) : { roughness: o.rough ?? 0.95, ...(o.map && { map: o.map }), ...(o.bump && { bumpMap: o.bump, bumpScale: 1.2 }) }))
  m.receiveShadow = true
  return m
}

// ---------- buildings: one merged mesh, window texture tiled to each box's size ----------
export function buildings(list: { x: number; z: number; w: number; d: number; h: number; ry?: number }[], mat: THREE.Material, floorH = 3.2, bayW = 4) {
  const gs = list.map(b => {
    const g = new THREE.BoxGeometry(b.w, b.h, b.d), uv = g.attributes.uv
    for (let i = 0; i < uv.count; i++) {
      const f = Math.floor(i / 4) // faces: +x -x +y -y +z -z
      if (f === 2 || f === 3) uv.setXY(i, 0.003, 0.997)
      else uv.setXY(i, uv.getX(i) * Math.max(1, Math.round((f < 2 ? b.d : b.w) / bayW)), uv.getY(i) * Math.max(1, Math.round(b.h / floorH)) / 8)
    }
    return at(g, b.x, b.h / 2, b.z, 0, b.ry ?? 0)
  })
  const m = new THREE.Mesh(merge(gs), mat)
  m.castShadow = m.receiveShadow = true
  return m
}

// ---------- sky + image-based lighting ----------
export function sky(pmrem: THREE.PMREMGenerator, elevation: number, azimuth: number, o: { turbidity?: number; rayleigh?: number; mie?: number; mieG?: number } = {}) {
  const s = new Sky()
  s.scale.setScalar(5000)
  const u = s.material.uniforms
  u.turbidity.value = o.turbidity ?? 6; u.rayleigh.value = o.rayleigh ?? 1.5
  u.mieCoefficient.value = o.mie ?? 0.005; u.mieDirectionalG.value = o.mieG ?? 0.8
  const sun = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - elevation), THREE.MathUtils.degToRad(azimuth))
  u.sunPosition.value.copy(sun)
  const tmp = new THREE.Scene()
  tmp.add(s)
  const env = pmrem.fromScene(tmp).texture
  tmp.remove(s)
  return { sky: s, sun, env }
}
export function sunLight(dir: THREE.Vector3, color: THREE.ColorRepresentation, intensity: number, span = 9) {
  const l = new THREE.DirectionalLight(color, intensity)
  l.position.copy(CAST).addScaledVector(dir.clone().normalize(), 40)
  l.target.position.copy(CAST)
  l.castShadow = true
  l.shadow.mapSize.set(1024, 1024)
  Object.assign(l.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 1, far: 100 })
  l.shadow.bias = -0.0004; l.shadow.normalBias = 0.03; l.shadow.radius = 3 // soft PCF edges
  return l
}

// ---------- CC0 glTF models (public/world/models, Poly Haven) ----------
const loader = new GLTFLoader()
const cache = new Map<string, Promise<THREE.Object3D>>()
export type ModelName = 'SchoolDesk_01' | 'SchoolChair_01' | 'potted_plant_04' | 'bunsen_burner' | 'vintage_microscope' | 'Barrel_01' |
  'wooden_crate_01' | 'street_lamp_01' | 'painted_wooden_bench' | 'moon_rock_01' | 'moon_rock_03' | 'rock_07' | 'ocean_buoy'
const base = (import.meta.env?.BASE_URL ?? '/') + 'world/models/'
/** Loads a model once, normalised to `height` metres with its base at y=0; resolves to a fresh clone each call. */
export function model(name: ModelName, height: number): Promise<THREE.Object3D> {
  let p = cache.get(name)
  if (!p) {
    p = loader.loadAsync(`${base}${name}/${name}.gltf`).then(g => {
      const o = g.scene, box = new THREE.Box3().setFromObject(o)
      const pivot = new THREE.Group()
      o.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2)
      pivot.add(o)
      pivot.userData.h = box.max.y - box.min.y
      o.traverse(c => { if ((c as THREE.Mesh).isMesh) c.castShadow = c.receiveShadow = true })
      return pivot
    })
    cache.set(name, p)
  }
  return p.then(o => { const c = o.clone(); c.scale.setScalar(height / o.userData.h); return c })
}
/** Adds models to `parent` when they arrive (the world shows without them first). Items: [x, y, z, rotY, height?]. */
export function place(parent: THREE.Object3D, name: ModelName, height: number, items: number[][]) {
  for (const [x, y, z, ry = 0, h = height] of items)
    model(name, h).then(o => { o.position.set(x, y, z); o.rotation.y = ry; parent.add(o) }).catch(() => {}) // decorative: ignore failed loads
}

// ---------- CC0 HDRI skies (public/world/hdri, Poly Haven): 1k .hdr lights the scene, a 2k LDR .jpg is the visible sky ----------
// sun/fog/scale were measured from the 2k HDR when the jpg was made (see LICENSES.md).
const SKIES = {
  cloudy: { file: 'kloofendal_48d_partly_cloudy_puresky', sun: [0.555, 0.742, 0.377], fog: [0.4463, 0.4791, 0.582], scale: 0.6531 },
  overcast: { file: 'kloofendal_overcast_puresky', sun: [0.801, 0.393, 0.452], fog: [0.6949, 0.7415, 0.8332], scale: 0.3664 },
  clear: { file: 'syferfontein_18d_clear_puresky', sun: [0.768, 0.315, 0.557], fog: [0.5251, 0.6066, 0.6056], scale: 1.1707 },
} as const
export type SkyName = keyof typeof SKIES
const worldBase = (import.meta.env?.BASE_URL ?? '/') + 'world/'
/** Swaps the procedural sky for a photographed one once it loads. sunAz: where the sun should sit (atan2(x, z); the camera looks at az = π). */
export function hdriSky(scene: THREE.Scene, pmrem: THREE.PMREMGenerator, name: SkyName, sunAz: number, sun: THREE.DirectionalLight, o: { fog?: number; bg?: number } = {}) {
  const s = SKIES[name], turn = sunAz - Math.atan2(s.sun[0], s.sun[2])
  const dir = new THREE.Vector3(...s.sun).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn)
  sun.position.copy(CAST).addScaledVector(dir, 40) // match the light to the photo's sun right away
  Promise.all([
    import('three/addons/loaders/HDRLoader.js').then(m => new m.HDRLoader().loadAsync(`${worldBase}hdri/${s.file}_1k.hdr`)),
    new THREE.TextureLoader().loadAsync(`${worldBase}hdri/${s.file}.jpg`),
  ]).then(([hdr, bg]) => {
    if (scene.userData.dead) { hdr.dispose(); bg.dispose(); return }
    hdr.mapping = THREE.EquirectangularReflectionMapping
    const env = pmrem.fromEquirectangular(hdr).texture
    hdr.dispose()
    scene.environment?.dispose()
    scene.environment = env
    bg.mapping = THREE.EquirectangularReflectionMapping; bg.colorSpace = THREE.SRGBColorSpace
    scene.background = bg
    scene.backgroundIntensity = (o.bg ?? 1) / s.scale // undo the jpg's exposure so sky, fog and lighting agree
    scene.backgroundRotation.set(0, turn, 0); scene.environmentRotation.set(0, turn, 0)
    scene.children.filter(c => c instanceof Sky).forEach(c => { scene.remove(c); (c as Sky).geometry.dispose(); (c as Sky).material.dispose() })
    if (scene.fog) scene.fog.color.setRGB(s.fog[0], s.fog[1], s.fog[2]).multiplyScalar(o.fog ?? 1)
  }).catch(() => {}) // keep the procedural sky
}

// ---------- CC0 PBR textures (public/world/tex, Poly Haven 1k: colour, GL normal, roughness) ----------
export type TexName = 'aerial_sand' | 'leafy_grass' | 'forest_floor' | 'large_sandstone_blocks' | 'castle_brick_07' | 'brick_wall_02' | 'laminate_floor_02' | 'asphalt_02' | 'cobblestone_01'
  | 'cracked_red_ground' | 'dark_rock' | 'marble_01'
const texLoader = new THREE.TextureLoader()
export function pbr(name: TexName, rx: number, ry = rx): THREE.MeshStandardMaterialParameters {
  const t = (f: string, color: boolean) => {
    const x = texLoader.load(`${worldBase}tex/${name}/${f}.jpg`)
    x.wrapS = x.wrapT = THREE.RepeatWrapping; x.repeat.set(rx, ry); x.anisotropy = 8
    if (color) x.colorSpace = THREE.SRGBColorSpace
    return x
  }
  return { map: t('diff', true), normalMap: t('nor', false), roughnessMap: t('rough', false), roughness: 1 }
}

/** Sky dome from a vertical gradient (Mars, volcano): visible background plus matching image-based light. */
export function gradientSky(pmrem: THREE.PMREMGenerator, stops: [number, string][], glow?: { az: number; el: number; color: string; size: number }) {
  const tex = canvasTex(16, 512, (g, _w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h)
    for (const [o, c] of stops) gr.addColorStop(o, c)
    g.fillStyle = gr; g.fillRect(0, 0, 16, h)
  })
  const dome = new THREE.Mesh(new THREE.SphereGeometry(4000, 32, 24), new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, depthWrite: false }))
  dome.renderOrder = -1
  if (glow) { // the sun or a glow low on the horizon
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(glow.color, 'rgba(0,0,0,0)'), blending: THREE.AdditiveBlending, fog: false, depthWrite: false, toneMapped: false }))
    s.position.setFromSphericalCoords(3500, THREE.MathUtils.degToRad(90 - glow.el), glow.az); s.scale.setScalar(glow.size); dome.add(s)
  }
  const tmp = new THREE.Scene(); tmp.add(dome)
  const env = pmrem.fromScene(tmp, 0.02).texture
  tmp.remove(dome)
  return { dome, env }
}
/** A text label floating in the world (organelle names). */
export function labelSprite(text: string, scale = 1.4) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96
  const g = c.getContext('2d')!
  g.font = '600 46px system-ui, "Segoe UI", sans-serif'
  const w = Math.min(500, g.measureText(text).width + 48)
  g.beginPath(); g.roundRect((512 - w) / 2, 8, w, 80, 40); g.fillStyle = 'rgba(10,14,40,0.62)'; g.fill()
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 3; g.stroke()
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 50)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, depthTest: false, fog: false, toneMapped: false }))
  s.scale.set(scale * 512 / 96, scale, 1); s.renderOrder = 20
  return s
}
