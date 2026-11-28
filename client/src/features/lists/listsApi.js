import { apiRequest } from '../../api/client.js'

export const listLists = (boardId, signal) =>
  apiRequest(`/api/boards/${boardId}/lists`, { signal })

export const createList = (boardId, title) =>
  apiRequest(`/api/boards/${boardId}/lists`, { method: 'POST', body: { title } })

export const updateList = (boardId, listId, title) =>
  apiRequest(`/api/boards/${boardId}/lists/${listId}`, {
    method: 'PATCH',
    body: { title },
  })

export const deleteList = (boardId, listId, moveCardsTo) =>
  apiRequest(`/api/boards/${boardId}/lists/${listId}${moveCardsTo ? `?moveCardsTo=${moveCardsTo}` : ''}`, {
    method: 'DELETE',
  })

export const reorderLists = (boardId, listIds) =>
  apiRequest(`/api/boards/${boardId}/lists/reorder`, {
    method: 'PATCH',
    body: { listIds },
  })