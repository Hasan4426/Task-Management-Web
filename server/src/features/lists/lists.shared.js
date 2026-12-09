import { ApiError } from '../../errors.js'
import { MAX_TITLE_LENGTH, requireObject } from '../boards/boards.shared.js'

export const MAX_LISTS_PER_BOARD = 50
export function listInput(body) {
  requireObject(body, ['title', 'statusId'])
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const statusId = typeof body.statusId === 'string' ? body.statusId.trim() : ''
  const errors = {}
  if (!title || [...title].length > MAX_TITLE_LENGTH) {
    errors.title = `Enter a list title of 1 to ${MAX_TITLE_LENGTH} characters.`
  }
  if (!/^[a-f\d]{24}$/i.test(statusId)) {
    errors.statusId = 'Choose a valid status.'
  }
  if (Object.keys(errors).length > 0) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'Check the submitted fields.',
      errors,
    )
  }
  return { title, statusId }
}

export function publicList(list) {
  return {
    id: list._id.toHexString(),
    boardId: list.boardId.toHexString(),
    title: list.title,
    statusId: list.statusId?.toHexString() ?? null,
    position: list.position,
    createdAt: list.createdAt.toISOString(),
    updatedAt: list.updatedAt.toISOString(),
    minLimit: list.minLimit ?? null,
    maxLimit: list.maxLimit ?? null,
  }
}