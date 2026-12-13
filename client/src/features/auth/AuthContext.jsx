import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { authRequest, onUnauthorized } from '../../api/client.js'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [session, setSession] = useState({ status: 'loading', user: null, error: '' })
  const generation = useRef(0)
  const restoreVersion = useRef(0)
  const accountOperation = useRef(null)
  const signOut = useCallback((message = '') => {
    generation.current += 1
    setSession({ status: 'anonymous', user: null, error: message })
  }, [])

  const restore = useCallback(async (signal) => {
    const version = ++restoreVersion.current
    const current = generation.current
    const stale = () => signal?.aborted || version !== restoreVersion.current || current !== generation.current
    setSession(previous => ({ ...previous, status: 'loading', error: '' }))
    try {
      // Wait for account mutations, including any cookie rotation.
      if (accountOperation.current) await accountOperation.current.catch(() => {})
      if (stale()) return
      const { user } = await authRequest('me', { signal })
      if (!stale()) setSession({ status: 'authenticated', user, error: '' })
    } catch (error) {
      if (stale()) return
      if (error.status === 401) signOut()
      else setSession(previous => ({ ...previous, status: 'unavailable', error: error.message }))
    }
  }, [signOut])

  useEffect(() => {
    const controller = new AbortController()
    void restore(controller.signal)
    const unsubscribe = onUnauthorized(signOut)
    // A page restored from the browser's Back/Forward cache must recheck its session.
    const recheck = () => { void restore(controller.signal) }
    window.addEventListener('pageshow', recheck)
    return () => {
      controller.abort()
      unsubscribe()
      window.removeEventListener('pageshow', recheck)
    }
  }, [restore, signOut])

  async function runAccountOperation(operation, { requireSession = true } = {}) {
    const current = generation.current
    const run = async () => {
      if (current !== generation.current) return false
      try {
        return await operation(() => current === generation.current)
      } catch (error) {
        if (current !== generation.current) return false
        if (requireSession && error.status === 401) {
          signOut(error.code === 'PASSWORD_CHANGED_LOGIN_REQUIRED' ? error.message : '')
          return false
        }
        throw error
      }
    }
    const pending = accountOperation.current
    const request = pending ? pending.catch(() => {}).then(run) : run()
    accountOperation.current = request
    try {
      return await request
    } finally {
      if (accountOperation.current === request) accountOperation.current = null
    }
  }

  function authenticate(mode, body) {
    return runAccountOperation(async isCurrent => {
      const { user } = await authRequest(mode, { method: 'POST', body })
      if (!isCurrent()) return false
      generation.current += 1
      setSession({ status: 'authenticated', user, error: '' })
      return true
    }, { requireSession: false })
  }

  function logout() {
    return runAccountOperation(async isCurrent => {
      await authRequest('logout', { method: 'POST' })
      if (isCurrent()) signOut()
    })
  }

  function updateProfile(path, body) {
    return runAccountOperation(async isCurrent => {
      const { user } = await authRequest(path, { method: 'PATCH', body })
      if (!isCurrent()) return false
      setSession(previous => ({ ...previous, user }))
      return true
    })
  }

  const updateName = name => updateProfile('me', { name })
  const updatePhoto = photo => updateProfile('me/photo', { photo })

  function googleChallenge(mode) {
    return runAccountOperation(async () => (
      authRequest('google/challenge', { method: 'POST', body: { mode } })
    ), { requireSession: mode === 'link' })
  }

  function linkGoogle(credential, currentPassword) {
    return runAccountOperation(async isCurrent => {
      const { user } = await authRequest('me/google', { method: 'POST', body: { credential, currentPassword } })
      if (!isCurrent()) return false
      setSession(previous => ({ ...previous, user }))
      return true
    })
  }

  function changePassword(currentPassword, newPassword) {
    return runAccountOperation(async isCurrent => {
      await authRequest('me/password', { method: 'PATCH', body: { currentPassword, newPassword } })
      return isCurrent()
    })
  }

  return <AuthContext.Provider value={{ ...session, restore, authenticate, logout, updateName, updatePhoto, changePassword, googleChallenge, linkGoogle }}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth requires AuthProvider')
  return context
}
