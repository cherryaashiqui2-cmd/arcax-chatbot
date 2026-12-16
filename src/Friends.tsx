// Friends in the 3D World: friend requests, friends-only private chat (filtered on the server), class invites, block and report.
// Public class chat stays the fixed safe phrases (classroom.ts): only accepted friends can type to each other.
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './store'

type State = 'friend' | 'incoming' | 'outgoing' | 'blocked'
export type FriendsInfo = { people: { name: string; state: State; online?: boolean }[]; invites: { name: string; server: 'india' | 'west'; at: number }[]; unread: Record<string, number> }
type Dm = { id: number; mine: number; text: string; at: number }

type LiveEvent = { t: 'friends' | 'dm' | 'typing' | 'presence'; from?: string }
const LIVE = 'xplnr-live' // window event the chat view listens to

/** While `on`: a live connection pushes friend events instantly; a slow poll (60 s) covers a dropped connection. */
export function useFriends(on: boolean) {
  const [info, setInfo] = useState<FriendsInfo>({ people: [], invites: [], unread: {} })
  const load = useCallback(async () => {
    const r = await api('/api/friends').catch(() => null)
    if (r?.ok) setInfo(await r.json())
  }, [])
  useEffect(() => {
    if (!on) return
    void load()
    const t = setInterval(load, 60_000)
    let ws: WebSocket | null = null, retry: ReturnType<typeof setTimeout> | undefined, tries = 0, stop = false
    const connect = () => {
      ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/api/live')
      ws.onopen = () => { tries = 0; void load() }
      ws.onmessage = e => {
        const ev = JSON.parse(e.data) as LiveEvent
        if (ev.t !== 'typing') void load()
        dispatchEvent(new CustomEvent(LIVE, { detail: ev }))
      }
      ws.onclose = () => { if (!stop) retry = setTimeout(connect, Math.min(30_000, 1000 * 2 ** tries++)) }
    }
    connect()
    return () => { stop = true; clearInterval(t); clearTimeout(retry); ws?.close() }
  }, [on, load])
  /** Runs one action; returns an error message, or null when it worked. */
  const act = useCallback(async (action: string, name: string, extra: Record<string, string> = {}) => {
    const r = await api('/api/friends', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, name, ...extra }) }).catch(() => null)
    if (!r) return 'No connection. Try again.'
    void load()
    return r.ok ? null : ((await r.json().catch(() => null))?.error ?? 'Something went wrong.')
  }, [load])
  const pending = info.people.filter(p => p.state === 'incoming').length + info.invites.length + Object.values(info.unread).reduce((a, b) => a + b, 0)
  return { info, act, pending, load }
}

type Props = { me: string; classmates: string[]; server: 'india' | 'west' | null; friends: ReturnType<typeof useFriends>
  onJoin: (server: 'india' | 'west') => void; onClose: () => void }

export function FriendsPanel({ me, classmates, server, friends: { info, act, load }, onJoin, onClose }: Props) {
  const [chat, setChat] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [add, setAdd] = useState('')
  const [hidden, setHidden] = useState<string[]>([]) // invites dismissed on this device
  const state = (name: string) => info.people.find(p => p.name === name)?.state
  const run = async (action: string, name: string, extra?: Record<string, string>, done?: string) => {
    const err = await act(action, name, extra)
    setNote(err ?? done ?? null)
    return !err
  }
  const byState = (s: State) => info.people.filter(p => p.state === s)
  const strangers = [...new Set(classmates)].filter(n => n !== me && !state(n))
  const invites = info.invites.filter(i => !hidden.includes(i.name + i.at))

  return (
    <div className="modal-bg" onClick={onClose} onKeyDown={e => e.key === 'Escape' && onClose()}>
      <div className="modal friends" role="dialog" aria-modal="true" aria-labelledby="friends-title" onClick={e => e.stopPropagation()}>
        {chat ? <Chat me={me} name={chat} act={act} onBack={() => { setChat(null); void load() }} /> : <>
          <h2 id="friends-title">👥 Friends</h2>
          <p className="muted small">🛡️ Only friends can send you messages. Never share your phone number, address, school or social media. If anything feels wrong, tap Report and tell a parent or teacher.</p>
          {note && <p className="small" role="status">{note}</p>}

          {invites.map(i => <div key={i.name + i.at} className="friend-row invite">
            <span>📨 <b>{i.name}</b> invited you to class ({i.server === 'india' ? '🇮🇳 India' : '🌍 Western'} server)</span>
            <button className="small" onClick={() => { onJoin(i.server); setHidden([...hidden, i.name + i.at]); onClose() }}>Join</button>
            <button className="ghost small" aria-label={`Dismiss invite from ${i.name}`} onClick={() => setHidden([...hidden, i.name + i.at])}>✕</button>
          </div>)}

          {byState('incoming').length > 0 && <><h3>Friend requests</h3>{byState('incoming').map(p => <div key={p.name} className="friend-row">
            <span>{p.name}</span>
            <button className="small" onClick={() => run('accept', p.name, undefined, `You and ${p.name} are now friends!`)}>Accept</button>
            <button className="ghost small" onClick={() => run('decline', p.name)}>Decline</button>
          </div>)}</>}

          <h3>My friends</h3>
          {byState('friend').length === 0 && <p className="muted small">No friends yet. Add a classmate below!</p>}
          {byState('friend').map(p => <div key={p.name} className="friend-row">
            <span><span className={`dot ${p.online ? 'on' : ''}`} aria-label={p.online ? 'online' : 'offline'} />{p.name}{info.unread[p.name] ? <span className="badge" aria-label={`${info.unread[p.name]} unread`}>{info.unread[p.name]}</span> : null}</span>
            <button className="small" onClick={() => setChat(p.name)}>💬 Chat</button>
            <button className="ghost small" disabled={!server} title={server ? '' : 'Join a class first'} onClick={() => run('invite', p.name, { server: server! }, `Invite sent to ${p.name}.`)}>📨 Invite</button>
            <button className="ghost small" onClick={() => run('remove', p.name, undefined, `Removed ${p.name}.`)}>Remove</button>
          </div>)}

          {strangers.length > 0 && <><h3>In this class</h3>{strangers.map(n => <div key={n} className="friend-row">
            <span>{n}</span>
            <button className="ghost small" onClick={() => run('request', n, undefined, `Friend request sent to ${n}.`)}>＋ Add friend</button>
          </div>)}</>}

          <form className="friend-row" onSubmit={async e => { e.preventDefault(); if (await run('request', add, undefined, `Friend request sent to ${add.trim()}.`)) setAdd('') }}>
            <input value={add} onChange={e => setAdd(e.target.value)} placeholder="Add by username" aria-label="Add a friend by username" maxLength={20} />
            <button className="small" disabled={!add.trim()}>Add</button>
          </form>

          {byState('outgoing').length > 0 && <p className="muted small">Waiting for: {byState('outgoing').map(p => <span key={p.name}>{p.name} <button className="link small" onClick={() => run('remove', p.name)}>cancel</button> </span>)}</p>}
          {byState('blocked').length > 0 && <p className="muted small">Blocked: {byState('blocked').map(p => <span key={p.name}>{p.name} <button className="link small" onClick={() => run('unblock', p.name)}>unblock</button> </span>)}</p>}
          <div className="row-end"><button className="ghost" onClick={onClose}>Close</button></div>
        </>}
      </div>
    </div>
  )
}

