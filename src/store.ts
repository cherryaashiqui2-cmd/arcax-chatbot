import { useEffect, useState } from 'react'

export interface Message { role: 'user' | 'assistant'; content: string; error?: boolean }
export interface Conversation { id: string; title: string; messages: Message[]; updatedAt: number }
export type Theme = 'system' | 'dark' | 'light'

// Conversations live only in this browser's localStorage; the server stores nothing.
export function usePersisted<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try { const s = localStorage.getItem(key); return s ? JSON.parse(s) as T : initial } catch { return initial }
  })
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* storage full or disabled: keep in memory */ }
  }, [key, value])
  return [value, setValue] as const
}

export const newId = () => crypto.randomUUID()
export const titleFrom = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 48) || 'New chat'

/** Streams the assistant reply from /api/chat, calling onText with the full text so far. */
export async function streamChat(messages: Message[], onText: (t: string) => void, signal: AbortSignal) {
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: messages.filter(m => !m.error).map(({ role, content }) => ({ role, content })) }),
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
