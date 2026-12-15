import { audioRunning, cancelSynth, loadNeural, markSlow, neuralStatus, play, synth, unlockAudio } from './neural.ts'
// Read-aloud with the browser's free built-in voices (Web Speech API). No server, no cost.
export const speechSupported = typeof globalThis.speechSynthesis !== 'undefined'
// iPhone/Safari only speak after an utterance started inside a tap: do that on the first tap or key press.
if (speechSupported && typeof document !== 'undefined') {
  const unlock = () => { speechSynthesis.speak(new SpeechSynthesisUtterance('')); document.removeEventListener('pointerdown', unlock, true); document.removeEventListener('keydown', unlock, true) }
  document.addEventListener('pointerdown', unlock, true); document.addEventListener('keydown', unlock, true)
}

// Voices carry no gender field, so match well-known voice names. shortcut: name lists miss some devices'
// voices (e.g. Android's coded names); users can pick any voice in Settings.
const MALE = /\bmale\b|david|mark|daniel|alex|fred|thomas|rishi|ravi|hemant|madhur|prabhat|guy|ryan|george|james|arthur|jorge|diego|pablo|henri|paul|stefan|conrad|hans|luca|ichiro|keita|kangkang|yunxi|yunyang|hamed|naayf|ahmed|valluvar|mohan|prabhat|bashkar|gagan|kunal/i
const FEMALE = /female|zira|samantha|heera|kalpana|swara|neerja|veena|karen|moira|tessa|fiona|victoria|susan|hazel|aria|jenny|libby|sonia|natasha|kyoko|ting|xiaoxiao|helena|hortense|hedda|elsa|monica|lucia|paulina|amelie|anna|alice|sara|pallavi|shruti|swara|vani|sapna|tanishaa/i

// Script → language, for "Auto" replies.
const SCRIPTS: [RegExp, string][] = [
  [/[ऀ-ॿ]/, 'hi-IN'], [/[ঀ-৿]/, 'bn-IN'], [/[਀-੿]/, 'pa-IN'], [/[઀-૿]/, 'gu-IN'],
  [/[଀-୿]/, 'or-IN'], [/[஀-௿]/, 'ta-IN'], [/[ఀ-౿]/, 'te-IN'], [/[ಀ-೿]/, 'kn-IN'],
  [/[ഀ-ൿ]/, 'ml-IN'], [/[؀-ۿ]/, 'ar-SA'], [/[぀-ヿ]/, 'ja-JP'], [/[一-鿿]/, 'zh-CN'],
  [/[Ѐ-ӿ]/, 'ru-RU'],
]
export const detectLang = (text: string) => SCRIPTS.find(([re]) => re.test(text))?.[1] ?? 'en-IN'

