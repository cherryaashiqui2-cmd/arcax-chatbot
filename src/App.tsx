import { lazy, Suspense, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { CopyButton, Markdown } from './Markdown'
import type { Me } from './main'
import type { Profile } from '../shared/profile'
import { Company, RecoveryCode } from './Login'
import { ReviewPage } from './Review'
import { Home, ProfileCard, ProfileForm, ProgressPage, ToolForm, ToolGrid } from './Pages'
import Robot, { type RobotState } from './Robot'
import { guessScene, lastScene, type Scene } from './scene'
import { PHRASES, REACTION_EMOJI, REACTIONS, useClassroom, type ClassServer } from './classroom'

const World = lazy(() => import('./World')) // three.js world: loads only in the Live Tutor
import { isStudent, TOOLS, type Tool } from './tools'
import { ChatActions } from './Widgets'
import { LANGUAGES } from '../shared/chat-core'
import { ACCEPT, addFiles } from './attachments'
import { FriendsPanel, useFriends } from './Friends'
import { loadNeural, neuralStatus, neuralSupported, onNeural } from './neural'
import { VOICES, voiceKey } from './voices.ts'
import { liveReader, onSentence, speak, speechSupported, stopSpeaking, voiceGender, voicesFor, voiceSettings } from './speech'
import { api, applyTheme, newId, streamChat, titleFrom, useConversations, usePersisted, type Attachments, type Conversation, type Message, type Mode, type Theme } from './store'

const MAX_INPUT = 8000
type Page = 'tools' | 'progress' | 'review' | 'profile' | null
// Voice typing: Chrome/Edge/Safari (prefixed); Firefox has none, so the mic button is hidden there.
type Recognition = { lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null }
const SpeechRec = (window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }).SpeechRecognition
  ?? (window as unknown as { webkitSpeechRecognition?: new () => Recognition }).webkitSpeechRecognition
const WORLD_SUGGESTIONS = ['Take me to ancient Egypt', 'Show me space and the Moon', 'Go inside the human heart', 'Fly me to the year 2100']
const TUTOR_SUGGESTIONS = ['How does the heart pump blood?', 'Draw me the water cycle', 'Teach me fractions', 'How do plants make food?']

/** What the robot says in its bubble when it isn't reading a sentence aloud. */
const SAYS: Partial<Record<RobotState, string>> = {
  thinking: 'Hmm, let me think… 🤔', drawing: 'Let me draw this on the board… ✏️', listening: "I'm listening… 👂",
  celebrate: 'Yay, you got it! 🎉', oops: "Oops! That's okay, let's see why… 💡",
}

