import { createHash, randomBytes } from 'node:crypto'
import { OAuth2Client } from 'google-auth-library'
import { ApiError } from '../../errors.js'

export const googleChallengeTtlMs = 10 * 60 * 1000
const noncePattern = /^[a-zA-Z0-9_-]{43}$/
const tokenPattern = /^[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/

function challengeBinding(req, mode) {
  return {
    session: createHash('sha256').update(req.sessionID).digest('base64url'),
    mode,
    userId: mode === 'link' ? req.user.id : null,
    passwordVersion: mode === 'link' ? req.session.passwordVersion ?? 0 : null,
  }
}

export function createGoogleIdentity(database, clientId) {
  const verifier = new OAuth2Client({ transporterOptions: { timeout: 5000 } })
  const challenges = database.db.collection('googleSignInChallenges')

  return {
    async challenge(req, mode) {
      const nonce = randomBytes(32).toString('base64url')
      await challenges.insertOne({
        _id: nonce,
        ...challengeBinding(req, mode),
        expiresAt: new Date(Date.now() + googleChallengeTtlMs),
      })
      return nonce
    },

    async identify(req, mode, credential) {
      const invalidCredential = () => new ApiError(400, 'INVALID_GOOGLE_CREDENTIAL', 'Google sign-in could not be verified. Try again.')
      if (typeof credential !== 'string' || !tokenPattern.test(credential)) throw invalidCredential()

      let claims
      try {
        const ticket = await verifier.verifyIdToken({ idToken: credential, audience: clientId })
        claims = ticket.getPayload()
      } catch {
        // Provider errors can contain the full JWT. Return a generic error without logging it.
        throw invalidCredential()
      }
      if (!claims || typeof claims.sub !== 'string' || !/^[\u0021-\u007e]{1,255}$/.test(claims.sub)
          || claims.email_verified !== true || typeof claims.email !== 'string'
          || (claims.azp !== undefined && claims.azp !== clientId)
          || !Number.isSafeInteger(claims.iat) || !Number.isSafeInteger(claims.exp)
          || claims.iat >= claims.exp || claims.exp * 1000 <= Date.now()) {
        throw invalidCredential()
      }

      const consumed = typeof claims.nonce === 'string' && noncePattern.test(claims.nonce)
        && await challenges.findOneAndDelete({
          _id: claims.nonce,
          ...challengeBinding(req, mode),
          expiresAt: { $gt: new Date() },
        })
      if (!consumed) {
        throw new ApiError(400, 'INVALID_GOOGLE_CHALLENGE', 'This Google sign-in attempt expired or was already used. Try again.')
      }

      const email = claims.email.trim().toLowerCase()
      const authoritativeEmail = email.endsWith('@gmail.com') || (typeof claims.hd === 'string' && Boolean(claims.hd.trim()))
      return { subject: claims.sub, email, name: claims.name, authoritativeEmail }
    },
  }
}
