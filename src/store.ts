import { useEffect, useRef, useState } from 'react'
import { systemPrompt, validateMessages } from '../shared/chat-core'

type Sample = (input: { role: string; content: string }[], opts: object) => Promise<{ text: string }>
// Inside a claude.ai artifact the page can ask Claude directly; on the Cloudflare site window.claude is absent.
const claude = (window as { claude?: { use(name: string): Promise<unknown> } }).claude
const samplePromise = claude ? (claude.use('sample') as Promise<Sample | null>).catch(() => null) : null

export interface Attachments { images?: string[]; files?: { name: string; text: string }[] }
export interface Message extends Attachments { role: 'user' | 'assistant'; content: string; error?: boolean; imageCount?: number }
export type Mode = 'chat' | 'tutor' | 'world'
export interface Conversation { id: string; title: string; messages: Message[]; updatedAt: number; mode?: Mode }
export type Theme = 'system' | 'dark' | 'light'

// Pictures are not saved (too big); imageCount keeps a placeholder.
const noImages = (k: string, v: unknown) => (k === 'images' ? undefined : v)

// Settings (and chats in the claude.ai preview, which has no server) live in this browser's localStorage.
export function usePersisted<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try { const s = localStorage.getItem(key); return s ? JSON.parse(s) as T : initial } catch { return initial }
  })
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(value, noImages)) } catch { /* storage full or disabled: keep in memory */ }
  }, [key, value])
  return [value, setValue] as const
}

/** Calls our API. A 401 means the login ended (logged out elsewhere, expired, account deleted): the app shows the login screen. */
export async function api(path: string, init?: RequestInit) {
  const res = await fetch(path, init)
  if (res.status === 401 && path !== '/api/me' && path !== '/api/login') dispatchEvent(new Event('arcax-logged-out'))
  return res
}


/**
 * The user's chats. Logged in: loaded from their account and every change is saved back to it.
 * No user (claude.ai preview only): kept in localStorage.
 * `local` is chats saved on this device before accounts existed, offered for moving into the account.
 */
export function useConversations(user: string | null) {
  const local = usePersisted<Conversation[]>('arcax.conversations', [])
  const [convs, setConvs] = useState<Conversation[]>([])
  const [loaded, setLoaded] = useState(!user)
  const [saveError, setSaveError] = useState<string | null>(null)
  const saved = useRef(new Map<string, string>()) // id → JSON last stored on the server

  useEffect(() => {
    if (!user) return
    let live = true
    api('/api/conversations').then(r => r.ok ? r.json() : Promise.reject(new Error())).then((list: Conversation[]) => {
      if (!live) return
      saved.current = new Map(list.map(c => [c.id, JSON.stringify(c, noImages)]))
      // Keep chats started while the list was loading (they are saved by the effect below).
      setConvs(cs => [...cs.filter(c => !list.some(l => l.id === c.id)), ...list])
      setLoaded(true)
    }).catch(() => live && setSaveError('Could not load your chats. Check your connection and reload.'))
    return () => { live = false }
  }, [user])

  // Save what changed since the last save; delete what was removed.
  useEffect(() => {
    if (!user || !loaded) return
    const now = new Map(convs.map(c => [c.id, JSON.stringify(c, noImages)]))
    const report = (r: Response) => r.ok ? setSaveError(null) : r.json().then(b => setSaveError(b.error ?? 'Could not save.'), () => setSaveError('Could not save.'))
    const failed = () => setSaveError('Could not save your chat. Check your connection.')
    for (const [id, json] of now) {
      if (saved.current.get(id) === json) continue
      saved.current.set(id, json)
      api(`/api/conversations/${id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: json }).then(report, failed)
    }
    for (const id of [...saved.current.keys()]) {
      if (now.has(id)) continue
      saved.current.delete(id)
      api(`/api/conversations/${id}`, { method: 'DELETE' }).then(report, failed)
    }
  }, [convs, user, loaded])

  return user ? { convs, setConvs, loaded, saveError, local: local[0], setLocal: local[1] }
    : { convs: local[0], setConvs: local[1], loaded: true, saveError: null, local: [], setLocal: local[1] }
}

export function applyTheme(dark: boolean) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#0b0f1e' : '#f7f5ff')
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
  const ask = () => api('/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: clean, language, mode }),
    signal,
  })
  let res = await ask()
  if (res.status === 503) { // every AI model was busy: wait a moment and try once more before showing the error
    await new Promise(r => setTimeout(r, 1500))
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
    res = await ask()
  }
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
