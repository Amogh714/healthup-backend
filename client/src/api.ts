import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios'

export const API_URL: string = import.meta.env.VITE_API_URL ?? 'http://localhost:7777'

// The server keeps both tokens in httpOnly cookies, so JavaScript never sees them.
// cookies are safer than keeping the token in memory (xss cant read them)
// so the client only keeps the user in state
export const api = axios.create({ baseURL: API_URL, withCredentials: true })

// ui sets this so a dead session goes back to login
let onSessionExpired: () => void = () => {}
export const setOnSessionExpired = (fn: () => void) => {
  onSessionExpired = fn
}

// many requests can 401 together, they must share ONE refresh call
// server rotates the refresh token so a 2nd parallel call looks like a replay and logs me out
let refreshing: Promise<void> | null = null
export const refreshSession = (): Promise<void> => {
  refreshing ??= api
    .post('/refresh')
    .then(() => undefined)
    .finally(() => {
      refreshing = null
    })
  return refreshing
}

const NO_REFRESH = ['/login', '/signup', '/refresh']
type Retryable = InternalAxiosRequestConfig & { _retried?: boolean }

api.interceptors.response.use(
  (res) => res,
  async (error: AxiosError) => {
    const original = error.config as Retryable | undefined
    const expired = error.response?.status === 401 && original && !original._retried
    if (!expired || NO_REFRESH.includes(original.url ?? '')) return Promise.reject(error)

    original._retried = true // retry only once or it loops
    try {
      await refreshSession()
    } catch {
      onSessionExpired()
      return Promise.reject(error)
    }
    return api(original)
  },
)

export const errorMessage = (err: unknown): string => {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data
    if (typeof data === 'string' && data) return data
    if (data && typeof data === 'object' && 'message' in data) return String(data.message)
    if (!err.response) return 'Cannot reach the server. Is it running?'
  }
  return err instanceof Error ? err.message : 'Something went wrong'
}

// ---- agent streaming ----
export interface PlanExercise { name: string; sets: number; reps: number; weightKg: number }
export interface PlanDay { weekday: number; focus: string; exercises: PlanExercise[] }
export interface Plan {
  title: string
  rationale: string
  split: PlanDay[] // repeats every week; weekday 1 = Monday ... 7 = Sunday
}

export const GOAL_LABELS = {
  fat_loss: 'Fat loss',
  muscle_gain: 'Muscle gain',
  strength: 'Strength',
  recomposition: 'Recomposition',
} as const
export const EQUIPMENT_LABELS = {
  full_gym: 'Full gym',
  home_dumbbells: 'Home (dumbbells)',
  bodyweight_only: 'Bodyweight only',
} as const
export const EXPERIENCE_LABELS = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' } as const
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export interface Goal {
  goalType: keyof typeof GOAL_LABELS
  targetDate: string // YYYY-MM-DD
  daysPerWeek: number
  equipment: keyof typeof EQUIPMENT_LABELS
  experience: keyof typeof EXPERIENCE_LABELS
  notes: string
}

// today as YYYY-MM-DD in my timezone
export const localToday = () => new Date().toLocaleDateString('en-CA')

// timezone name like Asia/Kolkata, server needs it to pick the day of a workout
export const localTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone

export interface WorkoutSet { weight: number | null; reps: number | null; done: boolean }
export interface Workout {
  _id: string
  title: string
  startedAt: string
  finishedAt: string | null
  exercises: { name: string; sets: WorkoutSet[] }[]
}

export const daysUntil =(date: string) => Math.round((Date.parse(date) - Date.parse(localToday())) / 86_400_000)

export type AgentEvent =
  | { type: 'step_start'; data: { step: number; maxSteps: number } }
  | { type: 'text'; data: { delta: string } }
  | { type: 'tool_call'; data: { id: string; name: string; args: unknown } }
  | { type: 'tool_result'; data: { id: string; name: string; output: unknown } }
  | { type: 'tool_error'; data: { id: string; name: string; error: string } }
  | { type: 'plan_pending'; data: { planId: string; plan: Plan } }
  | { type: 'error'; data: { message: string } }
  | { type: 'done'; data: { aborted?: boolean; steps: number; stoppedBy?: 'model' | 'step_limit' } }

const post = (prompt: string, signal: AbortSignal) =>
  fetch(`${API_URL}/api/agent/run`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt }),
    signal,
  })

// post + abort so no EventSource (get only), reading the stream by hand
// bytes -> text -> blocks split by blank line -> {type,data}
export const streamAgent = async (prompt: string, signal: AbortSignal, onEvent: (e: AgentEvent) => void) => {
  let res = await post(prompt, signal)
  if (res.status === 401) {
    // access token expired: refresh once, then retry
    await refreshSession().catch(() => {
      onSessionExpired()
      throw new Error('Your session expired. Please log in again.')
    })
    res = await post(prompt, signal)
  }
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => null)
    throw new Error(body?.message ?? `Request failed (${res.status})`)
  }

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += value
    const blocks = buffer.split('\n\n')
    buffer = blocks.pop() ?? '' // last piece may be half done
    for (const block of blocks) {
      const type = /^event: (.*)$/m.exec(block)?.[1]
      const data = /^data: (.*)$/m.exec(block)?.[1]
      if (type && data) onEvent({ type, data: JSON.parse(data) } as AgentEvent)
    }
  }
}

export const approvePlan = (planId: string) => api.post('/api/agent/approve', { planId })
