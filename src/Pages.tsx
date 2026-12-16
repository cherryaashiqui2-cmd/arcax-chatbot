import { useEffect, useState, type FormEvent } from 'react'
import { LANGUAGES } from '../shared/chat-core'
import { CATEGORIES, GENDERS, STYLES, type Category, type Profile } from '../shared/profile'
import Robot from './Robot'
import { api, type Conversation } from './store'
import { isStudent, toolsFor, TOOLS, type Tool } from './tools'

const GRADES = ['Class 1', 'Class 2', 'Class 3', 'Class 4', 'Class 5', 'Class 6', 'Class 7', 'Class 8', 'Class 9', 'Class 10', 'Class 11', 'Class 12',
  'Undergraduate', 'Postgraduate', 'Competitive exam prep', 'Other']
const BOARDS = ['CBSE', 'ICSE / ISC', 'State board', 'IB', 'Cambridge (IGCSE / A-level)', 'NIOS', 'University', 'Other']
const WORK_LABEL: Partial<Record<Category, [string, string]>> = {
  employed: ['Job title / role', 'e.g. Marketing manager'],
  business: ['What does your business do?', 'e.g. Bakery with 2 shops'],
  freelancer: ['What do you do?', 'e.g. Graphic designer'],
  other: ['What do you do? (optional)', 'e.g. Retired teacher, homemaker'],
}
const catLabel = (c?: Category) => CATEGORIES.find(x => x.id === c)

/** Onboarding and editing: the same form. */
export function ProfileForm({ initial, onSaved, onCancel, welcome }: {
  initial: Profile | null; onSaved: (p: Profile) => void; onCancel?: () => void; welcome?: boolean
}) {
  const [p, setP] = useState<Partial<Profile>>(initial ?? { style: 'simple' })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (k: keyof Profile) => (e: { target: { value: string } }) => setP(x => ({ ...x, [k]: e.target.value }))
  const student = p.category === 'student'

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!p.category) return setError('Please choose what describes you best.')
    setBusy(true); setError(null)
    // Only the fields for the chosen category are kept.
    const body = student ? { ...p, profession: undefined, field: undefined } : { ...p, grade: undefined, board: undefined, subjects: undefined }
    const r = await api('/api/profile', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
    setBusy(false)
    if (r?.ok) onSaved(await r.json())
    else setError((await r?.json().catch(() => null))?.error ?? 'Could not save. Check your connection.')
  }

  return (
    <form className="profile-form" onSubmit={save}>
      {welcome && <div className="pf-hero"><Robot state="happy" size={110} /><div><h2>Welcome to XPLNR AI! 👋</h2>
        <p className="muted">Tell me a little about you, so every answer fits you. You can change this anytime.</p></div></div>}
      <label>What should I call you? *<input value={p.name ?? ''} onChange={set('name')} required maxLength={40} placeholder="Your name or nickname" autoFocus={welcome} /></label>
      <fieldset><legend>I am a… *</legend>
        <div className="chips">
          {CATEGORIES.map(c => <button key={c.id} type="button" className={`chip-opt ${p.category === c.id ? 'on' : ''}`} aria-pressed={p.category === c.id}
            onClick={() => setP(x => ({ ...x, category: c.id }))}>{c.icon} {c.label}</button>)}
        </div>
      </fieldset>
      {student && <div className="grid2">
        <label>Class / grade<select value={p.grade ?? ''} onChange={set('grade')}><option value="">Choose…</option>{GRADES.map(g => <option key={g}>{g}</option>)}</select></label>
        <label>Education board<select value={p.board ?? ''} onChange={set('board')}><option value="">Choose…</option>{BOARDS.map(g => <option key={g}>{g}</option>)}</select></label>
        <label className="span2">Subjects<input value={p.subjects ?? ''} onChange={set('subjects')} maxLength={160} placeholder="e.g. Maths, Science, English" /></label>
      </div>}
      {p.category && !student && <div className="grid2">
        <label>{WORK_LABEL[p.category]![0]}<input value={p.profession ?? ''} onChange={set('profession')} maxLength={80} placeholder={WORK_LABEL[p.category]![1]} /></label>
        <label>Field / industry<input value={p.field ?? ''} onChange={set('field')} maxLength={80} placeholder="e.g. Retail, IT, Healthcare" /></label>
      </div>}
      <label>{student ? 'Your goals' : 'What do you want to achieve?'}
        <textarea value={p.goals ?? ''} onChange={set('goals')} maxLength={400} rows={2}
          placeholder={student ? 'e.g. Score 90% in boards, get better at maths' : 'e.g. Save time on emails, grow my business'} /></label>
      <div className="grid2">
        <label>Preferred language<select value={p.language ?? ''} onChange={set('language')}>
          <option value="">Same as I write</option>{LANGUAGES.filter(l => l.code).map(l => <option key={l.name}>{l.name}</option>)}</select></label>
        <label>Answer style<select value={p.style ?? ''} onChange={set('style')}>{STYLES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        <label>Gender (for your 3D character)<select value={p.gender ?? ''} onChange={set('gender')}>
          <option value="">Prefer not to say</option>{GENDERS.map(g => <option key={g.id} value={g.id}>{g.label}</option>)}</select></label>
      </div>
      <label>Anything I should always keep in mind? (optional)
        <textarea value={p.requirements ?? ''} onChange={set('requirements')} maxLength={400} rows={2} placeholder="e.g. I learn best with examples; explain in short points" /></label>
      {error && <p className="login-error" role="alert">{error}</p>}
      <p className="muted small-note">🔒 Saved privately in your account and used only to personalise your answers. Clear it anytime in My Profile.</p>
      <div className="row">
        {onCancel && <button type="button" className="ghost" onClick={onCancel}>{welcome ? 'Skip for now' : 'Cancel'}</button>}
        <button className="primary" disabled={busy}>{busy ? 'Saving…' : welcome ? "Let's go ➜" : 'Save profile'}</button>
      </div>
    </form>
  )
}

