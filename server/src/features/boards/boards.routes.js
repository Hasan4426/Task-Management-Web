import { Router } from 'express'
import { ObjectId } from 'mongodb'
import { Board } from '../../models/Board.js'
import { BoardMember } from '../../models/BoardMember.js'
import { Card } from '../../models/Card.js'
import { List } from '../../models/List.js'
import { ApiError } from '../../errors.js'
import { parseObjectId, requireBoardAccess, requireBoardMember, requireBoardOwner } from '../../middleware/boardAccess.js'
import { readJson, requireJson } from '../../middleware/json.js'
import { realtimeOf } from '../../realtime.js'
import { loadActivities, recordActivity } from './activity.js'
import { createTemplateLists, publicTemplates } from './templates.js'
import { BOARD_CHILD_COLLECTIONS, boardInput, loadMembers, publicBoard, requireObject } from './boards.shared.js'

const DEFAULT_PAGE_SIZE = 50
const MAX_PAGE_SIZE = 100
const DEFAULT_ACTIVITY_LIMIT = 20
const MAX_SEARCH_LENGTH = 100
const MAX_SEARCH_RESULTS = 20

// "a.b" must find the text "a.b", not "a" + any character + "b".
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function pagination(query) {
  const page = query.page === undefined ? 1 : Number(query.page)
  const limit = query.limit === undefined ? DEFAULT_PAGE_SIZE : Number(query.limit)
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    throw new ApiError(400, 'VALIDATION_ERROR', `page must be 1 or more and limit must be 1 to ${MAX_PAGE_SIZE}.`)
  }
  return { page, limit }
}

