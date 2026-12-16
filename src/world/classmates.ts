// Live classmates in the classroom: seated clones of the CC0 character with name tags, raised hands and reaction bubbles.
import { THREE } from './kit'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import { humanGltf, buildAvatar, type Gender } from './cast'
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'

export type Classmate = { id: string; name: string; state: 'idle' | 'hand' | 'talking'; gender?: Gender | null }
const MAX = 12, BUBBLE_S = 3.5
const SHIRTS = ['#7c5cff', '#22a6b3', '#e17055', '#00b894', '#fdcb6e', '#0984e3', '#d63031', '#e84393', '#2d3436', '#55efc4', '#a29bfe', '#fab1a0']
const SKINS = ['#f3d2b5', '#e8b98f', '#d9a07c', '#c68642', '#b07448', '#a0673d', '#8d5524', '#6f4325'] // light to deep, incl. typical Indian tones
const HAIR = ['#121212', '#2b1d14', '#3b2a1a', '#5a3825', '#8a5a2b', '#2b2b3a']
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0 }

function label(text: string, bubble: boolean) {
  const c = document.createElement('canvas'), W = bubble ? 512 : 384, H = bubble ? 150 : 72
  c.width = W; c.height = H
  const g = c.getContext('2d')!
  g.font = `${bubble ? 600 : 500} ${bubble ? 52 : 34}px system-ui, "Segoe UI", sans-serif`
  const tw = Math.min(W - 40, g.measureText(text).width + (bubble ? 56 : 36)), x = (W - tw) / 2, h = bubble ? 104 : 56, r = h / 2
  g.beginPath(); g.roundRect(x, 4, tw, h, r)
  if (bubble) { g.moveTo(W / 2 - 16, h + 2); g.lineTo(W / 2, h + 30); g.lineTo(W / 2 + 16, h + 2) }
  g.fillStyle = bubble ? 'rgba(255,255,255,0.96)' : 'rgba(18,14,38,0.55)'; g.fill()
  g.fillStyle = bubble ? '#1d1745' : '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'
  g.fillText(text, W / 2, 4 + h / 2, tw - 24)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false }))
  s.scale.set(bubble ? 1.7 : 1.15, (bubble ? 1.7 : 1.15) * H / W, 1) // readable from the camera ~8-12 m away
  s.renderOrder = 10
  return s
}
const freeSprite = (s: THREE.Sprite) => { s.removeFromParent(); s.material.map?.dispose(); s.material.dispose() }

type Seat = {
  id: string; gender: Gender; state: Classmate['state']; wrap: THREE.Group; tag: THREE.Sprite; phase: number
  mixer?: THREE.AnimationMixer; head?: THREE.Object3D; torso?: THREE.Object3D; arm?: THREE.Object3D; fore?: THREE.Object3D; fist?: THREE.Object3D
  bubble?: { s: THREE.Sprite; age: number }; mats: THREE.Material[]; look: number
}

