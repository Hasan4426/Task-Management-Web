import React, { useEffect, useState } from 'react'
import { backgroundColor } from './backgrounds.js'
import { deleteBoard, listBoards, restoreBoard } from './boardsApi.js'

export default function ArchivedBoards({ onRestored }) {
  const [open, setOpen] = useState(false)
  const [state, setState] = useState({ status: 'loading', boards: [], error: '' })
  const [busyId, setBusyId] = useState(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!open) return undefined
    const controller = new AbortController()
    setState({ status: 'loading', boards: [], error: '' })
    listBoards(controller.signal, { archived: true, limit: 100 })
      .then(({ boards }) => setState({ status: 'ready', boards, error: '' }))
      .catch((failure) => {
        if (!controller.signal.aborted) setState({ status: 'error', boards: [], error: failure.message })
      })
    return () => controller.abort()
  }, [open, attempt])

  async function run(board, action) {
    setBusyId(board.id)
    setState((s) => ({ ...s, error: '' }))
    try {
      await action()
      setState((s) => ({ ...s, boards: s.boards.filter((b) => b.id !== board.id) }))
      return true
    } catch (failure) {
      setState((s) => ({ ...s, error: failure.message }))
      return false
    } finally {
      setBusyId(null)
    }
  }

  async function handleRestore(board) {
    if (await run(board, () => restoreBoard(board.id))) onRestored()
  }

  function handleDelete(board) {
    if (!window.confirm(`Delete "${board.title}"? All lists, cards and comments on it will be deleted. This cannot be undone.`)) return
    void run(board, () => deleteBoard(board.id))
  }

  return (
    <section className="dashboard-section" aria-label="Archived boards">
      <button type="button" className="button subtle" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide archived boards' : 'Show archived boards'}
      </button>

      {open && (
        <div className="archived-panel">
          {state.status === 'loading' && <p role="status" className="muted">Loading archived boards…</p>}
          {state.error && (
            <div role="alert" className="form-error">
              {state.error}{' '}
              {state.status === 'error' && (
                <button type="button" className="link-button" onClick={() => setAttempt(attempt + 1)}>Try again</button>
              )}
            </div>
          )}
          {state.status === 'ready' && state.boards.length === 0 && <p className="muted">No archived boards.</p>}
          <ul className="archived-list">
            {state.boards.map((board) => (
              <li key={board.id} className="archived-row">
                <span className="archived-color" style={{ background: backgroundColor(board.background) }} aria-hidden="true" />
                <span className="archived-title">{board.title}</span>
                {board.role === 'owner' ? (
                  <>
                    <button type="button" className="button subtle small" disabled={busyId === board.id}
                      aria-label={`Restore ${board.title}`} onClick={() => void handleRestore(board)}>Restore</button>
                    <button type="button" className="button danger small" disabled={busyId === board.id}
                      aria-label={`Delete ${board.title}`} onClick={() => handleDelete(board)}>Delete</button>
                  </>
                ) : <span className="muted">Only the owner can restore it</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
