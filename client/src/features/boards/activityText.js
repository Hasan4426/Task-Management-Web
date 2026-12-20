const TEXT = {
  'board.created': () => 'created this board',
  'board.renamed': ({ from, to }) => `renamed the board from "${from}" to "${to}"`,
  'board.background_changed': ({ background }) => `changed the background to ${background}`,
  'board.archived': () => 'archived this board',
  'board.restored': () => 'restored this board',
  'member.invited': () => 'invited someone to this board',
  'member.joined': () => 'joined this board',
  'member.left': () => 'left this board',
  'member.removed': ({ name }) => `removed ${name} from this board`,
  'list.created': ({ title }) => `added the list "${title}"`,
  'list.renamed': ({ from, to }) => `renamed the list "${from}" to "${to}"`,
  'list.deleted': ({ title }) => `deleted the list "${title}"`,
  'card.created': ({ title, list }) => `added "${title}" to ${list}`,
  'card.moved': ({ title, from, to }) => `moved "${title}" from ${from} to ${to}`,
  'card.deleted': ({ title }) => `deleted the card "${title}"`,
  'comment.added': ({ title }) => `commented on "${title}"`,
}

export function activityText({ action, details }) {
  return TEXT[action]?.(details ?? {}) ?? 'updated this board'
}

export function timeAgo(date, now = Date.now()) {
  const minutes = Math.floor((now - new Date(date).getTime()) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return days === 1 ? 'yesterday' : `${days} days ago`
  return new Date(date).toLocaleDateString()
}