export default function App({ me, onLogout }: { me: Me; onLogout: () => void }) {
  const user = me.username || null // null only in the claude.ai preview (no server)
  const [profile, setProfile] = useState<Profile | null>(me.profile)
  const [hasRecovery, setHasRecovery] = useState(me.hasRecovery)
  const [newCode, setNewCode] = useState<string | null>(null)
  const { convs, setConvs, loaded, saveError, local, setLocal } = useConversations(user)
  // Each account keeps its own settings on this device (language, voice, theme).
  const k = user ? `arcax.${user}.` : 'arcax.'
  const [theme, setTheme] = usePersisted<Theme>(k + 'theme', 'system')
  const [language, setLanguage] = usePersisted(k + 'language', 'Auto')
  const [voiceName, setVoiceName] = usePersisted(k + 'childVoice', '') // new key: drops male voices picked before
  const [tutorVoice, setTutorVoice] = usePersisted(k + 'tutorVoice', true) // Live Tutor reads aloud while it draws
  const [expressive, setExpressive] = usePersisted(k + 'expressive', true)
  const [voiceRate, setVoiceRate] = usePersisted(k + 'voiceRate', 1)
  const [naturalVoice, setNaturalVoice] = usePersisted(k + 'naturalVoice', true)
  const [, setVoiceTick] = useState(0)
  useEffect(() => onNeural(() => setVoiceTick(t => t + 1)), [])
  Object.assign(voiceSettings, { expressive, rate: voiceRate, neural: naturalVoice }) // read by speech.ts when it speaks
  const [onboarded, setOnboarded] = usePersisted(k + 'onboarded', false)
  const [page, setPage] = useState<Page>(null)
  const [editing, setEditing] = useState(false) // profile form open on the profile page
  const [tool, setTool] = useState<{ tool: Tool; preset?: Record<string, string> } | null>(null)
  const [caption, setCaption] = useState<string | null>(null) // sentence being spoken (robot's speech bubble)
  const [listening, setListening] = useState(false)
  const [reaction, setReaction] = useState<RobotState | null>(null) // short robot reaction to a quiz answer
  const [atBoard, setAtBoard] = useState(false) // the robot is drawing a diagram on a board in the lesson
  const [subtitles, setSubtitles] = usePersisted(k + 'subtitles', false) // 3D World is voice only; subtitles are optional
  const [classServer, setClassServer] = usePersisted<ClassServer>(k + 'classServer', 'auto') // live classroom: India or Western server
  const [hand, setHand] = useState(false)
  const [phrasesOpen, setPhrasesOpen] = useState(false)
  const [trip, setTrip] = useState<{ scene: Scene; id: number } | null>(null) // latest travel started by a fresh tutor reply
  useEffect(() => {
    const on = (e: Event) => setTrip(t => ({ scene: (e as CustomEvent<Scene>).detail, id: (t?.id ?? 0) + 1 }))
    window.addEventListener('xplnr-scene', on)
    return () => window.removeEventListener('xplnr-scene', on)
  }, [])
  useEffect(() => {
    const on = (e: Event) => setAtBoard((e as CustomEvent<boolean>).detail)
    window.addEventListener('xplnr-drawing', on)
    return () => window.removeEventListener('xplnr-drawing', on)
  }, [])
  useEffect(() => {
    let t = 0
    const on = (e: Event) => { setReaction((e as CustomEvent<RobotState>).detail); clearTimeout(t); t = window.setTimeout(() => setReaction(null), 2600) }
    window.addEventListener('xplnr-react', on)
    return () => { window.removeEventListener('xplnr-react', on); clearTimeout(t) }
  }, [])
  const recRef = useRef<Recognition | null>(null)
  const micSent = useRef(false), handsFree = useRef(false)
  const micRef = useRef<(auto?: boolean) => void>(() => {})
  const [speaking, setSpeaking] = useState<string | null>(null) // `${conversationId}:${messageIndex}`
  const [voiceCount, setVoiceCount] = useState(0) // voices load asynchronously; re-render the Settings list when they arrive
  const [activeId, setActiveId] = useState<string | null>(null)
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
  const tripChat = useRef(activeId)
  useEffect(() => { if (tripChat.current !== activeId) { tripChat.current = activeId; if (trip && !busy) setTrip(null) } }, [activeId]) // eslint-disable-line react-hooks/exhaustive-deps
  const langCode = LANGUAGES.find(l => l.name === language)?.code ?? ''
  const voiceLang = langCode || 'en', voiceStatus = neuralStatus(voiceLang) // null: no natural voice for this language
  useEffect(() => { if (((mode === 'tutor' && tutorVoice) || mode === 'world') && naturalVoice) loadNeural(voiceLang) }, [mode, tutorVoice, naturalVoice, voiceLang]) // get the voice ready before the first lesson

  useEffect(() => onSentence(setCaption), [])

  function saveProfile(p: Profile) {
    setProfile(p); setEditing(false); setOnboarded(true)
    if (p.language) setLanguage(p.language)
  }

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
    applyTheme(theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches))
    // An explicit Light/Dark choice wins over later device changes; "Match my device" keeps following them.
    if (theme === 'system') delete document.documentElement.dataset.locked
    else document.documentElement.dataset.locked = '1'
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

  async function run(id: string, history: Message[], convMode: Mode) {
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setFresh(f => new Set(f).add(`${id}:${history.length}`))
    setStream({ id, text: '' })
    const key = `${id}:${history.length}`
    const reader = ((convMode === 'tutor' && tutorVoice) || convMode === 'world') && speechSupported // the 3D World always talks
      ? { ...liveReader(langCode, voiceName, () => {
        setSpeaking(s => (s === key ? null : s))
        if (convMode === 'world' && handsFree.current && !abortRef.current) setTimeout(() => micRef.current(true), 350) // listen for the answer, like a real conversation
      }), id }
      : null
    readerRef.current = reader
    if (reader) {
      stopSpeaking()
      speechSynthesis.speak(new SpeechSynthesisUtterance('')) // unlocks speech on iOS: it must start inside the tap
    }
    let partial = ''
    let reply: Message
    // 3D World: if the AI starts talking without its scene block, travel to where the student asked to go
    let guessed: Scene | null | undefined = convMode === 'world' ? undefined : null
    const question = history.at(-1)?.content ?? ''
    try {
      reply = {
        role: 'assistant',
        content: await streamChat(history, t => {
          partial = t
          const head = t.trimStart(), close = head.startsWith('```') ? head.indexOf('```', 3) : -2
          // decide once the reply's start is known: plain text, or a finished first block that is not a valid scene
          if (guessed === undefined && head.length > 12 && close !== -1) {
            const g = close > 0 && lastScene([head.slice(0, close + 3)]) ? null : guessScene(question)
            guessed = g && g.env !== lastScene(history.map(m => m.content))?.env ? g : null // no trip to where we already are
            if (guessed) window.dispatchEvent(new CustomEvent('xplnr-scene', { detail: guessed }))
          }
          setStream({ id, text: t })
          if (reader?.feed(t)) setSpeaking(key)
        }, ctrl.signal, language, convMode),
      }
    } catch (e) {
      reply = ctrl.signal.aborted
        ? { role: 'assistant', content: partial || '_Stopped._' }
        : { role: 'assistant', content: e instanceof TypeError ? 'Network error: could not reach the server. Check your connection and try again.' : (e as Error).message, error: true }
    }
    const guess = guessed as Scene | null | undefined // set inside the stream callback (TypeScript can't see that)
    if (guess && !reply.error) // saved with the reply, so reopening the chat restores the world
      reply.content = '```scene\n' + JSON.stringify({ env: guess.env, travel: guess.travel, to: guess.to, label: guess.label, guessed: true }) + '\n```\n\n' + reply.content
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

  /** Sends a message; with `opts.mode` it starts a new conversation in that mode (tools, recommendations). */
  function send(text: string, opts?: { mode: Mode; title?: string }) {
    text = text.trim() || (attach.images?.length ? 'Explain this picture.' : attach.files?.length ? 'Explain this file.' : '')
    if (!text || busy || attachNote === 'Reading…') return
    handsFree.current = micSent.current; micSent.current = false // spoken questions get a hands-free conversation in the 3D World
    const msg: Message = { role: 'user', content: text.slice(0, MAX_INPUT), ...attach, imageCount: attach.images?.length }
    setAttach({}); setAttachNote(null)
    const convMode = opts?.mode ?? mode
    const current = opts ? null : active
    let id = current?.id
    if (!id) {
      id = newId()
      setConvs(cs => [{ id: id!, title: titleFrom(opts?.title ?? text), messages: [], updatedAt: Date.now(), mode: convMode }, ...cs])
      setActiveId(id)
    }
    setPage(null); setSidebarOpen(false)
    const history = [...(current?.messages ?? []).filter(m => !m.error), msg]
    update(id, c => ({ ...c, messages: history, updatedAt: Date.now() }))
    setInput('')
    void run(id, history, convMode)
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
    void run(active.id, active.messages.filter(m => !m.error), mode)
  }

  function newChat(m: Mode = 'chat') {
    abortRef.current?.abort()
    setNewMode(m)
    setActiveId(null)
    setPage(null)
    setSidebarOpen(false)
    inputRef.current?.focus()
  }

  function openPage(p: Page) { setPage(p); setActiveId(null); setSidebarOpen(false); setEditing(false) }

  function startTool(t: Tool, v: Record<string, string>) {
    setTool(null)
    send(t.prompt(v, profile), { mode: t.mode ?? 'chat', title: `${t.icon} ${t.title}: ${Object.values(v)[0] ?? ''}` })
  }
  const practice = (subject: string, topic: string) => startTool(TOOLS.find(t => t.id === 'mcq')!, { subject, chapter: topic, count: '5', difficulty: 'Mixed' })

  async function newRecovery() {
    const r = await api('/api/recovery', { method: 'POST' }).catch(() => null)
    if (r?.ok) { setNewCode((await r.json()).recovery); setHasRecovery(true); setSettingsOpen(false) }
  }

  async function clearProfile() {
    const r = await api('/api/profile', { method: 'DELETE' }).catch(() => null)
    if (r?.ok) setProfile(null)
  }

  /** Voice typing into the message box; in the Live Tutor the answer is sent when you stop talking. */
  micRef.current = toggleMic
  function toggleMic(auto = false) {
    if (listening || (auto && recRef.current)) { if (!auto) recRef.current?.stop(); return }
    if (!SpeechRec) return
    stopSpeaking()
    const rec = new SpeechRec()
    rec.lang = langCode || LANGUAGES.find(l => l.name === profile?.language)?.code || navigator.language
    rec.interimResults = true
    rec.continuous = false
    const before = input ? input.trimEnd() + ' ' : ''
    let heard = ''
    rec.onresult = e => {
      heard = Array.from(e.results, r => r[0].transcript).join('')
      setInput(before + heard)
    }
    rec.onerror = e => !auto && setAttachNote(e.error === 'not-allowed' ? 'Microphone access was blocked. Allow it in your browser settings.' : e.error === 'no-speech' ? null : `Voice input error: ${e.error}`)
    rec.onend = () => {
      setListening(false); recRef.current = null
      if (mode !== 'chat' && heard.trim()) { micSent.current = true; send(before + heard) }
    }
    recRef.current = rec
    setListening(true)
    try { rec.start() } catch { setListening(false); recRef.current = null } // auto-listen can be refused without a tap (some browsers)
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
  const student = isStudent(profile?.category)
  // inside an unfinished ``` block of the streaming reply = the tutor is drawing on the board
  const drawing = busy && mode === 'tutor' && ((stream?.text ?? '').match(/```/g)?.length ?? 0) % 2 === 1
  const robotState: RobotState = reaction ?? (listening ? 'listening' : busy && !stream?.text ? 'thinking' : drawing ? 'drawing'
    : speaking || (busy && mode !== 'chat') ? 'talking' : 'idle')
  const showHome = !page && !active && mode === 'chat' && !busy
  const inWorld = mode === 'world' && !page
  // no device voice for the chosen language (e.g. Telugu on some laptops): show the words instead of silence (decided once voices have loaded)
  const noVoice = !!langCode && speechSupported && voiceCount > 0 && voicesFor(langCode).length === 0 && !(naturalVoice && voiceStatus?.state === 'ready')
  const voiceOnly = inWorld && speechSupported && !subtitles && !noVoice // the guide is heard, not read
  // older chats saved without a scene: the place the student asked for
  const worldScene = trip?.scene ?? lastScene(messages.map(m => m.content)) ?? (inWorld ? messages.filter(m => m.role === 'user').map(m => guessScene(m.content)).findLast(Boolean) ?? null : null)
  const inClass = inWorld && !!user && (worldScene?.env ?? 'classroom') === 'classroom' // classmates meet in the 3D classroom
  const klass = useClassroom(inClass, classServer)
  const friends = useFriends(inWorld && !!user) // requests, invites and messages arrive while in the 3D World
  const [friendsOpen, setFriendsOpen] = useState(false)
  useEffect(() => { if (!inClass) setHand(false) }, [inClass])
  const raiseHand = () => { klass.send({ t: 'state', s: hand ? 'idle' : 'hand' }); setHand(!hand) }
  const nav: { id: string; icon: string; label: string; on: boolean; go: () => void }[] = [
    { id: 'home', icon: '🏠', label: 'Home', on: showHome, go: () => newChat() },
    { id: 'tutor', icon: '✏️', label: 'Tutor', on: !page && mode === 'tutor', go: () => newChat('tutor') },
    { id: 'world', icon: '🌍', label: '3D World', on: inWorld, go: () => newChat('world') },
    { id: 'tools', icon: student ? '📚' : '💼', label: student ? 'Learn' : 'Tools', on: page === 'tools', go: () => openPage('tools') },
    { id: 'progress', icon: '📈', label: 'Progress', on: page === 'progress', go: () => openPage('progress') },
    { id: 'review', icon: '🔁', label: 'Review', on: page === 'review', go: () => openPage('review') },
    { id: 'profile', icon: '👤', label: 'You', on: page === 'profile', go: () => openPage('profile') },
  ]
  const title = page === 'tools' ? (student ? 'Learning Centre' : 'Work tools') : page === 'progress' ? 'My Progress' : page === 'review' ? 'Review' : page === 'profile' ? 'My Profile'
    : active?.title ?? (mode === 'tutor' ? '✏️ Live Tutor' : mode === 'world' ? '🌍 3D World' : 'Home')

  return (
    <ChatActions.Provider value={{ send, busy }}>
    <div className="app">
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`} aria-label="Menu and conversation history">
        <div className="brand"><img src="/favicon.svg" alt="" className="logo" /> XPLNR <b>AI</b></div>
        <button className="primary wide" onClick={() => newChat(mode !== 'chat' && !page ? mode : 'chat')}>＋ New chat</button>
        <nav className="side-nav" aria-label="Main">
          {nav.map(n => <button key={n.id} className={`nav-btn ${n.id === 'tutor' ? 'tutor-btn' : ''} ${n.on ? 'on' : ''}`} aria-current={n.on ? 'page' : undefined} onClick={n.go}>
            <span aria-hidden>{n.icon}</span> {n.id === 'tools' ? (student ? 'Learning Centre' : 'Work tools') : n.id === 'profile' ? 'My Profile' : n.id === 'tutor' ? 'Live Tutor' : n.label}</button>)}
        </nav>
        <p className="side-label">Chats</p>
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
                  <button className="conv-title" onClick={() => { setActiveId(c.id); setSidebarOpen(false) }} title={c.title}>{c.mode === 'tutor' ? '✏️ ' : c.mode === 'world' ? '🌍 ' : ''}{c.title}</button>
                  <span className="conv-actions">
                    <button className="icon" aria-label={`Rename ${c.title}`} title="Rename" onClick={() => setRenaming(c.id)}>✎</button>
                    <button className="icon" aria-label={`Delete ${c.title}`} title="Delete" onClick={() => remove(c.id)}>🗑</button>
                  </span>
                </>
              )}
            </div>
          ))}
        </nav>
        {user && <div className="me">👤 <b>{profile?.name ?? user}</b> <button className="ghost small" onClick={logout}>Log out</button></div>}
        <button className="ghost wide" onClick={() => setSettingsOpen(true)}>⚙ Settings</button>
        <Company />
      </aside>
      {sidebarOpen && <div className="scrim" onClick={() => setSidebarOpen(false)} />}

      <main className={`main ${inWorld ? 'in-world' : ''}`}>
        {inWorld && (
          <Suspense fallback={null}>
            <World className="world-bg" env={worldScene?.env ?? 'classroom'} robotState={atBoard ? 'drawing' : robotState}
              trip={trip && trip.scene.travel !== 'none' ? { kind: trip.scene.travel, to: trip.scene.to, label: trip.scene.label, forward: trip.scene.forward } : null}
              tripId={trip?.id ?? 0} classmates={inClass ? klass.members : undefined} bubbles={klass.bubbles.filter(b => b.id !== 'me')} gender={profile?.gender} />
          </Suspense>
        )}
        <header className="topbar">
          <button className="icon menu" aria-label="Open conversation history" onClick={() => setSidebarOpen(true)}>☰</button>
          <h1 className="title">{title}</h1>
          <select className="lang" value={language} onChange={e => setLanguage(e.target.value)} aria-label="Reply language" title="Reply language">
            {LANGUAGES.map(l => <option key={l.name} value={l.name}>{l.name === 'Auto' ? '🌐 Auto language' : l.name}</option>)}
          </select>
          <button className="icon" aria-label="New chat" title="New chat" onClick={() => newChat(mode)}>＋</button>
        </header>
        {inClass && (
          <div className="class-bar" role="toolbar" aria-label="Classroom">
            <span className="class-who" title={klass.members.map(m => m.name).join(', ')}>
              {klass.status === 'in' ? `👥 ${klass.members.length} classmate${klass.members.length === 1 ? '' : 's'} online` : klass.status === 'error' ? '⚠️ Can\'t reach the class right now' : '⏳ Joining class…'}
              {klass.joined && <>{' · '}{klass.joined === 'india' ? '🇮🇳 India server' : '🌍 Western server'}</>}</span>
            <button className={`ghost small ${hand ? 'on' : ''}`} aria-pressed={hand} onClick={raiseHand}>✋ {hand ? 'Hand up' : 'Raise hand'}</button>
            {REACTIONS.map(r => <button key={r} className="ghost small emoji" aria-label={`React ${REACTION_EMOJI[r]}`} onClick={() => klass.send({ t: 'say', k: r })}>{REACTION_EMOJI[r]}</button>)}
            <button className="ghost small" aria-expanded={phrasesOpen} onClick={() => setPhrasesOpen(!phrasesOpen)}>💬 Say…</button>
            <button className="ghost small" onClick={() => setFriendsOpen(true)}>👥 Friends{friends.pending > 0 && <span className="badge" aria-label={`${friends.pending} new`}>{friends.pending}</span>}</button>
          </div>
        )}
        {inWorld && user && friendsOpen && <FriendsPanel me={user} classmates={inClass ? klass.members.map(m => m.name) : []} server={inClass ? klass.joined : null}
          friends={friends} onClose={() => setFriendsOpen(false)} onJoin={s => { setClassServer(s); if (!inClass) newChat('world') }} />}
        {inClass && phrasesOpen && <div className="phrase-menu">{PHRASES.map(([key, text]) =>
          <button key={key} className="chip" onClick={() => { klass.send({ t: 'say', k: key }); setPhrasesOpen(false) }}>{text}</button>)}</div>}
        {(saveError || !loaded) && <div className={`banner ${saveError ? 'bad' : ''}`} role="status">{saveError ?? 'Loading your chats…'}</div>}

        <div className={`scroll ${mode === 'tutor' && !page ? 'tutor-space' : ''}`} ref={scrollRef}>
          {page === 'tools' ? (
            <div className="page"><h2>{student ? '📚 Learning Centre' : '💼 Work tools'}</h2>
              <p className="muted">{student ? `Everything is tailored to ${[profile?.grade, profile?.board].filter(Boolean).join(', ') || 'your level'}: pick a tool and fill in the chapter.` : 'Pick a tool, fill in a few details and get a ready-to-use result.'}</p>
              <ToolGrid category={profile?.category} onPick={t => setTool({ tool: t })} />
              <h3 className="sec">{student ? '💼 Work tools' : '📚 Study tools'}</h3>
              <p className="muted">Also available:</p>
              <ToolGrid category={student ? 'employed' : 'student'} onPick={t => setTool({ tool: t })} />
            </div>
          ) : page === 'progress' ? <ProgressPage onPractice={practice} onReview={() => openPage('review')} />
          : page === 'review' ? <ReviewPage />
          : page === 'profile' ? (
            <div className="page">
              {editing || !profile ? <div className="card"><ProfileForm initial={profile} onSaved={saveProfile} onCancel={profile ? () => setEditing(false) : undefined} /></div>
                : <ProfileCard profile={profile} onEdit={() => setEditing(true)} />}
              {profile && !editing && <button className="ghost danger-text" onClick={() => setAsk({ text: 'Clear your saved profile? XPLNR will stop personalising answers until you add it again.', label: 'Clear profile', yes: () => void clearProfile() })}>🗑 Clear saved information</button>}
              <div className="card"><h3>🔒 Your data</h3>
                <p className="muted">Your profile, chats and quiz scores are stored privately in your own account storage. They are sent to the AI only to personalise your answers. Pictures are not saved.</p>
                <div className="row"><button className="ghost" onClick={() => setSettingsOpen(true)}>⚙ Settings & privacy</button>
                  <button className="ghost" onClick={() => void newRecovery()}>🔑 New recovery code</button></div></div>
            </div>
          ) : messages.length === 0 && !busy ? (
            mode === 'world' ? (
            <div className="empty world-empty">
              <div className="board tutor-hello animate">
                <div className="b-title">Hi{profile?.name ? ` ${profile.name}` : ''}! Let's explore 🌍</div>
                <div className="b-line">Tap 🎙️ and <mark className="hl">talk to me</mark>:</div>
                <div className="b-line">I'll take you there and tell you all about it!</div>
              </div>
              <div className="suggestions">
                {WORLD_SUGGESTIONS.map(q => <button key={q} className="chip" onClick={() => send(q)}>{q}</button>)}
              </div>
            </div>
            ) : mode === 'tutor' ? (
            <div className="empty tutor-empty">
              <Robot state="happy" size={150} />
              <div className="board tutor-hello animate">
                <div className="b-title">Hi{profile?.name ? ` ${profile.name}` : ''}! I'm your Live Tutor ✏️</div>
                <div className="b-line">I teach <mark className="hl">one idea</mark> at a time,</div>
                <div className="b-line">draw it, talk it out → then quiz you!</div>
              </div>
              <div className="row center">
                <button className="cta" onClick={() => setTool({ tool: TOOLS.find(t => t.id === 'learn')! })}>📖 Learn a chapter</button>
                <button className="ghost" onClick={() => fileRef.current?.click()}>📷 Photo of a question</button>
              </div>
              <div className="suggestions">
                {TUTOR_SUGGESTIONS.map(q => <button key={q} className="chip" onClick={() => send(q)}>{q}</button>)}
              </div>
            </div>
            ) : (
              <Home profile={profile} convs={convs} hasRecovery={!user || hasRecovery} onTool={(t, preset) => setTool({ tool: t, preset })}
                onAsk={q => (q ? send(q) : inputRef.current?.focus())} onTutor={() => newChat('tutor')} onOpen={id => { setActiveId(id); setPage(null) }}
                onEditProfile={() => { openPage('profile'); setEditing(true) }} onRecovery={() => void newRecovery()} onPractice={practice} />
            )
          ) : (
            <>
            {mode === 'tutor' && (
              <div className={`robot-dock ${atBoard ? 'at-board' : ''}`} aria-live="polite" data-mood={atBoard ? 'drawing' : robotState}>
                <Robot state={robotState} size={112} />
                <div className={`bubble-say ${caption || atBoard || SAYS[robotState] ? 'show' : ''}`}>
                  {(robotState === 'celebrate' || robotState === 'oops' ? SAYS[robotState] : caption) || (atBoard ? 'Watch the board, I\'m drawing it for you… ✏️' : SAYS[robotState]) || ''}
                </div>
              </div>
            )}
            {inWorld && (
              <div className="world-talk">
                {voiceOnly && <p className="world-caption" aria-live="polite">{caption ? <span className="sr-only">{caption}</span> : null}
                  <span aria-hidden>{busy && !stream?.text ? '🤔 Thinking…' : caption || speaking ? '🔊 Speaking…' : listening ? '🎙️ Listening…' : '🎙️ Tap the mic to talk'}</span></p>}
                {noVoice ? <p className="world-caption small">No {language} voice on this device, so here is the text. Add one in your phone's Text-to-speech settings.</p>
                  : <button className="ghost small" onClick={() => setSubtitles(!subtitles)} aria-pressed={subtitles}>{subtitles ? 'Hide text' : 'CC Show text'}</button>}
              </div>
            )}
            <div className={`thread ${voiceOnly ? 'voice-only' : ''}`} aria-live={voiceOnly ? 'off' : 'polite'}>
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
                      {m.streaming && !m.content ? <div className="typing" aria-label="XPLNR AI is thinking"><i /><i /><i /></div>
                        : m.error ? <p role="alert">⚠ {m.content}</p>
                        : <Markdown text={m.content} tutor={mode === 'tutor'} animate={fresh.has(`${active?.id}:${i}`)} live={!!m.streaming} />}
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
            </>
          )}
        </div>

        {!page && <form className="composer" onSubmit={e => { e.preventDefault(); send(input) }}>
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
            {SpeechRec && <button type="button" className={`mic ${listening ? 'on' : ''}`} aria-label={listening ? 'Stop voice typing' : 'Speak your message'}
              title={listening ? 'Listening… tap to stop' : 'Speak'} aria-pressed={listening} onClick={() => toggleMic()}>{listening ? '⏺' : '🎙️'}</button>}
            <textarea
              ref={inputRef}
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={onKey}
              placeholder={listening ? 'Listening…' : lastError ? 'Retry above or send a new message…' : mode === 'tutor' ? 'Ask, answer, or tap 🎙️ to talk' : mode === 'world' ? 'Tap 🎙️ and talk, or type here' : student ? 'Ask anything to learn…' : 'Ask anything: write, plan, research…'}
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
        </form>}
        <nav className="tabbar" aria-label="Main">
          {nav.filter(n => n.id !== 'review').map(n => <button key={n.id} className={n.on ? 'on' : ''} aria-current={n.on ? 'page' : undefined} onClick={n.go}><span aria-hidden>{n.icon}</span>{n.label}</button>)}
        </nav>
      </main>

      {!onboarded && !profile && user && loaded && (
        <div className="modal-bg onboard"><div className="modal wide-modal" role="dialog" aria-modal="true" aria-label="Set up your profile">
          <ProfileForm initial={null} welcome onSaved={saveProfile} onCancel={() => setOnboarded(true)} />
        </div></div>
      )}

      {tool && <ToolForm tool={tool.tool} preset={tool.preset} onClose={() => setTool(null)} onStart={v => startTool(tool.tool, v)} />}

      {newCode && <div className="modal-bg"><RecoveryCode code={newCode} onDone={() => setNewCode(null)} /></div>}

      {settingsOpen && (
        <div className="modal-bg" onClick={() => setSettingsOpen(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="settings-title" onClick={e => e.stopPropagation()}>
            <h2 id="settings-title">Settings</h2>
            <label className="row">Theme
              <select value={theme} onChange={e => setTheme(e.target.value as Theme)}>
                <option value="system">Match my device</option><option value="dark">Dark</option><option value="light">Light</option>
              </select>
            </label>
            <label className="row">3D World class server
              <select value={classServer} onChange={e => setClassServer(e.target.value as ClassServer)}>
                <option value="auto">Nearest (automatic)</option><option value="india">🇮🇳 India</option><option value="west">🌍 Western</option>
              </select>
            </label>
            {speechSupported && <fieldset className="voice-set"><legend>🔊 Voice</legend>
              <label className="row">Voice
                <select value={voiceName} onChange={e => setVoiceName(e.target.value)} data-count={voiceCount}>
                  <option value="">Auto (sweet child voice)</option>
                  {voicesFor(langCode).filter(v => voiceGender(v) !== 'male').map(v => <option key={v.name} value={v.name}>{v.name} ({v.lang})</option>)}
                </select>
              </label>
              <label className="row">Speed
                <select value={String(voiceRate)} onChange={e => setVoiceRate(Number(e.target.value))}>
                  <option value="0.85">Slow</option><option value="1">Normal</option><option value="1.15">Fast</option>
                </select>
              </label>
              <label className="row">Natural XPLNR voice
                <input type="checkbox" checked={naturalVoice} onChange={e => { setNaturalVoice(e.target.checked); if (e.target.checked) loadNeural(voiceLang) }} />
              </label>
              {naturalVoice && <p className="muted small" role="status">{!neuralSupported ? 'This browser can’t run the natural voice, so the device voice is used.'
                : !voiceStatus ? `No natural voice for ${language} yet, so the device voice is used.` : {
                off: `Downloads about ${VOICES[voiceKey(voiceLang)!].mb} MB the first time it speaks, then works from your device. Your text never leaves your device for this.`,
                loading: `Getting my voice ready… ${voiceStatus.percent}% (one-time download). Using the device voice meanwhile.`,
                ready: '✓ Natural voice ready.', slow: 'This device makes the natural voice too slowly, so the device voice is used to keep talking without pauses.', failed: "Couldn't load the natural voice on this device, so the device voice is used.",
              }[voiceStatus.state]}</p>}
              <label className="row">Expressive (emotions)
                <input type="checkbox" checked={expressive} onChange={e => setExpressive(e.target.checked)} />
              </label>
              <label className="row">Live Tutor reads aloud
                <input type="checkbox" checked={tutorVoice} onChange={e => setTutorVoice(e.target.checked)} />
              </label>
              <button type="button" className="ghost small" onClick={() => speak('Hi! I am your XPLNR tutor. Great question! Shall we learn something amazing today?', langCode, voiceName, () => {})}>▶ Test voice</button>
            </fieldset>}
            {user && <div className="row"><span>Password recovery</span><button className="ghost small" onClick={() => void newRecovery()}>{hasRecovery ? 'Make a new recovery code' : 'Create recovery code'}</button></div>}
            <div className="privacy">
              <h3>Privacy</h3>
              {user
                ? <p>Your chats are saved in your own private account storage on XPLNR's server (Cloudflare), so you see them on any device after logging in. Nobody else can see them without your username and password. Pictures are not saved. Your password is stored only as a salted hash.</p>
                : <p>In this preview your conversations are saved only in this browser (localStorage).</p>}
              <p>To generate replies, your messages in the current chat are sent to an AI provider to generate replies (Groq, with Cloudflare Workers AI as backup, on the XPLNR website; Claude in the claude.ai preview). Don't share passwords or sensitive personal data.</p>
            </div>
            <div className="row">
              <button className="danger" onClick={() => setAsk({ text: 'Delete ALL your conversations? This cannot be undone.', yes: () => { abortRef.current?.abort(); setConvs([]); setActiveId(null) } })}>Delete all conversations</button>
              {user && <button className="danger" onClick={() => setAsk({ text: `Delete the account "${user}" and all its chats, profile and progress forever?`, label: 'Delete account', yes: deleteAccount })}>Delete account</button>}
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
    </ChatActions.Provider>
  )
}
