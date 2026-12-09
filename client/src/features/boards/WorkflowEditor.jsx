import React, { useEffect, useMemo, useState } from 'react'
import { listLists } from '../lists/listsApi.js'
import { updateWorkflow } from './boardsApi.js'

const NODE_WIDTH = 190
const NODE_HEIGHT = 76
const GAP_X = 100
const GAP_Y = 90

function createInitialPositions(lists) {
  const positions = {}

  lists.forEach((list, index) => {
    const column = index % 3
    const row = Math.floor(index / 3)

    positions[list.id] = {
      x: 50 + column * (NODE_WIDTH + GAP_X),
      y: 50 + row * (NODE_HEIGHT + GAP_Y),
    }
  })

  return positions
}

function getConnectionPath(from, to) {
  const fromCenter = {
    x: from.x + NODE_WIDTH / 2,
    y: from.y + NODE_HEIGHT / 2,
  }

  const toCenter = {
    x: to.x + NODE_WIDTH / 2,
    y: to.y + NODE_HEIGHT / 2,
  }

  const dx = toCenter.x - fromCenter.x
  const dy = toCenter.y - fromCenter.y
  const length = Math.sqrt(dx * dx + dy * dy) || 1

  const unitX = dx / length
  const unitY = dy / length

  const start = {
    x: fromCenter.x + unitX * 95,
    y: fromCenter.y + unitY * 38,
  }

  const end = {
    x: toCenter.x - unitX * 100,
    y: toCenter.y - unitY * 42,
  }

  return `M ${start.x} ${start.y} L ${end.x} ${end.y}`
}

