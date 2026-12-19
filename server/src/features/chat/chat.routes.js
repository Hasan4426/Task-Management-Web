import { Router } from 'express'
import { ApiError } from '../../errors.js'
import { requireBoardMember } from '../../middleware/boardAccess.js'
import { readJson, requireJson } from '../../middleware/json.js'
import { resolveScope } from '../../rag/scope.js'
import { findRelevantChunks } from '../../rag/retrieval.js'
import { loadCardPlaces, buildOverview } from '../../rag/overview.js'
import { SYSTEM_PROMPT, buildContext, buildUserMessage } from '../../rag/prompt.js'

const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions'
const GROQ_MODEL = 'openai/gpt-oss-20b'
// the chat always uses the whole board
const WHOLE_BOARD = { type: 'board' }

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

// Send the prompt to Groq and return its generated answer.
async function generateAnswer(overview, context, history, question) {
  const apiKey = process.env.GROQ_API_KEY

  if (!apiKey) {
    throw new Error('GROQ_API_KEY is missing from the environment.')
  }

  const response = await fetch(GROQ_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      max_tokens: 800,
      messages: [
        {
          role: 'system',
          content: SYSTEM_PROMPT,
        },
        {
          role: 'user',
          content: buildUserMessage(overview, context, history, question),
        },
      ],
    }),
    signal: AbortSignal.timeout(60000),
  })

  const data = await response.json()

  if (!response.ok) {
    const message =
      data?.error?.message || `Groq API returned status ${response.status}`

    throw new Error(message)
  }

  const answer = data?.choices?.[0]?.message?.content

  if (typeof answer !== 'string' || !answer.trim()) {
    throw new Error('Groq returned an empty or invalid response.')
  }

  return answer.trim()
}

export function createChatRouter({ requireAuth }) {
  const router = Router({ mergeParams: true })
  const member = [...requireAuth, requireBoardMember]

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
  router.post('/', member, requireJson, readJson, async (req, res) => {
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

    const found = await findRelevantChunks(
      boardId,
      cardIds,
      question,
      history,
    )

    const places = await loadCardPlaces(boardId, cardIds, listIds)
    const overview = buildOverview(places)
    const context = buildContext(found, places)

    let answer = ''

    try {
      answer = await generateAnswer(
        overview,
        context,
        history,
        question,
      )
    } catch (err) {
      console.error('Groq API error:', err.message)

      throw new ApiError(
        502,
        'AI_FAILED',
        'The assistant could not answer right now.',
      )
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