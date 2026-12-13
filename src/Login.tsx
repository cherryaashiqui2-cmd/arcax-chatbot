import { useState } from 'react'
import { api } from './store'

/** Log in or create an account. Only a username and password: no email or other personal data. */
export default function Login({ onDone }: { onDone: (username: string) => void }) {
  const [signup, setSignup] = useState(false)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (signup && password !== confirm) return setError('The two passwords are different.')
    setBusy(true); setError(null)
    try {
      const r = await api(signup ? '/api/signup' : '/api/login', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }),
      })
      const body = await r.json().catch(() => ({}))
      if (r.ok) return onDone(body.username)
      setError(body.error ?? `Something went wrong (HTTP ${r.status}).`)
    } catch {
      setError('Network error: could not reach the server.')
    } finally { setBusy(false) }
  }

  return (
    <div className="login">
      <form className="login-card" onSubmit={submit}>
        <div className="orb" aria-hidden="true" />
        <h1>ARCAX AI</h1>
        <p className="sub">{signup ? 'Create your private account' : 'Log in to your study assistant'}</p>
        <label>Username
          <input value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none"
            spellCheck={false} required minLength={3} maxLength={20} pattern="[A-Za-z0-9_]+" title="Letters, numbers or _" autoFocus />
        </label>
        <label>Password
          <input type="password" value={password} onChange={e => setPassword(e.target.value)} required minLength={8} maxLength={128}
            autoComplete={signup ? 'new-password' : 'current-password'} />
        </label>
        {signup && <label>Repeat password
          <input type="password" value={confirm} onChange={e => setConfirm(e.target.value)} required minLength={8} maxLength={128} autoComplete="new-password" />
        </label>}
        {error && <p className="login-error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Please wait…' : signup ? 'Create account' : 'Log in'}</button>
        <button type="button" className="ghost" onClick={() => { setSignup(!signup); setError(null) }}>
          {signup ? 'I already have an account' : 'New here? Create an account'}
        </button>
        <p className="login-note">
          {signup
            ? 'No email needed. Choose a password you will remember: there is no email to reset it with, so a forgotten password means a new account.'
            : 'Your chats are private to your account. Nobody sees them unless they log in with your username and password.'}
        </p>
      </form>
    </div>
  )
}
