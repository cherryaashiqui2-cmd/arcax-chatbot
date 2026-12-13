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

/** Speaks the answer sentence by sentence (long single utterances get cut off in some browsers). */
export function speak(md: string, lang: string, preferred: string, onEnd: () => void) {
  speechSynthesis.cancel()
  const text = speechText(md)
  lang ||= detectLang(text)
  const voice = pickVoice(lang, preferred)
  const parts = text.match(/[^.!?।\n]+[.!?।]*/g)?.map(p => p.trim()).filter(Boolean) ?? []
  if (!parts.length) return onEnd()
  parts.forEach((part, i) => {
    const u = new SpeechSynthesisUtterance(part)
    u.lang = voice?.lang ?? lang
    if (voice) u.voice = voice
    if (i === parts.length - 1) { u.onend = onEnd; u.onerror = onEnd }
    speechSynthesis.speak(u)
  })
}

export const stopSpeaking = () => { if (speechSupported) speechSynthesis.cancel() }
