import React, { useEffect, useRef, useState } from 'react'
import { createList } from './listsApi.js'

export default function AddListForm({ boardId, hasLists, onCreated }) {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef(null)

  useEffect(() => { if (open) input.current?.focus() }, [open])

  function close() {
    setOpen(false)
    setTitle('')
    setError('')
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (!title.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      const { list } = await createList(boardId, title.trim())
      onCreated(list)
      setTitle('')
      input.current?.focus()
    } catch (failure) {
      setError(failure.fields?.title ?? failure.message)
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return <div className="add-list">
      <button className="add-list-button" onClick={() => setOpen(true)}>
        + {hasLists ? 'Add another list' : 'Add a list'}
      </button>
    </div>
  }

  return <form className="add-list add-list-form" onSubmit={handleSubmit}>
    <label className="visually-hidden" htmlFor="new-list-title">List title</label>
    <input
      id="new-list-title"
      ref={input}
      className="text-input"
      placeholder="Enter list title…"
      value={title}
      maxLength={100}
      onChange={(event) => setTitle(event.target.value)}
      onKeyDown={(event) => { if (event.key === 'Escape') close() }}
      aria-invalid={Boolean(error)}
    />
    {error && <p role="alert" className="form-error">{error}</p>}
    <div className="add-list-actions">
      <button className="button primary" disabled={!title.trim() || busy}>{busy ? 'Adding…' : 'Add list'}</button>
      <button type="button" className="icon-button" aria-label="Cancel" onClick={close}>×</button>
    </div>
  </form>
}
