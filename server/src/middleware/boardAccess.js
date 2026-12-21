import { ObjectId } from 'mongodb'
import { Board } from '../models/Board.js'
import { BoardMember } from '../models/BoardMember.js'
import { ApiError } from '../errors.js'

export function parseObjectId(value, error) {
  if (typeof value !== 'string' || !/^[a-f0-9]{24}$/.test(value)) throw error
  return new ObjectId(value)
}

function boardNotFound() {
  return new ApiError(404, 'BOARD_NOT_FOUND', 'This board does not exist or you do not have access to it.')
}

async function loadBoardAccess(req) {
  const boardId = parseObjectId(req.params.boardId, boardNotFound())
  const userId = new ObjectId(req.user.id)

  const [board, membership] = await Promise.all([
    Board.findOne({ _id: boardId }).lean(),
    BoardMember.findOne({ boardId, userId }).lean(),
  ])
  if (!board || !membership) throw boardNotFound()

  req.board = board
  req.membership = membership
}

export async function requireBoardAccess(req, _res, next) {
  await loadBoardAccess(req)
  next()
}

export async function requireBoardMember(req, _res, next) {
  await loadBoardAccess(req)
  if (req.board.archivedAt && !['GET', 'HEAD'].includes(req.method)) {
    throw new ApiError(409, 'BOARD_ARCHIVED', 'This board is archived. The owner must restore it before anyone can change it.')
  }
  next()
}

export function requireBoardOwner(req, _res, next) {
  if (!req.board.ownerId.equals(new ObjectId(req.user.id))) {
    throw new ApiError(403, 'OWNER_ONLY', 'Only the board owner can do this.')
  }
  next()
}

export function isBoardOwner(board, userId) {
  return board.ownerId.equals(new ObjectId(userId))
}
