import { useState } from 'react'

export default function ColumnLimitDialog({
  list,
  onSave,
  onClose,
}) {
  const [minLimit, setMinLimit] = useState(
    list.minLimit ?? ''
  )

  const [maxLimit, setMaxLimit] = useState(
    list.maxLimit ?? ''
  )

  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')

    const min = minLimit === '' ? null : Number(minLimit)
    const max = maxLimit === '' ? null : Number(maxLimit)

    if (
      (min !== null && (!Number.isInteger(min) || min < 0)) ||
      (max !== null && (!Number.isInteger(max) || max < 0))
    ) {
      setError('Enter non-negative whole numbers.')
      return
    }

    if (min !== null && max !== null && min > max) {
      setError('Minimum cannot be greater than maximum.')
      return
    }

    setSaving(true)

    try {
      await onSave({ minLimit: min, maxLimit: max })
      onClose()
    } catch (failure) {
      setError(failure.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <form
        className="modal column-limit-dialog"
        onSubmit={handleSubmit}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <h2>Column limit</h2>

          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <p>
          Set minimum and maximum card limits for this column.
          These limits show warnings but don't prevent card movement.
        </p>

        <div className="column-limit-fields">
          <label>
            Minimum
            <input
              className="text-input"
              type="number"
              min="0"
              step="1"
              placeholder="No limit set"
              value={minLimit}
              onChange={(event) => setMinLimit(event.target.value)}
            />
          </label>

          <label>
            Maximum
            <input
              className="text-input"
              type="number"
              min="0"
              step="1"
              placeholder="No limit set"
              value={maxLimit}
              onChange={(event) => setMaxLimit(event.target.value)}
            />
          </label>
        </div>

        {error && <p className="form-error">{error}</p>}

        <div className="dialog-actions">
          <button
            type="button"
            className="button subtle"
            onClick={onClose}
          >
            Cancel
          </button>

          <button
            type="submit"
            className="button primary"
            disabled={saving}
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </div>
  )
}