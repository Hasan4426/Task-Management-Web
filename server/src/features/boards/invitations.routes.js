import { Router } from 'express'
import { ObjectId } from 'mongodb'
import { User } from '../../models/User.js'
import { Board } from '../../models/Board.js'
import { BoardMember } from '../../models/BoardMember.js'
import { BoardInvitation } from '../../models/BoardInvitation.js'
import { Card } from '../../models/Card.js'
import { ApiError } from '../../errors.js'
import { isBoardOwner, parseObjectId, requireBoardAccess, requireBoardMember, requireBoardOwner } from '../../middleware/boardAccess.js'
import { readJson, requireJson } from '../../middleware/json.js'
import { realtimeOf } from '../../realtime.js'
import { publicCard } from '../cards/cards.shared.js'
import { recordActivity } from './activity.js'
import { INVITATION_TTL_MS, invitationInput, loadMembers, publicBoard, publicInvitation } from './boards.shared.js'

const isDuplicateKey = (error) => error.code === 11000

function invitationNotFound() {
  return new ApiError(404, 'INVITATION_NOT_FOUND', 'This invitation is no longer available.')
}

export function createBoardMembersRouter({ database, requireAuth }) {
  const router = Router({ mergeParams: true })
  const member = [...requireAuth, requireBoardMember]
  const owner = [...member, requireBoardOwner]

  router.get('/members', member, async (req, res) => {
    res.json({ members: await loadMembers(database, req.board._id) })
  })

  router.delete('/members/:userId', [...requireAuth, requireBoardAccess], async (req, res) => {
    const boardId = req.board._id
    const target = parseObjectId(req.params.userId, new ApiError(404, 'MEMBER_NOT_FOUND', 'This member was not found.'))
    const leavingMyself = target.equals(new ObjectId(req.user.id))

    if (target.equals(req.board.ownerId)) {
      throw new ApiError(400, 'OWNER_CANNOT_LEAVE', 'The owner cannot be removed. Delete the board instead.')
    }
    if (!leavingMyself && !isBoardOwner(req.board, req.user.id)) {
      throw new ApiError(403, 'OWNER_ONLY', 'Only the board owner can do this.')
    }

    const result = await BoardMember.deleteOne({ boardId, userId: target })
    if (result.deletedCount === 0) throw new ApiError(404, 'MEMBER_NOT_FOUND', 'This member was not found.')

    // Remember which cards had this person, then take them off those cards.
    const assigned = await Card.find({ boardId, assigneeId: target }).select({ _id: 1 }).lean()
    const cardIds = assigned.map((card) => card._id)
    await Card.updateMany({ _id: { $in: cardIds } }, { $pull: { assigneeId: target } })

    // Everyone on the board refreshes the member list; the removed person is kicked out live.
    const realtime = realtimeOf(req)
    realtime?.toBoard(boardId, 'members:changed', { boardId: boardId.toHexString() })
    // Send the changed cards too, so open boards drop the removed person's badge without a reload.
    if (realtime && cardIds.length > 0) {
      const changed = await Card.find({ _id: { $in: cardIds } }).lean()
      for (const card of changed) realtime.toBoard(boardId, 'card:updated', { card: publicCard(card) })
    }
    realtime?.removeUserFromBoard(boardId, target)
    if (leavingMyself) {
      await recordActivity(req, boardId, 'member.left')
    } else {
      const removed = await User.findById(target).select({ name: 1 }).lean()
      await recordActivity(req, boardId, 'member.removed', { name: removed?.name ?? 'a member' })
    }
    res.status(204).end()
  })

  router.get('/invitations', owner, async (req, res) => {
    const invitations = await BoardInvitation
      .find({ boardId: req.board._id, status: 'pending', expiresAt: { $gt: new Date() } })
      .sort({ createdAt: -1 })
      .lean()
    res.json({ invitations: invitations.map((inv) => publicInvitation(inv)) })
  })

  router.post('/invitations', owner, requireJson, readJson, async (req, res) => {
    const { email } = invitationInput(req.body)
    const boardId = req.board._id
    const now = new Date()

    const existingUser = await User.findOne({ email }).select('_id').lean()
    if (existingUser && await BoardMember.findOne({ boardId, userId: existingUser._id })) {
      throw new ApiError(409, 'ALREADY_MEMBER', 'This person is already a member of the board.', { email: 'Already a member.' })
    }

    await BoardInvitation.updateMany(
      { boardId, email, status: 'pending', expiresAt: { $lte: now } },
      { $set: { status: 'expired' } },
    )

    const invitation = {
      _id: new ObjectId(),
      boardId,
      email,
      invitedBy: new ObjectId(req.user.id),
      status: 'pending',
      createdAt: now,
      expiresAt: new Date(now.getTime() + INVITATION_TTL_MS),
    }
    try {
      await BoardInvitation.create(invitation)
    } catch (error) {
      if (isDuplicateKey(error)) {
        throw new ApiError(409, 'ALREADY_INVITED', 'This person already has a pending invitation.', { email: 'Already invited.' })
      }
      throw error
    }
    // If the invited person already has an account, their dashboard shows the invitation live.
    if (existingUser) realtimeOf(req)?.toUser(existingUser._id, 'invitations:changed', {})
    await recordActivity(req, boardId, 'member.invited')
    res.status(201).json({ invitation: publicInvitation(invitation) })
  })

  router.delete('/invitations/:invitationId', owner, async (req, res) => {
    const invitationId = parseObjectId(req.params.invitationId, invitationNotFound())
    const revoked = await BoardInvitation.findOneAndUpdate(
      { _id: invitationId, boardId: req.board._id, status: 'pending' },
      { $set: { status: 'revoked', respondedAt: new Date() } },
    ).lean()
    if (!revoked) throw invitationNotFound()

    // The cancelled invitation disappears from the invited person's dashboard.
    const invitee = await User.findOne({ email: revoked.email }).select('_id').lean()
    if (invitee) realtimeOf(req)?.toUser(invitee._id, 'invitations:changed', {})
    res.status(204).end()
  })

  // Resend: gives a pending invitation another 7 days from now.
  router.post('/invitations/:invitationId/resend', owner, async (req, res) => {
    const invitationId = parseObjectId(req.params.invitationId, invitationNotFound())
    const now = new Date()
    const invitation = await BoardInvitation.findOneAndUpdate(
      { _id: invitationId, boardId: req.board._id, status: 'pending' },
      { $set: { expiresAt: new Date(now.getTime() + INVITATION_TTL_MS) } },
      { returnDocument: 'after' },
    ).lean()
    if (!invitation) throw invitationNotFound()

    // The invited person's dashboard shows the new expiry date.
    const invitee = await User.findOne({ email: invitation.email }).select('_id').lean()
    if (invitee) realtimeOf(req)?.toUser(invitee._id, 'invitations:changed', {})
    res.json({ invitation: publicInvitation(invitation) })
  })

  return router
}

