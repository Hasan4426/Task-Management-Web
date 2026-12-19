import { Router } from 'express'
import { ObjectId } from 'mongodb'
import { Card } from '../../models/Card.js'
import { Comment } from '../../models/Comment.js'
import { User } from '../../models/User.js'
import { parseObjectId, requireBoardMember } from '../../middleware/boardAccess.js'
import { ApiError, logFailure } from '../../errors.js'
import { SummaryProviderError } from './groq.provider.js'
import { createSummaryQuota } from './summary.quota.js'

// Input budget: the newest comments up to these limits, sent to the model oldest first.
export const MAX_SUMMARY_COMMENTS = 50
export const MAX_SUMMARY_INPUT_CHARS = 12000
export const MAX_SUMMARY_OUTPUT_CHARS = 2000

const codePoints = (text) => [...text]
const cardNotFound = () => new ApiError(404, 'CARD_NOT_FOUND', 'This card does not exist or you do not have access to it.')

// Reads the saved thread fresh from MongoDB. Returns chronological comments and whether any were omitted.
export async function loadSummaryInput(boardId, cardId) {
  const newest = await Comment.find({ boardId, cardId })
    .sort({ createdAt: -1, _id: -1 })
    .limit(MAX_SUMMARY_COMMENTS + 1)
    .select({ text: 1, authorId: 1, createdAt: 1 })
    .lean()

  let truncated = newest.length > MAX_SUMMARY_COMMENTS
  const selected = []
  let budget = MAX_SUMMARY_INPUT_CHARS
  for (const comment of newest.slice(0, MAX_SUMMARY_COMMENTS)) {
    const text = typeof comment.text === 'string' ? comment.text.trim() : ''
    if (!text) continue
    const chars = codePoints(text)
    if (chars.length > budget) {
      truncated = true
      // Always keep part of the newest usable comment rather than nothing.
      if (selected.length === 0) selected.push({ ...comment, text: chars.slice(0, budget).join('') })
      break
    }
    budget -= chars.length
    selected.push({ ...comment, text })
  }
  selected.reverse()

  const authorIds = [...new Set(selected.map((c) => String(c.authorId)))].map((id) => new ObjectId(id))
  const users = await User.find({ _id: { $in: authorIds } }).select({ name: 1 }).lean()
  const names = new Map(users.map((u) => [String(u._id), u.name]))
  return {
    truncated,
    comments: selected.map((c) => ({
      author: names.get(String(c.authorId)) || 'Former member',
      text: c.text,
      createdAt: c.createdAt,
    })),
  }
}

function cleanSummary(text) {
  if (typeof text !== 'string') return null
  const trimmed = text.replace(/\r\n?/g, '\n').trim()
  if (!trimmed) return null
  const chars = codePoints(trimmed)
  return chars.length > MAX_SUMMARY_OUTPUT_CHARS ? chars.slice(0, MAX_SUMMARY_OUTPUT_CHARS - 1).join('').trimEnd() + '…' : trimmed
}

class SummaryTimeout extends Error {}

function rejectOnAbort(signal) {
  return new Promise((_resolve, reject) => {
    const fail = () => reject(signal.reason ?? new Error('aborted'))
    if (signal.aborted) fail()
    else signal.addEventListener('abort', fail, { once: true })
  })
}

// POST /api/boards/:boardId/cards/:cardId/comment-summary
// Any board member can summarize a card's saved comments. Nothing is read from the request body.
export function createCommentSummaryRouter({ requireAuth, provider, limits, logger = console }) {
  const router = Router({ mergeParams: true })
  const quota = createSummaryQuota({ limit: limits.rateLimit, windowMs: limits.rateWindowMs })

  router.post('/', ...requireAuth, requireBoardMember, async (req, res) => {
    const cardId = parseObjectId(req.params.cardId, cardNotFound())
    const card = await Card.exists({ _id: cardId, boardId: req.board._id })
    if (!card) throw cardNotFound()

    const { comments, truncated } = await loadSummaryInput(req.board._id, cardId)
    if (comments.length === 0) return res.json({ summary: null, truncated: false })

    if (!provider) {
      throw new ApiError(503, 'AI_SUMMARY_UNAVAILABLE', 'AI summaries are not configured on this server.')
    }

    const reservation = quota.reserve(req.user.id)
    if (!reservation.ok) {
      res.set('Retry-After', String(reservation.retryAfterSeconds))
      throw reservation.reason === 'in_progress'
        ? new ApiError(429, 'SUMMARY_IN_PROGRESS', 'A summary is already being generated. Please wait for it to finish.')
        : new ApiError(429, 'RATE_LIMITED', 'You have reached the summary limit. Try again later.')
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(new SummaryTimeout()), limits.timeoutMs)
    // Stop paying for a generation nobody will read.
    const onClose = () => { if (!res.writableEnded) controller.abort() }
    res.on('close', onClose)
    try {
      const text = await Promise.race([
        provider.summarize({ comments, truncated, signal: controller.signal }),
        rejectOnAbort(controller.signal),
      ])
      const summary = cleanSummary(text)
      if (!summary) throw new SummaryProviderError('failed', 'empty output')
      return res.json({ summary, truncated })
    } catch (error) {
      if (controller.signal.reason instanceof SummaryTimeout) {
        throw new ApiError(504, 'AI_SUMMARY_TIMEOUT', 'The AI service took too long to respond. Please try again.')
      }
      if (controller.signal.aborted) return undefined // client went away
      logFailure(logger, 'ai_summary_failed', error)
      if (error instanceof SummaryProviderError && error.kind === 'busy') {
        res.set('Retry-After', '30')
        throw new ApiError(503, 'AI_SUMMARY_BUSY', 'The AI service is busy right now. Please try again shortly.')
      }
      throw new ApiError(502, 'AI_SUMMARY_FAILED', 'The summary could not be generated. Please try again.')
    } finally {
      clearTimeout(timer)
      res.off('close', onClose)
      reservation.release()
    }
  })

  return router
}
