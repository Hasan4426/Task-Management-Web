import React, { useEffect, useRef, useState } from 'react'
import ListCards from '../cards/ListCards.jsx'
import { useCards } from '../cards/CardsContext.jsx'
import ColumnLimitDialog from './ColumnLimitDialog.jsx'

export default function ListColumn({
  list,
  statuses = [],
  onRename,
  onDelete,
  onMove,
  onUpdateLimits,
  canMoveLeft,
  canMoveRight,
  draggable,
  isDragging,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [limitsOpen, setLimitsOpen] = useState(false)

  const menu = useRef(null)

  const { cardsInList } = useCards()
  const cardCount = cardsInList(list.id).length

  const belowMinimum =
    list.minLimit !== null &&
    list.minLimit !== undefined &&
    cardCount < list.minLimit

  const aboveMaximum =
    list.maxLimit !== null &&
    list.maxLimit !== undefined &&
    cardCount > list.maxLimit

  const limitMessage = belowMinimum
    ? `This column has ${cardCount} cards. The minimum is ${list.minLimit}.`
    : aboveMaximum
      ? `This column has ${cardCount} cards. The maximum is ${list.maxLimit}.`
      : ''

  useEffect(() => {
    if (!menuOpen) return

    const onPointer = (event) => {
      if (!menu.current?.contains(event.target)) {
        setMenuOpen(false)
      }
    }

    const onKey = (event) => {
      if (event.key === 'Escape') {
        setMenuOpen(false)
      }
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
      className={`list-column${isDragging ? ' list-column-dragging' : ''}${collapsed ? ' list-column-collapsed' : ''}`}
      aria-label={list.title}
      onDragOver={onDragOver}
      onDrop={(event) => onDrop(event, list.id)}
      onDragEnd={onDragEnd}
    >
      <div className="list-header">
        {!collapsed && (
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
        )}

        {!collapsed && (
          <span
            className={`list-status-dot list-status-dot--${statuses.find((status) => status.id === list.statusId)?.category || 'none'}`}
            aria-hidden="true"
          />
        )}

        {!collapsed && (
          <ListTitle
            title={list.title}
            onSave={(title) => onRename(list, title)}
          />
        )}

        {collapsed && (
          <span className="collapsed-list-title" title={list.title}>
            {list.title}
          </span>
        )}

        <span className="list-card-count" title={`${cardCount} cards`}>
          {cardCount}
        </span>

        {limitMessage && (
          <button
            type="button"
            className="list-limit-warning"
            aria-label={`Edit column limits: ${limitMessage}`}
            title={limitMessage}
            onClick={() => setLimitsOpen(true)}
          >
            ⚠
          </button>
        )}

        <button
          type="button"
          className="collapse-list-button"
          aria-label={collapsed ? `Expand ${list.title}` : `Collapse ${list.title}`}
          aria-expanded={!collapsed}
          title={collapsed ? 'Expand' : 'Collapse'}
          onClick={() => setCollapsed((value) => !value)}
        >
          {collapsed ? '⟩' : '⟨'}
        </button>

        <div className="menu-wrapper" ref={menu}>
          <button
            type="button"
            className="icon-button"
            aria-label={`Actions for ${list.title}`}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((value) => !value)}
          >
            ⋯
          </button>

          {menuOpen && (
            <div className="popover list-menu" role="menu">
              <p className="popover-title">List actions</p>

              <button
                type="button"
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
                type="button"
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
                type="button"
                className="menu-item"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false)
                  setLimitsOpen(true)
                }}
              >
                Set column limits
              </button>

              <button
                type="button"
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

      {!collapsed && (
        <div className="list-body">
          <ListCards listId={list.id} statuses={statuses} />
        </div>
      )}

      {limitsOpen && (
        <ColumnLimitDialog
          list={list}
          onSave={(limits) => onUpdateLimits(list, limits)}
          onClose={() => setLimitsOpen(false)}
        />
      )}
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
          type="button"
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
        if (event.key === 'Enter') {
          event.currentTarget.blur()
        }

        if (event.key === 'Escape') {
          cancelled.current = true
          setDraft(title)
          setEditing(false)
        }
      }}
    />
  )
}