export function createBoardsRouter({ database, requireAuth }) {
  const router = Router()
  const { db } = database
  const member = [...requireAuth, requireBoardMember]
  const owner = [...member, requireBoardOwner]
  const access = [...requireAuth, requireBoardAccess]
  const ownerAccess = [...access, requireBoardOwner]

  router.post('/', requireAuth, requireJson, readJson, async (req, res) => {
    const { title, background, template } = boardInput(req.body, { partial: false })
    const now = new Date()
    const ownerId = new ObjectId(req.user.id)

    const board = {
      _id: new ObjectId(),
      title,
      background,
      workflowEnabled: false,
      workflowTransitions: [],
      ownerId,
      createdAt: now,
      updatedAt: now,
    }

    await Board.create(board)
    try {
      await BoardMember.create({ boardId: board._id, userId: ownerId, role: 'owner', joinedAt: now })
      if (template) await createTemplateLists(board._id, template)
    } catch (error) {
      await Promise.allSettled([
        Board.deleteOne({ _id: board._id }),
        BoardMember.deleteMany({ boardId: board._id }),
        List.deleteMany({ boardId: board._id }),
      ])
      throw error
    }
    await recordActivity(req, board._id, 'board.created', { title })
    res.status(201).json({ board: publicBoard(board, { role: 'owner', memberCount: 1, starred: false }) })
  })

  router.get('/', requireAuth, async (req, res) => {
    const { page, limit } = pagination(req.query)
    const userId = new ObjectId(req.user.id)

    const archived = req.query.archived ?? 'false'
    if (!['true', 'false'].includes(archived)) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'archived must be true or false.')
    }

    const memberships = await BoardMember.find({ userId }).lean()
    const boards = await Board.find({
      _id: { $in: memberships.map((m) => m.boardId) },
      archivedAt: archived === 'true' ? { $ne: null } : null,
    }).lean()

    const rows = []
    for (const board of boards) {
      const membership = memberships.find((m) => m.boardId.equals(board._id))
      rows.push({ board, membership })
    }
    rows.sort((x, y) => {
      if (Boolean(x.membership.starred) !== Boolean(y.membership.starred)) return x.membership.starred ? -1 : 1
      return y.membership.joinedAt - x.membership.joinedAt
    })

    const start = (page - 1) * limit
    const pageRows = rows.slice(start, start + limit)
    const hasMore = rows.length > start + limit

    const result = []
    for (const { board, membership } of pageRows) {
      const memberCount = await BoardMember.countDocuments({ boardId: board._id })
      result.push(publicBoard(board, { role: membership.role, memberCount, starred: Boolean(membership.starred) }))
    }
    res.json({ boards: result, page, limit, hasMore })
  })

  router.get('/templates', requireAuth, (_req, res) => {
    res.json({ templates: publicTemplates() })
  })

  // Search my boards and cards by title. Must stay above '/:boardId' so "search" is not read as a board id.
  // Only boards I am a member of are searched, so outsiders never see private boards or their cards.
  router.get('/search', requireAuth, async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
    if (!q || [...q].length > MAX_SEARCH_LENGTH) {
      throw new ApiError(400, 'VALIDATION_ERROR', `Enter 1 to ${MAX_SEARCH_LENGTH} characters to search.`, {
        q: 'Enter a search term.',
      })
    }

    const memberships = await BoardMember.find({ userId: new ObjectId(req.user.id) })
      .select({ boardId: 1, role: 1 })
      .lean()
    const roleByBoard = new Map(memberships.map((m) => [m.boardId.toHexString(), m.role]))
    const myBoardIds = await Board.find({ _id: { $in: memberships.map((m) => m.boardId) }, archivedAt: null }).distinct('_id')
    const pattern = new RegExp(escapeRegExp(q), 'i') // escaped: typed characters are matched literally

    const [boards, cards] = await Promise.all([
      Board.find({ _id: { $in: myBoardIds }, title: pattern }).sort({ updatedAt: -1 }).limit(MAX_SEARCH_RESULTS).lean(),
      Card.find({ boardId: { $in: myBoardIds }, title: pattern })
        .select({ title: 1, boardId: 1, listId: 1 })
        .sort({ _id: -1 }) // newest cards first (an id starts with its creation time)
        .limit(MAX_SEARCH_RESULTS)
        .lean(),
    ])

    // Each card result shows which board and list it is in.
    const [cardBoards, cardLists] = await Promise.all([
      Board.find({ _id: { $in: cards.map((c) => c.boardId) } }).select({ title: 1, background: 1 }).lean(),
      List.find({ _id: { $in: cards.map((c) => c.listId) } }).select({ title: 1 }).lean(),
    ])
    const boardById = new Map(cardBoards.map((b) => [b._id.toHexString(), b]))
    const listTitleById = new Map(cardLists.map((l) => [l._id.toHexString(), l.title]))

    res.json({
      boards: boards.map((board) => publicBoard(board, { role: roleByBoard.get(board._id.toHexString()) })),
      cards: cards.map((card) => {
        const boardId = card.boardId.toHexString()
        const board = boardById.get(boardId)
        return {
          id: card._id.toHexString(),
          title: card.title,
          listTitle: listTitleById.get(card.listId.toHexString()) ?? '',
          board: { id: boardId, title: board?.title ?? '', background: board?.background, role: roleByBoard.get(boardId) },
        }
      }),
    })
  })

  router.get('/:boardId', member, async (req, res) => {
    const members = await loadMembers(database, req.board._id)
    res.json({
      board: publicBoard(req.board, {
        role: req.membership.role,
        memberCount: members.length,
        starred: Boolean(req.membership.starred),
      }),
      members,
    })
  })

  router.put('/:boardId/star', access, async (req, res) => {
    await BoardMember.updateOne({ _id: req.membership._id }, { $set: { starred: true } })
    res.status(204).end()
  })

  router.delete('/:boardId/star', access, async (req, res) => {
    await BoardMember.updateOne({ _id: req.membership._id }, { $unset: { starred: '' } })
    res.status(204).end()
  })

  async function setArchived(req, archivedAt) {
    const boardId = req.board._id
    const board = await Board.findOneAndUpdate(
      { _id: boardId, archivedAt: archivedAt ? null : { $ne: null } },
      { $set: { archivedAt, updatedAt: new Date() } },
      { returnDocument: 'after' },
    ).lean()
    if (board) {
      realtimeOf(req)?.toBoard(boardId, 'board:updated', { board: publicBoard(board) })
      await recordActivity(req, boardId, archivedAt ? 'board.archived' : 'board.restored')
      return board
    }
    const current = await Board.findById(boardId).lean()
    if (!current) throw new ApiError(404, 'BOARD_NOT_FOUND', 'This board does not exist or you do not have access to it.')
    return current
  }

  router.post('/:boardId/archive', ownerAccess, async (req, res) => {
    const board = await setArchived(req, new Date())
    res.json({ board: publicBoard(board, { role: req.membership.role }) })
  })

  router.post('/:boardId/restore', ownerAccess, async (req, res) => {
    const board = await setArchived(req, null)
    res.json({ board: publicBoard(board, { role: req.membership.role }) })
  })

  router.get('/:boardId/activity', member, async (req, res) => {
    const limit = req.query.limit === undefined ? DEFAULT_ACTIVITY_LIMIT : Number(req.query.limit)
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
      throw new ApiError(400, 'VALIDATION_ERROR', `limit must be 1 to ${MAX_PAGE_SIZE}.`)
    }
    const before = req.query.before === undefined
      ? null
      : parseObjectId(req.query.before, new ApiError(400, 'VALIDATION_ERROR', 'before must be an activity id.'))
    res.json(await loadActivities(req.board._id, { before, limit }))
  })

