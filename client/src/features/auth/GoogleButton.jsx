import React, { useEffect, useRef, useState } from 'react'
import { useAuth } from './AuthContext.jsx'

const googleScript = 'https://accounts.google.com/gsi/client'
let scriptLoad

export function googleClientId() {
  return import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim()
}

function loadIdentityServices() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id)
  if (scriptLoad) return scriptLoad

  scriptLoad = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = googleScript
    script.async = true

    function fail() {
      window.clearTimeout(timeout)
      script.remove()
      reject(new Error('Google sign-in could not load. Please try again.'))
    }

    const timeout = window.setTimeout(fail, 10000)
    script.addEventListener('error', fail, { once: true })
    script.addEventListener('load', () => {
      window.clearTimeout(timeout)
      const identity = window.google?.accounts?.id
      if (identity) resolve(identity)
      else fail()
    }, { once: true })
    document.head.append(script)
  }).catch(error => {
    scriptLoad = undefined
    throw error
  })
  return scriptLoad
}

export default function GoogleButton({ mode, onCredential, disabled = false }) {
  const { googleChallenge } = useAuth()
  const clientId = googleClientId()
  const mount = useRef(null)
  const latest = useRef({ googleChallenge, onCredential, disabled })
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState({ status: 'loading', error: '' })

  useEffect(() => {
    latest.current = { googleChallenge, onCredential, disabled }
  }, [googleChallenge, onCredential, disabled])

  useEffect(() => {
    if (!clientId) return
    let active = true
    let submitted = false
    const host = mount.current

    async function complete(credential) {
      if (!active || submitted || latest.current.disabled) return
      submitted = true
      setState({ status: 'submitting', error: '' })
      try {
        if (typeof credential !== 'string' || !credential) {
          throw new Error('Google did not complete sign-in. Please try again.')
        }
        const accepted = await latest.current.onCredential(credential)
        if (active && accepted === false) {
          setState({ status: 'error', error: 'Google sign-in could not finish. Please try again.' })
        }
      } catch (error) {
        if (active) setState({ status: 'error', error: error.message })
      }
    }

    async function prepare() {
      setState({ status: 'loading', error: '' })
      try {
        const identity = await loadIdentityServices()
        if (!active) return
        const result = await latest.current.googleChallenge(mode)
        if (!active) return
        if (!result?.nonce) throw new Error('Google sign-in could not start. Please try again.')

        identity.initialize({
          client_id: clientId,
          nonce: result.nonce,
          ux_mode: 'popup',
          use_fedcm_for_button: true,
          callback: response => void complete(response?.credential),
        })
        identity.renderButton(host, {
          type: 'standard', theme: 'outline', size: 'large', text: 'continue_with', width: '225', locale: 'en',
        })
        setState({ status: 'ready', error: '' })
      } catch (error) {
        if (active) setState({ status: 'error', error: error.message })
      }
    }

    void prepare()
    return () => {
      active = false
      host.replaceChildren()
    }
  }, [attempt, clientId, mode])

  if (!clientId) return null

  return <div className="google-action">
    <div ref={mount} hidden={state.status === 'submitting' || state.status === 'error'} inert={disabled} />
    {state.status === 'loading' && <p className="hint" role="status">Loading Google sign-in…</p>}
    {state.status === 'submitting' && <p className="hint" role="status">
      {mode === 'link' ? 'Linking your Google account…' : 'Signing in with Google…'}
    </p>}
    {state.status === 'error' && <div>
      <p className="form-error" role="alert">{state.error}</p>
      <button className="button subtle" type="button" onClick={() => setAttempt(previous => previous + 1)}>Retry Google</button>
    </div>}
  </div>
}