/** The "My Profile & Preferences" information box. */
export function ProfileCard({ profile, onEdit }: { profile: Profile | null; onEdit: () => void }) {
  if (!profile) return (
    <div className="card profile-card"><h3>👤 My Profile & Preferences</h3>
      <p className="muted">Tell XPLNR about you to get answers that fit your level, goals and style.</p>
      <button className="primary" onClick={onEdit}>Set up my profile</button></div>
  )
  const c = catLabel(profile.category)
  const rows: [string, string | undefined][] = [
    ['Category', c && `${c.icon} ${c.label}`], ['Class', profile.grade], ['Board', profile.board], ['Subjects', profile.subjects],
    [profile.category === 'business' ? 'Business' : 'Work', profile.profession], ['Field', profile.field], ['Goals', profile.goals],
    ['Language', profile.language], ['Style', STYLES.find(s => s.id === profile.style)?.label], ['Gender', GENDERS.find(g => g.id === profile.gender)?.label], ['Keep in mind', profile.requirements],
  ]
  return (
    <div className="card profile-card">
      <div className="row between"><h3>👤 My Profile & Preferences</h3><button className="ghost small" onClick={onEdit}>✎ Edit</button></div>
      <p className="pc-name">{profile.name}</p>
      <dl>{rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    </div>
  )
}

/** A tool's form in a dialog. */
export function ToolForm({ tool, preset, onStart, onClose }: { tool: Tool; preset?: Record<string, string>; onStart: (v: Record<string, string>) => void; onClose: () => void }) {
  const [v, setV] = useState<Record<string, string>>(() => ({ ...Object.fromEntries(tool.fields.filter(f => f.options).map(f => [f.name, f.options![0]])), ...preset }))
  return (
    <div className="modal-bg" onClick={onClose}>
      <form className="modal tool-form" role="dialog" aria-modal="true" aria-labelledby="tool-title" onClick={e => e.stopPropagation()}
        onSubmit={e => { e.preventDefault(); onStart(v) }}>
        <h2 id="tool-title">{tool.icon} {tool.title}</h2>
        <p className="muted">{tool.desc}</p>
        {tool.fields.map((f, i) => (
          <label key={f.name}>{f.label}
            {f.options ? <select value={v[f.name] ?? ''} onChange={e => setV({ ...v, [f.name]: e.target.value })}>{f.options.map(o => <option key={o}>{o}</option>)}</select>
              : f.long ? <textarea rows={4} value={v[f.name] ?? ''} required={f.required} maxLength={4000} placeholder={f.placeholder} autoFocus={i === 0} onChange={e => setV({ ...v, [f.name]: e.target.value })} />
              : <input value={v[f.name] ?? ''} required={f.required} maxLength={200} placeholder={f.placeholder} autoFocus={i === 0} onChange={e => setV({ ...v, [f.name]: e.target.value })} />}
          </label>
        ))}
        <div className="row"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary">Start ➜</button></div>
      </form>
    </div>
  )
}

export function ToolGrid({ category, onPick }: { category?: Category; onPick: (t: Tool) => void }) {
  return (
    <div className="tool-grid">
      {toolsFor(category).map(t => (
        <button key={t.id} className="tool" onClick={() => onPick(t)}>
          <span className="t-icon" aria-hidden>{t.icon}</span><b>{t.title}</b><small>{t.desc}</small>
        </button>
      ))}
    </div>
  )
}

export interface Result { subject: string; topic: string; correct: number; total: number; kind: string; at: number }

/** Totals, accuracy per subject, weak topics (<70%) and the day streak. */
export function summarize(results: Result[]) {
  const sum = (rs: Result[]) => rs.reduce((a, r) => ({ c: a.c + r.correct, t: a.t + r.total }), { c: 0, t: 0 })
  const pct = (s: { c: number; t: number }) => (s.t ? Math.round(100 * s.c / s.t) : 0)
  const group = (key: (r: Result) => string) => {
    const m = new Map<string, Result[]>()
    for (const r of results) m.set(key(r), [...(m.get(key(r)) ?? []), r])
    return [...m.values()]
  }
  const subjects = group(r => r.subject.toLowerCase()).map(rs => ({ subject: rs[0].subject, score: pct(sum(rs)), quizzes: rs.length })).sort((a, b) => b.quizzes - a.quizzes)
  const weak = group(r => `${r.subject}|${r.topic}`.toLowerCase()).map(rs => ({ ...rs[0], s: sum(rs) }))
    .filter(x => x.s.t >= 2 && pct(x.s) < 70).map(x => ({ subject: x.subject, topic: x.topic, score: pct(x.s) })).sort((a, b) => a.score - b.score)
  const days = new Set(results.map(r => new Date(r.at).toDateString()))
  let streak = 0
  const d = new Date()
  if (!days.has(d.toDateString())) d.setDate(d.getDate() - 1) // no quiz yet today: the streak can still count from yesterday
  while (days.has(d.toDateString())) { streak++; d.setDate(d.getDate() - 1) }
  return { quizzes: results.length, answered: sum(results).t, accuracy: pct(sum(results)), subjects, weak, streak }
}

export function useResults(enabled: boolean) {
  const [results, setResults] = useState<Result[] | null>(null)
  useEffect(() => {
    if (!enabled) return
    let live = true
    api('/api/progress').then(r => (r.ok ? r.json() : [])).then(r => live && setResults(r), () => live && setResults([]))
    return () => { live = false }
  }, [enabled])
  return [results, setResults] as const
}

/** A number that counts up from 0 when it appears. */
function CountUp({ to }: { to: number }) {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setN(to); return }
    let raf = 0; const t0 = performance.now()
    const tick = (t: number) => { const k = Math.min(1, (t - t0) / 900); setN(Math.round(to * (1 - (1 - k) ** 3))); if (k < 1) raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [to])
  return <>{n}</>
}

