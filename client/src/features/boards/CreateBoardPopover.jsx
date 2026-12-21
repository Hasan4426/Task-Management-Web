import React, { useEffect, useRef, useState } from 'react'
import { BACKGROUNDS } from './backgrounds.js'
import { createBoard, listTemplates } from './boardsApi.js'

export default function CreateBoardPopover({ onCreated, onClose }) {
  const [title, setTitle] = useState('')
  const [background, setBackground] = useState('blue')
  const [templates, setTemplates] = useState([])
  const [template, setTemplate] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef(null)

  useEffect(() => {
    input.current?.focus()

    const onKey = (event) => {
      if (event.key === 'Escape') onClose()
    }

    window.addEventListener('keydown', onKey)

    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    const controller = new AbortController()
    listTemplates(controller.signal)
      .then((result) => setTemplates(result.templates))
      .catch(() => {})
    return () => controller.abort()
  }, [])

  const chosen = templates.find((item) => item.id === template)

  async function handleSubmit(event) {
    event.preventDefault()

    if (!title.trim() || busy) return

    setBusy(true)
    setError('')

    try {
      const { board } = await createBoard({
        title: title.trim(),
        background,
        ...(template ? { template } : {}),
      })

      onCreated(board)
    } catch (failure) {
      setError(
        failure.fields?.title ??
        failure.message
      )
      setBusy(false)
    }
  }

  return (
    <div
      className="popover create-board-popover"
      role="dialog"
      aria-label="Create board"
    >
      <div className="popover-header">
        <p className="popover-title">Create board</p>

        <button
          className="icon-button"
          aria-label="Close"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      <div
        className="board-preview"
        style={{ background: BACKGROUNDS[background] }}
      >
        <div className="board-preview-lists" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      </div>

      <form onSubmit={handleSubmit}>
        {/* Background */}
        <fieldset className="background-picker">
          <legend>Background</legend>

          {Object.entries(BACKGROUNDS).map(([name, color]) => (
            <button
              key={name}
              type="button"
              className={
                'swatch' + (name === background ? ' selected' : '')
              }
              style={{ background: color }}
              aria-label={name}
              aria-pressed={name === background}
              onClick={() => setBackground(name)}
            />
          ))}
        </fieldset>

        {/* Board title */}
        <label className="field-label" htmlFor="board-title">
          Board title <span className="required">*</span>
        </label>

        <input
          id="board-title"
          ref={input}
          className="text-input"
          value={title}
          maxLength={100}
          onChange={(event) => setTitle(event.target.value)}
          aria-invalid={Boolean(error)}
        />

        {!title.trim() && (
          <p className="hint">👋 Board title is required</p>
        )}

        {templates.length > 0 && (
          <>
            <label className="field-label" htmlFor="board-template">Template</label>
            <select
              id="board-template"
              className="text-input"
              value={template}
              onChange={(event) => setTemplate(event.target.value)}
            >
              <option value="">Empty board</option>
              {templates.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
            {chosen && (
              <p className="hint">{chosen.description} Lists: {chosen.lists.join(', ')}.</p>
            )}
          </>
        )}

        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}

        <button
          className="button primary full"
          disabled={!title.trim() || busy}
        >
          {busy ? 'Creating…' : 'Create'}
        </button>
      </form>
    </div>
  )
}