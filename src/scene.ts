// Where a Live Tutor lesson happens: the AI's ```scene block, validated (it is model output).
export const ENV_NAMES = ['classroom', 'ancient', 'medieval', 'industrial', 'modern', 'future', 'space', 'ocean', 'forest', 'desert',
  'mountains', 'city', 'lab', 'body', 'mars', 'cell', 'volcano', 'rome', 'tajmahal'] as const
export type EnvName = (typeof ENV_NAMES)[number]
export interface Scene { env: EnvName; travel: 'time' | 'place' | 'none'; to: string; label: string; forward?: boolean }

const clip = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n) : '')

/** Null when the block is not valid JSON or names an unknown world. */
export function parseScene(src: string): Scene | null {
  let raw: Record<string, unknown>
  try { raw = JSON.parse(src) } catch { return null }
  if (!raw || typeof raw !== 'object') return null
  let env = clip(raw.env, 20).toLowerCase() as EnvName
  // the free model sometimes names the place instead of a world ("egypt"): map it to the world it belongs to
  if (!ENV_NAMES.includes(env)) env = guessScene([raw.env, raw.to, raw.label].filter(v => typeof v === 'string').join(' '))?.env as EnvName
  if (!env) return null
  const travel = raw.travel === 'time' || raw.travel === 'place' ? raw.travel : 'none'
  const to = clip(String(raw.to ?? ''), 40), label = clip(raw.label, 40) || to
  const year = Number(to)
  // a time trip needs a year; going forward when the year is after now
  if (travel === 'time') return Number.isInteger(year) && Math.abs(year) < 100000 ? { env, travel, to, label, forward: year > new Date().getFullYear() } : { env, travel: 'none', to, label }
  return { env, travel, to, label }
}

/** The world of the latest scene block in a conversation (to restore it without replaying the trip). */
export function lastScene(texts: string[]): Scene | null {
  for (let i = texts.length - 1; i >= 0; i--) {
    const blocks = [...texts[i].matchAll(/```(?:scene|json)\s*\n([\s\S]*?)```/g)] // the model sometimes labels it json
    for (let j = blocks.length - 1; j >= 0; j--) { const s = parseScene(blocks[j][1]); if (s) return s }
  }
  return null
}

// Places a student may ask for, for when the AI forgets its scene block (the free model sometimes does).
const GUESS: [RegExp, EnvName, string][] = [
  [/\b(taj mahal|shah jahan|mughal|agra)/i, 'tajmahal', 'Taj Mahal · 1648'],
  [/\b(rome|roman|colosseum|gladiators?|julius caesar)/i, 'rome', 'Ancient Rome'],
  [/\b(egypt|pyramid|pharaoh|sphinx|nile|mummy|mummies|ancient|greece|greek|indus|harappa)/i, 'ancient', 'Ancient times'],
  [/\b(mars|red planet|rover)/i, 'mars', 'Mars'],
  [/\b(volcano(?:es)?|volcanic|lava|magma|erupt\w*|pompeii|vesuvius|krakatoa)/i, 'volcano', 'A volcano'],
  [/\b(inside a cell|animal cell|plant cell|mitochondria|nucleus|ribosomes?|cell biology|organelles?)/i, 'cell', 'Inside a cell'],
  [/\b(castle|knight|medieval|middle ages|king arthur)/i, 'medieval', 'Medieval times'],
  [/\b(industrial revolution|factory|factories|steam engine)/i, 'industrial', 'Industrial revolution'],
  [/\b(space|moon|planet|mars|galaxy|star|stars|solar system|astronaut|orbit)/i, 'space', 'Space'],
  [/\b(ocean|sea|beach|underwater|coral|whale|shark|island)/i, 'ocean', 'The ocean'],
  [/\b(forest|jungle|rainforest|trees|wildlife)/i, 'forest', 'The forest'],
  [/\b(desert|sahara|thar|camel)/i, 'desert', 'The desert'],
  [/\b(mountain|himalaya|everest|glacier)/i, 'mountains', 'The mountains'],
  [/\b(heart|blood|lungs?|brain|human body|inside the body|cells?|bones?|stomach)/i, 'body', 'Inside the body'],
  [/\b(lab|chemistry|experiment|atoms?|molecules?|reaction)/i, 'lab', 'The lab'],
  [/\b(future|2050|2100|robots? city|flying cars?)/i, 'future', 'The future'],
  [/\b(city|cities|town|traffic|skyscraper)/i, 'city', 'The city'],
]
/** A destination from the student's own words, e.g. "Take me to Egypt" → ancient (null when none fits). */
export function guessScene(text: string): Scene | null {
  const hit = GUESS.find(([re]) => re.test(text))
  if (!hit) return null
  const to = clip(/\bto (?:the )?([\p{L} ]{3,30})/iu.exec(text)?.[1] ?? hit[2], 30)
  return hit[1] === 'future' ? { env: 'future', travel: 'time', to: '2100', label: to, forward: true } : { env: hit[1], travel: 'place', to, label: to }
}
