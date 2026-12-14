// The 14 learning environments. Each builds a full 360° scene around the stage (CAST) and camera (EYE).
import {
  THREE, CAST, EYE, rng, fbm, noise, smooth, away, canvasTex, grainTex, blocksTex, plankTex, facadeTex, glowTex, puffTex, planetTex,
  paint, lumpy, at, merge, vcMat, pineGeo, leafyGeo, palmGeo, cactusGeo, rockGeo, bushGeo, instances, scatter, terrain, buildings,
  sky, sunLight, place, type Height,
} from './kit'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { Water } from 'three/addons/objects/Water.js'

import type { Env } from '../World'
export type { Env }
export type EnvBuild = { scene: THREE.Scene; exposure: number; castY?: number; pitch?: number; helmet?: boolean; update?: (t: number, dt: number, cam: THREE.Camera) => void }
type Ctx = { pmrem: THREE.PMREMGenerator; renderer: THREE.WebGLRenderer }

const C = (c: THREE.ColorRepresentation) => new THREE.Color(c)
const mix = (a: string, b: string, t: number) => C(a).lerp(C(b), Math.min(1, Math.max(0, t)))
const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o)
const add = (s: THREE.Object3D, o: THREE.Object3D, shadow = false) => { if (shadow) o.traverse(c => { c.castShadow = c.receiveShadow = true }); s.add(o); return o }
const meshAt = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, shadow = true) => {
  const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = shadow; o.receiveShadow = true; return o
}

type Out = { elev: number; azim: number; turbidity?: number; rayleigh?: number; mie?: number; mieG?: number; fog: string; density: number; sun: string; sunI: number; hemi: [string, string, number]; envI?: number }
function outdoor(ctx: Ctx, o: Out) {
  const scene = new THREE.Scene()
  const s = sky(ctx.pmrem, o.elev, o.azim, o)
  scene.add(s.sky)
  scene.environment = s.env
  scene.environmentIntensity = o.envI ?? 0.8
  scene.fog = new THREE.FogExp2(o.fog, o.density)
  const sun = sunLight(s.sun, o.sun, o.sunI)
  scene.add(sun, sun.target, new THREE.HemisphereLight(o.hemi[0], o.hemi[1], o.hemi[2]))
  return { scene, sun: s.sun }
}
function indoor(ctx: Ctx, bg: string, envI = 0.6) {
  const scene = new THREE.Scene()
  scene.background = C(bg)
  scene.environment = ctx.pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environmentIntensity = envI
  return scene
}
/** Instanced trees/rocks scattered on a terrain. */
function forestOf(scene: THREE.Scene, r: () => number, h: Height, n: number, rMin: number, rMax: number, kinds: THREE.BufferGeometry[], s: [number, number], ok?: (x: number, z: number) => boolean) {
  const pts = scatter(r, n, rMin, rMax, ok), mat = vcMat({ roughness: 1, envMapIntensity: 0.45 })
  kinds.forEach((g, k) => add(scene, instances(g, mat, pts.filter((_, i) => i % kinds.length === k).map(([x, z]) => [x, h(x, z) - 0.1, z, s[0] + r() * (s[1] - s[0]), r() * 6.28]), true)))
}

// ---------------------------------------------------------------- outdoor eras
function ancient(ctx: Ctx): EnvBuild {
  const { scene } = outdoor(ctx, { elev: 5, azim: 215, turbidity: 9, rayleigh: 2.4, mie: 0.008, fog: '#d9a877', density: 0.0035, sun: '#ffb070', sunI: 2.6, hemi: ['#ffd6a8', '#8a5a3a', 0.7] })
  const r = rng(11)
  const h: Height = (x, z) => away(x, z, 8, 40) * (fbm(x * 0.012, z * 0.012, 3) * 14 + fbm(x * 0.06, z * 0.06, 2) * 1.5)
  add(scene, terrain(h, (y, sl) => mix('#d8b47c', '#b98a55', y * 0.08 + sl * 2), { bump: grainTex(90) }))
  const stone = std({ map: blocksTex('#d6b37a', 16, 6, '#a88452', 16, [3, 3]), roughness: 0.9, bumpMap: grainTex(20), bumpScale: 2 })
  // the three pyramids (and one behind you), weathered blocks
  for (const [x, z, s] of [[-60, -170, 1], [30, -230, 0.8], [-150, -260, 0.6], [120, 160, 0.7], [-170, 60, 0.45]]) {
    const p = meshAt(new THREE.ConeGeometry(70 * s, 80 * s, 4, 6), stone, x, h(x, z) + 40 * s - 2, z, false)
    p.rotation.y = Math.PI / 4 + x; add(scene, p)
  }
  // temple: stepped platform, two rows of columns, architrave
  const tz = -24, tx = -12
  for (let i = 0; i < 3; i++) add(scene, meshAt(new THREE.BoxGeometry(18 - i * 1.2, 0.5, 9 - i * 1.2), stone, tx, 0.25 + i * 0.5, tz))
  const colG = merge([at(new THREE.CylinderGeometry(0.42, 0.5, 6, 16, 1), 0, 3, 0), at(new THREE.BoxGeometry(1.2, 0.4, 1.2), 0, 6.2, 0), at(new THREE.CylinderGeometry(0.6, 0.6, 0.3, 16), 0, 0.15, 0)])
  const cols: number[][] = []
  for (let i = 0; i < 7; i++) for (const zz of [-2.6, 2.6]) if (!(i === 5 && zz > 0)) cols.push([tx - 7 + i * 2.3, 1.5, tz + zz, 1, 0])
  add(scene, instances(colG, stone, cols, true))
  add(scene, meshAt(new THREE.BoxGeometry(16.5, 0.9, 1.2), stone, tx - 0.1, 8.1, tz - 2.6))
  add(scene, meshAt(new THREE.BoxGeometry(11, 0.9, 1.2), stone, tx - 2.8, 8.1, tz + 2.6))
  const fallen = meshAt(new THREE.CylinderGeometry(0.42, 0.5, 4, 16), stone, tx + 5, 0.45, tz + 6); fallen.rotation.set(0, 0.6, Math.PI / 2); add(scene, fallen)
  // obelisks + sphinx-ish lion block + palms by an oasis
  for (const [x, z] of [[9, -9], [-16, 4]]) {
    add(scene, meshAt(merge([at(new THREE.CylinderGeometry(0.45, 0.7, 9, 4), 0, 4.5, 0, 0, Math.PI / 4), at(new THREE.ConeGeometry(0.5, 1, 4), 0, 9.5, 0, 0, Math.PI / 4)]), stone, x, h(x, z), z))
  }
  const oasis = meshAt(new THREE.CircleGeometry(9, 40).rotateX(-Math.PI / 2), std({ color: '#2d6f7a', roughness: 0.05, metalness: 0.3 }), 22, 0.05, 14, false)
  add(scene, oasis)
  forestOf(scene, r, h, 14, 12, 30, [palmGeo(r, 1.4), palmGeo(r, 1.2)], [0.9, 1.4], (x, z) => Math.hypot(x - 22, z - 14) < 14)
  forestOf(scene, r, h, 40, 20, 160, [rockGeo(1, 1, '#b89466'), rockGeo(2, 1.4, '#a5805a')], [0.4, 1.6])
  return { scene, exposure: 0.55 }
}

