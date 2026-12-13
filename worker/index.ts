import { rateLimited, systemPrompt, sseToText, validateMessages } from '../shared/chat-core'

interface Env {
  AI?: { run(model: string, input: unknown): Promise<unknown> } // Workers AI binding (wrangler.toml)
  AI_MODEL?: string // Workers AI model id
  // Optional OpenAI-compatible provider (Groq, OpenRouter, Gemini...). Used instead of Workers AI when both are set.
  AI_BASE_URL?: string
  AI_API_KEY?: string // secret: set with `wrangler secret put AI_API_KEY`, never commit
  AI_OPENAI_MODEL?: string
  AI_REASONING_EFFORT?: string // e.g. "low" for reasoning models such as gpt-oss; sent only when set
}

const DEFAULT_MODEL = '@cf/google/gemma-4-26b-a4b-it'
const MAX_TOKENS = 4096 // study answers with a flowchart run long

const json = (status: number, error: string) =>
  new Response(JSON.stringify({ error }), { status, headers: { 'content-type': 'application/json' } })

// Static files in dist/ are served by Cloudflare directly; only /api/* reaches this Worker (see wrangler.toml).
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (new URL(request.url).pathname !== '/api/chat') return json(404, 'Not found')
    if (request.method !== 'POST') return json(405, 'Method not allowed')
    return chat(request, env)
  },
}

async function chat(request: Request, env: Env): Promise<Response> {
  // Only our own site may call this endpoint from a browser.
  const origin = request.headers.get('origin')
  if (origin && new URL(origin).host !== new URL(request.url).host) return json(403, 'Forbidden origin')

  const ip = request.headers.get('cf-connecting-ip') ?? 'local'
  if (rateLimited(ip)) return json(429, 'Too many requests. Please wait a minute and try again.')

  if (Number(request.headers.get('content-length') ?? 0) > 2_500_000) return json(413, 'Request too large')
  let body: unknown
  try { body = await request.json() } catch { return json(400, 'Invalid JSON') }
  const v = validateMessages(body)
  if ('error' in v) return json(400, v.error)
  // Pictures go to the Workers AI model (Gemma 4 has vision) as OpenAI-style content parts.
  const hasImages = !!v.messages[v.messages.length - 1].images
  const messages = [{ role: 'system', content: systemPrompt((body as { language?: unknown }).language, (body as { mode?: unknown }).mode) },
    ...v.messages.map(({ role, content, images }) => images
      ? { role, content: [{ type: 'text', text: content }, ...images.map(url => ({ type: 'image_url', image_url: { url } }))] }
      : { role, content })]
  if (hasImages && !env.AI) return json(503, 'Picture questions are not available on this server.')

  try {
    let upstream: ReadableStream<Uint8Array> | null = null
    if (!hasImages && env.AI_BASE_URL && env.AI_API_KEY) {
      const res = await fetch(`${env.AI_BASE_URL.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${env.AI_API_KEY}` },
        body: JSON.stringify({
          model: env.AI_OPENAI_MODEL, messages, stream: true, max_tokens: MAX_TOKENS,
          ...(env.AI_REASONING_EFFORT && { reasoning_effort: env.AI_REASONING_EFFORT }),
        }),
      }).catch(e => { console.error('provider fetch failed', String(e)); return null })
      if (res?.ok && res.body) upstream = res.body
      else if (res) console.error('provider error', res.status, (await res.text()).slice(0, 500))
      // Provider down or over its free limit: fall back to Workers AI below when it is bound.
      if (!upstream && !env.AI) return json(res?.status === 429 ? 429 : 503, res?.status === 429
        ? 'The AI provider is rate-limiting requests. Please try again shortly.'
        : 'The AI service is currently unavailable. Please try again later.')
    }
    if (!upstream && env.AI) {
      const model = env.AI_MODEL || DEFAULT_MODEL
      // Gemma 4 "thinks" by default; its hidden reasoning can use the whole token budget and leave an empty answer.
      const noThinking = /gemma-4/.test(model) ? { chat_template_kwargs: { enable_thinking: false } } : {}
      upstream = await env.AI.run(model, { messages, stream: true, max_tokens: MAX_TOKENS, ...noThinking }) as ReadableStream<Uint8Array>
    }
    if (!upstream) return json(503, 'The AI service is not configured on the server yet.')
    return new Response(sseToText(upstream), {
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
    })
  } catch (e) {
    const msg = String((e as Error)?.message ?? e)
    console.error('ai error', msg)
    // Workers AI free allocation exhausted (10,000 neurons/day) or paid-only model.
    if (/neuron|quota|capacity|429|5035|403/i.test(msg)) return json(429, 'Today\'s free AI usage limit has been reached. Please try again later.')
    return json(503, 'The AI service is currently unavailable. Please try again later.')
  }
}
