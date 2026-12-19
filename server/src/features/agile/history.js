import mongoose from 'mongoose'
import { Board } from '../../models/Board.js'
import { Card } from '../../models/Card.js'
import { Status } from '../../models/Status.js'
import { eligible } from '../cards/cards.shared.js'
import { ApiError } from '../../errors.js'

mongoose.set('transactionAsyncLocalStorage', true)
const { ObjectId, Mixed } = mongoose.Schema.Types
const schema = new mongoose.Schema({
  boardId: { type: ObjectId, required: true, index: true },
  requestId: String, name: String, plannedStart: String, plannedEnd: String,
  state: { type: String, enum: ['planned', 'active', 'completed'], default: 'planned' },
  startIndex: Number, startedAt: Date, completedAt: Date,
  items: [Mixed], baseline: [Mixed], events: [Mixed]
}, { versionKey: false })
schema.index({ boardId: 1, state: 1 }, { unique: true, partialFilterExpression: { state: 'active' } })
export const Sprint = mongoose.model('Sprint', schema)

export async function inventory(boardId, ids) {
  const cards = await Card.find({ boardId, ...(ids ? { _id: { $in: ids } } : {}) }).lean()
  const done = new Set((await Status.find({ category: 'done' }).distinct('_id')).map(String))
  return cards.map(c => ({
    id: String(c._id), title: c.title, key: c.key, eligible: eligible(c),
    points: c.storyPoints ?? null, done: done.has(String(c.statusId))
  }))
}

export function record(sprint, kind, before, after) {
  sprint.events.push({ at: new Date(), kind, before, after })
}

// Reconcile all affected sprint cards, including bulk column moves and cascaded deletes.
async function reconcile(boardId) {
  const open = await Sprint.find({ boardId, state: { $ne: 'completed' }, 'items.0': { $exists: true } })
  if (!open.length) return
  const cards = await inventory(boardId, open.flatMap(s => s.items.map(i => i.id)))
  const byId = new Map(cards.map(c => [c.id, c]))
  for (const sprint of open) {
    const next = []
    for (const old of sprint.items) {
      const card = byId.get(old.id)
      if (!card?.eligible) {
        record(sprint, card ? 'removed' : 'deleted', old, null)
        continue
      }
      if (old.points !== card.points) {
        record(sprint, 're-estimated', old, { ...old, points: card.points })
      }
      if (old.done !== card.done) {
        record(sprint, card.done ? 'completed' : 'reopened', { ...old, points: card.points }, card)
      }
      next.push(card)
    }
    sprint.items = next
    await sprint.save()
  }
}

// Every transaction takes the same board write first. A concurrent writer retries
// with a fresh snapshot. Never send HTTP responses or socket events inside retries.
export async function boardWrite(req, action, planning = false) {
  const boardId = req.board._id
  if (!req.app.locals.database.transactions) {
    if (planning || await Sprint.exists({ boardId, state: { $ne: 'completed' } })) {
      throw new ApiError(503, 'TRANSACTIONS_REQUIRED', 'Sprint planning requires MongoDB Atlas or a replica set.')
    }
    return action()
  }
  return mongoose.connection.transaction(async () => {
    const board = await Board.findByIdAndUpdate(boardId, { $inc: { agileRevision: 1 } }, { returnDocument: 'after' }).lean()
    if (!board) throw new ApiError(404, 'BOARD_NOT_FOUND', 'Board no longer exists.')
    req.board = board
    const result = await action()
    if (!planning) await reconcile(boardId)
    return result
  })
}
