import React, { useEffect, useRef, useState } from 'react'
import Avatar from '../../components/Avatar.jsx'
import { cancelInvitation, inviteToBoard, listBoardInvitations, removeMember } from './boardsApi.js'

// Same rule the server uses (boards.shared.js), so obvious typos are caught before sending.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function ShareDialog({ board, members, currentUser, onMembersChanged, onLeft, onClose }) {
  const isOwner = board.role === 'owner'
  const [email, setEmail] = useState('')
  const [emailError, setEmailError] = useState('')
  const [invitations, setInvitations] = useState([])
  const [tab, setTab] = useState('members')
  const [busy, setBusy] = useState('') // '' | 'invite' | id of the member/invitation being changed
  const [message, setMessage] = useState({ type: '', text: '' })
  // The small Trello-style popover next to a member: which member, and which step.
  const [menu, setMenu] = useState(null) // null | { memberId, step: 'menu' | 'confirm' }
  const menuRef = useRef(null)
  const input = useRef(null)

  // Escape closes the member popover first; a second Escape closes the dialog.
  const menuOpen = useRef(false)
  menuOpen.current = menu !== null

  useEffect(() => {
    input.current?.focus()
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      if (menuOpen.current) setMenu(null)
      else onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // Reload pending invitations when the dialog opens, and again when the member count changes
  // (someone accepted live, so their invitation is no longer pending).
  useEffect(() => {
    if (!isOwner) return
    listBoardInvitations(board.id)
      .then(({ invitations: pending }) => setInvitations(pending))
      .catch((failure) => setMessage({ type: 'error', text: failure.message }))
  }, [board.id, isOwner, members.length])

  async function handleInvite(event) {
    event.preventDefault()
    const address = email.trim()
    if (!address || busy) return
    if (!EMAIL_PATTERN.test(address)) {
      setEmailError('Enter a valid email address.')
      return
    }
    setBusy('invite')
    setEmailError('')
    setMessage({ type: '', text: '' })
    try {
      const { invitation } = await inviteToBoard(board.id, address)
      setInvitations((list) => [invitation, ...list])
      setEmail('')
      setMessage({ type: 'success', text: `Invitation sent to ${invitation.email}.` })
    } catch (failure) {
      if (failure.fields?.email) setEmailError(failure.fields.email)
      else setMessage({ type: 'error', text: failure.message })
    } finally {
      setBusy('')
    }
  }

  async function handleRemove(member) {
    const leaving = member.id === currentUser.id
    setBusy(member.id)
    setMessage({ type: '', text: '' })
    try {
      await removeMember(board.id, member.id)
      setMenu(null)
      if (leaving) onLeft()
      else onMembersChanged(members.filter((m) => m.id !== member.id))
    } catch (failure) {
      setMenu(null)
      setMessage({ type: 'error', text: failure.message })
    } finally {
      setBusy('')
    }
  }

  async function handleCancel(invitation) {
    setBusy(invitation.id)
    setMessage({ type: '', text: '' })
    try {
      await cancelInvitation(board.id, invitation.id)
      setInvitations((list) => list.filter((i) => i.id !== invitation.id))
    } catch (failure) {
      setMessage({ type: 'error', text: failure.message })
    } finally {
      setBusy('')
    }
  }

  function closeOnBackdrop(event) {
    if (event.target !== event.currentTarget) return
    if (menu) setMenu(null)
    else onClose()
  }

  // Clicking anywhere in the dialog outside the open popover closes the popover.
  function closeMenuOnOutsideClick(event) {
    if (menu && menuRef.current && !menuRef.current.contains(event.target)) setMenu(null)
  }

  const showInvitationsTab = isOwner && invitations.length > 0
  const activeTab = tab === 'invitations' && showInvitationsTab ? 'invitations' : 'members'

  return <div className="modal-backdrop" onMouseDown={closeOnBackdrop}>
    <div className="modal share-dialog" role="dialog" aria-modal="true" aria-labelledby="share-title"
      onMouseDown={closeMenuOnOutsideClick}>
      <div className="modal-header">
        <h2 id="share-title">Share board</h2>
        <button className="icon-button" aria-label="Close" onClick={onClose}>×</button>
      </div>

      {isOwner && <form className="invite-form" onSubmit={handleInvite} noValidate>
        <div className="invite-field">
          <label className="visually-hidden" htmlFor="invite-email">Email address</label>
          <input
            id="invite-email"
            ref={input}
            type="email"
            className="text-input"
            placeholder="Email address"
            autoComplete="off"
            value={email}
            aria-invalid={Boolean(emailError)}
            aria-describedby={emailError ? 'invite-email-error' : undefined}
            onChange={(event) => {
              setEmail(event.target.value)
              setEmailError('')
            }}
          />
          {emailError && <p id="invite-email-error" className="form-error invite-error" role="alert">{emailError}</p>}
        </div>
        <span className="invite-role" title="Invited people join as members">Member</span>
        <button className="button primary" disabled={!email.trim() || busy === 'invite'}>
          {busy === 'invite' ? 'Sharing…' : 'Share'}
        </button>
      </form>}

      {message.text && <p role={message.type === 'error' ? 'alert' : 'status'}
        className={message.type === 'error' ? 'form-error' : 'form-success'}>
        {message.text}
      </p>}

      <div className="share-tabs" role="tablist" aria-label="Board access">
        <button type="button" role="tab" id="share-tab-members" aria-controls="share-panel"
          aria-selected={activeTab === 'members'}
          className={'share-tab' + (activeTab === 'members' ? ' active' : '')}
          onClick={() => setTab('members')}>
          Board members <span className="share-tab-count">{members.length}</span>
        </button>
        {showInvitationsTab && <button type="button" role="tab" id="share-tab-invitations" aria-controls="share-panel"
          aria-selected={activeTab === 'invitations'}
          className={'share-tab' + (activeTab === 'invitations' ? ' active' : '')}
          onClick={() => setTab('invitations')}>
          Pending invitations <span className="share-tab-count">{invitations.length}</span>
        </button>}
      </div>

      <div id="share-panel" role="tabpanel" aria-labelledby={`share-tab-${activeTab}`}>
        {activeTab === 'members' && <ul className="member-list">
          {members.map((member) => {
            const isMe = member.id === currentUser.id
            const isAdmin = member.role === 'owner'
            const canRemove = !isAdmin && (isOwner || isMe)
            const roleName = isAdmin ? 'Admin' : 'Member'
            const open = menu?.memberId === member.id
            return <li key={member.id} className="member-row">
              <Avatar name={member.name} />
              <span className="member-info">
                <strong>{member.name}{isMe && ' (you)'}</strong>
                <span className="muted">{member.email} • {isAdmin ? 'Board admin' : 'Board member'}</span>
              </span>
              {canRemove
                ? <div className="role-menu-wrapper" ref={open ? menuRef : undefined}>
                  <button type="button" className="role-select" aria-haspopup="true" aria-expanded={open}
                    aria-label={`${roleName}: options for ${member.name}`}
                    onClick={() => setMenu(open ? null : { memberId: member.id, step: 'menu' })}>
                    {roleName} <span aria-hidden="true">▾</span>
                  </button>
                  {open && <MemberPopover
                    member={member}
                    leaving={isMe}
                    step={menu.step}
                    busy={busy === member.id}
                    onAsk={() => setMenu({ memberId: member.id, step: 'confirm' })}
                    onBack={() => setMenu({ memberId: member.id, step: 'menu' })}
                    onClose={() => setMenu(null)}
                    onConfirm={() => handleRemove(member)}
                  />}
                </div>
                : <span className="role-select static">{roleName}</span>}
            </li>
          })}
        </ul>}

        {activeTab === 'invitations' && <ul className="member-list">
          {invitations.map((invitation) => <li key={invitation.id} className="member-row">
            <Avatar name={invitation.email} />
            <span className="member-info">
              <strong>{invitation.email}</strong>
              <span className="muted">Invited • expires {new Date(invitation.expiresAt).toLocaleDateString()}</span>
            </span>
            <button type="button" className="button subtle small" disabled={busy === invitation.id}
              onClick={() => handleCancel(invitation)}>
              {busy === invitation.id ? 'Cancelling…' : 'Cancel invite'}
            </button>
          </li>)}
        </ul>}
      </div>
    </div>
  </div>
}

// Trello opens a small popover next to the role button instead of a browser confirm():
// step 'menu' lists the action, step 'confirm' asks before removing.
function MemberPopover({ member, leaving, step, busy, onAsk, onBack, onClose, onConfirm }) {
  const action = leaving ? 'Leave board' : 'Remove from board'
  return <div className="popover member-popover" role="dialog" aria-label={action}>
    <div className="popover-header">
      {step === 'confirm' && <button type="button" className="icon-button popover-back" aria-label="Back" onClick={onBack}>‹</button>}
      <p className="popover-title">{step === 'confirm' ? action + '?' : 'Member options'}</p>
      <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>×</button>
    </div>
    {step === 'menu'
      ? <button type="button" className="menu-item danger" onClick={onAsk}>{action}</button>
      : <>
        <p className="popover-text">
          {leaving
            ? 'You will lose access to this board until someone invites you again.'
            : `${member.name} will lose access to this board and be removed from its cards.`}
        </p>
        <button type="button" className="button danger full" disabled={busy} onClick={onConfirm}>
          {busy ? 'Removing…' : leaving ? 'Leave' : 'Remove'}
        </button>
      </>}
  </div>
}
