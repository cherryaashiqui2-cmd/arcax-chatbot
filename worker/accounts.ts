import { DurableObject } from 'cloudflare:workers'

// Every account is its own Durable Object: a private SQLite database that holds only that user's
// password hash, recovery code hash, sessions, chats, profile and quiz results. No other account can read it; the Worker reaches it only by username.

import { cleanResult, hashPassword, LOCK_MS, MAX_CONVERSATIONS, MAX_FAILS, newRecoveryCode, normalizeCode, random, sameText, SESSION_DAYS, sha256 } from './auth-core'
import type { Profile, WeakTopic } from '../shared/profile'
import { INVITE_MS, type FriendState } from './friends-core'

export class UserStore extends DurableObject {
  sql = this.ctx.storage.sql

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env)
    this.init()
  }

  private init() {
    this.sql.exec(`CREATE TABLE IF NOT EXISTS account (id INTEGER PRIMARY KEY CHECK (id = 1), salt TEXT, hash TEXT, created INTEGER, fails INTEGER DEFAULT 0, locked_until INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, expires INTEGER);
      CREATE TABLE IF NOT EXISTS convs (id TEXT PRIMARY KEY, data TEXT, updated INTEGER);
      CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE IF NOT EXISTS results (id INTEGER PRIMARY KEY AUTOINCREMENT, subject TEXT, topic TEXT, correct INTEGER, total INTEGER, kind TEXT, at INTEGER);
      CREATE TABLE IF NOT EXISTS friends (name TEXT PRIMARY KEY, state TEXT, at INTEGER);
      CREATE TABLE IF NOT EXISTS dms (id INTEGER PRIMARY KEY AUTOINCREMENT, peer TEXT, mine INTEGER, text TEXT, at INTEGER, seen INTEGER DEFAULT 0);
      CREATE INDEX IF NOT EXISTS dms_peer ON dms (peer, id);
      CREATE TABLE IF NOT EXISTS invites (name TEXT PRIMARY KEY, server TEXT, at INTEGER);
      CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT, at INTEGER);`)
  }

  private account() {
    return this.sql.exec<{ salt: string; hash: string; fails: number; locked_until: number }>('SELECT salt, hash, fails, locked_until FROM account').toArray()[0]
  }

  private async newSession() {
    const secret = random(32)
    const now = Date.now()
    this.sql.exec('DELETE FROM sessions WHERE expires < ?', now)
    this.sql.exec('INSERT INTO sessions VALUES (?, ?)', await sha256(secret), now + SESSION_DAYS * 864e5)
    return secret
  }

  private get(key: string) { return this.sql.exec<{ value: string }>('SELECT value FROM kv WHERE key = ?', key).toArray()[0]?.value ?? null }
  private set(key: string, value: string | null) {
    if (value === null) this.sql.exec('DELETE FROM kv WHERE key = ?', key)
    else this.sql.exec('INSERT OR REPLACE INTO kv VALUES (?, ?)', key, value)
  }

  /** Makes a new recovery code (the old one stops working) and returns it; only its hash is kept. */
  async newRecovery() {
    const code = newRecoveryCode()
    this.set('recovery', await sha256(normalizeCode(code)))
    return code
  }

  /** Creates the account. Returns a session secret and recovery code, or null if the username is taken. */
  async signup(password: string) {
    if (this.account()) return null
    const salt = random(16)
    this.sql.exec('INSERT INTO account (id, salt, hash, created) VALUES (1, ?, ?, ?)', salt, await hashPassword(password, salt), Date.now())
    return { secret: await this.newSession(), recovery: await this.newRecovery() }
  }

  /**
   * Forgot password: a correct recovery code sets the new password, logs out every device and
   * replaces the code (each code works once). Wrong codes count toward the same lock as wrong passwords.
   */
  async reset(code: string, password: string): Promise<{ secret: string; recovery: string } | 'locked' | null> {
    const a = this.account()
    const stored = this.get('recovery')
    if (!a || !stored) return null
    if (a.locked_until > Date.now()) return 'locked'
    if (!sameText(await sha256(normalizeCode(code)), stored)) {
      const fails = a.fails + 1
      this.sql.exec('UPDATE account SET fails = ?, locked_until = ?', fails >= MAX_FAILS ? 0 : fails, fails >= MAX_FAILS ? Date.now() + LOCK_MS : 0)
      return null
    }
    const salt = random(16)
    this.sql.exec('UPDATE account SET salt = ?, hash = ?, fails = 0, locked_until = 0', salt, await hashPassword(password, salt))
    this.sql.exec('DELETE FROM sessions')
    return { secret: await this.newSession(), recovery: await this.newRecovery() }
  }

  hasRecovery() { return this.get('recovery') !== null }

  profile(): Profile | null { const v = this.get('profile'); return v ? JSON.parse(v) as Profile : null }
  setProfile(p: Profile | null) { this.set('profile', p && JSON.stringify(p)) }

  /** Saves a quiz or exam score (keeps the newest 2,000). */
  addResult(raw: unknown) {
    const r = cleanResult(raw)
    if (!r) return false
    this.sql.exec('INSERT INTO results (subject, topic, correct, total, kind, at) VALUES (?, ?, ?, ?, ?, ?)', r.subject, r.topic, r.correct, r.total, r.kind, Date.now())
    this.sql.exec('DELETE FROM results WHERE id <= (SELECT MAX(id) FROM results) - 2000')
    return true
  }

  results() {
    return this.sql.exec<{ subject: string; topic: string; correct: number; total: number; kind: string; at: number }>(
      'SELECT subject, topic, correct, total, kind, at FROM results ORDER BY id DESC LIMIT 500').toArray()
  }
  clearResults() { this.sql.exec('DELETE FROM results') }
  decks() { return this.get('decks') ?? '[]' }
  setDecks(json: string) { this.set('decks', json) }

  /** Topics with under 70% correct (at least 2 questions answered), weakest first. */
  weakTopics(limit = 3): WeakTopic[] {
    return this.sql.exec<{ subject: string; topic: string; score: number }>(
      `SELECT subject, topic, CAST(ROUND(100.0 * SUM(correct) / SUM(total)) AS INTEGER) AS score FROM results
       GROUP BY lower(subject), lower(topic) HAVING SUM(total) >= 2 AND score < 70 ORDER BY score, SUM(total) DESC LIMIT ?`, limit).toArray()
  }

  /** What the chat needs to personalise a reply, in one call. */
  chatContext() { return { profile: this.profile(), weak: this.weakTopics() } }

  /** Returns a session secret, 'locked', or null for a wrong username/password. */
  async login(password: string): Promise<string | 'locked' | null> {
    const a = this.account()
    if (!a) return null
    if (a.locked_until > Date.now()) return 'locked'
    if (!sameText(await hashPassword(password, a.salt), a.hash)) {
      const fails = a.fails + 1
      this.sql.exec('UPDATE account SET fails = ?, locked_until = ?', fails >= MAX_FAILS ? 0 : fails, fails >= MAX_FAILS ? Date.now() + LOCK_MS : 0)
      return null
    }
    this.sql.exec('UPDATE account SET fails = 0, locked_until = 0')
    return this.newSession()
  }

  async check(secret: string) {
    const r = this.sql.exec<{ expires: number }>('SELECT expires FROM sessions WHERE hash = ?', await sha256(secret)).toArray()[0]
    return !!r && r.expires > Date.now() && !!this.account()
  }

  async logout(secret: string) { this.sql.exec('DELETE FROM sessions WHERE hash = ?', await sha256(secret)) }

  /** All chats, newest first, as a JSON array string (stored rows are already JSON). */
  list(): string {
    return '[' + this.sql.exec<{ data: string }>('SELECT data FROM convs ORDER BY updated DESC').toArray().map(r => r.data).join(',') + ']'
  }

  /** Saves one conversation. Returns false when the account already holds the maximum number of chats. */
  put(conv: { id: string; updatedAt: number }) {
    const exists = this.sql.exec('SELECT 1 FROM convs WHERE id = ?', conv.id).toArray().length
    if (!exists && this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM convs').one().n >= MAX_CONVERSATIONS) return false
    this.sql.exec('INSERT OR REPLACE INTO convs VALUES (?, ?, ?)', conv.id, JSON.stringify(conv), conv.updatedAt)
    return true
  }

  remove(id: string) { this.sql.exec('DELETE FROM convs WHERE id = ?', id) }
  clear() { this.sql.exec('DELETE FROM convs') }

  // ---- Live connection: friend messages, requests, invites, presence and typing arrive instantly ----
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('upgrade') !== 'websocket') return new Response('WebSocket required', { status: 426 })
    if (this.ctx.getWebSockets().length >= 5) this.ctx.getWebSockets()[0].close(1000, 'Opened elsewhere') // at most 5 tabs/devices
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server)
    if (this.ctx.getWebSockets().length === 1) await this.tellFriends({ t: 'presence' }) // just came online
    return new Response(null, { status: 101, webSocket: client })
  }
  async webSocketMessage() { /* the app only listens */ }
  async webSocketClose(ws: WebSocket) { ws.close(); if (this.ctx.getWebSockets().length <= 1) await this.tellFriends({ t: 'presence' }) }
  async webSocketError(ws: WebSocket) { await this.webSocketClose(ws) }
  /** Pushes an event to this user's open app windows (no-op when offline). */
  notify(event: { t: string; from?: string }) { for (const ws of this.ctx.getWebSockets()) try { ws.send(JSON.stringify(event)) } catch { /* closing */ } }
  online() { return this.ctx.getWebSockets().length > 0 }
  private async tellFriends(event: { t: string }) {
    const users = (this.env as { USERS: DurableObjectNamespace<UserStore> }).USERS
    const names = this.sql.exec<{ name: string }>("SELECT name FROM friends WHERE state = 'friend'").toArray().map(r => r.name)
    await Promise.all(names.map(n => users.get(users.idFromName(n)).notify(event).catch(() => {})))
  }

  // ---- Friends (the Worker keeps both sides in step; see friends-core.ts) ----
  exists() { return !!this.account() }
  friendState(name: string): FriendState | null { return this.sql.exec<{ state: FriendState }>('SELECT state FROM friends WHERE name = ?', name).toArray()[0]?.state ?? null }
  setFriend(name: string, state: FriendState | null) {
    if (state) this.sql.exec('INSERT OR REPLACE INTO friends VALUES (?, ?, ?)', name, state, Date.now())
    else this.sql.exec('DELETE FROM friends WHERE name = ?', name)
    if (state !== 'friend') this.sql.exec('DELETE FROM invites WHERE name = ?', name)
  }
  friendCount() { return this.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM friends WHERE state != 'blocked'").one().n }
  /** Friends, requests, blocked names, open class invites and unread message counts. */
  friendsInfo() {
    this.sql.exec('DELETE FROM invites WHERE at < ?', Date.now() - INVITE_MS)
    return {
      people: this.sql.exec<{ name: string; state: FriendState }>('SELECT name, state FROM friends ORDER BY name').toArray(),
      invites: this.sql.exec<{ name: string; server: string; at: number }>('SELECT name, server, at FROM invites ORDER BY at DESC').toArray(),
      unread: Object.fromEntries(this.sql.exec<{ peer: string; n: number }>('SELECT peer, COUNT(*) AS n FROM dms WHERE mine = 0 AND seen = 0 GROUP BY peer').toArray().map(r => [r.peer, r.n])),
    }
  }
  /** Stores one private message (keeps the newest 200 per friend). */
  addDm(peer: string, mine: boolean, text: string) {
    this.sql.exec('INSERT INTO dms (peer, mine, text, at, seen) VALUES (?, ?, ?, ?, ?)', peer, mine ? 1 : 0, text, Date.now(), mine ? 1 : 0)
    this.sql.exec('DELETE FROM dms WHERE peer = ? AND id <= (SELECT id FROM dms WHERE peer = ? ORDER BY id DESC LIMIT 1 OFFSET 200)', peer, peer)
  }
  /** The newest 100 messages with one friend, oldest first; marks them read. */
  dms(peer: string) {
    this.sql.exec('UPDATE dms SET seen = 1 WHERE peer = ?', peer)
    return this.sql.exec<{ id: number; mine: number; text: string; at: number }>('SELECT id, mine, text, at FROM dms WHERE peer = ? ORDER BY id DESC LIMIT 100', peer).toArray().reverse()
  }
  addInvite(name: string, server: string) { this.sql.exec('INSERT OR REPLACE INTO invites VALUES (?, ?, ?)', name, server, Date.now()) }
  dropInvite(name: string) { this.sql.exec('DELETE FROM invites WHERE name = ?', name) }

  // ---- Moderation inbox: only used in the store named "#reports", which no account can have ----
  addReport(data: unknown) {
    this.sql.exec('INSERT INTO reports (data, at) VALUES (?, ?)', JSON.stringify(data), Date.now())
    this.sql.exec('DELETE FROM reports WHERE id <= (SELECT MAX(id) FROM reports) - 1000')
  }
  /** The newest 200 reports as a JSON array string. */
  reports(): string { return JSON.stringify(this.sql.exec<{ id: number; data: string; at: number }>('SELECT id, data, at FROM reports ORDER BY id DESC LIMIT 200').toArray().map(r => ({ id: r.id, at: new Date(r.at).toISOString(), ...JSON.parse(r.data) })), null, 2) }

  /** Deletes everything this account holds. */
  async deleteAccount() { await this.ctx.storage.deleteAll(); this.init() }
}
