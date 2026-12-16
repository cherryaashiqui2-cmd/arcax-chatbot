import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/kalam/400.css'
import '@fontsource/kalam/700.css'
import '@fontsource-variable/plus-jakarta-sans'
import './index.css'
import App from './App.tsx'
import Login, { RecoveryCode } from './Login.tsx'
import { api, applyTheme } from './store'
import type { Profile } from '../shared/profile'

// Follow the device's light/dark setting from the first paint (the app may override it per account in Settings).
const sysDark = matchMedia('(prefers-color-scheme: dark)')
applyTheme(sysDark.matches)
sysDark.addEventListener('change', e => { if (!document.documentElement.dataset.locked) applyTheme(e.matches) })

// offline support and instant repeat visits (public/sw.js)
if ('serviceWorker' in navigator && location.protocol === 'https:') addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => {}))

// Unexpected app errors go to the server log (message and place only, no chat text), so bugs on students' phones get seen.
let reported = 0
const report = (message: string, where: string) => {
  if (reported++ >= 5) return
  void fetch('/api/log', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: message.slice(0, 300), where: where.slice(0, 300), page: location.pathname }), keepalive: true }).catch(() => {})
}
addEventListener('error', e => report(String(e.message), `${e.filename}:${e.lineno}:${e.colno}`))
addEventListener('unhandledrejection', e => (e.reason as Error)?.name !== 'AbortError' && report(String((e.reason as Error)?.message ?? e.reason), String((e.reason as Error)?.stack ?? '').split('\n')[1] ?? ''))

// The claude.ai artifact preview has no server, so it runs without accounts (chats in localStorage).
const preview = 'claude' in window

export interface Me { username: string; profile: Profile | null; hasRecovery: boolean }

function Root() {
  const [me, setMe] = useState<Me | null | undefined>(undefined) // undefined: still checking the session
  const [code, setCode] = useState<string | null>(null) // a new recovery code to show once
  const [offline, setOffline] = useState(false)
  const load = () => api('/api/me').then(r => (r.ok ? r.json() : null)).then(b => { setOffline(false); setMe(b?.username ? b : null) }, () => { setOffline(true); setMe(null) })
  useEffect(() => {
    if (preview) return
    void load()
    const out = () => setMe(null)
    addEventListener('arcax-logged-out', out); addEventListener('online', load)
    return () => { removeEventListener('arcax-logged-out', out); removeEventListener('online', load) }
  }, [])
  if (preview) return <App me={{ username: '', profile: null, hasRecovery: true }} onLogout={() => {}} />
  if (me === undefined) return <div className="login"><div className="loader" aria-label="Loading" /></div>
  if (!me && offline) return <div className="login"><div className="card center"><h2>📶 You're offline</h2><p className="muted">XPLNR needs the internet to think. Check your connection and try again.</p><button className="primary" onClick={() => void load()}>Try again</button></div></div>
  if (!me) return <Login onDone={(_, recovery) => { setCode(recovery ?? null); void load() }} />
  if (code) return <div className="login"><RecoveryCode code={code} onDone={() => setCode(null)} /></div>
  // key: each account gets a fresh app with its own chats and settings.
  return <App key={me.username} me={me} onLogout={() => setMe(null)} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
