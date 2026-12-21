import { Card } from '../models/Card.js'
import { User } from '../models/User.js'
import { Chunk } from '../models/Chunk.js'
import { embedText } from './embeddings.js'
import { buildCardText } from './chunkBuilders.js'

// Build or rebuild the chunk belonging to one card.
export async function reindexCard(cardId) {
  const card = await Card.findById(cardId).lean()

  // If the card no longer exists, remove its chunks.
  if (!card) {
    await Chunk.deleteMany({ cardId })
    return
  }

  const [users, parent] = await Promise.all([
    User.find({ _id: { $in: card.assigneeId || [] } }).select('name').lean(),
    card.parentId ? Card.findById(card.parentId).select('title key').lean() : Promise.resolve(null),
  ])

  const assigneeNames = users.map((user) => user.name).filter(Boolean)

  const text = buildCardText(card, { assigneeNames, parent })
  const embedding = await embedText(text)

  // Update the existing chunk or create it if it doesn't exist.
  await Chunk.findOneAndUpdate(
    { cardId: card._id, kind: 'card', sourceId: card._id },
    { $set: { boardId: card.boardId, text, embedding } },
    { upsert: true, returnDocument: 'after' },
  )
}

// Delete all chunks belonging to a card.
export async function deleteCardChunks(cardId) {
  await Chunk.deleteMany({ cardId })
}

// Index cards matching an optional filter (e.g. { boardId }).
export async function reindexCards(filter = {}) {
  const cards = await Card.find(filter).select('_id').lean()
  for (const card of cards) {
    await reindexCard(card._id)
  }
  return { indexed: cards.length }
}

// Index all existing cards.
export async function indexAll() {
  const cards = await Card.find().select('_id').lean()

  console.log(`Indexing ${cards.length} cards...`)

  for (const [index, card] of cards.entries()) {
    await reindexCard(card._id)
    console.log(`Indexed ${index + 1}/${cards.length} cards`)
  }

  // Remove chunks belonging to cards that no longer exist (any kind of chunk).
  const cardIds = cards.map((card) => card._id)
  await Chunk.deleteMany({ cardId: { $nin: cardIds } })

  console.log('Indexing completed.')
}