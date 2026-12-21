import { boardWrite } from '../agile/history.js'
import { Router } from 'express'
import { Card } from '../../models/Card.js'
import { Board } from '../../models/Board.js'
import { List } from '../../models/List.js'
import { User } from '../../models/User.js'
import { Comment } from '../../models/Comment.js'
import { Label } from '../../models/Label.js'
import { parseObjectId, requireBoardMember } from '../../middleware/boardAccess.js'
import { BoardMember } from '../../models/BoardMember.js'
import { readJson, requireJson } from '../../middleware/json.js'
import { ApiError } from '../../errors.js'
import { eligible, estimate, PRIORITIES, publicCard } from './cards.shared.js'
import { normalizeTransition } from '../boards/boards.shared.js'
import { realtimeOf } from '../../realtime.js'
import { recordActivity } from '../boards/activity.js'
const CARD_TYPES = ['task', 'bug', 'story']

import { reindexCard, deleteCardChunks } from '../../rag/indexing.js' //by Malak: RAG indexing

function invalid(message) {
  return new ApiError(400, 'VALIDATION_ERROR', message)
}

function notFound(resource) {
  return new ApiError(404, `${resource.toUpperCase()}_NOT_FOUND`, `${resource} not found`)
}

function readId(value, error) {
  return parseObjectId(typeof value === 'string' ? value.toLowerCase() : value, error)
}

function readBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw invalid('Send a JSON object.')
  }
  return body
}

function readText(value, message) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) throw invalid(message)
  return text
}

function publicLabel(label) {
  return { id: label._id.toString(), name: label.name, color: label.color }
}

function scheduleCardReindex(cardId) {
  if (process.env.NODE_ENV === 'test') return
  void reindexCard(cardId).catch((error) => {
    console.error('Failed to index card:', error)
  })
}

