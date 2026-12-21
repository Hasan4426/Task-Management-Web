import { List } from '../../models/List.js'
import { Status } from '../../models/Status.js'

const TEMPLATES = [
  {
    id: 'kanban',
    name: 'Kanban',
    description: 'A simple flow for any project.',
    lists: [
      { title: 'To Do', status: 'todo' },
      { title: 'In Progress', status: 'inprogress' },
      { title: 'Done', status: 'done' },
    ],
  },
  {
    id: 'study',
    name: 'Study plan',
    description: 'Follow topics from first read to revision.',
    lists: [
      { title: 'To Study', status: 'todo' },
      { title: 'Studying', status: 'inprogress' },
      { title: 'Revising', status: 'inreview' },
      { title: 'Finished', status: 'done' },
    ],
  },
  {
    id: 'bugs',
    name: 'Bug tracking',
    description: 'Follow bugs from report to fix.',
    lists: [
      { title: 'Reported', status: 'open' },
      { title: 'Fixing', status: 'inprogress' },
      { title: 'Testing', status: 'inreview' },
      { title: 'Reopened', status: 'reopened' },
      { title: 'Resolved', status: 'resolved' },
    ],
  },
]

export const TEMPLATE_IDS = TEMPLATES.map((template) => template.id)

export function publicTemplates() {
  return TEMPLATES.map(({ id, name, description, lists }) => ({
    id, name, description, lists: lists.map((list) => list.title),
  }))
}

export async function createTemplateLists(boardId, templateId) {
  const { lists } = TEMPLATES.find((template) => template.id === templateId)
  const statuses = await Status.find({ scope: 'system', key: { $in: lists.map((list) => list.status) } }).lean()
  const statusIds = new Map(statuses.map((status) => [status.key, status._id]))
  await List.insertMany(lists.map((list, position) => {
    if (!statusIds.has(list.status)) throw new Error(`Missing built-in status: ${list.status}`)
    return { boardId, title: list.title, statusId: statusIds.get(list.status), position }
  }))
}
