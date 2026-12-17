import { useCallback, useEffect, useState } from 'react'
import {
  api, daysUntil, errorMessage, localToday, EQUIPMENT_LABELS, EXPERIENCE_LABELS, GOAL_LABELS, WEEKDAYS,
  type Goal, type PlanDay,
} from './api'
import type { Tab } from './App'
import Heatmap from './Heatmap'

interface Today {
  weekday: number
  plan: { title: string } | null
  session: PlanDay | null
}

export default function Dashboard({ onNavigate }: { onNavigate: (t: Tab) => void }) {
  const [goal, setGoal] = useState<Goal | null>(null)
  const [today, setToday] = useState<Today | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [g, t] = await Promise.all([
        api.get<{ goal: Goal | null }>('/api/goal'),
        api.get<Today>('/api/plan/today', { params: { date: localToday() } }),
      ])
      setGoal(g.data.goal)
      setToday(t.data)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  if (loading) return <p className="center muted">Loading…</p>
  if (error) {
    return (
      <main className="page">
        <section>
          <p className="error" role="alert">{error} <button className="link" onClick={load}>Retry</button></p>
        </section>
      </main>
    )
  }

  const left = goal ? daysUntil(goal.targetDate) : 0

  return (
    <main className="page">
      {!goal ? (
        <section className="hero">
          <p>Set a goal and the coach will build your weekly plan around it.</p>
          <button className="primary" onClick={() => onNavigate('goal')}>Set my goal</button>
        </section>
      ) : (
        <section className="hero">
          {left >= 0 ? (
            <>
              <div className="big">{left}</div>
              <div className="unit">{left === 1 ? 'day' : 'days'} to go · {goal.targetDate}</div>
            </>
          ) : (
            <div className="muted">Your goal date ({goal.targetDate}) has passed. Set a new goal.</div>
          )}
          <div className="chips">
            <span className="chip">{GOAL_LABELS[goal.goalType]}</span>
            <span className="chip">{goal.daysPerWeek} days a week</span>
            <span className="chip">{EQUIPMENT_LABELS[goal.equipment]}</span>
            <span className="chip">{EXPERIENCE_LABELS[goal.experience]}</span>
          </div>
        </section>
      )}

      <section>
        <h2>Today</h2>
        {!today?.plan ? (
          <>
            <p className="muted">You have no active plan yet.</p>
            <button className="primary" onClick={() => onNavigate('coach')}>Build one with the coach</button>
          </>
        ) : today.session ? (
          <>
            <div className="session-title">{WEEKDAYS[today.weekday - 1]} · {today.session.focus}</div>
            <div className="muted small">{today.plan.title}</div>
            <ul className="list">
              {today.session.exercises.map((x, i) => (
                <li key={i}>
                  <span>{x.name}</span>
                  <span>{x.sets} × {x.reps}{x.weightKg > 0 ? ` @ ${x.weightKg} kg` : ''}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p>Rest day. Recover well. <span className="muted small">({today.plan.title})</span></p>
        )}
      </section>

      <section>
        <h2>Consistency · last 12 weeks</h2>
        <Heatmap />
      </section>
    </main>
  )
}