export function ProgressPage({ onPractice, onReview }: { onPractice: (subject: string, topic: string) => void; onReview: () => void }) {
  const [results, setResults] = useResults(true)
  if (!results) return <div className="page"><p className="muted">Loading your progress…</p></div>
  const s = summarize(results)
  return (
    <div className="page">
      <h2>📈 My Progress</h2>
      <button className="ghost" onClick={onReview}>🔁 Review saved flashcards & focus timer</button>
      {!results.length ? <div className="card"><p>No quiz results yet. Take an <b>MCQ quiz</b> or <b>Mock exam</b> from the Learning Centre: your scores appear here, and XPLNR uses them to find your weak areas.</p></div> : <>
        <div className="stats">
          <div className="stat"><b><CountUp to={s.quizzes} /></b><span>quizzes</span></div>
          <div className="stat"><b><CountUp to={s.answered} /></b><span>questions</span></div>
          <div className="stat"><b><CountUp to={s.accuracy} />%</b><span>accuracy</span></div>
          <div className="stat"><b>🔥 <CountUp to={s.streak} /></b><span>day streak</span></div>
        </div>
        <div className="card"><h3>By subject</h3>
          {s.subjects.map(x => <div key={x.subject} className="bar-row"><span>{x.subject}</span>
            <div className="bar" role="meter" aria-valuenow={x.score} aria-valuemin={0} aria-valuemax={100} aria-label={`${x.subject} accuracy`}><i style={{ width: `${x.score}%` }} className={x.score < 50 ? 'low' : x.score < 70 ? 'mid' : ''} /></div>
            <b>{x.score}%</b></div>)}
        </div>
        <div className="card"><h3>💪 Weak areas</h3>
          {s.weak.length ? s.weak.slice(0, 6).map(w => <div key={w.subject + w.topic} className="row between weak">
            <span>{w.topic} <small className="muted">· {w.subject} · {w.score}%</small></span>
            <button className="primary small" onClick={() => onPractice(w.subject, w.topic)}>Practise</button></div>)
            : <p className="muted">No weak areas right now. Great work! 🎉</p>}
        </div>
        <div className="card"><h3>Recent</h3>
          {results.slice(0, 10).map((r, i) => <div key={i} className="row between recent"><span>{r.kind === 'exam' ? '📝' : '🧠'} {r.topic} <small className="muted">· {r.subject}</small></span>
            <span><b>{r.correct}/{r.total}</b> <small className="muted">{new Date(r.at).toLocaleDateString()}</small></span></div>)}
        </div>
        <button className="ghost danger-text" onClick={() => { if (confirm('Reset all your quiz progress?')) void api('/api/progress', { method: 'DELETE' }).then(r => r.ok && setResults([])) }}>Reset progress</button>
      </>}
    </div>
  )
}