function medieval(ctx: Ctx): EnvBuild {
  const { scene } = outdoor(ctx, { elev: 28, azim: 150, turbidity: 4, rayleigh: 1.2, fog: '#b8c8d8', density: 0.0035, sun: '#fff1d6', sunI: 3, hemi: ['#cfe3ff', '#4d6a35', 0.8] })
  const r = rng(21)
  const hill = (x: number, z: number) => 16 * Math.exp(-((x + 45) ** 2 + (z + 120) ** 2) / 2500)
  const h: Height = (x, z) => away(x, z, 8, 30) * (fbm(x * 0.01, z * 0.01, 4) * 18 + 4) + hill(x, z)
  add(scene, terrain(h, (y, sl, x, z) => mix('#4f7a2e', '#33591f', 0.5 + fbm(x * 0.05, z * 0.05, 2) * 1.5).lerp(C('#7c7262'), smooth(0.25, 0.5, sl)).lerp(C('#8a9a5a'), y > 16 ? 0.2 : 0), { bump: grainTex(120) }))
  const stone = std({ map: blocksTex('#9a948a', 12, 5, '#6e695f', 22, [4, 2]), roughness: 0.92, bumpMap: grainTex(10), bumpScale: 3 })
  const roof = std({ color: '#3b4a78', roughness: 0.7 }), cx = -45, cz = -120, cy = h(cx, cz) - 1
  const castle = new THREE.Group(); castle.position.set(cx, cy, cz); add(scene, castle, true)
  const merlon: number[][] = []
  const S = 14
  for (const [x, z, w, d] of [[0, -S, 2 * S, 2], [0, S, 2 * S, 2], [-S, 0, 2, 2 * S], [S, 0, 2, 2 * S]]) {
    castle.add(meshAt(new THREE.BoxGeometry(w, 9, d), stone, x, 4.5, z))
    const n = Math.max(w, d) / 1.6
    for (let i = 0; i < n; i++) merlon.push([x + (w > d ? -w / 2 + i * 1.6 + 0.5 : 0), 9.5, z + (d > w ? -d / 2 + i * 1.6 + 0.5 : 0), 1, 0])
  }
  for (const [x, z] of [[-S, -S], [S, -S], [-S, S], [S, S]]) {
    castle.add(meshAt(new THREE.CylinderGeometry(3, 3.3, 15, 20), stone, x, 7.5, z))
    castle.add(meshAt(new THREE.ConeGeometry(3.8, 6, 20), roof, x, 18, z))
  }
  castle.add(meshAt(new THREE.BoxGeometry(9, 22, 9), stone, 0, 11, 0), meshAt(new THREE.ConeGeometry(7, 7, 4).rotateY(Math.PI / 4), roof, 0, 25.5, 0))
  castle.add(meshAt(new THREE.BoxGeometry(4, 5, 0.6), std({ color: '#3a2618' }), 0, 2.5, S + 0.9))
  const flag = meshAt(new THREE.PlaneGeometry(2.4, 1.4), std({ color: '#c0392b', side: THREE.DoubleSide }), 1.2, 31, 0); castle.add(flag, meshAt(new THREE.CylinderGeometry(0.06, 0.06, 4), roof, 0, 30, 0))
  castle.add(instances(new THREE.BoxGeometry(0.8, 1, 2.2), stone, merlon, true))
  // a village wall + gate nearby, behind the camera a second keep on the far ridge
  add(scene, meshAt(new THREE.BoxGeometry(26, 3.5, 1.4), stone, -12, 1.5, -18))
  add(scene, meshAt(new THREE.CylinderGeometry(2, 2.2, 8, 16), stone, 2, 4, -18), true)
  add(scene, meshAt(new THREE.ConeGeometry(2.6, 3.5, 16), roof, 2, 9.7, -18))
  add(scene, meshAt(new THREE.CylinderGeometry(4, 4.5, 26, 16), stone, 80, h(80, 120) + 10, 120))
  forestOf(scene, r, h, 140, 18, 220, [leafyGeo(r, 1.2), pineGeo(r, 1.6), leafyGeo(r, 1, 0.22)], [0.8, 1.5], (x, z) => Math.hypot(x - cx, z - cz) > 26)
  place(scene, 'Barrel_01', 1, [[4.6, 0, -1.2, 0.3], [5.3, 0, -0.6, 1.2], [-3.2, 0, 1.5, 0.3]])
  place(scene, 'wooden_crate_01', 0.7, [[4.8, 0, 0.6, 0.4], [-2.6, 0, 2.6, 0.1]])
  const fence = merge(Array.from({ length: 12 }, (_, i) => at(new THREE.BoxGeometry(0.12, 1, 0.12), -9 + i * 1.5, 0.5, 4))
    .concat([at(new THREE.BoxGeometry(17, 0.1, 0.08), -0.75, 0.75, 4), at(new THREE.BoxGeometry(17, 0.1, 0.08), -0.75, 0.4, 4)]))
  add(scene, meshAt(fence.rotateY(0.3).translate(-8, 0, -12), std({ color: '#6b4a2e', roughness: 0.9 }), 0, 0, 0))
  return { scene, exposure: 0.6, update: t => { flag.rotation.y = Math.sin(t * 2) * 0.25 } }
}

function smoke(scene: THREE.Scene, sources: number[][], color: string, n = 14, rise = 22) {
  const mat = new THREE.MeshBasicMaterial({ map: puffTex(), color, transparent: true, opacity: 0.8, depthWrite: false, fog: true })
  const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, sources.length * n), o = new THREE.Object3D()
  m.frustumCulled = false
  scene.add(m)
  return (t: number, cam: THREE.Camera) => {
    sources.forEach(([x, y, z], si) => {
      for (let i = 0; i < n; i++) {
        const a = (t * 0.07 + i / n + si * 0.37) % 1
        o.position.set(x + a * 9 + Math.sin(i + t * 0.3) * a * 2, y + a * rise, z + a * 3)
        o.quaternion.copy(cam.quaternion)
        o.scale.setScalar(2 + a * 12)
        o.updateMatrix(); m.setMatrixAt(si * n + i, o.matrix)
      }
    })
    m.instanceMatrix.needsUpdate = true
  }
}

function industrial(ctx: Ctx): EnvBuild {
  const { scene } = outdoor(ctx, { elev: 18, azim: 210, turbidity: 18, rayleigh: 0.4, mie: 0.02, mieG: 0.6, fog: '#8f8c86', density: 0.011, sun: '#e8dccb', sunI: 1.6, hemi: ['#b9b4aa', '#4a4038', 1.1], envI: 0.7 })
  const r = rng(31)
  const h: Height = (x, z) => away(x, z, 10, 40) * fbm(x * 0.02, z * 0.02, 2) * 3
  add(scene, terrain(h, (_y, _s, x, z) => mix('#9a948c', '#b5aa9c', 0.5 + fbm(x * 0.1, z * 0.1, 2)), { map: blocksTex('#7a736b', 32, 20, '#3d3934', 30, [90, 90]), bump: grainTex(160) }))
  const brick = std({ map: blocksTex('#8a3f2b', 24, 8, '#5d4b40', 26, [1, 1]), roughness: 0.9, bumpMap: grainTex(8), bumpScale: 2 })
  const facade = std({ map: facadeTex('#7c3a28', '#2b2f33', false, 5), roughness: 0.85 })
  const list: { x: number; z: number; w: number; d: number; h: number; ry?: number }[] = []
  for (const [x, z] of scatter(r, 26, 22, 120)) list.push({ x, z, w: 10 + r() * 16, d: 8 + r() * 12, h: 6 + r() * 10, ry: Math.round(r() * 4) * Math.PI / 2 + (r() - 0.5) * 0.2 })
  list.push({ x: -10, z: -22, w: 26, d: 12, h: 11 }, { x: 14, z: -28, w: 16, d: 12, h: 8 })
  add(scene, buildings(list, facade, 3.6, 5))
  // saw-tooth roof on the main mill
  for (let i = 0; i < 5; i++) add(scene, meshAt(new THREE.CylinderGeometry(0.01, 3.2, 12, 3, 1).rotateX(Math.PI / 2).rotateZ(Math.PI / 6), std({ color: '#3d3b38', roughness: 0.7 }), -20 + i * 5.2, 12.3, -22))
  const chim: number[][] = [[-14, -17, 22], [9, -24, 26], [2, -30, 28], [-40, -50, 34], [30, -60, 30], [-60, 20, 26], [50, 40, 32]]
  chim.forEach(([x, z, ch]) => {
    add(scene, meshAt(new THREE.CylinderGeometry(0.9, 1.4, ch, 16), brick, x, ch / 2, z))
    add(scene, meshAt(new THREE.CylinderGeometry(1.15, 1.0, 1, 16), std({ color: '#2b2522' }), x, ch, z))
  })
  const puff = smoke(scene, chim.map(([x, z, ch]) => [x, ch + 1, z]), '#4a4643')
  // gas holder frame, railway, crates
  const iron = std({ color: '#3b3f44', metalness: 0.6, roughness: 0.5 })
  add(scene, meshAt(new THREE.CylinderGeometry(12, 12, 14, 24, 1, true), std({ color: '#5d5a52', metalness: 0.4, roughness: 0.6, side: THREE.DoubleSide }), 40, 7, -20))
  const rails: number[][] = []
  for (let i = -60; i < 60; i++) rails.push([i * 1.2, 0.08, 6.5, 1, 0])
  add(scene, instances(new THREE.BoxGeometry(0.25, 0.15, 2.6), std({ color: '#3a2a20' }), rails))
  for (const dz of [-0.75, 0.75]) add(scene, meshAt(new THREE.BoxGeometry(150, 0.14, 0.1), iron, 0, 0.22, 6.5 + dz))
  place(scene, 'Barrel_01', 0.95, [[4.6, 0, -0.8, 0.5], [5.2, 0, -0.1, 2], [4.4, 0, 0.5, 1]])
  place(scene, 'wooden_crate_01', 0.45, [[-1.8, 0, -1.4, 0.2], [-2.5, 0, -0.4, 0.8]])
  return { scene, exposure: 0.62, pitch: 0.07, update: (t, _dt, cam) => puff(t, cam) }
}

