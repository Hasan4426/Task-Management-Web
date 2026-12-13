import React, { useState } from 'react'
import Avatar from '../../components/Avatar.jsx'
import { backgroundColor } from './backgrounds.js'
import { acceptInvitation, declineInvitation } from './boardsApi.js'

const DAY_MS = 24 * 60 * 60 * 1000

// "Expires today" / "Expires tomorrow" / "Expires in 5 days"
function expiryText(expiresAt) {
  const days = Math.ceil((new Date(expiresAt).getTime() - Date.now()) / DAY_MS)
  if (days <= 0) return 'Expires today'
  if (days === 1) return 'Expires tomorrow'
  return `Expires in ${days} days`
}

export default function InvitationsList({ invitations, onAccepted, onRemoved }) {
  // Which invitation is being answered, and how: { id, action: 'accept' | 'decline' }
  const [busy, setBusy] = useState(null)
  // Errors are shown on the invitation they belong to: { [invitationId]: message }
  const [errors, setErrors] = useState({})

  if (invitations.length === 0) return null

  async function respond(invitation, accept) {
    setBusy({ id: invitation.id, action: accept ? 'accept' : 'decline' })
    setErrors(({ [invitation.id]: _old, ...rest }) => rest)
    try {
      if (accept) {
        const { board } = await acceptInvitation(invitation.id)
        onAccepted(invitation, board)
      } else {
        await declineInvitation(invitation.id)
        onRemoved(invitation)
      }
    } catch (failure) {
      // 404: the invitation expired or was cancelled, so it can't be answered any more.
      if (failure.status === 404) onRemoved(invitation)
      else setErrors((all) => ({ ...all, [invitation.id]: failure.message }))
    } finally {
      setBusy(null)
    }
  }

  return <section className="dashboard-section" aria-labelledby="invitations-heading">
    <h2 id="invitations-heading" className="section-heading">
      Invitations <span className="section-count">{invitations.length}</span>
    </h2>
    <ul className="invitation-list">
      {invitations.map((invitation) => {
        const working = busy?.id === invitation.id
        const error = errors[invitation.id]
        return <li key={invitation.id} className="invitation">
          <span className="invitation-board" style={{ background: backgroundColor(invitation.board.background) }}
            aria-hidden="true">
            {invitation.board.title.trim().charAt(0).toUpperCase()}
          </span>
          <span className="invitation-text">
            <span className="invitation-line">
              <Avatar name={invitation.invitedBy.name} size="sm" />
              <span><strong>{invitation.invitedBy.name}</strong> invited you to join</span>
            </span>
            <strong className="invitation-board-title">{invitation.board.title}</strong>
            <span className="muted">{expiryText(invitation.expiresAt)}</span>
            {error && <span role="alert" className="form-error invitation-error">{error}</span>}
          </span>
          <span className="invitation-actions">
            <button className="button primary" disabled={working} onClick={() => respond(invitation, true)}
              aria-label={`Accept invitation to ${invitation.board.title}`}>
              {working && busy.action === 'accept' ? 'Joining…' : 'Accept'}
            </button>
            <button className="button subtle" disabled={working} onClick={() => respond(invitation, false)}
              aria-label={`Decline invitation to ${invitation.board.title}`}>
              {working && busy.action === 'decline' ? 'Declining…' : 'Decline'}
            </button>
          </span>
        </li>
      })}
    </ul>
  </section>
}
