// Saved flashcards with spaced repetition, plus a focus timer for study sessions.
import { useEffect, useRef, useState } from 'react'
import { api } from './store'
import { DAYS, dueCards, MAX_DECKS, review, type Deck } from '../shared/decks'

const load = async (): Promise<Deck[]> => { const r = await api('/api/decks'); if (!r.ok) throw new Error(); return r.json() }
const save = async (decks: Deck[]) => { const r = await api('/api/decks', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(decks) }); if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? 'Could not save') }

/** Adds AI-made cards as a new deck (or refreshes a deck with the same topic). Returns an error message or null. */
export async function saveDeck(topic: string, cards: { front: string; back: string }[]) {
  try {
    const decks = await load()
    const old = decks.find(d => d.topic === topic)
    const fresh = cards.map(c => old?.cards.find(o => o.front === c.front) ?? { ...c, box: 0, due: 0 })
    const deck: Deck = { id: old?.id ?? crypto.randomUUID(), topic, cards: fresh, at: Date.now() }
    const next = [deck, ...decks.filter(d => d.id !== deck.id)]
    if (next.length > MAX_DECKS) return `You can keep ${MAX_DECKS} decks. Delete an old one in Review first.`
    await save(next); return null
  } catch (e) { return e instanceof Error && e.message ? e.message : 'Could not save. Check your connection.' }
}

export function ReviewPage() {
  const [decks, setDecks] = useState<Deck[] | null>(null)
  const [err, setErr] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  useEffect(() => { load().then(setDecks, () => { setDecks([]); setErr('Could not load your decks.') }) }, [])
  const update = (next: Deck[]) => { setDecks(next); save(next).catch(e => setErr(e.message)) }
  if (!decks) return <div className="page"><p className="muted">Loading your cards…</p></div>
  const deck = decks.find(d => d.id === open)
  const due = decks.reduce((n, d) => n + dueCards(d).length, 0)
  return (
    <div className="page">
      <h2>🔁 Review</h2>
      <FocusTimer />
      {err && <p className="error" role="alert">{err}</p>}
      {deck ? <Session deck={deck} onDone={() => setOpen(null)} onChange={d => update(decks.map(x => x.id === d.id ? d : x))} />
        : <>
          <p className="muted">{decks.length ? (due ? `${due} card${due > 1 ? 's' : ''} to review today.` : 'All caught up! Cards come back just before you would forget them.') : 'No saved cards yet. Make flashcards in any chat (Learning Centre → Flashcards) and tap “Save for review”.'}</p>
          {decks.map(d => {
            const n = dueCards(d).length, known = d.cards.filter(c => c.box >= 3).length
            return (
              <div key={d.id} className="friend-row deck-row">
                <span><b>{d.topic}</b><br /><small className="muted">{d.cards.length} cards · {known} well known</small></span>
                <span className="row-end">
                  <button className={n ? 'primary' : 'ghost'} onClick={() => setOpen(d.id)}>{n ? `Review ${n}` : 'Practise'}</button>
                  <button className="ghost danger-text" aria-label={`Delete ${d.topic}`} onClick={() => confirm(`Delete the deck "${d.topic}"?`) && update(decks.filter(x => x.id !== d.id))}>🗑</button>
                </span>
              </div>
            )
          })}
        </>}
    </div>
  )
}

function Session({ deck, onDone, onChange }: { deck: Deck; onDone: () => void; onChange: (d: Deck) => void }) {
  // due cards first; with none due, practise the whole deck without changing the schedule
  const [queue, setQueue] = useState(() => { const d = dueCards(deck); return (d.length ? d : deck.cards).map(c => c.front) })
  const practice = useRef(!dueCards(deck).length).current
  const [flipped, setFlipped] = useState(false)
  const [done, setDone] = useState(0)
  const card = deck.cards.find(c => c.front === queue[0])
  if (!card) return <div className="card center"><p>🎉 Done! You reviewed {done} card{done === 1 ? '' : 's'}.</p><button className="primary" onClick={onDone}>Back to decks</button></div>
  const answer = (knew: boolean) => {
    if (!practice) onChange({ ...deck, cards: deck.cards.map(c => c === card ? review(c, knew) : c) })
    setFlipped(false); setDone(done + 1)
    setQueue(q => knew ? q.slice(1) : [...q.slice(1), q[0]]) // missed cards come round again
  }
  return (
    <div className="widget flash">
      <div className="w-head"><span>🃏 {deck.topic}{practice && ' · practice'}</span><span className="muted">{queue.length} left</span></div>
      <button type="button" className={`card3d ${flipped ? 'flipped' : ''}`} onClick={() => setFlipped(!flipped)}
        aria-label={flipped ? `Answer: ${card.back}` : `Question: ${card.front}. Tap to see the answer`}>
        <span className="face front">{card.front}<small>Tap to flip</small></span>
        <span className="face back">{card.back}</span>
      </button>
      <div className="row center">
        {flipped ? <>
          <button className="ghost" onClick={() => answer(false)}>✗ Again</button>
          <button className="primary" onClick={() => answer(true)}>✓ Got it{!practice && ` · next in ${DAYS[Math.min(card.box + 1, DAYS.length - 1)]}d`}</button>
        </> : <button className="ghost" onClick={() => setFlipped(true)}>Show answer</button>}
        <button className="link" onClick={onDone}>Stop</button>
      </div>
    </div>
  )
}

/** Pomodoro: 25 minutes focus, 5 minutes break, a soft beep at each switch. */
export function FocusTimer() {
  const [end, setEnd] = useState<number | null>(null)
  const [brk, setBrk] = useState(false)
  const [, tick] = useState(0)
  useEffect(() => {
    if (!end) return
    const t = setInterval(() => {
      if (Date.now() < end) return tick(x => x + 1)
      beep(); const b = !brk; setBrk(b); setEnd(Date.now() + (b ? 5 : 25) * 60e3)
    }, 1000)
    return () => clearInterval(t)
  }, [end, brk])
  const left = end ? Math.max(0, end - Date.now()) : 25 * 60e3
  const mm = String(Math.floor(left / 60e3)).padStart(2, '0'), ss = String(Math.floor(left / 1e3) % 60).padStart(2, '0')
  return (
    <div className="card focus-timer">
      <span aria-live="off"><b>⏱️ {brk ? 'Break' : 'Focus'}</b> <span className="time">{mm}:{ss}</span></span>
      <span className="row-end">
        {end ? <button className="ghost" onClick={() => { setEnd(null); setBrk(false) }}>Stop</button>
          : <button className="primary" onClick={() => setEnd(Date.now() + 25 * 60e3)}>Start 25 min focus</button>}
      </span>
    </div>
  )
}

function beep() {
  try {
    const a = new AudioContext(), o = a.createOscillator(), g = a.createGain()
    o.frequency.value = 660; g.gain.setValueAtTime(0.15, a.currentTime); g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + 0.8)
    o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + 0.8); o.onended = () => void a.close()
  } catch { /* no audio */ }
}
