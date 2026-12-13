import { useEffect, useRef, useState } from 'react'
import type * as T from 'three' // type-only: erased, three itself is loaded dynamically

export type RobotState = 'idle' | 'talking' | 'thinking' | 'happy' | 'drawing' | 'listening' | 'celebrate' | 'oops'

type Props = { state?: RobotState; size?: number; className?: string; label?: string; interactive?: boolean }
type Anim = RobotState | 'wave' // 'wave' is the short click reaction, never exposed as data-state
const KEYS = ['bob', 'turn', 'spin', 'shift', 'lean', 'hx', 'hy', 'hz', 'lx', 'lz', 'rx', 'rz', 'eye', 'wide', 'happy', 'squint',
  'smile', 'open', 'ooh', 'frown', 'ex', 'ey', 'glow', 'ant', 'marker', 'board', 'zoom', 'confetti', 'look', 'reach'] as const
type Pose = Record<(typeof KEYS)[number], number>
const ANIMS: Anim[] = ['idle', 'talking', 'thinking', 'happy', 'drawing', 'listening', 'celebrate', 'oops', 'wave']
const pulse = (t: number, f: number, sharp = 6) => Math.max(0, Math.sin(t * f)) ** sharp // occasional 0..1 bump

// Each state's target pose at time t (seconds); the loop blends them with smoothed weights.
function pose(s: Anim, t: number): Pose {
  const S = Math.sin
  const p: Pose = { bob: S(t * 1.6) * 0.07, turn: 0, spin: 0, shift: 0, lean: 0, hx: 0, hy: S(t * 0.5) * 0.1, hz: S(t * 0.7) * 0.04,
    lx: S(t * 0.9) * 0.06, lz: -0.15, rx: 0, rz: 0.15, eye: 1, wide: 0, happy: 0, squint: 0, smile: 0.7, open: 0, ooh: 0, frown: 0,
    ex: 0, ey: 0, glow: 1, ant: 1, marker: 0, board: 0, zoom: 0, confetti: 0, look: 0, reach: 0 }
  switch (s) {
    case 'idle': // breathing, curious tilts, follows the pointer
      return { ...p, hz: p.hz + (pulse(t, 0.37) - pulse(t, 0.29)) * 0.22, look: 1, rz: 0.15 + pulse(t, 0.45, 8) * 0.4 * S(t * 6) }
    case 'talking': { // explaining: open-palm gestures, sometimes points to a side "board"
      const c = S(t * 0.7), pl = Math.max(0, c) ** 4, pr = Math.max(0, -c) ** 4, g = 1 - pl - pr
      return { ...p, hx: S(t * 4.6) * 0.06 + pulse(t, 2.3, 4) * 0.08, hy: S(t * 1.3) * 0.1 + (pr - pl) * 0.35, look: 0.4,
        smile: 0.2, open: 0.2 + 0.8 * Math.abs(S(t * 9) * S(t * 3.1 + 1)), glow: 1.5,
        rx: g * (-1.2 + S(t * 2.4) * 0.35) - pr * 0.2, rz: g * (0.45 + S(t * 1.9) * 0.2) + pr * 1.45,
        lx: g * (-0.3 + S(t * 1.7) * 0.15) - pl * 0.2, lz: g * (-0.25 + S(t * 2.1) * 0.1) - pl * 1.45 }
    }
    case 'thinking': // hand on chin, eyes up to the side, antenna "…" pulse
      return { ...p, bob: S(t * 1.1) * 0.03, hz: 0.2 + S(t * 0.8) * 0.04, hy: -0.18, hx: -0.12, ex: 0.07, ey: 0.07, smile: 0, ooh: 0.6,
        ant: 1 + 1.4 * pulse(t, 4, 2), glow: 1.2, rz: -0.35, rx: -2.1 + S(t * 1.5) * 0.05 }
    case 'happy': { // arc eyes, little bounce
      const b = Math.abs(S(t * 4.5))
      return { ...p, bob: b * 0.16, hz: S(t * 4.5) * 0.08, happy: 1, eye: 0, smile: 1, glow: 1.5, look: 0.5,
        lz: -0.9 + S(t * 9) * 0.2, rz: 0.9 - S(t * 9) * 0.2 }
    }
    case 'drawing': { // back to viewer, scribbling on the board, glancing over the shoulder
      const glance = pulse(t, 0.55, 4)
      return { ...p, turn: 2.6, shift: 0.8, hy: -0.9 * glance, hx: -0.1 + S(t * 7) * 0.02, smile: 0.8, marker: 1, board: 1, zoom: 2.4,
        rx: -2.25 + S(t * 7) * 0.08 + S(t * 0.9) * 0.12, rz: 0.55 + S(t * 1.3) * 0.25 + Math.cos(t * 7) * 0.07, lz: -0.25 }
    }
    case 'listening': // head tilt, hand cupped at the ear, wide eyes
      return { ...p, hz: -0.25 + S(t * 1.2) * 0.04, hx: 0.05, hy: -0.12, wide: 1, smile: 0, ooh: 0.4, ant: 1 + 1.2 * pulse(t, 3, 2),
        lz: -2.85, lx: -0.4 + S(t * 2) * 0.05, look: 0.3 }
    case 'celebrate': { // jumps, both arms waving, spin, confetti
      const ph = (t % 3.2) / 3.2, spin = ph < 0.3 ? (1 - Math.cos((ph / 0.3) * Math.PI)) * Math.PI : 0
      return { ...p, bob: Math.abs(S(t * 3.4)) * 0.38, spin, happy: 1, eye: 0, smile: 1, glow: 1.8, ant: 2, zoom: 1.2, confetti: 1,
        reach: 0.55, lz: -2.75 + S(t * 12) * 0.3, rz: 2.75 + S(t * 12 + 1) * 0.3, hz: S(t * 3.4) * 0.1 }
    }
    case 'oops': // > < eyes, frown, slow head shake, scratching head, slump
      return { ...p, bob: -0.06 + S(t * 1.2) * 0.02, lean: 0.14, hx: 0.12, hy: S(t * 2) * 0.28, eye: 0, squint: 1, smile: 0, frown: 1, glow: 0.7,
        ant: 0.5, reach: 0.35, rz: 2.85 + S(t * 14) * 0.1, rx: -0.3, lz: -0.05 }
    case 'wave': // click reaction
      return { ...p, bob: Math.abs(S(t * 6)) * 0.1, happy: 1, eye: 0, smile: 1, glow: 1.6, hz: -0.1, reach: 0.4, rz: 2.7 + S(t * 14) * 0.35, rx: -0.2 }
  }
}

