import { Router } from 'express'
import { ObjectId } from 'mongodb'
import { List } from '../../models/List.js'
import { Status } from '../../models/Status.js'
import { ApiError } from '../../errors.js'
import { requireBoardMember } from '../../middleware/boardAccess.js'
import { readJson, requireJson } from '../../middleware/json.js'

const CATEGORIES = ['todo', 'inprogress', 'done']
const MAX_STATUS_NAME_LENGTH = 50

function publicStatus(status) {
  return {
    id: status._id.toHexString(),
    name: status.name,
    category: status.category,
    isCustom: status.scope === 'user',
  }
}

async function availableStatusFilter(boardId, userId) {
  const boardStatusIds = await List.distinct('statusId', { boardId, statusId: { $ne: null } })
  return {
    $or: [
      { scope: 'system' },
      { scope: 'user', userId },
      { scope: 'user', _id: { $in: boardStatusIds } },
    ],
  }
}

export function createStatusesRouter({ database, requireAuth }) {
  const router = Router({ mergeParams: true })

  const member = [...requireAuth, requireBoardMember]

  // GET ALL AVAILABLE STATUSES
  router.get('/', member, async (req, res) => {
    const userId = new ObjectId(req.user.id)
    const filter = await availableStatusFilter(req.board._id, userId)
    const foundStatuses = await Status.find(filter).sort({ name: 1 }).lean()

    res.json({
      statuses: foundStatuses.map(publicStatus),
    })
  })

  // CREATE CUSTOM STATUS
  router.post('/', member, requireJson, readJson, async (req, res) => {
    const name = typeof req.body?.name === 'string'
      ? req.body.name.trim()
      : ''

    const category = req.body?.category

    if (
      !name ||
      name.length > MAX_STATUS_NAME_LENGTH
    ) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        `Status name must contain 1 to ${MAX_STATUS_NAME_LENGTH} characters.`
      )
    }

    if (!CATEGORIES.includes(category)) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'Choose a valid status category.'
      )
    }

    const userId = new ObjectId(req.user.id)
    const normalizedName = name.toLowerCase()

    // Match the names the caller can currently see on this board.
    const existingStatus = await Status.findOne({
      normalizedName,
      ...await availableStatusFilter(req.board._id, userId),
    })

    if (existingStatus) {
      throw new ApiError(
        409,
        'STATUS_ALREADY_EXISTS',
        'A status with this name already exists.'
      )
    }

    const now = new Date()

    const newStatus = {
      _id: new ObjectId(),
      name,
      normalizedName,
      category,
      scope: 'user',
      userId,
      createdAt: now,
      updatedAt: now,
    }

    await Status.create(newStatus)

    res.status(201).json({
      status: publicStatus(newStatus),
    })
  })

  return router
}
