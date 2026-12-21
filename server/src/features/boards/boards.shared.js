import { User } from '../../models/User.js'
import { BoardMember } from '../../models/BoardMember.js'
import { ApiError } from '../../errors.js'
import { publicProjection, publicUser } from '../auth/auth.user.js'
import { TEMPLATE_IDS } from './templates.js'

export const BACKGROUNDS = [
  'blue',
  'orange',
  'green',
  'red',
  'purple',
  'pink',
  'lime',
  'sky',
  'grey',
]

export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000
export const MAX_TITLE_LENGTH = 100

export const BOARD_CHILD_COLLECTIONS = [
  'boardMembers',
  'boardInvitations',
  'lists',
  'cards',
  'labels',
  'comments',
  'sprints',
  'chunks',
  'activities',
]

export function requireObject(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Send a JSON object.')
  }

  if (Object.keys(body).some((key) => !allowed.includes(key))) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'The request contains unexpected fields.'
    )
  }
}

export function boardInput(body, { partial }) {
  requireObject(
    body,
    partial
      ? ['title', 'background']
      : ['title', 'background', 'template']
  )

  const fields = {}
  const result = {}

  if (body.title !== undefined || !partial) {
    const title =
      typeof body.title === 'string' ? body.title.trim() : ''

    if (!title || [...title].length > MAX_TITLE_LENGTH) {
      fields.title = `Enter a board title of 1 to ${MAX_TITLE_LENGTH} characters.`
    } else {
      result.title = title
    }
  }

  if (body.background !== undefined) {
    if (!BACKGROUNDS.includes(body.background)) {
      fields.background = 'Choose one of the available backgrounds.'
    } else {
      result.background = body.background
    }
  } else if (!partial) {
    result.background = BACKGROUNDS[0]
  }

  if (body.template !== undefined) {
    if (!TEMPLATE_IDS.includes(body.template)) {
      fields.template = 'Choose one of the available templates.'
    } else {
      result.template = body.template
    }
  }

  if (Object.keys(fields).length) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'Check the submitted fields.',
      fields
    )
  }

  if (partial && Object.keys(result).length === 0) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'Send a title or a background to change.'
    )
  }

  return result
}

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function invitationInput(body) {
  requireObject(body, ['email'])

  const email =
    typeof body.email === 'string'
      ? body.email.trim().toLowerCase()
      : ''

  if (email.length > 254 || !emailPattern.test(email)) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'Check the submitted fields.',
      { email: 'Enter a valid email address.' }
    )
  }

  return { email }
}

export function publicBoard(board, { role, memberCount, starred } = {}) {
  return {
    id: board._id.toHexString(),
    title: board.title,
    background: board.background,

    // Workflow enforcement is disabled by default.
    workflowEnabled: board.workflowEnabled ?? false,

    // Configured transitions are preserved even when enforcement is disabled.
    // inside publicBoard, replace the workflowTransitions line:
    workflowTransitions: (board.workflowTransitions ?? []).map(normalizeTransition).filter(Boolean),

    ownerId: board.ownerId.toHexString(),
    createdAt: board.createdAt.toISOString(),
    updatedAt: board.updatedAt.toISOString(),
    archivedAt: board.archivedAt?.toISOString() ?? null,

    ...(role === undefined ? {} : { role }),
    ...(memberCount === undefined ? {} : { memberCount }),
    ...(starred === undefined ? {} : { starred }),
  }
}

export function publicInvitation(invitation, extra = {}) {
  return {
    id: invitation._id.toHexString(),
    boardId: invitation.boardId.toHexString(),
    email: invitation.email,
    status: invitation.status,
    createdAt: invitation.createdAt.toISOString(),
    expiresAt: invitation.expiresAt.toISOString(),
    ...extra,
  }
}

export async function loadMembers(database, boardId) {
  const memberships = await BoardMember
    .find({ boardId })
    .sort({ joinedAt: 1 })
    .lean()

  const users = await User.find(
    { _id: { $in: memberships.map((m) => m.userId) } }
  ).select(publicProjection).lean()

  const usersById = new Map(
    users.map((user) => [user._id.toHexString(), user])
  )

  return memberships
    .filter((m) => usersById.has(m.userId.toHexString()))
    .map((m) => ({
      ...publicUser(usersById.get(m.userId.toHexString())),
      role: m.role,
      joinedAt: m.joinedAt.toISOString(),
    }))
    .sort((a, b) =>
      a.role === 'owner' ? -1 : b.role === 'owner' ? 1 : 0
    )
}
export function normalizeTransition(t) {
  if (!t || typeof t !== 'object') return null
  const fromStatusIds = Array.isArray(t.fromStatusIds)
    ? t.fromStatusIds
    : t.fromStatusId !== undefined
      ? [t.fromStatusId]
      : []
  if (!t.toStatusId || fromStatusIds.length === 0) return null
  return {
    id:
      typeof t.id === 'string' && t.id
        ? t.id
        : `legacy-${fromStatusIds.join('_')}-${t.toStatusId}`,
    name: typeof t.name === 'string' ? t.name : '',
    fromStatusIds,
    toStatusId: t.toStatusId,
  }
}