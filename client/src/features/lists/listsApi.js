import { apiRequest } from '../../api/client.js'

export const listLists = (boardId, signal) => //signal helps prevent unnecessary requests
//if you navigate to somewhere else before the request completes
  apiRequest(`/api/boards/${boardId}/lists`, { signal })

export const createList = (boardId, title) =>
  apiRequest(`/api/boards/${boardId}/lists`, {
    method: 'POST',
    body: { title },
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