// Same job as lists.shared.js: things shared by the cards routes.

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
    title: card.title,
    description: card.description ?? '',
    type: card.type ?? 'task',
    priority: card.priority ?? 'medium',
    dueDate: card.dueDate ? card.dueDate.toISOString() : null,
    parentId: card.parentId ? card.parentId.toHexString() : null,
    rank: card.rank ?? 0,
    assigneeId: (card.assigneeId ?? []).map(String),
    createdAt: card.createdAt ? card.createdAt.toISOString() : null,
    updatedAt: card.updatedAt ? card.updatedAt.toISOString() : null,
    listEnteredAt: card.listEnteredAt? card.listEnteredAt.toISOString(): null, //by Malak
  }
}