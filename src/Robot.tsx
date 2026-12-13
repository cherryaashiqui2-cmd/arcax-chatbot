import { useEffect, useRef, useState } from 'react'
import type * as T from 'three' // type-only: erased, three itself is loaded dynamically

export type RobotState = 'idle' | 'talking' | 'thinking' | 'happy'

type Props = { state?: RobotState; size?: number; className?: string; label?: string }
type Pose = Record<'bob' | 'hx' | 'hy' | 'hz' | 'lz' | 'lx' | 'rz' | 'rx' | 'mouth' | 'eye' | 'ex' | 'ey' | 'happy' | 'glow' | 'ant', number>
const STATES: RobotState[] = ['idle', 'talking', 'thinking', 'happy']

// Each state's target pose at time t (seconds); the loop blends them with lerped weights.
function pose(s: RobotState, t: number): Pose {
  const base: Pose = { bob: Math.sin(t * 1.6) * 0.06, hx: 0, hy: Math.sin(t * 0.5) * 0.12, hz: Math.sin(t * 0.7) * 0.04,
    lz: -0.15, lx: 0, rz: 0.15, rx: 0, mouth: 0, eye: 1, ex: 0, ey: 0, happy: 0, glow: 1, ant: 1 }
  if (s === 'idle') {
    const swing = Math.max(0, Math.sin(t * 0.45)) ** 8 // occasional small swing
    return { ...base, rz: 0.15 + swing * 0.5 * Math.sin(t * 6), lx: Math.sin(t * 0.9) * 0.08 }
  }
  if (s === 'talking') return { ...base, hx: Math.sin(t * 5) * 0.07, hy: Math.sin(t * 1.3) * 0.15,
    mouth: 0.25 + 0.75 * Math.abs(Math.sin(t * 9) * Math.sin(t * 3.1 + 1)), glow: 1.6,
    rz: 0.5 + Math.sin(t * 2.4) * 0.15, rx: -1.3 + Math.sin(t * 2.4) * 0.35, lz: -0.2 + Math.sin(t * 1.7) * 0.08 }
  if (s === 'thinking') return { ...base, bob: Math.sin(t * 1.1) * 0.04, hz: 0.22, hy: -0.18, hx: -0.12,
    ex: 0.07, ey: 0.06, ant: 1 + 1.2 * (0.5 + 0.5 * Math.sin(t * 5)), glow: 1.2, rz: -0.35, rx: -2.1, mouth: 0.08 }
  const b = Math.abs(Math.sin(t * 4.5)) // happy
  return { ...base, bob: b * 0.22, hz: Math.sin(t * 4.5) * 0.08, happy: 1, mouth: 0.45, glow: 1.5,
    lz: -2.5 + Math.sin(t * 9) * 0.35, rz: 2.5 - Math.sin(t * 9) * 0.35 }
}

