import { useEffect, useRef, useState, type JSX } from 'react'
import type { RobotState } from './Robot'
import type { Engine } from './world/engine' // type-only: the engine (and three) load on demand
import './world.css'

export type Env = 'classroom' | 'ancient' | 'medieval' | 'industrial' | 'modern' | 'future' | 'space' | 'ocean' | 'forest' | 'desert' | 'mountains' | 'city' | 'lab' | 'body'
/** to: "1857" or "Egypt"; forward: travelling into the future (time trips only). */
export type Trip = { kind: 'time' | 'place'; to: string; label: string; forward?: boolean }
/** Another learner online in the same class (never the user). */
export type Classmate = { id: string; name: string; state: 'idle' | 'hand' | 'talking'; gender?: 'male' | 'female' | null } // no gender: picked from the id
export type Bubble = { id: string; text: string; key: number }
export const ENVS: Env[] = ['classroom', 'ancient', 'medieval', 'industrial', 'modern', 'future', 'space', 'ocean', 'forest', 'desert', 'mountains', 'city', 'lab', 'body']

type Props = { env: Env; trip: Trip | null; tripId: number; robotState: RobotState; onArrive?: () => void; className?: string; lookAround?: boolean
  classmates?: Classmate[]; bubbles?: Bubble[] // classroom only: up to 12 seated, the rest as "+N more"
  gender?: 'male' | 'female' | null } // the user's own student; not set = female
const TRIP_MS = 7000
const NOW = new Date().getFullYear()

/** "1857" -> 1857, "500 BC" / "-500" -> -500, otherwise null. */
export function parseYear(s: string): number | null {
  const m = /^\s*(-)?(\d{1,5})\s*(BCE?|B\.C\.?|AD|CE)?\s*$/i.exec(s)
  if (!m) return null
  const y = Number(m[2])
  return m[1] || /^B/i.test(m[3] ?? '') ? -y : y
}
const fmtYear = (y: number) => (y < 0 ? `${-y} BC` : String(y))
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2)

/** 3D learning world behind the tutor, plus the time/travel machine cutscene. Plays a trip whenever tripId changes (not on mount). */
export default function World({ env, trip, tripId, robotState, onArrive, className, lookAround = true, classmates, bubbles, gender }: Props): JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  const engine = useRef<Engine | null>(null)
  const [mode, setMode] = useState<'loading' | 'ready' | 'fallback'>('loading')
  const [playing, setPlaying] = useState<{ trip: Trip; id: number } | null>(null)
  const [flash, setFlash] = useState(0) // white arrival flash fading out over the revealed world
  const latest = useRef({ env, robotState, onArrive, lookAround, classmates, gender })
  latest.current = { env, robotState, onArrive, lookAround, classmates, gender }
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

  useEffect(() => {
    let disposed = false
    import('./world/engine').then(m => {
      if (disposed || !host.current) return
      const e = m.createEngine(host.current)
      e.setEnv(latest.current.env); e.setState(latest.current.robotState); e.setLookAround(latest.current.lookAround); e.setClassmates(latest.current.classmates ?? []); e.setGender(latest.current.gender)
      engine.current = e
      setMode('ready')
    }).catch(() => { if (!disposed) setMode('fallback') })
    return () => { disposed = true; engine.current?.dispose(); engine.current = null }
  }, [])
  useEffect(() => { engine.current?.setEnv(env) }, [env, mode])
  useEffect(() => { engine.current?.setState(robotState) }, [robotState, mode])
  useEffect(() => { engine.current?.setLookAround(lookAround) }, [lookAround, mode])
  useEffect(() => { engine.current?.setClassmates(classmates ?? []) }, [classmates, mode])
  useEffect(() => { engine.current?.setGender(gender) }, [gender, mode])
  const seenBubble = useRef(new Set<number>())
  useEffect(() => { // each bubble key shows once
    if (!engine.current) return
    for (const b of bubbles ?? []) if (!seenBubble.current.has(b.key)) { seenBubble.current.add(b.key); engine.current?.bubble(b.id, b.text) }
    if (seenBubble.current.size > 500) seenBubble.current = new Set((bubbles ?? []).map(b => b.key))
  }, [bubbles, mode])

  // trips: start on tripId change, finish after the cutscene (or on skip)
  const lastTrip = useRef(tripId)
  useEffect(() => {
    if (tripId === lastTrip.current) return
    lastTrip.current = tripId
    if (!trip) return
    const year = parseYear(trip.to)
    const forward = trip.forward ?? (year !== null && year > NOW)
    if (!reduced) engine.current?.startTrip(trip.kind, forward, TRIP_MS)
    setPlaying({ trip, id: tripId })
  }, [tripId, trip, reduced])
  const finish = useRef(() => {})
  finish.current = () => {
    if (!playing) return
    engine.current?.endTrip()
    setPlaying(null)
    if (!reduced) setFlash(n => n + 1)
    latest.current.onArrive?.()
  }
  useEffect(() => {
    if (!playing) return
    const timer = setTimeout(() => finish.current(), reduced ? 1000 : TRIP_MS)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') finish.current() }
    addEventListener('keydown', onKey)
    return () => { clearTimeout(timer); removeEventListener('keydown', onKey) }
  }, [playing, reduced])

  return (
    <div className={['world', className].filter(Boolean).join(' ')} data-env={env} data-cutscene={playing ? 'playing' : 'idle'} data-mode={mode}>
      <div ref={host} className="world-host" aria-hidden="true" />
      {flash > 0 && <div key={flash} className="world-afterflash" onAnimationEnd={() => setFlash(0)} />}
      {playing && (reduced ? <div className="world-xfade" data-env={env} /> :
        <Cutscene key={playing.id} trip={playing.trip} live={mode === 'ready'} onSkip={() => finish.current()} />)}
    </div>
  )
}

function Cutscene({ trip, live, onSkip }: { trip: Trip; live: boolean; onSkip: () => void }) {
  const yearEl = useRef<HTMLSpanElement>(null)
  const year = trip.kind === 'time' ? parseYear(trip.to) : null
  useEffect(() => {
    if (year === null) return
    const t0 = performance.now()
    let raf = 0
    const tick = () => {
      const p = Math.min(1, Math.max(0, ((performance.now() - t0) / TRIP_MS - 0.08) / 0.78))
      if (yearEl.current) yearEl.current.textContent = fmtYear(Math.round(NOW + (year - NOW) * ease(p)))
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [year])
  const time = trip.kind === 'time'
  const dest = trip.label && trip.label !== trip.to ? (trip.label.includes(trip.to) ? trip.label : `${trip.to} · ${trip.label}`) : trip.to
  return (
    <div className={`world-cutscene ${live ? '' : 'no3d'} ${time ? 'is-time' : 'is-place'}`} role="dialog" aria-label={time ? `Time machine to ${dest}` : `Travelling to ${dest}`}>
      <div className="world-chip">{time ? '🕰️ Time machine' : '✈️ Travel machine'} → {dest.replace(/(^|\s)-(\d{1,5})\b/, '$1$2 BC')}</div>
      <div className="world-big" aria-live="polite">
        {time ? (year !== null ? <span ref={yearEl} className="world-year">{fmtYear(NOW)}</span> : <span className="world-dest">{trip.label || trip.to}</span>)
          : <span className="world-dest">✈️ Travelling to {trip.label || trip.to}</span>}
      </div>
      <button type="button" className="world-skip" onClick={onSkip}>Skip ⏭</button>
      <div className="world-flash" />
    </div>
  )
}
