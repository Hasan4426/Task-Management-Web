import { Router } from 'express'
import { ObjectId } from 'mongodb'
import { Card } from '../../models/Card.js'
import { Board } from '../../models/Board.js'
import { List } from '../../models/List.js'
import { ApiError } from '../../errors.js'
import { parseObjectId, requireBoardMember } from '../../middleware/boardAccess.js'
import { readJson, requireJson } from '../../middleware/json.js'
import { PRIORITIES, TYPES, publicCard } from './cards.shared.js'
import { normalizeTransition } from '../boards/boards.shared.js'

// ---------- errors ----------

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

// Validate only fields that were actually sent.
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
  const member = [...requireAuth, requireBoardMember]

  // The list must exist and belong to this board.
  async function findList(rawListId, boardId) {
    const listId = parseObjectId(rawListId, listNotFound())
    const list = await List.findOne({ _id: listId, boardId }).lean()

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

    const list = await List.findOne({
      boardId,
      statusId,
    }).lean()

    if (!list) {
      throw badRequest('This status is not assigned to a list on this board')
    }

    return list
  }

  // ---------- GET all cards in a board ----------

  router.get('/', member, async (req, res) => {
    const found = await Card
      .find({ boardId: req.board._id })
      .sort({ createdAt: 1 })
      .lean()

    res.json({ cards: found.map(publicCard) })
  })

  // ---------- CREATE a card ----------

  router.post('/', member, requireJson, readJson, async (req, res) => {
    const body = req.body
    const board = req.board
    const title = typeof body.title === 'string' ? body.title.trim() : ''
    const type = body.type || 'task'

    // Validate everything before using up a card number.
    if (!title) throw badRequest('Title is required to create a card')
    if (!body.listId) throw badRequest('Choose a list for this card')

    const fieldsError = cardFieldsError({ ...body, type })
    if (fieldsError) throw badRequest(fieldsError)

    const list = await findList(body.listId, board._id)

    let parentCard = null

    if (type === 'subtask') {
      if (!body.parentId) throw badRequest('A subtask needs a parent')

      const parentId = parseObjectId(body.parentId, parentNotFound())

      parentCard = await Card.findOne({
        _id: parentId,
        boardId: board._id,
      }).lean()

      if (!parentCard) throw parentNotFound()

      if (parentCard.type === 'subtask') {
        throw badRequest("A subtask can't have subtasks")
      }
    }

    // Atomically take the next card number.
    const updated = await Board.findOneAndUpdate(
      { _id: board._id },
      { $inc: { cardCounter: 1 } },
      { new: true },
    ).lean()

    const prefix =
      updated.key ||
      String(updated.title ?? updated.name ?? '')
        .replace(/[^a-z0-9]/gi, '')
        .slice(0, 3)
        .toUpperCase() ||
      'CARD'

    const now = new Date()

    const card = {
      _id: new ObjectId(),
      key: `${prefix}-${updated.cardCounter}`,
      title,
      description: body.description || '',
      boardId: board._id,
      listId: list._id,
      statusId: list.statusId,
      type,
      priority: body.priority || 'medium',
      dueDate: body.dueDate ? new Date(body.dueDate) : null,
      parentId: parentCard ? parentCard._id : null,
      rank: 0,
      createdAt: now,
      updatedAt: now,
    }

    await Card.create(card)

    res.status(201).json({ card: publicCard(card) })
  })

  // ---------- EDIT / MOVE a card ----------

  router.patch('/:cardId', member, requireJson, readJson, async (req, res) => {
    const cardId = parseObjectId(req.params.cardId, cardNotFound())
    const body = req.body

    const editable = [
      'title',
      'description',
      'dueDate',
      'priority',
      'listId',
      'statusId',
      'rank',
    ]

    const updates = {}

    for (const field of editable) {
      if (body[field] !== undefined) {
        updates[field] = body[field]
      }
    }

    if (Object.keys(updates).length === 0) {
      throw badRequest('Nothing to update')
    }

    if (updates.title !== undefined) {
      updates.title = String(updates.title).trim()

      if (!updates.title) {
        throw badRequest("Title can't be empty")
      }
    }

    if (updates.dueDate === '') {
      updates.dueDate = null
    }

    const fieldsError = cardFieldsError(updates)
    if (fieldsError) throw badRequest(fieldsError)

    if (updates.dueDate) {
      updates.dueDate = new Date(updates.dueDate)
    }

    // Determine the destination list and status.
    let destinationStatusId = null

    if (updates.listId !== undefined) {
      const list = await findList(updates.listId, req.board._id)

      updates.listId = list._id
      updates.statusId = list.statusId
      destinationStatusId = list.statusId
    } else if (updates.statusId !== undefined) {
      const list = await findListByStatus(
        updates.statusId,
        req.board._id
      )

      updates.statusId = list.statusId
      updates.listId = list._id
      destinationStatusId = list.statusId
    }

    // Enforce workflow rules whenever workflow is enabled.
    // Board type is no longer relevant.
    if (
      destinationStatusId &&
      req.board.workflowEnabled === true
    ) {
      const currentCard = await Card.findOne({
        _id: cardId,
        boardId: req.board._id,
      }).lean()

      if (!currentCard) throw cardNotFound()

      const currentStatusId = currentCard.statusId?.toHexString()
      const newStatusId = destinationStatusId.toHexString()

      // A transition is required only when the status changes.
      if (currentStatusId !== newStatusId) {
       const allowed = (req.board.workflowTransitions ?? []).map(normalizeTransition).filter(Boolean).some((t) =>
            t.toStatusId === newStatusId &&(t.fromStatusIds.includes('any') || t.fromStatusIds.includes(currentStatusId)))

        if (!allowed) {
          throw new ApiError(
            403,
            'WORKFLOW_TRANSITION_NOT_ALLOWED',
            'This card cannot move to the selected status because the transition is not allowed.'
          )
        }
      }
    }

    const card = await Card.findOneAndUpdate(
      { _id: cardId, boardId: req.board._id },
      { $set: { ...updates, updatedAt: new Date() } },
      { new: true },
    ).lean()

    if (!card) throw cardNotFound()

    res.json({ card: publicCard(card) })
  })

  // ---------- DELETE a card (and its subtasks) ----------

  router.delete('/:cardId', member, async (req, res) => {
    const cardId = parseObjectId(req.params.cardId, cardNotFound())

    const card = await Card.findOneAndDelete({
      _id: cardId,
      boardId: req.board._id,
    }).lean()

    if (!card) throw cardNotFound()

    await Card.deleteMany({ parentId: card._id })

    res.status(204).end()
  })

  return router
}