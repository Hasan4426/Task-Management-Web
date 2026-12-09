import { Router } from 'express'
import { ObjectId } from 'mongodb'
import { ApiError } from '../../errors.js'
import { parseObjectId, requireBoardMember } from '../../middleware/boardAccess.js'
import { readJson, requireJson } from '../../middleware/json.js'
import { PRIORITIES, TYPES, publicCard } from './cards.shared.js'

// ---------- errors ----------
// your version: res.status(404).json({ message: "..." })
// team version: throw an ApiError, the shared error handler sends it as JSON

function badRequest(message) {
  return new ApiError(400, 'VALIDATION_ERROR', message)
}
function cardNotFound() {
  return new ApiError(404, 'CARD_NOT_FOUND', 'This card does not exist on this board.')
}
function listNotFound() {
  return new ApiError(404, 'LIST_NOT_FOUND', 'This list does not exist on this board.')
}
function parentNotFound() {
  return new ApiError(404, 'PARENT_NOT_FOUND', 'The parent card does not exist on this board.')
}

// Returns an error message if a field is invalid, otherwise null.
// Only checks the fields that were actually sent.   (same function as in your cardRoutes.js)
function cardFieldsError(fields) {
  if (fields.type !== undefined && !TYPES.includes(fields.type)) {
    return 'Type must be task, story or subtask'
  }
  if (fields.priority !== undefined && !PRIORITIES.includes(fields.priority)) {
    return 'Priority must be low, medium or high'
  }
  if (fields.description !== undefined && typeof fields.description !== 'string') {
    return 'Description must be text'
  }
  if (
    fields.dueDate !== undefined &&
    fields.dueDate !== null &&
    fields.dueDate !== '' &&
    Number.isNaN(new Date(fields.dueDate).getTime())
  ) {
    return 'Due date is not a valid date'
  }
  if (fields.rank !== undefined && typeof fields.rank !== 'number') {
    return 'Rank must be a number'
  }
  return null
}

