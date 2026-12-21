
import { apiRequest } from '../../api/client.js'

export async function getCards(boardId) {
  const data = await apiRequest(`/api/boards/${boardId}/cards`)
  return data.cards
}

export async function createCard(boardId, { title, listId }) {
  const data = await apiRequest(`/api/boards/${boardId}/cards`, {
    method: 'POST',
    body: { title, listId },
  })
  return data.card
}

export async function updateCard(boardId, cardId, updates) {
  const data = await apiRequest(`/api/boards/${boardId}/cards/${cardId}`, {
    method: 'PATCH',
    body: updates,
  })
  return data.card
}
export async function getAssignees(boardId){
  const data = await apiRequest(`/api/boards/${boardId}/cards/assignees`,)
  return data.assignees
}
export async function deleteCard(boardId, cardId) {
  return apiRequest(`/api/boards/${boardId}/cards/${cardId}`, {
    method: 'DELETE',
  })
}
//labels
export async function getLabels(boardId) {
  const data = await apiRequest(`/api/boards/${boardId}/cards/labels`)
  return data.labels
}

export async function createLabel(boardId, name) {
  const data = await apiRequest(`/api/boards/${boardId}/cards/labels`, {
    method: 'POST',
    body: { name },
  })
  return data.label
}