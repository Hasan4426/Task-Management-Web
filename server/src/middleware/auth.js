import { ObjectId } from 'mongodb'
import { User } from '../models/User.js'
import { ApiError } from '../errors.js'
import { profileProjection, profileUser, publicProjection, publicUser } from '../features/auth/auth.user.js'

function authenticate(projection, serializeUser) {
  return async (req, _res, next) => {
    const { userId, expiresAt, passwordVersion = 0 } = req.session ?? {}
    if (typeof userId !== 'string' || !/^[a-f0-9]{24}$/.test(userId)
        || !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.')
    }
    const user = await User.findOne({ _id: new ObjectId(userId) })
      .select({ ...projection, passwordVersion: 1 }).lean()
    if (!user || (user.passwordVersion ?? 0) !== passwordVersion) {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.')
    }
    req.user = serializeUser(user)
    next()
  }
}

export const requireAuth = authenticate(publicProjection, publicUser)
export const requireProfile = authenticate(profileProjection, profileUser)
