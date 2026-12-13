// Read-aloud with the browser's free built-in voices (Web Speech API). No server, no cost.
export const speechSupported = typeof globalThis.speechSynthesis !== 'undefined'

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

export type Gender = 'male' | 'female' | 'child'
export const voiceGender = (v: SpeechSynthesisVoice): 'male' | 'female' | null =>
  FEMALE.test(v.name) ? 'female' : MALE.test(v.name) ? 'male' : null

/** The user's voice settings (set from Settings → Voice). */
export const voiceSettings = { gender: 'child' as Gender, expressive: true, rate: 1 }

/** The chosen voice if it fits the language, else one of the chosen gender, else any voice for that language. */
export function pickVoice(lang: string, preferred: string, gender: Gender = voiceSettings.gender): SpeechSynthesisVoice | null {
  const same = voicesFor(lang)
  const want = gender === 'child' ? 'female' : gender // browsers ship no child voices: a raised female voice sounds most child-like
  const other = want === 'male' ? 'female' : 'male'
  return same.find(v => v.name === preferred)
    ?? same.find(v => voiceGender(v) === want)
    ?? same.find(v => voiceGender(v) !== other)
    ?? same[0] ?? null
}

/**
 * Emotion from the words and punctuation of one sentence: the browser voices can only change pitch and speed,
 * so moods are small shifts of those (excited "!", curious "?", warm praise, slower and serious warnings).
 */
export function mood(sentence: string): { pitch: number; rate: number } {
  let pitch = 0, rate = 0
  if (/!\s*$/.test(sentence)) { pitch += 0.15; rate += 0.06 }
  else if (/\?\s*$/.test(sentence)) { pitch += 0.08; rate -= 0.02 }
  if (/\b(great|awesome|amazing|correct|well done|brilliant|excellent|yay|wow|fantastic|perfect|congrat\w*|super)\b|शाबाश|बहुत बढ़िया/i.test(sentence)) pitch += 0.1
  if (/\b(careful|important|remember|note|warning|mistake|wrong|never|must|danger)\b|ध्यान/i.test(sentence)) { pitch -= 0.06; rate -= 0.08 }
  if (/\b(haha|funny|joke|imagine|like a)\b/i.test(sentence)) rate += 0.05
  return { pitch, rate }
}

// Live captions: what is being spoken right now (the robot shows it in a speech bubble).
const listeners = new Set<(s: string | null) => void>()
export function onSentence(cb: (s: string | null) => void) { listeners.add(cb); return () => { listeners.delete(cb) } }
const emit = (s: string | null) => listeners.forEach(l => l(s))

// Lower pitch and a calm pace give a deep, teacher-like male voice (pitch range is 0–2, default 1).
const BASE = { male: { pitch: 0.75, rate: 0.95 }, female: { pitch: 1.1, rate: 1 }, child: { pitch: 1.75, rate: 1.08 } }
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

/** Queues text sentence by sentence (long single utterances get cut off in some browsers). Returns the last utterance. */
function say(text: string, lang: string, preferred: string, onEnd?: () => void) {
  lang ||= detectLang(text)
  const voice = pickVoice(lang, preferred)
  const parts = text.match(/[^.!?।\n]+[.!?।]*/g)?.map(p => p.trim()).filter(Boolean) ?? []
  if (!parts.length) { onEnd?.(); return null }
  let u: SpeechSynthesisUtterance | null = null
  parts.forEach((part, i) => {
    u = new SpeechSynthesisUtterance(part)
    u.lang = voice?.lang ?? lang
    if (voice) u.voice = voice
    const base = BASE[voiceSettings.gender === 'child' ? 'child' : voiceGender(voice ?? ({ name: '' } as SpeechSynthesisVoice)) ?? voiceSettings.gender]
    const m = voiceSettings.expressive ? mood(part) : { pitch: 0, rate: 0 }
    u.pitch = clamp(base.pitch + m.pitch, 0.1, 2)
    u.rate = clamp((base.rate + m.rate) * voiceSettings.rate, 0.5, 2)
    u.onstart = () => emit(part)
    u.onend = () => { if (!speechSynthesis.pending) emit(null); if (onEnd && i === parts.length - 1) onEnd() }
    if (onEnd && i === parts.length - 1) u.onerror = onEnd
    speechSynthesis.speak(u)
  })
  return u as SpeechSynthesisUtterance | null
}

/** Reads a whole answer aloud. */
export function speak(md: string, lang: string, preferred: string, onEnd: () => void) {
  speechSynthesis.cancel()
  say(speechText(md), lang, preferred, onEnd)
}

/** Reads a reply aloud while it streams in: each finished sentence is queued as soon as it arrives. feed/done return false once stopped. */
export function liveReader(lang: string, preferred: string, onEnd: () => void) {
  let said = 0 // characters of speechText already queued
  let last: SpeechSynthesisUtterance | null = null
  let stopped = false
  const take = (md: string, final: boolean) => {
    if (stopped) return false
    try {
      const text = speechText(md)
      const end = final ? text.length : Math.max(...['.', '!', '?', '।', '\n'].map(c => text.lastIndexOf(c))) + 1
      if (end > said) {
        last = say(text.slice(said, end), lang, preferred, final ? onEnd : undefined) ?? last
        said = end
      } else if (final) {
        if (last && speechSynthesis.speaking) { last.onend = () => { emit(null); onEnd() }; last.onerror = onEnd } else onEnd()
      }
      return true
    } catch { // a speech failure must never break the streamed answer
      stopped = true
      onEnd()
      return false
    }
  }
  return { feed: (md: string) => take(md, false), done: (md: string) => take(md, true), stop: () => { stopped = true } }
}

export const stopSpeaking = () => { if (speechSupported) speechSynthesis.cancel(); emit(null) }