export default function WorkflowEditor({
  boardId,
  board,
  onClose,
  onSaved,
}) {
  const [lists, setLists] = useState([])
  const [positions, setPositions] = useState({})
  const [transitions, setTransitions] = useState(
    board.workflowTransitions ?? []
  )

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const [addingTransition, setAddingTransition] = useState(false)
  const [selectedSource, setSelectedSource] = useState(null)

  const [dragging, setDragging] = useState(null)

  useEffect(() => {
    const controller = new AbortController()

    async function loadLists() {
      try {
        setLoading(true)
        setError('')

        const result = await listLists(boardId, controller.signal)
        const loadedLists = result.lists ?? []

        setLists(loadedLists)
        setPositions(createInitialPositions(loadedLists))
      } catch (err) {
        if (err.name !== 'AbortError') {
          setError(err.message || 'Could not load board stages.')
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      }
    }

    loadLists()

    return () => controller.abort()
  }, [boardId])

  const listById = useMemo(
    () => new Map(lists.map((list) => [list.id, list])),
    [lists]
  )

  const canvasSize = useMemo(() => {
    const values = Object.values(positions)

    if (!values.length) {
      return { width: 800, height: 400 }
    }

    const maxX = Math.max(...values.map((position) => position.x))
    const maxY = Math.max(...values.map((position) => position.y))

    return {
      width: Math.max(800, maxX + NODE_WIDTH + 80),
      height: Math.max(400, maxY + NODE_HEIGHT + 80),
    }
  }, [positions])

  function handleNodeClick(listId) {
    if (!addingTransition) return

    if (!selectedSource) {
      setSelectedSource(listId)
      return
    }

    if (selectedSource === listId) {
      setSelectedSource(null)
      return
    }

    const alreadyExists = transitions.some(
      (transition) =>
        transition.fromListId === selectedSource &&
        transition.toListId === listId
    )

    if (alreadyExists) {
      setError('This transition already exists.')
      setSelectedSource(null)
      setAddingTransition(false)
      return
    }

    setTransitions((current) => [
      ...current,
      {
        fromListId: selectedSource,
        toListId: listId,
      },
    ])

    setSelectedSource(null)
    setAddingTransition(false)
    setError('')
  }

  function handleRemoveTransition(index) {
    setTransitions((current) =>
      current.filter((_, currentIndex) => currentIndex !== index)
    )
  }

  function handleDragStart(event, listId) {
    if (event.button !== 0) return

    const canvas = event.currentTarget.closest('.workflow-canvas')
    if (!canvas) return

    const rect = canvas.getBoundingClientRect()
    const currentPosition = positions[listId]

    setDragging({
      listId,
      offsetX: event.clientX - rect.left - currentPosition.x,
      offsetY: event.clientY - rect.top - currentPosition.y,
    })

    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function handleDragMove(event) {
    if (!dragging) return

    const canvas = event.currentTarget
    const rect = canvas.getBoundingClientRect()

    const x = Math.max(
      10,
      event.clientX - rect.left - dragging.offsetX
    )

    const y = Math.max(
      10,
      event.clientY - rect.top - dragging.offsetY
    )

    setPositions((current) => ({
      ...current,
      [dragging.listId]: { x, y },
    }))
  }

  function handleDragEnd() {
    setDragging(null)
  }

  async function handleSave() {
    try {
      setSaving(true)
      setError('')

      const result = await updateWorkflow(boardId, transitions)

      onSaved?.(result.board)
      onClose()
    } catch (err) {
      setError(err.message || 'Could not save workflow settings.')
    } finally {
      setSaving(false)
    }
  }

  function handleStartAdding() {
    setAddingTransition((current) => !current)
    setSelectedSource(null)
    setError('')
  }

  if (loading) {
    return (
      <div className="modal-backdrop">
        <div className="modal workflow-modal">
          <p>Loading workflow stages...</p>
        </div>
      </div>
    )
  }

  return (
    <div
      className="modal-backdrop workflow-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) {
          onClose()
        }
      }}
    >
      <div
        className="modal workflow-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="workflow-title"
      >
        <div className="modal-header workflow-header">
          <div>
            <h2 id="workflow-title">Workflow Settings</h2>
            <p className="workflow-subtitle">
              Define which stages a card can move between.
            </p>
          </div>

          <button
            className="icon-button"
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close workflow settings"
          >
            ✕
          </button>
        </div>

        <div className="workflow-toolbar">
          <div className="workflow-instructions">
            {addingTransition ? (
              <span>
                {selectedSource
                  ? 'Now select the destination stage.'
                  : 'Select the source stage first.'}
              </span>
            ) : (
              <span>
                Click an arrow to remove it. Move stages by dragging their
                handle.
              </span>
            )}
          </div>

          <button
            type="button"
            className={`button ${addingTransition ? 'workflow-cancel-add' : 'button-primary'}`}
            onClick={handleStartAdding}
          >
            {addingTransition ? 'Cancel' : '+ Add Transition'}
          </button>
        </div>

        {error && (
          <p className="form-error workflow-error" role="alert">
            {error}
          </p>
        )}

        {lists.length === 0 ? (
          <div className="workflow-empty">
            <h3>No stages yet</h3>
            <p>
              Add lists to this board first. Each list will appear as a
              workflow stage here.
            </p>
          </div>
        ) : (
          <div
            className="workflow-canvas"
            onPointerMove={handleDragMove}
            onPointerUp={handleDragEnd}
            onPointerCancel={handleDragEnd}
          >
            <div
              className="workflow-canvas-content"
              style={{
                width: canvasSize.width,
                height: canvasSize.height,
              }}
            >
              <svg
                className="workflow-connections"
                width={canvasSize.width}
                height={canvasSize.height}
              >
                <defs>
                  <marker
                    id="workflow-arrow"
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="7"
                    markerHeight="7"
                    orient="auto-start-reverse"
                  >
                    <path
                      d="M 0 0 L 10 5 L 0 10 z"
                      fill="#579dff"
                    />
                  </marker>
                </defs>

                {transitions.map((transition, index) => {
                  const from = positions[transition.fromListId]
                  const to = positions[transition.toListId]

                  if (!from || !to) return null

                  return (
                    <g
                      key={`${transition.fromListId}-${transition.toListId}`}
                      className="workflow-edge"
                      onClick={() => handleRemoveTransition(index)}
                    >
                      <path
                        d={getConnectionPath(from, to)}
                        className="workflow-edge-hitbox"
                      />

                      <path
                        d={getConnectionPath(from, to)}
                        className="workflow-edge-line"
                        markerEnd="url(#workflow-arrow)"
                      />

                      <title>Click to remove this transition</title>
                    </g>
                  )
                })}
              </svg>

              {lists.map((list) => {
                const position = positions[list.id]
                if (!position) return null

                const isSelected = selectedSource === list.id

                return (
                  <div
                    key={list.id}
                    className={[
                      'workflow-node',
                      addingTransition ? 'workflow-node-selectable' : '',
                      isSelected ? 'workflow-node-selected' : '',
                    ].join(' ')}
                    style={{
                      left: position.x,
                      top: position.y,
                    }}
                    onClick={() => handleNodeClick(list.id)}
                  >
                    <div
                      className="workflow-node-drag"
                      onPointerDown={(event) => handleDragStart(event, list.id)}
                      onClick={(event) => event.stopPropagation()}
                      title="Drag to move stage"
                    >
                      ⠿
                    </div>

                    <div className="workflow-node-content">
                      <span className="workflow-node-label">STAGE</span>
                      <strong>{list.title}</strong>
                    </div>

                    {isSelected && (
                      <span className="workflow-node-check">Selected</span>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        <div className="workflow-footer">
          <div className="workflow-summary">
            <strong>{transitions.length}</strong>
            {' '}
            allowed {transitions.length === 1 ? 'transition' : 'transitions'}
          </div>

          <div className="workflow-footer-actions">
            <button
              type="button"
              className="button"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </button>

            <button
              type="button"
              className="button button-primary"
              onClick={handleSave}
              disabled={saving || lists.length === 0}
            >
              {saving ? 'Saving...' : 'Save Workflow'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}