function scheduleCardChunkCleanup(cardIds) {
  if (process.env.NODE_ENV === 'test') return
  void Promise.all(cardIds.map((id) => deleteCardChunks(id))).catch((error) => {
    console.error('Failed to delete card RAG chunks:', error)
  })
}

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

 //the information the frontend recives
    function publicComment(c) {
    const author = c.authorId
    return {
      id: String(c._id),
      cardId: String(c.cardId),
      authorId: author ? String(author._id) : null,
      authorName: author?.name || author?.email || 'Unknown',
      text: c.text,
      createdAt: c.createdAt,
    }
  }
    // The logged-in user's id. Check where your requireAuth stores the user.
  const currentUserId = (req) => String(req.user.id ?? req.user._id)

    function dueDateProblem(value) {
    if (value == null || value === '') return null
    if (typeof value !== 'string') return 'Invalid due date'
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return 'Invalid due date'
    const today = new Date()
    today.setUTCHours(0, 0, 0, 0)
    return date < today ? 'Due date cannot be in the past' : null
  } 

  async function checkAssignees(assigneeIds,boardId){

    if(!Array.isArray(assigneeIds)) {
      return { error: 'assigneeIds must be an array' }
    }

    // Check that every ID is valid
  for (const id of assigneeIds) {
    if (typeof id !== 'string' || !/^[a-f\d]{24}$/i.test(id)) {
      return { error: 'Invalid assignee ID' }
    }
  }
  // Remove duplicate IDs
  const uniqueIds = [...new Set(
    assigneeIds.map(id => id.toLowerCase())
  )] 
  //get list of members assigned to board and wants to assigned to this card
    const members = await BoardMember.find({boardId, userId:{$in: assigneeIds}})
    const foundIds = new Set(members.map((m) => m.userId.toString()))
  // Check if every requested user was found
  if (foundIds.size !== uniqueIds.length) {
    return { error: 'One or more assignee IDs are not members of the board' }
  }
    return {assigneeId:uniqueIds}

  }

   const LABEL_COLORS = [
  '#E57373',
  '#64B5F6',
  '#81C784',
  '#BA68C8',
  '#FFB74D',
  '#4DB6AC',
  '#F06292',
  '#A1887F',
]

  //get all cards in a board
  router.get('/', member, async (req, res) => {
    const cards = await Card.find({boardId: req.board._id}).sort({ rank: 1, createdAt: 1 })
    res.status(200).json({ cards: cards.map(publicCard) })
  })

  //create a card in a board
  router.post('/', member, requireJson, readJson, async (req, res) => {
    const board = req.board
    const body = readBody(req.body)
    const title = readText(body.title, 'Title is required to create a card')
    const type = body.type ?? 'task'
    if (type !== 'subtask' && !CARD_TYPES.includes(type)) {
      throw invalid('Invalid card type')
    }
    const priority = body.priority ?? 'medium'
    if (!PRIORITIES.includes(priority)) {
      throw invalid('Invalid priority')
    }
    if (body.description !== undefined && typeof body.description !== 'string') {
      throw invalid('Description must be text')
    }
    const listId = readId(body.listId, invalid('Choose a valid list for this card'))
    const list = await findList(listId, board._id)

    if (!list) {
      throw notFound('List')
    }
    const dueProblem = dueDateProblem(body.dueDate)
    if (dueProblem) throw invalid(dueProblem)
    const validated = await checkAssignees(body.assigneeId === undefined ? [] : body.assigneeId, board._id)
    if (validated.error) throw invalid(validated.error)
    let parentCard = null

    if (type === 'subtask') {
      const parentId = readId(body.parentId, invalid('A subtask needs a valid parent'))
      parentCard = await Card.findOne({ _id: parentId, boardId: board._id })
      if (!parentCard) {
        throw notFound('Card')
      }

      if (parentCard.type === 'subtask') {
        throw invalid("A subtask can't have subtasks")
      }
    }
   //rank
   // rank: put the new card at the bottom of its list
    const last = await Card.findOne({ boardId: board._id, listId: list._id }).sort({ rank: -1 }).select('rank').lean()
    const rank = (last?.rank ?? 0) + 1000
    const storyPoints = estimate({ type }, body.storyPoints)
    // Atomically take the next card number.
    const updated = await Board.findByIdAndUpdate(board._id, { $inc: { cardCounter: 1 } }, { returnDocument: 'after' })

    const prefix =updated.key || String(updated.title ?? updated.name ?? '').replace(/[^a-z0-9]/gi, '').slice(0, 3).toUpperCase() ||'CARD'

    const card = await Card.create({
      key: `${prefix}-${updated.cardCounter}`,
      title,
      description: body.description ?? '',
      boardId: board._id,
      listId: list._id,
      statusId: list.statusId,
      assigneeId: validated.assigneeId,
      type,
      priority,
      dueDate: body.dueDate || null,
      parentId: parentCard ? parentCard._id : null,
      storyPoints,
      rank: rank
    })

    realtimeOf(req)?.toBoard(board._id, 'card:created', { card: publicCard(card) })

    // Index the newly created card for RAG in the background.
    scheduleCardReindex(card._id)

    await recordActivity(req, board._id, 'card.created', { title: card.title, list: list.title })

    res.status(201).json({ card: publicCard(card) })
  })

  //edit / move a card
  router.patch('/:cardId', member, requireJson, readJson, async (req, res) => {
    const cardId = readId(req.params.cardId, notFound('Card'))
    const body = readBody(req.body)
    const respond = await boardWrite(req, async () => {
      const editable = ['storyPoints','title','description','dueDate','priority','listId','statusId','rank','assigneeId','type','labelIds']

      const updates = {}

      for (const field of editable) {
        if (body[field] !== undefined) {
          updates[field] = body[field]
        }
      }
      if (updates.type !== undefined && !CARD_TYPES.includes(updates.type)) {
        throw invalid('Invalid card type')
      }
      if (updates.rank !== undefined && !Number.isFinite(updates.rank)) {
        throw invalid('Invalid rank')
      }
      if (Object.keys(updates).length === 0) {
        throw invalid('Nothing to update')
      }
      if (updates.title !== undefined) {
        updates.title = readText(updates.title, "Title can't be empty")
      }
      if (updates.description !== undefined && typeof updates.description !== 'string') {
        throw invalid('Description must be text')
      }
      if (updates.priority !== undefined && !PRIORITIES.includes(updates.priority)) {
        throw invalid('Invalid priority')
      }
      if (updates.dueDate === '') {
        updates.dueDate = null
      }
      const dueProblem = dueDateProblem(updates.dueDate)
      if (dueProblem) throw invalid(dueProblem)
      if (updates.assigneeId !== undefined) {
        const result = await checkAssignees(updates.assigneeId, req.board._id)
        if (result.error) {
          throw invalid(result.error)
        }

        updates.assigneeId = result.assigneeId
      }

      // Fetch the current card once for list change, workflow, and story-point checks.
      const currentCard = await Card.findOne({ _id: cardId, boardId: req.board._id }).lean()
      if (!currentCard) {
        throw notFound('Card')
      }

      // Determine the destination list and status.
      let destinationStatusId = null

      if (updates.statusId !== undefined) {
        updates.statusId = readId(updates.statusId, invalid('Choose a valid status'))
      }
      if (updates.listId !== undefined) {
        const listId = readId(updates.listId, invalid('Choose a valid list'))
        const list = await findList(listId, req.board._id)

        if (!list) {
          throw notFound('List')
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
          throw invalid('This status is not assigned to a list on this board')
        }

        updates.statusId = list.statusId
        updates.listId = list._id
        destinationStatusId = list.statusId
      }

      // Reset the entry timestamp only when the card enters a different list.
      if (updates.listId !== undefined && String(currentCard.listId) !== String(updates.listId)) {
        updates.listEnteredAt = new Date()
      }

      // Enforce workflow rules whenever workflow is enabled.
      if (destinationStatusId && req.board.workflowEnabled === true) {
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
            throw new ApiError(
              403,
              'WORKFLOW_TRANSITION_NOT_ALLOWED',
              'This card cannot move to the selected status because the transition is not allowed.'
            )
          }
        }
      }
      if (updates.labelIds !== undefined) {
        if (!Array.isArray(updates.labelIds)) {
          throw invalid('labelIds must be an array')
        }
        const uniqueIds = [...new Set(updates.labelIds.map((id) =>
          readId(id, invalid('Invalid label ID')).toHexString()
        ))]
        const labels = await Label.find({
          _id: { $in: uniqueIds },
          boardId: req.board._id
        }).select('_id')
        if (labels.length !== uniqueIds.length) {
          throw invalid('One or more labels do not belong to this board')
        }
        updates.labelIds = uniqueIds
      }
      if (updates.storyPoints !== undefined || updates.type !== undefined) {
        const next = { ...currentCard, ...updates }
        if (updates.storyPoints !== undefined || !eligible(next)) {
          updates.storyPoints = estimate(next, updates.storyPoints)
        }
      }

      const updatedCard = await Card.findOneAndUpdate(
        { _id: cardId, boardId: req.board._id },
        { $set: { ...updates, updatedAt: new Date() } },
        { returnDocument: 'after', runValidators: true }
      )

      if (!updatedCard) {
        throw notFound('Card')
      }
      return async () => {
        realtimeOf(req)?.toBoard(req.board._id, 'card:updated', { card: publicCard(updatedCard) })
        scheduleCardReindex(updatedCard._id)
        if (String(currentCard.listId) !== String(updatedCard.listId)) {
          const [from, to] = await Promise.all([
            findList(currentCard.listId, req.board._id),
            findList(updatedCard.listId, req.board._id),
          ])
          await recordActivity(req, req.board._id, 'card.moved', {
            title: updatedCard.title, from: from?.title ?? 'a deleted list', to: to?.title ?? 'a deleted list',
          })
        }
        res.status(200).json({ card: publicCard(updatedCard) })
      }
    })
    await respond()
  })

  //delete a card (and its subtasks)
  router.delete('/:cardId', member, async (req, res) => {
    const cardId = readId(req.params.cardId, notFound('Card'))
    const respond = await boardWrite(req, async () => {
      const card = await Card.findOneAndDelete({ _id: cardId, boardId: req.board._id })
      if (!card) {
        throw notFound('Card')
      }
      // Find subtasks before deleting them so we can clean up their RAG chunks.
      const subtasks = await Card.find({ boardId: req.board._id, parentId: card._id })
        .select('_id')
        .lean()
      await Card.deleteMany({ boardId: req.board._id, parentId: card._id })
      await Comment.deleteMany({ cardId: card._id })
      return async () => {
        realtimeOf(req)?.toBoard(req.board._id, 'card:deleted', { cardId: cardId.toHexString() })
        await recordActivity(req, req.board._id, 'card.deleted', { title: card.title })
        scheduleCardChunkCleanup([card._id, ...subtasks.map((subtask) => subtask._id)])
        res.status(200).json({ message: 'Card deleted successfully' })
      }
    })
    await respond()
  })

  // router.get('/assignees', member, async (req, res) => {
  //   const boardId = req.board._id
  //   const members = await BoardMember.find({boardId}).populate('userId', 'name email').lean()//lean returns normal javascript objects instead of mongoose
  //   //populate add the name and email fields to members 
  //   const assignees = members.filter(member => member.userId).map(member => ({  //filter out members witho deleted user ids
  //     _id: String(member.userId.id),
  //     name: member.userId.name || member.userId.email || "Anonymous",
  //   }))
  //   res.status(200).json({ assignees })
  // })