export function createClassmates(lowEnd: boolean) {
  const group = new THREE.Group()
  let seats: [number, number][] = []
  const bySeat: (Seat | null)[] = Array(MAX).fill(null)
  let roster: Classmate[] = [], more: THREE.Sprite | null = null, acc = 0
  const models: Partial<Record<Gender, GLTF | 'loading' | 'failed'>> = {} // each body loads on first use

  const body = (s: Seat) => {
    const h = hash(s.id), gltf = models[s.gender]
    if (!gltf) { models[s.gender] = 'loading'; humanGltf(s.gender).then(g => { models[s.gender] = g }, () => { models[s.gender] = 'failed' }).then(rebuild); return }
    if (gltf === 'loading') return
    if (gltf === 'failed') {
      const a = buildAvatar() // stand-in; its own model upgrade also fails, so it stays simple
      a.update(0, 'idle', true); a.group.scale.setScalar(0.9); s.wrap.add(a.group); return
    }
    const root = cloneSkinned(gltf.scene)
    const k = gltf.userData.k as number
    root.scale.setScalar(k); root.position.set(0, -gltf.userData.minY * k, 0)
    const tint: Record<string, string> = { Skin: SKINS[h % SKINS.length], Shirt: SHIRTS[(h >>> 4) % SHIRTS.length], Hair: HAIR[(h >>> 8) % HAIR.length] }
    root.traverse(o => {
      const m = o as THREE.SkinnedMesh
      if (!m.isMesh) return
      m.castShadow = !lowEnd; m.receiveShadow = !lowEnd; m.frustumCulled = false
      const mat = m.material as THREE.MeshStandardMaterial
      if (tint[mat.name]) { m.material = mat.clone(); (m.material as THREE.MeshStandardMaterial).color.set(tint[mat.name]); s.mats.push(m.material) } // only the varied parts get their own material
    })
    root.traverse(o => {
      if (o.name === 'Head') s.head = o; else if (o.name === 'Torso') s.torso = o
      else if (o.name === 'UpperArmR') s.arm = o; else if (o.name === 'LowerArmR') s.fore = o; else if (o.name === 'FistR') s.fist = o
    })
    s.mixer = new THREE.AnimationMixer(root)
    const clip = gltf.animations.find(a => a.name === 'SitDown')
    if (clip) { const a = s.mixer.clipAction(clip); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.play(); a.time = clip.duration - 0.001 }
    s.mixer.update(0)
    s.wrap.scale.setScalar(0.9)
    s.wrap.add(root)
  }

  const rebuild = () => {
    for (const s of bySeat) if (s && !s.wrap.children.some(c => c !== s.tag && c !== s.bubble?.s)) body(s)
  }

  const set = (list: Classmate[]) => {
    roster = list.slice(0, 40)
    const ids = new Set(roster.map(c => c.id))
    bySeat.forEach((s, i) => { if (s && !ids.has(s.id)) { drop(s); bySeat[i] = null } })
    for (const c of roster) {
      const gender: Gender = c.gender ?? (hash(c.id) & 1 ? 'male' : 'female')
      let s = bySeat.find(x => x?.id === c.id)
      if (s && s.gender !== gender) { drop(s); bySeat[bySeat.indexOf(s)] = null; s = undefined } // re-seat with the new body
      if (!s) {
        const start = hash(c.id) % MAX
        let i = -1
        for (let k = 0; k < MAX; k++) if (!bySeat[(start + k) % MAX]) { i = (start + k) % MAX; break }
        if (i < 0 || !seats[i]) continue // full: counted in "+N more"
        s = { id: c.id, gender, state: c.state, wrap: new THREE.Group(), tag: label(c.name.slice(0, 20), false), phase: (hash(c.id) % 1000) / 100, mats: [], look: 0 }
        s.wrap.position.set(seats[i][0], 0, seats[i][1]); s.wrap.rotation.y = Math.PI
        s.tag.position.set(0, 1.9, 0); s.wrap.add(s.tag)
        group.add(s.wrap); bySeat[i] = s
        body(s)
      }
      s.state = c.state
    }
    const hidden = roster.length - bySeat.filter(Boolean).length
    if (more) { freeSprite(more); more = null }
    if (hidden > 0 && seats.length) {
      more = label(`+${hidden} more`, false)
      more.position.set((seats[1][0] + seats[2][0]) / 2, 2.9, seats[0][1]); group.add(more)
    }
  }
  const drop = (s: Seat) => {
    freeSprite(s.tag); if (s.bubble) freeSprite(s.bubble.s)
    s.mixer?.stopAllAction(); s.mats.forEach(m => m.dispose()); s.wrap.removeFromParent() // shared model geometry stays with the hero
  }

  const bubble = (id: string, text: string) => {
    const s = bySeat.find(x => x?.id === id)
    if (!s) return
    if (s.bubble) freeSprite(s.bubble.s)
    const b = label([...text].slice(0, 30).join(''), true)
    s.wrap.add(b); s.bubble = { s: b, age: 0 }
  }

  const q = new THREE.Quaternion(), pq = new THREE.Quaternion(), a = new THREE.Vector3(), b = new THREE.Vector3(), up = new THREE.Vector3()
  const aim = (bone: THREE.Object3D, child: THREE.Object3D, dir: THREE.Vector3) => { // rotate bone so bone->child points along dir (world)
    bone.updateWorldMatrix(true, true)
    bone.getWorldPosition(a); child.getWorldPosition(b)
    q.setFromUnitVectors(b.sub(a).normalize(), dir)
    bone.getWorldQuaternion(pq); pq.premultiply(q)
    bone.parent!.getWorldQuaternion(q); bone.quaternion.copy(q.invert().multiply(pq))
  }
  /** focus: who is talking (robot or student), else everyone faces the board unless a classmate talks. */
  const update = (t: number, dt: number, focus: THREE.Vector3 | null = null) => {
    for (const s of bySeat) if (s?.bubble) { // bubbles animate every frame
      const e = (s.bubble.age += dt), m = s.bubble.s.material
      m.opacity = Math.min(1, e / 0.25) * Math.min(1, (BUBBLE_S - e) / 0.5)
      s.bubble.s.position.set(0, 2.25 + e * 0.08, 0)
      if (e > BUBBLE_S) { freeSprite(s.bubble.s); s.bubble = undefined }
    }
    acc += dt
    if (acc < 1 / 30) return // skeletons at 30 fps
    const step = acc; acc = 0
    const talker = bySeat.find(s => s?.state === 'talking')
    for (const s of bySeat) {
      if (!s?.mixer) continue
      s.mixer.update(step) // re-applies the held sitting pose
      const at = talker && talker !== s ? talker.wrap.position : focus
      // seats face -z (the board); turn toward whoever talks, as far as a seated person can
      const want = at ? Math.max(-1.4, Math.min(1.4, Math.atan2(-(at.x - s.wrap.position.x), -(at.z - s.wrap.position.z)))) : 0
      s.look += (want - s.look) * (1 - Math.exp(-step * 4))
      if (s.torso) { s.torso.rotation.x += Math.sin(t * 1.7 + s.phase) * 0.025; s.torso.rotation.y += s.look * 0.35 }
      if (s.head) {
        s.head.rotation.y += s.look * 0.65 + Math.sin(t * 0.4 + s.phase) * (at ? 0.05 : 0.2)
        if (s.state === 'talking') s.head.rotation.x += Math.sin(t * 9 + s.phase) * 0.09
      }
      if (s.state === 'hand' && s.arm && s.fore) { // point the right upper arm straight up, forearm following
        up.set(0.12, 1, 0).normalize()
        aim(s.arm, s.fore, up)
        if (s.fist) aim(s.fore, s.fist, up)
      }
    }
  }

  return {
    group, set, bubble, update, count: () => roster.length,
    /** Seats come from the classroom env; any other env hides everyone. */
    attach(scene: THREE.Scene | null, list: [number, number][] | undefined) {
      group.removeFromParent()
      if (!scene || !list) return
      if (list.join() !== seats.join()) { seats = list; bySeat.forEach((s, i) => { if (s) { drop(s); bySeat[i] = null } }); set(roster) }
      scene.add(group)
    },
    dispose() { bySeat.forEach(s => s && drop(s)); if (more) freeSprite(more) },
  }
}
