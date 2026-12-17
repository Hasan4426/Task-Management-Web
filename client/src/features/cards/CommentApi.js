import { apiRequest } from '../../api/client.js'

export async function getComments(boardId, cardId) {
  const data = await apiRequest(`/api/boards/${boardId}/cards/${cardId}/comments`)
  return data.comments
}

export async function createComment(boardId, cardId, text) {
  const data = await apiRequest(`/api/boards/${boardId}/cards/${cardId}/comments`, {
    method: 'POST',
    body: { text },
  })
  return data.comment
}

export async function deleteComment(boardId, cardId, commentId) {
  return apiRequest(`/api/boards/${boardId}/cards/${cardId}/comments/${commentId}`, {
    method: 'DELETE',
  })
}