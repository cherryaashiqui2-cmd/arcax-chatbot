// Renderer, camera, look-around, env switching and the time/travel cutscenes. Loaded lazily by World.tsx.
import { THREE, CAST, EYE, canvasTex, glowTex, puffTex, planetTex, sky, rng } from './kit'
import { BUILDERS, type Env, type EnvBuild, type Dust, type Walk } from './envs'
import { buildAvatar, buildPod } from './cast'
import { createClassmates, type Classmate } from './classmates'
import { buildRobot, type RobotState } from '../Robot'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

export type Engine = {
  setEnv(env: Env): void
  setState(s: RobotState): void
  setLookAround(on: boolean): void
  setClassmates(list: Classmate[]): void
  setGender(g: 'male' | 'female' | null | undefined): void
  /** Walking with WASD/arrows or the joystick (stick: x right, y forward, each -1..1). */
  setWalk(on: boolean): void
  setStick(x: number, y: number): void
  /** Classroom: sit at the nearest free desk (or stand up); returns whether the student is now seated. */
  sit(on: boolean): boolean
  bubble(id: string, text: string): void
  startTrip(kind: 'time' | 'place', forward: boolean, ms: number): void
  endTrip(): void
  dispose(): void
}
const ROBOT_S = 0.45, ROBOT_POS = new THREE.Vector3(CAST.x - 0.45, 1.6 * ROBOT_S + 0.05, CAST.z), AVATAR_POS = new THREE.Vector3(CAST.x + 0.55, 0, CAST.z + 0.25)

function disposeScene(scene: THREE.Scene) {
  scene.traverse(o => {
    const m = o as THREE.Mesh
    if (m.geometry) m.geometry.dispose()
    for (const mat of ([] as THREE.Material[]).concat(m.material ?? [])) {
      for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose()
      mat.dispose()
    }
  })
  if (scene.environment) scene.environment.dispose()
  if (scene.background instanceof THREE.Texture) scene.background.dispose()
  scene.userData.dead = true // late HDRI loads check this
}

/** Drifting particles in a box that wraps around the camera, so they are everywhere without many points. */
function makeDust(list: Dust[]) {
  const B = 22
  return list.map(d => {
    const n = d.n ?? 300, base = new Float32Array(n * 3), pos = new Float32Array(n * 3), r = rng(n)
    for (let i = 0; i < n * 3; i++) base[i] = (r() - 0.5) * B
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ map: glowTex(), color: d.color, size: d.size ?? 0.06, transparent: true, opacity: d.glow ? 0.9 : 0.65, depthWrite: false, blending: d.glow ? THREE.AdditiveBlending : THREE.NormalBlending, toneMapped: !d.glow }))
    pts.frustumCulled = false
    const [vx, vy, vz] = d.vel ?? [0.2, 0, 0], wrap = (v: number) => ((v % B) + B * 1.5) % B - B / 2
    const update = (t: number, cam: THREE.Vector3) => {
      for (let i = 0; i < n; i++) {
        const k = i * 3, w = Math.sin(t * 0.7 + i) * 0.3
        pos[k] = cam.x + wrap(base[k] + vx * t + w - cam.x); pos[k + 1] = cam.y + wrap(base[k + 1] + vy * t - cam.y); pos[k + 2] = cam.z + wrap(base[k + 2] + vz * t + w - cam.z)
      }
      g.attributes.position.needsUpdate = true
    }
    return { pts, update }
  })
}
const angleTo = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b)) // shortest turn from b to a
function clampWalk(w: Walk | undefined, x: number, z: number): [number, number] {
  if (w?.box) { const [x0, x1, z0, z1] = w.box; return [Math.min(x1, Math.max(x0, x)), Math.min(z1, Math.max(z0, z))] }
  const r = w?.r ?? 8, dx = x - CAST.x, dz = z - CAST.z, d = Math.hypot(dx, dz)
  return d > r ? [CAST.x + dx / d * r, CAST.z + dz / d * r] : [x, z]
}

