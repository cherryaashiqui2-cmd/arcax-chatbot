// The learner's avatar (a friendly stylised figure, not a real person) and the time/travel pod they ride in.
import { THREE } from './kit'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import type { RobotState } from '../Robot'

const std = (color: string, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...o })
const part = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D) => {
  const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; parent.add(o); return o
}

export type Gender = 'male' | 'female'

/** The rigged body loads on the first setGender call (the stand-in shows until then). */
export function buildAvatar(gender?: Gender) {
  const group = new THREE.Group(), body = new THREE.Group()
  group.add(body)
  const skin = std('#e7b08a', { roughness: 0.55 }), hoodie = new THREE.MeshPhysicalMaterial({ color: '#7c5cff', roughness: 0.75, sheen: 0.6, sheenColor: new THREE.Color('#c9b8ff') })
  const pants = std('#2a2f4a', { roughness: 0.85 }), shoe = std('#f4f4f8', { roughness: 0.4 }), hairM = std('#3b2a4f', { roughness: 0.7 })
  const ink = std('#1d1745', { roughness: 0.3 })
  const legs = [-1, 1].map(s => {
    const hip = new THREE.Group(); hip.position.set(s * 0.1, 0.86, 0); body.add(hip)
    part(new THREE.CapsuleGeometry(0.085, 0.6, 4, 12), pants, 0, -0.4, 0, hip)
    part(new RoundedBoxGeometry(0.15, 0.1, 0.26, 2, 0.04), shoe, 0, -0.8, 0.05, hip)
    return hip
  })
  const torso = new THREE.Group(); torso.position.y = 0.86; body.add(torso)
  part(new THREE.CapsuleGeometry(0.2, 0.42, 6, 16).scale(1, 1, 0.8), hoodie, 0, 0.3, 0, torso)
  part(new RoundedBoxGeometry(0.34, 0.42, 0.16, 2, 0.06), std('#ffb547', { roughness: 0.7 }), 0, 0.34, -0.2, torso) // backpack
  part(new THREE.TorusGeometry(0.12, 0.035, 8, 20).rotateX(Math.PI / 2), hoodie, 0, 0.7, -0.03, torso) // hood collar
  const arms = [-1, 1].map(s => {
    const sh = new THREE.Group(); sh.position.set(s * 0.25, 0.6, 0); torso.add(sh)
    part(new THREE.CapsuleGeometry(0.06, 0.46, 4, 10), hoodie, 0, -0.27, 0, sh)
    part(new THREE.SphereGeometry(0.065, 12, 10), skin, 0, -0.58, 0, sh)
    return sh
  })
  const head = new THREE.Group(); head.position.y = 0.78; torso.add(head)
  part(new THREE.CylinderGeometry(0.055, 0.06, 0.1, 10), skin, 0, 0.0, 0, head)
  part(new THREE.SphereGeometry(0.17, 32, 24).scale(1, 1.06, 1), skin, 0, 0.17, 0, head)
  part(new THREE.SphereGeometry(0.182, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.55).rotateX(-0.35), hairM, 0, 0.19, -0.015, head)
  for (const s of [-1, 1]) {
    part(new THREE.SphereGeometry(0.022, 10, 8), ink, s * 0.06, 0.18, 0.155, head)
    part(new THREE.SphereGeometry(0.03, 10, 8).scale(1, 0.6, 0.5), std('#ff9db5'), s * 0.1, 0.12, 0.14, head) // cheeks
  }
  part(new THREE.TorusGeometry(0.035, 0.008, 6, 16, Math.PI).rotateZ(Math.PI), ink, 0, 0.115, 0.165, head)
  const helmet = part(new THREE.SphereGeometry(0.3, 32, 24), new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.02, transparent: true, opacity: 0.18, clearcoat: 1, depthWrite: false }), 0, 0.17, 0, head)
  helmet.castShadow = false
  helmet.visible = false
  group.scale.setScalar(0.9)

  let real: null | ((dt: number, mood: RobotState, seated: boolean, walking: boolean) => void) = null
  const update = (t: number, mood: RobotState, seated: boolean, dt = 0, walking = false) => {
    if (real) return real(dt, mood, seated, walking)
    const S = Math.sin
    const cheer = mood === 'celebrate', happy = mood === 'happy', think = mood === 'thinking'
    body.position.y = seated ? -0.4 : cheer ? Math.abs(S(t * 3.4)) * 0.12 : 0
    torso.scale.y = 1 + S(t * 1.8) * 0.012
    legs.forEach((l, i) => { l.rotation.x = seated ? -1.45 : walking ? S(t * 9 + i * Math.PI) * 0.5 : 0; l.rotation.z = seated ? (i ? -0.08 : 0.08) : 0 })
    head.rotation.set(think ? -0.15 : S(t * 0.7) * 0.05, -0.45 + S(t * 0.4) * 0.25, think ? 0.15 : S(t * 0.5) * 0.04)
    const [l, r] = arms
    if (cheer) { l.rotation.set(0, 0, -2.6 + S(t * 9) * 0.25); r.rotation.set(0, 0, 2.6 + S(t * 9 + 1) * 0.25) }
    else if (happy) { l.rotation.set(0, 0, 0.12); r.rotation.set(0, 0, 2.5 + S(t * 10) * 0.35) }
    else if (think) { l.rotation.set(-0.3, 0, -0.15); r.rotation.set(-2.4, 0, 0.55) }
    else if (seated) { l.rotation.set(-0.9, 0, -0.2); r.rotation.set(-0.9, 0, 0.2) }
    else { l.rotation.set(S(t * 0.9) * 0.08, 0, -0.12); r.rotation.set(-S(t * 0.9) * 0.08, 0, 0.12) }
  }
  // Swap the stand-in for the rigged CC0 character once it has loaded; on failure the stand-in (or the previous body) stays.
  let want: Gender | null = null, shown: THREE.Object3D | null = null
  const setGender = (g: Gender) => { if (g !== want) { want = g; loadHuman(g).then(h => { if (want === g) wear(h) }).catch(() => {}) } }
  const p = new THREE.Vector3()
  const wear = (h: Awaited<ReturnType<typeof loadHuman>>) => {
    body.visible = false
    if (shown) group.remove(shown)
    group.add(shown = h.root)
    group.add(helmet); helmet.scale.setScalar(1.6) // the rigged character's head is larger than the stand-in's
    real = (dt, mood, seated, walking) => {
      h.update(dt, mood, seated, walking)
      if (!helmet.visible) return
      if (h.head) { group.updateWorldMatrix(true, true); group.worldToLocal(h.head.getWorldPosition(p)); helmet.position.set(p.x, p.y + 0.25, p.z) } // follow the head bone
      else helmet.position.set(0, h.headY, 0)
    }
  }
  if (gender) setGender(gender)
  return { group, update, helmet, setGender }
}

