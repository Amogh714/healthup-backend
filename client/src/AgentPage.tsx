import { useRef, useState } from 'react'
import { approvePlan, errorMessage, streamAgent, type AgentEvent, type Plan } from './api'
import type { User } from './App'

type Item =
  | { kind: 'step'; step: number; maxSteps: number }
  | { kind: 'tool'; id: string; name: string; args: unknown; status: 'running' | 'ok' | 'error'; result?: unknown }

type Status = 'idle' | 'running' | 'done' | 'stopped' | 'error'
type PlanState = 'pending' | 'saving' | 'saved' | 'rejected'

const DEFAULT_PROMPT = 'My bench has stalled, plan my next 2 weeks.'
const MAX_PROMPT = 500 // same cap as the server

export default function AgentPage({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [prompt, setPrompt] = useState(DEFAULT_PROMPT)
  const [status, setStatus] = useState<Status>('idle')
  const [text, setText] = useState('')
  const [items, setItems] = useState<Item[]>([])
  const [proposal, setProposal] = useState<{ planId: string; plan: Plan } | null>(null)
  const [planState, setPlanState] = useState<PlanState>('pending')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const controller = useRef<AbortController | null>(null)

  // Turns one server event into UI state. Updates are functional because events
  // arrive faster than React re-renders.
  const handle = (e: AgentEvent) => {
    switch (e.type) {
      case 'step_start':
        setItems((l) => [...l, { kind: 'step', step: e.data.step, maxSteps: e.data.maxSteps }])
        break
      case 'text':
        setText((t) => t + e.data.delta)
        break
      case 'tool_call':
        setItems((l) => [...l, { kind: 'tool', id: e.data.id, name: e.data.name, args: e.data.args, status: 'running' }])
        break
      case 'tool_result':
        setItems((l) => l.map((i) => (i.kind === 'tool' && i.id === e.data.id ? { ...i, status: 'ok', result: e.data.output } : i)))
        break
      case 'tool_error':
        setItems((l) => l.map((i) => (i.kind === 'tool' && i.id === e.data.id ? { ...i, status: 'error', result: e.data.error } : i)))
        break
      case 'plan_pending':
        setProposal(e.data)
        setPlanState('pending')
        break
      case 'error':
        setError(e.data.message)
        setStatus('error')
        break
      case 'done':
        if (e.data.stoppedBy === 'step_limit') setNotice('The coach hit its step limit before finishing.')
        setStatus((s) => (s === 'error' ? s : 'done'))
        break
    }
  }

  const send = async (promptToSend: string) => {
    const ctrl = new AbortController()
    controller.current = ctrl
    setStatus('running')
    setText('')
    setItems([])
    setProposal(null)
    setError('')
    setNotice('')

    try {
      await streamAgent(promptToSend, ctrl.signal, handle)
      // The stream closed without a "done" or "error" event: the connection dropped.
      setStatus((s) => {
        if (s !== 'running') return s
        setError('The connection was lost before the coach finished.')
        return 'error'
      })
    } catch (err) {
      if (ctrl.signal.aborted) setStatus('stopped')
      else {
        setError(errorMessage(err))
        setStatus('error')
      }
    }
  }

  const stop = () => controller.current?.abort()

  const approve = async () => {
    if (!proposal) return
    setPlanState('saving')
    setError('')
    try {
      await approvePlan(proposal.planId)
      setPlanState('saved')
    } catch (err) {
      setError(errorMessage(err))
      setPlanState('pending')
    }
  }

  const running = status === 'running'

  return (
    <main className="card">
      <header className="bar">
        <h1>Training Coach</h1>
        <span className="muted small">
          {user.firstName} · <button className="link" onClick={onLogout}>Log out</button>
        </span>
      </header>

      <textarea
        value={prompt}
        maxLength={MAX_PROMPT}
        rows={3}
        disabled={running}
        onChange={(e) => setPrompt(e.target.value)}
        aria-label="Ask the coach"
      />
      <div className="row">
        <span className="muted small">{prompt.length}/{MAX_PROMPT}</span>
        {running ? (
          <button className="danger" onClick={stop}>Stop</button>
        ) : (
          <button className="primary" disabled={!prompt.trim()} onClick={() => send(prompt.trim())}>Send</button>
        )}
      </div>

      {running && !text && items.length === 0 && <p className="muted">Coach is thinking…</p>}
      {status === 'stopped' && <p className="muted">Stopped.</p>}
      {notice && <p className="muted">{notice}</p>}
      {error && (
        <p className="error" role="alert">
          {error} {status === 'error' && <button className="link" onClick={() => send(prompt.trim())}>Retry</button>}
        </p>
      )}

      {items.length > 0 && (
        <section>
          <h2>What the coach did</h2>
          <ol className="timeline">
            {items.map((item, i) =>
              item.kind === 'step' ? (
                <li key={i} className="step">Step {item.step} of {item.maxSteps}</li>
              ) : (
                <li key={i} className={`tool ${item.status}`}>
                  <strong>{item.name}</strong>{' '}
                  <span className="muted small">
                    {item.status === 'running' ? 'running…' : item.status === 'ok' ? 'done' : 'failed'}
                  </span>
                  <details>
                    <summary>Details</summary>
                    <pre>{JSON.stringify({ args: item.args, result: item.result }, null, 2)}</pre>
                  </details>
                </li>
              ),
            )}
          </ol>
        </section>
      )}

      {text && (
        <section>
          <h2>Coach</h2>
          <p className="reply">{text}</p>
        </section>
      )}

      {proposal && planState !== 'rejected' && (
        <section className="plan">
          <h2>{proposal.plan.title}</h2>
          <p>{proposal.plan.rationale}</p>
          <ul>
            {proposal.plan.sessions.map((s) => (
              <li key={s.day}>
                <strong>Day {s.day} · {s.focus}</strong>
                <br />
                {s.exercises.map((x) => `${x.name} ${x.sets}×${x.reps} @ ${x.weightKg} kg`).join(', ')}
              </li>
            ))}
          </ul>
          {planState === 'saved' ? (
            <p className="ok">Plan saved ✓</p>
          ) : (
            <div className="row">
              <button className="primary" disabled={planState === 'saving'} onClick={approve}>
                {planState === 'saving' ? 'Saving…' : 'Approve & save'}
              </button>
              <button disabled={planState === 'saving'} onClick={() => setPlanState('rejected')}>Reject</button>
            </div>
          )}
        </section>
      )}
      {planState === 'rejected' && <p className="muted">Plan rejected. Nothing was saved.</p>}
    </main>
  )
}
