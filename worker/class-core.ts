// Rules of the live classroom, kept apart from the Durable Object so tests can load them.
// Students may be children talking to strangers, so there is no free text or voice: only the fixed set below.
export const SERVERS = { india: 'apac', west: 'wnam' } as const // server name → Cloudflare location hint
export type Server = keyof typeof SERVERS
export const SAYINGS: Record<string, string> = {
  wave: '👋', like: '👍', clap: '👏', laugh: '😂', think: '🤔', love: '❤️', party: '🎉', wow: '😮',
  hi: 'Hi everyone!', question: 'I have a question', agree: 'I agree!', thanks: 'Thank you!',
  cool: "That's so cool!", repeat: 'Can you repeat?', got: 'Got it!', bye: 'Bye, see you!',
}
const STATES = ['idle', 'hand', 'talking'] as const
export type State = (typeof STATES)[number]
export const MAX_IN_CLASS = 60
export type Gender = 'male' | 'female' | null // picks the classmate's 3D character (from their own profile, if they chose one)

/** Validates one message from a student. Returns what to apply, or null to ignore it. */
export function classMessage(raw: unknown): { state: State } | { say: string } | null {
  if (typeof raw !== 'string' || raw.length > 200) return null
  let m: { t?: unknown; s?: unknown; k?: unknown }
  try { m = JSON.parse(raw) } catch { return null }
  if (m?.t === 'state' && STATES.includes(m.s as State)) return { state: m.s as State }
  if (m?.t === 'say' && typeof m.k === 'string' && Object.hasOwn(SAYINGS, m.k)) return { say: SAYINGS[m.k] }
  return null
}

