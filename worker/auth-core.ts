// Account rules and helpers with no Cloudflare imports, so they can be unit-tested in Node.

export const USERNAME = /^[a-z0-9_]{3,20}$/
export const validPassword = (p: unknown): p is string => typeof p === 'string' && p.length >= 8 && p.length <= 128
export const SESSION_DAYS = 30
export const MAX_FAILS = 5 // wrong passwords in a row before the account locks for LOCK_MS
export const LOCK_MS = 15 * 60_000
export const MAX_CONVERSATIONS = 300
export const MAX_CONVERSATION_BYTES = 1_000_000

const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('')
export const random = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)))
export const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))

/** PBKDF2-SHA256, 100,000 rounds (the most Workers allow). */
export async function hashPassword(password: string, salt: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 100_000 }, key, 256))
}

/** Compares without stopping at the first different character, so timing does not leak the hash. */
export function sameText(a: string, b: string) {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}

/** Keeps only the fields the app uses, with size limits; drops pictures. Returns null if malformed. */
export function cleanConversation(raw: unknown, id: string) {
  const c = raw as { title?: unknown; messages?: unknown; updatedAt?: unknown; mode?: unknown }
  if (!c || typeof c.title !== 'string' || !Array.isArray(c.messages) || c.messages.length > 200) return null
  const messages = []
  for (const m of c.messages as { role?: unknown; content?: unknown; error?: unknown; imageCount?: unknown; files?: unknown }[]) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') return null
    const files = Array.isArray(m.files)
      ? (m.files as { name?: unknown; text?: unknown }[]).filter(f => typeof f?.name === 'string' && typeof f?.text === 'string').slice(0, 3)
        .map(f => ({ name: (f.name as string).slice(0, 200), text: f.text as string }))
      : undefined
    messages.push({
      role: m.role, content: m.content,
      ...(m.error === true && { error: true }),
      ...(typeof m.imageCount === 'number' && { imageCount: Math.min(Math.max(0, m.imageCount | 0), 10) }),
      ...(files?.length && { files }),
    })
  }
  return {
    id, title: c.title.slice(0, 200), messages,
    updatedAt: typeof c.updatedAt === 'number' ? c.updatedAt : Date.now(),
    ...((c.mode === 'tutor' || c.mode === 'world') && { mode: c.mode as 'tutor' | 'world' }),
  }
}

// Recovery code: the way back in after a forgotten password (there is no email). ~100 bits, shown once, stored hashed.
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // no 0/O, 1/I/L look-alikes
export function newRecoveryCode() {
  const b = crypto.getRandomValues(new Uint8Array(20))
  return [...b].map(x => CODE_CHARS[x % CODE_CHARS.length]).join('').replace(/(.{5})(?!$)/g, '$1-')
}
/** Ignores case, spaces and dashes, so a code typed by hand still matches. */
export const normalizeCode = (c: unknown) => (typeof c === 'string' ? c.toUpperCase().replace(/[^A-Z0-9]/g, '') : '')

/** A quiz/exam result from the app. Returns null if malformed. */
export function cleanResult(raw: unknown) {
  const r = (raw ?? {}) as Record<string, unknown>
  const s = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '')
  const total = Number(r.total), correct = Number(r.correct)
  if (!Number.isInteger(total) || !Number.isInteger(correct) || total < 1 || total > 50 || correct < 0 || correct > total) return null
  return { subject: s(r.subject, 60) || 'General', topic: s(r.topic, 100) || 'Quiz', correct, total, kind: r.kind === 'exam' ? 'exam' : 'quiz' }
}
