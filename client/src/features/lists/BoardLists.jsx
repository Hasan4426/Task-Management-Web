import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useRealtime } from '../../api/realtime.js'
import ChatPanel from '../rag/ChatPanel'

import AddListForm from './AddListForm.jsx'
import DeleteListDialog from './DeleteListDialog.jsx'
import ListColumn from './ListColumn.jsx'

import {
  listLists,
  getStatuses,
  updateList,
  reorderLists,
  updateListLimits,
} from './listsApi.js'

import { useCards } from '../cards/CardsContext.jsx'
import CardDetails from '../cards/CardDetails.jsx'

function statusCatalogKey(boardId, lists) {
  return `${boardId}:${[...new Set(lists.map((list) => list.statusId))].sort().join(',')}`
}

export default function BoardLists({
  boardId,
  renderCards,
  onListDeleted,
  chatOpen,
  boardName,
  onCloseChat,
}) {
  const { cards, error: cardsError, clearError, selectedCardId, setSelectedCardId } = useCards()
  const catalogKey = useRef(null)
  const closeCard = useCallback(() => setSelectedCardId(null), [setSelectedCardId])

  const [state, setState] = useState({
    status: 'loading',
    lists: [],
    statuses: [],
    error: '',
  })

  const [deleting, setDeleting] = useState(null)
  const [draggedId, setDraggedId] = useState(null)
  const [reordering, setReordering] = useState(false)

  const load = useCallback(async (signal) => {
    setState((previous) => ({
      ...previous,
      status: 'loading',
      error: '',
    }))

    try {
      // Read the status catalog after the lists so a newly shared status is included.
      const { lists } = await listLists(boardId, signal)
      const { statuses } = await getStatuses(boardId, signal)

      if (signal?.aborted) return
      catalogKey.current = statusCatalogKey(boardId, lists)
      setState({
        status: 'ready',
        lists,
        statuses,
        error: '',
      })
    } catch (failure) {
      if (signal?.aborted) return

      setState((previous) => ({
        ...previous,
        status: 'error',
        error: failure.message,
      }))
    }
  }, [boardId])

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)

    return () => controller.abort()
  }, [load])

  const currentCatalogKey = statusCatalogKey(boardId, state.lists)
  // A shared status can appear or disappear when the set of list statuses changes.
  useEffect(() => {
    if (state.status !== 'ready' || catalogKey.current === currentCatalogKey) return
    const controller = new AbortController()
    getStatuses(boardId, controller.signal).then(({ statuses }) => {
      if (controller.signal.aborted) return
      catalogKey.current = currentCatalogKey
      setState((previous) => ({ ...previous, statuses }))
    }).catch((failure) => {
      if (!controller.signal.aborted) {
        setState((previous) => ({ ...previous, status: 'error', error: failure.message }))
      }
    })
    return () => controller.abort()
  }, [boardId, currentCatalogKey, state.status])

  // Listen for real-time changes made by other board members.
  useRealtime(
    {
      'list:created': (newList) => {
        setState((previous) => {
          const alreadyExists = previous.lists.some(
            (list) => list.id === newList.id
          )

          if (alreadyExists) return previous

          return {
            ...previous,
            lists: [...previous.lists, newList].sort(
              (a, b) => a.position - b.position
            ),
          }
        })
      },

      'list:updated': (updatedList) => {
        setState((previous) => ({
          ...previous,
          lists: previous.lists.map((list) =>
            list.id === updatedList.id ? updatedList : list
          ),
        }))
      },

      'list:deleted': ({ listId }) => {
        setState((previous) => ({
          ...previous,
          lists: previous.lists.filter(
            (list) => list.id !== listId
          ),
        }))
      },

      'list:reordered': (updatedLists) => {
        setState((previous) => ({
          ...previous,
          lists: updatedLists,
        }))
      },

      onReconnect: () => {
        void load()
      },
    },
    { boardId }
  )

  // Associate each list with its actual status document.
  const listsWithStatuses = state.lists.map((list) => ({
    ...list,
    status: state.statuses.find(
      (status) => status.id === list.statusId
    ) ?? null,
  }))

  // All statuses currently assigned to lists on this board.
  const usedStatusIds = new Set(
    state.lists.map((list) => list.statusId).filter(Boolean)
  )

  // Only statuses assigned to columns can be selected by cards.
  const boardStatuses = state.statuses.filter(
    (status) => usedStatusIds.has(status.id)
  )

  const selectedCard = cards.find((card) => card.id === selectedCardId)
  const cardDialog = selectedCard ? (
    <CardDetails key={selectedCard.id} card={selectedCard} statuses={boardStatuses} onClose={closeCard} />
  ) : null

  function openSourceCard(cardId) {
    if (!cards.some((card) => card.id === cardId)) return false
    setSelectedCardId(cardId)
    return true
  }

  // Render ChatPanel for the current board.
  const chatPanel = chatOpen ? (
    <ChatPanel
      key={`buddy:${boardId}`}
      boardId={boardId}
      boardName={boardName}
      onClose={onCloseChat}
      onOpenCard={openSourceCard}
    />
  ) : null

  const closeDelete = useCallback(() => setDeleting(null), [])

  function replaceList(listId, next) {
    setState((previous) => ({
      ...previous,
      lists: previous.lists.map((list) =>
        list.id === listId ? next : list
      ),
    }))
  }

  async function handleRename(list, title) {
    const trimmed = title.trim()

    if (!trimmed || trimmed === list.title) return

    replaceList(list.id, { ...list, title: trimmed })

    try {
      const { list: saved } = await updateList(
        boardId,
        list.id,
        trimmed
      )

      replaceList(list.id, saved)
    } catch (failure) {
      replaceList(list.id, list)
      window.alert(failure.fields?.title ?? failure.message)
    }
  }

  function handleDeleted(list, movedTo) {
    setDeleting(null)

    setState((previous) => ({
      ...previous,
      lists: previous.lists
        .filter((other) => other.id !== list.id)
        .map((item, index) => ({
          ...item,
          position: index,
        })),
    }))

    onListDeleted?.({ list, movedTo })
  }

  async function saveOrder(nextLists, previousLists) {
    if (reordering) return

    setReordering(true)

    setState((previous) => ({
      ...previous,
      lists: nextLists,
    }))

    try {
      const { lists: savedLists } = await reorderLists(
        boardId,
        nextLists.map((list) => list.id)
      )

      setState((previous) => ({
        ...previous,
        lists: savedLists,
      }))
    } catch (failure) {
      setState((previous) => ({
        ...previous,
        lists: previousLists,
      }))

      window.alert(
        `Could not save the new list order: ${failure.message}`
      )
    } finally {
      setReordering(false)
      setDraggedId(null)
    }
  }

  function moveList(listId, direction) {
    if (reordering) return

    const previousLists = state.lists

    const currentIndex = previousLists.findIndex(
      (list) => list.id === listId
    )

    const nextIndex = currentIndex + direction

    if (nextIndex < 0 || nextIndex >= previousLists.length) return

    const nextLists = [...previousLists]

    const [movedList] = nextLists.splice(currentIndex, 1)

    nextLists.splice(nextIndex, 0, movedList)

    void saveOrder(
      nextLists.map((list, index) => ({
        ...list,
        position: index,
      })),
      previousLists
    )
  }

  function handleDragStart(event, listId) {
    if (reordering) {
      event.preventDefault()
      return
    }

    setDraggedId(listId)

    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', listId)
  }

  function handleDragOver(event) {
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
  }

  function handleDrop(event, targetId) {
    event.preventDefault()

    if (!draggedId || draggedId === targetId || reordering) {
      setDraggedId(null)
      return
    }

    const previousLists = state.lists

    const sourceIndex = previousLists.findIndex(
      (list) => list.id === draggedId
    )

    const targetIndex = previousLists.findIndex(
      (list) => list.id === targetId
    )

    if (sourceIndex === -1 || targetIndex === -1) return

    const rect = event.currentTarget.getBoundingClientRect()

    const insertAfter =
      event.clientX > rect.left + rect.width / 2

    const nextLists = [...previousLists]

    const [movedList] = nextLists.splice(sourceIndex, 1)

    let insertionIndex = nextLists.findIndex(
      (list) => list.id === targetId
    )

    if (insertAfter) insertionIndex += 1

    nextLists.splice(insertionIndex, 0, movedList)

    const updatedLists = nextLists.map((list, index) => ({
      ...list,
      position: index,
    }))

    void saveOrder(updatedLists, previousLists)
  }

  async function handleUpdateLimits(list, limits) {
    const { list: saved } = await updateListLimits(
      boardId,
      list.id,
      limits
    )

    replaceList(list.id, saved)
  }

  function handleStatusCreated(status) {
    setState((previous) => ({
      ...previous,
      statuses: [...previous.statuses, status],
    }))
  }

  // Loading state: keep ChatPanel available.
  if (state.status === 'loading' && state.lists.length === 0) {
    return (
      <>
        <p role="status" className="list-notice">
          Loading lists…
        </p>

        {chatPanel}
        {cardDialog}
      </>
    )
  }

  // Error state: keep ChatPanel available.
  if (state.status === 'error') {
    return (
      <>
        <div role="alert" className="list-notice">
          {state.error}{' '}
          <button
            className="link-button"
            onClick={() => void load()}
          >
            Try again
          </button>
        </div>

        {chatPanel}
        {cardDialog}
      </>
    )
  }

  return (
    <>
      {cardsError && !selectedCard && (
        <div role="alert" className="list-notice">
          {cardsError}{' '}
          <button className="link-button" onClick={clearError}>
            Dismiss
          </button>
        </div>
      )}

      {listsWithStatuses.map((list, index) => (
        <ListColumn
          key={list.id}
          list={list}
          statuses={boardStatuses}
          onRename={handleRename}
          onDelete={setDeleting}
          onMove={moveList}
          onUpdateLimits={handleUpdateLimits}
          canMoveLeft={index > 0}
          canMoveRight={index < state.lists.length - 1}
          draggable={!reordering}
          isDragging={draggedId === list.id}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
          onDragEnd={() => setDraggedId(null)}
        >
          {renderCards?.(list, boardStatuses)}
        </ListColumn>
      ))}

      <AddListForm
        boardId={boardId}
        hasLists={state.lists.length > 0}
        statuses={state.statuses}
        usedStatusIds={usedStatusIds}
        onStatusCreated={handleStatusCreated}
        onCreated={(newList) =>
          setState((previous) => {
            const alreadyExists = previous.lists.some(
              (list) => list.id === newList.id
            )

            if (alreadyExists) return previous

            return {
              ...previous,
              lists: [...previous.lists, newList].sort(
                (a, b) => a.position - b.position
              ),
            }
          })
        }
      />

      {deleting && (
        <DeleteListDialog
          boardId={boardId}
          list={deleting}
          otherLists={state.lists.filter(
            (list) => list.id !== deleting.id
          )}
          onDeleted={handleDeleted}
          onClose={closeDelete}
        />
      )}

      {chatPanel}
      {cardDialog}
    </>
  )
}