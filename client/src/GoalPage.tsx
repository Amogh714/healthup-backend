import { useEffect, useState, type FormEvent } from 'react'
import { api, errorMessage, localToday, EQUIPMENT_LABELS, EXPERIENCE_LABELS, GOAL_LABELS, type Goal } from './api'

const MAX_NOTES = 300 // same as server

const EMPTY: Goal = {
  goalType: 'strength',
  targetDate: '',
  daysPerWeek: 3,
  equipment: 'full_gym',
  experience: 'beginner',
  notes: '',
}

export default function GoalPage({ onSaved }: { onSaved: () => void }) {
  const [goal, setGoal] = useState<Goal>(EMPTY)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api
      .get<{ goal: Goal | null }>('/api/goal')
      .then((res) => res.data.goal && setGoal(res.data.goal))
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false))
  }, [])

  const set = <K extends keyof Goal>(key: K, value: Goal[K]) => setGoal((g) => ({ ...g, [key]: value }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      await api.put('/api/goal', {
        goalType: goal.goalType,
        targetDate: goal.targetDate,
        daysPerWeek: goal.daysPerWeek,
        equipment: goal.equipment,
        experience: goal.experience,
        notes: goal.notes,
      })
      onSaved()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <p className="center muted">Loading…</p>

  return (
    <main className="page">
      <h1>Your goal</h1>
      <section>
      <form onSubmit={submit}>
        <label>
          Goal
          <select value={goal.goalType} onChange={(e) => set('goalType', e.target.value as Goal['goalType'])}>
            {Object.entries(GOAL_LABELS).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </label>
        <label>
          Target date
          <input type="date" required min={localToday()} value={goal.targetDate} onChange={(e) => set('targetDate', e.target.value)} />
        </label>
        <label>
          Training days per week
          <select value={goal.daysPerWeek} onChange={(e) => set('daysPerWeek', Number(e.target.value))}>
            {[2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label>
          Equipment
          <select value={goal.equipment} onChange={(e) => set('equipment', e.target.value as Goal['equipment'])}>
            {Object.entries(EQUIPMENT_LABELS).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </label>
        <label>
          Experience
          <select value={goal.experience} onChange={(e) => set('experience', e.target.value as Goal['experience'])}>
            {Object.entries(EXPERIENCE_LABELS).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </label>
        <label>
          Notes (optional)
          <textarea rows={3} maxLength={MAX_NOTES} value={goal.notes} onChange={(e) => set('notes', e.target.value)} />
          <span className="muted small">{goal.notes.length}/{MAX_NOTES}</span>
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={saving}>{saving ? 'Saving…' : 'Save goal'}</button>
      </form>
      </section>
    </main>
  )
}