export default function Robot({ state = 'idle', size = 120, className, label = 'XPLNR robot', interactive = true }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const stateRef = useRef(state)
  const poke = useRef(-1e9) // performance.now() of the last click
  const api = useRef<{ resize: (n: number) => void } | null>(null)
  const sizeRef = useRef(size)
  const [mode, setMode] = useState<'loading' | 'ready' | 'fallback'>('loading')
  stateRef.current = state
  sizeRef.current = size

  useEffect(() => {
    let disposed = false
    let cleanup = () => {}
    ;(async () => {
      try {
        const THREE = await import('three')
        const el = host.current
        if (disposed || !el) return
        const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true }) // throws without WebGL
        renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
        renderer.outputColorSpace = THREE.SRGBColorSpace
        renderer.toneMapping = THREE.ACESFilmicToneMapping
        renderer.domElement.style.display = 'block'
        el.appendChild(renderer.domElement)

        const accent = new THREE.Color('#7c5cff'), accent2 = new THREE.Color('#22d3ee'), warm = new THREE.Color('#ffb547')

        const scene = new THREE.Scene()
        const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50)
        scene.add(new THREE.HemisphereLight(0xffffff, 0x8a86a8, 1.6))
        const sun = new THREE.DirectionalLight(0xffffff, 2.2)
        sun.position.set(2.5, 4, 5)
        const rim = new THREE.DirectionalLight(accent2, 1.2)
        rim.position.set(-4, 2, -3)
        const back = new THREE.DirectionalLight(0xffffff, 1) // lights the back when it turns to draw
        back.position.set(0, 2, -5)
        scene.add(sun, rim, back)

        const shell = new THREE.MeshPhysicalMaterial({ color: 0xfbf9ff, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.2, sheen: 0.4, sheenColor: accent })
        const trim = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.35, metalness: 0.1 })
        const visorMat = new THREE.MeshPhysicalMaterial({ color: 0x1d1745, roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05 })
        const capMat = new THREE.MeshStandardMaterial({ color: 0x2a2266, roughness: 0.6 })
        const glowMat = new THREE.MeshStandardMaterial({ color: accent2, emissive: accent2, emissiveIntensity: 1.4 })
        const antMat = new THREE.MeshStandardMaterial({ color: warm, emissive: warm, emissiveIntensity: 1 }) // tassel light
        const blushMat = new THREE.MeshBasicMaterial({ color: '#ff8fb8', transparent: true, opacity: 0.85, toneMapped: false })
        const fx = (c: T.Color) => new THREE.MeshBasicMaterial({ color: c, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
        const mesh = (g: T.BufferGeometry, m: T.Material, p: [number, number, number], parent: T.Object3D) => {
          const o = new THREE.Mesh(g, m)
          o.position.set(...p)
          parent.add(o)
          return o
        }
        const show = (o: T.Object3D, s: number) => { o.visible = s > 0.01; o.scale.setScalar(Math.max(0.001, s)) }

        const root = new THREE.Group()
        scene.add(root)
        const body = new THREE.Group()
        root.add(body)
        // one smooth egg: round "head" dome on top (centre HY), longer ellipse below; lathed, so cheap
        const HY = 0.3, R = 0.86
        const prof: T.Vector2[] = []
        for (let i = 0; i <= 12; i++) { const a = (i / 12) * Math.PI / 2; prof.push(new THREE.Vector2(R * Math.sin(a) + 1e-3, HY - 1.2 * Math.cos(a))) }
        for (let i = 1; i <= 12; i++) { const a = (i / 12) * Math.PI / 2; prof.push(new THREE.Vector2(R * Math.cos(a) + 1e-3, HY + R * Math.sin(a))) }
        mesh(new THREE.LatheGeometry(prof, 40), shell, [0, 0, 0], body)
        mesh(new THREE.TorusGeometry(0.77, 0.045, 10, 48), trim, [0, -0.25, 0], body).rotation.x = Math.PI / 2 // colour band
        const chest = mesh(new THREE.CircleGeometry(0.08, 20), glowMat, [0, -0.5, 0.66], body)
        chest.rotation.x = -0.55
        mesh(new THREE.CircleGeometry(0.15, 24), trim, [0, -0.3, -0.75], body).rotation.set(0.4, Math.PI, 0) // back hatch
        const flame = mesh(new THREE.ConeGeometry(0.16, 0.42, 16, 1, true), fx(accent2), [0, -1.1, 0], body) // thruster glow
        flame.rotation.x = Math.PI
        // head = face + cap; pivots at the dome centre so the visor slides over the round top
        const head = new THREE.Group()
        head.position.set(0, HY, 0)
        body.add(head)
        // round porthole visor (a sphere cap tilted slightly up) with a violet rim
        mesh(new THREE.SphereGeometry(0.92, 32, 8, 0, Math.PI * 2, 0, 0.6), visorMat, [0, 0, 0], head).rotation.x = Math.PI / 2 - 0.15
        const rimRing = mesh(new THREE.TorusGeometry(0.92 * Math.sin(0.6), 0.04, 8, 40), trim, [0, 0.92 * Math.cos(0.6) * Math.sin(0.15), 0.92 * Math.cos(0.6) * Math.cos(0.15)], head)
        rimRing.rotation.x = -0.15
        const RF = 0.935, face = (o: T.Object3D, x: number, y: number) => { // stick o onto the visor surface
          o.position.set(x, y, Math.sqrt(RF * RF - x * x - y * y))
          o.rotation.x = -Math.asin(y / RF); o.rotation.y = Math.asin(x / RF)
        }
        const eyeG = new THREE.CapsuleGeometry(0.11, 0.16, 6, 16), arcG = new THREE.TorusGeometry(0.13, 0.04, 8, 20, Math.PI)
        const barG = new THREE.CapsuleGeometry(0.035, 0.13, 4, 8)
        const eyes = [0, 1].map(() => { const e = mesh(eyeG, glowMat, [0, 0, 0], head); return e })
        const arcs = [-0.3, 0.3].map(x => { const a = mesh(arcG, glowMat, [0, 0, 0], head); face(a, x, 0.12); return a })
        const cheeks = [-0.5, 0.5].map(x => { const c = mesh(new THREE.CircleGeometry(0.08, 16), blushMat, [0, 0, 0], head); face(c, x, -0.08); c.scale.y = 0.6; return c })
        const squints = [-1, 1].map(sx => {
          const g = new THREE.Group()
          face(g, sx * 0.3, 0.12)
          head.add(g)
          mesh(barG, glowMat, [0, 0.04, 0], g).rotation.z = -sx * 1.14
          mesh(barG, glowMat, [0, -0.04, 0], g).rotation.z = sx * 1.14
          return g
        })
        const mouthG = new THREE.TorusGeometry(0.12, 0.03, 8, 20, Math.PI)
        const mOpen = mesh(new THREE.SphereGeometry(1, 20, 12), glowMat, [0, 0, 0], head)
        face(mOpen, 0, -0.2)
        const mSmile = mesh(mouthG, glowMat, [0, 0, 0], head)
        face(mSmile, 0, -0.12); mSmile.rotation.z = Math.PI
        const mFrown = mesh(mouthG, glowMat, [0, 0, 0], head)
        face(mFrown, 0, -0.27)
        const mOoh = mesh(new THREE.TorusGeometry(0.055, 0.025, 8, 20), glowMat, [0, 0, 0], head)
        face(mOoh, 0, -0.2)
        // graduation cap with a swinging tassel (its bead is the "thinking" light)
        mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.22, 24), capMat, [0, 0.76, 0], head)
        const top = mesh(new THREE.BoxGeometry(1.05, 0.06, 1.05), capMat, [0, 0.9, 0], head)
        top.rotation.set(0.12, Math.PI / 4, 0)
        mesh(new THREE.SphereGeometry(0.05, 12, 8), antMat, [0, 0.95, 0], head)
        const tassel = new THREE.Group()
        tassel.position.set(0.72, 0.9, 0.08)
        head.add(tassel)
        mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.3, 6), antMat, [0, -0.15, 0], tassel)
        const ant = mesh(new THREE.ConeGeometry(0.06, 0.16, 10), antMat, [0, -0.34, 0], tassel)
        // floating mitten hands on invisible shoulder pivots, so gestures read clearly
        const arm = (x: number) => {
          const pivot = new THREE.Group()
          pivot.position.set(x, -0.25, 0)
          body.add(pivot)
          const ext = new THREE.Group() // slides along the (invisible) arm so hands can reach above the head
          pivot.add(ext)
          const hand = mesh(new THREE.SphereGeometry(0.17, 20, 14), shell, [0, -0.62, 0], ext)
          hand.scale.set(1, 1.15, 0.8)
          mesh(new THREE.SphereGeometry(0.07, 12, 8), shell, [Math.sign(x) * -0.15, 0.03, 0.05], hand) // thumb
          mesh(new THREE.TorusGeometry(0.12, 0.035, 8, 24), trim, [0, -0.47, 0], ext).rotation.x = Math.PI / 2 // cuff
          return pivot
        }
        const armL = arm(-0.98), armR = arm(0.98)
        const marker = new THREE.Group()
        marker.position.set(0, -0.72, 0.06)
        armR.children[0].add(marker)
        mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.42, 12), antMat, [0, -0.12, 0], marker)
        mesh(new THREE.ConeGeometry(0.065, 0.12, 12), glowMat, [0, -0.39, 0], marker).rotation.x = Math.PI

        // whiteboard (dark glass board with glowing strokes) – lives in the scene so it doesn't turn with the robot
        const board = new THREE.Group()
        board.position.set(-0.5, 0.45, -1.15)
        scene.add(board)
        const boardMat = new THREE.MeshStandardMaterial({ color: 0x151a33, roughness: 0.5, transparent: true })
        mesh(new THREE.PlaneGeometry(2.7, 1.7), boardMat, [0, 0, 0], board)
        const frameMat = new THREE.MeshStandardMaterial({ color: accent, transparent: true })
        mesh(new THREE.PlaneGeometry(2.86, 1.86), frameMat, [0, 0, -0.01], board)
        const V = (x: number, y: number) => new THREE.Vector3(x, y, 0.02)
        const line = (pts: T.Vector3[]) => { const c = new THREE.CurvePath<T.Vector3>(); for (let i = 1; i < pts.length; i++) c.add(new THREE.LineCurve3(pts[i - 1], pts[i])); return c }
        const smooth = (pts: T.Vector3[], closed = false) => new THREE.CatmullRomCurve3(pts, closed)
        const ink = [accent2, new THREE.Color('#ffd166')].map(c => new THREE.MeshBasicMaterial({ color: c, transparent: true, toneMapped: false }))
        const strokes = [
          smooth([-1.1, -0.85, -0.6, -0.35, -0.1, 0.15].map((x, i) => V(x, 0.6 + (i % 2 ? 0.07 : -0.03)))), // heading squiggle
          line([V(-1.05, 0.35), V(-1.05, -0.6), V(0.15, -0.6)]), // axes
          smooth([V(-0.95, -0.5), V(-0.6, -0.4), V(-0.3, -0.1), V(-0.05, 0.3)]), // curve
          smooth([0, 1, 2, 3, 4, 5].map(i => V(0.75 + Math.cos(i) * 0.32, -0.05 + Math.sin(i) * 0.32)), true), // circle
          line([V(0.45, -0.55), V(1.1, -0.55)]), // underline
        ].map((c, i) => mesh(new THREE.TubeGeometry(c, 48, 0.028, 5, false), ink[i % 2], [0, 0, 0], board))

        // confetti burst (instanced, celebrate only)
        const confetti = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.09, 0.14), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), 28)
        const palette = [accent, accent2, new THREE.Color('#ffd166'), new THREE.Color('#ff6b9a')]
        for (let i = 0; i < confetti.count; i++) confetti.setColorAt(i, palette[i % palette.length])
        scene.add(confetti)
        const dummy = new THREE.Object3D()

        // soft shadow from a radial-gradient canvas texture
        const cv = document.createElement('canvas')
        cv.width = cv.height = 64
        const ctx = cv.getContext('2d')!
        const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
        grad.addColorStop(0, 'rgba(0,0,0,0.45)'); grad.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.fillStyle = grad; ctx.fillRect(0, 0, 64, 64)
        const shadowTex = new THREE.CanvasTexture(cv)
        const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })
        const shadow = mesh(new THREE.PlaneGeometry(1.8, 1.8), shadowMat, [0, -1.6, 0], scene)
        shadow.rotation.x = -Math.PI / 2
        const ringMat = fx(accent2)
        mesh(new THREE.RingGeometry(0.5, 0.58, 40), ringMat, [0, 0.01, 0], shadow) // hover pad glow
        const tsw = { x: 0, z: 0, vx: 0, vz: 0, bob: 0, spin: 0 } // tassel spring

        // animation state
        const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
        const w = Object.fromEntries(ANIMS.map(s => [s, s === stateRef.current ? 1 : 0])) as Record<Anim, number>
        const look = { x: 0, y: 0, tx: 0, ty: 0 }
        const seed = Math.random() * 100 // de-syncs multiple robots on one page
        let last = performance.now(), raf = 0, visible = true, nextBlink = 2
        const onPointer = (e: PointerEvent) => {
          const r = el.getBoundingClientRect()
          look.ty = Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / innerWidth * 2)) * 0.35
          look.tx = Math.max(-1, Math.min(1, (e.clientY - r.top - r.height / 2) / innerHeight * 2)) * 0.22
        }
        const draw = (now: number, snap = false) => {
          const t = now / 1000 + seed, dt = Math.min(0.1, (now - last) / 1000)
          last = now
          const k = snap ? 1 : 1 - Math.exp(-dt * 6)
          const target: Anim = now - poke.current < 1500 ? 'wave' : stateRef.current
          let sum = 0
          for (const s of ANIMS) sum += (w[s] += ((s === target ? 1 : 0) - w[s]) * k)
          const p = Object.fromEntries(KEYS.map(key => [key, 0])) as Pose
          for (const s of ANIMS) {
            if (w[s] < 0.001) continue
            const q = pose(s, t)
            const q0 = reduced ? pose(s, 1) : q // reduced motion: keep the pose, damp the movement to 15%
            for (const key of KEYS) p[key] += (q0[key] + (q[key] - q0[key]) * 0.15) * w[s] / sum
          }
          if (reduced) { p.spin = 0; p.confetti = 0; p.bob = Math.min(p.bob, 0.03) }
          look.x += (look.tx - look.x) * k; look.y += (look.ty - look.y) * k
          if (t > nextBlink + 0.15) nextBlink = t + 2 + Math.random() * 3
          const blink = !snap && t > nextBlink ? 0.1 : 1

          root.position.x = p.shift
          root.rotation.y = p.turn + p.spin
          body.position.y = p.bob
          body.rotation.x = p.lean
          shadow.position.x = p.shift
          shadow.scale.setScalar(1 - Math.max(0, p.bob) * 0.6)
          shadowMat.opacity = Math.max(0.2, 1 - Math.max(0, p.bob) * 1.5)
          ringMat.opacity = 0.35 + 0.15 * Math.sin(t * 3)
          flame.scale.set(1, 0.8 + 0.2 * Math.sin(t * 23) + Math.max(0, p.bob) * 1.5, 1)
          ;(flame.material as T.MeshBasicMaterial).opacity = 0.45 + 0.1 * Math.sin(t * 17)
          // tassel: damped spring pushed by head tilt, vertical bob velocity and spin
          if (dt > 0) {
            const vb = (p.bob - tsw.bob) / dt, vs = (p.turn + p.spin - tsw.spin) / dt
            tsw.bob = p.bob; tsw.spin = p.turn + p.spin
            tsw.vz += ((-p.hz + vs * 0.08 - tsw.z) * 60 - tsw.vz * 5) * dt
            tsw.vx += ((-p.hx - p.lean + vb * 0.4 - tsw.x) * 60 - tsw.vx * 5) * dt
            tsw.z += tsw.vz * dt; tsw.x += tsw.vx * dt
          }
          tassel.rotation.set(tsw.x, 0, tsw.z + Math.sin(t * 1.7) * 0.05)
          head.rotation.set(p.hx + look.x * p.look, p.hy + look.y * p.look, p.hz)
          armL.rotation.set(p.lx, 0, p.lz); armR.rotation.set(p.rx, 0, p.rz)
          armL.children[0].position.y = armR.children[0].position.y = -0.62 * p.reach
          const open = Math.max(0, p.eye)
          eyes.forEach((e, i) => {
            e.visible = open > 0.02
            e.scale.set(Math.max(0.001, open * (1 + 0.25 * p.wide)), Math.max(0.001, open * blink * (1 + 0.35 * p.wide)), 1)
            face(e, (i ? 0.3 : -0.3) + p.ex + look.y * p.look * 0.15, 0.12 + p.ey - look.x * p.look * 0.15)
          })
          cheeks.forEach(c => { c.visible = p.happy > 0.05; c.scale.set(p.happy + 0.001, p.happy * 0.6 + 0.001, 1) })
          arcs.forEach(a => show(a, p.happy))
          squints.forEach(g => show(g, p.squint))
          mOpen.visible = p.open > 0.02
          mOpen.scale.set(0.11 * p.open + 0.001, 0.02 + p.open * 0.09, 0.02)
          show(mSmile, p.smile); show(mFrown, p.frown); show(mOoh, p.ooh)
          glowMat.emissiveIntensity = 0.9 * p.glow
          antMat.emissiveIntensity = p.ant
          ant.scale.setScalar(0.9 + p.ant * 0.1)
          chest.scale.setScalar(0.9 + 0.1 * Math.sin(t * 3))
          show(marker, p.marker)
          // board fades/grows in; strokes draw on progressively, looping every 7s
          board.visible = p.board > 0.01
          board.scale.setScalar(0.6 + 0.4 * p.board)
          boardMat.opacity = frameMat.opacity = p.board * 0.95
          ink.forEach(m => (m.opacity = p.board))
          const prog = (reduced ? 1 : Math.min(1, (t % 7) / 5.5)) * strokes.length
          strokes.forEach((s, i) => {
            const n = s.geometry.index!.count, f = Math.max(0, Math.min(1, prog - i))
            s.geometry.setDrawRange(0, Math.floor(f * n / 30) * 30) // 30 = indices per tube segment (5 radial × 6)
          })
          // confetti fountain above the head
          confetti.visible = p.confetti > 0.01
          if (confetti.visible) {
            for (let i = 0; i < confetti.count; i++) {
              const a = i * 2.4, ph = (t * 0.5 + i / confetti.count) % 1
              dummy.position.set(Math.cos(a) * (0.3 + ph * 1.5), 1.2 + 2.4 * ph - 3.8 * ph * ph, 0.3 + Math.sin(a) * 0.6)
              dummy.rotation.set(t * 4 + i, t * 3 + a, 0)
              dummy.scale.setScalar(p.confetti * (1 - ph * 0.4))
              dummy.updateMatrix()
              confetti.setMatrixAt(i, dummy.matrix)
            }
            confetti.instanceMatrix.needsUpdate = true
          }
          camera.position.set(0, 0.15 + p.zoom * 0.08, 8.4 + p.zoom)
          camera.lookAt(0, -0.1 + p.zoom * 0.04, 0)
          renderer.render(scene, camera)
        }
        const loop = (now: number) => { draw(now); raf = requestAnimationFrame(loop) }
        const sync = () => {
          cancelAnimationFrame(raf)
          if (visible && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(loop) }
        }
        const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync() })
        io.observe(el)
        document.addEventListener('visibilitychange', sync)
        if (!reduced) addEventListener('pointermove', onPointer)
        api.current = { resize: n => { renderer.setSize(n, n); draw(performance.now()) } }
        api.current.resize(sizeRef.current)
        draw(performance.now(), true)
        sync()
        setMode('ready')
        cleanup = () => {
          cancelAnimationFrame(raf)
          io.disconnect()
          document.removeEventListener('visibilitychange', sync)
          removeEventListener('pointermove', onPointer)
          scene.traverse(o => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as T.Material).dispose() } })
          shadowTex.dispose()
          renderer.dispose()
          renderer.domElement.remove()
          api.current = null
        }
      } catch {
        if (!disposed) setMode('fallback')
      }
    })()
    return () => { disposed = true; cleanup() }
  }, [])

  useEffect(() => { api.current?.resize(size) }, [size])

  // .robot / .robot-fallback styles live in index.css
  return (
    <div ref={host} role="img" aria-label={label} className={['robot', className].filter(Boolean).join(' ')}
      data-state={state} onClick={interactive ? () => { poke.current = performance.now() } : undefined}
      style={{ width: size, height: size, display: 'inline-block', position: 'relative', cursor: interactive ? 'pointer' : undefined }}>
      {mode === 'fallback' && (
        <span className="robot-fallback" aria-hidden="true"
          style={{ fontSize: size * 0.7, lineHeight: `${size}px`, display: 'block', textAlign: 'center' }}>🤖</span>
      )}
    </div>
  )
}