function modern(ctx: Ctx): EnvBuild {
  const { scene } = outdoor(ctx, { elev: 40, azim: 140, turbidity: 3, rayleigh: 1, fog: '#bcd3ea', density: 0.0028, sun: '#fff6e8', sunI: 3.2, hemi: ['#d6e8ff', '#4d6a35', 0.7] })
  const r = rng(41)
  const h: Height = (x, z) => away(x, z, 12, 50) * fbm(x * 0.02, z * 0.02, 2) * 2
  add(scene, terrain(h, (_y, _s, x, z) => mix('#5d8f3c', '#4a7a30', 0.5 + fbm(x * 0.08, z * 0.08, 2)), { bump: grainTex(200) }))
  const path = canvasTex(64, 512, (g, w, hh, rr) => { g.fillStyle = '#8f897f'; g.fillRect(0, 0, w, hh); for (let i = 0; i < 3000; i++) { g.fillStyle = `rgba(0,0,0,${rr() * 0.1})`; g.fillRect(rr() * w, rr() * hh, 2, 2) } }, { repeat: [1, 8] })
  const pathM = std({ map: path, roughness: 0.95 })
  for (const [ry, len] of [[0.25, 200], [1.6, 200]] as const) { const p = meshAt(new THREE.PlaneGeometry(3, len).rotateX(-Math.PI / 2), pathM, CAST.x - 1, 0.03, 1, false); p.rotation.y = ry; add(scene, p) }
  const glass = std({ map: facadeTex('#9fb0c0', '#2f4a66', false, 9), roughness: 0.25, metalness: 0.4, envMapIntensity: 1.4 })
  const list = scatter(r, 40, 70, 180).map(([x, z]) => ({ x, z, w: 14 + r() * 14, d: 14 + r() * 14, h: 20 + r() * 60, ry: Math.atan2(x - EYE.x, z - EYE.z) }))
  add(scene, buildings(list, glass, 3.4, 4))
  forestOf(scene, r, h, 70, 9, 60, [leafyGeo(r, 1.1), leafyGeo(r, 1.3, 0.21), bushGeo(r, 1.4)], [0.8, 1.4])
  place(scene, 'painted_wooden_bench', 0.9, [[-1.4, 0, -2.4, 0.25], [5.8, 0, -3.5, -0.4]])
  place(scene, 'street_lamp_01', 3.9, [[-2.6, 0, -1, 0.25], [6.2, 0, 2.2, 2], [0.6, 0, 9, 1.5]])
  // fountain
  const stone = std({ color: '#c7c1b6', roughness: 0.8 })
  add(scene, meshAt(new THREE.CylinderGeometry(3, 3.2, 0.6, 32), stone, -6, 0.3, -8))
  add(scene, meshAt(new THREE.CylinderGeometry(2.7, 2.7, 0.62, 32), std({ color: '#5a8fb0', roughness: 0.05, metalness: 0.2 }), -6, 0.32, -8, false))
  add(scene, meshAt(new THREE.CylinderGeometry(0.3, 0.5, 1.8, 12), stone, -6, 0.9, -8))
  return { scene, exposure: 0.5 }
}

function future(ctx: Ctx): EnvBuild {
  const { scene } = outdoor(ctx, { elev: 1.5, azim: 180, turbidity: 12, rayleigh: 3.5, mie: 0.01, fog: '#4a2a63', density: 0.006, sun: '#ff8fb0', sunI: 1.4, hemi: ['#8a6cff', '#1a1030', 0.8], envI: 0.9 })
  const r = rng(51)
  const grid = canvasTex(256, 256, (g, w) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, w); g.strokeStyle = '#22d3ee'; g.lineWidth = 3; g.strokeRect(0, 0, w, w); g.strokeStyle = 'rgba(124,92,255,0.6)'; g.lineWidth = 1; g.strokeRect(w / 2, 0, 0.1, w); g.strokeRect(0, w / 2, w, 0.1) }, { repeat: [160, 160] })
  add(scene, meshAt(new THREE.CircleGeometry(400, 64).rotateX(-Math.PI / 2).translate(EYE.x, 0, EYE.z), std({ color: '#141022', roughness: 0.15, metalness: 0.8, emissive: '#ffffff', emissiveMap: grid, emissiveIntensity: 0.9 }), 0, 0, 0, false))
  const strip = canvasTex(64, 256, (g, w, hh, rr) => {
    g.fillStyle = '#0d1020'; g.fillRect(0, 0, w, hh)
    for (let y = 0; y < hh; y += 8) { g.fillStyle = rr() < 0.6 ? (rr() < 0.5 ? '#22d3ee' : '#ff4fd8') : '#1d2440'; g.fillRect(4, y, w - 8, 3) }
  }, { repeat: [6, 6] })
  const tower = std({ color: '#1b2238', metalness: 0.9, roughness: 0.2, emissive: '#ffffff', emissiveMap: strip, emissiveIntensity: 1.6 })
  const gs: THREE.BufferGeometry[] = []
  for (const [x, z] of scatter(r, 46, 30, 220)) {
    const hh = 40 + r() * 140, w = 4 + r() * 6
    gs.push(at(new THREE.CylinderGeometry(w * 0.6, w, hh, r() < 0.5 ? 6 : 24), x, hh / 2, z))
    if (r() < 0.5) gs.push(at(new THREE.TorusGeometry(w * 1.3, 0.35, 8, 32), x, hh * (0.5 + r() * 0.4), z, Math.PI / 2))
    if (r() < 0.4) gs.push(at(new THREE.ConeGeometry(w * 0.6, hh * 0.25, 6), x, hh + hh * 0.125, z))
  }
  add(scene, meshAt(merge(gs.map(g => g.index ? g.toNonIndexed() : g)), tower, 0, 0, 0))
  // hover pad under the stage
  add(scene, meshAt(new THREE.CylinderGeometry(3.2, 3.4, 0.12, 48), std({ color: '#20263f', metalness: 0.9, roughness: 0.2 }), CAST.x, 0.06, CAST.z))
  add(scene, meshAt(new THREE.TorusGeometry(3.3, 0.05, 8, 64).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#22d3ee', toneMapped: false }), CAST.x, 0.13, CAST.z, false))
  // holo billboards
  const holo = canvasTex(256, 128, (g, w, hh) => {
    const gr = g.createLinearGradient(0, 0, w, hh); gr.addColorStop(0, '#7c5cff'); gr.addColorStop(1, '#22d3ee'); g.fillStyle = gr; g.fillRect(0, 0, w, hh)
    g.fillStyle = '#fff'; g.font = 'bold 44px sans-serif'; g.fillText('XPLNR 2150', 14, 80)
  })
  for (const [x, z, ry] of [[-18, -30, 0.4], [30, -20, -0.7], [-30, 20, 2]]) {
    const b = meshAt(new THREE.PlaneGeometry(16, 8), new THREE.MeshBasicMaterial({ map: holo, transparent: true, opacity: 0.85, side: THREE.DoubleSide, toneMapped: false }), x, 22, z, false)
    b.rotation.y = ry; add(scene, b)
  }
  // flying vehicles on loops
  const car = merge([new THREE.CapsuleGeometry(0.5, 1.6, 4, 12).rotateZ(Math.PI / 2), at(new THREE.SphereGeometry(0.45, 12, 8), 0.4, 0.3, 0)])
  const N = 40, cars = new THREE.InstancedMesh(car, std({ color: '#e9ecff', metalness: 0.7, roughness: 0.25 }), N)
  const lights = new THREE.InstancedMesh(new THREE.SphereGeometry(0.45, 8, 6), new THREE.MeshBasicMaterial({ color: '#ff4fd8', toneMapped: false }), N)
  cars.frustumCulled = lights.frustumCulled = false
  add(scene, cars); add(scene, lights)
  const lanes = Array.from({ length: N }, () => ({ rad: 25 + r() * 90, y: 8 + r() * 40, sp: (0.04 + r() * 0.05) * (r() < 0.5 ? 1 : -1), ph: r() * 6.28 }))
  const o = new THREE.Object3D()
  return {
    scene, exposure: 0.75, update: t => {
      lanes.forEach((l, i) => {
        const a = l.ph + t * l.sp
        o.position.set(EYE.x + Math.cos(a) * l.rad, l.y + Math.sin(t + i) * 0.4, EYE.z + Math.sin(a) * l.rad)
        o.rotation.set(0, -a - (l.sp > 0 ? 0 : Math.PI), 0); o.scale.setScalar(1); o.updateMatrix(); cars.setMatrixAt(i, o.matrix)
        o.translateX(-1.4); o.updateMatrix(); lights.setMatrixAt(i, o.matrix)
      })
      cars.instanceMatrix.needsUpdate = lights.instanceMatrix.needsUpdate = true
    },
  }
}

// ---------------------------------------------------------------- space
function space(ctx: Ctx): EnvBuild {
  const scene = new THREE.Scene()
  scene.background = C('#02030a')
  scene.environment = ctx.pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environmentIntensity = 0.15
  const r = rng(61)
  const sunDir = new THREE.Vector3(-1, 0.5, -0.6).normalize()
  scene.add(Object.assign(sunLight(sunDir, '#ffffff', 4), {}), new THREE.HemisphereLight('#3a4a7a', '#000000', 0.4))
  scene.children.filter(c => (c as THREE.DirectionalLight).isDirectionalLight).forEach(l => scene.add((l as THREE.DirectionalLight).target))
  // stars
  const n = 5000, pos = new Float32Array(n * 3), col = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    const v = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize().multiplyScalar(1800)
    pos.set([v.x, v.y, v.z], i * 3)
    const c = C('#ffffff').lerp(C(r() < 0.5 ? '#9cc3ff' : '#ffd2a1'), r() * 0.6).multiplyScalar(0.4 + r() * 0.9)
    col.set([c.r, c.g, c.b], i * 3)
  }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); sg.setAttribute('color', new THREE.BufferAttribute(col, 3))
  const stars = new THREE.Points(sg, new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true, fog: false, toneMapped: false }))
  scene.add(stars)
  // nebulae
  for (const [x, y, z, c, s] of [[-900, 300, -1200, 'rgba(160,80,255,0.55)', 1500], [1100, 500, 400, 'rgba(40,160,255,0.45)', 1300], [200, -100, 1300, 'rgba(255,80,160,0.4)', 1200]] as const) {
    const neb = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTex(256, 256, (g, w, _h, rr) => {
      for (let i = 0; i < 40; i++) { const gx = w * (0.32 + rr() * 0.36), gy = w * (0.32 + rr() * 0.36), rad = w * (0.06 + rr() * 0.12), gr = g.createRadialGradient(gx, gy, 0, gx, gy, rad); gr.addColorStop(0, c.replace(/[\d.]+\)$/, '0.18)')); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, w) }
    }), blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))
    neb.position.set(x, y, z); neb.scale.setScalar(s); scene.add(neb)
  }
  // Earth with atmosphere + clouds, a ringed gas giant, the sun
  const earth = new THREE.Group(); earth.position.set(-160, 120, -420); scene.add(earth)
  earth.add(new THREE.Mesh(new THREE.SphereGeometry(70, 64, 32), std({ map: planetTex('earth', 1024), roughness: 0.7, metalness: 0 })))
  const clouds = new THREE.Mesh(new THREE.SphereGeometry(71, 64, 32), std({ map: planetTex('clouds'), transparent: true, depthWrite: false }))
  earth.add(clouds)
  const atmo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(90,160,255,0.8)', 'rgba(60,120,255,0)'), blending: THREE.AdditiveBlending, depthWrite: false }))
  atmo.scale.setScalar(185); earth.add(atmo)
  const giant = new THREE.Group(); giant.position.set(500, 160, 300); scene.add(giant)
  giant.add(new THREE.Mesh(new THREE.SphereGeometry(60, 48, 24), std({ map: planetTex('gas'), roughness: 0.9 })))
  const ring = new THREE.Mesh(new THREE.RingGeometry(80, 130, 96), std({ color: '#d9c7a3', side: THREE.DoubleSide, transparent: true, opacity: 0.7 }))
  ring.rotation.set(1.2, 0.3, 0); giant.add(ring)
  const sunS = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(255,250,235,1)', 'rgba(255,200,120,0)'), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }))
  sunS.position.copy(sunDir).multiplyScalar(1500); sunS.scale.setScalar(260); scene.add(sunS)
  // lunar ground with craters
  const craters = Array.from({ length: 40 }, () => [EYE.x + (r() - 0.5) * 400, EYE.z + (r() - 0.5) * 400, 4 + r() * 22])
  const h: Height = (x, z) => {
    let y = fbm(x * 0.015, z * 0.015, 4) * 8 * away(x, z, 8, 40)
    for (const [cx, cz, cr] of craters) { const d = Math.hypot(x - cx, z - cz) / cr; if (d < 1.4) y += (d < 1 ? (d * d - 1) * 0.35 : Math.sin((d - 1) / 0.4 * Math.PI) * 0.12) * cr * away(x, z, 6, 12) }
    return y
  }
  add(scene, terrain(h, (_y, sl, x, z) => mix('#8d8b87', '#5e5c59', 0.5 + fbm(x * 0.07, z * 0.07, 3) + sl), { bump: grainTex(220) }))
  place(scene, 'moon_rock_01', 0.7, [[4.8, 0, -1.2, 0.3], [-1.8, 0, -2.4, 2], [0.2, 0, 3.4, 1, 0.4]])
  place(scene, 'moon_rock_03', 0.9, [[5.8, 0, 1.8, 1], [-4, 0, 0.5, 2.2, 1.4]])
  forestOf(scene, r, h, 60, 10, 160, [rockGeo(5, 1, '#77746f'), rockGeo(6, 1.5, '#6a6763')], [0.3, 1.6])
  // floating asteroids
  const ast = instances(rockGeo(9, 1, '#6e655c'), vcMat(), Array.from({ length: 40 }, () => { const a = r() * 6.28, d = 30 + r() * 90; return [EYE.x + Math.cos(a) * d, 14 + r() * 50, EYE.z + Math.sin(a) * d, 0.6 + r() * 3, r() * 6] }))
  scene.add(ast)
  return { scene, exposure: 0.8, helmet: true, update: (t, dt) => { clouds.rotation.y += dt * 0.01; earth.rotation.y = t * 0.005; ast.rotation.y = t * 0.004; ast.position.y = Math.sin(t * 0.3) * 0.6 } }
}

