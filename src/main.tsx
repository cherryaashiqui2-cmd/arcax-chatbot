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

// The claude.ai artifact preview has no server, so it runs without accounts (chats in localStorage).
const preview = 'claude' in window

export interface Me { username: string; profile: Profile | null; hasRecovery: boolean }

function Root() {
  const [me, setMe] = useState<Me | null | undefined>(undefined) // undefined: still checking the session
  const [code, setCode] = useState<string | null>(null) // a new recovery code to show once
  const load = () => api('/api/me').then(r => (r.ok ? r.json() : null)).then(b => setMe(b?.username ? b : null), () => setMe(null))
  useEffect(() => {
    if (preview) return
    void load()
    const out = () => setMe(null)
    addEventListener('arcax-logged-out', out)
    return () => removeEventListener('arcax-logged-out', out)
  }, [])
  if (preview) return <App me={{ username: '', profile: null, hasRecovery: true }} onLogout={() => {}} />
  if (me === undefined) return <div className="login"><div className="loader" aria-label="Loading" /></div>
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
