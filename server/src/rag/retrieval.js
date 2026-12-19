import { Chunk } from '../models/Chunk.js'
import { embedText } from './embeddings.js'

const MIN_SCORE = 0.2
const EXACT_CARD_KEY_BOOST = 1.0
const KEYWORD_BOOST = 0.05

const STOP_WORDS = new Set(
  'which what where when who does do is are the a an to of for in on with belong belongs have has this that me my'.split(' '),
)

function extractCardKeys(text) {
  return [...new Set(text.match(/\b[A-Z][A-Z0-9]*-\d+\b/gi) || [])].map((k) =>
    k.toUpperCase(),
  )
}

function extractKeywords(question) {
  return question
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 1 && !STOP_WORDS.has(word))
}

function dotProduct(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return 0

  let sum = 0

  for (let i = 0; i < a.length; i++) {
    sum += a[i] * b[i]
  }

  return sum
}

// "Who is working on it?" needs the previous question to make sense.
function withContext(question, history) {
  const isFollowUp =
    /\b(it|its|they|them|that|this|those|these|he|she|him|her)\b/i.test(question)

  if (!isFollowUp || extractCardKeys(question).length) return question

  const previous = [...history].reverse().find((item) => item.role === 'user')

  return previous ? `${previous.text}\n${question}` : question
}

export async function findRelevantChunks(
  boardId,
  cardIds,
  question,
  history = [],
  limit = 8,
) {
  const query = withContext(question, history)
  const queryEmbedding = await embedText(query)
  const cardKeys = extractCardKeys(query)
  const keywords = extractKeywords(query)

  // Retrieve all chunk types, including comments when they exist.
  const chunks = await Chunk.find({
    boardId,
    cardId: { $in: cardIds },
  }).lean()

  const scored = []

  for (const chunk of chunks) {
    const vectorScore = dotProduct(queryEmbedding, chunk.embedding)

    // Only the card's own key, not a parent key or a mention in a description.
    const ownKey = chunk.text
      .split('\n')[0]
      .replace('Card key: ', '')
      .toUpperCase()

    const exactKeyMatch = cardKeys.includes(ownKey)

    const lower = chunk.text.toLowerCase()

    const keywordScore = keywords.length
      ? keywords.filter((word) => lower.includes(word)).length / keywords.length
      : 0

    if (vectorScore >= MIN_SCORE || exactKeyMatch) {
      const score =
        vectorScore +
        (exactKeyMatch ? EXACT_CARD_KEY_BOOST : 0) +
        keywordScore * KEYWORD_BOOST

      scored.push({
        chunk,
        score,
        vectorScore,
        exactKeyMatch,
      })
    }
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, limit)
}