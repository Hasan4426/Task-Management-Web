// API functions
import { apiRequest } from '../../api/client.js'

export const listLists = (boardId, signal) =>
  apiRequest(`/api/boards/${boardId}/lists`, { signal })

// Retrieve statuses available to the current user.
export const getStatuses = (boardId, signal) =>
  apiRequest(`/api/boards/${boardId}/statuses`, { signal })

// Create a custom status.
export const createStatus = (boardId, data) =>
  apiRequest(`/api/boards/${boardId}/statuses`, {
    method: 'POST',
    body: data,
  })

// Create a list with exactly one assigned status.
export const createList = (boardId, data) =>
  apiRequest(`/api/boards/${boardId}/lists`, {
    method: 'POST',
    body: data,
  })

export const updateList = (boardId, listId, title) =>
  apiRequest(`/api/boards/${boardId}/lists/${listId}`, {
    method: 'PATCH',
    body: { title },
  })

export const deleteList = (boardId, listId, moveCardsTo) => {
  const query = moveCardsTo ? `?moveCardsTo=${moveCardsTo}` : ''
  return apiRequest(`/api/boards/${boardId}/lists/${listId}${query}`, {
    method: 'DELETE',
  })
}

export const reorderLists = (boardId, listIds) =>
  apiRequest(`/api/boards/${boardId}/lists/reorder`, {
    method: 'PATCH',
    body: { listIds },
  })

export const updateListLimits = (boardId, listId, limits) =>
  apiRequest(`/api/boards/${boardId}/lists/${listId}/limits`, {
    method: 'PATCH',
    body: limits,
  })