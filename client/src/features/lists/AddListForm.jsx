import React, { useEffect, useRef, useState } from 'react'
import { createList, createStatus } from './listsApi.js'

const CATEGORIES = [
  { value: 'todo', label: 'To Do' },
  { value: 'inprogress', label: 'In Progress' },
  { value: 'done', label: 'Done' },
]

export default function AddListForm({
  boardId,
  hasLists,
  statuses,
  usedStatusIds,
  onStatusCreated,
  onCreated,
}) {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [search, setSearch] = useState('')
  const [selectedStatus, setSelectedStatus] = useState(null)
  const [newCategory, setNewCategory] = useState('todo')
  const [creatingCustom, setCreatingCustom] = useState(false)

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const input = useRef(null)

  useEffect(() => {
    if (open) input.current?.focus()
  }, [open])

  // Only statuses not already assigned to another list are available.
  const availableStatuses = statuses.filter(
    (status) => !usedStatusIds.has(status.id)
  )

  // Search statuses by name.
  const filteredStatuses = availableStatuses.filter((status) =>
    status.name.toLowerCase().includes(search.trim().toLowerCase())
  )

  // Check against ALL statuses, including statuses already assigned to a list.
  // This prevents creating a duplicate status with the same name.
  const exactMatch = statuses.some(
    (status) =>
      status.name.toLowerCase() === search.trim().toLowerCase()
  )

  const usedExactMatch = statuses.find(
    (status) =>
      status.name.toLowerCase() === search.trim().toLowerCase() &&
      usedStatusIds.has(status.id)
  )

  function close() {
    setOpen(false)
    setTitle('')
    setSearch('')
    setSelectedStatus(null)
    setCreatingCustom(false)
    setNewCategory('todo')
    setError('')
  }

  function selectStatus(status) {
    setSelectedStatus(status)
    setSearch(status.name)
    setCreatingCustom(false)
    setError('')
  }

  function handleSearchChange(value) {
    setSearch(value)
    setSelectedStatus(null)
    setCreatingCustom(false)
    setError('')
  }

  async function handleSubmit(event) {
    event.preventDefault()

    if (!title.trim() || busy) return

    if (!selectedStatus && !creatingCustom) {
      setError('Choose an existing status or create a new one.')
      return
    }

    setBusy(true)
    setError('')

    try {
      let status = selectedStatus

      // Create the custom status first if the user requested one.
      if (creatingCustom) {
        const { status: createdStatus } = await createStatus(boardId, {
          name: search.trim(),
          category: newCategory,
        })

        status = createdStatus
        onStatusCreated(status)
      }

      // Every list receives exactly one status.
      const { list } = await createList(boardId, {
        title: title.trim(),
        statusId: status.id,
      })

      onCreated(list)

      setTitle('')
      setSearch('')
      setSelectedStatus(null)
      setCreatingCustom(false)
      setNewCategory('todo')

      input.current?.focus()
    } catch (failure) {
      setError(
        failure.fields?.title ||
        failure.fields?.statusId ||
        failure.message
      )
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <div className="add-list">
        <button
          className="add-list-button"
          onClick={() => setOpen(true)}
        >
          + {hasLists ? 'Add another list' : 'Add a list'}
        </button>
      </div>
    )
  }

  return (
    <form
      className="add-list add-list-form"
      onSubmit={handleSubmit}
    >
      <label
        className="visually-hidden"
        htmlFor="new-list-title"
      >
        List title
      </label>

      <input
        id="new-list-title"
        ref={input}
        className="text-input"
        placeholder="Enter list title…"
        value={title}
        maxLength={100}
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') close()
        }}
      />

      {/* Search and select exactly one status */}
      <div className="add-list-status">
        <label htmlFor="list-status-search">
          Column status
        </label>

        <input
          id="list-status-search"
          className="text-input"
          placeholder="Search statuses..."
          value={search}
          autoComplete="off"
          onChange={(event) =>
            handleSearchChange(event.target.value)
          }
        />

        {/* Existing matching statuses */}
        {search.trim() && !selectedStatus && (
          <div className="status-search-results">
            {filteredStatuses.map((status) => (
              <button
                key={status.id}
                type="button"
                className={`status-search-option status-option--${status.category}`}
                onClick={() => selectStatus(status)}
              >
                <span>{status.name}</span>

                <small>
                  {CATEGORIES.find(
                    (category) => category.value === status.category
                  )?.label}
                </small>
              </button>
            ))}

            {/* Create a new status if there is no exact match */}
            {!exactMatch && (
              <button
                type="button"
                className="status-search-create"
                onClick={() => {
                  setSelectedStatus(null)
                  setCreatingCustom(true)
                  setError('')
                }}
              >
                + Create "{search.trim()}"
              </button>
            )}

            {usedExactMatch && (
              <p className="status-search-empty">
                This status is already assigned to another list.
              </p>
            )}

            {filteredStatuses.length === 0 &&
              !exactMatch && (
                <p className="status-search-empty">
                  No matching status found.
                </p>
              )}
          </div>
        )}

        {/* Selected existing status */}
        {selectedStatus && (
          <div
            className={`selected-status status-option--${selectedStatus.category}`}
          >
            <span>{selectedStatus.name}</span>

            <button
              type="button"
              onClick={() => {
                setSelectedStatus(null)
                setSearch('')
              }}
              aria-label="Change selected status"
            >
              Change
            </button>
          </div>
        )}

        {/* Category selection is only available for a new custom status */}
        {creatingCustom && (
          <div className="custom-status-form">
            <p>
              Create status: <strong>{search.trim()}</strong>
            </p>

            <label>Choose category</label>

            <div className="custom-category-options">
              {CATEGORIES.map((category) => (
                <button
                  key={category.value}
                  type="button"
                  className={`status-category-option status-option--${category.value} ${
                    newCategory === category.value ? 'selected' : ''
                  }`}
                  onClick={() => setNewCategory(category.value)}
                >
                  {category.label}
                  {newCategory === category.value && ' ✓'}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="link-button"
              onClick={() => {
                setCreatingCustom(false)
                setSearch('')
              }}
            >
              Cancel
            </button>
          </div>
        )}
      </div>

      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}

      <div className="add-list-actions">
        <button
          className="button primary"
          disabled={
            !title.trim() ||
            !search.trim() ||
            (!selectedStatus && !creatingCustom) ||
            busy
          }
        >
          {busy ? 'Adding…' : 'Add list'}
        </button>

        <button
          type="button"
          className="icon-button"
          aria-label="Cancel"
          onClick={close}
        >
          ×
        </button>
      </div>
    </form>
  )
}