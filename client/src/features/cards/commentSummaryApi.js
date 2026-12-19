import { apiRequest } from '../../api/client.js'

// Asks the server to summarize the saved comments of one card.
// Resolves to { summary: string | null, truncated: boolean }.
export function summarizeComments(boardId, cardId, signal) {
  return apiRequest(`/api/boards/${boardId}/cards/${cardId}/comment-summary`, { method: 'POST', signal })
}
