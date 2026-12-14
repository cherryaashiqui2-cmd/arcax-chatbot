// The natural "XPLNR" voice: Kokoro (af_heart) generated on the device in a worker, then lifted in pitch to sound like a child.
import type { FromWorker, ToWorker } from './tts.worker'

export type NeuralStatus = { state: 'off' | 'loading' | 'ready' | 'failed' | 'slow'; percent: number }
export const neural: NeuralStatus = { state: 'off', percent: 0 }
const watchers = new Set<(s: NeuralStatus) => void>()
export function onNeural(cb: (s: NeuralStatus) => void) { watchers.add(cb); return () => { watchers.delete(cb) } }
const update = (s: Partial<NeuralStatus>) => { Object.assign(neural, s); watchers.forEach(w => w({ ...neural })) }

export const neuralSupported = typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined' && typeof AudioContext !== 'undefined'
let worker: Worker | null = null
let ctx: AudioContext | null = null
let nextId = 0
const waiting = new Map<number, (b: AudioBuffer | null) => void>()

/** Starts the one-time download (cached by the browser afterwards). Safe to call often. */
export function loadNeural() {
  if (!neuralSupported || worker) return
  update({ state: 'loading', percent: 0 })
  worker = new Worker(new URL('./tts.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e: MessageEvent<FromWorker>) => {
    const m = e.data
    if (m.type === 'progress') update({ percent: m.percent })
    else if (m.type === 'ready') update({ state: 'ready', percent: 100 })
    else if (m.type === 'failed') { update({ state: 'failed' }); worker?.terminate(); worker = null }
    else {
      const done = waiting.get(m.id); waiting.delete(m.id)
      if (!done) return // cancelled
      if (m.type === 'error' || !ctx) return done(null)
      const b = ctx.createBuffer(1, m.audio.length, m.rate); b.copyToChannel(m.audio as Float32Array<ArrayBuffer>, 0); done(b)
    }
  }
  worker.onerror = () => { update({ state: 'failed' }); worker = null }
  send({ type: 'load' })
}
const send = (m: ToWorker) => worker?.postMessage(m)

/** Browsers only play sound after a tap: call this inside one. */
export function unlockAudio() {
  if (!neuralSupported) return
  // iPhone: let it play even with the silent switch on, like the device voice does
  const session = (navigator as { audioSession?: { type: string } }).audioSession
  if (session) session.type = 'playback'
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') void ctx.resume()
}
// Any tap or key press counts, so sound also works when a message is sent by voice typing (not a tap).
if (neuralSupported && typeof document !== 'undefined')
  for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, unlockAudio, { capture: true, passive: true })

/** This device makes sentences too slowly to talk in time: use the device voice for the rest of the visit. */
export function markSlow() { if (neural.state === 'ready') { update({ state: 'slow' }); cancelSynth() } }

/** True once the browser lets the page play sound (waits briefly for a pending resume). */
export async function audioRunning(): Promise<boolean> {
  if (!ctx) return false
  if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => {}), new Promise(r => setTimeout(r, 400))])
  return ctx.state === 'running'
}

/** Generates one sentence (null if it failed: the caller falls back to the device voice). */
export function synth(text: string, speed: number): Promise<AudioBuffer | null> {
  if (neural.state !== 'ready' || !worker) return Promise.resolve(null)
  unlockAudio()
  const id = ++nextId
  return new Promise(res => { waiting.set(id, res); send({ type: 'say', id, text, speed }) })
}

/** Plays a generated sentence; `pitch` > 1 raises it (and speeds it, which `synth`'s speed compensates). */
export function play(b: AudioBuffer, pitch: number, onEnd: () => void): () => void {
  const src = ctx!.createBufferSource()
  src.buffer = b; src.playbackRate.value = pitch
  src.connect(ctx!.destination)
  src.onended = onEnd
  src.start()
  return () => { src.onended = null; try { src.stop() } catch { /* already stopped */ } }
}

/** Drops every sentence still waiting to be generated. */
export function cancelSynth() {
  waiting.forEach(done => done(null)); waiting.clear()
  send({ type: 'cancel' })
}