export default function Robot({ state = 'idle', size = 120, className, label = 'XPLNR robot' }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const stateRef = useRef(state)
  const api = useRef<{ resize: (n: number) => void; redraw: () => void } | null>(null)
  const sizeRef = useRef(size)
  const [mode, setMode] = useState<'loading' | 'ready' | 'fallback'>('loading')
  stateRef.current = state
  sizeRef.current = size

  useEffect(() => {
    let disposed = false
    let cleanup = () => {}
    ;(async () => {
      try {
        const [THREE, { RoundedBoxGeometry }] = await Promise.all([
          import('three'), import('three/examples/jsm/geometries/RoundedBoxGeometry.js')])
        const el = host.current
        if (disposed || !el) return
        const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true }) // throws without WebGL
        renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
        renderer.outputColorSpace = THREE.SRGBColorSpace
        renderer.toneMapping = THREE.ACESFilmicToneMapping
        renderer.domElement.style.display = 'block'
        el.appendChild(renderer.domElement)

        const css = getComputedStyle(document.documentElement)
        const col = (v: string, fb: string) => new THREE.Color(css.getPropertyValue(v).trim() || fb)
        const accent = col('--accent', '#6d4aff'), accent2 = col('--accent2', '#00c2ff')

        const scene = new THREE.Scene()
        const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50)
        camera.position.set(0, 0.25, 8.2)
        camera.lookAt(0, 0.05, 0)
        scene.add(new THREE.HemisphereLight(0xffffff, 0x8a86a8, 1.6))
        const sun = new THREE.DirectionalLight(0xffffff, 2.2)
        sun.position.set(2.5, 4, 5)
        const rim = new THREE.DirectionalLight(accent2, 1.2)
        rim.position.set(-4, 2, -3)
        scene.add(sun, rim)

        const shell = new THREE.MeshPhysicalMaterial({ color: 0xf6f5fb, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.25 })
        const trim = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.4, metalness: 0.1 })
        const screen = new THREE.MeshPhysicalMaterial({ color: 0x0d1024, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 })
        const glowMat = new THREE.MeshStandardMaterial({ color: accent2, emissive: accent2, emissiveIntensity: 1.4 })
        const antMat = new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 1 })
        const mesh = (g: T.BufferGeometry, m: T.Material, p?: [number, number, number], parent?: T.Object3D) => {
          const o = new THREE.Mesh(g, m)
          if (p) o.position.set(...p)
          ;(parent ?? root).add(o)
          return o
        }

        const root = new THREE.Group()
        scene.add(root)
        const body = new THREE.Group()
        root.add(body)
        // body + belt + chest light
        mesh(new THREE.CapsuleGeometry(0.52, 0.35, 8, 24), shell, [0, -0.75, 0], body).scale.set(1, 1, 0.85)
        mesh(new THREE.TorusGeometry(0.5, 0.05, 12, 40), trim, [0, -0.55, 0], body).rotation.x = Math.PI / 2
        const chest = mesh(new THREE.CircleGeometry(0.1, 24), glowMat, [0, -0.72, 0.45], body)
        // head
        const head = new THREE.Group()
        head.position.set(0, 0.45, 0)
        body.add(head)
        mesh(new RoundedBoxGeometry(1.6, 1.22, 1.15, 5, 0.34), shell, [0, 0, 0], head)
        mesh(new RoundedBoxGeometry(1.28, 0.88, 0.2, 4, 0.1), screen, [0, -0.02, 0.5], head)
        for (const x of [-0.84, 0.84]) mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.14, 24), trim, [x, 0, 0], head).rotation.z = Math.PI / 2
        mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.35, 12), trim, [0, 0.75, 0], head)
        const ant = mesh(new THREE.SphereGeometry(0.11, 24, 16), antMat, [0, 0.95, 0], head)
        // face: pill eyes, ^ ^ eyes (arcs), mouth
        const eyeG = new THREE.CapsuleGeometry(0.085, 0.14, 6, 16), arcG = new THREE.TorusGeometry(0.1, 0.035, 8, 20, Math.PI)
        const eyes = [-0.28, 0.28].map(x => mesh(eyeG, glowMat, [x, 0.05, 0.62], head))
        const arcs = [-0.28, 0.28].map(x => mesh(arcG, glowMat, [x, 0.02, 0.62], head))
        const mouth = mesh(new THREE.SphereGeometry(1, 20, 12), glowMat, [0, -0.24, 0.61], head)
        // arms hang from shoulder pivots
        const arm = (x: number) => {
          const pivot = new THREE.Group()
          pivot.position.set(x, -0.42, 0)
          body.add(pivot)
          mesh(new THREE.CapsuleGeometry(0.13, 0.4, 6, 16), shell, [0, -0.32, 0], pivot)
          mesh(new THREE.SphereGeometry(0.15, 20, 14), trim, [0, -0.62, 0], pivot)
          return pivot
        }
        const armL = arm(-0.62), armR = arm(0.62)
        // soft shadow from a radial-gradient canvas texture
        const cv = document.createElement('canvas')
        cv.width = cv.height = 64
        const ctx = cv.getContext('2d')!
        const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
        grad.addColorStop(0, 'rgba(0,0,0,0.45)'); grad.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.fillStyle = grad; ctx.fillRect(0, 0, 64, 64)
        const shadowTex = new THREE.CanvasTexture(cv)
        const shadow = mesh(new THREE.PlaneGeometry(1.8, 0.5), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }), [0, -1.72, 0])
        shadow.rotation.x = -Math.PI / 2.6

        // animation state
        const w: Record<RobotState, number> = { idle: 1, talking: 0, thinking: 0, happy: 0 }
        const look = { x: 0, y: 0, tx: 0, ty: 0 }
        let last = performance.now(), raf = 0, visible = true, nextBlink = 2
        const onPointer = (e: PointerEvent) => {
          const r = el.getBoundingClientRect()
          look.ty = Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / innerWidth * 2)) * 0.3
          look.tx = Math.max(-1, Math.min(1, (e.clientY - r.top - r.height / 2) / innerHeight * 2)) * 0.2
        }
        const draw = (now: number, snap = false) => {
          const t = now / 1000, dt = Math.min(0.1, (now - last) / 1000)
          last = now
          const k = snap ? 1 : 1 - Math.exp(-dt * 6)
          let sum = 0
          for (const s of STATES) sum += (w[s] += ((s === stateRef.current ? 1 : 0) - w[s]) * k)
          const p = {} as Pose
          for (const s of STATES) {
            const q = pose(s, t)
            for (const key in q) p[key as keyof Pose] = (p[key as keyof Pose] ?? 0) + q[key as keyof Pose] * w[s] / sum
          }
          look.x += (look.tx - look.x) * k; look.y += (look.ty - look.y) * k
          if (t > nextBlink + 0.15) nextBlink = t + 2 + Math.random() * 3
          const blink = !snap && t > nextBlink ? 0.1 : 1
          body.position.y = p.bob
          shadow.scale.setScalar(1 - p.bob * 0.8)
          ;(shadow.material as T.MeshBasicMaterial).opacity = 1 - p.bob * 1.5
          head.rotation.set(p.hx + look.x, p.hy + look.y, p.hz)
          armL.rotation.set(p.lx, 0, p.lz); armR.rotation.set(p.rx, 0, p.rz)
          eyes.forEach(e => { e.scale.set(1 - p.happy, (1 - p.happy) * blink, 1); e.position.x = Math.sign(e.position.x) * 0.28 + p.ex; e.position.y = 0.05 + p.ey })
          arcs.forEach(a => a.scale.setScalar(Math.max(0.001, p.happy)))
          mouth.scale.set(0.1 + p.happy * 0.05, 0.025 + p.mouth * 0.07, 0.02)
          glowMat.emissiveIntensity = 0.9 * p.glow
          antMat.emissiveIntensity = p.ant
          ant.scale.setScalar(0.9 + p.ant * 0.1)
          chest.scale.setScalar(0.9 + 0.1 * Math.sin(t * 3))
          renderer.render(scene, camera)
        }
        const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
        const loop = (now: number) => { draw(now); raf = requestAnimationFrame(loop) }
        const sync = () => {
          cancelAnimationFrame(raf)
          if (!reduced && visible && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(loop) }
        }
        const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync() })
        io.observe(el)
        document.addEventListener('visibilitychange', sync)
        if (!reduced) addEventListener('pointermove', onPointer)
        api.current = {
          resize: n => { renderer.setSize(n, n); if (reduced) draw(performance.now(), true) },
          redraw: () => reduced && draw(performance.now(), true),
        }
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
  useEffect(() => { api.current?.redraw() }, [state])

  // .robot / .robot-fallback styles live in index.css
  return (
    <div ref={host} role="img" aria-label={label} className={['robot', className].filter(Boolean).join(' ')}
      data-state={state} style={{ width: size, height: size, display: 'inline-block', position: 'relative' }}>
      {mode === 'fallback' && (
        <span className="robot-fallback" aria-hidden="true"
          style={{ fontSize: size * 0.7, lineHeight: `${size}px`, display: 'block', textAlign: 'center' }}>🤖</span>
      )}
    </div>
  )
}
