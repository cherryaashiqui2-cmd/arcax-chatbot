import { createContext, useContext, useState } from 'react'
import { api } from './store'
import { saveDeck } from './Review'

/** What widgets inside an answer can do: send a follow-up message to the chat. */
export const ChatActions = createContext<{ send: (text: string) => void; busy: boolean }>({ send: () => {}, busy: false })

/** Tells the robot how an answer went (App listens for this event). */
export const react = (how: 'celebrate' | 'oops') => window.dispatchEvent(new CustomEvent('xplnr-react', { detail: how }))

/** A short burst of confetti for a perfect score. */
export function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const box = document.createElement('div'); box.className = 'confetti'; box.setAttribute('aria-hidden', 'true')
  for (let i = 0; i < 80; i++) {
    const c = document.createElement('i')
    c.style.cssText = `left:${Math.random() * 100}%;background:hsl(${Math.random() * 360} 90% 60%);animation-delay:${Math.random() * 0.4}s;animation-duration:${1.6 + Math.random() * 1.4}s;--x:${(Math.random() - 0.5) * 200}px;--r:${Math.random() * 720}deg`
    box.append(c)
  }
  document.body.append(box); setTimeout(() => box.remove(), 3500)
}

interface Question { q: string; options: string[]; answer: number; explain?: string }
interface QuizData { subject?: string; topic?: string; exam?: boolean; questions: Question[] }

/** Parses the AI's JSON, forgiving trailing commas. Drops malformed questions. */
export function parseQuiz(src: string): QuizData | null {
  let raw: unknown
  try { raw = JSON.parse(src) } catch {
    try { raw = JSON.parse(src.replace(/,\s*([}\]])/g, '$1')) } catch { return null }
  }
  const d = raw as Partial<QuizData>
  const questions = (Array.isArray(d?.questions) ? d.questions : []).filter((x): x is Question =>
    !!x && typeof x.q === 'string' && Array.isArray(x.options) && x.options.length >= 2 && x.options.length <= 6 &&
    x.options.every(o => typeof o === 'string') && Number.isInteger(x.answer) && x.answer >= 0 && x.answer < x.options.length).slice(0, 30)
  return questions.length ? { subject: String(d.subject ?? ''), topic: String(d.topic ?? ''), exam: d.exam === true, questions } : null
}

const L = 'ABCDEF'

function Pending({ live, what, src }: { live: boolean; what: string; src: string }) {
  return live
    ? <div className="widget pending-w" role="status">✍️ Preparing your {what}…</div>
    : <details className="widget"><summary>⚠ This {what} couldn't be read. Ask again or tap Retry.</summary><pre><code>{src}</code></pre></details>
}

