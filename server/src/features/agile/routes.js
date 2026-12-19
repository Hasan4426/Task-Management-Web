import { Router } from 'express'
import { ApiError } from '../../errors.js'
import { requireBoardMember, requireBoardOwner, parseObjectId } from '../../middleware/boardAccess.js'
import { readJson, requireJson } from '../../middleware/json.js'
import { requireObject } from '../boards/boards.shared.js'
import { Sprint, boardWrite, inventory, record } from './history.js'

function date(value) {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value)
}

function conflict(message) {
  throw new ApiError(409, 'SPRINT_CONFLICT', message)
}

export function sprintRouter({ requireAuth }) {
  const router = Router({ mergeParams: true })
  const member = [...requireAuth, requireBoardMember]
  const owner = [...member, requireBoardOwner]
  router.get('/', member, async (req, res) => {
    const boardId = req.board._id
    const sprints = await Sprint.find({ boardId }).sort({ _id: -1 }).lean()
    const cards = (await inventory(boardId)).filter(c => c.eligible)
    res.json({ sprints, cards })
  })

  router.post('/', owner, requireJson, readJson, async (req, res) => {
    requireObject(req.body, ['name', 'plannedStart', 'plannedEnd', 'requestId'])
    const { name, plannedStart, plannedEnd, requestId } = req.body
    if (requestId !== undefined && (typeof requestId !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(requestId))) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid sprint request ID.')
    }
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 100 ||
        !date(plannedStart) || !date(plannedEnd) || plannedEnd < plannedStart) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Enter a sprint name and valid dates in order.')
    }
    const sprint = await boardWrite(req, async () => {
      const boardId = req.board._id
      const prior = requestId && await Sprint.findOne({ boardId, requestId })
      if (prior) {
        if (prior.name !== name.trim() || prior.plannedStart !== plannedStart || prior.plannedEnd !== plannedEnd) {
          conflict('This request ID has already been used.')
        }
        return prior
      }
      return Sprint.create({ boardId, name: name.trim(), plannedStart, plannedEnd, requestId })
    }, true)
    res.status(201).json({ sprint })
  })

  function mutate(change) {
    return async (req, res) => {
      const boardId = req.board._id
      const missing = new ApiError(404, 'SPRINT_NOT_FOUND', 'Sprint not found.')
      const _id = parseObjectId(req.params.sprintId, missing)
      const sprint = await boardWrite(req, async () => {
        const current = await Sprint.findOne({ _id, boardId })
        if (!current) throw missing
        if (current.state === 'completed') conflict('This sprint is closed.')
        await change(current, req)
        return current.save()
      }, true)
      res.json({ sprint })
    }
  }

  router.post('/:sprintId/start', owner, mutate(async s => {
    if (s.state !== 'planned' || await Sprint.exists({ boardId: s.boardId, state: 'active' })) {
      conflict('Only one sprint can be active on this board.')
    }
    s.state = 'active'
    s.startedAt = new Date()
    s.startIndex = s.events.length
    s.baseline = s.items.map(item => ({ ...item }))
  }))
  router.post('/:sprintId/close', owner, mutate(async s => {
    if (s.state !== 'active') conflict('Start the sprint before closing it.')
    s.state = 'completed'
    s.completedAt = new Date()
  }))

  const membership = mutate(async (s, req) => {
    const missing = new ApiError(404, 'CARD_NOT_FOUND', 'Card not found on this board.')
    const id = req.params.cardId
    const [card] = await inventory(s.boardId, [parseObjectId(id, missing)])
    if (!card) throw missing
    const old = s.items.find(i => i.id === id)
    if (req.method === 'DELETE') {
      if (!old) return
      s.items = s.items.filter(i => i.id !== id)
      record(s, 'removed', old, null)
    } else {
      if (old) return
      if (!card.eligible || card.done) conflict('Choose an unfinished task or story.')
      if (await Sprint.exists({ boardId: s.boardId, state: { $ne: 'completed' }, 'items.id': id })) {
        conflict('This card is already planned in another sprint.')
      }
      s.items.push(card)
      record(s, 'added', null, card)
    }
  })
  router.put('/:sprintId/cards/:cardId', owner, membership)
  router.delete('/:sprintId/cards/:cardId', owner, membership)
  return router
}
