import { useEffect, useState } from 'react'
import { api, setOnSessionExpired } from './api'
import AuthPage from './AuthPage'
import AgentPage from './AgentPage'

export interface User {
  firstName: string
  emailId: string
}

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    setOnSessionExpired(() => setUser(null))
    // After a page reload React state is empty but the cookies are still there,
    // so ask the server who we are. A 401 here silently refreshes via the interceptor.
    api
      .get<User>('/profile')
      .then((res) => setUser(res.data))
      .catch(() => setUser(null))
      .finally(() => setChecking(false))
  }, [])

  const logout = async () => {
    await api.post('/logout').catch(() => {}) // even if it fails, leave the app
    setUser(null)
  }

  if (checking) return <p className="center muted">Loading…</p>
  return user ? <AgentPage user={user} onLogout={logout} /> : <AuthPage onAuthed={setUser} />
}