export function createEngine(host: HTMLElement, onSeat?: (seated: boolean) => void): Engine {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }) // throws without WebGL
  const desktop = matchMedia('(pointer: fine)').matches
  const basePR = Math.min(devicePixelRatio, desktop ? 2 : 1.5) // never above 2
  renderer.setPixelRatio(basePR)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap // soft-filtered PCF (PCFSoft was folded into it in r18x)
  const canvas = renderer.domElement
  canvas.className = 'world-canvas'
  host.appendChild(canvas)
  const pmrem = new THREE.PMREMGenerator(renderer)
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 6000)
  camera.rotation.order = 'YXZ'
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches

  // cast: robot + avatar (moved into the pod during trips)
  const robot = buildRobot(THREE, RoundedBoxGeometry)
  const avatar = buildAvatar()
  robot.group.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) m.castShadow = !(m.material as THREE.Material).transparent })
  const cast = new THREE.Group()
  const fill = new THREE.DirectionalLight('#ffffff', 0.7) // soft key from the camera side so the cast reads in backlit scenes
  fill.position.set(CAST.x - 2, 4, 9); fill.target.position.copy(CAST)
  cast.add(robot.group, avatar.group, fill, fill.target)
  const walker = { x: 0, y: 0, z: 0, ry: -0.25, seated: false, moving: false } // the student's offset from AVATAR_POS
  const follow = new THREE.Vector3(), robotOff = new THREE.Vector3(), fillBase = fill.position.clone()
  const standCast = () => {
    robot.group.position.copy(ROBOT_POS); robot.group.scale.setScalar(ROBOT_S); robot.group.rotation.y = 0.12
    avatar.group.position.copy(AVATAR_POS); avatar.group.scale.setScalar(0.9); avatar.group.rotation.y = -0.25
    cast.position.set(0, cur?.build.castY ?? 0, 0); cast.rotation.set(0, 0, 0)
    if (walker.seated) onSeat?.(false)
    Object.assign(walker, { x: 0, y: 0, z: 0, ry: -0.25, seated: false, moving: false }); follow.set(0, 0, 0); robotOff.set(0, 0, 0)
  }

  const mates = createClassmates(!desktop || innerWidth < 700)
  let cur: { env: Env; build: EnvBuild } | null = null, state: RobotState = 'idle', lookOn = true, walkOn = true
  let dust: ReturnType<typeof makeDust> = [], suns: { l: THREE.DirectionalLight; p: THREE.Vector3; t: THREE.Vector3 }[] = []
  const setEnv = (env: Env) => {
    if (cur?.env === env) return
    const old = cur
    cur = { env, build: BUILDERS[env]({ pmrem, renderer }) }
    mates.attach(null, undefined)
    if (old) { old.build.scene.remove(cast); disposeScene(old.build.scene) }
    if (env === 'classroom') mates.attach(cur.build.scene, cur.build.seats)
    avatar.helmet.visible = !!cur.build.helmet
    dust = makeDust(cur.build.dust ?? []); dust.forEach(d => { d.pts.visible = quality < 3; cur!.build.scene.add(d.pts) })
    suns = [] // shadow-casting lights follow the student so shadows stay around them
    cur.build.scene.traverse(o => { const l = o as THREE.DirectionalLight; if (l.isDirectionalLight && l.castShadow) { if (quality >= 2) l.castShadow = false; suns.push({ l, p: l.position.clone(), t: l.target.position.clone() }) } })
    perf.since = performance.now(); perf.sum = perf.n = 0
    if (!trip) { cur.build.scene.add(cast); standCast() }
  }

  // ---------- quality: step down when frames take longer than 22 ms ----------
  let quality = 0
  const perf = { since: performance.now(), sum: 0, n: 0 }
  const measure = (now: number, ms: number) => {
    if (now - perf.since < 2500 || quality >= 3) return // skip the warm-up (shader compiles, model loads)
    perf.sum += ms; perf.n++
    if (perf.n < 60 && now - perf.since < 4500) return // judge ~60 frames, or 2 s on very slow devices
    if (perf.sum / perf.n > 22) {
      quality++
      renderer.setPixelRatio(Math.max(0.6, basePR * [1, 0.8, 0.65, 0.5][quality]))
      if (quality === 2) suns.forEach(s => { s.l.castShadow = false })
      if (quality === 3) dust.forEach(d => { d.pts.visible = false })
    }
    perf.since = now; perf.sum = perf.n = 0
  }

  // ---------- walking: WASD / arrows / joystick, camera and robot follow ----------
  const keys = new Set<string>(), stick = { x: 0, y: 0 }
  const KEYS: Record<string, string> = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r', ShiftLeft: 'run', ShiftRight: 'run' }
  const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.getAttribute('role') === 'textbox')
  const onKey = (e: KeyboardEvent) => {
    const k = KEYS[e.code]
    if (!k) return
    if (e.type === 'keyup') { keys.delete(k); return }
    if (!walkOn || trip || typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return
    keys.add(k)
    if (k !== 'run') e.preventDefault() // arrows would scroll the page
  }
  const clearKeys = () => keys.clear()
  addEventListener('keydown', onKey); addEventListener('keyup', onKey); addEventListener('blur', clearKeys)
  const sit = (on: boolean) => {
    const chairs = cur?.build.chairs
    if (on && chairs?.length && !trip) {
      const px = AVATAR_POS.x + walker.x, pz = AVATAR_POS.z + walker.z, d = (c: [number, number]) => Math.hypot(c[0] - px, c[1] - pz)
      const c = chairs.reduce((a, b) => (d(b) < d(a) ? b : a))
      Object.assign(walker, { x: c[0] - AVATAR_POS.x, z: c[1] - AVATAR_POS.z, ry: Math.PI, seated: true })
    } else if (!on && walker.seated) { walker.seated = false; walker.z += 0.55 } // step out beside the chair
    onSeat?.(walker.seated)
    return walker.seated
  }
  let camYaw = 0
  const walkStep = (dt: number) => {
    const b = cur!.build
    const f = (keys.has('f') ? 1 : 0) - (keys.has('b') ? 1 : 0) + stick.y, s = (keys.has('r') ? 1 : 0) - (keys.has('l') ? 1 : 0) + stick.x
    const mag = Math.min(1, Math.hypot(f, s))
    walker.moving = walkOn && mag > 0.15
    if (walker.moving) {
      if (walker.seated) sit(false)
      const sp = (keys.has('run') ? 4.2 : 2.2) * mag / Math.hypot(f, s), c = Math.cos(camYaw), sn = Math.sin(camYaw)
      const dx = (-sn * f + c * s) * sp * dt, dz = (-c * f - sn * s) * sp * dt
      const [x, z] = clampWalk(b.walk, AVATAR_POS.x + walker.x + dx, AVATAR_POS.z + walker.z + dz)
      walker.x = x - AVATAR_POS.x; walker.z = z - AVATAR_POS.z
      walker.ry += angleTo(Math.atan2(dx, dz), walker.ry) * (1 - Math.exp(-dt * 10))
    }
    const g = b.walk?.ground, ax = AVATAR_POS.x + walker.x, az = AVATAR_POS.z + walker.z
    walker.y = g ? g(ax, az) : 0
    avatar.group.position.set(ax, walker.y, az); avatar.group.rotation.y = walker.ry
    const k = 1 - Math.exp(-dt * 2.5) // the robot drifts after the student
    robotOff.x += (walker.x - robotOff.x) * k; robotOff.z += (walker.z - robotOff.z) * k
    const rx = ROBOT_POS.x + robotOff.x, rz = ROBOT_POS.z + robotOff.z
    robot.group.position.set(rx, ROBOT_POS.y + (g ? g(rx, rz) : 0), rz)
    follow.lerp(new THREE.Vector3(walker.x, walker.y, walker.z), 1 - Math.exp(-dt * 3))
    for (const sn of suns) { sn.l.position.copy(sn.p).add(follow); sn.l.target.position.copy(sn.t).add(follow) }
    fill.position.copy(fillBase).add(follow); fill.target.position.copy(CAST).add(follow)
  }

  // ---------- framing + look around ----------
  let W = 1, H = 1
  const look = { yaw: 0, pitch: 0, vyaw: 0, last: -1e9, drag: null as null | { x: number; y: number; id: number } }
  const resize = () => {
    W = Math.max(1, host.clientWidth); H = Math.max(1, host.clientHeight)
    renderer.setSize(W, H, false)
    camera.aspect = W / H; camera.updateProjectionMatrix()
  }
  const ro = new ResizeObserver(resize)
  ro.observe(host)
  resize()
  const onDown = (e: PointerEvent) => { if (!lookOn || trip) return; look.drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; canvas.setPointerCapture(e.pointerId) }
  const onMove = (e: PointerEvent) => {
    if (!look.drag || e.pointerId !== look.drag.id) return
    look.yaw += (e.clientX - look.drag.x) * 0.006; look.pitch = Math.max(-0.35, Math.min(0.5, look.pitch + (e.clientY - look.drag.y) * 0.004))
    look.drag.x = e.clientX; look.drag.y = e.clientY; look.last = performance.now()
  }
  const onUp = () => { look.drag = null; look.last = performance.now() }
  canvas.addEventListener('pointerdown', onDown)
  canvas.addEventListener('pointermove', onMove)
  canvas.addEventListener('pointerup', onUp)
  canvas.addEventListener('pointercancel', onUp)
  const frameEnvCamera = (t: number, dt: number) => {
    const dist = EYE.z - CAST.z, halfW = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * dist * camera.aspect
    const ndc = camera.aspect > 1.15 ? 0.42 : 0.05 // cast on the right third on wide screens, centred on phones
    const drift = reduced ? 0 : 1
    camera.position.set(CAST.x - ndc * halfW + Math.sin(t * 0.07) * 0.25 * drift, EYE.y + Math.sin(t * 0.11) * 0.06 * drift, EYE.z + Math.sin(t * 0.05) * 0.2 * drift)
    if (!look.drag && performance.now() - look.last > 3500) { // ease back to the default view
      look.yaw = Math.atan2(Math.sin(look.yaw), Math.cos(look.yaw))
      const k = 1 - Math.exp(-dt * 1.5); look.yaw -= look.yaw * k; look.pitch -= look.pitch * k
    }
    // portrait classroom with classmates: step back to the right and turn toward the desks so both the class and the cast show
    const classView = camera.aspect < 1 && cur?.env === 'classroom' && mates.count() > 0
    const fov = classView ? 62 : 45
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix() }
    let yaw0 = 0, pitch0 = -0.05 + (cur?.build.pitch ?? 0)
    if (classView) { camera.position.x += 4.9; camera.position.y += 1.25; camera.position.z += 2.6; yaw0 = 0.62; pitch0 = -0.16 }
    camera.position.add(follow) // follow the walking student
    camYaw = yaw0 + look.yaw
    camera.rotation.set(pitch0 + look.pitch + Math.sin(t * 0.09) * 0.01 * drift, yaw0 + look.yaw + Math.sin(t * 0.06) * 0.03 * drift, 0)
    if (shake > 0) { camera.position.x += (Math.random() - 0.5) * shake * 0.15; camera.position.y += (Math.random() - 0.5) * shake * 0.15; shake = Math.max(0, shake - dt * 1.6) }
  }
  let shake = 0

  // ---------- cutscenes ----------
  let trip: null | { kind: 'time' | 'place'; forward: boolean; t0: number; ms: number } = null
  let cut: ReturnType<typeof buildCutscenes> | null = null
  const startTrip = (kind: 'time' | 'place', forward: boolean, ms: number) => {
    cut ??= buildCutscenes(pmrem)
    trip = { kind, forward, t0: performance.now(), ms }
    const sc = kind === 'time' ? cut.vortex : cut.flight
    cut.setColors(kind, forward)
    cut.pod.group.add(cast)
    sc.scene.add(cut.pod.group)
    cast.position.set(0, 0, 0)
    robot.group.position.copy(cut.pod.seatRobot); robot.group.scale.setScalar(0.27); robot.group.rotation.y = 0
    avatar.group.position.copy(cut.pod.seatAvatar); avatar.group.scale.setScalar(0.55); avatar.group.rotation.y = 0
    avatar.helmet.visible = false
  }
  const endTrip = () => {
    if (!trip) return
    trip = null
    cast.removeFromParent()
    if (cur) { cur.build.scene.add(cast); avatar.helmet.visible = !!cur.build.helmet }
    standCast()
    shake = reduced ? 0 : 1
    look.yaw = look.pitch = 0
  }

  // ---------- loop ----------
  let raf = 0, last = performance.now()
  const seed = 12.3
  const focus = new THREE.Vector3()
  const frame = (now: number) => {
    const raw = now - last, dt = Math.min(0.1, raw / 1000), t = now / 1000 + seed
    last = now
    if (trip && cut) {
      const p = Math.min(1, (now - trip.t0) / trip.ms)
      const sc = trip.kind === 'time' ? cut.vortex : cut.flight
      robot.update(p > 0.85 ? 'celebrate' : 'happy', t, dt, { board: false })
      avatar.update(t, p > 0.85 ? 'celebrate' : 'idle', true, dt)
      cut.pod.update(t)
      sc.update(p, t, dt, camera)
      renderer.toneMappingExposure = sc.exposure
      renderer.render(sc.scene, camera)
    } else if (cur) {
      measure(now, raw)
      robot.update(state, t, dt, { board: true })
      walkStep(dt)
      avatar.update(t, state, walker.seated, dt, walker.moving)
      cur.build.update?.(t, dt, camera)
      if (cur.env === 'classroom') mates.update(t, dt, state === 'talking' ? robot.group.getWorldPosition(focus) : state === 'listening' ? avatar.group.getWorldPosition(focus) : null)
      frameEnvCamera(t, dt)
      for (const d of dust) d.update(t, camera.position)
      renderer.toneMappingExposure = cur.build.exposure
      renderer.render(cur.build.scene, camera)
    }
    raf = requestAnimationFrame(frame)
  }
  const sync = () => {
    cancelAnimationFrame(raf)
    if (!document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame) }
  }
  document.addEventListener('visibilitychange', sync)
  sync()

  return {
    setEnv, setState: s => { state = s }, setLookAround: on => { lookOn = on }, startTrip, endTrip,
    setWalk: on => { walkOn = on; if (!on) { keys.clear(); stick.x = stick.y = 0 } }, setStick: (x, y) => { stick.x = x; stick.y = y }, sit,
    setGender: g => avatar.setGender(g ?? 'female'), setClassmates: list => mates.set(list), bubble: (id, text) => mates.bubble(id, text),
    dispose: () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('visibilitychange', sync)
      removeEventListener('keydown', onKey); removeEventListener('keyup', onKey); removeEventListener('blur', clearKeys)
      ro.disconnect()
      cast.removeFromParent()
      mates.dispose(); mates.attach(null, undefined)
      if (cur) disposeScene(cur.build.scene)
      if (cut) { disposeScene(cut.vortex.scene); disposeScene(cut.flight.scene) }
      robot.dispose()
      avatar.group.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose() } })
      pmrem.dispose()
      renderer.dispose()
      canvas.remove()
    },
  }
}

