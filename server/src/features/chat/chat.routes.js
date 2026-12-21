import { json, Router } from 'express'
import { ApiError, logFailure } from '../../errors.js'
import { requireBoardMember } from '../../middleware/boardAccess.js'
import { readJson, requireJson } from '../../middleware/json.js'
import { SummaryProviderError } from '../ai/groq.provider.js'
import { createSummaryQuota } from '../ai/summary.quota.js'
import { resolveScope } from '../../rag/scope.js'
import { findRelevantChunks } from '../../rag/retrieval.js'
import { loadCardPlaces, buildOverview } from '../../rag/overview.js'
import { SYSTEM_PROMPT, buildContext, buildUserMessage } from '../../rag/prompt.js'

// the chat always uses the whole board
const WHOLE_BOARD = { type: 'board' }

// A full question and six history messages can exceed 8 KiB, especially when JSON-escaped.
const readChatJson = json({ limit: '80kb', inflate: false })

function readQuestion(body) {
  const question = typeof body?.question === 'string' ? body.question.trim() : ''

  if (!question || question.length > 500) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Check the submitted fields.', {
      question: 'Enter a question of 1 to 500 characters.',
    })
  }

  return question
}

function readHistory(body) {
  const history = body?.history

  if (history === undefined) return []

  const valid =
    Array.isArray(history) &&
    history.length <= 6 &&
    history.every(
      (item) =>
        item &&
        (item.role === 'user' || item.role === 'assistant') &&
        typeof item.text === 'string' &&
        item.text.length <= 2000,
    )

  if (!valid) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Check the submitted fields.', {
      history: 'Send at most 6 previous messages.',
    })
  }

  return history
}

export function createChatRouter({
  requireAuth,
  provider = null,
  limits = {},
  logger = console,
  quota,
} = {}) {
  const router = Router({ mergeParams: true })
  const member = [...requireAuth, requireBoardMember]
  const timeoutMs = limits.timeoutMs ?? 60000
  const maxOutputTokens = limits.maxOutputTokens ?? 800
  const limiter = quota ?? createSummaryQuota({
    limit: limits.rateLimit ?? 20,
    windowMs: limits.rateWindowMs ?? 15 * 60 * 1000,
  })

  // 1. SEARCH (test route: shows what retrieval finds, no LLM)
  router.post('/search', member, requireJson, readJson, async (req, res) => {
    const boardId = req.board._id
    const question = readQuestion(req.body)

    const { cardIds } = await resolveScope(boardId, WHOLE_BOARD)

    const found = await findRelevantChunks(boardId, cardIds, question)

    res.json({
      cardsInScope: cardIds.length,
      results: found.map((item) => ({
        score: Number(item.vectorScore.toFixed(3)),
        exactKeyMatch: item.exactKeyMatch,
        text: item.chunk.text,
      })),
    })
  })

  // 2. CHAT
  router.post('/', member, requireJson, readChatJson, async (req, res) => {
    if (!provider) {
      throw new ApiError(503, 'AI_UNAVAILABLE', 'The assistant is not configured right now.')
    }

    const boardId = req.board._id
    const question = readQuestion(req.body)
    const history = readHistory(req.body)

    // The server decides which cards and lists the chat may use.
    const { cardIds, listIds } = await resolveScope(boardId, WHOLE_BOARD)

    if (cardIds.length === 0) {
      return res.json({
        answer: 'There are no cards in the selected scope.',
        sources: [],
      })
    }

    const reservation = limiter.reserve(String(req.user.id))
    if (!reservation.ok) {
      res.set('Retry-After', String(reservation.retryAfterSeconds))
      throw new ApiError(
        429,
        reservation.reason === 'in_progress' ? 'AI_IN_PROGRESS' : 'RATE_LIMITED',
        reservation.reason === 'in_progress'
          ? 'Buddy is already answering your previous question. Please wait a moment.'
          : 'You have asked too many questions recently. Please try again later.',
      )
    }

    let answer = ''
    let places
    try {
      const found = await findRelevantChunks(
        boardId,
        cardIds,
        question,
        history,
      )

      places = await loadCardPlaces(boardId, cardIds, listIds)
      const overview = buildOverview(places)
      const context = buildContext(found, places)

      const messages = [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: buildUserMessage(overview, context, history, question) },
      ]

      const rawAnswer = await provider.complete({
        messages,
        maxOutputTokens,
        temperature: 0.2,
        signal: AbortSignal.timeout(timeoutMs),
      })

      answer = typeof rawAnswer === 'string' ? rawAnswer.trim() : ''
      if (!answer) {
        throw new SummaryProviderError('failed', 'empty response')
      }
    } catch (err) {
      logFailure(logger, 'ai_chat_failed', err)
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        throw new ApiError(504, 'AI_TIMEOUT', 'The assistant took too long to respond. Please try again.')
      }
      if (err instanceof SummaryProviderError && err.kind === 'busy') {
        throw new ApiError(503, 'AI_BUSY', 'The assistant is busy right now. Please try again shortly.')
      }
      throw new ApiError(502, 'AI_FAILED', 'The assistant could not answer right now.')
    } finally {
      reservation.release()
    }

    // Show only the cards that the answer mentions.
    const sources = []
    const answerLower = answer.toLowerCase()

    for (const card of places.cards) {
      const mentionsKey = card.key && answer.includes(card.key)
      const mentionsTitle =
        card.title && answerLower.includes(card.title.toLowerCase())

      if (mentionsKey || mentionsTitle) {
        sources.push({
          id: String(card._id),
          key: card.key,
          title: card.title,
        })
      }
    }

    res.json({ answer, sources })
  })

  return router
}