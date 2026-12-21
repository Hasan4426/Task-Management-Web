import { boardWrite } from '../agile/history.js'
import { Router } from 'express'
import { Card } from '../../models/Card.js'
import { Board } from '../../models/Board.js'
import { List } from '../../models/List.js'
import { User } from '../../models/User.js'
import { Comment } from '../../models/Comment.js'
import { Label } from '../../models/Label.js'
import { requireBoardMember} from '../../middleware/boardAccess.js'
import { BoardMember } from '../../models/BoardMember.js'
import { readJson, requireJson } from '../../middleware/json.js'
import { eligible, estimate, publicCard } from './cards.shared.js'
import { normalizeTransition } from '../boards/boards.shared.js'
import { realtimeOf } from '../../realtime.js'
import { ObjectId } from 'mongodb'
const CARD_TYPES = ['task', 'bug', 'story']

import { reindexCard, deleteCardChunks } from '../../rag/indexing.js' //by Malak: RAG indexing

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
    if (!value) return null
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
    const title = req.body.title?.trim()
    const type = req.body.type || 'task'
    if (type !== 'subtask' && !CARD_TYPES.includes(type)) {
      return res.status(400).json({ message: 'Invalid card type' })
    }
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
    const dueProblem = dueDateProblem(req.body.dueDate)
    if (dueProblem) return res.status(400).json({ message: dueProblem })
    const validated=await checkAssignees(req.body.assigneeId||[],board._id)
    //assignesid=validated.assigneeId
    if (validated.error) 
      return res.status(400).json({ message: validated.error })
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
   //rank
   // rank: put the new card at the bottom of its list
    const last = await Card.findOne({ boardId: board._id, listId: list._id }).sort({ rank: -1 }).select('rank').lean()
    const rank = last ? last.rank + 1000 : 1000
    const storyPoints = estimate({ type }, req.body.storyPoints)
    // Atomically take the next card number.
    const updated = await Board.findByIdAndUpdate(board._id, { $inc: { cardCounter: 1 } }, { returnDocument: 'after' })

    const prefix =updated.key || String(updated.title ?? updated.name ?? '').replace(/[^a-z0-9]/gi, '').slice(0, 3).toUpperCase() ||'CARD'

    const card = await Card.create({
      key: `${prefix}-${updated.cardCounter}`,
      title,
      description: req.body.description || '',
      boardId: board._id,
      listId: list._id,
      statusId: list.statusId,
      assigneeId: validated.assigneeId,
      type,
      priority: req.body.priority || 'medium',
      dueDate: req.body.dueDate || null,
      parentId: parentCard ? parentCard._id : null,
      storyPoints,
      rank: rank
    })

    realtimeOf(req)?.toBoard(board._id, 'card:created', { card: publicCard(card) })

    // Index the newly created card for RAG in the background.
    scheduleCardReindex(card._id)

    res.status(201).json({ card: publicCard(card) })
  })

  //edit / move a card
  router.patch('/:cardId', member, requireJson, readJson, async (req, res) => {
    const respond = await boardWrite(req, async () => {
      const { cardId } = req.params
      const body = req.body

      const editable = ['storyPoints','title','description','dueDate','priority','listId','statusId','rank','assigneeId','type','labelIds']

      const updates = {}

      for (const field of editable) {
        if (body[field] !== undefined) {
          updates[field] = body[field]
        }
      }
      if (updates.type !== undefined && !CARD_TYPES.includes(updates.type)) {
        return  res.status(400).json({ message: 'Invalid card type' })
      }
    if (updates.rank !== undefined && !Number.isFinite(updates.rank)) {
      return res.status(400).json({ message: 'Invalid rank' })
    }
      if (Object.keys(updates).length === 0) {
        return  res.status(400).json({ message: 'Nothing to update' })
      }
      if (updates.title !== undefined) {
        updates.title = String(updates.title).trim()

        if (!updates.title) {
          return () => res.status(400).json({ message: "Title can't be empty" })
        }
      }
      if (updates.dueDate === '') {
        updates.dueDate = null
      }
      const dueProblem = dueDateProblem(updates.dueDate)
      if (dueProblem) return () => res.status(400).json({ message: dueProblem })
      if (updates.assigneeId !== undefined) {
        const result = await checkAssignees(updates.assigneeId, req.board._id)
        if (result.error) {
          return () => res.status(400).json({ message: result.error })
        }

        updates.assigneeId = result.assigneeId
      }

      // Fetch the current card once for list change, workflow, and story-point checks.
      const currentCard = await Card.findOne({ _id: cardId, boardId: req.board._id }).lean()
      if (!currentCard) {
        return () => res.status(404).json({ message: 'Card not found' })
      }

      // Determine the destination list and status.
      let destinationStatusId = null

      if (updates.listId !== undefined) {
        const list = await findList(updates.listId, req.board._id)

        if (!list) {
          return () => res.status(404).json({ message: 'List not found' })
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
          return () => res.status(400).json({
            message: 'This status is not assigned to a list on this board'
          })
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
            return res.status(403).json({
              code: 'WORKFLOW_TRANSITION_NOT_ALLOWED',
              message: 'This card cannot move to the selected status because the transition is not allowed.'
            })
          }
        }
      }
    //labels
    if (updates.labelIds !== undefined) {

  if (!Array.isArray(updates.labelIds)) {
    return res.status(400).json({
      message: 'labelIds must be an array'
    })
  }

  const uniqueIds = [...new Set(updates.labelIds.map(String))]

  if (!uniqueIds.every((id) => /^[a-f\d]{24}$/i.test(id))) {
    return res.status(400).json({
      message: 'Invalid label ID'
    })
  }

  const labels = await Label.find({
    _id: { $in: uniqueIds },
    boardId: req.board._id
  }).select('_id')

  if (labels.length !== uniqueIds.length) {
    return res.status(400).json({
      message: 'One or more labels do not belong to this board'
    })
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
        return () => res.status(404).json({ message: 'Card not found' })
      }
      return () => {
        realtimeOf(req)?.toBoard(req.board._id, 'card:updated', { card: publicCard(updatedCard) })
        scheduleCardReindex(updatedCard._id)
        res.status(200).json({ card: publicCard(updatedCard) })
      }
    })
    respond()
  })

  //delete a card (and its subtasks)
  router.delete('/:cardId', member, async (req, res) => {
    const respond = await boardWrite(req, async () => {
      const { cardId } = req.params
      const card = await Card.findOneAndDelete({ _id: cardId, boardId: req.board._id })
      if (!card) {
        return () => res.status(404).json({ message: 'Card not found' })
      }
      // Find subtasks before deleting them so we can clean up their RAG chunks.
      const subtasks = await Card.find({ boardId: req.board._id, parentId: card._id })
        .select('_id')
        .lean()
      await Card.deleteMany({ boardId: req.board._id, parentId: card._id })
      await Comment.deleteMany({ cardId: card._id })
      return () => {
        realtimeOf(req)?.toBoard(req.board._id, 'card:deleted', { cardId })
        scheduleCardChunkCleanup([card._id, ...subtasks.map((subtask) => subtask._id)])
        res.status(200).json({ message: 'Card deleted successfully' })
      }
    })
    respond()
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
  router.get('/:cardId/comments', member, async(req,res)=>{
    //if the card it belongs to with the same board
    const card = await Card.findOne({_id:req.params.cardId,boardId:req.board._id})
    if(!card)
      return res.status(404).json({message:'Card not found'})
    // get comments and sort them
    const comments = await Comment.find({cardId:card._id}).sort('-createdAt').populate('authorId', 'name email')
    res.status(200).json({ comments: comments.map(publicComment) })

  })
  //add a comment 
  router.post('/:cardId/comments',member ,readJson,requireJson , async(req,res)=>{
    const card = await Card.findOne({_id:req.params.cardId,boardId:req.board._id})
    if(!card)
      return res.status(404).json({message:'Card not found'})


    const text = req.body.text?.trim()
    if(!text)
     return res.status(400).json({message:'No comment '})
    const comment= await Comment.create({
     boardId: req.board._id,
      cardId: card._id,
      authorId: currentUserId(req), // from the login, never from the request body
      text,
     })
  await comment.populate('authorId', 'name email')
    realtimeOf(req)?.toBoard(req.board._id, 'comment:created', { comment: publicComment(comment) })
    res.status(201).json({ comment: publicComment(comment) })

  })

  //delete comment
  router.delete('/:cardId/comments/:commentId',member ,async(req,res)=>{
    const comment = await Comment.findOne({
      _id: req.params.commentId,
      cardId: req.params.cardId,
      boardId: req.board._id,
    })
    if (!comment) return res.status(404).json({ message: 'Comment not found' })
    if (String(comment.authorId) !== currentUserId(req)) {
      return res.status(403).json({ message: 'You can only delete your own comments' })
    }
    await comment.deleteOne()
    realtimeOf(req)?.toBoard(req.board._id, 'comment:deleted', { cardId: req.params.cardId, commentId: req.params.commentId })
    res.status(200).json({ message: 'Comment deleted' })
  })





  //labels 
  // Get all labels belonging to this board
router.get('/labels', member, async (req, res) => {
  const labels = await Label.find({
    boardId: req.board._id,
  }).sort({ createdAt: 1 })

  res.json({labels: labels.map((label) => ({id: label._id.toString(),name: label.name,color: label.color,})),
  })
})

// Create a label
router.post('/labels', member, requireJson, readJson, async (req, res) => {
  const name = req.body.name?.trim()

  if (!name) {
    return res.status(400).json({ error: 'Label name is required' })
  }

  const color =
    LABEL_COLORS[Math.floor(Math.random() * LABEL_COLORS.length)]

  const label = await Label.create({
    boardId: req.board._id,
    name,
    color,
  })

  res.status(201).json({label: {id: label._id.toString(),name: label.name,color: label.color,},
  })
})
  return router
}