// ---------------------------------------------------------------- nature
function ocean(ctx: Ctx): EnvBuild {
  const { scene, sun } = outdoor(ctx, { elev: 9, azim: 175, turbidity: 6, rayleigh: 1.8, mie: 0.005, fog: '#bcd0e2', density: 0.0012, sun: '#ffe2b8', sunI: 2.6, hemi: ['#cfe4ff', '#1d4a66', 0.7] })
  const r = rng(71)
  const normals = new THREE.TextureLoader().load((import.meta.env?.BASE_URL ?? '/') + 'world/waternormals.jpg', t => { t.wrapS = t.wrapT = THREE.RepeatWrapping })
  const water = new Water(new THREE.PlaneGeometry(4000, 4000), { textureWidth: 512, textureHeight: 512, waterNormals: normals, sunDirection: sun.clone(), sunColor: 0xffffff, waterColor: 0x0b3c5d, distortionScale: 3.2, fog: true })
  water.rotation.x = -Math.PI / 2
  scene.add(water)
  // wooden pier the cast stands on
  const wood = std({ map: plankTex('#8b6440', [1, 6]), roughness: 0.8 })
  add(scene, meshAt(new THREE.BoxGeometry(5, 0.25, 26), wood, CAST.x, 0.48, -6), true)
  const posts: number[][] = []
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) posts.push([CAST.x + s * 2.3, -0.75, 6 - i * 3, 1, 0])
  add(scene, instances(new THREE.CylinderGeometry(0.16, 0.18, 2.6, 8), std({ color: '#5a4030', roughness: 0.9 }), posts, true))
  // islands with palms all around
  const isl: number[][] = [[-90, -260, 60], [180, -340, 90], [-320, -120, 70], [260, 120, 50], [-200, 260, 80], [40, 320, 40]]
  const gs: THREE.BufferGeometry[] = [], palms: number[][] = []
  for (const [x, z, s] of isl) {
    const g = lumpy(new THREE.SphereGeometry(s, 40, 14, 0, Math.PI * 2, 0, Math.PI / 2), s * 0.08, 0.03, x).scale(1, 0.32, 1)
    const p = g.attributes.position, c = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) { const k = mix('#d9c48f', '#3f7a35', smooth(s * 0.04, s * 0.12, p.getY(i))).lerp(C('#6a7a4a'), smooth(s * 0.2, s * 0.3, p.getY(i))); c.set([k.r, k.g, k.b], i * 3) }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.deleteAttribute('uv')
    gs.push(at(g.toNonIndexed(), x, -2, z))
    for (let i = 0; i < 10; i++) { const a = r() * 6.28, d = r() * s * 0.6; palms.push([x + Math.cos(a) * d, s * 0.32 * Math.sqrt(1 - (d / s) ** 2) - 3, z + Math.sin(a) * d, 3 + r() * 2, r() * 6]) }
  }
  add(scene, meshAt(merge(gs), vcMat(), 0, 0, 0))
  add(scene, instances(palmGeo(r), vcMat(), palms))
  place(scene, 'ocean_buoy', 2.4, [[-7, -0.6, -16, 0.4], [16, -0.6, -40, 1]])
  // gulls
  const gull = merge([at(new THREE.PlaneGeometry(0.9, 0.18), -0.42, 0, 0, 0, 0, 0.25), at(new THREE.PlaneGeometry(0.9, 0.18), 0.42, 0, 0, 0, 0, -0.25)])
  const birds = new THREE.InstancedMesh(gull, new THREE.MeshBasicMaterial({ color: '#f5f5f5', side: THREE.DoubleSide }), 9), o = new THREE.Object3D()
  birds.frustumCulled = false; scene.add(birds)
  return {
    scene, exposure: 0.5, castY: 0.6, update: t => {
      water.material.uniforms.time.value = t * 0.6
      for (let i = 0; i < 9; i++) { const a = t * 0.12 + i * 0.7; o.position.set(-4 + Math.cos(a) * (14 + i), 14 + i * 0.8 + Math.sin(t + i), -24 + Math.sin(a) * 8); o.rotation.set(0, -a, Math.sin(t * 5 + i) * 0.3); o.updateMatrix(); birds.setMatrixAt(i, o.matrix) }
      birds.instanceMatrix.needsUpdate = true
    },
  }
}

