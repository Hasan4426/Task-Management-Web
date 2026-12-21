import React, { useCallback, useEffect, useRef, useState } from 'react'
import Avatar from './Avatar.jsx'
import { navigate } from '../router.js'
import { useRealtime } from '../api/realtime.js'
import { backgroundColor } from '../features/boards/backgrounds.js'
import { acceptInvitation, declineInvitation, listMyInvitations } from '../features/boards/boardsApi.js'
import { INVITATIONS_CHANGED, notifyInvitationsChanged } from '../features/boards/invitationEvents.js'

const DAY_MS = 24 * 60 * 60 * 1000

function expiryText(expiresAt) {
  const days = Math.ceil((new Date(expiresAt).getTime() - Date.now()) / DAY_MS)
  if (days <= 0) return 'Expires today'
  if (days === 1) return 'Expires tomorrow'
  return `Expires in ${days} days`
}

// Bell in the header. Today every notification is a board invitation: when someone invites
// you to a board it appears here live, with Accept and Decline.
export default function NotificationBell() {
  const [open, setOpen] = useState(false)
  const [invitations, setInvitations] = useState([])
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(null)
  const [errors, setErrors] = useState({})
  const wrapper = useRef(null)

  const load = useCallback(async (signal) => {
    try {
      const { invitations: pending } = await listMyInvitations(signal)
      setInvitations(pending ?? [])
      setLoadError('')
    } catch (failure) {
      if (signal?.aborted || failure.name === 'AbortError') return
      setLoadError(failure.message)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load])

  const reload = useCallback(() => { void load() }, [load])
  useRealtime({ 'invitations:changed': reload, onReconnect: reload })

  // The dashboard answered an invitation: refresh our copy.
  useEffect(() => {
    const onChanged = (event) => { if (event.detail?.source !== 'bell') reload() }
    window.addEventListener(INVITATIONS_CHANGED, onChanged)
    return () => window.removeEventListener(INVITATIONS_CHANGED, onChanged)
  }, [reload])

  useEffect(() => {
    if (!open) return undefined
    const onPointer = (event) => { if (!wrapper.current?.contains(event.target)) setOpen(false) }
    const onKey = (event) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onPointer)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const remove = (invitation) => setInvitations((list) => list.filter((item) => item.id !== invitation.id))

  async function respond(invitation, accept) {
    setBusy({ id: invitation.id, action: accept ? 'accept' : 'decline' })
    setErrors(({ [invitation.id]: _old, ...rest }) => rest)
    try {
      if (accept) {
        const { board } = await acceptInvitation(invitation.id)
        remove(invitation)
        notifyInvitationsChanged('bell')
        setOpen(false)
        navigate(`/b/${board.id}`)
      } else {
        await declineInvitation(invitation.id)
        remove(invitation)
        notifyInvitationsChanged('bell')
      }
    } catch (failure) {
      // 404: expired or cancelled, so it can't be answered any more.
      if (failure.status === 404) { remove(invitation); notifyInvitationsChanged('bell') }
      else setErrors((all) => ({ ...all, [invitation.id]: failure.message }))
    } finally {
      setBusy(null)
    }
  }

  const count = invitations.length
  return <div className="notification-bell" ref={wrapper}>
    <button type="button" className="icon-button bell-button" aria-haspopup="true" aria-expanded={open}
      aria-label={count ? `Notifications, ${count} new` : 'Notifications'} onClick={() => setOpen((value) => !value)}>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z" />
        <path d="M10.3 20a1.9 1.9 0 0 0 3.4 0" />
      </svg>
      {count > 0 && <span className="bell-badge" aria-hidden="true">{count > 9 ? '9+' : count}</span>}
    </button>

    {open && <div className="popover notification-popover" role="dialog" aria-label="Notifications">
      <p className="popover-title">Notifications</p>
      {loadError && <p role="alert" className="form-error">{loadError}</p>}
      {!loadError && count === 0 && <p className="notification-empty">You're all caught up. Board invitations will show up here.</p>}
      {count > 0 && <ul className="notification-list">
        {invitations.map((invitation) => {
          const working = busy?.id === invitation.id
          const error = errors[invitation.id]
          return <li key={invitation.id} className="notification-item">
            <span className="notification-board" style={{ background: backgroundColor(invitation.board.background) }} aria-hidden="true">
              {invitation.board.title.trim().charAt(0).toUpperCase()}
            </span>
            <div className="notification-body">
              <p className="notification-text">
                <Avatar name={invitation.invitedBy.name} size="sm" />
                <span><strong>{invitation.invitedBy.name}</strong> invited you to join <strong>{invitation.board.title}</strong></span>
              </p>
              <p className="muted">{expiryText(invitation.expiresAt)}</p>
              {error && <p role="alert" className="form-error notification-error">{error}</p>}
              <div className="notification-actions">
                <button type="button" className="button primary small" disabled={working}
                  aria-label={`Accept invitation to ${invitation.board.title}`} onClick={() => respond(invitation, true)}>
                  {working && busy.action === 'accept' ? 'Joining…' : 'Accept'}
                </button>
                <button type="button" className="button subtle small" disabled={working}
                  aria-label={`Decline invitation to ${invitation.board.title}`} onClick={() => respond(invitation, false)}>
                  {working && busy.action === 'decline' ? 'Declining…' : 'Decline'}
                </button>
              </div>
            </div>
          </li>
        })}
      </ul>}
    </div>}
  </div>
}
