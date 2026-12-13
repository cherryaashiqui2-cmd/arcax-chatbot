import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { CopyButton, Markdown } from './Markdown'
import { LANGUAGES } from '../shared/chat-core'
import { ACCEPT, addFiles } from './attachments'
import { liveReader, speak, speechSupported, stopSpeaking, voicesFor } from './speech'
import { api, newId, streamChat, titleFrom, useConversations, usePersisted, type Attachments, type Conversation, type Message, type Mode, type Theme } from './store'

const MAX_INPUT = 8000
const SUGGESTIONS = [
  'Explain photosynthesis with a flowchart',
  'How does the water cycle work?',
  "Explain Newton's three laws of motion simply",
  'Teach me how a computer runs a program',
]
const TUTOR_SUGGESTIONS = ['How does the heart pump blood?', 'Draw me the water cycle', 'Teach me fractions', 'How do plants make food?']

export default function App({ user, onLogout }: { user: string | null; onLogout: () => void }) {
  const { convs, setConvs, loaded, saveError, local, setLocal } = useConversations(user)
  // Each account keeps its own settings on this device (language, voice, theme).
  const k = user ? `arcax.${user}.` : 'arcax.'
  const [theme, setTheme] = usePersisted<Theme>(k + 'theme', 'system')
  const [language, setLanguage] = usePersisted(k + 'language', 'Auto')
  const [voiceName, setVoiceName] = usePersisted(k + 'voice', '')
  const [tutorVoice, setTutorVoice] = usePersisted(k + 'tutorVoice', true) // Live Tutor reads aloud while it draws
  const [speaking, setSpeaking] = useState<string | null>(null) // `${conversationId}:${messageIndex}`
  const [voiceCount, setVoiceCount] = useState(0) // voices load asynchronously; re-render the Settings list when they arrive
  const [activeId, setActiveId] = useState<string | null>(() => convs[0]?.id ?? null)
  const [input, setInput] = useState('')
  const [newMode, setNewMode] = useState<Mode>('chat') // mode of the next new conversation
  const [attach, setAttach] = useState<Attachments>({})
  const [attachNote, setAttachNote] = useState<string | null>(null) // "Reading…" or an error about a picked file
  const fileRef = useRef<HTMLInputElement>(null)
  const [stream, setStream] = useState<{ id: string; text: string } | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  // In-app confirm: window.confirm is blocked inside sandboxed frames (e.g. the claude.ai artifact preview).
  const [ask, setAsk] = useState<{ text: string; yes: () => void; label?: string } | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const readerRef = useRef<(ReturnType<typeof liveReader> & { id: string }) | null>(null) // the Live Tutor reply being read while it streams
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set()) // replies written during this visit draw themselves live; saved ones show at once
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const active = convs.find(c => c.id === activeId) ?? null
  const mode: Mode = active?.mode ?? newMode
  const langCode = LANGUAGES.find(l => l.name === language)?.code ?? ''

  useEffect(() => {
    if (!speechSupported) return
    const update = () => setVoiceCount(speechSynthesis.getVoices().length)
    update()
    speechSynthesis.addEventListener('voiceschanged', update)
    return () => speechSynthesis.removeEventListener('voiceschanged', update)
  }, [])

  // Chats saved on this device before accounts existed: offer to move them into this account, once.
  useEffect(() => {
    if (!user || !loaded || !local.length) return
    setAsk({
      text: `Move the ${local.length} chat${local.length > 1 ? 's' : ''} saved on this device into the account "${user}"? (Cancel keeps them hidden on this device.)`,
      label: 'Move to my account',
      yes: () => { setConvs(cs => [...local.filter(l => !cs.some(c => c.id === l.id)), ...cs].sort((a, b) => b.updatedAt - a.updatedAt)); setLocal([]) },
    })
  }, [user, loaded]) // eslint-disable-line react-hooks/exhaustive-deps -- ask once per login

  // Stop reading aloud when switching or leaving a conversation.
  useEffect(() => () => {
    if (readerRef.current?.id === activeId) readerRef.current.stop() // leaving the chat being read; a new chat's reader keeps going
    stopSpeaking(); setSpeaking(null)
  }, [activeId])

  function toggleSpeak(key: string, text: string) {
    readerRef.current?.stop()
    if (speaking === key) { stopSpeaking(); setSpeaking(null); return }
    setSpeaking(key)
    // An earlier reading's cancel event can arrive late: only clear if this one is still the active reading.
    speak(text, langCode, voiceName, () => setSpeaking(s => (s === key ? null : s)))
  }
  const busy = stream !== null

  useEffect(() => {
    const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  }, [theme])

  // Follow the reply while it streams, unless the user scrolled up to read.
  useEffect(() => {
    const el = scrollRef.current
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 160) el.scrollTop = el.scrollHeight
  }, [stream?.text, active?.messages.length])

  useEffect(() => {
    const el = inputRef.current
    if (el) { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 200) + 'px' }
  }, [input])

  const update = (id: string, fn: (c: Conversation) => Conversation) =>
    setConvs(cs => cs.map(c => (c.id === id ? fn(c) : c)).sort((a, b) => b.updatedAt - a.updatedAt))

  async function run(id: string, history: Message[]) {
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setFresh(f => new Set(f).add(`${id}:${history.length}`))
    setStream({ id, text: '' })
    const convMode = convs.find(c => c.id === id)?.mode ?? mode
    const key = `${id}:${history.length}`
    const reader = convMode === 'tutor' && tutorVoice && speechSupported
      ? { ...liveReader(langCode, voiceName, () => setSpeaking(s => (s === key ? null : s))), id }
      : null
    readerRef.current = reader
    if (reader) {
      stopSpeaking()
      speechSynthesis.speak(new SpeechSynthesisUtterance('')) // unlocks speech on iOS: it must start inside the tap
    }
    let partial = ''
    let reply: Message
    try {
      reply = {
        role: 'assistant',
        content: await streamChat(history, t => {
          partial = t
          setStream({ id, text: t })
          if (reader?.feed(t)) setSpeaking(key)
        }, ctrl.signal, language, convMode),
      }
    } catch (e) {
      reply = ctrl.signal.aborted
        ? { role: 'assistant', content: partial || '_Stopped._' }
        : { role: 'assistant', content: e instanceof TypeError ? 'Network error: could not reach the server. Check your connection and try again.' : (e as Error).message, error: true }
    }
    if (reader) {
      if (ctrl.signal.aborted || reply.error) { stopSpeaking(); setSpeaking(s => (s === key ? null : s)) }
      else reader.done(reply.content)
    }
    readerRef.current = null
    update(id, c => ({ ...c, messages: [...history, reply], updatedAt: Date.now() }))
    setStream(null)
    abortRef.current = null
  }

  async function pickFiles(list: FileList | null) {
    if (!list?.length) return
    setAttachNote('Reading…')
    const r = await addFiles(attach, [...list])
    if (typeof r === 'string') setAttachNote(r)
    else { setAttach(r); setAttachNote(null) }
    if (fileRef.current) fileRef.current.value = '' // allow picking the same file again
  }

  const hasAttach = !!(attach.images?.length || attach.files?.length)

  function send(text: string) {
    text = text.trim() || (attach.images?.length ? 'Explain this picture.' : attach.files?.length ? 'Explain this file.' : '')
    if (!text || busy || attachNote === 'Reading…') return
    const msg: Message = { role: 'user', content: text.slice(0, MAX_INPUT), ...attach, imageCount: attach.images?.length }
    setAttach({}); setAttachNote(null)
    let id = active?.id
    if (!id) {
      id = newId()
      setConvs(cs => [{ id: id!, title: titleFrom(text), messages: [], updatedAt: Date.now(), mode }, ...cs])
      setActiveId(id)
    }
    const history = [...(active?.messages ?? []).filter(m => !m.error), msg]
    update(id, c => ({ ...c, messages: history, updatedAt: Date.now() }))
    setInput('')
    void run(id, history)
  }

  async function logout() {
    abortRef.current?.abort(); stopSpeaking()
    await api('/api/logout', { method: 'POST' }).catch(() => {})
    onLogout()
  }

  async function deleteAccount() {
    abortRef.current?.abort(); stopSpeaking()
    const r = await api('/api/account', { method: 'DELETE' }).catch(() => null)
    if (r?.ok) onLogout()
    else setAsk({ text: 'Could not delete the account. Check your connection and try again.', label: 'OK', yes: () => {} })
  }

  function retry() {
    if (!active || busy) return
    void run(active.id, active.messages.filter(m => !m.error))
  }

  function newChat(m: Mode = 'chat') {
    abortRef.current?.abort()
    setNewMode(m)
    setActiveId(null)
    setSidebarOpen(false)
    inputRef.current?.focus()
  }

  function remove(id: string) {
    setAsk({ text: 'Delete this conversation? This cannot be undone.', yes: () => {
      if (stream?.id === id) abortRef.current?.abort()
      setConvs(cs => cs.filter(c => c.id !== id))
      if (activeId === id) setActiveId(null)
    } })
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(input) }
  }

  const messages = active?.messages ?? []
  const lastError = messages.at(-1)?.error

  return (
    <div className="app">
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`} aria-label="Conversation history">
        <div className="brand"><span className="logo" aria-hidden>◆</span> ARCAX <b>AI</b></div>
        <button className="primary wide" onClick={() => newChat()}>＋ New chat</button>
        <button className={`tutor-btn wide ${mode === 'tutor' && !active ? 'on' : ''}`} onClick={() => newChat('tutor')}>✏️ Live Tutor</button>
        <nav className="history">
          {convs.length === 0 && <p className="muted pad">No conversations yet.</p>}
          {convs.map(c => (
            <div key={c.id} className={`conv ${c.id === activeId ? 'active' : ''}`}>
              {renaming === c.id ? (
                <form className="rename" onSubmit={(e: FormEvent<HTMLFormElement>) => {
                  e.preventDefault()
                  const t = new FormData(e.currentTarget).get('title')?.toString().trim().slice(0, 80)
                  if (t) update(c.id, x => ({ ...x, title: t }))
                  setRenaming(null)
                }}>
                  <input name="title" defaultValue={c.title} autoFocus aria-label="Conversation title" onBlur={e => e.currentTarget.form?.requestSubmit()} onKeyDown={e => e.key === 'Escape' && setRenaming(null)} />
                </form>
              ) : (
                <>
                  <button className="conv-title" onClick={() => { setActiveId(c.id); setSidebarOpen(false) }} title={c.title}>{c.mode === 'tutor' ? '✏️ ' : ''}{c.title}</button>
                  <span className="conv-actions">
                    <button className="icon" aria-label={`Rename ${c.title}`} title="Rename" onClick={() => setRenaming(c.id)}>✎</button>
                    <button className="icon" aria-label={`Delete ${c.title}`} title="Delete" onClick={() => remove(c.id)}>🗑</button>
                  </span>
                </>
              )}
            </div>
          ))}
        </nav>
        {user && <div className="me">👤 <b>{user}</b> <button className="ghost small" onClick={logout}>Log out</button></div>}
        <button className="ghost wide" onClick={() => setSettingsOpen(true)}>⚙ Settings</button>
      </aside>
      {sidebarOpen && <div className="scrim" onClick={() => setSidebarOpen(false)} />}

      <main className="main">
        <header className="topbar">
          <button className="icon menu" aria-label="Open conversation history" onClick={() => setSidebarOpen(true)}>☰</button>
          <h1 className="title">{active?.title ?? (mode === 'tutor' ? '✏️ Live Tutor' : 'New chat')}</h1>
          <select className="lang" value={language} onChange={e => setLanguage(e.target.value)} aria-label="Reply language" title="Reply language">
            {LANGUAGES.map(l => <option key={l.name} value={l.name}>{l.name === 'Auto' ? '🌐 Auto language' : l.name}</option>)}
          </select>
          <button className="icon" aria-label="New chat" title="New chat" onClick={() => newChat(mode)}>＋</button>
        </header>
        {(saveError || !loaded) && <div className={`banner ${saveError ? 'bad' : ''}`} role="status">{saveError ?? 'Loading your chats…'}</div>}

        <div className="scroll" ref={scrollRef}>
          {messages.length === 0 && !busy ? (
            mode === 'tutor' ? (
            <div className="empty">
              <div className="board tutor-hello animate">
                <div className="b-title">Hi! I'm your Live Tutor ✏️</div>
                <div className="b-line">Pick a topic → I'll <mark className="hl">draw</mark> it out</div>
                <div className="b-line">and explain it step by step!</div>
              </div>
              <div className="suggestions">
                {TUTOR_SUGGESTIONS.map(s => <button key={s} className="chip" onClick={() => send(s)}>{s}</button>)}
              </div>
            </div>
            ) : (
            <div className="empty">
              <div className="orb" aria-hidden />
              <h2>What do you want to learn today?</h2>
              <p className="muted">Ask any topic and get a clear, structured explanation with a flowchart, recap and quiz.</p>
              <div className="suggestions">
                {SUGGESTIONS.map(s => <button key={s} className="chip" onClick={() => send(s)}>{s}</button>)}
              </div>
            </div>
            )
          ) : (
            <div className="thread" aria-live="polite">
              {/* The streaming reply is the next item of the same list, so its component (and running
                  drawing animations) is kept when it becomes the saved message. */}
              {[...messages, ...(busy && stream.id === active?.id ? [{ role: 'assistant' as const, content: stream.text, streaming: true }] : [])].map((m: Message & { streaming?: boolean }, i) => (
                <div key={i} className={`msg ${m.role} ${m.error ? 'error' : ''}`}>
                  {m.role === 'user' ? (
                    <div className="bubble">
                      {(m.images?.length || m.files?.length || m.imageCount) ? (
                        <div className="att-row">
                          {m.images?.map((src, k) => <img key={k} className="att-img" src={src} alt={`Attached picture ${k + 1}`} />)}
                          {!m.images && m.imageCount ? <span className="att-file">🖼 {m.imageCount} picture{m.imageCount > 1 ? 's' : ''}</span> : null}
                          {m.files?.map(f => <span key={f.name} className="att-file">📄 {f.name}</span>)}
                        </div>
                      ) : null}
                      {m.content}
                    </div>
                  ) : (
                    <div className="bubble">
                      {m.streaming && !m.content ? <div className="typing" aria-label="ARCAX AI is thinking"><i /><i /><i /></div>
                        : m.error ? <p role="alert">⚠ {m.content}</p>
                        : <Markdown text={m.content} tutor={mode === 'tutor'} animate={fresh.has(`${active?.id}:${i}`)} />}
                      {!m.streaming && <div className="msg-actions">
                        {m.error ? <button className="ghost small" onClick={retry} disabled={busy}>↻ Retry</button> : <>
                          <CopyButton text={m.content} label="Copy response" />
                          {speechSupported && <button className="ghost small" onClick={() => toggleSpeak(`${active?.id}:${i}`, m.content)}>
                            {speaking === `${active?.id}:${i}` ? '■ Stop' : '🔊 Listen'}
                          </button>}
                        </>}
                      </div>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <form className="composer" onSubmit={e => { e.preventDefault(); send(input) }}>
          {(hasAttach || attachNote) && (
            <div className="att-row pending">
              {attach.images?.map((src, k) => (
                <span key={k} className="att-chip">
                  <img className="att-img" src={src} alt={`Picture ${k + 1} to send`} />
                  <button type="button" className="att-x" aria-label={`Remove picture ${k + 1}`} onClick={() => setAttach(a => ({ ...a, images: a.images?.filter((_, j) => j !== k) }))}>✕</button>
                </span>
              ))}
              {attach.files?.map(f => (
                <span key={f.name} className="att-chip att-file">📄 {f.name}
                  <button type="button" className="att-x" aria-label={`Remove ${f.name}`} onClick={() => setAttach(a => ({ ...a, files: a.files?.filter(x => x !== f) }))}>✕</button>
                </span>
              ))}
              {attachNote && <span className={attachNote === 'Reading…' ? 'muted' : 'att-err'} role="status">{attachNote}</span>}
            </div>
          )}
          <div className="inputwrap">
            <input ref={fileRef} type="file" accept={ACCEPT} multiple hidden onChange={e => void pickFiles(e.target.files)} />
            <button type="button" className="attach" aria-label="Add photos or files" title="Add photos or files" onClick={() => fileRef.current?.click()}>＋</button>
            <textarea
              ref={inputRef}
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={onKey}
              placeholder={lastError ? 'Retry above or send a new message…' : mode === 'tutor' ? 'What should I draw and explain?' : 'Ask any topic to study…'}
              rows={1}
              maxLength={MAX_INPUT}
              aria-label="Message"
              autoFocus
            />
            {busy
              ? <button type="button" className="send stop" aria-label="Stop generating" onClick={() => abortRef.current?.abort()}>■</button>
              : <button type="submit" className="send" aria-label="Send message" disabled={!input.trim() && !hasAttach}>➤</button>}
          </div>
          <p className="hint">Enter to send · Shift+Enter for a new line · AI can make mistakes, so check important information.</p>
        </form>
      </main>

      {settingsOpen && (
        <div className="modal-bg" onClick={() => setSettingsOpen(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="settings-title" onClick={e => e.stopPropagation()}>
            <h2 id="settings-title">Settings</h2>
            <label className="row">Theme
              <select value={theme} onChange={e => setTheme(e.target.value as Theme)}>
                <option value="system">System</option><option value="dark">Dark</option><option value="light">Light</option>
              </select>
            </label>
            {speechSupported && (
              <label className="row">Voice
                <select value={voiceName} onChange={e => setVoiceName(e.target.value)} data-count={voiceCount}>
                  <option value="">Auto (male voice if available)</option>
                  {voicesFor(langCode).map(v => <option key={v.name} value={v.name}>{v.name} ({v.lang})</option>)}
                </select>
              </label>
            )}
            {speechSupported && (
              <label className="row">Live Tutor reads aloud
                <input type="checkbox" checked={tutorVoice} onChange={e => setTutorVoice(e.target.checked)} />
              </label>
            )}
            <div className="privacy">
              <h3>Privacy</h3>
              {user
                ? <p>Your chats are saved in your own private account storage on ARCAX's server (Cloudflare), so you see them on any device after logging in. Nobody else can see them without your username and password. Pictures are not saved. Your password is stored only as a salted hash.</p>
                : <p>In this preview your conversations are saved only in this browser (localStorage).</p>}
              <p>To generate replies, your messages in the current chat are sent to an AI provider to generate replies (Groq, with Cloudflare Workers AI as backup, on the ARCAX website; Claude in the claude.ai preview). Don't share passwords or sensitive personal data.</p>
            </div>
            <div className="row">
              <button className="danger" onClick={() => setAsk({ text: 'Delete ALL your conversations? This cannot be undone.', yes: () => { abortRef.current?.abort(); setConvs([]); setActiveId(null) } })}>Delete all conversations</button>
              {user && <button className="danger" onClick={() => setAsk({ text: `Delete the account "${user}" and all its chats forever?`, label: 'Delete account', yes: deleteAccount })}>Delete account</button>}
              <button className="primary" onClick={() => setSettingsOpen(false)}>Done</button>
            </div>
          </div>
        </div>
      )}

      {ask && (
        <div className="modal-bg" onClick={() => setAsk(null)} onKeyDown={e => e.key === 'Escape' && setAsk(null)}>
          <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="ask-title" onClick={e => e.stopPropagation()}>
            <h2 id="ask-title">{ask.text}</h2>
            <div className="row">
              <button className="ghost" autoFocus onClick={() => setAsk(null)}>Cancel</button>
              <button className="danger" onClick={() => { ask.yes(); setAsk(null) }}>{ask.label ?? 'Delete'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
