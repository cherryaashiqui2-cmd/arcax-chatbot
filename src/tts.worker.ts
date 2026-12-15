/// <reference lib="webworker" />
// Runs the natural voices off the main thread, one sentence at a time. The text never leaves the device:
// only the voice models (cached by the browser after the first time) are downloaded from Hugging Face.
//  - Kokoro (one ~90 MB model): English, plus Hindi/Spanish/French/Portuguese with phonemes from espeak-ng.
//  - Piper (one ~63-76 MB model per language): the other languages in ./voices.ts.
import { KokoroTTS } from 'kokoro-js'
import { env } from '@huggingface/transformers'
import * as ort from 'onnxruntime-web' // the same runtime transformers uses (one copy in the bundle)
// espeak-ng compiled to wasm (GPL-3.0, a separate program; source: github.com/diffusion-studio/piper-wasm)
import createPhonemizer from '@diffusionstudio/piper-wasm/build/piper_phonemize.js'
import phonemizeWasm from '@diffusionstudio/piper-wasm/build/piper_phonemize.wasm?url'
import phonemizeData from '@diffusionstudio/piper-wasm/build/piper_phonemize.data?url'
// self-hosted runtime instead of the default CDN (keeps the CSP tight)
import wasm from '../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.wasm?url'
import mjs from '../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.mjs?url'
import { VOICES } from './voices.ts'

const paths = { wasm: new URL(wasm, self.location.origin).href, mjs: new URL(mjs, self.location.origin).href }
env.backends.onnx.wasm!.wasmPaths = paths
ort.env.wasm.wasmPaths = paths
// several CPU cores make the voice much faster; needs the site to be cross-origin isolated (see public/_headers)
if (self.crossOriginIsolated) env.backends.onnx.wasm!.numThreads = ort.env.wasm.numThreads = Math.min(4, navigator.hardwareConcurrency || 1)

export type ToWorker = { type: 'load'; lang: string } | { type: 'say'; id: number; text: string; speed: number; lang: string } | { type: 'cancel' }
export type FromWorker =
  | { type: 'progress'; lang: string; percent: number } | { type: 'ready'; lang: string } | { type: 'failed'; lang: string; error: string }
  | { type: 'audio'; id: number; audio: Float32Array; rate: number } | { type: 'error'; id: number }

type Speak = (text: string, speed: number) => Promise<{ audio: Float32Array; rate: number }>
const post = (m: FromWorker, t: Transferable[] = []) => (self as DedicatedWorkerGlobalScope).postMessage(m, t)
const HF = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/' // newer voices (e.g. Telugu) are not in the v1.0.0 tag
const engines = new Map<string, Promise<Speak>>()
const jobs: Extract<ToWorker, { type: 'say' }>[] = []
let busy = false

/** Downloads with progress (0-100) and keeps a copy in the browser cache. */
async function download(url: string, onProgress: (p: number) => void): Promise<ArrayBuffer> {
  const cache = await caches.open('xplnr-voices').catch(() => null)
  const hit = await cache?.match(url)
  if (hit) { onProgress(100); return hit.arrayBuffer() }
  const r = await fetch(url)
  if (!r.ok || !r.body) throw new Error(`${r.status} ${url}`)
  const total = Number(r.headers.get('content-length')) || 0, parts: Uint8Array[] = []
  let got = 0
  for (const reader = r.body.getReader(); ;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value); got += value.length
    if (total) onProgress(Math.min(99, Math.floor((100 * got) / total)))
  }
  const buf = await new Blob(parts as BlobPart[]).arrayBuffer()
  await cache?.put(url, new Response(buf)).catch(() => {}) // storage full: just download again next visit
  return buf
}

