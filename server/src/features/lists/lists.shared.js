//operations are shared across endpoints.
import { ApiError } from '../../errors.js'
import { MAX_TITLE_LENGTH, requireObject } from '../boards/boards.shared.js'

export const MAX_LISTS_PER_BOARD = 50

// Validate and prepare list input
export function listInput(body) {
  requireObject(body, ['title'])
  const title = typeof body.title === 'string'
    ? body.title.trim()
    : ''
  if (!title || [...title].length > MAX_TITLE_LENGTH) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'Check the submitted fields.',
      {
        title: `Enter a list title of 1 to ${MAX_TITLE_LENGTH} characters.`,
      }
    )
  }
  return { title }
}

// Convert database list into frontend-friendly format
export function publicList(list) {
  return {
    id: list._id.toHexString(),
    boardId: list.boardId.toHexString(),
    title: list.title,
    position: list.position,
    createdAt: list.createdAt.toISOString(),
    updatedAt: list.updatedAt.toISOString(),
  }
}