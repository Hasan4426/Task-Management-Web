import React, { useEffect, useRef, useState } from 'react'
import { deleteList } from './listsApi.js'
import { useCards } from '../cards/CardsContext.jsx'
export default function DeleteListDialog({ boardId, list, otherLists, onDeleted, onClose }) {
  const { reload } = useCards()
  const canMove = otherLists.length > 0
  const [targetId, setTargetId] = useState(otherLists[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const select = useRef(null)

  useEffect(() => {
    select.current?.focus()
    const onKey = (event) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function handleSubmit(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
   await deleteList(boardId, list.id, canMove ? targetId : undefined)

   reload()

   onDeleted(list, otherLists.find((other) => other.id === targetId) ?? null)
   }
   catch (failure) {
      setError(failure.fields?.moveCardsTo
        ?? (failure.code === 'LIST_NOT_EMPTY' && !canMove ? 'This list still has cards. Create another list to move them to first.' : failure.message))
      setBusy(false)
    }
  }

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <form className="modal delete-list-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-list-title" onSubmit={handleSubmit}>
      <div className="modal-header">
        <h2 id="delete-list-title">{canMove ? 'Move cards from this list' : 'Delete this list?'}</h2>
        <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>×</button>
      </div>

      {canMove
        ? <>
          <p>Select a new home for any cards in this list. The list will be deleted afterwards.</p>
          <div className="move-cards">
            <div>
              <span className="move-cards-label">This list will be deleted</span>
              <span className="list-pill">{list.title}</span>
            </div>
            <span className="move-arrow" aria-hidden="true">→</span>
            <div>
              <label className="move-cards-label" htmlFor="move-cards-to">Cards will be moved to</label>
              <select id="move-cards-to" ref={select} className="text-input" value={targetId} onChange={(event) => setTargetId(event.target.value)}>
                {otherLists.map((other) => <option key={other.id} value={other.id}>{other.title}</option>)}
              </select>
            </div>
          </div>
        </>
        : <p>“{list.title}” will be deleted. A list that still has cards cannot be deleted until another list exists to move them to.</p>}

      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="button subtle" onClick={onClose}>Cancel</button>
        <button className="button danger" disabled={busy}>{busy ? 'Deleting…' : 'Delete'}</button>
      </div>
    </form>
  </div>
}
