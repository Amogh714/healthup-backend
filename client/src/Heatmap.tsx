import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, errorMessage, localToday, localTz } from './api'

const WEEKS = 12
const DAY_MS = 86_400_000
const ROWS = ['Mon', '', 'Wed', '', 'Fri', '', ''] // label every other row

const toDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)

// 12 weeks, monday on top, last column is this week
const buildDays = (today: string) => {
  const t = Date.parse(today)
  const mondayOffset = (new Date(t).getUTCDay() + 6) % 7
  const start = t - mondayOffset * DAY_MS - (WEEKS - 1) * 7 * DAY_MS
  return Array.from({ length: WEEKS * 7 }, (_, i) => toDay(start + i * DAY_MS))
}

// 0 = none then 3 greens, 3+ is a lot
const level = (count: number) => (count >= 3 ? 3 : count)

export default function Heatmap() {
  const today = localToday()
  const days = useMemo(() => buildDays(today), [today])
  const [counts, setCounts] = useState<Record<string, number> | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setError('')
    setCounts(null)
    try {
      const res = await api.get<{ days: { date: string; count: number }[] }>('/workouts/heatmap', {
        params: { from: days[0], to: today, tz: localTz() },
      })
      setCounts(Object.fromEntries(res.data.days.map((d) => [d.date, d.count])))
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [days, today])

  useEffect(() => {
    load()
  }, [load])

  if (error) {
    return (
      <p className="error" role="alert">
        {error} <button className="link" onClick={load}>Retry</button>
      </p>
    )
  }
  if (!counts) return <p className="muted small">Loading…</p>

  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  const active = Object.keys(counts).length

  return (
    <>
      <div className="heat" role="img" aria-label={`${total} workouts on ${active} days in the last ${WEEKS} weeks`}>
        <div className="heat-days" aria-hidden="true">
          {ROWS.map((label, i) => <span key={i}>{label}</span>)}
        </div>
        <div className="heat-grid" aria-hidden="true">
          {days.map((date) => {
            const count = counts[date] ?? 0
            if (date > today) return <div key={date} className="cell future" />
            return (
              <div
                key={date}
                className={`cell l${level(count)}`}
                title={`${date}: ${count} ${count === 1 ? 'workout' : 'workouts'}`}
              />
            )
          })}
        </div>
      </div>
      <div className="heat-foot">
        <span>{total} {total === 1 ? 'workout' : 'workouts'} · {active} active {active === 1 ? 'day' : 'days'}</span>
        <span className="legend" aria-hidden="true">
          Less
          {[0, 1, 2, 3].map((l) => <span key={l} className={`cell l${l}`} />)}
          More
        </span>
      </div>
    </>
  )
}