type Cut = { scene: THREE.Scene; exposure: number; update(p: number, t: number, dt: number, cam: THREE.PerspectiveCamera): void }
const ease = (x: number) => x * x * (3 - 2 * x)

function buildCutscenes(pmrem: THREE.PMREMGenerator) {
  const pod = buildPod()
  const r = rng(5)
  // ===== time vortex =====
  const vs = new THREE.Scene()
  vs.background = new THREE.Color('#04020c')
  vs.environment = sky(pmrem, 20, 180).env
  vs.environmentIntensity = 0.5
  vs.add(new THREE.HemisphereLight('#bfb3ff', '#100820', 1.2))
  const podLight = new THREE.PointLight('#7c5cff', 20, 12); podLight.position.set(0, 2.2, 1); vs.add(podLight)
  const swirl = canvasTex(256, 256, (g, w, _h, rr) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, w)
    for (let i = 0; i < 26; i++) {
      const x = rr() * w, wd = 2 + rr() * 14, gr = g.createLinearGradient(x - wd, 0, x + wd, 0)
      gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, `rgba(255,255,255,${0.25 + rr() * 0.6})`); gr.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = gr; g.save(); g.transform(1, 0, 0.6, 1, 0, 0); g.fillRect(x - wd - w, 0, wd * 2, w); g.fillRect(x - wd, 0, wd * 2, w); g.restore()
    }
  }, { repeat: [3, 10] })
  const tunnelM = new THREE.MeshBasicMaterial({ map: swirl, side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
  const tunnel = new THREE.Mesh(new THREE.CylinderGeometry(10, 10, 420, 48, 1, true).rotateX(Math.PI / 2).translate(0, 0, -180), tunnelM)
  vs.add(tunnel)
  const tunnel2 = new THREE.Mesh(tunnel.geometry.clone().scale(0.75, 0.75, 1), Object.assign(tunnelM.clone(), { map: Object.assign(swirl.clone(), { repeat: new THREE.Vector2(2, 7) }) }))
  vs.add(tunnel2)
  const NR = 46, rings = new THREE.InstancedMesh(new THREE.TorusGeometry(7, 0.06, 6, 80), new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), NR)
  rings.frustumCulled = false; vs.add(rings)
  const NS = 1400, sp = new Float32Array(NS * 6), sc = new Float32Array(NS * 6), streakData = Array.from({ length: NS }, () => ({ a: r() * 6.28, rad: 1.6 + r() * 7.5, z: -300 * r(), len: 3 + r() * 9, v: 0.7 + r() * 0.6 }))
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setAttribute('color', new THREE.BufferAttribute(sc, 3))
  const streaks = new THREE.LineSegments(sg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }))
  streaks.frustumCulled = false; vs.add(streaks)
  const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }))
  core.position.set(0, 0, -260); core.scale.setScalar(160); vs.add(core)
  const o = new THREE.Object3D(), cA = new THREE.Color(), cB = new THREE.Color(), tmp = new THREE.Color()
  const vortex: Cut = {
    scene: vs, exposure: 1,
    update(p, t, dt, cam) {
      const speed = 40 + 160 * ease(Math.min(1, p * 1.6)) * (p > 0.9 ? 1.6 : 1)
      swirl.offset.y -= dt * speed * 0.004; swirl.offset.x += dt * 0.25
      const sw2 = (tunnel2.material as THREE.MeshBasicMaterial).map!; sw2.offset.y -= dt * speed * 0.006; sw2.offset.x -= dt * 0.4
      tunnel.rotation.z = t * 0.3; tunnel2.rotation.z = -t * 0.5
      for (let i = 0; i < NR; i++) {
        const z = 20 - ((i * 7 + t * speed * 0.6) % (NR * 7))
        o.position.set(Math.sin(z * 0.02 + t) * 1.2, Math.cos(z * 0.017 + t) * 1.2, z); o.rotation.set(0, 0, z * 0.05); o.scale.setScalar(1 + Math.sin(i) * 0.15); o.updateMatrix()
        rings.setMatrixAt(i, o.matrix); rings.setColorAt(i, tmp.copy(cA).lerp(cB, (i % 5) / 4).multiplyScalar(1.2))
      }
      rings.instanceMatrix.needsUpdate = true; rings.instanceColor!.needsUpdate = true
      streakData.forEach((s, i) => {
        s.z += dt * speed * s.v * 1.4; if (s.z > 15) s.z -= 320
        const a = s.a + t * 0.6, x = Math.cos(a) * s.rad, y = Math.sin(a) * s.rad, len = s.len * (0.5 + speed / 120)
        sp.set([x, y, s.z, x, y, s.z - len], i * 6)
        tmp.copy(i % 2 ? cA : cB); sc.set([tmp.r, tmp.g, tmp.b, 0, 0, 0], i * 6)
      })
      sg.attributes.position.needsUpdate = true; sg.attributes.color.needsUpdate = true
      pod.group.position.set(Math.sin(t * 1.3) * 0.25, Math.sin(t * 2.1) * 0.15, 0)
      pod.group.rotation.set(-0.05, 0, Math.sin(t * 0.9) * 0.12)
      // camera: wide reveal -> chase -> close; shakes harder near arrival
      const k = ease(Math.min(1, p / 0.35))
      cam.position.set(Math.sin(t * 0.5) * (2.4 - k), 1.4 + (1 - k) * 2, 7.5 - k * 1.8)
      cam.lookAt(0, 0.2, -6)
      const sh = p > 0.75 ? (p - 0.75) * 4 : 0.05
      cam.position.x += (Math.random() - 0.5) * sh * 0.25; cam.position.y += (Math.random() - 0.5) * sh * 0.25
      cam.rotation.z += Math.sin(t * 0.8) * 0.08
      ;(core.material as THREE.SpriteMaterial).opacity = 0.6 + p * 0.4; core.scale.setScalar(120 + p * 260)
    },
  }

  // ===== travel flight: clouds, the globe, descent =====
  const fs = new THREE.Scene()
  const sk = sky(pmrem, 18, 200, { turbidity: 3, rayleigh: 1.2 })
  fs.add(sk.sky); fs.environment = sk.env; fs.environmentIntensity = 0.9
  const sun = new THREE.DirectionalLight('#fff3dd', 3); sun.position.copy(sk.sun).multiplyScalar(50); fs.add(sun, new THREE.HemisphereLight('#cfe4ff', '#5a6a7a', 1))
  const globe = new THREE.Group(); fs.add(globe)
  const earthR = 120
  globe.add(new THREE.Mesh(new THREE.SphereGeometry(earthR, 96, 48), new THREE.MeshStandardMaterial({ map: planetTex('earth', 1024), roughness: 0.8 })))
  const gClouds = new THREE.Mesh(new THREE.SphereGeometry(earthR * 1.015, 96, 48), new THREE.MeshStandardMaterial({ map: planetTex('clouds', 1024), transparent: true, depthWrite: false }))
  globe.add(gClouds)
  const atmo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(120,180,255,0.9)', 'rgba(120,180,255,0)'), blending: THREE.AdditiveBlending, depthWrite: false }))
  atmo.scale.setScalar(earthR * 2.6); globe.add(atmo)
  const NC = 110, clouds = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshLambertMaterial({ map: puffTex(), transparent: true, depthWrite: false, opacity: 0.95 }), NC)
  clouds.frustumCulled = false; fs.add(clouds)
  const cd = Array.from({ length: NC }, () => ({ x: (r() - 0.5) * 90, y: (r() - 0.5) * 14, z: -260 * r(), s: 10 + r() * 22 }))
  const flight: Cut = {
    scene: fs, exposure: 0.6,
    update(p, t, dt, cam) {
      const mid = ease(Math.min(1, Math.max(0, (p - 0.22) / 0.25))), down = ease(Math.max(0, (p - 0.72) / 0.28))
      const speed = 70 - mid * 40 + down * 60
      const band = -18 * mid + 34 * down // cloud layer drops below, then rushes up as we descend
      cd.forEach((c, i) => {
        c.z += dt * speed; if (c.z > 25) c.z -= 285
        o.position.set(c.x, c.y + band, c.z); o.quaternion.copy(cam.quaternion); o.scale.setScalar(c.s); o.updateMatrix(); clouds.setMatrixAt(i, o.matrix)
      })
      clouds.instanceMatrix.needsUpdate = true
      globe.position.set(0, -earthR - 260 + mid * 200 + down * 45, -160 + down * 70)
      globe.rotation.set(t * 0.02 + p * 1.5, 0.6 + p * 0.8, 0.2)
      gClouds.rotation.y = t * 0.01
      pod.group.position.set(Math.sin(t * 0.9) * 0.4, Math.sin(t * 1.7) * 0.2 - down * 1.2, 0)
      pod.group.rotation.set(-down * 0.35, 0, Math.sin(t * 0.7) * 0.18 - 0.08)
      const back = 6 + mid * 3 - down * 2.5
      cam.position.set(Math.sin(t * 0.25) * 2.2 + mid * 3, 1.6 + mid * 2.6 - down * 2.5, back)
      cam.lookAt(pod.group.position.x * 0.5, pod.group.position.y - mid * 3 - down * 2, -8)
      if (p > 0.85) { const sh = (p - 0.85) * 3; cam.position.x += (Math.random() - 0.5) * sh * 0.3; cam.position.y += (Math.random() - 0.5) * sh * 0.3 }
    },
  }
  const setColors = (kind: 'time' | 'place', forward: boolean) => {
    const [a, b] = kind === 'place' ? ['#22d3ee', '#ffb547'] : forward ? ['#ffc247', '#22e6ff'] : ['#5b6bff', '#b14dff']
    cA.set(a); cB.set(b)
    pod.setKind(kind, a)
    tunnelM.color.set(b); (tunnel2.material as THREE.MeshBasicMaterial).color.set(a)
    ;(core.material as THREE.SpriteMaterial).color.set(forward ? '#fff2c4' : '#d6ccff')
    podLight.color.set(a)
    vs.background = new THREE.Color(forward ? '#0c0804' : '#04020c')
  }
  return { pod, vortex, flight, setColors }
}

export type { Env }