function forest(ctx: Ctx): EnvBuild {
  const { scene, sun } = outdoor(ctx, { elev: 22, azim: 120, turbidity: 5, rayleigh: 1.2, fog: '#9fb39a', density: 0.022, sun: '#fff0c8', sunI: 3, hemi: ['#c8e0c0', '#2f4a22', 0.7] })
  const r = rng(81)
  const h: Height = (x, z) => away(x, z, 8, 30) * fbm(x * 0.03, z * 0.03, 3) * 5
  add(scene, terrain(h, (_y, _s, x, z) => mix('#3e5a22', '#5c6e2c', 0.5 + fbm(x * 0.12, z * 0.12, 3)).lerp(C('#5a4632'), smooth(0.3, 0.6, noise(x * 0.2, z * 0.2) + 0.3)), { size: 400, bump: grainTex(200) }))
  forestOf(scene, r, h, 260, 7, 120, [pineGeo(r, 2.2), leafyGeo(r, 1.9, 0.24), pineGeo(r, 2.6)], [0.8, 1.4])
  forestOf(scene, r, h, 120, 3.5, 40, [bushGeo(r, 1), (() => { const g = merge(Array.from({ length: 7 }, (_, i) => paint(at(new THREE.ConeGeometry(0.12, 0.9, 4).scale(1, 1, 0.2), 0, 0.3, 0, 0.9, i * 0.9), '#3f7a2a', 0.2))); return g })()], [0.6, 1.3])
  forestOf(scene, r, h, 26, 4, 30, [paint(at(new THREE.CylinderGeometry(0.35, 0.4, 5, 10), 0, 0.3, 0, 0, 0, Math.PI / 2), '#4d3a2a', 0.1), rockGeo(12, 0.8, '#6b7060')], [0.6, 1.1])
  // mushrooms near the stage
  const shroom = merge([paint(at(new THREE.CylinderGeometry(0.03, 0.04, 0.2, 8), 0, 0.1, 0), '#efe6d6', 0.05), paint(at(new THREE.SphereGeometry(0.1, 12, 6, 0, 6.3, 0, 1.4), 0, 0.2, 0), '#c0392b', 0.05)])
  add(scene, instances(shroom, vcMat(), [[4.4, 0, 0.3, 1.4, 0], [4.6, 0, 0.6, 1, 0], [-0.6, 0, 1.6, 1.2, 0], [5.1, 0, -1.6, 1.6, 0]], true))
  // god rays
  const rayM = new THREE.MeshBasicMaterial({ map: canvasTex(64, 256, (g, w, hh) => { const gr = g.createLinearGradient(0, 0, 0, hh); gr.addColorStop(0, 'rgba(255,245,200,0.0)'); gr.addColorStop(0.3, 'rgba(255,245,200,0.35)'); gr.addColorStop(1, 'rgba(255,245,200,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, hh); const sg = g.createLinearGradient(0, 0, w, 0); g.globalCompositeOperation = 'destination-in'; sg.addColorStop(0, 'rgba(0,0,0,0)'); sg.addColorStop(0.5, 'rgba(0,0,0,1)'); sg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = sg; g.fillRect(0, 0, w, hh) }), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })
  const rays = new THREE.Group()
  for (let i = 0; i < 9; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2 + r() * 3, 30), rayM)
    m.position.set(-14 + i * 4.5 + r() * 2, 10, -12 + r() * 10)
    m.lookAt(m.position.clone().add(sun)); m.rotateX(Math.PI / 2)
    rays.add(m)
  }
  scene.add(rays)
  return { scene, exposure: 0.6, update: t => { rayM.opacity = 0.75 + Math.sin(t * 0.4) * 0.25 } }
}

function desert(ctx: Ctx): EnvBuild {
  const { scene } = outdoor(ctx, { elev: 32, azim: 230, turbidity: 10, rayleigh: 1.4, mie: 0.006, fog: '#e6cfa6', density: 0.0028, sun: '#fff0d8', sunI: 2.6, hemi: ['#ffe8c8', '#b07a45', 0.45], envI: 0.5 })
  const r = rng(91)
  const h: Height = (x, z) => {
    const ridge = (u: number) => (0.5 + 0.5 * Math.sin(u)) ** 1.5
    const far = 1 + smooth(30, 220, Math.hypot(x - EYE.x, z - EYE.z)) * 2.5
    return away(x, z, 9, 40) * far * (ridge(x * 0.025 + fbm(x * 0.008, z * 0.008, 2) * 4) ** 1.6 * 6 + ridge(z * 0.04 + x * 0.015) * 2 + fbm(x * 0.01, z * 0.01, 2) * 6)
  }
  const ripple = canvasTex(256, 256, (g, w, _h, rr) => { g.fillStyle = '#808080'; g.fillRect(0, 0, w, w); for (let y = 0; y < w; y += 6) { g.fillStyle = `rgba(255,255,255,${0.2 + rr() * 0.2})`; g.fillRect(0, y + Math.sin(y) * 2, w, 2) } }, { repeat: [200, 200], color: false })
  add(scene, terrain(h, (y, sl) => mix('#d09a5c', '#a86d3c', y * 0.03 + sl * 1.5), { bump: ripple, rough: 1 }))
  // mesas on the horizon
  const rock = vcMat()
  const mesas: THREE.BufferGeometry[] = []
  for (const [x, z] of scatter(r, 12, 160, 300)) { const s = 20 + r() * 40; mesas.push(paint(at(lumpy(new THREE.CylinderGeometry(s, s * 1.4, s * 0.9, 12, 4), s * 0.06, 0.04, x), x, s * 0.4, z), '#b0623a', 0.12, r)) }
  add(scene, meshAt(merge(mesas), rock, 0, 0, 0, false))
  forestOf(scene, r, h, 30, 6, 80, [cactusGeo(r, 1.2), cactusGeo(r, 1.6)], [0.8, 1.3])
  forestOf(scene, r, h, 40, 5, 120, [rockGeo(3, 1, '#a46a45'), rockGeo(4, 1.5, '#8e5a3a')], [0.4, 1.8])
  place(scene, 'rock_07', 0.5, [[5.4, 0, -1.8, 0.4], [-3, 0, -4, 1.6, 0.8]])
  return { scene, exposure: 0.42 }
}

function mountains(ctx: Ctx): EnvBuild {
  const { scene } = outdoor(ctx, { elev: 26, azim: 135, turbidity: 2.5, rayleigh: 1, fog: '#c6d6e6', density: 0.0022, sun: '#fff6ea', sunI: 3.2, hemi: ['#dbe9ff', '#3f5530', 0.7] })
  const r = rng(101)
  const h: Height = (x, z) => {
    const d = Math.hypot(x - EYE.x, z - EYE.z)
    let ridged = 0, a = 1, f = 0.006
    for (let i = 0; i < 5; i++) { ridged += (1 - Math.abs(noise(x * f, i * 3.3, z * f))) ** 2 * a; a *= 0.5; f *= 2 }
    return away(x, z, 8, 30) * (fbm(x * 0.02, z * 0.02, 2) * 3 + smooth(90, 260, d) * ridged * 320 + smooth(30, 90, d) * 4 - 2)
  }
  add(scene, terrain(h, (y, sl, x, z) => {
    const g = mix('#4f6e35', '#6b7a45', 0.5 + fbm(x * 0.05, z * 0.05, 2))
    return g.lerp(C('#6d665e'), smooth(0.25, 0.55, sl) * smooth(5, 30, y)).lerp(C('#f4f7fb'), smooth(85, 110, y + fbm(x * 0.05, z * 0.05, 2) * 25) * (1 - smooth(0.6, 0.8, sl)))
  }, { size: 900, seg: 220, bump: grainTex(200) }))
  const lake = meshAt(new THREE.CircleGeometry(22, 48).rotateX(-Math.PI / 2), std({ color: '#1f4a63', roughness: 0.02, metalness: 0.9, envMapIntensity: 1.2 }), -14, 0.15, -26, false)
  add(scene, lake)
  forestOf(scene, r, h, 260, 14, 160, [pineGeo(r, 2), pineGeo(r, 2.6)], [0.7, 1.3], (x, z) => h(x, z) < 40 && Math.hypot(x + 14, z + 26) > 23 && !(z < EYE.z - 8 && Math.abs(x - EYE.x) < 25 + (EYE.z - z) * 0.6))
  forestOf(scene, r, h, 40, 5, 60, [rockGeo(7, 1, '#7a7670'), rockGeo(8, 1.6, '#6a6660')], [0.4, 1.5])
  place(scene, 'rock_07', 0.5, [[5.2, 0, -1.5, 0.4]])
  return { scene, exposure: 0.5, pitch: 0.04 }
}

function city(ctx: Ctx): EnvBuild {
  const { scene } = outdoor(ctx, { elev: 2, azim: 190, turbidity: 8, rayleigh: 3, mie: 0.01, fog: '#6b5f80', density: 0.003, sun: '#ffb27a', sunI: 2, hemi: ['#9aa3d8', '#3a3040', 1.6], envI: 1 })
  const r = rng(111)
  const asphalt = canvasTex(256, 256, (g, w, _h, rr) => { g.fillStyle = '#2d2f33'; g.fillRect(0, 0, w, w); for (let i = 0; i < 6000; i++) { g.fillStyle = `rgba(255,255,255,${rr() * 0.07})`; g.fillRect(rr() * w, rr() * w, 2, 2) } }, { repeat: [120, 120] })
  add(scene, meshAt(new THREE.PlaneGeometry(800, 800).rotateX(-Math.PI / 2).translate(EYE.x, 0, EYE.z), std({ map: asphalt, roughness: 0.55, metalness: 0.1 }), 0, 0, 0, false))
  // sidewalk the cast stands on, road in front, lane markings
  add(scene, meshAt(new THREE.BoxGeometry(200, 0.2, 6), std({ color: '#8d8a85', roughness: 0.9, bumpMap: grainTex(60) }), 0, 0.1, 0.5))
  const dash: number[][] = []
  for (let i = -40; i < 40; i++) dash.push([i * 4, 0.02, -6.7, 1, 0])
  add(scene, instances(new THREE.PlaneGeometry(2, 0.18).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#e8e2c8' }), dash))
  const facade = std({ map: facadeTex('#6a6f7e', '#26303f', false, 13), emissiveMap: facadeTex('#000', '#000', true, 13), emissive: '#ffffff', emissiveIntensity: 1.3, roughness: 0.5, metalness: 0.3 })
  const list: { x: number; z: number; w: number; d: number; h: number; ry?: number }[] = []
  for (let i = -8; i <= 8; i++) list.push({ x: i * 16 + r() * 3, z: 18 + r() * 4, w: 13, d: 12, h: 18 + r() * 50 })
  for (let i = -12; i <= 12; i++) list.push({ x: i * 22 + r() * 6, z: -70 - r() * 30, w: 14 + r() * 8, d: 14 + r() * 8, h: 30 + r() * 130 })
  for (const [x, z] of scatter(r, 90, 60, 320)) if (z < -110 || z > 26) list.push({ x, z, w: 16 + r() * 12, d: 16 + r() * 12, h: 40 + r() * 140 })
  add(scene, buildings(list, facade, 3.4, 4))
  // river between the promenade and the skyline: mirrors the lit towers
  add(scene, meshAt(new THREE.PlaneGeometry(800, 52).rotateX(-Math.PI / 2), std({ color: '#141a2a', metalness: 0.9, roughness: 0.12, envMapIntensity: 1.3 }), 0, 0.02, -37, false))
  add(scene, meshAt(new THREE.BoxGeometry(800, 0.5, 0.6), std({ color: '#77736d', roughness: 0.9 }), 0, 0.25, -10.8))
  place(scene, 'street_lamp_01', 3.9, [[-4, 0.2, -2.4, 0], [8, 0.2, -2.4, 0], [20, 0.2, -2.4, 0], [-16, 0.2, -2.4, 0]])
  const glows = new THREE.Group()
  for (const x of [-4, 8, 20, -16]) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(255,210,150,0.9)', 'rgba(255,180,90,0)'), blending: THREE.AdditiveBlending, depthWrite: false })); s.position.set(x + 0.3, 3.95, -2.4); s.scale.setScalar(2.2); glows.add(s) }
  scene.add(glows)
  // traffic
  const N = 14, body = new THREE.InstancedMesh(merge([new THREE.BoxGeometry(4.2, 0.8, 1.8).translate(0, 0.6, 0), new THREE.BoxGeometry(2.4, 0.6, 1.6).translate(-0.2, 1.3, 0)]), std({ roughness: 0.3, metalness: 0.6 }), N)
  for (let i = 0; i < N; i++) body.setColorAt(i, C(['#b3261e', '#e8e8e8', '#1f3a5f', '#222', '#d9a400'][i % 5]))
  const lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.18, 6, 4), new THREE.MeshBasicMaterial({ color: '#fff3c4', toneMapped: false }), N * 2)
  body.frustumCulled = lamps.frustumCulled = false
  body.castShadow = true
  scene.add(body, lamps)
  const o = new THREE.Object3D()
  return {
    scene, exposure: 0.85, castY: 0.2, update: t => {
      for (let i = 0; i < N; i++) {
        const dir = i % 2 ? 1 : -1, x = ((t * (9 + (i % 3) * 2) * dir + i * 23) % 200 + 300) % 200 - 100
        o.position.set(x, 0, dir > 0 ? -5 : -8.4); o.rotation.set(0, dir > 0 ? 0 : Math.PI, 0); o.updateMatrix(); body.setMatrixAt(i, o.matrix)
        for (const s of [-1, 1]) { o.position.set(x + dir * 2.1, 0.7, (dir > 0 ? -5 : -8.4) + s * 0.6); o.updateMatrix(); lamps.setMatrixAt(i * 2 + (s > 0 ? 1 : 0), o.matrix) }
      }
      body.instanceMatrix.needsUpdate = lamps.instanceMatrix.needsUpdate = true
    },
  }
}

// ---------------------------------------------------------------- interiors
function room(scene: THREE.Scene, w: number, d: number, hgt: number, floor: THREE.Material, wall: THREE.Material, ceil: THREE.Material) {
  const cx = CAST.x - 1, cz = 0
  add(scene, meshAt(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), floor, cx, 0, cz, false))
  add(scene, meshAt(new THREE.PlaneGeometry(w, d).rotateX(Math.PI / 2), ceil, cx, hgt, cz, false))
  for (const [x, z, ry, len] of [[0, -d / 2, 0, w], [0, d / 2, Math.PI, w], [-w / 2, 0, Math.PI / 2, d], [w / 2, 0, -Math.PI / 2, d]]) {
    const m = meshAt(new THREE.PlaneGeometry(len, hgt), wall, cx + x, hgt / 2, cz + z, false); m.rotation.y = ry; add(scene, m)
  }
  return { cx, cz }
}
function ceilingLights(scene: THREE.Scene, cx: number, cz: number, y: number, nx: number, nz: number, sx: number, sz: number) {
  const items: number[][] = []
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) items.push([cx + (i - (nx - 1) / 2) * sx, y - 0.03, cz + (j - (nz - 1) / 2) * sz, 1, 0])
  scene.add(instances(new THREE.BoxGeometry(1.8, 0.05, 0.5), new THREE.MeshBasicMaterial({ color: '#fffaf0', toneMapped: false }), items))
}

function classroom(ctx: Ctx): EnvBuild {
  const scene = indoor(ctx, '#e8e4dc', 0.7)
  const r = rng(121)
  const wall = std({ color: '#efe7da', roughness: 0.9, bumpMap: grainTex(30), bumpScale: 0.6 })
  const { cx, cz } = room(scene, 22, 18, 4.2, std({ map: plankTex('#a5754a', [11, 9]), roughness: 0.55 }), wall, std({ color: '#f7f4ee', roughness: 1 }))
  ceilingLights(scene, cx, cz, 4.2, 3, 3, 5, 5)
  scene.add(new THREE.HemisphereLight('#ffffff', '#b89a7a', 0.8))
  const sun = sunLight(new THREE.Vector3(-1, 0.8, 0.4), '#fff1d6', 2.2, 10)
  scene.add(sun, sun.target)
  // the big board on the front wall, chalk diagrams
  const chalk = canvasTex(1024, 384, (g, w, hh) => {
    g.fillStyle = '#23463a'; g.fillRect(0, 0, w, hh)
    g.strokeStyle = 'rgba(240,240,230,0.9)'; g.fillStyle = 'rgba(240,240,230,0.92)'; g.lineWidth = 4; g.font = '44px "Comic Sans MS", cursive'
    g.fillText('E = mc²', 60, 90); g.fillText('a² + b² = c²', 60, 170); g.fillText('H₂O → 2H + O', 60, 250)
    g.beginPath(); g.moveTo(560, 320); g.lineTo(560, 60); g.moveTo(560, 320); g.lineTo(980, 320); g.stroke()
    g.beginPath(); for (let x = 0; x < 400; x += 4) g.lineTo(560 + x, 320 - Math.sin(x / 60) * 80 - x * 0.35); g.stroke()
    g.beginPath(); g.moveTo(380, 330); g.lineTo(480, 330); g.lineTo(380, 250); g.closePath(); g.stroke()
    g.fillStyle = 'rgba(255,255,255,0.05)'; for (let i = 0; i < 400; i++) g.fillRect(Math.random() * w, Math.random() * hh, 30, 3)
  })
  const bz = cz - 8.95
  add(scene, meshAt(new THREE.BoxGeometry(10.4, 3.2, 0.12), std({ color: '#7a5a3a', roughness: 0.6 }), cx - 1, 2.3, bz))
  add(scene, meshAt(new THREE.PlaneGeometry(10, 2.9), std({ map: chalk, roughness: 0.95 }), cx - 1, 2.3, bz + 0.07, false))
  add(scene, meshAt(new THREE.BoxGeometry(10, 0.08, 0.2), std({ color: '#6b4a2e' }), cx - 1, 0.78, bz + 0.15))
  // windows on the left wall, light pouring in
  const pane = new THREE.MeshBasicMaterial({ color: '#dff1ff', toneMapped: false })
  for (let i = 0; i < 4; i++) {
    const z = cz - 6 + i * 4
    add(scene, meshAt(new THREE.PlaneGeometry(2.6, 2).rotateY(Math.PI / 2), pane, cx - 10.98, 2.4, z, false))
    add(scene, meshAt(new THREE.BoxGeometry(0.1, 2.2, 0.12), std({ color: '#ffffff' }), cx - 10.9, 2.4, z, false))
  }
  // bookshelves on the right wall
  const books: THREE.BufferGeometry[] = []
  for (let s = 0; s < 4; s++) for (let i = 0; i < 26; i++) {
    const bh = 0.25 + r() * 0.12
    books.push(paint(at(new THREE.BoxGeometry(0.2, bh, 0.06 + r() * 0.05), 0, 0.42 + s * 0.5 + bh / 2, -3 + i * 0.12), new THREE.Color().setHSL(r(), 0.5, 0.4), 0.1, r))
  }
  books.push(paint(at(new THREE.BoxGeometry(0.4, 2.3, 3.4), 0.1, 1.15, -1.5), '#8a6440', 0.05, r))
  const shelf = meshAt(merge(books), vcMat(), cx + 10.7, 0, cz + 2)
  add(scene, shelf)
  // desks + chairs all around the room (real CC0 models)
  const desks: number[][] = [], chairs: number[][] = []
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
    const x = cx - 7 + i * 3.4, z = cz + 1.5 + j * 2.4
    if (Math.hypot(x - CAST.x, z - CAST.z) < 3 || Math.hypot(x - EYE.x, z - EYE.z) < 2.5) continue
    desks.push([x, 0, z, Math.PI]); chairs.push([x, 0, z + 0.65, Math.PI])
  }
  place(scene, 'SchoolDesk_01', 0.78, desks)
  place(scene, 'SchoolChair_01', 0.85, chairs)
  place(scene, 'potted_plant_04', 1.4, [[cx - 9.5, 0, cz - 8, 0], [cx + 9.5, 0, cz - 8, 1]])
  // teacher's desk + globe + clock
  add(scene, meshAt(new THREE.BoxGeometry(2.2, 0.8, 1), std({ color: '#7a5130', roughness: 0.6 }), cx - 5, 0.4, cz - 6))
  const globe = meshAt(new THREE.SphereGeometry(0.28, 32, 16), std({ map: planetTex('earth'), roughness: 0.4 }), cx - 4.4, 1.15, cz - 6)
  add(scene, globe); add(scene, meshAt(new THREE.CylinderGeometry(0.05, 0.15, 0.1), std({ color: '#333' }), cx - 4.4, 0.85, cz - 6))
  const clock = canvasTex(128, 128, g => { g.fillStyle = '#fff'; g.beginPath(); g.arc(64, 64, 60, 0, 7); g.fill(); g.strokeStyle = '#222'; g.lineWidth = 6; g.stroke(); g.lineWidth = 4; g.beginPath(); g.moveTo(64, 64); g.lineTo(64, 24); g.moveTo(64, 64); g.lineTo(94, 70); g.stroke() })
  add(scene, meshAt(new THREE.CircleGeometry(0.35, 32), new THREE.MeshBasicMaterial({ map: clock }), cx + 5.5, 3.4, bz + 0.03, false))
  return { scene, exposure: 0.75, update: t => { globe.rotation.y = t * 0.3 } }
}

