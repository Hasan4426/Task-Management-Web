// Convert a date into a consistent, readable format.
function formatDate(date) {
  if (!date) return null

  const parsedDate = new Date(date)

  if (Number.isNaN(parsedDate.getTime())) {
    return null
  }

  return parsedDate.toISOString().slice(0, 10)
}

// Add a field only when it has a meaningful value.
function addField(lines, label, value) {
  if (value !== null && value !== undefined && value !== '') {
    lines.push(`${label}: ${value}`)
  }
}

// The list, the status and the list limits are NOT here on purpose:
// they change when cards move or lists are edited, and they are read fresh
// from the database when the answer is built (see overview.js).
export function buildCardText(card, related = {}) {
  const { assigneeNames = [], parent } = related

  const lines = []

  addField(lines, 'Card key', card.key)
  addField(lines, 'Card title', card.title)
  addField(lines, 'Type', card.type)
  addField(lines, 'Priority', card.priority)
  addField(lines, 'Description', card.description)

  addField(
    lines,
    'Assigned to',
    assigneeNames.length > 0 ? assigneeNames.join(', ') : 'Unassigned',
  )

  if (parent) {
    addField(lines, 'Parent card', `${parent.key || ''} ${parent.title || ''}`.trim())
  }

  addField(lines, 'Due date', formatDate(card.dueDate))
  addField(lines, 'Created date', formatDate(card.createdAt))

  return lines.join('\n')
}