/** Quaternius "Ultimate Animated Character" (CC0): skinned glTF with Idle / Victory / SitDown clips. */
const humans: Partial<Record<Gender, Promise<GLTF>>> = {}
/** The shared CC0 character per gender, loaded once each; userData.k / userData.minY normalise it to ~1.85 units tall standing on y=0. */
export function humanGltf(gender: Gender = 'female') {
  return humans[gender] ??= new GLTFLoader().loadAsync((import.meta.env?.BASE_URL ?? '/') + `world/models/human/Casual2_${gender === 'male' ? 'Male' : 'Female'}.glb`).then(g => {
    const box = new THREE.Box3().setFromObject(g.scene)
    g.userData = { k: 1.85 / (box.max.y - box.min.y), minY: box.min.y }
    return g
  })
}
function loadHuman(gender: Gender) {
  return humanGltf(gender).then(g => {
    const root = g.scene, k = g.userData.k as number
    root.scale.setScalar(k)
    root.position.y = -g.userData.minY * k
    const tint: Record<string, string> = { Skin: '#d9a07c', Shirt: '#7c5cff', Pants: '#2a2f4a', Hair: '#3b2a4f', Face: '#1d1530' }
    root.traverse(o => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false // skinned bounds don't follow the animation
      const mat = m.material as THREE.MeshStandardMaterial
      if (tint[mat.name]) mat.color.set(tint[mat.name])
      mat.roughness = mat.name === 'Hair' ? 0.5 : 0.75; mat.metalness = 0
    })
    let head: THREE.Object3D | undefined
    root.traverse(o => { if (o.name === 'Head') head = o })
    root.updateWorldMatrix(true, true)
    const headY = head ? head.getWorldPosition(new THREE.Vector3()).y + 0.12 * k : 1.7
    const mixer = new THREE.AnimationMixer(root)
    const act = (name: string, once = false) => {
      const clip = g.animations.find(a => a.name === name)
      const a = clip ? mixer.clipAction(clip) : null
      if (a && once) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true }
      return a
    }
    const clips = { idle: act('Idle'), cheer: act('Victory'), sit: act('SitDown', true), walk: act('Walk') }
    let cur: keyof typeof clips = 'idle'
    clips.idle?.play()
    const update = (dt: number, mood: RobotState, seated: boolean, walking = false) => {
      const want = seated ? 'sit' : walking ? 'walk' : mood === 'celebrate' || mood === 'happy' ? 'cheer' : 'idle'
      if (want !== cur && clips[want]) {
        const next = clips[want]!.reset().play()
        if (clips[cur]) next.crossFadeFrom(clips[cur]!, 0.35, false)
        cur = want
      }
      mixer.update(dt)
      if (head) { // listening: tilt the head; thinking: look up and aside
        if (mood === 'listening') head.rotation.z += 0.28
        else if (mood === 'thinking') { head.rotation.x -= 0.25; head.rotation.y += 0.3 }
      }
    }
    return { root, head, headY, update }
  })
}