/** Markdown answer → plain sentences worth hearing (drops flowchart/code source, symbols and emoji). */
export function speechText(md: string): string {
  return md
    .replace(/```card\n([\s\S]*?)```/g, (_, c: string) => c.split('\n').join('. ')) // card lines are read
    .replace(/```quiz\n([\s\S]*?)```/g, (_, j: string) => { // quiz questions are read, answers are not
      try { return '\n' + (JSON.parse(j) as { questions: { q: string }[] }).questions.map(q => q.q).join('\n') + '\n' } catch { return ' ' }
    })
    .replace(/```[\s\S]*?(```|$)/g, ' ') // flowcharts and code are seen, not heard
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\p{Extended_Pictographic}|️/gu, '')
    .replace(/^\s*(#+|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/[*_~|#]+/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim()
}

const base = (lang: string) => lang.toLowerCase().replace('_', '-').split('-')[0]

export function voicesFor(lang: string): SpeechSynthesisVoice[] {
  return speechSupported ? speechSynthesis.getVoices().filter(v => !lang || base(v.lang) === base(lang)) : []
}

export const voiceGender = (v: SpeechSynthesisVoice): 'male' | 'female' | null =>
  FEMALE.test(v.name) ? 'female' : MALE.test(v.name) ? 'male' : null

/** The user's voice settings (set from Settings → Voice). */
export const voiceSettings = { expressive: true, rate: 1, neural: true }

/** The chosen voice if it fits the language, else a female voice (browsers ship no child voices: raised, it sounds most child-like), else any non-male one. */
export function pickVoice(lang: string, preferred: string): SpeechSynthesisVoice | null {
  const same = voicesFor(lang)
  return same.find(v => v.name === preferred)
    ?? same.find(v => voiceGender(v) === 'female')
    ?? same.find(v => voiceGender(v) !== 'male')
    ?? same[0] ?? null
}

/**
 * Emotion from the words and punctuation of one sentence: the browser voices can only change pitch and speed,
 * so moods are small shifts of those (excited "!", curious "?", warm praise, slower and serious warnings).
 */
export function mood(sentence: string, cue?: string): { pitch: number; rate: number } {
  let [pitch, rate] = CUES[cue ?? '']?.tone ?? [0, 0]
  if (/!\s*$/.test(sentence)) { pitch += 0.2; rate += 0.06 } // excited
  else if (/\?\s*$/.test(sentence)) { pitch += 0.16; rate -= 0.04 } // curious, rising
  if (/\b(great|awesome|amazing|correct|well done|brilliant|excellent|yay|wow|fantastic|perfect|congrat\w*|super|cool)\b|शाबाश|बहुत बढ़िया/i.test(sentence)) { pitch += 0.12; rate += 0.04 }
  if (/\b(careful|important|remember|note|warning|mistake|wrong|never|must|danger|oops|not quite)\b|ध्यान/i.test(sentence)) { pitch -= 0.16; rate -= 0.12 } // serious, slower
  if (/\b(haha|funny|joke|imagine|like a|guess what)\b/i.test(sentence)) { pitch += 0.08; rate += 0.05 }
  if (/^(so|now|first|next|then|finally|step \d)\b/i.test(sentence.trim())) rate -= 0.05 // teacher pacing at each new step
  return { pitch, rate }
}

/**
 * Emotion cues the 3D World guide writes in square brackets, e.g. "[laughs] That's funny! [pause] Now…".
 * Sound cues are spoken as sounds; the others change the tone of the next sentence. Each also sets the robot's face.
 */
const CUES: Record<string, { say?: string; tone?: [number, number]; face?: string }> = {
  laughs: { say: 'Ha ha ha!', tone: [0.25, 0.1], face: 'celebrate' }, laugh: { say: 'Ha ha ha!', tone: [0.25, 0.1], face: 'celebrate' },
  giggles: { say: 'Hehehe!', tone: [0.3, 0.12], face: 'happy' }, giggle: { say: 'Hehehe!', tone: [0.3, 0.12], face: 'happy' },
  chuckles: { say: 'Heh heh.', tone: [0.1, 0.05], face: 'happy' },
  gasp: { say: 'Oh!', tone: [0.3, 0.05], face: 'celebrate' }, gasps: { say: 'Oh!', tone: [0.3, 0.05], face: 'celebrate' },
  sigh: { say: 'Hmm…', tone: [-0.15, -0.15], face: 'thinking' }, sighs: { say: 'Hmm…', tone: [-0.15, -0.15], face: 'thinking' },
  excited: { tone: [0.25, 0.08], face: 'celebrate' }, happy: { tone: [0.15, 0.04], face: 'happy' }, proud: { tone: [0.12, 0], face: 'happy' },
  curious: { tone: [0.1, -0.06], face: 'thinking' }, thinking: { tone: [0, -0.1], face: 'thinking' }, surprised: { tone: [0.28, 0.04], face: 'celebrate' },
  whisper: { tone: [-0.1, -0.15], face: 'listening' }, serious: { tone: [-0.2, -0.12], face: 'idle' }, sad: { tone: [-0.25, -0.18], face: 'oops' },
}
const CUE_RE = /\[([a-z]{3,10})\]/gi
/** Text → sentences with their cue; unknown bracket words are dropped (never read out), [pause] lengthens the break. */
export function cueParts(text: string) {
  const parts: { text: string; para: boolean; cue?: string; extra: number }[] = []
  let cue: string | undefined
  text = text.replace(CUE_RE, (c, n: string) => (CUES[n.toLowerCase()] || n.toLowerCase() === 'pause' ? c : ' '))
  for (const m of text.matchAll(/\[([a-z]{3,10})\]|[^.!?।\n[]+[.!?।]*(\n\s*\n)?|\[/gi)) {
    const name = m[1]?.toLowerCase()
    if (name !== undefined) {
      if (name === 'pause') { const last = parts.at(-1); if (last) last.extra += 900 }
      else if (CUES[name]?.say) parts.push({ text: CUES[name].say!, para: false, cue: name, extra: 150 })
      else if (CUES[name]) cue = name
      continue
    }
    const t = m[0].replace(/\s+/g, ' ').trim()
    if (t.length > 1 || /\p{L}/u.test(t)) { parts.push({ text: t, para: !!m[2], cue, extra: 0 }); cue = undefined }
  }
  return parts
}
/** The robot's face follows the voice (App listens for "xplnr-react"). */
function express(cue?: string) {
  const face = CUES[cue ?? '']?.face
  if (face && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('xplnr-react', { detail: face }))
}

/** Breathing room after a sentence, so listeners can follow: longer after questions, exclamations and paragraph ends. */
export function pauseAfter(sentence: string, paragraphEnd: boolean): number {
  if (paragraphEnd) return 750
  if (/\?\s*$/.test(sentence)) return 650
  if (/!\s*$/.test(sentence)) return 450
  return 320
}


// Live captions: what is being spoken right now (the robot shows it in a speech bubble).
const listeners = new Set<(s: string | null) => void>()
export function onSentence(cb: (s: string | null) => void) { listeners.add(cb); return () => { listeners.delete(cb) } }
const emit = (s: string | null) => listeners.forEach(l => l(s))

// A high pitch and a calm pace give the robot its sweet child voice (pitch range is 0–2, default 1); headroom is left for emotions.
const BASE = { pitch: 1.6, rate: 0.94 }
const NATURAL_WAIT = 4000 // ms of silence allowed while a natural sentence is still being made
let misses = 0 // natural sentences in a row that came too late
const NEURAL_PITCH = 1.15 // same lift as the approved sample MP3
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

// One sentence at a time with a pause after each (queuing all at once makes browsers rush through without breaks).
type Item = { u: SpeechSynthesisUtterance; text: string; pause: number; cue?: string; onEnd?: () => void
  audio?: Promise<AudioBuffer | null>; pitch: number; stop?: () => void } // audio: the natural voice, when it is ready
const queue: Item[] = []
let current: Item | null = null, timer: ReturnType<typeof setTimeout> | undefined
function next() {
  timer = undefined
  current = queue.shift() ?? null
  if (!current) { emit(null); return }
  const item = current
  const device = () => {
    speechSynthesis.speak(item.u)
    setTimeout(() => finished(item), 6000 + item.text.length * 150) // some browsers never fire onend: don't stall the queue
  }
  if (!item.audio) return device()
  // never wait long in silence: if the natural voice isn't ready in time, the device voice says this sentence
  let late = false
  const deadline = setTimeout(() => {
    if (current !== item) return
    late = true
    if (++misses >= 2) markSlow() // too slow on this device: stop using it this visit
    device()
  }, NATURAL_WAIT)
  item.audio.then(async b => {
    clearTimeout(deadline)
    if (late || current !== item) return // cancelled meanwhile, or already spoken by the device voice
    misses = 0
    if (!b || !(await audioRunning())) return current === item && device() // sound blocked: speak with the device voice
    if (current !== item) return
    emit(item.text); express(item.cue)
    item.stop = play(b, item.pitch, () => finished(item))
    setTimeout(() => finished(item), (b.duration / item.pitch) * 1000 + 3000) // never let a lost "ended" event stall the queue
  })
}
function finished(item: Item) {
  if (current !== item) return
  current = null
  item.onEnd?.()
  timer = setTimeout(next, queue.length ? item.pause : 0)
}
function cancelAll() {
  queue.length = 0; clearTimeout(timer); timer = undefined
  const c = current; current = null
  c?.stop?.(); cancelSynth()
  if (speechSupported) speechSynthesis.cancel()
  c?.onEnd?.()
}

/** Queues text sentence by sentence. Returns false when there was nothing to say. */
function say(text: string, lang: string, preferred: string, onEnd?: () => void): boolean {
  lang ||= detectLang(text)
  const voice = pickVoice(lang, preferred)
  const natural = voiceSettings.neural && !!neuralStatus(lang) // only languages with a natural voice (./voices.ts)
  if (natural) loadNeural(lang)
  const parts = cueParts(text)
  if (!parts.length) { onEnd?.(); return false }
  parts.forEach((part, i) => {
    const u = new SpeechSynthesisUtterance(part.text.replace(/XPLNR/gi, 'Explainer')) // XPLNR is short for Explainer: say it that way
    u.lang = voice?.lang ?? lang
    if (voice) u.voice = voice
    const m = voiceSettings.expressive ? mood(part.text, part.cue) : { pitch: 0, rate: 0 }
    u.pitch = clamp(BASE.pitch + m.pitch, 0.1, 2)
    u.rate = clamp((BASE.rate + m.rate) * voiceSettings.rate, 0.5, 2)
    // natural voice: raise the pitch by playing faster, and generate slower so the pace stays the same
    const pitch = NEURAL_PITCH * (1 + m.pitch * 0.3), tempo = (1 + m.rate) * voiceSettings.rate
    const item: Item = { u, text: part.text, pause: pauseAfter(part.text, part.para) + part.extra, cue: part.cue, onEnd: i === parts.length - 1 ? onEnd : undefined, pitch,
      audio: natural && neuralStatus(lang)?.state === 'ready' ? synth(part.text.replace(/XPLNR/gi, 'Explainer'), clamp(tempo / pitch, 0.5, 2), lang) : undefined }
    u.onstart = () => { emit(part.text); express(part.cue) }
    u.onend = u.onerror = () => finished(item)
    queue.push(item)
  })
  if (!current && !timer) next()
  return true
}

/** Calls onEnd once everything queued so far has been spoken. */
function whenDone(onEnd: () => void) {
  const last = queue.at(-1) ?? current
  if (last) { const prev = last.onEnd; last.onEnd = () => { prev?.(); onEnd() } } else onEnd()
}

/** Reads a whole answer aloud. */
export function speak(md: string, lang: string, preferred: string, onEnd: () => void) {
  cancelAll(); unlockAudio() // called from a tap, so sound is allowed
  say(speechText(md), lang, preferred, onEnd)
}

/** Reads a reply aloud while it streams in: each finished sentence is queued as soon as it arrives. feed/done return false once stopped. */
export function liveReader(lang: string, preferred: string, onEnd: () => void) {
  unlockAudio() // created inside the tap that sent the message
  let said = 0 // characters of speechText already queued
  let stopped = false
  const take = (md: string, final: boolean) => {
    if (stopped) return false
    try {
      const text = speechText(md)
      const end = final ? text.length : Math.max(...['.', '!', '?', '।', '\n'].map(c => text.lastIndexOf(c))) + 1
      if (end > said) {
        say(text.slice(said, end), lang, preferred)
        said = end
      }
      if (final) whenDone(onEnd)
      return true
    } catch { // a speech failure must never break the streamed answer
      stopped = true
      onEnd()
      return false
    }
  }
  return { feed: (md: string) => take(md, false), done: (md: string) => take(md, true), stop: () => { stopped = true } }
}

export const stopSpeaking = () => { cancelAll(); emit(null) }
