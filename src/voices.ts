// Natural (on-device) voice per reply language. Kokoro voices share one model; each Piper voice is its own download.
// Only voices whose licence allows commercial use (see README, "Voice credits"). Languages not listed use the device voice.
export type Voice =
  | { kind: 'kokoro'; voice: string; espeak?: string; mb: number } // espeak: phonemes come from espeak-ng instead of Kokoro's English reader
  | { kind: 'piper'; path: string; mb: number } // path under rhasspy/piper-voices on Hugging Face

const piper = (path: string, mb = 63): Voice => ({ kind: 'piper', path, mb })
export const VOICES: Record<string, Voice> = {
  en: { kind: 'kokoro', voice: 'af_heart', mb: 90 },
  hi: { kind: 'kokoro', voice: 'hf_alpha', espeak: 'hi', mb: 90 },
  es: { kind: 'kokoro', voice: 'ef_dora', espeak: 'es', mb: 90 },
  fr: { kind: 'kokoro', voice: 'ff_siwis', espeak: 'fr-fr', mb: 90 },
  pt: { kind: 'kokoro', voice: 'pf_dora', espeak: 'pt-br', mb: 90 },
  te: piper('te/te_IN/padmavathi/medium/te_IN-padmavathi-medium'),
  ta: piper('ta/ta_IN/google/medium/ta_IN-google-medium', 76),
  mr: piper('mr/mr_IN/google/medium/mr_IN-google-medium', 76),
  gu: piper('gu/gu_IN/google/medium/gu_IN-google-medium', 76),
  kn: piper('kn/kn_IN/google/medium/kn_IN-google-medium', 76),
  bn: piper('bn/bn_BD/google/medium/bn_BD-google-medium', 76),
  ur: piper('ur/ur_PK/aegis_female/medium/ur_PK-aegis_female-medium'),
  de: piper('de/de_DE/kerstin/medium/de_DE-kerstin-medium'),
  ru: piper('ru/ru_RU/denis/medium/ru_RU-denis-medium'),
  zh: piper('zh/zh_CN/chaowen/medium/zh_CN-chaowen-medium'),
  ar: piper('ar/ar_JO/clartts/medium/ar_JO-clartts-medium'),
}
/** The key into VOICES for a speech language like "te-IN", or null when it has no natural voice. */
export const voiceKey = (lang: string): string | null => { const b = (lang || 'en').toLowerCase().split('-')[0]; return b in VOICES ? b : null }
