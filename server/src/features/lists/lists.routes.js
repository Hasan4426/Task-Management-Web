import { Router } from 'express'
import { ObjectId } from 'mongodb'
import { ApiError } from '../../errors.js'
import { parseObjectId, requireBoardMember } from '../../middleware/boardAccess.js'
import { readJson, requireJson } from '../../middleware/json.js'
import { MAX_LISTS_PER_BOARD, listInput, publicList } from './lists.shared.js'

function listNotFound() {
  return new ApiError(404, 'LIST_NOT_FOUND', 'This list does not exist on this board.')
}

function invalidTarget(message) {
  return new ApiError(400, 'VALIDATION_ERROR', 'Check the submitted fields.', { moveCardsTo: message })
}

export function createListsRouter({ database, requireAuth }) {
  const router = Router({ mergeParams: true })
  const { db, lists } = database
  const member = [...requireAuth, requireBoardMember]

  router.post('/', member, requireJson, readJson, async (req, res) => {
    const { title } = listInput(req.body)
    const boardId = req.board._id

    if (await lists.countDocuments({ boardId }) >= MAX_LISTS_PER_BOARD) {
      throw new ApiError(409, 'LIST_LIMIT_REACHED', `A board can have at most ${MAX_LISTS_PER_BOARD} lists.`)
    }
    const [last] = await lists.find({ boardId }).sort({ position: -1 }).limit(1).toArray()
    const now = new Date()
    const list = { _id: new ObjectId(), boardId, title, position: last ? last.position + 1 : 0, createdAt: now, updatedAt: now }

    await lists.insertOne(list)
    res.status(201).json({ list: publicList(list) })
  })

  router.get('/', member, async (req, res) => {
    const found = await lists.find({ boardId: req.board._id }).sort({ position: 1, _id: 1 }).toArray()
    res.json({ lists: found.map(publicList) })
  })
  router.patch('/reorder', member, requireJson, readJson, async (req, res) => {
  const { listIds } = req.body

  if (
    !Array.isArray(listIds) ||
    listIds.length > MAX_LISTS_PER_BOARD ||
    listIds.some((id) => typeof id !== 'string' || !/^[a-f\d]{24}$/i.test(id)) ||
    new Set(listIds).size !== listIds.length
  ) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Send a valid ordered list of list IDs.')
  }

  const boardId = req.board._id

  const existingLists = await lists.find({ boardId }).toArray()

  if (
    existingLists.length !== listIds.length ||
    !existingLists.every((list) => listIds.includes(list._id.toHexString()))
  ) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'The submitted lists do not match this board.')
  }

  const now = new Date()

  await Promise.all(
    listIds.map((id, position) =>
      lists.updateOne(
        { _id: new ObjectId(id), boardId },
        { $set: { position, updatedAt: now } }
      )
    )
  )

  const updatedLists = await lists.find({ boardId })
    .sort({ position: 1 })
    .toArray()

  res.json({ lists: updatedLists.map(publicList) })
})
  router.patch('/:listId', member, requireJson, readJson, async (req, res) => {
    const { title } = listInput(req.body)
    const listId = parseObjectId(req.params.listId, listNotFound())
    const list = await lists.findOneAndUpdate(
      { _id: listId, boardId: req.board._id },
      { $set: { title, updatedAt: new Date() } },
      { returnDocument: 'after' },
    )
    if (!list) throw listNotFound()
    res.json({ list: publicList(list) })
  })

  // DELETE /api/boards/:boardId/lists/:listId?moveCardsTo=<otherListId>
  // Cards are never deleted with a list: they are moved to `moveCardsTo`.
  router.delete('/:listId', member, async (req, res) => {
    const boardId = req.board._id
    const listId = parseObjectId(req.params.listId, listNotFound())
    if (!await lists.findOne({ _id: listId, boardId }, { projection: { _id: 1 } })) throw listNotFound()

    const cards = db.collection('cards')
    if (req.query.moveCardsTo === undefined) {
      if (await cards.findOne({ boardId, listId }, { projection: { _id: 1 } })) {
        throw new ApiError(409, 'LIST_NOT_EMPTY', 'This list still has cards. Choose another list to move them to.')
      }
    } else {
      const targetId = parseObjectId(req.query.moveCardsTo, invalidTarget('Choose another list on this board.'))
      if (targetId.equals(listId)) throw invalidTarget('Choose a different list to move the cards to.')
      if (!await lists.findOne({ _id: targetId, boardId }, { projection: { _id: 1 } })) {
        throw invalidTarget('Choose another list on this board.')
      }
      await cards.updateMany({ boardId, listId }, { $set: { listId: targetId } })
    }

    await lists.deleteOne({ _id: listId, boardId })
    res.status(204).end()
  })

  return router
}
