// Saved flashcard decks with spaced repetition (Leitner boxes): a card you know waits longer each time,
// a card you miss comes back today. The client schedules; the server only validates and stores.

export interface Card { front: string; back: string; box: number; due: number }
export interface Deck { id: string; topic: string; cards: Card[]; at: number }

export const MAX_DECKS = 50, MAX_CARDS = 40, MAX_TEXT = 300
export const DAYS = [0, 1, 3, 7, 16, 35, 90] // wait after reaching each box
const DAY = 864e5

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d)

/** Keeps only well-formed decks and cards, within the limits. Returns null if the input is not a list. */
export function cleanDecks(raw: unknown): Deck[] | null {
  if (!Array.isArray(raw)) return null
  const out: Deck[] = []
  for (const d of raw.slice(0, MAX_DECKS)) {
    if (!d || typeof d !== 'object') continue
    const x = d as Record<string, unknown>
    const id = text(x.id, 64)
    if (!/^[\w-]{1,64}$/.test(id) || out.some(o => o.id === id)) continue
    const cards = (Array.isArray(x.cards) ? x.cards : []).slice(0, MAX_CARDS).map(c => {
      const y = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>
      return { front: text(y.front, MAX_TEXT), back: text(y.back, MAX_TEXT), box: num(y.box, 0, DAYS.length - 1, 0), due: num(y.due, 0, 9e15, 0) }
    }).filter(c => c.front && c.back)
    if (cards.length) out.push({ id, topic: text(x.topic, 80) || 'Flashcards', cards, at: num(x.at, 0, 9e15, 0) })
  }
  return out
}

/** Schedules a card after a review: knew it → next box, later; missed → box 0, due now. */
export function review(card: Card, knew: boolean, now = Date.now()): Card {
  const box = knew ? Math.min(card.box + 1, DAYS.length - 1) : 0
  return { ...card, box, due: now + DAYS[box] * DAY }
}

export const dueCards = (deck: Deck, now = Date.now()) => deck.cards.filter(c => c.due <= now)