function lab(ctx: Ctx): EnvBuild {
  const scene = indoor(ctx, '#d8dde3', 0.65)
  const r = rng(131)
  const tiles = canvasTex(256, 256, (g, w) => { g.fillStyle = '#e9edf0'; g.fillRect(0, 0, w, w); g.strokeStyle = '#b8c0c8'; g.lineWidth = 3; for (let i = 0; i <= 4; i++) { g.strokeRect(i * 64, -1, 0.1, w + 2); g.strokeRect(-1, i * 64, w + 2, 0.1) } }, { repeat: [24, 20] })
  const { cx, cz } = room(scene, 22, 18, 4, std({ map: tiles, roughness: 0.25 }), std({ color: '#dfe6ea', roughness: 0.8 }), std({ color: '#f2f4f6', roughness: 1 }))
  ceilingLights(scene, cx, cz, 4, 4, 3, 4.5, 5)
  scene.add(new THREE.HemisphereLight('#f4fbff', '#8a96a2', 0.9))
  const key = sunLight(new THREE.Vector3(0.4, 1, 0.5), '#ffffff', 1.4, 10); scene.add(key, key.target)
  const bench = merge([at(new THREE.BoxGeometry(3.2, 0.08, 1.1), 0, 0.92, 0), at(new THREE.BoxGeometry(3, 0.88, 1), 0, 0.44, 0)])
  const benchM = std({ color: '#3a4250', roughness: 0.4, metalness: 0.2 })
  const spots: number[][] = [[-3, -5.5, 0], [1, -5.5, 0], [6, -5.5, 0], [-7, -1, Math.PI / 2], [-7, 3.5, Math.PI / 2], [8.5, 1, Math.PI / 2], [-2, 6.5, 0], [3, 6.5, 0]]
  add(scene, instances(bench, benchM, spots.map(([x, z, ry]) => [cx + x, 0, cz + z, 1, ry]), true))
  // glassware with glowing liquids
  const flaskPts = [[0, 0], [0.16, 0], [0.18, 0.04], [0.17, 0.12], [0.06, 0.3], [0.05, 0.42], [0.06, 0.44]].map(([x, y]) => new THREE.Vector2(x, y))
  const glass = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.05, transparent: true, opacity: 0.25, clearcoat: 1, depthWrite: false })
  const flaskG = new THREE.LatheGeometry(flaskPts, 20), liquidG = new THREE.LatheGeometry(flaskPts.slice(0, 4).map(v => v.clone().multiplyScalar(0.94)), 20)
  const tubeG = new THREE.CylinderGeometry(0.04, 0.04, 0.3, 10)
  const colors = ['#22d3ee', '#7c5cff', '#3ddc84', '#ff6b9a', '#ffb547']
  const liquids: THREE.Mesh[] = []
  spots.forEach(([x, z, ry], si) => {
    for (let k = 0; k < 4; k++) {
      const off = new THREE.Vector3(-1.2 + k * 0.7 + r() * 0.2, 0.96, (r() - 0.5) * 0.5).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry)
      const p = new THREE.Vector3(cx + x, 0, cz + z).add(off), c = colors[(si + k) % colors.length], s = 0.7 + r() * 0.6
      const big = k % 2 === 0
      const fl = meshAt(big ? flaskG : tubeG, glass, p.x, p.y + (big ? 0 : 0.15), p.z, false); fl.scale.setScalar(s); add(scene, fl)
      const lq = meshAt(big ? liquidG : new THREE.CylinderGeometry(0.035, 0.035, 0.18, 10), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.2, transparent: true, opacity: 0.85 }), p.x, p.y + (big ? 0.005 : 0.1), p.z, false)
      lq.scale.setScalar(s); add(scene, lq); liquids.push(lq)
    }
  })
  place(scene, 'bunsen_burner', 0.3, [[cx - 2.4, 0.96, cz - 5.4, 0], [cx + 6.6, 0.96, cz - 5.6, 1]])
  place(scene, 'vintage_microscope', 0.45, [[cx + 1.6, 0.96, cz - 5.5, -0.4], [cx - 6.9, 0.96, cz + 3.2, 1.2]])
  // monitors with graphs
  const screen = canvasTex(256, 160, (g, w, hh) => {
    g.fillStyle = '#071a26'; g.fillRect(0, 0, w, hh); g.strokeStyle = '#22d3ee'; g.lineWidth = 3; g.beginPath()
    for (let x = 0; x < w; x += 4) g.lineTo(x, hh / 2 + Math.sin(x / 12) * 30 * Math.sin(x / 70)); g.stroke()
    g.fillStyle = '#3ddc84'; for (let i = 0; i < 8; i++) g.fillRect(20 + i * 28, hh - 20 - i * 6, 16, 6 + i * 6)
  })
  for (const [x, z] of [[-3.8, -5.9], [5.2, -5.9]]) {
    add(scene, meshAt(new THREE.BoxGeometry(0.9, 0.6, 0.05), std({ color: '#111' }), cx + x, 1.35, cz + z))
    add(scene, meshAt(new THREE.PlaneGeometry(0.84, 0.54), new THREE.MeshBasicMaterial({ map: screen, toneMapped: false }), cx + x, 1.35, cz + z + 0.03, false))
  }
  // DNA hologram over a projector pad
  const dna = new THREE.Group(); dna.position.set(cx - 2.5, 1.4, cz - 2.5); scene.add(dna)
  const balls: number[][] = []
  for (let i = 0; i < 30; i++) { const a = i * 0.45, y = i * 0.08 - 1.2; balls.push([Math.cos(a) * 0.35, y, Math.sin(a) * 0.35, 1, 0], [-Math.cos(a) * 0.35, y, -Math.sin(a) * 0.35, 1, 0]) }
  dna.add(instances(new THREE.SphereGeometry(0.06, 10, 8), new THREE.MeshBasicMaterial({ color: '#22d3ee', transparent: true, opacity: 0.85, toneMapped: false }), balls))
  dna.add(instances(new THREE.CylinderGeometry(0.012, 0.012, 0.7).rotateZ(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#7c5cff', transparent: true, opacity: 0.6, toneMapped: false }), Array.from({ length: 30 }, (_, i) => [0, i * 0.08 - 1.2, 0, 1, -i * 0.45])))
  add(scene, meshAt(new THREE.CylinderGeometry(0.6, 0.7, 0.18, 32), benchM, cx - 2.5, 0.09, cz - 2.5))
  const beam = meshAt(new THREE.CylinderGeometry(0.5, 0.6, 2.6, 32, 1, true), new THREE.MeshBasicMaterial({ color: '#22d3ee', transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }), cx - 2.5, 1.4, cz - 2.5, false)
  add(scene, beam)
  // shelves of bottles + a fume hood
  const bottles: THREE.BufferGeometry[] = []
  for (let s = 0; s < 3; s++) for (let i = 0; i < 16; i++) bottles.push(paint(at(new THREE.CylinderGeometry(0.07, 0.08, 0.26, 8), (i - 8) * 0.22, 1.3 + s * 0.55, 0), new THREE.Color().setHSL(r(), 0.6, 0.45), 0.1, r))
  for (let s = 0; s < 3; s++) bottles.push(paint(at(new THREE.BoxGeometry(3.8, 0.04, 0.35), 0, 1.15 + s * 0.55, 0), '#c9d1d9', 0.02, r))
  add(scene, meshAt(merge(bottles), vcMat({ roughness: 0.3 }), cx + 1, 0, cz + 8.75))
  add(scene, meshAt(new THREE.BoxGeometry(2.6, 3, 1.2), std({ color: '#c6ccd3', metalness: 0.4, roughness: 0.4 }), cx + 10.3, 1.5, cz - 6, true))
  const table = canvasTex(512, 300, (g, w, hh) => { // periodic-table poster
    g.fillStyle = '#f8fafc'; g.fillRect(0, 0, w, hh)
    const rows = [[1, 18], [1, 2, 13, 14, 15, 16, 17, 18], [1, 2, 13, 14, 15, 16, 17, 18]]
    const cols = ['#ff8fa3', '#ffc078', '#a5d8ff', '#b2f2bb', '#d0bfff', '#ffe066']
    for (let y = 0; y < 7; y++) for (let x = 1; x <= 18; x++) {
      if (y < 3 && !rows[y].includes(x)) continue
      g.fillStyle = cols[(x < 3 ? 0 : x < 13 ? 1 : x < 17 ? 2 + (y % 2) : 4 + (x % 2))]; g.fillRect(14 + (x - 1) * 27, 24 + y * 34, 24, 30)
    }
    g.fillStyle = '#1d2330'; g.font = 'bold 18px sans-serif'; g.fillText('PERIODIC TABLE OF THE ELEMENTS', 110, 18)
  })
  add(scene, meshAt(new THREE.PlaneGeometry(4.2, 2.45), std({ map: table, roughness: 0.6 }), cx - 1, 2.6, cz - 8.97, false))
  return { scene, exposure: 0.8, update: t => { dna.rotation.y = t * 0.6; liquids.forEach((l, i) => { (l.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.9 + Math.sin(t * 2 + i) * 0.35 }) } }
}

function body(ctx: Ctx): EnvBuild {
  const scene = new THREE.Scene()
  scene.background = C('#2a0508')
  scene.fog = new THREE.FogExp2('#3a0a10', 0.06)
  scene.environment = ctx.pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environmentIntensity = 0.35
  const r = rng(141), R = 9, Y = R - 0.35
  // vessel: a long wrinkled tube running across the view (and behind you)
  const g = new THREE.CylinderGeometry(R, R, 260, 72, 160, true).rotateZ(Math.PI / 2).translate(0, Y, 0)
  const p = g.attributes.position, col = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i) - Y, z = p.getZ(i), a = Math.atan2(y, z)
    const n = noise(x * 0.25, a * 2, 1) * 0.6 + noise(x * 0.8, a * 6, 3) * 0.25 + Math.sin(x * 0.9 + a * 3) * 0.15
    const k = 1 - n * 0.06 * (y < -R * 0.8 ? 0.2 : 1)
    p.setXYZ(i, x, Y + y * k, z * k)
    const c = mix('#8a0f22', '#d04a5c', 0.5 + n).lerp(C('#5a0612'), smooth(0.3, 0.5, Math.abs(noise(x * 0.4, a * 4, 7))))
    col.set([c.r, c.g, c.b], i * 3)
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals()
  const wallM = new THREE.MeshPhysicalMaterial({ vertexColors: true, side: THREE.BackSide, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.3, sheen: 1, sheenColor: C('#ff9aa8'), bumpMap: grainTex(60), bumpScale: 1.5 })
  const wall = new THREE.Mesh(g, wallM); wall.receiveShadow = true; scene.add(wall)
  scene.add(new THREE.HemisphereLight('#ffb0b8', '#400810', 0.8))
  const key = sunLight(new THREE.Vector3(0.3, 1, 0.6), '#ffd0d0', 2.2, 8); scene.add(key, key.target)
  const glow = new THREE.PointLight('#ff6a7a', 30, 30); glow.position.set(-8, 5, -4); scene.add(glow)
  // red blood cells (biconcave discs), white cells, platelets — drifting with the flow
  const rbcG = new THREE.LatheGeometry([[0, 0.12], [0.3, 0.2], [0.55, 0.22], [0.68, 0.12], [0.7, 0], [0.68, -0.12], [0.55, -0.22], [0.3, -0.2], [0, -0.12]].map(([x, y]) => new THREE.Vector2(x, y)), 28)
  const rbc = new THREE.InstancedMesh(rbcG, new THREE.MeshPhysicalMaterial({ color: '#c8102e', roughness: 0.35, clearcoat: 0.6, sheen: 0.8, sheenColor: C('#ff7080') }), 220)
  const wbc = new THREE.InstancedMesh(lumpy(new THREE.IcosahedronGeometry(1, 3), 0.12, 3), new THREE.MeshPhysicalMaterial({ color: '#f1e6e0', roughness: 0.6, sheen: 1, sheenColor: C('#ffffff'), transmission: 0, transparent: true, opacity: 0.92 }), 6)
  rbc.frustumCulled = wbc.frustumCulled = false
  rbc.castShadow = true
  scene.add(rbc, wbc)
  const cells = Array.from({ length: 226 }, (_, i) => {
    let y = 0, z = 0
    do { y = Y + (r() - 0.5) * 2 * (R - 1.5); z = (r() - 0.5) * 2 * (R - 1.5) } while (Math.hypot(y - Y, z) > R - 1.5 || (y < 3.2 && Math.abs(z - CAST.z) < 2.6) || (Math.abs(z - EYE.z) < 1.6 && y < 3.5))
    return { x: (r() - 0.5) * 70, y, z, sp: 1.2 + r() * 1.4, rx: r() * 6, ry: r() * 6, s: i >= 220 ? 1 + r() * 0.6 : 0.9 + r() * 0.3 }
  })
  const o = new THREE.Object3D()
  return {
    scene, exposure: 0.85, update: (t, dt) => {
      cells.forEach((c, i) => {
        c.x += c.sp * dt; if (c.x > 35) c.x -= 70
        o.position.set(c.x, c.y + Math.sin(t + i) * 0.2, c.z); o.rotation.set(c.rx + t * 0.3, c.ry + t * 0.2, 0); o.scale.setScalar(c.s); o.updateMatrix()
        if (i < 220) rbc.setMatrixAt(i, o.matrix); else wbc.setMatrixAt(i - 220, o.matrix)
      })
      rbc.instanceMatrix.needsUpdate = wbc.instanceMatrix.needsUpdate = true
      glow.intensity = 30 + Math.sin(t * 6.3) ** 8 * 40 // heartbeat
    },
  }
}

export const BUILDERS: Record<Env, (ctx: Ctx) => EnvBuild> = { classroom, ancient, medieval, industrial, modern, future, space, ocean, forest, desert, mountains, city, lab, body }