function Chat({ me, name, act, onBack }: { me: string; name: string; act: ReturnType<typeof useFriends>['act']; onBack: () => void }) {
  const [msgs, setMsgs] = useState<Dm[]>([])
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  const load = useCallback(async () => {
    const r = await api('/api/friends/messages?with=' + encodeURIComponent(name)).catch(() => null)
    if (r?.ok) setMsgs(await r.json())
  }, [name])
  const [typing, setTyping] = useState(false)
  useEffect(() => {
    void load()
    const t = setInterval(load, 30_000) // backup for a dropped live connection
    let hide: ReturnType<typeof setTimeout> | undefined
    const on = (e: Event) => {
      const ev = (e as CustomEvent<LiveEvent>).detail
      if (ev.from !== name) return
      if (ev.t === 'dm') { setTyping(false); void load() }
      if (ev.t === 'typing') { setTyping(true); clearTimeout(hide); hide = setTimeout(() => setTyping(false), 4000) }
    }
    addEventListener(LIVE, on)
    return () => { clearInterval(t); clearTimeout(hide); removeEventListener(LIVE, on) }
  }, [load, name])
  const lastTyping = useRef(0)
  const typed = (v: string) => { // let the friend see "typing…", at most every 3 s
    setText(v)
    if (v.trim() && Date.now() - lastTyping.current > 3000) { lastTyping.current = Date.now(); void act('typing', name) }
  }
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [msgs.length])

  async function send(e: React.FormEvent) {
    e.preventDefault()
    if (!text.trim() || sending) return
    setSending(true)
    const err = await act('message', name, { text })
    setSending(false); setError(err)
    if (!err) { setText(''); void load() }
  }
  async function block(report: boolean) {
    const reason = report ? prompt(`What did ${name} do? (optional)`) : ''
    if (reason === null) return
    if (!report && !confirm(`Block ${name}? They won't be able to message you.`)) return
    const err = await act(report ? 'report' : 'block', name, report ? { reason } : {})
    if (err) setError(err)
    else { alert(report ? `Thanks for telling us. ${name} is blocked and the team will look at it. Please also tell a parent or teacher.` : `${name} is blocked.`); onBack() }
  }

  return <>
    <div className="chat-head">
      <button className="ghost small" onClick={onBack} aria-label="Back to friends">←</button>
      <h2 id="friends-title">💬 {name}</h2>
      <button className="ghost small" onClick={() => block(false)}>🚫 Block</button>
      <button className="ghost small danger-text" onClick={() => block(true)}>⚠️ Report</button>
    </div>
    <div className="dm-list" aria-live="polite">
      {msgs.length === 0 && <p className="muted small">Say hi to {name}! Be kind, and keep personal details private.</p>}
      {msgs.map(m => <p key={m.id} className={`dm ${m.mine ? 'mine' : ''}`}><span className="sr-only">{m.mine ? me : name}: </span>{m.text}</p>)}
      {typing && <p className="dm typing" aria-label={`${name} is typing`}>…</p>}
      <div ref={end} />
    </div>
    {error && <p className="small danger-text" role="alert">{error}</p>}
    <form className="friend-row" onSubmit={send}>
      <input value={text} onChange={e => typed(e.target.value)} placeholder={`Message ${name}`} aria-label={`Message ${name}`} maxLength={300} autoFocus />
      <button className="small" disabled={!text.trim() || sending}>Send</button>
    </form>
  </>
}
