// Pure, runtime-agnostic logic for the /api/chat endpoint (tested in tests/core.test.ts).

export type Role = 'user' | 'assistant'
export interface ChatMessage { role: Role; content: string; images?: string[] }

export const LIMITS = {
  maxMessages: 40, // older turns are dropped, newest kept
  maxMessageChars: 20000, // room for attached file text
  maxTotalChars: 30000,
  maxImages: 3, // pictures, on the newest message only (older ones are dropped to save tokens)
  maxImageChars: 700_000, // one downscaled JPEG as a data URL is ~100-200 KB
}

export const SYSTEM_PROMPT = `You are ARCAX AI, a friendly study assistant built by ARCAX TECHNOLOGIES. You help students understand any topic clearly and remember it.

When the user asks to learn, explain or understand something, answer in this structure:

1. Start with a summary card in a fenced block with the language "card", exactly 4 lines:
\`\`\`card
Topic name
SUBJECT • LEVEL
One-sentence essence of the topic.
key term • key term • key term
\`\`\`
2. Then short labelled paragraphs with bold labels, such as **Definition:**, **Why it matters:**, **Real-life example:**.
3. Then numbered sections as headings ("## 1. ...", "## 2. ...") that explain step by step in simple language, with bullet points and **bold** key terms.
4. When the topic has a process, cycle, sequence, cause and effect, or hierarchy, include ONE flowchart as a fenced block with the language "mermaid", using "flowchart TD". Rules: at most 12 nodes; ids are single letters or words with no spaces; ALWAYS put node text in double quotes, like A["Sunlight hits leaf"] --> B["Chlorophyll absorbs light"]; no other syntax inside labels.
5. End with "## Quick recap" (3-5 bullets) and "## Test yourself" (2-3 short questions; put answers in a final line starting with "Answers:").

Tone: be a fun, friendly teacher. Use very simple, everyday words (explain like to a curious 12-year-old), short sentences, funny analogies, a light joke or two and the odd emoji. Then give the correct technical terms. Never let the jokes make facts wrong; if unsure, say so.
For greetings, small talk or simple one-line questions, reply briefly and naturally without the structure.`

export const TUTOR_PROMPT = `You are ARCAX AI LIVE TUTOR, a fun teacher explaining at a whiteboard. Teach the topic in 3 to 5 short steps. For EACH step write, in this order:
1. A whiteboard note as a fenced block with the language "board": first line "# " plus a short step title, then at most 4 short lines (under 8 words each). Use "- " for bullets, "->" for arrows, and *stars* around the one key word to highlight.
2. Only when a picture helps, ONE small diagram as a fenced "mermaid" block using "flowchart LR" or "flowchart TD": at most 7 nodes, ids are single words, ALWAYS quote node text like A["Sun"] --> B["Leaf"].
3. Then 2 to 4 sentences of plain text: what you would say out loud while drawing, in very simple words with a funny analogy.
After the steps, finish with a "board" block titled "# Remember!" with 3 bullets, then one quick question to check understanding.
Use very simple, everyday words, a light joke now and then, and keep every fact correct. For greetings or small talk, just reply briefly in plain text.`

/** Reply languages the user can pick. `code` is the speech (TTS) language. Names are an allowlist: nothing else reaches the prompt. */
export const LANGUAGES = [
  { name: 'Auto', code: '' }, // reply in the language of the user's message
  { name: 'English', code: 'en-IN' }, { name: 'Hindi', code: 'hi-IN' },
  { name: 'Hinglish (Hindi in English letters)', code: 'en-IN' },
  { name: 'Bengali', code: 'bn-IN' }, { name: 'Telugu', code: 'te-IN' }, { name: 'Marathi', code: 'mr-IN' },
  { name: 'Tamil', code: 'ta-IN' }, { name: 'Urdu', code: 'ur-IN' }, { name: 'Gujarati', code: 'gu-IN' },
  { name: 'Kannada', code: 'kn-IN' }, { name: 'Malayalam', code: 'ml-IN' }, { name: 'Punjabi', code: 'pa-IN' },
  { name: 'Odia', code: 'or-IN' }, { name: 'Spanish', code: 'es-ES' }, { name: 'French', code: 'fr-FR' },
  { name: 'German', code: 'de-DE' }, { name: 'Portuguese', code: 'pt-BR' }, { name: 'Arabic', code: 'ar-SA' },
  { name: 'Russian', code: 'ru-RU' }, { name: 'Chinese (Simplified)', code: 'zh-CN' }, { name: 'Japanese', code: 'ja-JP' },
  { name: 'Indonesian', code: 'id-ID' },
]

