import { picture, wikiFacts } from './picture.ts'
import { rateLimited, systemPrompt, sseToText, validateMessages } from '../shared/chat-core'
import type { UserStore } from './accounts'
import { cleanConversation, MAX_CONVERSATION_BYTES, sameText, SESSION_DAYS, USERNAME, validPassword } from './auth-core'
import { friends, reportsStore } from './friends'
import { cleanProfile, profileContext, type Profile, type WeakTopic } from '../shared/profile'

export { UserStore } from './accounts'
export { ClassRoom } from './classroom'
export { ProviderLimits } from './limits'
import type { ProviderLimits } from './limits'
import type { ClassRoom } from './classroom'
import { SERVERS, type Server } from './class-core'
import { cleanDecks } from '../shared/decks'
import { blockedUntil, limitGroup, providers, tryOrder } from './providers'

interface Env {
  USERS: DurableObjectNamespace<UserStore> // one private store per account (wrangler.toml)
  CLASSES: DurableObjectNamespace<ClassRoom> // one live 3D classroom per server (India, Western)
  AI?: { run(model: string, input: unknown): Promise<unknown> } // Workers AI binding (wrangler.toml)
  LIMITS: DurableObjectNamespace<ProviderLimits> // which AI providers are used up, until when
  AI_MODEL?: string // main Workers AI model id
  AI_API_KEY?: string // secret, optional: Groq (see worker/providers.ts). Never commit keys.
  OPENROUTER_API_KEY?: string // secret, optional: OpenRouter's free models
  AI_BASE_URL?: string // local tests only: a stand-in server for Groq
  ADMIN_TOKEN?: string // secret, optional: lets the owner read safety reports at /api/admin/reports
}

const MAX_TOKENS = 4096 // study answers with a flowchart run long

const json = (status: number, error: string) =>
  new Response(JSON.stringify({ error }), { status, headers: { 'content-type': 'application/json' } })

const ok = (data: unknown = { ok: true }, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } })

const COOKIE = 'arcax_session'
const cookie = (value: string, maxAge: number) =>
  `${COOKIE}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=${maxAge}`

/** The logged-in user from the session cookie ("username.secret"), or null. */
async function currentUser(request: Request, env: Env) {
  const raw = /(?:^|;\s*)arcax_session=([a-z0-9_]{3,20})\.([0-9a-f]{64})(?:;|$)/.exec(request.headers.get('cookie') ?? '')
  if (!raw) return null
  const [, username, secret] = raw
  const store = env.USERS.get(env.USERS.idFromName(username))
  return (await store.check(secret)) ? { username, secret, store } : null
}