/** Practice quiz (instant feedback per question) or mock exam (answer all, then submit). Scores are saved to Progress. */
export function Quiz({ src, live }: { src: string; live: boolean }) {
  const quiz = parseQuiz(src)
  const { send, busy } = useContext(ChatActions)
  const [picked, setPicked] = useState<(number | undefined)[]>([])
  const [submitted, setSubmitted] = useState(false)
  const [saved, setSaved] = useState<'no' | 'yes' | 'failed'>('no')
  if (!quiz) return <Pending live={live} what="quiz" src={src} />

  const { questions, exam } = quiz
  const answered = picked.filter(p => p !== undefined).length
  const done = exam ? submitted : answered === questions.length
  const correct = questions.filter((q, i) => picked[i] === q.answer).length
  const show = (i: number) => (exam ? submitted : picked[i] !== undefined)

  function finish(next: (number | undefined)[]) {
    const score = questions.filter((q, i) => next[i] === q.answer).length
    if (exam) react(score / questions.length >= 0.7 ? 'celebrate' : 'oops')
    if (score === questions.length && questions.length > 1) confetti()
    api('/api/progress', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ subject: quiz!.subject, topic: quiz!.topic, correct: score, total: questions.length, kind: exam ? 'exam' : 'quiz' }),
    }).then(r => setSaved(r.ok ? 'yes' : 'failed'), () => setSaved('failed'))
  }

  function choose(i: number, o: number) {
    if (show(i) || live) return
    const next = [...picked]; next[i] = o
    setPicked(next)
    if (!exam) react(o === questions[i].answer ? 'celebrate' : 'oops')
    if (!exam && next.filter(p => p !== undefined).length === questions.length) finish(next)
  }

  const answerText = (q: Question, i: number) => `${L[picked[i] ?? 0]}) ${q.options[picked[i] ?? 0]}`
  const mistakes = questions.map((q, i) => ({ q, i })).filter(({ q, i }) => picked[i] !== q.answer)

  return (
    <div className={`widget quiz ${exam ? 'exam' : ''}`}>
      <div className="w-head">
        <span>{exam ? '📝 Mock exam' : questions.length === 1 ? '❓ Quick check' : '🧠 Quiz'}{quiz.topic && ` · ${quiz.topic}`}</span>
        <span className="muted">{exam && !submitted ? `${answered}/${questions.length} answered` : done ? `${correct}/${questions.length}` : `${answered}/${questions.length}`}</span>
      </div>
      <ol className="q-list">
        {questions.map((q, i) => (
          <li key={i} className="q">
            <p className="q-text">{q.q}</p>
            <div className="opts" role="radiogroup" aria-label={`Question ${i + 1}`}>
              {q.options.map((o, k) => {
                const state = !show(i) ? (picked[i] === k ? 'chosen' : '') : k === q.answer ? 'right' : picked[i] === k ? 'wrong' : ''
                return (
                  <button key={k} type="button" role="radio" aria-checked={picked[i] === k} className={`opt ${state}`}
                    disabled={live || show(i)} onClick={() => choose(i, k)}>
                    <b>{L[k]}</b> {o}{state === 'right' && ' ✓'}{state === 'wrong' && ' ✗'}
                  </button>
                )
              })}
            </div>
            {show(i) && q.explain && <p className={`explain ${picked[i] === q.answer ? 'ok' : 'bad'}`}>{picked[i] === q.answer ? '🎉 Correct! ' : '💡 '}{q.explain}</p>}
          </li>
        ))}
      </ol>
      {exam && !submitted && (
        <button type="button" className="primary" disabled={live || answered === 0} onClick={() => { setSubmitted(true); finish(picked) }}>
          Submit exam{answered < questions.length ? ` (${questions.length - answered} unanswered)` : ''}
        </button>
      )}
      {done && (
        <div className="w-foot">
          <p className="score">Score: <b>{correct}/{questions.length}</b> ({Math.round(100 * correct / questions.length)}%)
            {saved === 'yes' && <span className="muted"> · saved to Progress</span>}
            {saved === 'failed' && <span className="att-err"> · couldn't save the score</span>}</p>
          {questions.length === 1
            ? <button type="button" className="primary" disabled={busy} onClick={() => send(`My answer: ${answerText(questions[0], 0)} (${correct ? 'correct' : 'wrong'}). Continue the lesson.`)}>Continue ➜</button>
            : <div className="row">
                {mistakes.length > 0 && <button type="button" className="primary" disabled={busy} onClick={() => send('Explain my mistakes in this quiz:\n' +
                  mistakes.map(({ q, i }) => `- "${q.q}" I chose ${picked[i] === undefined ? 'nothing' : answerText(q, i)}; correct: ${L[q.answer]}) ${q.options[q.answer]}`).join('\n'))}>Explain my mistakes</button>}
                <button type="button" className="ghost" disabled={busy} onClick={() => send(`Give me another ${exam ? 'mock exam' : 'quiz'} on ${quiz.topic || 'this topic'}${mistakes.length ? ', focusing on what I got wrong' : ', a bit harder'}.`)}>New {exam ? 'exam' : 'quiz'}</button>
              </div>}
        </div>
      )}
    </div>
  )
}

/** Flip cards: tap to turn, arrows to move. */
export function Flashcards({ src, live }: { src: string; live: boolean }) {
  let data: { topic?: string; cards?: { front?: unknown; back?: unknown }[] } | null = null
  try { data = JSON.parse(src) } catch { try { data = JSON.parse(src.replace(/,\s*([}\]])/g, '$1')) } catch { /* shown below */ } }
  const cards = (data?.cards ?? []).filter(c => typeof c?.front === 'string' && typeof c?.back === 'string') as { front: string; back: string }[]
  const [i, setI] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [saved, setSaved] = useState<string | null>(null)
  if (!cards.length) return <Pending live={live} what="flashcards" src={src} />
  const n = Math.min(i, cards.length - 1)
  const go = (d: number) => { setFlipped(false); setI((n + d + cards.length) % cards.length) }
  return (
    <div className="widget flash">
      <div className="w-head"><span>🃏 Flashcards{data?.topic && ` · ${data.topic}`}</span><span className="muted">{n + 1}/{cards.length}</span></div>
      <button type="button" className={`card3d ${flipped ? 'flipped' : ''}`} onClick={() => setFlipped(!flipped)}
        aria-label={flipped ? `Answer: ${cards[n].back}. Tap to see the question` : `Question: ${cards[n].front}. Tap to see the answer`}>
        <span className="face front">{cards[n].front}<small>Tap to flip</small></span>
        <span className="face back">{cards[n].back}</span>
      </button>
      <div className="row center">
        <button type="button" className="ghost" onClick={() => go(-1)} aria-label="Previous card">◀ Prev</button>
        <button type="button" className="ghost" onClick={() => go(1)} aria-label="Next card">Next ▶</button>
        {!live && <button type="button" className="ghost" disabled={saved === '…' || saved === ''} onClick={() => { setSaved('…'); void saveDeck(data?.topic || 'Flashcards', cards).then(e => setSaved(e ?? '')) }}>
          {saved === '' ? '✓ Saved to Review' : saved === '…' ? 'Saving…' : '💾 Save for review'}</button>}
      </div>
      {saved && saved !== '…' && <p className="error" role="alert">{saved}</p>}
    </div>
  )
}