const WORK_SUGGESTIONS = ['Write a polite follow-up email to a client', 'Give me 5 ways to save time every day', 'Explain how to make a simple budget', 'Help me plan my week']
const STUDY_SUGGESTIONS = ['Explain photosynthesis with a flowchart', "Explain Newton's three laws of motion simply", 'How does the water cycle work?', 'Teach me how a computer runs a program']

export function greeting(name?: string) {
  const h = new Date().getHours()
  return `${h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'}${name ? `, ${name}` : ''}`
}

/** Home dashboard: greeting, recommendations, tools and the profile box, adapted to the user's category. */
export function Home({ profile, convs, hasRecovery, onTool, onAsk, onTutor, onOpen, onEditProfile, onRecovery, onPractice }: {
  profile: Profile | null; convs: Conversation[]; hasRecovery: boolean
  onTool: (t: Tool, preset?: Record<string, string>) => void; onAsk: (text: string) => void; onTutor: () => void
  onOpen: (id: string) => void; onEditProfile: () => void; onRecovery: () => void; onPractice: (subject: string, topic: string) => void
}) {
  const student = isStudent(profile?.category)
  const [results] = useResults(student)
  const s = results ? summarize(results) : null
  const tool = (id: string) => TOOLS.find(t => t.id === id)!
  const recs: { icon: string; text: string; go: () => void }[] = []
  if (s?.weak[0]) recs.push({ icon: '💪', text: `Practise your weak area: ${s.weak[0].topic}`, go: () => onPractice(s.weak[0].subject, s.weak[0].topic) })
  if (student && results && !results.length) recs.push({ icon: '🧠', text: 'Take your first quiz to track progress', go: () => onTool(tool('mcq')) })
  if (convs[0]) recs.push({ icon: '↩️', text: `Continue: ${convs[0].title}`, go: () => onOpen(convs[0].id) })
  if (profile?.goals) recs.push({ icon: '🎯', text: student ? 'Make a study plan for your goal' : 'Plan the next steps to your goal', go: () => onTool(tool(student ? 'schedule' : 'plan'), student ? { exam: profile.goals! } : { what: profile.goals! }) })

  return (
    <div className="page home">
      {!hasRecovery && <button className="banner warn" onClick={onRecovery}>🔑 Set up a recovery code so you can reset your password if you forget it ➜</button>}
      <div className="card hero">
        <Robot state="happy" size={104} />
        <div className="hero-text">
          <span className="kicker">XPLNR AI</span>
          <h2>{greeting(profile?.name)}! {student ? 'Ready to learn?' : 'What are we working on today?'}</h2>
          {s && s.quizzes > 0 && <div className="chips"><span className="pill">🔥 {s.streak} day streak</span><span className="pill">🎯 {s.accuracy}% accuracy</span></div>}
        </div>
        <button className="cta" onClick={student ? onTutor : () => onAsk('')}>{student ? 'Start Live Tutor' : 'Ask XPLNR'} <span aria-hidden>›</span></button>
      </div>
      {recs.length > 0 && <section><h3 className="sec">✨ Recommended for you</h3>
        <div className="recs">{recs.slice(0, 3).map(r => <button key={r.text} className="rec" onClick={r.go}><span aria-hidden>{r.icon}</span>{r.text}<span aria-hidden className="go">›</span></button>)}</div></section>}
      <section><h3 className="sec">{student ? '📚 Learning Centre' : '💼 Work tools'}</h3><ToolGrid category={profile?.category} onPick={t => onTool(t)} /></section>
      <section><h3 className="sec">💬 Try asking</h3>
        <div className="suggestions">{(student ? STUDY_SUGGESTIONS : WORK_SUGGESTIONS).map(q => <button key={q} className="chip" onClick={() => onAsk(q)}>{q}</button>)}</div></section>
      <ProfileCard profile={profile} onEdit={onEditProfile} />
    </div>
  )
}