export function createCardsRouter({ database, requireAuth }) {
  const router = Router({ mergeParams: true })
  const { db, boards, lists } = database
  const cards = db.collection('cards')                  // your version: the Card model
  const member = [...requireAuth, requireBoardMember]   // must be logged in AND a member of this board

  // The list must exist AND belong to this board.
  // your version: List.findOne({ _id: req.body.list, board: req.params.boardId })
  async function findList(rawListId, boardId) {
    const listId = parseObjectId(rawListId, listNotFound())
    const list = await lists.findOne({ _id: listId, boardId })
    if (!list) throw listNotFound()
    return list
  }

  // Find the list associated with a particular status.
  // Each status belongs to exactly one list on a board.
  async function findListByStatus(rawStatusId, boardId) {
    if (
      typeof rawStatusId !== 'string' ||
      !/^[a-f\d]{24}$/i.test(rawStatusId)
    ) {
      throw badRequest('Choose a valid status')
    }

    const statusId = new ObjectId(rawStatusId)

    const list = await lists.findOne({
      boardId,
      statusId,
    })

    if (!list) {
      throw badRequest('This status is not assigned to a list on this board')
    }

    return list
  }

  // ---------- GET all cards in a board ----------
  // (no more "Board not found" check: requireBoardMember already did it and set req.board)
  router.get('/', member, async (req, res) => {
    const found = await cards.find({ boardId: req.board._id }).sort({ createdAt: 1 }).toArray()
    res.json({ cards: found.map(publicCard) })
  })

  // ---------- CREATE a card ----------
  router.post('/', member, requireJson, readJson, async (req, res) => {
    const body = req.body
    const board = req.board
    const title = typeof body.title === 'string' ? body.title.trim() : ''
    const type = body.type || 'task'

    // 1. validate everything BEFORE using up a card number
    if (!title) throw badRequest('Title is required to create a card')
    if (!body.listId) throw badRequest('Choose a list for this card')
    const fieldsError = cardFieldsError({ ...body, type })
    if (fieldsError) throw badRequest(fieldsError)

    const list = await findList(body.listId, board._id)

    let parentCard = null
    if (type === 'subtask') {
      if (!body.parentId) throw badRequest('A subtask needs a parent')
      const parentId = parseObjectId(body.parentId, parentNotFound())
      parentCard = await cards.findOne({ _id: parentId, boardId: board._id })
      if (!parentCard) throw parentNotFound()
      if (parentCard.type === 'subtask') throw badRequest("A subtask can't have subtasks")
    }

    // 2. take the next number. $inc is atomic, so two requests at the same moment
    //    can never get the same key.
    // your version: Board.findByIdAndUpdate(id, { $inc: ... }, { new: true })
    const updated = await boards.findOneAndUpdate(
      { _id: board._id },
      { $inc: { cardCounter: 1 } },
      { returnDocument: 'after' },
    )

    // boards without a key use the first letters of their name
    const prefix =
      updated.key ||
      String(updated.title ?? updated.name ?? '').replace(/[^a-z0-9]/gi, '').slice(0, 3).toUpperCase() ||
      'CARD'

    // 3. create the card.
    // your version: Card.create({...}). With the driver you build the whole document yourself,
    // including the _id, the defaults and the timestamps.
    const now = new Date()
    const card = {
      _id: new ObjectId(),
      key: `${prefix}-${updated.cardCounter}`,
      title,
      description: body.description || '',
      boardId: board._id,
      listId: list._id,
      statusId: list.statusId, //the card inherits the status assigned to its list
      type,
      priority: body.priority || 'medium',
      dueDate: body.dueDate ? new Date(body.dueDate) : null,
      parentId: parentCard ? parentCard._id : null,
      rank: 0,
      createdAt: now,
      updatedAt: now,
    }
    await cards.insertOne(card)

    res.status(201).json({ card: publicCard(card) })
  })

  // ---------- EDIT / MOVE a card ----------
  router.patch('/:cardId', member, requireJson, readJson, async (req, res) => {
    const cardId = parseObjectId(req.params.cardId, cardNotFound())   // your version: mongoose.isValidObjectId
    const body = req.body

    // copy only the fields we allow to change
    const editable = ['title', 'description', 'dueDate', 'priority', 'listId', 'statusId', 'rank']
    const updates = {}
    for (const field of editable) {
      if (body[field] !== undefined) updates[field] = body[field]
    }

    if (Object.keys(updates).length === 0) throw badRequest('Nothing to update')
    if (updates.title !== undefined) {
      updates.title = String(updates.title).trim()
      if (!updates.title) throw badRequest("Title can't be empty")
    }
    if (updates.dueDate === '') updates.dueDate = null
    const fieldsError = cardFieldsError(updates)
    if (fieldsError) throw badRequest(fieldsError)

    // text -> real Date / ObjectId (the driver does not convert for you, Mongoose did)
    if (updates.dueDate) updates.dueDate = new Date(updates.dueDate)

// If the user moves the card to another list, it inherits that list's status.
if (updates.listId !== undefined) {
  const list = await findList(updates.listId, req.board._id)
  updates.listId = list._id
  updates.statusId = list.statusId
}

// If the user changes the status, find the list assigned to that status.
else if (updates.statusId !== undefined) {
  const list = await findListByStatus(updates.statusId, req.board._id)

  updates.statusId = list.statusId
  updates.listId = list._id
}

    // your version: findOneAndUpdate(filter, updates, { new: true, runValidators: true })
    const card = await cards.findOneAndUpdate(
      { _id: cardId, boardId: req.board._id },
      { $set: { ...updates, updatedAt: new Date() } },
      { returnDocument: 'after' },
    )
    if (!card) throw cardNotFound()

    res.json({ card: publicCard(card) })
  })

  // ---------- DELETE a card (and its subtasks) ----------
  router.delete('/:cardId', member, async (req, res) => {
    const cardId = parseObjectId(req.params.cardId, cardNotFound())

    const card = await cards.findOneAndDelete({ _id: cardId, boardId: req.board._id })
    if (!card) throw cardNotFound()

    await cards.deleteMany({ parentId: card._id })
    res.status(204).end()
  })

  return router
}