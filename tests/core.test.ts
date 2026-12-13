import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LIMITS, rateLimited, sseToText, validateMessages } from '../shared/chat-core.ts'

const u = (content: string) => ({ role: 'user', content })
const a = (content: string) => ({ role: 'assistant', content })

test('validateMessages rejects bad input', () => {
  for (const body of [null, {}, { messages: [] }, { messages: 'x' }, { messages: [{ role: 'system', content: 'x' }] },
    { messages: [u('  ')] }, { messages: [u('hi'), a('yo')] }, { messages: [u('x'.repeat(LIMITS.maxMessageChars + 1))] }])
    assert.ok('error' in validateMessages(body), JSON.stringify(body)?.slice(0, 60))
})

test('validateMessages keeps newest turns within budget and starts with user', () => {
  const msgs = Array.from({ length: 60 }, (_, i) => (i % 2 ? a('a'.repeat(1000)) : u('u'.repeat(1000))))
  msgs.push(u('latest'))
  const r = validateMessages({ messages: msgs })
  assert.ok('messages' in r)
  const total = r.messages.reduce((n, m) => n + m.content.length, 0)
  assert.ok(r.messages.length <= LIMITS.maxMessages && total <= LIMITS.maxTotalChars)
  assert.equal(r.messages[0].role, 'user')
  assert.equal(r.messages.at(-1)!.content, 'latest')
})

test('sseToText handles Workers AI + OpenAI formats split across chunks', async () => {
  const enc = new TextEncoder()
  const parts = ['data: {"response":"Hel', 'lo"}\n\ndata: {"choices":[{"delta":{"content":" wor"}}]}\n', ': ping\n\ndata: {"response":"ld"}\n\ndata: [DONE]\n']
  const src = new ReadableStream<Uint8Array>({ start(c) { parts.forEach(p => c.enqueue(enc.encode(p))); c.close() } })
  assert.equal(await new Response(sseToText(src)).text(), 'Hello world')
})

test('rateLimited blocks after limit within window', () => {
  for (let i = 0; i < 3; i++) assert.equal(rateLimited('ip1', 3, 1000, 0), false)
  assert.equal(rateLimited('ip1', 3, 1000, 10), true)
  assert.equal(rateLimited('ip1', 3, 1000, 2000), false)
})
