import { Card } from '../models/Card.js'
import { List } from '../models/List.js'
import { Status } from '../models/Status.js'
import { User } from '../models/User.js'

const MAX_CARD_LINES = 100

function formatDate(date) {
  if (!date) return 'none'
  const parsed = new Date(date)
  if (Number.isNaN(parsed.getTime())) return 'none'
  return parsed.toISOString().slice(0, 10)
}

// Loads the cards and the lists that are inside the selected scope.
export async function loadCardPlaces(boardId, cardIds, listIds) {
  const cards = await Card.find({ _id: { $in: cardIds } })
    .select('key title type priority dueDate listId statusId assigneeIds listEnteredAt')
    .sort({ createdAt: 1 })
    .lean()

  const lists = await List.find({ boardId, _id: { $in: listIds } })
    .sort({ position: 1, _id: 1 })
    .lean()

  // statuses used by the lists and by the cards
  const statusIds = []
  for (const list of lists) {
    if (list.statusId) statusIds.push(list.statusId)
  }
  for (const card of cards) {
    if (card.statusId) statusIds.push(card.statusId)
  }
  const statuses = await Status.find({ _id: { $in: statusIds } }).lean()

  const statusById = {}
  for (const status of statuses) {
    statusById[String(status._id)] = status
  }

  const listById = {}
  for (const list of lists) {
    const status = list.statusId ? statusById[String(list.statusId)] : null
    listById[String(list._id)] = {
      id: String(list._id),
      title: list.title,
      minLimit: list.minLimit,
      maxLimit: list.maxLimit,
      statusName: status ? status.name : 'none',
      category: status && status.category ? status.category : 'unknown',
    }
  }

  const cardById = {}
  const userIds = new Set()
  for (const card of cards) {
    cardById[String(card._id)] = card

    // a card that points to a missing list is a data problem, so say it in the terminal
    if (!listById[String(card.listId)]) {
      console.log(`Warning: card ${card.key} points to a list that is not in this scope`)
    }

    for (const id of card.assigneeIds || []) {
      userIds.add(String(id))
    }
  }

  const users = await User.find({ _id: { $in: [...userIds] } }).select('name').lean()
  const userNameById = {}
  for (const user of users) {
    userNameById[String(user._id)] = user.name
  }

  return {
    cards,
    lists: Object.values(listById),
    listById,
    cardById,
    statusById,
    userNameById,
  }
}

// the status of a card: its own status, or the status of its list
function statusOfCard(card, places) {
  const status = card.statusId ? places.statusById[String(card.statusId)] : null
  if (status) {
    return { name: status.name, category: status.category || 'unknown' }
  }

  const place = places.listById[String(card.listId)]
  if (place) {
    return { name: place.statusName, category: place.category }
  }

  return { name: 'none', category: 'unknown' }
}

function addCount(counts, name) {
  counts[name] = (counts[name] || 0) + 1
}

function countsToText(counts) {
  const parts = []
  for (const name in counts) {
    parts.push(`${name}: ${counts[name]}`)
  }
  return parts.length > 0 ? parts.join(', ') : 'none'
}

export function buildOverview(places) {
  const { cards, lists, listById, userNameById } = places

  const countByListId = {}
  const cardsPerCategory = {}
  const cardsPerStatus = {}
  const cardsPerPriority = {}
  const cardsPerAssignee = {}
  const cardLines = []

  for (const card of cards) {
    const listId = String(card.listId)
    const place = listById[listId]
    const status = statusOfCard(card, places)

    addCount(countByListId, listId)
    addCount(cardsPerCategory, status.category)
    addCount(cardsPerStatus, status.name)
    addCount(cardsPerPriority, card.priority || 'none')

    const names = []
    for (const id of card.assigneeIds || []) {
      names.push(userNameById[String(id)] || 'Unknown user')
    }
    if (names.length === 0) {
      names.push('Unassigned')
    }
    for (const name of names) {
      addCount(cardsPerAssignee, name)
    }

    if (cardLines.length < MAX_CARD_LINES) {
      cardLines.push(
        `- ${card.key || 'no key'} | ${card.title} | type: ${card.type}` +
          ` | priority: ${card.priority}` +
          ` | list: ${place ? place.title : 'unknown list'}` +
          ` | status: ${status.name} (${status.category})` +
          ` | assigned to: ${names.join(', ')}` +
          ` | due: ${formatDate(card.dueDate)}` +
          ` | in list since: ${formatDate(card.listEnteredAt)}`,
      )
    }
  }

  // list information (only the lists inside the scope)
  const listsByCategory = {}
  const listLines = []
  const emptyLists = []
  const cardsPerList = []

  for (const list of lists) {
    const count = countByListId[list.id] || 0

    if (!listsByCategory[list.category]) {
      listsByCategory[list.category] = []
    }
    listsByCategory[list.category].push(list.title)

    if (count === 0) {
      emptyLists.push(list.title)
    }

    cardsPerList.push(`${list.title}: ${count}`)
    listLines.push(
      `- ${list.title} | status: ${list.statusName} (${list.category})` +
        ` | cards: ${count}` +
        ` | min limit: ${list.minLimit ?? 'none'}` +
        ` | max limit: ${list.maxLimit ?? 'none'}`,
    )
  }

  let text = `Cards in scope: ${cards.length}\n`
  text += `Lists in scope: ${lists.length}\n\n`

  text += 'LISTS GROUPED BY THEIR OWN STATUS CATEGORY:\n'
  for (const category in listsByCategory) {
    text += `${category}: ${listsByCategory[category].join(', ')}\n`
  }

  text += '\nLIST DETAILS:\n'
  text += listLines.length > 0 ? listLines.join('\n') + '\n' : 'none\n'

  text += '\nEMPTY LISTS (no cards):\n'
  text += emptyLists.length > 0 ? emptyLists.join(', ') + '\n' : 'None\n'

  text += '\nCARDS (one line per card, this list is complete for the scope):\n'
  text += cardLines.length > 0 ? cardLines.join('\n') + '\n' : 'none\n'
  if (cards.length > MAX_CARD_LINES) {
    text += `(only the first ${MAX_CARD_LINES} cards are listed)\n`
  }

  text += '\nCARD STATISTICS (these are NOT list categories):\n'
  text += `Cards per list: ${cardsPerList.join(', ') || 'none'}\n`
  text += `Cards per card status category: ${countsToText(cardsPerCategory)}\n`
  text += `Cards per card status: ${countsToText(cardsPerStatus)}\n`
  text += `Cards per priority: ${countsToText(cardsPerPriority)}\n`
  text += `Cards per assignee: ${countsToText(cardsPerAssignee)}\n`

  return text
}