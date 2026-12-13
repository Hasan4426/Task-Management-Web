import { Router, json } from 'express'
import { rateLimit } from 'express-rate-limit'
import { ObjectId } from 'mongodb'
import { User } from '../../models/User.js'
import { SESSION_COOKIE_NAME, SESSION_TTL_MS } from '../../config.js'
import { ApiError, logFailure, sendError } from '../../errors.js'
import { requireAuth, requireProfile } from '../../middleware/auth.js'
import { profileProjection, profileUser } from './auth.user.js'
import { hashPassword, verifyPassword } from './password.js'
import { isProfilePhoto, profilePhotoBodyLimit } from './profile-photo.js'
import { createGoogleIdentity, googleChallengeTtlMs } from './google-identity.js'

const readJson = json({ limit: '8kb', inflate: false })
const readPhotoJson = json({ limit: profilePhotoBodyLimit, inflate: false })
const invalidName = 'Enter a name of 1 to 80 characters.'
const invalidPassword = 'Enter a password of 8 to 128 characters.'
const emailPattern = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

function requireJson(req, res, next) {
  if (!req.is('application/json')) {
    throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send a JSON request body.')
  }
  next()
}

function requireAllowedFields(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Send a JSON object.')
  }
  if (Object.keys(body).some((key) => !allowed.includes(key))) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'The request contains unexpected fields.')
  }
}

function validName(value) {
  const name = typeof value === 'string' ? value.trim() : ''
  return name && [...name].length <= 80 && name.isWellFormed() ? name : ''
}

function validPassword(password) {
  if (typeof password !== 'string' || !password.isWellFormed()) return false
  const length = [...password].length
  return length >= 8 && length <= 128
}

function googleLinkRequired() {
  return new ApiError(409, 'GOOGLE_LINK_REQUIRED', 'An account already uses this email. Sign in with your password and connect Google from Profile settings.')
}

function googleAccountConflict() {
  return new ApiError(409, 'GOOGLE_ACCOUNT_CONFLICT', 'This Google account or profile is already linked to a different account.')
}

function credentials(body, register) {
  requireAllowedFields(body, register ? ['name', 'email', 'password'] : ['email', 'password'])
  const name = validName(body.name)
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  const fields = {}

  if (register && !name) {
    fields.name = invalidName
  }
  if (email.length > 254 || email.indexOf('@') > 64 || !emailPattern.test(email)) {
    fields.email = 'Enter a valid email address.'
  }
  if (!validPassword(password)) fields.password = invalidPassword
  if (Object.keys(fields).length) throw new ApiError(400, 'VALIDATION_ERROR', 'Check the submitted fields.', fields)

  return { name, email, password }
}

function sessionOperation(req, operation) {
  return new Promise((resolve, reject) => {
    req.session[operation]((error) => error ? reject(error) : resolve())
  })
}

async function startSession(req, userId, passwordVersion = 0) {
  await sessionOperation(req, 'regenerate')
  req.session.userId = userId.toHexString()
  req.session.passwordVersion = passwordVersion
  req.session.expiresAt = Date.now() + SESSION_TTL_MS
  try {
    await sessionOperation(req, 'save')
  } catch (error) {
    // Prevent express-session from sending a cookie for a session whose save failed.
    await sessionOperation(req, 'destroy').catch(() => {})
    throw error
  }
}

function authRateLimit(limit, identifier) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    identifier,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => sendError(res, new ApiError(429, 'RATE_LIMITED', 'Too many attempts. Try again later.')),
  })
}

