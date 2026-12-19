import { Card } from '../models/Card.js'
import { List } from '../models/List.js'
import { Status } from '../models/Status.js'
import { ApiError } from '../errors.js'

const CATEGORIES = ['todo', 'in_progress', 'done']
const MAX_SCOPE_IDS = 200

function scopeError(message) {
  return new ApiError(400, 'VALIDATION_ERROR', 'Check the chat scope.', { scope: message })
}

function isObjectIdString(value) {
  return typeof value === 'string' && /^[a-f\d]{24}$/i.test(value)
}

async function cardIdsInLists(boardId, listIds) {
  const cards = await Card.find({ boardId, listId: { $in: listIds } }).select('_id').lean()
  return cards.map((card) => card._id)
}

// returns { cardIds, listIds }: the cards and the lists the chat may use
export async function resolveScope(boardId, scope) {
  if (!scope || typeof scope !== 'object' || Array.isArray(scope)) {
    throw scopeError('Choose what the chat can use.')
  }

  // whole board
  if (scope.type === 'board') {
    const cards = await Card.find({ boardId }).select('_id').lean()
    const lists = await List.find({ boardId }).select('_id').lean()
    return {
      cardIds: cards.map((card) => card._id),
      listIds: lists.map((list) => list._id),
    }
  }

  const ids = scope.ids
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_SCOPE_IDS) {
    throw scopeError('Choose at least one item.')
  }

  // categories: todo, in_progress, done
  if (scope.type === 'categories') {
    if (ids.some((id) => !CATEGORIES.includes(id))) {
      throw scopeError('Choose todo, in_progress or done.')
    }
    const statuses = await Status.find({ category: { $in: ids } }).select('_id').lean()
    const statusIds = statuses.map((status) => status._id)

    const lists = await List.find({ boardId, statusId: { $in: statusIds } }).select('_id').lean()
    const listIds = lists.map((list) => list._id)
    return { cardIds: await cardIdsInLists(boardId, listIds), listIds }
  }

  // the other two types use object ids
  if (ids.some((id) => !isObjectIdString(id))) {
    throw scopeError('One of the ids is not valid.')
  }
  const uniqueCount = new Set(ids).size

  // lists
  if (scope.type === 'lists') {
    const lists = await List.find({ boardId, _id: { $in: ids } }).select('_id').lean()
    if (lists.length !== uniqueCount) {
      throw scopeError('One of the lists is not on this board.')
    }
    const listIds = lists.map((list) => list._id)
    return { cardIds: await cardIdsInLists(boardId, listIds), listIds }
  }

  // cards
  if (scope.type === 'cards') {
    const cards = await Card.find({ boardId, _id: { $in: ids } }).select('_id listId').lean()
    if (cards.length !== uniqueCount) {
      throw scopeError('One of the cards is not on this board.')
    }
    const listIds = [...new Set(cards.map((card) => String(card.listId)))]
    return { cardIds: cards.map((card) => card._id), listIds }
  }

  throw scopeError('Unknown scope type.')
}