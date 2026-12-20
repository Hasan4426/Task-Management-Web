import { apiRequest } from '../../api/client.js'

export const listBoards = (signal, pagination) => {
  const query = pagination ? `?${new URLSearchParams(pagination)}` : ''
  return apiRequest(`/api/boards${query}`, { signal })
}
export const getBoard = (boardId, signal) => apiRequest(`/api/boards/${boardId}`, { signal })
export const searchBoards = (q, signal) => apiRequest(`/api/boards/search?q=${encodeURIComponent(q)}`, { signal })
export const createBoard = (body) => apiRequest('/api/boards', { method: 'POST', body })
export const updateBoard = (boardId, body) => apiRequest(`/api/boards/${boardId}`, { method: 'PATCH', body })
export const updateWorkflow = (boardId, workflowEnabled, transitions) =>apiRequest(`/api/boards/${boardId}/workflow`, {method: 'PATCH',
    body: {
      workflowEnabled,
      transitions,
    },
  })
export const deleteBoard = (boardId) => apiRequest(`/api/boards/${boardId}`, { method: 'DELETE' })

export const listTemplates = (signal) => apiRequest('/api/boards/templates', { signal })
export const setBoardStarred = (boardId, starred) =>
  apiRequest(`/api/boards/${boardId}/star`, { method: starred ? 'PUT' : 'DELETE' })
export const archiveBoard = (boardId) => apiRequest(`/api/boards/${boardId}/archive`, { method: 'POST' })
export const restoreBoard = (boardId) => apiRequest(`/api/boards/${boardId}/restore`, { method: 'POST' })
export const listActivity = (boardId, before) =>
  apiRequest(`/api/boards/${boardId}/activity${before ? `?before=${before}` : ''}`)

export const listMembers = (boardId) => apiRequest(`/api/boards/${boardId}/members`)
export const removeMember = (boardId, userId) => apiRequest(`/api/boards/${boardId}/members/${userId}`, { method: 'DELETE' })
export const listBoardInvitations = (boardId) => apiRequest(`/api/boards/${boardId}/invitations`)
export const inviteToBoard = (boardId, email) => apiRequest(`/api/boards/${boardId}/invitations`, { method: 'POST', body: { email } })
export const cancelInvitation = (boardId, invitationId) =>
  apiRequest(`/api/boards/${boardId}/invitations/${invitationId}`, { method: 'DELETE' })
export const resendInvitation = (boardId, invitationId) =>
  apiRequest(`/api/boards/${boardId}/invitations/${invitationId}/resend`, { method: 'POST' })

export const listMyInvitations = (signal) => apiRequest('/api/invitations', { signal })
export const acceptInvitation = (invitationId) => apiRequest(`/api/invitations/${invitationId}/accept`, { method: 'POST' })
export const declineInvitation = (invitationId) => apiRequest(`/api/invitations/${invitationId}/decline`, { method: 'POST' })