// espeak-ng: the files are fetched once (the .data file holds every language's rules)
type Phonemized = { phonemes: string[] | string[][]; phoneme_ids: number[] }
let espeakFiles: Promise<[ArrayBuffer, ArrayBuffer]> | null = null
async function phonemize(text: string, voice: string): Promise<Phonemized> {
  espeakFiles ??= Promise.all([fetch(new URL(phonemizeWasm, self.location.origin)).then(r => r.arrayBuffer()), fetch(new URL(phonemizeData, self.location.origin)).then(r => r.arrayBuffer())])
  const [wasmBinary, data] = await espeakFiles
  let out: Phonemized | null = null
  // shortcut: a fresh module per sentence (the files are already in memory) because piper_phonemize's main() expects a clean start
  const m = await createPhonemizer({
    wasmBinary, getPreloadedPackage: () => data.slice(0),
    print: (s: string) => { try { out = JSON.parse(s) } catch { /* not the result line */ } },
    printErr: () => {}, locateFile: (f: string) => f,
  })
  m.callMain(['-l', voice, '--input', JSON.stringify([{ text }]), '--espeak_data', '/espeak-ng-data'])
  if (!out) throw new Error('no phonemes')
  return out
}

let kokoro: Promise<KokoroTTS> | null = null
function loadKokoro(onProgress: (p: number) => void) {
  const files = new Map<string, [number, number]>()
  return kokoro ??= KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
    dtype: 'q8', device: 'wasm',
    progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (p.status !== 'progress' || !p.file || !p.total) return
      files.set(p.file, [p.loaded ?? 0, p.total])
      const [l, t] = [...files.values()].reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0])
      onProgress(Math.floor((100 * l) / t))
    },
  }).catch(e => { kokoro = null; throw e })
}

type PiperConfig = { audio: { sample_rate: number }; espeak: { voice: string }; inference: { noise_scale: number; length_scale: number; noise_w: number }; num_speakers: number }

async function makeEngine(lang: string, onProgress: (p: number) => void): Promise<Speak> {
  const v = VOICES[lang]
  if (!v) throw new Error('no natural voice for ' + lang)
  if (v.kind === 'kokoro') {
    const tts = await loadKokoro(onProgress)
    const voice = v.voice as 'af_heart' // kokoro-js only types its English voices; the others load the same way
    if (!v.espeak) return async (text, speed) => { const o = await tts.generate(text, { voice, speed }); return { audio: o.audio as Float32Array, rate: o.sampling_rate } }
    const espeak = v.espeak
    return async (text, speed) => {
      const ipa = (await phonemize(text, espeak)).phonemes.flat().join('').replace(/\s+/g, ' ').trim()
      const { input_ids } = tts.tokenizer(ipa, { truncation: true })
      const o = await tts.generate_from_ids(input_ids, { voice, speed })
      return { audio: o.audio as Float32Array, rate: o.sampling_rate }
    }
  }
  const [model, config] = await Promise.all([
    download(HF + v.path + '.onnx', onProgress),
    fetch(HF + v.path + '.onnx.json').then(r => r.json() as Promise<PiperConfig>),
  ])
  const session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'] })
  const { noise_scale, length_scale, noise_w } = config.inference
  return async (text, speed) => {
    const ids = (await phonemize(text, config.espeak.voice)).phoneme_ids
    const feeds: Record<string, ort.Tensor> = {
      input: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
      input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
      scales: new ort.Tensor('float32', Float32Array.from([noise_scale, length_scale / speed, noise_w]), [3]),
    }
    if (config.num_speakers > 1) feeds.sid = new ort.Tensor('int64', BigInt64Array.from([0n]), [1])
    const out = await session.run(feeds)
    return { audio: new Float32Array(out.output.data as Float32Array), rate: config.audio.sample_rate }
  }
}

function load(lang: string) {
  if (engines.has(lang)) return
  const ready = makeEngine(lang, percent => post({ type: 'progress', lang, percent }))
  engines.set(lang, ready)
  // the first sentence is much slower (warm-up): make one silently before saying "ready"
  ready.then(s => s(lang === 'en' ? 'Hi there.' : 'XPLNR.', 1)).then(() => post({ type: 'ready', lang }),
    e => { engines.delete(lang); post({ type: 'failed', lang, error: String(e) }) })
}

async function work() {
  if (busy) return
  busy = true
  while (jobs.length) {
    const job = jobs.shift()!
    try {
      const { audio, rate } = await (await engines.get(job.lang)!)(job.text, job.speed)
      post({ type: 'audio', id: job.id, audio, rate }, [audio.buffer])
    } catch { post({ type: 'error', id: job.id }) }
  }
  busy = false
}

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data
  if (m.type === 'load') load(m.lang)
  else if (m.type === 'cancel') jobs.length = 0
  else { jobs.push(m); void work() }
}
