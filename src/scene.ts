// Where a Live Tutor lesson happens: the AI's ```scene block, validated (it is model output).
export const ENV_NAMES = ['classroom', 'ancient', 'medieval', 'industrial', 'modern', 'future', 'space', 'ocean', 'forest', 'desert',
  'mountains', 'city', 'lab', 'body'] as const
export type EnvName = (typeof ENV_NAMES)[number]
export interface Scene { env: EnvName; travel: 'time' | 'place' | 'none'; to: string; label: string; forward?: boolean }

const clip = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n) : '')

/** Null when the block is not valid JSON or names an unknown world. */
export function parseScene(src: string): Scene | null {
  let raw: Record<string, unknown>
  try { raw = JSON.parse(src) } catch { return null }
  if (!raw || typeof raw !== 'object') return null
  const env = clip(raw.env, 20).toLowerCase() as EnvName
  if (!ENV_NAMES.includes(env)) return null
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
    const blocks = [...texts[i].matchAll(/```scene\n([\s\S]*?)```/g)]
    for (let j = blocks.length - 1; j >= 0; j--) { const s = parseScene(blocks[j][1]); if (s) return s }
  }
  return null
}
