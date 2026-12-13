import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/kalam/400.css'
import '@fontsource/kalam/700.css'
import './index.css'
import App from './App.tsx'
import Login from './Login.tsx'
import { api } from './store'

// The claude.ai artifact preview has no server, so it runs without accounts (chats in localStorage).
const preview = 'claude' in window

function Root() {
  const [user, setUser] = useState<string | null | undefined>(undefined) // undefined: still checking the session
  useEffect(() => {
    if (preview) return
    api('/api/me').then(r => (r.ok ? r.json() : null)).then(b => setUser(b?.username ?? null), () => setUser(null))
    const out = () => setUser(null)
    addEventListener('arcax-logged-out', out)
    return () => removeEventListener('arcax-logged-out', out)
  }, [])
  if (preview) return <App user={null} onLogout={() => {}} />
  if (user === undefined) return <div className="login"><div className="orb" aria-label="Loading" /></div>
  if (!user) return <Login onDone={setUser} />
  // key: each account gets a fresh app with its own chats and settings.
  return <App key={user} user={user} onLogout={() => setUser(null)} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
