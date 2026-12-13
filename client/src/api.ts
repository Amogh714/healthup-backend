import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios'

export const API_URL: string = import.meta.env.VITE_API_URL ?? 'http://localhost:7777'

// The server keeps both tokens in httpOnly cookies, so JavaScript never sees them.
// That is safer than holding the access token in memory (an XSS bug can't read it),
// so the client only keeps the logged-in user in React state and sends cookies along.
export const api = axios.create({ baseURL: API_URL, withCredentials: true })

// The UI registers this so a dead session sends the user back to the login page.
let onSessionExpired: () => void = () => {}
export const setOnSessionExpired = (fn: () => void) => {
  onSessionExpired = fn
}

// Several requests can fail with 401 at the same moment. They must share ONE refresh
// call: the server rotates the refresh token, so a second parallel call would look
// like a stolen token being replayed and log the user out.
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

    original._retried = true // retry each request only once, or a bad session would loop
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
export interface Plan {
  title: string
  rationale: string
  sessions: { day: number; focus: string; exercises: PlanExercise[] }[]
}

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

// POST + abort means EventSource can't be used (it is GET-only), so the stream is read
// by hand: bytes -> text -> blocks separated by a blank line -> { type, data }.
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
    buffer = blocks.pop() ?? '' // the last piece may be half-received
    for (const block of blocks) {
      const type = /^event: (.*)$/m.exec(block)?.[1]
      const data = /^data: (.*)$/m.exec(block)?.[1]
      if (type && data) onEvent({ type, data: JSON.parse(data) } as AgentEvent)
    }
  }
}

export const approvePlan = (planId: string) => api.post('/api/agent/approve', { planId })
