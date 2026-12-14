/// <reference lib="webworker" />
// Runs the Kokoro neural voice off the main thread, one sentence at a time. The text never leaves the device:
// only the model (~90 MB, cached by the browser after the first time) is downloaded from Hugging Face.
import { KokoroTTS } from 'kokoro-js'
import { env } from '@huggingface/transformers'
// self-hosted runtime instead of the default CDN (keeps the CSP tight)
import wasm from '../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.wasm?url'
import mjs from '../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.mjs?url'

env.backends.onnx.wasm!.wasmPaths = { wasm, mjs }
// several CPU cores make the voice much faster; needs the site to be cross-origin isolated (see public/_headers)
if (self.crossOriginIsolated) env.backends.onnx.wasm!.numThreads = Math.min(4, navigator.hardwareConcurrency || 1)

export type ToWorker = { type: 'load' } | { type: 'say'; id: number; text: string; speed: number } | { type: 'cancel' }
export type FromWorker =
  | { type: 'progress'; percent: number } | { type: 'ready' } | { type: 'failed'; error: string }
  | { type: 'audio'; id: number; audio: Float32Array; rate: number } | { type: 'error'; id: number }

const post = (m: FromWorker, t: Transferable[] = []) => (self as DedicatedWorkerGlobalScope).postMessage(m, t)
let tts: Promise<KokoroTTS> | null = null
const jobs: Extract<ToWorker, { type: 'say' }>[] = []
let busy = false

function load() {
  const files = new Map<string, [number, number]>()
  tts ??= KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
    dtype: 'q8', device: 'wasm',
    progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (p.status !== 'progress' || !p.file || !p.total) return
      files.set(p.file, [p.loaded ?? 0, p.total])
      const [l, t] = [...files.values()].reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0])
      post({ type: 'progress', percent: Math.floor((100 * l) / t) })
    },
  })
  // the first sentence is much slower (warm-up): make one silently before saying "ready"
  tts.then(t => t.generate('Hi there.', { voice: 'af_heart' })).then(() => post({ type: 'ready' }), e => { tts = null; post({ type: 'failed', error: String(e) }) })
}

async function work() {
  if (busy) return
  busy = true
  while (jobs.length) {
    const job = jobs.shift()!
    try {
      const out = await (await tts!).generate(job.text, { voice: 'af_heart', speed: job.speed })
      const audio = out.audio as Float32Array
      post({ type: 'audio', id: job.id, audio, rate: out.sampling_rate }, [audio.buffer])
    } catch { post({ type: 'error', id: job.id }) }
  }
  busy = false
}

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data
  if (m.type === 'load') load()
  else if (m.type === 'cancel') jobs.length = 0
  else { jobs.push(m); void work() }
}
