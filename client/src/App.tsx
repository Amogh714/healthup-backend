import { useEffect, useState, type ReactElement } from 'react'
import { api, setOnSessionExpired } from './api'
import AuthPage from './AuthPage'
import AgentPage from './AgentPage'
import Dashboard from './Dashboard'
import GoalPage from './GoalPage'
import WorkoutsPage from './WorkoutsPage'
import { CoachIcon, DashboardIcon, GoalIcon, WorkoutsIcon } from './Icons'

export interface User {
  firstName: string
  emailId: string
}

export type Tab = 'dashboard' | 'workouts' | 'coach' | 'goal'
const TABS: { id: Tab; label: string; icon: () => ReactElement }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: DashboardIcon },
  { id: 'workouts', label: 'Workouts', icon: WorkoutsIcon },
  { id: 'coach', label: 'Coach', icon: CoachIcon },
  { id: 'goal', label: 'Goal', icon: GoalIcon },
]

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [checking, setChecking] = useState(true)
  const [tab, setTab] = useState<Tab>('dashboard')

  useEffect(() => {
    setOnSessionExpired(() => setUser(null))
    // after reload state is empty but cookies are there so ask who we are
    api
      .get<User>('/profile')
      .then((res) => setUser(res.data))
      .catch(() => setUser(null))
      .finally(() => setChecking(false))
  }, [])

  const logout = async () => {
    await api.post('/logout').catch(() => {}) // leave even if it fails
    setUser(null)
    setTab('dashboard')
  }

  if (checking) return <p className="center muted">Loading…</p>

  if (!user) {
    return (
      <div className="app">
        <AuthPage onAuthed={setUser} />
        <p className="disclaimer">General fitness information, not medical advice.</p>
      </div>
    )
  }

  return (
    <div className="app">
      <header className="topbar">
        <span className="brand">Health<span>Up</span></span>
        <span className="muted small">
          {user.firstName} · <button className="link" onClick={logout}>Log out</button>
        </span>
      </header>

      {tab === 'dashboard' && <Dashboard onNavigate={setTab} />}
      {tab === 'workouts' && <WorkoutsPage />}
      {tab === 'coach' && <AgentPage />}
      {tab === 'goal' && <GoalPage onSaved={() => setTab('dashboard')} />}

      <p className="disclaimer">
        General fitness information, not medical advice. Talk to a doctor before starting a new programme, and stop if
        something hurts.
      </p>

      <nav className="tabbar" aria-label="Main">
        <div className="tabbar-inner">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
              <Icon />
              {label}
            </button>
          ))}
        </div>
      </nav>
    </div>
  )
}
