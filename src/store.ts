import { useEffect, useState } from 'react'
import { systemPrompt, validateMessages } from '../shared/chat-core'

type Sample = (input: { role: string; content: string }[], opts: object) => Promise<{ text: string }>
// Inside a claude.ai artifact the page can ask Claude directly; on the Cloudflare site window.claude is absent.
const claude = (window as { claude?: { use(name: string): Promise<unknown> } }).claude
const samplePromise = claude ? (claude.use('sample') as Promise<Sample | null>).catch(() => null) : null

export interface Attachments { images?: string[]; files?: { name: string; text: string }[] }
export interface Message extends Attachments { role: 'user' | 'assistant'; content: string; error?: boolean; imageCount?: number }
export type Mode = 'chat' | 'tutor'
export interface Conversation { id: string; title: string; messages: Message[]; updatedAt: number; mode?: Mode }
export type Theme = 'system' | 'dark' | 'light'

// Conversations live only in this browser's localStorage; the server stores nothing.
export function usePersisted<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try { const s = localStorage.getItem(key); return s ? JSON.parse(s) as T : initial } catch { return initial }
  })
  useEffect(() => {
    // Pictures are not saved (they would fill localStorage's ~5 MB fast); imageCount keeps a placeholder.
    try { localStorage.setItem(key, JSON.stringify(value, (k, v) => (k === 'images' ? undefined : v))) } catch { /* storage full or disabled: keep in memory */ }
  }, [key, value])
  return [value, setValue] as const
}

export const newId = () => crypto.randomUUID()
export const titleFrom = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 48) || 'New chat'

/** Streams the assistant reply from /api/chat, calling onText with the full text so far. */
export async function streamChat(messages: Message[], onText: (t: string) => void, signal: AbortSignal, language = 'Auto', mode: Mode = 'chat') {
  const kept = messages.filter(m => !m.error)
  // Attached file text travels with its message every turn so follow-up questions about it still work.
  const clean = kept.map(({ role, content, files }, i) => ({
    role,
    content: (files ?? []).map(f => `Attached file "${f.name}":\n"""\n${f.text}\n"""\n\n`).join('') + content,
    ...(i === kept.length - 1 && kept[i].images?.length ? { images: kept[i].images } : {}),
  }))
  const sample = samplePromise && await samplePromise
  if (sample) {
    const v = validateMessages({ messages: clean }) // same limits as the server
    if ('error' in v) throw new Error(v.error)
    const [first, ...rest] = v.messages.map(({ role, content }) => ({ role, content })) // preview: text only
    try {
      const r = await sample([{ role: 'user', content: `${systemPrompt(language, mode)}\n\n---\n\n${first.content}` }, ...rest],
        { onText: ({ text }: { text: string }) => onText(text), signal, cache: false })
      if (!r.text.trim()) throw { message: 'The AI returned an empty response. Please try again.' }
      return r.text
    } catch (e) {
      if (signal.aborted) throw e
      const { code, message } = e as { code?: string; message?: string }
      throw new Error(code === 'rate_limited' ? 'Too many requests. Please wait a moment and try again.'
        : code === 'not_granted' ? 'AI access was not granted for this page.'
        : message || 'The AI service is currently unavailable. Please try again later.')
    }
  }
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: clean, language, mode }),
    signal,
  })
  if (!res.ok || !res.body) {
    let msg = `The AI service is unavailable (HTTP ${res.status}).`
    try { msg = (await res.json()).error ?? msg } catch { /* non-JSON error page */ }
    throw new Error(msg)
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    text += decoder.decode(value, { stream: true })
    onText(text)
  }
  if (!text.trim()) throw new Error('The AI returned an empty response. Please try again.')
  return text
}
