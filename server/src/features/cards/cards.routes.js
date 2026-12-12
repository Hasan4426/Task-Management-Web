
import { Router } from 'express'
import { Card } from '../../models/Card.js'
import { Board } from '../../models/Board.js'
import { List } from '../../models/List.js'
import { requireBoardMember } from '../../middleware/boardAccess.js'
import { readJson, requireJson } from '../../middleware/json.js'
import { publicCard } from './cards.shared.js'
import { normalizeTransition } from '../boards/boards.shared.js'

export function createCardsRouter({ requireAuth }) {
  const router = Router({ mergeParams: true })
  const member = [...requireAuth, requireBoardMember]

  // Check that the list belongs to this board.
  async function findList(listId, boardId) {
    return await List.findOne({ _id: listId, boardId })
  }

  // Find the list associated with a particular status.
  async function findListByStatus(statusId, boardId) {
    return await List.findOne({ boardId, statusId }).lean()
  }

  //get all cards in a board
  router.get('/', member, async (req, res) => {
    const cards = await Card.find({
      boardId: req.board._id
    }).sort('createdAt')

    res.status(200).json({ cards: cards.map(publicCard) })
  })

  //create a card in a board
  router.post('/', member, requireJson, readJson, async (req, res) => {
    const board = req.board
    const title = req.body.title?.trim()
    const type = req.body.type || 'task'
    if (!title) {
      return res.status(400).json({ message: 'Title is required to create a card' })
    }
    if (!req.body.listId) {
      return res.status(400).json({ message: 'Choose a list for this card' })
    }
    const list = await findList(req.body.listId, board._id)

    if (!list) {
      return res.status(404).json({ message: 'List not found' })
    }

    let parentCard = null

    if (type === 'subtask') {
      if (!req.body.parentId) {
        return res.status(400).json({ message: 'A subtask needs a parent' })
      }

      parentCard = await Card.findOne({ _id: req.body.parentId,boardId: board._id })
      if (!parentCard) {
        return res.status(404).json({ message: 'Parent card not found' })
      }

      if (parentCard.type === 'subtask') {
        return res.status(400).json({ message: "A subtask can't have subtasks" })
      }
    }

    // Atomically take the next card number.
    const updated = await Board.findByIdAndUpdate(board._id,{ $inc: { cardCounter: 1 } },{ new: true })

    const prefix =updated.key || String(updated.title ?? updated.name ?? '').replace(/[^a-z0-9]/gi, '').slice(0, 3).toUpperCase() ||'CARD'

    const card = await Card.create({
      key: `${prefix}-${updated.cardCounter}`,
      title,
      description: req.body.description || '',
      boardId: board._id,
      listId: list._id,
      statusId: list.statusId,
      type,
      priority: req.body.priority || 'medium',
      dueDate: req.body.dueDate || null,
      parentId: parentCard ? parentCard._id : null,
      rank: 0
    })

    res.status(201).json({ card: publicCard(card) })
  })

  //edit / move a card
  router.patch('/:cardId', member, requireJson, readJson, async (req, res) => {
    const { cardId } = req.params
    const body = req.body

    const editable = ['title','description','dueDate','priority','listId','statusId','rank']

    const updates = {}

    for (const field of editable) {
      if (body[field] !== undefined) {
        updates[field] = body[field]
      }
    }
     /* if (req.body.title !== undefined) updates.title = req.body.title;
    if (req.body.description !== undefined) updates.description = req.body.description;
    if (req.body.priority !== undefined) updates.priority = req.body.priority;
    if (req.body.list !== undefined) updates.list = req.body.list;
  */
    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ message: 'Nothing to update' })
    }
    if (updates.title !== undefined) {
      updates.title = String(updates.title).trim()

      if (!updates.title) {
        return res.status(400).json({ message: "Title can't be empty" })
      }
    }
    if (updates.dueDate === '') {
      updates.dueDate = null
    }

    // Determine the destination list and status.
    let destinationStatusId = null

    if (updates.listId !== undefined) {
      const list = await findList(updates.listId, req.board._id)

      if (!list) {
        return res.status(404).json({ message: 'List not found' })
      }

      updates.listId = list._id
      updates.statusId = list.statusId
      destinationStatusId = list.statusId

    } else if (updates.statusId !== undefined) {
      const list = await findListByStatus(
        updates.statusId,
        req.board._id
      )

      if (!list) {
        return res.status(400).json({
          message: 'This status is not assigned to a list on this board'
        })
      }

      updates.statusId = list.statusId
      updates.listId = list._id
      destinationStatusId = list.statusId
    }

    // Enforce workflow rules whenever workflow is enabled.
    if (destinationStatusId &&req.board.workflowEnabled === true) {
      const currentCard = await Card.findOne({_id: cardId, boardId: req.board._id})

      if (!currentCard) {
        return res.status(404).json({ message: 'Card not found' })
      }

      const currentStatusId = currentCard.statusId?.toString()
      const newStatusId = destinationStatusId.toString()

      // A transition is required only when the status changes.
      if (currentStatusId !== newStatusId) {
        const allowed = (req.board.workflowTransitions ?? [])
          .map(normalizeTransition)
          .filter(Boolean)
          .some((t) =>
            t.toStatusId === newStatusId &&
            (
              t.fromStatusIds.includes('any') ||
              t.fromStatusIds.includes(currentStatusId)
            )
          )

        if (!allowed) {
          return res.status(403).json({
            code: 'WORKFLOW_TRANSITION_NOT_ALLOWED',
            message: 'This card cannot move to the selected status because the transition is not allowed.'
          })
        }
      }
    }

    const updatedCard = await Card.findOneAndUpdate(
      { _id: cardId, boardId: req.board._id },
      { $set: { ...updates, updatedAt: new Date() } },
      { new: true, runValidators: true }
    )

    if (!updatedCard) {
      return res.status(404).json({ message: 'Card not found' })
    }

    res.status(200).json({ card: publicCard(updatedCard) })
  })

  //delete a card (and its subtasks)
  router.delete('/:cardId', member, async (req, res) => {
    const { cardId } = req.params
    const card = await Card.findOneAndDelete({_id: cardId, boardId: req.board._id})
    if (!card) {
      return res.status(404).json({ message: 'Card not found' })
    }
    await Card.deleteMany({parentId: card._id}) //delete subtasks (delete all whose parent is this id)
    res.status(200).json({ message: 'Card deleted successfully' })
  })

  return router
}
