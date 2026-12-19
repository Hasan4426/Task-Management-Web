import React, { useCallback, useEffect, useState } from 'react'
import { navigate } from '../../router.js'
import { backgroundColor } from './backgrounds.js'
import { listBoards, listMyInvitations } from './boardsApi.js'
import CreateBoardPopover from './CreateBoardPopover.jsx'
import InvitationsList from './InvitationsList.jsx'
import { useRealtime } from '../../api/realtime.js'
import { INVITATIONS_CHANGED, notifyInvitationsChanged } from './invitationEvents.js'

export default function Dashboard() {
  const [state, setState] = useState({ status: 'loading', boards: [], error: '' })
  const [invitations, setInvitations] = useState([])
  const [creating, setCreating] = useState(false)

  const load = useCallback(async (signal) => {
    setState((previous) => ({ ...previous, status: 'loading', error: '' }))
    try {
      const [{ boards }, { invitations: pending }] = await Promise.all([listBoards(signal), listMyInvitations(signal)])
      setState({ status: 'ready', boards, error: '' })
      setInvitations(pending)
    } catch (failure) {
      if (signal?.aborted) return
      setState((previous) => ({ ...previous, status: 'error', error: failure.message }))
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load])

  // Live: new or cancelled invitations, and boards I was removed from, update without refreshing.
  const reload = useCallback(() => { void load() }, [load])
  useRealtime({
    'invitations:changed': reload,
    'board:access-revoked': reload,
    onReconnect: reload,
  })

  // The header's notification bell answered an invitation: refresh this list too.
  useEffect(() => {
    const onChanged = (event) => { if (event.detail?.source !== 'dashboard') reload() }
    window.addEventListener(INVITATIONS_CHANGED, onChanged)
    return () => window.removeEventListener(INVITATIONS_CHANGED, onChanged)
  }, [reload])

  const closeCreate = useCallback(() => setCreating(false), [])

  return <main className="dashboard">
    <InvitationsList
      invitations={invitations}
      onAccepted={(invitation, board) => {
        setInvitations((list) => list.filter((i) => i.id !== invitation.id))
        notifyInvitationsChanged('dashboard')
        navigate(`/b/${board.id}`)
      }}
      onRemoved={(invitation) => {
        setInvitations((list) => list.filter((i) => i.id !== invitation.id))
        notifyInvitationsChanged('dashboard')
      }}
    />

    <section className="dashboard-section" aria-labelledby="boards-heading">
      <h2 id="boards-heading" className="section-heading">Your boards</h2>

      {state.status === 'loading' && state.boards.length === 0 && <p role="status" className="muted">Loading boards…</p>}
      {state.status === 'error' && <div role="alert" className="form-error">
        {state.error} <button className="link-button" onClick={() => void load()}>Try again</button>
      </div>}

      <ul className="board-grid">
        {state.boards.map((board) => (
          <li key={board.id}>
            <a className="board-tile" href={`#/b/${board.id}`} style={{ background: backgroundColor(board.background) }}>
              <span className="board-tile-title">{board.title}</span>
              {board.role === 'member' && <span className="board-tile-badge">Shared with you</span>}
            </a>
          </li>
        ))}
        <li className="create-tile-wrapper">
          <button className="board-tile create-tile" aria-expanded={creating} onClick={() => setCreating(true)}>
            Create new board
          </button>
          {creating && <CreateBoardPopover onClose={closeCreate} onCreated={(board) => navigate(`/b/${board.id}`)} />}
        </li>
      </ul>
    </section>
  </main>
}
