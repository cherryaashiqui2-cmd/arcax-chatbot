import { useState } from 'react'
import Robot from './Robot'
import { CopyButton } from './Markdown'
import { api } from './store'

/** Shows a new recovery code once, until the user confirms they saved it. */
export function RecoveryCode({ code, onDone }: { code: string; onDone: () => void }) {
  const [saved, setSaved] = useState(false)
  return (
    <div className="login-card recovery" role="dialog" aria-labelledby="rc-title">
      <h2 id="rc-title">🔑 Your recovery code</h2>
      <p className="muted">If you ever forget your password, this code lets you set a new one. Save it somewhere safe (a screenshot or a note). It is shown only once and works once.</p>
      <code className="rc-code">{code}</code>
      <CopyButton text={code} label="Copy code" />
      <label className="check"><input type="checkbox" checked={saved} onChange={e => setSaved(e.target.checked)} /> I have saved my recovery code</label>
      <button className="primary" disabled={!saved} onClick={onDone}>Continue</button>
    </div>
  )
}

type Mode = 'login' | 'signup' | 'reset'

/** Log in, create an account or reset a forgotten password. Only a username and password: no email or other personal data. */
export default function Login({ onDone }: { onDone: (username: string, recovery?: string) => void }) {
  const [mode, setMode] = useState<Mode>('login')
  const signup = mode === 'signup'
  const [code, setCode] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (mode !== 'login' && password !== confirm) return setError('The two passwords are different.')
    setBusy(true); setError(null)
    try {
      const r = await api(`/api/${mode}`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, password, ...(mode === 'reset' && { code }) }),
      })
      const body = await r.json().catch(() => ({}))
      if (r.ok) return onDone(body.username, body.recovery)
      setError(body.error ?? `Something went wrong (HTTP ${r.status}).`)
    } catch {
      setError('Network error: could not reach the server.')
    } finally { setBusy(false) }
  }

  return (
    <div className="login">
      <form className="login-card" onSubmit={submit}>
        <Robot state="happy" size={120} />
        <h1>XPLNR AI</h1>
        <p className="sub">{signup ? 'Create your private account' : mode === 'reset' ? 'Reset your password' : 'Your personal AI teacher and work assistant'}</p>
        <label>Username
          <input value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none"
            spellCheck={false} required minLength={3} maxLength={20} pattern="[A-Za-z0-9_]+" title="Letters, numbers or _" autoFocus />
        </label>
        {mode === 'reset' && <label>Recovery code
          <input value={code} onChange={e => setCode(e.target.value)} required autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXXX-XXXXX-XXXXX-XXXXX" />
        </label>}
        <label>{mode === 'reset' ? 'New password' : 'Password'}
          <input type="password" value={password} onChange={e => setPassword(e.target.value)} required minLength={8} maxLength={128}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
        </label>
        {mode !== 'login' && <label>Repeat password
          <input type="password" value={confirm} onChange={e => setConfirm(e.target.value)} required minLength={8} maxLength={128} autoComplete="new-password" />
        </label>}
        {error && <p className="login-error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Please wait…' : signup ? 'Create account' : mode === 'reset' ? 'Set new password' : 'Log in'}</button>
        {mode === 'login' && <button type="button" className="ghost" onClick={() => { setMode('reset'); setError(null) }}>Forgot password?</button>}
        <button type="button" className="ghost" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setError(null) }}>
          {mode === 'login' ? 'New here? Create an account' : 'Back to log in'}
        </button>
        <p className="login-note">
          {signup ? 'No email needed. After signing up you get a recovery code: keep it safe to reset your password if you forget it.'
            : mode === 'reset' ? 'Enter the recovery code you saved when you signed up. Logged-in devices are logged out, and you get a new code.'
            : 'Your chats are private to your account. Nobody sees them unless they log in with your username and password.'}
        </p>
        <Company />
      </form>
    </div>
  )
}

/** The company mark: Cognitiv Tools gears and name (login screen and sidebar). */
export function Company() {
  return (
    <div className="company" aria-label="By Cognitiv Tools">
      <img src="/cognitiv-gears.png" alt="" width="34" height="38" />
      <span><small>by</small> <b>COGNITIV</b> <i>TOOLS</i></span>
    </div>
  )
}
