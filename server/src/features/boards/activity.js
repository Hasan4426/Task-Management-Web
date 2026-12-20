import { Activity } from '../../models/Activity.js'
import { User } from '../../models/User.js'
import { logFailure } from '../../errors.js'
import { realtimeOf } from '../../realtime.js'

function publicActivity(activity, actorName) {
  return {
    id: activity._id.toHexString(),
    action: activity.action,
    details: activity.details ?? {},
    actor: { id: activity.actorId.toHexString(), name: actorName ?? 'Former user' },
    createdAt: activity.createdAt.toISOString(),
  }
}

export async function recordActivity(req, boardId, action, details = {}) {
  try {
    const activity = await Activity.create({ boardId, actorId: req.user.id, action, details })
    realtimeOf(req)?.toBoard(boardId, 'activity:created', { activity: publicActivity(activity, req.user.name) })
  } catch (error) {
    logFailure(req.app.locals.logger, 'activity_failed', error)
  }
}

export async function loadActivities(boardId, { before, limit }) {
  const found = await Activity.find({ boardId, ...(before ? { _id: { $lt: before } } : {}) })
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean()
  const page = found.slice(0, limit)

  const users = await User.find({ _id: { $in: page.map((a) => a.actorId) } }).select({ name: 1 }).lean()
  const names = new Map(users.map((u) => [u._id.toHexString(), u.name]))
  return {
    activities: page.map((a) => publicActivity(a, names.get(a.actorId.toHexString()))),
    hasMore: found.length > limit,
  }
}
