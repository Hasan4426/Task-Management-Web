import React, { useRef, useState } from 'react'
import { useAuth } from '../features/auth/AuthContext.jsx'
import Avatar from './Avatar.jsx'
import BoardSearch from '../features/boards/BoardSearch.jsx'
import ThemeToggle from './ThemeToggle.jsx'
import NotificationBell from './NotificationBell.jsx'

export default function AppHeader() {
  const { user, logout, updateName } = useAuth()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(null)
  const [busy, setBusy] = useState('')
  const [logoutError, setLogoutError] = useState('')
  const [saveError, setSaveError] = useState(null)
  const [saved, setSaved] = useState(false)
  const pending = useRef(false)

  async function handleSave(event) {
    event.preventDefault()
    if (pending.current) return
    pending.current = true
    setBusy('save')
    setSaveError(null)
    setSaved(false)
    try {
      if (await updateName(draft ?? user.name)) {
        setDraft(null)
        setSaved(true)
      }
    } catch (error) {
      setSaveError(error)
    } finally {
      pending.current = false
      setBusy('')
    }
  }

  async function handleLogout() {
    if (pending.current) return
    pending.current = true
    setBusy('logout')
    setLogoutError('')
    try { await logout() } catch (failure) { setLogoutError(failure.message) }
    finally { pending.current = false; setBusy('') }
  }

  const nameError = saveError?.fields?.name
  return <header className="app-header">
    <a className="app-logo" href="#/">
      <span className="app-logo-mark" aria-hidden="true"><span /><span /></span>
      Task Management
    </a>
    <nav className="app-nav"><a href="#/">Boards</a></nav>
    <BoardSearch />
    <div className="app-tools">
      <ThemeToggle />
      <NotificationBell />
    </div>
    <div className="app-account">
      <button className="avatar-button" aria-label="Account" aria-expanded={open} onClick={() => setOpen(previous => !previous)}>
        <Avatar name={user.name} photo={user.photo} />
      </button>
      {open && <div className="popover account-popover" role="dialog" aria-label="Account">
        <p className="popover-title">Account</p>
        <div className="account-summary">
          <Avatar name={user.name} photo={user.photo} size="lg" />
          <div><strong>{user.name}</strong><br /><span className="muted">{user.email}</span></div>
        </div>
        <form onSubmit={handleSave} aria-busy={busy === 'save'}>
          <p>
            <label className="field-label" htmlFor="display-name">Display name</label>{' '}
            <input className="text-input" id="display-name" name="name" type="text" autoComplete="name" required
              value={draft ?? user.name} readOnly={Boolean(busy)}
              aria-invalid={Boolean(nameError)} aria-describedby={nameError ? 'display-name-error' : undefined}
              onChange={event => {
                setDraft(event.target.value)
                setSaveError(null)
                setSaved(false)
              }} />
          </p>
          {nameError && <p id="display-name-error" className="form-error" role="alert">{nameError}</p>}
          {saveError && !nameError && <p className="form-error" role="alert">Could not save your display name. {saveError.message}</p>}
          <button className="button primary full" type="submit" disabled={Boolean(busy)}>{busy === 'save' ? 'Saving…' : 'Save name'}</button>
        </form>
        {saved && <p className="form-success" role="status">Display name saved.</p>}
        <hr />
        <a className="menu-item account-profile-link" href="#/profile" onClick={() => setOpen(false)}>Profile settings</a>
        {logoutError && <p role="alert" className="form-error">Logout was not confirmed. {logoutError}</p>}
        <button className="menu-item" type="button" disabled={Boolean(busy)} onClick={handleLogout}>
          {busy === 'logout' ? 'Logging out…' : logoutError ? 'Retry logout' : 'Log out'}
        </button>
      </div>}
    </div>
  </header>
}
