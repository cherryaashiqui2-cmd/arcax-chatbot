// The free AI providers, tried in order: fastest and best first, Workers AI (no key needed) last as the safety net.
// Kept free of Cloudflare imports so the tests can run it in Node.

export type Provider =
  | { id: string; kind: 'openai'; url: string; key: string; model: string; vision: boolean; extra?: Record<string, unknown> }
  | { id: string; kind: 'workers'; model: string; vision: boolean }

export type ProviderEnv = { AI_API_KEY?: string; AI_BASE_URL?: string; OPENROUTER_API_KEY?: string; AI_MODEL?: string; AI?: unknown }

const GROQ = 'https://api.groq.com/openai/v1'
const WORKERS_AI = [ // free on Workers AI; vision: can read pictures
  { model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', vision: false },
  { model: '@cf/meta/llama-4-scout-17b-16e-instruct', vision: true },
  { model: '@cf/mistralai/mistral-small-3.1-24b-instruct', vision: true },
]

/** Every provider whose key is set, in the order to try them. */
export function providers(env: ProviderEnv): Provider[] {
  const list: Provider[] = []
  if (env.AI_API_KEY) { // Groq: limits are per model, so each model is its own entry. AI_BASE_URL: a stand-in server for local tests
    const url = env.AI_BASE_URL || GROQ
    list.push({ id: 'groq:gpt-oss-120b', kind: 'openai', url, key: env.AI_API_KEY, model: 'openai/gpt-oss-120b', vision: false, extra: { reasoning_effort: 'low' } })
    list.push({ id: 'groq:gpt-oss-20b', kind: 'openai', url, key: env.AI_API_KEY, model: 'openai/gpt-oss-20b', vision: false, extra: { reasoning_effort: 'low' } })
  }
  if (env.OPENROUTER_API_KEY) // picks a free model that fits the request (pictures too); only providers that don't keep or train on prompts
    list.push({ id: 'openrouter:free', kind: 'openai', url: 'https://openrouter.ai/api/v1', key: env.OPENROUTER_API_KEY, model: 'openrouter/free', vision: true,
      extra: { provider: { data_collection: 'deny' } } })
  if (env.AI) {
    const main = env.AI_MODEL || '@cf/google/gemma-4-26b-a4b-it'
    list.push({ id: 'workers:' + main, kind: 'workers', model: main, vision: true })
    for (const m of WORKERS_AI) list.push({ id: 'workers:' + m.model, kind: 'workers', ...m })
  }
  return list
}

/** The providers to try now: skips those used up until their reset time, and those that can't read pictures when there are any. */
export function tryOrder(list: Provider[], blocked: Record<string, number>, hasImages: boolean, now = Date.now()): Provider[] {
  return list.filter(p => (!hasImages || p.vision) && !((blocked[limitGroup(p)] ?? 0) > now))
}

/** The key a used-up provider is stored under. Workers AI's free allowance is shared by all its models, so one entry covers them all. */
export function limitGroup(p: Provider) { return p.kind === 'workers' ? 'workers' : p.id }

const MAX_BLOCK = 24 * 3600_000
/** Groq-style durations such as "2m59.56s", "1h3m" or "7.66s", in ms. */
function duration(v: string): number | null {
  const m = /^(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m(?!s))?(?:(\d+(?:\.\d+)?)s)?(?:(\d+(?:\.\d+)?)ms)?$/.exec(v.trim())
  if (!m || !v.trim()) return null
  return ((+(m[1] ?? 0) * 60 + +(m[2] ?? 0)) * 60 + +(m[3] ?? 0)) * 1000 + +(m[4] ?? 0)
}
const nextUtcMidnight = (now: number) => { const d = new Date(now); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) }

/** When a used-up provider can be tried again, or null when the failure was not about limits. */
export function blockedUntil(status: number, headers: { get(name: string): string | null }, body: string, now = Date.now()): number | null {
  const quota = /quota|rate.?limit|limit (?:reached|exceeded)|too many requests|neurons?/i.test(body)
  if (status !== 429 && !quota) return null
  const daily = /per day|daily|\bRPD\b|\bTPD\b|neurons?/i.test(body)
  let until: number | null = null
  const after = headers.get('retry-after')
  if (after) until = /^\d+(\.\d+)?$/.test(after.trim()) ? now + +after * 1000 : Date.parse(after) || null
  const reset = headers.get('x-ratelimit-reset') // OpenRouter: ms since 1970
  if (!until && reset && /^\d+$/.test(reset)) until = +reset > 1e12 ? +reset : +reset * 1000
  const groq = headers.get('x-ratelimit-reset-requests')
  if (!until && groq) { const d = duration(groq); if (d !== null) until = now + d }
  until ??= daily ? nextUtcMidnight(now) : now + 60_000
  return Math.min(Math.max(until, now + 1000), now + MAX_BLOCK)
}
