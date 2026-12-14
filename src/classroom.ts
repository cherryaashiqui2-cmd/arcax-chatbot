import { useEffect, useRef, useState } from 'react'

export type ClassServer = 'auto' | 'india' | 'west'
export type Classmate = { id: string; name: string; state: 'idle' | 'hand' | 'talking'; gender?: 'male' | 'female' | null }
export type Bubble = { id: string; text: string; key: number }
// Same keys as the server's fixed phrases (worker/class-core.ts): nothing else can be sent.
export const REACTIONS = ['wave', 'like', 'clap', 'laugh', 'think', 'love', 'party', 'wow'] as const
export const REACTION_EMOJI: Record<string, string> = { wave: '👋', like: '👍', clap: '👏', laugh: '😂', think: '🤔', love: '❤️', party: '🎉', wow: '😮' }
export const PHRASES: [string, string][] = [['hi', 'Hi everyone!'], ['question', 'I have a question'], ['agree', 'I agree!'], ['thanks', 'Thank you!'],
  ['cool', "That's so cool!"], ['repeat', 'Can you repeat?'], ['got', 'Got it!'], ['bye', 'Bye, see you!']]

/** The live 3D classroom on the chosen server: who else is in class, and what they say. Connected only while `on`. */
export function useClassroom(on: boolean, server: ClassServer) {
  const [members, setMembers] = useState<Classmate[]>([])
  const [bubbles, setBubbles] = useState<Bubble[]>([])
  const [status, setStatus] = useState<'off' | 'joining' | 'in' | 'error'>('off')
  const ws = useRef<WebSocket | null>(null), me = useRef('')
  const [joined, setJoined] = useState<'india' | 'west' | null>(null) // the server actually joined ("auto" picks by location)
  useEffect(() => {
    if (!on) { setStatus('off'); setMembers([]); return }
    let stop = false, retry = 0, timer = 0, n = 0
    const connect = () => {
      setStatus('joining')
      const q = server === 'auto' ? '' : `?server=${server}`
      const s = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/class${q}`)
      ws.current = s
      s.onopen = () => { retry = 0; setStatus('in') }
      s.onmessage = e => {
        let m: { t: string; id?: string; members?: Classmate[]; text?: string; server?: string }
        try { m = JSON.parse(e.data) } catch { return }
        if (m.t === 'you') { me.current = m.id ?? ''; setJoined(m.server === 'india' ? 'india' : 'west') }
        else if (m.t === 'roster') setMembers((m.members ?? []).filter(c => c.id !== me.current).slice(0, 40))
        else if (m.t === 'say' && m.id && m.text) {
          const b = { id: m.id === me.current ? 'me' : m.id, text: m.text.slice(0, 30), key: ++n }
          setBubbles(bs => [...bs.slice(-11), b])
          setTimeout(() => setBubbles(bs => bs.filter(x => x.key !== b.key)), 4000)
        }
      }
      s.onclose = () => {
        ws.current = null; setMembers([])
        if (stop) return
        // browsers hide why a join failed (full class, offline…): keep retrying, slower each time
        setStatus(retry > 2 ? 'error' : 'joining')
        timer = window.setTimeout(connect, Math.min(30000, 1500 * 2 ** retry++))
      }
    }
    connect()
    return () => { stop = true; clearTimeout(timer); ws.current?.close(); ws.current = null }
  }, [on, server])
  const send = (msg: { t: 'state'; s: Classmate['state'] } | { t: 'say'; k: string }) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(msg))
  }
  return { members, bubbles, status, joined, send }
}
