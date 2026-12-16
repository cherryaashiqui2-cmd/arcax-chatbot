// Picture answers: the main picture of an English Wikipedia article, only when it is hosted on
// Wikimedia Commons (which accepts only freely licensed files). The AI names the article, never a URL.
const PIC_TITLE = /^[\p{L}\p{N} ,.'()\-–:]{2,80}$/u
export async function picture(q: string, get: typeof fetch = fetch) {
  const title = q.trim()
  if (!PIC_TITLE.test(title)) return null
  const r = await get(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}?redirect=true`, {
    headers: { 'user-agent': 'XPLNR-AI/1.0 (free educational app)', accept: 'application/json' },
    cf: { cacheTtl: 86400, cacheEverything: true },
  } as RequestInit).catch(() => null)
  if (!r?.ok) return null
  const d = await r.json().catch(() => null) as null | { type?: string; title?: string; description?: string
    originalimage?: { source: string; width: number; height: number }; thumbnail?: { source: string }; content_urls?: { desktop?: { page?: string } } }
  const orig = d?.originalimage
  if (!d || d.type === 'disambiguation' || !orig || !d.thumbnail) return null
  const clean = (u: string) => u.split('?')[0]
  const m = /^https:\/\/(?:upload|thumb)\.wikimedia\.org\/wikipedia\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/?]+)/.exec(clean(orig.source))
  if (!m) return null // not on Commons: may not be free to reuse
  const svg = /\.svg$/i.test(m[1])
  const src = !svg && orig.width <= 960 ? clean(orig.source)
    : clean(d.thumbnail.source).replace(/\/(\d+)px-([^/]+)$/, '/960px-$2') // a 960 px copy (Wikimedia serves only standard sizes: 800 is refused)
  const scale = Math.min(1, 960 / orig.width)
  return { src, width: Math.round(orig.width * (svg ? 960 / orig.width : scale)), height: Math.round(orig.height * (svg ? 960 / orig.width : scale)),
    title: d.title ?? title, description: (d.description ?? '').slice(0, 120),
    page: d.content_urls?.desktop?.page ?? '', file: 'https://commons.wikimedia.org/wiki/File:' + m[1] }
}

// Fact check for "what/who is X" questions: the opening of X's Wikipedia article, given to the AI as a reference.
// Only the topic words are sent to Wikipedia, never the rest of the chat. Gives up after 1.2 s so answers stay fast.
const ASK = /^(?:what|who|where)\s+(?:is|are|was|were)\s+(?:an?\s+|the\s+)?(.{2,60}?)[\s?.!]*$|^tell me about\s+(?:an?\s+|the\s+)?(.{2,60}?)[\s?.!]*$/i
export function factTopic(question: string) {
  const m = ASK.exec(question.trim())
  const t = (m?.[1] ?? m?.[2] ?? '').trim()
  return PIC_TITLE.test(t) && !/\b(you|your|my|me|i|this|that|it|xplnr)\b/i.test(t) ? t : null // not about the chat or the user
}
export async function wikiFacts(question: string, get: typeof fetch = fetch) {
  const t = factTopic(question)
  if (!t) return null
  const r = await get(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(t.replace(/ /g, '_'))}?redirect=true`, {
    headers: { 'user-agent': 'XPLNR-AI/1.0 (free educational app)', accept: 'application/json' },
    signal: AbortSignal.timeout(1200), cf: { cacheTtl: 86400, cacheEverything: true },
  } as RequestInit).catch(() => null)
  if (!r?.ok) return null
  const d = await r.json().catch(() => null) as null | { type?: string; title?: string; extract?: string }
  if (d?.type !== 'standard' || !d.extract) return null
  return { title: d.title ?? t, extract: d.extract.slice(0, 1200) }
}