router.patch('/:boardId/workflow', owner, requireJson, readJson, async (req, res) => {
  requireObject(req.body, ['workflowEnabled', 'transitions'])
  const { workflowEnabled, transitions } = req.body

  const bad = (message) => new ApiError(400, 'VALIDATION_ERROR', message)
  const ANY_STATUS = 'any'
  const validId = (id) => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id)

  if (typeof workflowEnabled !== 'boolean') throw bad('workflowEnabled must be true or false.')
  if (!Array.isArray(transitions) || transitions.length > 500) throw bad('Transitions must be an array.')

  const usedIds = new Set()
  const cleaned = transitions.map((raw) => {
    if (
      !raw || typeof raw !== 'object' || Array.isArray(raw) ||
      Object.keys(raw).some((k) => !['id', 'name', 'fromStatusIds', 'toStatusId'].includes(k))
    ) {
      throw bad('Each transition must have a name, source statuses and a destination status.')
    }

    const name = typeof raw.name === 'string' ? raw.name.trim() : ''
    if (!name || [...name].length > 60) throw bad('Each transition needs a name of 1 to 60 characters.')

    const from = raw.fromStatusIds
    if (
      !Array.isArray(from) || from.length === 0 || from.length > 100 ||
      new Set(from).size !== from.length ||
      from.some((f) => f !== ANY_STATUS && !validId(f))
    ) {
      throw bad('Each transition needs valid source statuses.')
    }
    if (from.includes(ANY_STATUS) && from.length > 1) {
      throw bad('"Any status" cannot be combined with other source statuses.')
    }
    if (!validId(raw.toStatusId) || from.includes(raw.toStatusId)) {
      throw bad('Each transition needs a valid destination that is not one of its sources.')
    }

    let id = raw.id
    if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id) || usedIds.has(id)) {
      id = new ObjectId().toHexString()
    }
    usedIds.add(id)

    return { id, name, fromStatusIds: from, toStatusId: raw.toStatusId }
  })

  const statusIds = [
    ...new Set(
      cleaned.flatMap((t) => [...t.fromStatusIds.filter((f) => f !== ANY_STATUS), t.toStatusId])
    ),
  ].map((id) => new ObjectId(id))

  const existingLists = await List
    .find({ boardId: req.board._id, statusId: { $in: statusIds } })
    .select({ statusId: 1 })
    .lean()
  const existing = new Set(existingLists.map((l) => l.statusId.toHexString()))
  if (statusIds.some((id) => !existing.has(id.toHexString()))) {
    throw bad('All transition statuses must be assigned to lists on this board.')
  }

  const board = await Board.findOneAndUpdate(
    { _id: req.board._id },
    { $set: { workflowEnabled, workflowTransitions: cleaned, updatedAt: new Date() } },
    { returnDocument: 'after' }
  ).lean()
  if (!board) {
    throw new ApiError(404, 'BOARD_NOT_FOUND', 'This board does not exist or you do not have access to it.')
  }

  realtimeOf(req)?.toBoard(board._id, 'board:updated', { board: publicBoard(board) })
  res.json({ board: publicBoard(board, { role: req.membership.role }) })
})

  router.patch('/:boardId', member, requireJson, readJson, async (req, res) => {
    const changes = boardInput(req.body, { partial: true })
    const board = await Board.findOneAndUpdate(
      { _id: req.board._id },
      { $set: { ...changes, updatedAt: new Date() } },
      { returnDocument: 'after' },
    ).lean()
    if (!board) throw new ApiError(404, 'BOARD_NOT_FOUND', 'This board does not exist or you do not have access to it.')
    if (board.title !== req.board.title) {
      await recordActivity(req, board._id, 'board.renamed', { from: req.board.title, to: board.title })
    }
    if (board.background !== req.board.background) {
      await recordActivity(req, board._id, 'board.background_changed', { background: board.background })
    }
    // Other members see the new title/background without refreshing.
    // Sent without "role": each member keeps their own role on their screen.
    realtimeOf(req)?.toBoard(board._id, 'board:updated', { board: publicBoard(board) })
    res.json({ board: publicBoard(board, { role: req.membership.role }) })
  })

  router.delete('/:boardId', ownerAccess, async (req, res) => {
    const boardId = req.board._id
    await Board.deleteOne({ _id: boardId })
    await Promise.all(BOARD_CHILD_COLLECTIONS.map((name) => db.collection(name).deleteMany({ boardId })))
    // Members viewing the board are told it is gone, then removed from its room.
    const realtime = realtimeOf(req)
    realtime?.toBoard(boardId, 'board:deleted', { boardId: boardId.toHexString() })
    realtime?.closeBoard(boardId)
    res.status(204).end()
  })

  return router
}
