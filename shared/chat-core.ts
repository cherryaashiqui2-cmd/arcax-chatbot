// Pure, runtime-agnostic logic for the /api/chat endpoint (tested in tests/core.test.ts).

export type Role = 'user' | 'assistant'
export interface ChatMessage { role: Role; content: string }

export const LIMITS = {
  maxMessages: 40, // older turns are dropped, newest kept
  maxMessageChars: 8000,
  maxTotalChars: 24000,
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

Explain like a great teacher: simple words first, then the correct technical terms. Use analogies. Be accurate; if unsure, say so.
For greetings, small talk or simple one-line questions, reply briefly and naturally without the structure.`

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
