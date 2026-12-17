import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { api, errorMessage, localToday, type Workout } from './api'

// same limits as the zod schemas on the server
const MAX_TITLE = 60
const MAX_NAME = 60
const MAX_EXERCISES = 30
const MAX_SETS = 30
const MAX_VALUE = 1000
const MAX_BACKDATE_DAYS = 366
const DAY_MS = 86_400_000

interface SetDraft { weight: string; reps: string }
interface Previous { date: string | null; sets: { weight: number | null; reps: number | null }[] }
interface ExerciseDraft { key: number; name: string; sets: SetDraft[]; prev: Previous | 'loading' | null }

const emptySet = (): SetDraft => ({ weight: '', reps: '' })

// first problem with the form or null, server checks again anyway
const validateForm = (date: string, title: string, exercises: ExerciseDraft[]): string | null => {
  const today = localToday()
  if (!date) return 'Pick a date.'
  if (date > today) return 'The date cannot be in the future.'
  if ((Date.parse(today) - Date.parse(date)) / DAY_MS > MAX_BACKDATE_DAYS) return 'The date must be within the last year.'
  if (title.length > MAX_TITLE) return `The title can be at most ${MAX_TITLE} characters.`
  if (exercises.length === 0) return 'Add at least one exercise.'
  if (exercises.length > MAX_EXERCISES) return `At most ${MAX_EXERCISES} exercises.`

  for (const [i, ex] of exercises.entries()) {
    const name = ex.name.trim()
    if (!name) return `Exercise ${i + 1} needs a name.`
    if (name.length > MAX_NAME) return `"${name.slice(0, 20)}…" is longer than ${MAX_NAME} characters.`
    if (ex.sets.length === 0) return `${name} needs at least one set.`
    if (ex.sets.length > MAX_SETS) return `${name} can have at most ${MAX_SETS} sets.`
    for (const [j, s] of ex.sets.entries()) {
      if (s.weight.trim() === '' || s.reps.trim() === '') return `${name}, set ${j + 1}: fill in weight and reps.`
      const weight = Number(s.weight)
      const reps = Number(s.reps)
      if (!Number.isFinite(weight) || weight < 0 || weight > MAX_VALUE) return `${name}, set ${j + 1}: weight must be 0-${MAX_VALUE} kg.`
      if (!Number.isInteger(reps) || reps < 0 || reps > MAX_VALUE) return `${name}, set ${j + 1}: reps must be a whole number, 0-${MAX_VALUE}.`
    }
  }
  return null
}

const formatDay = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })

export default function WorkoutsPage() {
  const nextKey = useRef(1)
  const newExercise = (): ExerciseDraft => ({ key: nextKey.current++, name: '', sets: [emptySet()], prev: null })

  const [date, setDate] = useState(localToday())
  const [title, setTitle] = useState('')
  const [exercises, setExercises] = useState<ExerciseDraft[]>(() => [newExercise()])
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [refresh, setRefresh] = useState(0)

  const updateExercise = (key: number, patch: (e: ExerciseDraft) => ExerciseDraft) =>
    setExercises((list) => list.map((e) => (e.key === key ? patch(e) : e)))

  // what i lifted last time for this exercise
  const loadPrevious = async (key: number, name: string) => {
    const exercise = name.trim()
    if (!exercise) return updateExercise(key, (e) => ({ ...e, prev: null }))
    updateExercise(key, (e) => ({ ...e, prev: 'loading' }))
    try {
      const res = await api.get<Previous>('/workouts/previous', { params: { exercise } })
      updateExercise(key, (e) => ({ ...e, prev: res.data }))
    } catch {
      updateExercise(key, (e) => ({ ...e, prev: null })) // missing hint should not block logging
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setSaved(false)
    const problem = validateForm(date, title, exercises)
    setFormError(problem ?? '')
    if (problem) return

    setSaving(true)
    try {
      // post starts the workout, put saves it. if put fails delete the empty one
      const created = await api.post<{ workout: Workout }>('/workouts', {
        title: title.trim() || undefined,
        date: date === localToday() ? undefined : date,
      })
      const id = created.data.workout._id
      try {
        await api.put(`/workouts/${id}`, {
          exercises: exercises.map((ex) => ({
            name: ex.name.trim(),
            sets: ex.sets.map((s) => ({ weight: Number(s.weight), reps: Number(s.reps), done: true })),
          })),
          finished: true,
        })
      } catch (err) {
        await api.delete(`/workouts/${id}`).catch(() => {})
        throw err
      }
      setTitle('')
      setDate(localToday())
      setExercises([newExercise()])
      setSaved(true)
      setRefresh((n) => n + 1)
    } catch (err) {
      setFormError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="page">
      <h1>Workouts</h1>

      <section>
        <h2>Log workout</h2>
        <form onSubmit={submit} noValidate>
          <div className="row" style={{ margin: 0, alignItems: 'flex-end' }}>
            <label style={{ flex: 1 }}>
              Date
              <input type="date" value={date} max={localToday()} onChange={(e) => setDate(e.target.value)} />
            </label>
            <label style={{ flex: 2 }}>
              Title (optional)
              <input value={title} maxLength={MAX_TITLE} placeholder="Push day" onChange={(e) => setTitle(e.target.value)} />
            </label>
          </div>

          {exercises.map((ex, i) => {
            const prev = ex.prev && ex.prev !== 'loading' ? ex.prev : null
            return (
              <div className="exercise" key={ex.key}>
                <div className="exercise-head">
                  <input
                    aria-label={`Exercise ${i + 1} name`}
                    placeholder="Exercise, e.g. Bench press"
                    maxLength={MAX_NAME}
                    value={ex.name}
                    onChange={(e) => updateExercise(ex.key, (x) => ({ ...x, name: e.target.value }))}
                    onBlur={(e) => loadPrevious(ex.key, e.target.value)}
                  />
                  {exercises.length > 1 && (
                    <button type="button" className="small" aria-label={`Remove exercise ${i + 1}`} onClick={() => setExercises((l) => l.filter((x) => x.key !== ex.key))}>
                      ✕
                    </button>
                  )}
                </div>

                {ex.prev === 'loading' && <div className="prev">Looking up last time…</div>}
                {prev && (
                  <div className="prev">
                    {prev.date && prev.sets.length > 0 ? (
                      <>
                        <strong>Last time · {formatDay(prev.date)}</strong>{' '}
                        {prev.sets.map((s) => `${s.weight ?? '–'} × ${s.reps ?? '–'}`).join(' · ')}
                      </>
                    ) : (
                      'No previous session for this exercise.'
                    )}
                  </div>
                )}

                <div className="set-head"><span>Set</span><span>kg</span><span>Reps</span><span /></div>
                {ex.sets.map((s, j) => (
                  <div className="set-row" key={j}>
                    <span className="n">{j + 1}</span>
                    <input
                      aria-label={`${ex.name || 'Exercise'} set ${j + 1} weight in kg`}
                      inputMode="decimal"
                      placeholder={prev?.sets[j]?.weight?.toString() ?? '0'}
                      value={s.weight}
                      onChange={(e) => updateExercise(ex.key, (x) => ({ ...x, sets: x.sets.map((y, k) => (k === j ? { ...y, weight: e.target.value } : y)) }))}
                    />
                    <input
                      aria-label={`${ex.name || 'Exercise'} set ${j + 1} reps`}
                      inputMode="numeric"
                      placeholder={prev?.sets[j]?.reps?.toString() ?? '0'}
                      value={s.reps}
                      onChange={(e) => updateExercise(ex.key, (x) => ({ ...x, sets: x.sets.map((y, k) => (k === j ? { ...y, reps: e.target.value } : y)) }))}
                    />
                    <button
                      type="button"
                      disabled={ex.sets.length === 1}
                      aria-label={`Remove set ${j + 1}`}
                      onClick={() => updateExercise(ex.key, (x) => ({ ...x, sets: x.sets.filter((_, k) => k !== j) }))}
                    >
                      −
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="small"
                  disabled={ex.sets.length >= MAX_SETS}
                  onClick={() => updateExercise(ex.key, (x) => ({ ...x, sets: [...x.sets, emptySet()] }))}
                >
                  + Add set
                </button>
              </div>
            )
          })}

          <button type="button" disabled={exercises.length >= MAX_EXERCISES} onClick={() => setExercises((l) => [...l, newExercise()])}>
            + Add exercise
          </button>

          {formError && <p className="error" role="alert">{formError}</p>}
          {saved && <p className="ok" role="status">Workout saved ✓</p>}
          <button className="primary" disabled={saving}>{saving ? 'Saving…' : 'Save workout'}</button>
        </form>
      </section>

      <RecentWorkouts refresh={refresh} />
    </main>
  )
}

function RecentWorkouts({ refresh }: { refresh: number }) {
  const [workouts, setWorkouts] = useState<Workout[] | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setError('')
    try {
      const res = await api.get<{ workouts: Workout[] }>('/workouts', { params: { limit: 10 } })
      setWorkouts(res.data.workouts)
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [])

  useEffect(() => {
    load()
  }, [load, refresh])

  return (
    <section>
      <h2>Recent workouts</h2>
      {error ? (
        <p className="error" role="alert">{error} <button className="link" onClick={load}>Retry</button></p>
      ) : !workouts ? (
        <p className="muted small">Loading…</p>
      ) : workouts.length === 0 ? (
        <p className="muted">No workouts yet. Log your first one above.</p>
      ) : (
        workouts.map((w) => {
          const sets = w.exercises.reduce((n, ex) => n + ex.sets.length, 0)
          return (
            <details className="workout-item" key={w._id}>
              <summary>
                <span><strong>{w.title}</strong> <span className="muted small">{formatDay(w.startedAt)}</span></span>
                <span className="muted small">{w.exercises.length} ex · {sets} sets</span>
              </summary>
              <ul>
                {w.exercises.map((ex, i) => (
                  <li key={i}>
                    {ex.name}: {ex.sets.map((s) => `${s.weight ?? '–'}×${s.reps ?? '–'}`).join(', ') || 'no sets'}
                  </li>
                ))}
              </ul>
            </details>
          )
        })
      )}
    </section>
  )
}