router.get('/assignees', member, async (req, res) => {
  // 1. who belongs to this board
  const memberships = await BoardMember.find({ boardId: req.board._id }).lean()

  // 2. look those users up directly
  const users = await User.find(
    { _id: { $in: memberships.map((m) => m.userId) } },
    'name email'
  ).lean()

  // 3. send them with the field names the frontend reads
  const assignees = users.map((u) => ({
    id: String(u._id),                  // "id", not "_id"
    name: u.name || u.email || 'Anonymous',
  }))
  res.status(200).json({ assignees })
})

//get comments 
  router.get('/:cardId/comments', member, async (req, res) => {
    //if the card it belongs to with the same board
    const cardId = readId(req.params.cardId, notFound('Card'))
    const card = await Card.findOne({ _id: cardId, boardId: req.board._id })
    if (!card) throw notFound('Card')
    // get comments and sort them
    const comments = await Comment.find({cardId:card._id}).sort('-createdAt').populate('authorId', 'name email')
    res.status(200).json({ comments: comments.map(publicComment) })

  })
  //add a comment 
  router.post('/:cardId/comments', member, requireJson, readJson, async (req, res) => {
    const cardId = readId(req.params.cardId, notFound('Card'))
    const card = await Card.findOne({ _id: cardId, boardId: req.board._id })
    if (!card) throw notFound('Card')

    const text = readText(readBody(req.body).text, 'Comment text is required')
    if (text.length > 2000) throw invalid('Comment must contain at most 2000 characters')
    const comment = await Comment.create({
      boardId: req.board._id,
      cardId: card._id,
      authorId: currentUserId(req), // from the login, never from the request body
      text,
    })
    await comment.populate('authorId', 'name email')
    realtimeOf(req)?.toBoard(req.board._id, 'comment:created', { comment: publicComment(comment) })
    await recordActivity(req, req.board._id, 'comment.added', { title: card.title })
    res.status(201).json({ comment: publicComment(comment) })

  })

  //delete comment
  router.delete('/:cardId/comments/:commentId', member, async (req, res) => {
    const cardId = readId(req.params.cardId, notFound('Card'))
    const commentId = readId(req.params.commentId, notFound('Comment'))
    const comment = await Comment.findOne({
      _id: commentId,
      cardId,
      boardId: req.board._id,
    })
    if (!comment) throw notFound('Comment')
    if (String(comment.authorId) !== currentUserId(req)) {
      throw new ApiError(403, 'COMMENT_AUTHOR_ONLY', 'You can only delete your own comments')
    }
    await comment.deleteOne()
    realtimeOf(req)?.toBoard(req.board._id, 'comment:deleted', { cardId: cardId.toHexString(), commentId: commentId.toHexString() })
    res.status(200).json({ message: 'Comment deleted' })
  })





  //labels 
  // Get all labels belonging to this board
router.get('/labels', member, async (req, res) => {
  const labels = await Label.find({
    boardId: req.board._id,
  }).sort({ createdAt: 1 })

  res.json({ labels: labels.map(publicLabel) })
})

// Create a label
router.post('/labels', member, requireJson, readJson, async (req, res) => {
  const name = readText(readBody(req.body).name, 'Label name is required')

  const color =
    LABEL_COLORS[Math.floor(Math.random() * LABEL_COLORS.length)]

  const label = await Label.create({
    boardId: req.board._id,
    name,
    color,
  })

  const payload = { label: publicLabel(label) }
  realtimeOf(req)?.toBoard(req.board._id, 'label:created', payload)
  res.status(201).json(payload)
})
  return router
}
