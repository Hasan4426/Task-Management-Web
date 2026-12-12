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

export async function requireBoardMember(req, _res, next) {
  const boardId = parseObjectId(req.params.boardId, boardNotFound())
  const userId = new ObjectId(req.user.id)

  const [board, membership] = await Promise.all([
    Board.findOne({ _id: boardId }).lean(),
    BoardMember.findOne({ boardId, userId }).lean(),
  ])
  if (!board || !membership) throw boardNotFound()

  req.board = board
  req.membership = membership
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