/** Glowing pod: gyroscope rings for the time machine, wings + thrusters for the travel machine. */
export function buildPod() {
  const group = new THREE.Group()
  const shell = new THREE.MeshPhysicalMaterial({ color: '#f4f2ff', metalness: 0.6, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.1 })
  const glowM = new THREE.MeshBasicMaterial({ color: '#22d3ee', toneMapped: false })
  const hull = part(new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1.5, 0.75, 2.2), shell, 0, 0, 0, group)
  hull.castShadow = false
  part(new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2).scale(1.45, 1, 2.1), new THREE.MeshStandardMaterial({ color: '#2a2350', roughness: 0.5 }), 0, -0.35, 0, group)
  const canopy = part(new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.47, 1.0, 2.15), new THREE.MeshPhysicalMaterial({ color: '#cfe9ff', roughness: 0.03, metalness: 0, transparent: true, opacity: 0.16, clearcoat: 1, depthWrite: false, side: THREE.DoubleSide }), 0, 0, 0, group)
  canopy.castShadow = false
  part(new THREE.TorusGeometry(1, 0.05, 10, 96).rotateX(Math.PI / 2).scale(1.52, 1, 2.22), glowM, 0, 0, 0, group)
  const under = new THREE.Sprite(new THREE.SpriteMaterial({ color: '#22d3ee', map: glow(), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }))
  under.position.y = -0.8; under.scale.set(4, 2, 1); group.add(under)
  // time machine: two gyroscope rings
  const gyro = new THREE.Group(); group.add(gyro)
  const ringM = new THREE.MeshStandardMaterial({ color: '#c8b8ff', metalness: 0.9, roughness: 0.25, emissive: '#7c5cff', emissiveIntensity: 0.6 })
  const rings = [2.5, 2.8].map((rad, i) => { const m = part(new THREE.TorusGeometry(rad, 0.06, 10, 96), ringM, 0, 0, 0, gyro); m.rotation.x = i ? 0.9 : -0.6; return m })
  // travel machine: wings, tail, thrusters
  const plane = new THREE.Group(); group.add(plane)
  for (const s of [-1, 1]) {
    const w = part(new RoundedBoxGeometry(1.8, 0.07, 0.9, 2, 0.03), shell, s * 2.1, -0.15, 0.4, plane); w.rotation.set(0, s * -0.25, s * -0.12)
    part(new THREE.SphereGeometry(0.07, 8, 6), glowM, s * 2.95, -0.25, 0.55, plane)
  }
  part(new RoundedBoxGeometry(0.07, 0.8, 0.7, 2, 0.03), shell, 0, 0.45, 2.05, plane).rotation.x = -0.4
  const flames = [-0.55, 0.55].map(x => {
    part(new THREE.CylinderGeometry(0.2, 0.26, 0.5, 16).rotateX(Math.PI / 2), shell, x, -0.2, 2.1, plane)
    const f = part(new THREE.ConeGeometry(0.2, 1.4, 16, 1, true).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#22d3ee', transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), x, -0.2, 3, plane)
    f.castShadow = false
    return f
  })
  const seatRobot = new THREE.Vector3(-0.5, 0.06, 0.05), seatAvatar = new THREE.Vector3(0.52, -0.25, 0.1)
  const setKind = (kind: 'time' | 'place', color: THREE.ColorRepresentation) => {
    gyro.visible = kind === 'time'; plane.visible = kind === 'place'
    glowM.color.set(color); (under.material as THREE.SpriteMaterial).color.set(color); ringM.emissive.set(color)
    flames.forEach(f => (f.material as THREE.MeshBasicMaterial).color.set(color))
  }
  const update = (t: number) => {
    rings[0].rotation.y = t * 2.1; rings[1].rotation.z = t * 1.6; gyro.rotation.y = t * 0.7
    flames.forEach((f, i) => f.scale.set(1, 1, 0.8 + Math.sin(t * 30 + i) * 0.2))
  }
  return { group, seatRobot, seatAvatar, setKind, update }
}

let glowCache: THREE.Texture | null = null
function glow() {
  if (glowCache) return glowCache
  const c = document.createElement('canvas'); c.width = c.height = 64
  const g = c.getContext('2d')!, gr = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64)
  return (glowCache = new THREE.CanvasTexture(c))
}