// Static files in dist/ are served by Cloudflare directly; only /api/* reaches this Worker (see wrangler.toml).
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url), { pathname } = url
    const method = request.method
    // Only our own site may change anything from a browser (the cookie is also SameSite=Strict).
    const origin = request.headers.get('origin')
    if (method !== 'GET' && origin && new URL(origin).host !== new URL(request.url).host) return json(403, 'Forbidden origin')
    if (Number(request.headers.get('content-length') ?? 0) > 2_500_000) return json(413, 'Request too large')
    const ip = request.headers.get('cf-connecting-ip') ?? 'local'

    if ((pathname === '/api/login' || pathname === '/api/signup' || pathname === '/api/reset') && method === 'POST') {
      if (rateLimited('auth:' + ip, 10)) return json(429, 'Too many tries. Please wait a minute.')
      if (pathname === '/api/signup' && rateLimited('signup:' + ip, 20, 3_600_000)) return json(429, 'Too many new accounts from this network. Try again later.')
      let body: { username?: unknown; password?: unknown; code?: unknown }
      try { body = await request.json() } catch { return json(400, 'Invalid JSON') }
      const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : ''
      if (!USERNAME.test(username)) return json(400, 'Username: 3-20 letters, numbers or _')
      if (!validPassword(body.password)) return json(400, 'Password: at least 8 characters')
      const store = env.USERS.get(env.USERS.idFromName(username))
      if (pathname === '/api/reset' && typeof body.code !== 'string') return json(400, 'Enter your recovery code.')
      const r = pathname === '/api/signup' ? await store.signup(body.password)
        : pathname === '/api/reset' ? await store.reset(body.code as string, body.password)
        : await store.login(body.password)
      if (r === 'locked') return json(429, 'Too many wrong tries. This account is locked for 15 minutes.')
      if (!r) return pathname === '/api/signup' ? json(409, 'That username is taken.')
        : pathname === '/api/reset' ? json(401, 'Wrong username or recovery code.') : json(401, 'Wrong username or password.')
      const secret = typeof r === 'string' ? r : r.secret
      // A new recovery code is shown once (after sign-up or a reset); only its hash is stored.
      return ok({ username, ...(typeof r === 'object' && { recovery: r.recovery }) },
        { 'set-cookie': cookie(`${username}.${secret}`, SESSION_DAYS * 86400) })
    }

    if (pathname === '/api/admin/reports' && method === 'GET') { // the owner reviews chat reports with their own secret token
      const token = /^Bearer (.{16,200})$/.exec(request.headers.get('authorization') ?? '')?.[1]
      if (!env.ADMIN_TOKEN || !token || rateLimited('admin:' + ip, 10) || !sameText(token, env.ADMIN_TOKEN)) return json(403, 'Forbidden')
      return new Response(await reportsStore(env).reports(), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
    }
    if (pathname === '/api/log' && method === 'POST') {
      // app errors from browsers: printed to the Worker log (wrangler tail / dashboard), never stored
      if (!rateLimited('log:' + ip, 10)) {
        const e = await request.json().catch(() => null) as Record<string, unknown> | null
        const s = (v: unknown) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').slice(0, 300) : '')
        if (e) console.error('client error', JSON.stringify({ message: s(e.message), where: s(e.where), page: s(e.page), ua: s(request.headers.get('user-agent')) }))
      }
      return ok()
    }
    const user = await currentUser(request, env)
    // 200 either way: "logged out" is not an error
    if (pathname === '/api/me' && method === 'GET') return ok(user
      ? { username: user.username, profile: await user.store.profile(), hasRecovery: await user.store.hasRecovery() }
      : { username: null })
    if (!user) return json(401, 'Please log in.')

    if (pathname === '/api/logout' && method === 'POST') {
      await user.store.logout(user.secret)
      return ok(undefined, { 'set-cookie': cookie('', 0) })
    }
    if (pathname === '/api/account' && method === 'DELETE') {
      await user.store.deleteAccount()
      return ok(undefined, { 'set-cookie': cookie('', 0) })
    }
    if (pathname === '/api/chat' && method === 'POST') return chat(request, env, ip, await user.store.chatContext())
    if (pathname === '/api/recovery' && method === 'POST') return ok({ recovery: await user.store.newRecovery() })
    if (pathname === '/api/profile') {
      if (method === 'PUT') {
        const p = cleanProfile(await request.json().catch(() => null))
        if (!p) return json(400, 'Please give your name and choose a category.')
        await user.store.setProfile(p)
        return ok(p)
      }
      if (method === 'DELETE') { await user.store.setProfile(null); return ok() }
    }
    if (pathname === '/api/class' && method === 'GET') {
      // live classroom (WebSocket). Browsers always send Origin on WebSockets: only our own page may join.
      if (request.headers.get('upgrade') !== 'websocket') return json(426, 'WebSocket required.')
      if (!origin || new URL(origin).host !== url.host) return json(403, 'Forbidden origin')
      if (rateLimited('class:' + ip, 30)) return json(429, 'Too many joins. Please wait a minute.')
      const asked = url.searchParams.get('server')
      const server: Server = asked === 'india' || asked === 'west' ? asked
        : (request as { cf?: { country?: string } }).cf?.country === 'IN' ? 'india' : 'west'
      const room = env.CLASSES.get(env.CLASSES.idFromName(server), { locationHint: SERVERS[server] })
      const headers = new Headers(request.headers); headers.set('x-class-name', user.username); headers.set('x-class-server', server)
      headers.delete('x-class-gender') // only the server sets these
      const gender = (await user.store.profile())?.gender; if (gender) headers.set('x-class-gender', gender)
      return room.fetch(new Request(request.url, { headers }))
    }
    if (pathname === '/api/friends' || pathname === '/api/friends/messages') return friends(request, env, user, url)
    if (pathname === '/api/live' && method === 'GET') { // instant friend events (WebSocket to the user's own store)
      if (request.headers.get('upgrade') !== 'websocket') return json(426, 'WebSocket required.')
      if (!origin || new URL(origin).host !== url.host) return json(403, 'Forbidden origin')
      if (rateLimited('live:' + ip, 30)) return json(429, 'Too many connections. Please wait a minute.')
      return user.store.fetch(request)
    }
    if (pathname === '/api/image' && method === 'GET') {
      if (rateLimited('img:' + ip, 30)) return json(429, 'Too many pictures. Please wait a minute.')
      const pic = await picture(url.searchParams.get('q') ?? '')
      return pic ? ok(pic) : json(404, 'No free picture found.')
    }
    if (pathname === '/api/progress') {
      if (method === 'GET') return ok(await user.store.results())
      if (method === 'POST') return (await user.store.addResult(await request.json().catch(() => null))) ? ok() : json(400, 'Invalid result')
      if (method === 'DELETE') { await user.store.clearResults(); return ok() }
    }
    if (pathname === '/api/decks') {
      if (method === 'GET') return new Response(await user.store.decks(), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
      if (method === 'PUT') {
        const text = await request.text()
        if (text.length > 300_000) return json(413, 'Too many cards saved.')
        let decks
        try { decks = cleanDecks(JSON.parse(text)) } catch { decks = null }
        if (!decks) return json(400, 'Invalid decks')
        await user.store.setDecks(JSON.stringify(decks)); return ok()
      }
    }
    if (pathname === '/api/conversations') {
      if (method === 'GET') return new Response(await user.store.list(), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
      if (method === 'DELETE') { await user.store.clear(); return ok() }
    }
    const conv = /^\/api\/conversations\/([\w-]{1,64})$/.exec(pathname)
    if (conv && method === 'DELETE') { await user.store.remove(conv[1]); return ok() }
    if (conv && method === 'PUT') {
      const text = await request.text()
      if (text.length > MAX_CONVERSATION_BYTES) return json(413, 'This chat is too long to save.')
      let raw: unknown
      try { raw = JSON.parse(text) } catch { return json(400, 'Invalid JSON') }
      const clean = cleanConversation(raw, conv[1])
      if (!clean) return json(400, 'Invalid conversation')
      return (await user.store.put(clean)) ? ok() : json(409, 'Chat limit reached (300). Delete old chats to save new ones.')
    }
    return json(404, 'Not found')
  },
}

async function chat(request: Request, env: Env, ip: string, ctx: { profile: Profile | null; weak: WeakTopic[] }): Promise<Response> {
  if (rateLimited(ip)) return json(429, 'Too many requests. Please wait a minute and try again.')
  let body: unknown
  try { body = await request.json() } catch { return json(400, 'Invalid JSON') }
  const v = validateMessages(body)
  if ('error' in v) return json(400, v.error)
  // Pictures go as OpenAI-style content parts, only to providers that can read them.
  const hasImages = !!v.messages[v.messages.length - 1].images
  const last = v.messages[v.messages.length - 1]
  const facts = !hasImages && last.role === 'user' ? await wikiFacts(last.content) : null
  const messages = [{ role: 'system', content: systemPrompt((body as { language?: unknown }).language, (body as { mode?: unknown }).mode,
    ctx.profile?.category, profileContext(ctx.profile, ctx.weak)) },
    ...(facts ? [{ role: 'system', content: `Reference, the opening of the Wikipedia article "${facts.title}" (may describe a different meaning; use it only if it fits the question, and never mention this note):\n${facts.extract}` }] : []),
    ...v.messages.map(({ role, content, images }) => images
      ? { role, content: [{ type: 'text', text: content }, ...images.map(url => ({ type: 'image_url', image_url: { url } }))] }
      : { role, content })]
  if (hasImages && !providers(env).some(p => p.vision)) return json(501, 'Picture questions are not available on this server.')

  // Free providers in order (worker/providers.ts); on any failure the next one is tried, and used-up ones are skipped until they reset.
  const all = providers(env)
  const limits = env.LIMITS.get(env.LIMITS.idFromName('global'))
  const blocked: Record<string, number> = await limits.get().catch(() => ({}))
  const order = tryOrder(all, blocked, hasImages)
  let upstream: ReadableStream<Uint8Array> | null = null, busy = false
  for (const p of order) {
    let until: number | null = null
    if (p.kind === 'openai') {
      const res = await fetch(`${p.url.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${p.key}` },
        body: JSON.stringify({ model: p.model, messages, stream: true, max_tokens: MAX_TOKENS, ...p.extra }),
      }).catch(e => { console.error('provider fetch failed', p.id, String(e)); return null })
      if (res?.ok && res.body) { upstream = res.body; break }
      if (res) {
        const body = (await res.text()).slice(0, 500)
        console.error('provider error', p.id, res.status, body)
        until = blockedUntil(res.status, res.headers, body)
      }
    } else {
      try {
        // Gemma 4 "thinks" by default; its hidden reasoning can use the whole token budget and leave an empty answer.
        const noThinking = /gemma-4/.test(p.model) ? { chat_template_kwargs: { enable_thinking: false } } : {}
        upstream = await env.AI!.run(p.model, { messages, stream: true, max_tokens: MAX_TOKENS, ...noThinking }) as ReadableStream<Uint8Array>
        break
      } catch (e) {
        const msg = String((e as Error)?.message ?? e)
        console.error('workers ai error', p.model, msg)
        until = blockedUntil(0, new Headers(), msg) // only "used up" errors count; "busy" ones just move on
      }
    }
    if (until) await limits.block(limitGroup(p), until).catch(() => {})
    else busy = true
  }
  // every provider is used up (none merely busy): say so instead of "busy", which the app would retry
  if (!upstream && all.length && !busy) return json(429, 'Today\'s free AI usage limit has been reached. Please try again later.')
  if (!upstream && all.length) return json(503, 'The AI service is busy right now. Please try again in a moment.')
  if (!upstream) return json(501, 'The AI service is not configured on the server yet.')
  return new Response(sseToText(upstream), {
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  })
}

