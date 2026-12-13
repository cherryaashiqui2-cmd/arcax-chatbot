import { DurableObject } from 'cloudflare:workers'

// Every account is its own Durable Object: a private SQLite database that holds only that user's
// password hash, sessions and chats. No other account can read it; the Worker reaches it only by username.

import { hashPassword, LOCK_MS, MAX_CONVERSATIONS, MAX_FAILS, random, sameText, SESSION_DAYS, sha256 } from './auth-core'

export class UserStore extends DurableObject {
  sql = this.ctx.storage.sql

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env)
    this.init()
  }

  private init() {
    this.sql.exec(`CREATE TABLE IF NOT EXISTS account (id INTEGER PRIMARY KEY CHECK (id = 1), salt TEXT, hash TEXT, created INTEGER, fails INTEGER DEFAULT 0, locked_until INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, expires INTEGER);
      CREATE TABLE IF NOT EXISTS convs (id TEXT PRIMARY KEY, data TEXT, updated INTEGER);`)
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

  /** Creates the account. Returns a session secret, or null if the username is taken. */
  async signup(password: string) {
    if (this.account()) return null
    const salt = random(16)
    this.sql.exec('INSERT INTO account (id, salt, hash, created) VALUES (1, ?, ?, ?)', salt, await hashPassword(password, salt), Date.now())
    return this.newSession()
  }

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

  /** Deletes everything this account holds. */
  async deleteAccount() { await this.ctx.storage.deleteAll(); this.init() }
}
