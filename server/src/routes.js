
import { sprintRouter } from './features/agile/routes.js'
import { createBoardsRouter } from './features/boards/boards.routes.js'
import { createBoardMembersRouter, createInvitationsRouter } from './features/boards/invitations.routes.js'
import { createListsRouter } from './features/lists/lists.routes.js'
import { createCardsRouter } from './features/cards/cards.routes.js'
import { createStatusesRouter } from './features/statuses/statuses.routes.js'
import { createCommentSummaryRouter } from './features/ai/comment-summary.routes.js'
import { createChatRouter } from './features/chat/chat.routes.js'

export function registerRoutes(app) {
  const { database, requireAuth, aiSummary, aiChat, logger } = app.locals
  const deps = { database, requireAuth }

  app.use('/api/boards/:boardId/sprints', sprintRouter(deps))
  app.use('/api/boards', createBoardsRouter(deps))
  app.use('/api/boards/:boardId', createBoardMembersRouter(deps))
  app.use('/api/boards/:boardId/lists', createListsRouter(deps))
  app.use('/api/boards/:boardId/cards/:cardId/comment-summary', createCommentSummaryRouter({ requireAuth, logger, ...aiSummary }))
  app.use('/api/boards/:boardId/cards', createCardsRouter(deps))
  app.use('/api/invitations', createInvitationsRouter(deps))
  app.use('/api/boards/:boardId/statuses', createStatusesRouter(deps))
  app.use('/api/boards/:boardId/chat', createChatRouter({ requireAuth, logger, ...aiChat }))
}
