import React, { useEffect, useRef, useState } from 'react'
import { useAuth } from './AuthContext.jsx'
import GoogleButton, { googleClientId } from './GoogleButton.jsx'

function validate(values, registering) {
  const errors = {}
  if (registering && (!values.name.trim() || [...values.name.trim()].length > 80 || !values.name.isWellFormed())) {
    errors.name = 'Enter a name of 1 to 80 characters.'
  }
  const email = values.email.trim()
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'Enter a valid email address.'
  if ([...values.password].length < 8 || [...values.password].length > 128 || !values.password.isWellFormed()) {
    errors.password = 'Enter a password of 8 to 128 characters.'
  }
  if (registering && values.confirmPassword !== values.password) errors.confirmPassword = 'Passwords must match.'
  return errors
}

export default function AuthForm() {
  const { authenticate } = useAuth()
  const [mode, setMode] = useState('login')
  const [showPassword, setShowPassword] = useState(false)
  const [values, setValues] = useState({ name: '', email: '', password: '', confirmPassword: '' })
  const [fields, setFields] = useState({})
  const [message, setMessage] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [googleBusy, setGoogleBusy] = useState(false)
  const [deadlines, setDeadlines] = useState({ login: 0, register: 0 })
  const [now, setNow] = useState(Date.now())
  const submitting = useRef(false)
  const summary = useRef(null)
  const registering = mode === 'register'
  const seconds = Math.max(0, Math.ceil((deadlines[mode] - now) / 1000))

  useEffect(() => {
    if (!seconds) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [seconds])
  useEffect(() => { if (message) summary.current?.focus() }, [message])

  function switchMode(nextMode) {
    setMode(nextMode)
    setShowPassword(false)
    setFields({})
    setMessage('')
    setNotice('')
    setValues(previous => ({ ...previous, password: '', confirmPassword: '' }))
  }

  async function submit(event) {
    event.preventDefault()
    if (submitting.current || Date.now() < deadlines[mode]) return
    const errors = validate(values, registering)
    setFields(errors)
    setMessage('')
    setNotice('')
    if (Object.keys(errors).length) {
      setMessage('Please correct the fields below.')
      return
    }
    submitting.current = true
    setBusy(true)
    try {
      await authenticate(mode, {
        ...(registering ? { name: values.name.trim() } : {}),
        email: values.email.trim().toLowerCase(),
        password: values.password,
      })
    } catch (error) {
      setShowPassword(false)
      setValues(previous => ({ ...previous, password: '', confirmPassword: '' }))
      if (error.code === 'ACCOUNT_CREATED_LOGIN_REQUIRED') {
        setMode('login')
        setFields({})
        setNotice('Your account was created. Please log in to continue.')
      } else {
        setFields(error.fields ?? {})
        setMessage(error.message)
        if (error.code === 'RATE_LIMITED' || error.status === 429) {
          const time = Date.now()
          setNow(time)
          setDeadlines(previous => ({ ...previous, [mode]: time + Math.max(1, error.retryAfter || 60) * 1000 }))
        }
      }
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  async function completeGoogle(credential) {
    if (submitting.current) return false
    submitting.current = true
    setGoogleBusy(true)
    try {
      return await authenticate('google', { credential })
    } finally {
      submitting.current = false
      setGoogleBusy(false)
    }
  }

  function input(name, label, type, autoComplete) {
    const primaryPassword = name === 'password'
    return <div className="auth-field">
      <label className="field-label" htmlFor={name}>{label}</label>
      <div className={primaryPassword ? 'auth-password-control' : undefined}>
        <input className="text-input" id={name} name={name} type={primaryPassword && showPassword ? 'text' : type} autoComplete={autoComplete}
          value={values[name]} required
          aria-invalid={Boolean(fields[name])}
          aria-describedby={[fields[name] ? `${name}-error` : '', registering && primaryPassword ? 'password-help' : ''].filter(Boolean).join(' ') || undefined}
          onChange={event => setValues(previous => ({ ...previous, [name]: event.target.value }))} />
        {primaryPassword && <button className="auth-password-toggle" type="button" aria-controls={name}
          aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(visible => !visible)}>
          {showPassword ? 'Hide' : 'Show'}
        </button>}
      </div>
      {fields[name] && <p className="form-error" id={`${name}-error`}>{fields[name]}</p>}
    </div>
  }

  return <section aria-labelledby="auth-heading">
    <h2 id="auth-heading">{registering ? 'Create an account' : 'Log in'}</h2>
    {notice && <p className="auth-feedback form-success" role="status">{notice}</p>}
    {message && <div className="auth-feedback form-error" role="alert" tabIndex={-1} ref={summary}>
      <p>{message}</p>
      {Object.keys(fields).length > 0 && <ul>{Object.entries(fields).map(([name, error]) =>
        <li key={name}><a href={`#${name}`}>{error}</a></li>)}</ul>}
    </div>}
    <form onSubmit={submit} noValidate aria-busy={busy}>
      <fieldset className="auth-fields" disabled={busy || googleBusy}>
        <legend className="visually-hidden">{registering ? 'Account details' : 'Login details'}</legend>
        {registering && input('name', 'Name', 'text', 'name')}
        {input('email', 'Email', 'email', 'username')}
        {input('password', 'Password', 'password', registering ? 'new-password' : 'current-password')}
        {registering && <p className="hint" id="password-help">Use 8–128 characters.</p>}
        {registering && input('confirmPassword', 'Confirm password', 'password', 'new-password')}
        <button className="button primary full" type="submit" disabled={busy || seconds > 0}>{busy ? 'Please wait…' : registering ? 'Create account' : 'Log in'}</button>
      </fieldset>
    </form>
    {seconds > 0 && <p className="auth-feedback" role="status">Try again in {seconds} seconds.</p>}
    {googleClientId() && <div className="auth-google">
      <GoogleButton mode="signin" disabled={busy} onCredential={completeGoogle} />
    </div>}
    <p className="auth-switch">{registering ? 'Already have an account?' : 'Need an account?'}{' '}
      <button className="link-button" type="button" disabled={busy || googleBusy} onClick={() => switchMode(registering ? 'login' : 'register')}>
        {registering ? 'Log in' : 'Create an account'}
      </button>
    </p>
  </section>
}
