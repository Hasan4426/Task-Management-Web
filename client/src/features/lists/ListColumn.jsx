import React, { useEffect, useRef, useState } from 'react'
import ListCards from '../cards/ListCards.jsx'
export default function ListColumn({
  list,
  onRename,
  onDelete,
  onMove,
  canMoveLeft,
  canMoveRight,
  draggable,
  isDragging,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  children,
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const menu = useRef(null)

  useEffect(() => {
    if (!menuOpen) return

    const onPointer = (event) => {
      if (!menu.current?.contains(event.target)) setMenuOpen(false)
    }

    const onKey = (event) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }

    document.addEventListener('mousedown', onPointer)
    window.addEventListener('keydown', onKey)

    return () => {
      document.removeEventListener('mousedown', onPointer)
      window.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  return (
    <section
      className={`list-column${isDragging ? ' list-column-dragging' : ''}`}
      aria-label={list.title}
      onDragOver={onDragOver}
      onDrop={(event) => onDrop(event, list.id)}
      onDragEnd={onDragEnd}
    >
      <div className="list-header">
        <button
          type="button"
          className="list-drag-handle"
          draggable={draggable}
          onDragStart={(event) => onDragStart(event, list.id)}
          aria-label={`Drag ${list.title} to reorder`}
          title="Drag to reorder"
          disabled={!draggable}
        >
          ⠿
        </button>

        <ListTitle
          title={list.title}
          onSave={(title) => onRename(list, title)}
        />

        <div className="menu-wrapper" ref={menu}>
          <button
            className="icon-button"
            aria-label={`Actions for ${list.title}`}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(!menuOpen)}
          >
            ⋯
          </button>

          {menuOpen && (
            <div className="popover list-menu" role="menu">
              <p className="popover-title">List actions</p>

              <button
                className="menu-item"
                role="menuitem"
                disabled={!canMoveLeft}
                onClick={() => {
                  setMenuOpen(false)
                  onMove(list.id, -1)
                }}
              >
                Move left
              </button>

              <button
                className="menu-item"
                role="menuitem"
                disabled={!canMoveRight}
                onClick={() => {
                  setMenuOpen(false)
                  onMove(list.id, 1)
                }}
              >
                Move right
              </button>

              <button
                className="menu-item danger"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false)
                  onDelete(list)
                }}
              >
                Delete list
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="list-body">
        <ListCards listId={list.id} />
      </div>
    </section>
  )
}

function ListTitle({ title, onSave }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(title)
  const cancelled = useRef(false)

  if (!editing) {
    return (
      <h2 className="list-title">
        <button
          className="list-title-button"
          onClick={() => {
            cancelled.current = false
            setDraft(title)
            setEditing(true)
          }}
        >
          {title}
        </button>
      </h2>
    )
  }

  return (
    <input
      className="list-title-input"
      aria-label="List title"
      value={draft}
      maxLength={100}
      autoFocus
      onFocus={(event) => event.target.select()}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        setEditing(false)
        if (!cancelled.current) void onSave(draft)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()

        if (event.key === 'Escape') {
          cancelled.current = true
          setDraft(title)
          setEditing(false)
        }
      }}
    />
  )
}