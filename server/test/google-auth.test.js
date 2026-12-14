import assert from 'node:assert/strict'
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import { after, before, test } from 'node:test'
import { OAuth2Client } from 'google-auth-library'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { connectDatabase } from '../src/database.js'

const dbName = 'google_auth_test_' + randomBytes(10).toString('hex')
const clientId = 'test-web.apps.googleusercontent.com'
const password = 'Solid Password'
const config = loadConfig({
  NODE_ENV: 'test',
  MONGODB_DB: dbName,
  MONGODB_URI: process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017',
  SESSION_SECRET: randomBytes(32).toString('hex'),
  GOOGLE_CLIENT_ID: clientId,
})
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
let database

before(async () => { database = await connectDatabase(config) })
after(async () => {
  if (!database) return
  try {
    assert.equal(database.db.databaseName, dbName)
    assert.match(dbName, /^google_auth_test_[a-f0-9]{20}$/)
    await database.db.dropDatabase()
  } finally {
    await database.close()
  }
})

function testApp(testContext) {
  // The real verifier checks locally signed JWTs using this test-only public key.
  testContext.mock.method(OAuth2Client.prototype, 'getFederatedSignonCertsAsync', async () => ({
    certs: { test: publicKey.export({ type: 'spki', format: 'pem' }) },
    format: 'PEM',
  }))
  return createApp({ config, database, logger: { error() {} } })
}

function token(nonce, identity, overrides = {}) {
  const timestamp = Math.floor(Date.now() / 1000)
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  const header = encode({ alg: 'RS256', kid: 'test' })
  const payload = encode({
    iss: 'https://accounts.google.com',
    aud: clientId,
    iat: timestamp - 1,
    exp: timestamp + 600,
    nonce,
    sub: identity.subject,
    email: identity.email,
    email_verified: true,
    name: 'Google Tester',
    ...overrides,
  })
  const input = `${header}.${payload}`
  return `${input}.${sign('sha256', Buffer.from(input), privateKey).toString('base64url')}`
}

function identity(domain = 'gmail.com') {
  const subject = randomBytes(10).toString('hex')
  return { subject, email: `${subject}@${domain}` }
}

function post(agent, path, body) {
  return agent.post(`/api/auth/${path}`).set('X-Requested-With', 'XMLHttpRequest').send(body)
}

async function credential(agent, account, mode = 'signin', overrides) {
  const challenge = await post(agent, 'google/challenge', { mode }).expect(200)
  assert.match(challenge.body.nonce, /^[a-zA-Z0-9_-]{43}$/)
  return token(challenge.body.nonce, account, overrides)
}

async function register(agent, email) {
  const response = await post(agent, 'register', { email, password, name: 'App Tester' }).expect(201)
  return response.body.user
}

test('Google sign-in is disabled without a client ID and requires the mutation header when enabled', async () => {
  const disabled = createApp({ config: { ...config, googleClientId: '' }, database })
  const response = await post(request(disabled), 'google/challenge', { mode: 'signin' }).expect(404)
  assert.equal(response.body.error.code, 'GOOGLE_SIGN_IN_DISABLED')

  const enabled = createApp({ config, database })
  const csrf = await request(enabled).post('/api/auth/google/challenge').send({ mode: 'signin' }).expect(403)
  assert.equal(csrf.body.error.code, 'CSRF_REQUIRED')
  await post(request(enabled), 'google/challenge', { mode: 'link' }).expect(401)
})

test('the hosted Google sign-in page sends the site origin on cross-origin requests', async () => {
  const hosted = createApp({ config: { ...config, serveClient: true }, database })
  const apiOnly = createApp({ config, database })
  await request(hosted).get('/api/health').expect('Referrer-Policy', 'strict-origin-when-cross-origin')
  await request(apiOnly).get('/api/health').expect('Referrer-Policy', 'no-referrer')
})

test('Google-only registration starts a local session and later sign-ins use the stable subject', async (t) => {
  const app = testApp(t)
  const browser = request.agent(app)
  const account = identity()
  const first = await post(browser, 'google', { credential: await credential(browser, account) }).expect(200)
  assert.deepEqual(Object.keys(first.body.user).sort(), ['createdAt', 'email', 'googleLinked', 'hasPassword', 'id', 'name'])
  assert.equal(first.body.user.name, 'Google Tester')
  assert.equal(first.body.user.email, account.email)
  assert.equal(first.body.user.googleLinked, true)
  assert.equal(first.body.user.hasPassword, false)
  assert.match(first.headers['set-cookie'][0], /HttpOnly/i)
  assert.deepEqual((await browser.get('/api/auth/me').expect(200)).body, first.body)

  await post(browser, 'logout', {}).expect(204)
  const changedAddress = { ...account, email: identity().email }
  const returning = await post(browser, 'google', { credential: await credential(browser, changedAddress) }).expect(200)
  assert.deepEqual(returning.body, first.body)
})

