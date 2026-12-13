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

/** The chosen voice if it fits the language, else a male-sounding one, else any voice for that language. */
export function pickVoice(lang: string, preferred: string): SpeechSynthesisVoice | null {
  const same = voicesFor(lang)
  return same.find(v => v.name === preferred)
    ?? same.find(v => MALE.test(v.name) && !FEMALE.test(v.name))
    ?? same.find(v => !FEMALE.test(v.name))
    ?? same[0] ?? null
}

// Lower pitch and a calm pace give a deeper, teacher-like voice (pitch range is 0–2, default 1).
const PITCH = 0.75
const RATE = 0.95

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
    u.pitch = PITCH
    u.rate = RATE
    if (onEnd && i === parts.length - 1) { u.onend = onEnd; u.onerror = onEnd }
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
        if (last && speechSynthesis.speaking) { last.onend = onEnd; last.onerror = onEnd } else onEnd()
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

export const stopSpeaking = () => { if (speechSupported) speechSynthesis.cancel() }