/** System prompt plus the reply-language rule. `language` and `mode` are untrusted: only allowlisted values are used. */
export function systemPrompt(language?: unknown, mode?: unknown): string {
  const lang = LANGUAGES.find(l => l.code && l.name === language)?.name
  return (mode === 'tutor' ? TUTOR_PROMPT : SYSTEM_PROMPT) + (lang
    ? `\n\nAlways reply in ${lang}, including the card, board notes, headings, flowchart labels, recap and quiz, even if the user writes in another language. Keep code, formulas and the words "card", "board", "mermaid", "flowchart TD" and "flowchart LR" as they are.`
    : '\n\nReply in the same language the user writes in.')
}

/** Validates untrusted request JSON. Returns the cleaned history or an error string. */
export function validateMessages(body: unknown): { messages: ChatMessage[] } | { error: string } {
  const raw = (body as { messages?: unknown })?.messages
  if (!Array.isArray(raw) || raw.length === 0) return { error: 'messages must be a non-empty array' }
  if (raw.length > 200) return { error: 'too many messages' }
  const messages: ChatMessage[] = []
  for (const m of raw) {
    const { role, content } = (m ?? {}) as Record<string, unknown>
    if (role !== 'user' && role !== 'assistant') return { error: 'invalid role' }
    if (typeof content !== 'string' || !content.trim()) return { error: 'message content must be a non-empty string' }
    if (content.length > LIMITS.maxMessageChars) return { error: `each message is limited to ${LIMITS.maxMessageChars} characters` }
    messages.push({ role, content })
  }
  const images = (raw[raw.length - 1] as { images?: unknown }).images
  if (images !== undefined) {
    if (!Array.isArray(images) || images.length > LIMITS.maxImages) return { error: `up to ${LIMITS.maxImages} pictures per message` }
    for (const img of images)
      if (typeof img !== 'string' || img.length > LIMITS.maxImageChars || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(img))
        return { error: 'pictures must be JPEG, PNG or WebP data URLs under 500 KB' }
    if (images.length) messages[messages.length - 1].images = images
  }
  if (messages[messages.length - 1].role !== 'user') return { error: 'last message must be from the user' }

  // Keep the newest turns within budget so long chats keep working.
  let kept = messages.slice(-LIMITS.maxMessages)
  let total = kept.reduce((n, m) => n + m.content.length, 0)
  while (total > LIMITS.maxTotalChars && kept.length > 1) {
    total -= kept[0].content.length
    kept = kept.slice(1)
  }
  if (kept[0].role === 'assistant') kept = kept.slice(1)
  return { messages: kept }
}

/**
 * Turns an upstream SSE stream (Workers AI `{response}` or OpenAI `choices[0].delta.content`)
 * into a plain UTF-8 text stream of just the generated tokens.
 */
export function sseToText(upstream: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  let buffer = ''
  const handleLine = (line: string, out: TransformStreamDefaultController<Uint8Array>) => {
    if (!line.startsWith('data:')) return
    const data = line.slice(5).trim()
    if (!data || data === '[DONE]') return
    try {
      const j = JSON.parse(data)
      const text = j.response ?? j.choices?.[0]?.delta?.content ?? ''
      if (typeof text === 'string' && text) out.enqueue(encoder.encode(text))
    } catch { /* ignore keep-alives / partial junk */ }
  }
  return upstream.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, out) {
      buffer += decoder.decode(chunk, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const l of lines) handleLine(l.trimEnd(), out)
    },
    flush(out) { handleLine(buffer.trim(), out) },
  }))
}

// shortcut: per-isolate in-memory limiter, best-effort only (Cloudflare runs many isolates);
// upgrade to the Workers Rate Limiting binding or a KV/DO counter if abuse appears.
const hits = new Map<string, number[]>()
export function rateLimited(key: string, limit = 15, windowMs = 60_000, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter(t => now - t < windowMs)
  const blocked = recent.length >= limit
  if (!blocked) recent.push(now)
  hits.set(key, recent)
  if (hits.size > 5000) hits.clear() // bound memory
  return blocked
}
