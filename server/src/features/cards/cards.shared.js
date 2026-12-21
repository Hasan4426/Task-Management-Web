// Same job as lists.shared.js: things shared by the cards routes.

import { ApiError } from '../../errors.js'

export function eligible(card) {
  return !card.parentId && ['task', 'story'].includes(card.type ?? 'task')
}

export function estimate(card, value) {
  if (value == null) return null
  if (!eligible(card) || ![0, 1, 2, 3, 5, 8, 13, 21].includes(value)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Choose a valid story point estimate for a task or story.')
  }
  return value
}

export const TYPES = ['task', 'story','bug', 'subtask']
export const PRIORITIES = ['low', 'medium', 'high']

// What the frontend receives. MongoDB's _id (an ObjectId object) becomes "id" (a string).
export function publicCard(card) {
  return {
    id: card._id.toHexString(),
    boardId: card.boardId.toHexString(),
    listId: card.listId.toHexString(),
    statusId: card.statusId?.toHexString() ?? null,
    key: card.key,
    storyPoints: eligible(card) ? card.storyPoints ?? null : null,
    title: card.title,
    description: card.description ?? '',
    type: card.type ?? 'task',
    priority: card.priority ?? 'medium',
    dueDate: card.dueDate ? card.dueDate.toISOString() : null,
    parentId: card.parentId ? card.parentId.toHexString() : null,
    rank: card.rank ?? 0,
    assigneeId: (card.assigneeId ?? []).map(String),
    labelIds: (card.labelIds ?? []).map(String),
    createdAt: card.createdAt ? card.createdAt.toISOString() : null,
    updatedAt: card.updatedAt ? card.updatedAt.toISOString() : null,
    listEnteredAt: card.listEnteredAt? card.listEnteredAt.toISOString(): null, //by Malak
  }
}