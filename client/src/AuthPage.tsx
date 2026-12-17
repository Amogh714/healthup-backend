import { useState, type FormEvent } from 'react'
import { api, errorMessage } from './api'
import type { User } from './App'

export default function AuthPage({ onAuthed }: { onAuthed: (u: User) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [form, setForm] = useState({
    firstName: '', lastName: '', emailId: '', password: '', age: '', gender: 'male',
  })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const res =
        mode === 'login'
          ? await api.post<User>('/login', { emailId: form.emailId, password: form.password })
          : await api.post<User>('/signup', { ...form, age: Number(form.age) })
      onAuthed(res.data)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="page auth">
      <h1>Health<span style={{ color: 'var(--accent)' }}>Up</span></h1>
      <form onSubmit={submit}>
        {mode === 'register' && (
          <>
            <input placeholder="First name" value={form.firstName} onChange={set('firstName')} required />
            <input placeholder="Last name" value={form.lastName} onChange={set('lastName')} />
            <input placeholder="Age" type="number" min={6} value={form.age} onChange={set('age')} required />
            <select value={form.gender} onChange={set('gender')}>
              <option value="male">Male</option>
              <option value="female">Female</option>
              <option value="other">Other</option>
            </select>
          </>
        )}
        <input placeholder="Email" type="email" value={form.emailId} onChange={set('emailId')} required />
        <input placeholder="Password" type="password" value={form.password} onChange={set('password')} required />
        {mode === 'register' && <p className="muted small">Use 8+ characters with upper and lower case, a number and a symbol.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Create account'}</button>
      </form>
      <button className="link" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError('') }}>
        {mode === 'login' ? 'New here? Create an account' : 'Have an account? Log in'}
      </button>
    </main>
  )
}