test('Google token verification checks signature claims and nonce session, mode, expiration and one-time use', async (t) => {
  const app = testApp(t)
  const browser = request.agent(app)
  const stranger = request.agent(app)
  const account = identity()
  const { body: { nonce } } = await post(browser, 'google/challenge', { mode: 'signin' }).expect(200)
  const valid = token(nonce, account)
  const firstPart = valid.slice(0, valid.lastIndexOf('.') + 1)
  const invalidTokens = [
    token(nonce, account, { aud: 'different.apps.googleusercontent.com' }),
    token(nonce, account, { iss: 'https://example.test' }),
    token(nonce, account, { exp: Math.floor(Date.now() / 1000) - 10, iat: Math.floor(Date.now() / 1000) - 20 }),
    token(nonce, account, { email_verified: false }),
    token(nonce, account, { sub: '' }),
    firstPart + 'invalid-signature',
  ]
  for (const credential of invalidTokens) {
    const response = await post(request.agent(app), 'google', { credential }).expect(400)
    assert.equal(response.body.error.code, 'INVALID_GOOGLE_CREDENTIAL')
  }
  const foreign = await post(stranger, 'google', { credential: valid }).expect(400)
  assert.equal(foreign.body.error.code, 'INVALID_GOOGLE_CHALLENGE')

  const signedIn = request.agent(app)
  await register(signedIn, identity().email)
  const wrongMode = await post(signedIn, 'google', { credential: await credential(signedIn, identity(), 'link') }).expect(400)
  assert.equal(wrongMode.body.error.code, 'INVALID_GOOGLE_CHALLENGE')

  // Both concurrent requests see the same browser session and token.
  const race = await Promise.all([
    post(browser, 'google', { credential: valid }),
    post(browser, 'google', { credential: valid }),
  ])
  assert.deepEqual(race.map(result => result.status).sort(), [200, 400])
  assert.equal(race.find(result => result.status === 400).body.error.code, 'INVALID_GOOGLE_CHALLENGE')

  const expiredBrowser = request.agent(createApp({ config, database }))
  const expired = await post(expiredBrowser, 'google/challenge', { mode: 'signin' }).expect(200)
  await database.db.collection('googleSignInChallenges').updateOne(
    { _id: expired.body.nonce }, { $set: { expiresAt: new Date(Date.now() - 1000) } },
  )
  const expiredResult = await post(expiredBrowser, 'google', { credential: token(expired.body.nonce, identity()) }).expect(400)
  assert.equal(expiredResult.body.error.code, 'INVALID_GOOGLE_CHALLENGE')
})

test('existing email cannot sign in until the current password authorizes a link to the existing account', async (t) => {
  const app = testApp(t)
  const existingBrowser = request.agent(app)
  const googleBrowser = request.agent(app)
  const account = identity()
  const local = await register(existingBrowser, account.email)
  const collision = await post(googleBrowser, 'google', { credential: await credential(googleBrowser, account) }).expect(409)
  assert.equal(collision.body.error.code, 'GOOGLE_LINK_REQUIRED')
  await googleBrowser.get('/api/auth/me').expect(401)

  const otherGoogleEmail = { ...account, email: identity().email }
  const wrongPassword = await post(existingBrowser, 'me/google', {
    credential: await credential(existingBrowser, otherGoogleEmail, 'link'), currentPassword: 'Wrong Password',
  }).expect(400)
  assert.equal(wrongPassword.body.error.code, 'INVALID_CURRENT_PASSWORD')

  const linked = await post(existingBrowser, 'me/google', {
    credential: await credential(existingBrowser, otherGoogleEmail, 'link'), currentPassword: password,
  }).expect(200)
  assert.deepEqual(linked.body.user, { ...local, googleLinked: true })
  const returning = await post(googleBrowser, 'google', { credential: await credential(googleBrowser, otherGoogleEmail) }).expect(200)
  assert.deepEqual(returning.body, linked.body)

  const otherLocal = request.agent(app)
  await register(otherLocal, identity().email)
  const duplicate = await post(otherLocal, 'me/google', {
    credential: await credential(otherLocal, otherGoogleEmail, 'link'), currentPassword: password,
  }).expect(409)
  assert.equal(duplicate.body.error.code, 'GOOGLE_ACCOUNT_CONFLICT')
})

test('verified third-party Google email requires a local account before linking', async (t) => {
  const app = testApp(t)
  const browser = request.agent(app)
  const account = identity('example.test')
  const unsupported = await post(browser, 'google', { credential: await credential(browser, account) }).expect(400)
  assert.equal(unsupported.body.error.code, 'GOOGLE_EMAIL_UNSUPPORTED')
  assert.equal(await database.users.countDocuments({ email: account.email }), 0)
})