export function createInvitationsRouter({ database, requireAuth }) {
  const router = Router()

  router.get('/', requireAuth, async (req, res) => {
    const invitations = await BoardInvitation
      .find({ email: req.user.email, status: 'pending', expiresAt: { $gt: new Date() } })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean()

    const [boardDocs, inviters] = await Promise.all([
      Board.find({ _id: { $in: invitations.map((inv) => inv.boardId) } }).lean(),
      User.find({ _id: { $in: invitations.map((inv) => inv.invitedBy) } }).select({ name: 1 }).lean(),
    ])
    const boardsById = new Map(boardDocs.map((b) => [b._id.toHexString(), b]))
    const namesById = new Map(inviters.map((u) => [u._id.toHexString(), u.name]))

    res.json({
      invitations: invitations
        .filter((inv) => boardsById.has(inv.boardId.toHexString()))
        .map((inv) => {
          const board = boardsById.get(inv.boardId.toHexString())
          return publicInvitation(inv, {
            board: { id: board._id.toHexString(), title: board.title, background: board.background },
            invitedBy: { id: inv.invitedBy.toHexString(), name: namesById.get(inv.invitedBy.toHexString()) ?? 'Unknown' },
          })
        }),
    })
  })

  router.post('/:invitationId/accept', requireAuth, async (req, res) => {
    const invitationId = parseObjectId(req.params.invitationId, invitationNotFound())
    const now = new Date()

    const invitation = await BoardInvitation.findOneAndUpdate(
      { _id: invitationId, email: req.user.email, status: 'pending', expiresAt: { $gt: now } },
      { $set: { status: 'accepted', respondedAt: now } },
      { returnDocument: 'after' },
    ).lean()
    if (!invitation) throw invitationNotFound()

    const board = await Board.findOne({ _id: invitation.boardId }).lean()
    if (!board) throw new ApiError(404, 'BOARD_NOT_FOUND', 'This board no longer exists.')

    const userId = new ObjectId(req.user.id)
    try {
      await BoardMember.create({ boardId: board._id, userId, role: 'member', joinedAt: now })
    } catch (error) {
      if (!isDuplicateKey(error)) {
        await BoardInvitation.updateOne({ _id: invitation._id }, { $set: { status: 'pending' }, $unset: { respondedAt: '' } })
          .catch(() => {})
        throw error
      }
    }

    if (!await Board.exists({ _id: board._id })) {
      await BoardMember.deleteOne({ boardId: board._id, userId })
      throw new ApiError(404, 'BOARD_NOT_FOUND', 'This board no longer exists.')
    }

    // Members viewing the board see the new member appear; my other tabs drop the invitation.
    const realtime = realtimeOf(req)
    realtime?.toBoard(board._id, 'members:changed', { boardId: board._id.toHexString() })
    realtime?.toUser(userId, 'invitations:changed', {})
    await recordActivity(req, board._id, 'member.joined')
    res.json({ board: publicBoard(board, { role: 'member' }) })
  })

  router.post('/:invitationId/decline', requireAuth, async (req, res) => {
    const invitationId = parseObjectId(req.params.invitationId, invitationNotFound())
    const now = new Date()
    // Same filter as accept: an expired invitation can no longer be answered.
    const result = await BoardInvitation.updateOne(
      { _id: invitationId, email: req.user.email, status: 'pending', expiresAt: { $gt: now } },
      { $set: { status: 'declined', respondedAt: now } },
    )
    if (result.matchedCount === 0) throw invitationNotFound()
    realtimeOf(req)?.toUser(req.user.id, 'invitations:changed', {})
    res.status(204).end()
  })

  return router
}