export function createAuthRouter({ database, config, loadSession, logger }) {
  const router = Router()
  const google = config.googleClientId ? createGoogleIdentity(database, config.googleClientId) : null
  const requireGoogle = (_req, _res, next) => {
    if (!google) throw new ApiError(404, 'GOOGLE_SIGN_IN_DISABLED', 'Google sign-in is unavailable.')
    next()
  }

  // Login and registration are rate-limited before loading sessions or parsing bodies.
  router.post('/register', authRateLimit(5, 'registration'), requireJson, readJson, loadSession, async (req, res) => {
    const { name, email, password } = credentials(req.body, true)
    const user = { _id: new ObjectId(), name, email, passwordHash: await hashPassword(password), createdAt: new Date() }
    try {
      await User.create(user)
    } catch (error) {
      if (error.code === 11000 && error.keyPattern?.email === 1) {
        throw new ApiError(409, 'EMAIL_IN_USE', 'An account with this email already exists.')
      }
      throw error
    }
    try {
      await startSession(req, user._id)
    } catch (error) {
      logFailure(logger, 'registration_session_failed', error)
      throw new ApiError(503, 'ACCOUNT_CREATED_LOGIN_REQUIRED', 'Your account was created. Sign in to continue.')
    }
    res.status(201).json({ user: profileUser(user) })
  })

  router.post('/login', authRateLimit(10, 'login'), requireJson, readJson, loadSession, async (req, res) => {
    const { email, password } = credentials(req.body, false)
    const user = await User.findOne({ email }).lean()
    if (!(await verifyPassword(password, user?.passwordHash))) {
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.')
    }
    await startSession(req, user._id, user.passwordVersion ?? 0)
    res.status(200).json({ user: profileUser(user) })
  })

  router.post('/google/challenge', requireGoogle, authRateLimit(30, 'google-challenge'), requireJson, readJson, loadSession, (req, res, next) => {
    requireAllowedFields(req.body, ['mode'])
    const { mode } = req.body
    if (mode !== 'signin' && mode !== 'link') throw new ApiError(400, 'VALIDATION_ERROR', 'Choose a Google sign-in or link attempt.')
    return mode === 'link' ? requireAuth(req, res, next) : next()
  }, async (req, res) => {
    if (!req.session.userId && !req.session.googleChallengeInitialized) {
      req.session.googleChallengeInitialized = true
      req.session.cookie.maxAge = googleChallengeTtlMs
      await sessionOperation(req, 'save')
    }
    const nonce = await google.challenge(req, req.body.mode)
    res.json({ nonce })
  })

  router.post('/google', requireGoogle, authRateLimit(10, 'google-sign-in'), requireJson, readJson, loadSession, async (req, res) => {
    requireAllowedFields(req.body, ['credential'])
    const { subject, email, name, authoritativeEmail } = await google.identify(req, 'signin', req.body.credential)
    let user = await User.findOne({ googleSubject: subject }).lean()
    if (!user) {
      const matchesEmail = await User.findOne({ email }).lean()
      if (matchesEmail && matchesEmail.googleSubject !== subject) throw googleLinkRequired()
      user = matchesEmail
    }
    if (!user) {
      if (!authoritativeEmail || email.length > 254 || email.indexOf('@') > 64 || !emailPattern.test(email)) {
        throw new ApiError(400, 'GOOGLE_EMAIL_UNSUPPORTED', 'To create an account with Google, use Gmail or Google Workspace. You can also register with a password and link Google in Profile settings.')
      }
      try {
        user = await User.create({
          name: validName(name) || email.split('@')[0],
          email,
          googleSubject: subject,
        })
      } catch (error) {
        if (error.code !== 11000) throw error
        // Parallel sign-ins for one subject share the account created by the first request.
        user = await User.findOne({ googleSubject: subject }).lean()
        if (!user) throw googleLinkRequired()
      }
    }
    await startSession(req, user._id, user.passwordVersion ?? 0)
    res.status(200).json({ user: profileUser(user) })
  })

  router.post('/me/google', requireGoogle, authRateLimit(10, 'google-link'), requireJson, readJson, loadSession, requireAuth, async (req, res) => {
    requireAllowedFields(req.body, ['credential', 'currentPassword'])
    const { credential, currentPassword } = req.body
    const { subject } = await google.identify(req, 'link', credential)
    const user = await User.findById(req.user.id).select({ passwordHash: 1, passwordVersion: 1, googleSubject: 1 }).lean()
    const version = req.session.passwordVersion ?? 0
    if (!user || (user.passwordVersion ?? 0) !== version) {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.')
    }
    if (!user.passwordHash || !validPassword(currentPassword) || !(await verifyPassword(currentPassword, user.passwordHash))) {
      throw new ApiError(400, 'INVALID_CURRENT_PASSWORD', 'The current password is incorrect.', {
        currentPassword: 'The current password is incorrect.',
      })
    }

    let linked
    try {
      linked = await User.findOneAndUpdate({
        _id: user._id,
        passwordHash: user.passwordHash,
        passwordVersion: version === 0 ? { $in: [0, null] } : version,
        $or: [{ googleSubject: null }, { googleSubject: subject }],
      }, { $set: { googleSubject: subject } }, { returnDocument: 'after' }).select(profileProjection).lean()
    } catch (error) {
      if (error.code !== 11000) throw error
      throw googleAccountConflict()
    }
    if (!linked) throw googleAccountConflict()
    res.json({ user: profileUser(linked) })
  })

  router.get('/me', loadSession, requireProfile, (req, res) => res.json({ user: req.user }))

  router.patch('/me', loadSession, requireAuth, requireJson, readJson, async (req, res) => {
    requireAllowedFields(req.body, ['name'])
    const name = validName(req.body.name)
    if (!name) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Check the submitted fields.', { name: invalidName })
    }

    const user = await User.findOneAndUpdate(
      { _id: new ObjectId(req.session.userId) },
      { $set: { name } },
      { returnDocument: 'after' },
    ).select(profileProjection).lean()
    if (!user) {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.')
    }
    res.json({ user: profileUser(user) })
  })

  router.patch('/me/photo', authRateLimit(20, 'profile-photo'), loadSession, requireAuth, requireJson, readPhotoJson, async (req, res) => {
    requireAllowedFields(req.body, ['photo'])
    const { photo } = req.body
    if (photo !== null && !isProfilePhoto(photo)) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Check the submitted fields.', {
        photo: 'Choose a valid profile photo up to 256 KB.',
      })
    }

    const user = await User.findByIdAndUpdate(
      req.user.id,
      photo === null ? { $unset: { photo: 1 } } : { $set: { photo } },
      { returnDocument: 'after' },
    ).select(profileProjection).lean()
    if (!user) {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.')
    }
    res.json({ user: profileUser(user) })
  })

  router.patch('/me/password', authRateLimit(10, 'password-change'), loadSession, requireAuth, requireJson, readJson, async (req, res) => {
    requireAllowedFields(req.body, ['currentPassword', 'newPassword'])
    const { currentPassword, newPassword } = req.body
    const fields = {}
    if (!validPassword(currentPassword)) fields.currentPassword = 'Enter your current password.'
    if (!validPassword(newPassword)) fields.newPassword = invalidPassword
    if (Object.keys(fields).length) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Check the submitted fields.', fields)
    }

    const user = await User.findById(req.user.id).select({ passwordHash: 1, passwordVersion: 1 }).lean()
    const passwordVersion = req.session.passwordVersion ?? 0
    if (!user || (user.passwordVersion ?? 0) !== passwordVersion) {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.')
    }
    if (!(await verifyPassword(currentPassword, user.passwordHash))) {
      throw new ApiError(400, 'INVALID_CURRENT_PASSWORD', 'The current password is incorrect.', {
        currentPassword: 'The current password is incorrect.',
      })
    }
    if (currentPassword === newPassword) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Check the submitted fields.', {
        newPassword: 'Choose a different password.',
      })
    }

    const passwordHash = await hashPassword(newPassword)
    const updated = await User.updateOne(
      { _id: user._id, passwordHash: user.passwordHash },
      { $set: { passwordHash }, $inc: { passwordVersion: 1 } },
    )
    if (!updated.modifiedCount) {
      throw new ApiError(409, 'PASSWORD_ALREADY_CHANGED', 'Your password was already changed. Sign in and try again.')
    }

    req.app.locals.realtime?.disconnectUser(req.user.id)
    try {
      await startSession(req, user._id, passwordVersion + 1)
    } catch (error) {
      logFailure(logger, 'password_change_session_failed', error)
      res.clearCookie(SESSION_COOKIE_NAME, config.cookie)
      throw new ApiError(401, 'PASSWORD_CHANGED_LOGIN_REQUIRED', 'Your password was changed. Sign in again to continue.')
    }
    res.sendStatus(204)
  })

  router.post('/logout', loadSession, async (req, res) => {
    if (req.session?.userId || req.session?.googleChallengeInitialized) await sessionOperation(req, 'destroy')
    res.clearCookie(SESSION_COOKIE_NAME, config.cookie)
    res.sendStatus(204)
  })

  return router
}
