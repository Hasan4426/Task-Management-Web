import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { after, before, test } from 'node:test'
import request from 'supertest'
import { ObjectId } from 'mongodb'
import { io as connectSocket } from 'socket.io-client'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { connectDatabase } from '../src/database.js'
import { createRealtime } from '../src/realtime.js'
import { registerRoutes } from '../src/routes.js'

// Board search and real-time board updates, against a real HTTP server.

const ORIGIN = 'http://localhost:5173'
const dbName = 'boards_test_' + randomBytes(12).toString('hex')
const config = loadConfig({
  NODE_ENV: 'test',
  MONGODB_URI: process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017',
  MONGODB_DB: dbName,
  SESSION_SECRET: randomBytes(32).toString('hex'),
  ALLOWED_ORIGINS: ORIGIN,
})
let database
let app
let server
let baseUrl
const sockets = []

before(async () => {
  database = await connectDatabase(config)
  app = createApp({ config, database, logger: { error() {} }, registerRoutes })
  server = createServer(app)
  app.locals.realtime = createRealtime({ server, config, loadSession: app.locals.loadSession })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  for (const socket of sockets) socket.disconnect()
  app?.locals.realtime?.disconnectAll()
  if (server) await new Promise((resolve) => server.close(resolve))
  if (!database) return
  try {
    assert.match(database.db.databaseName, /^boards_test_[a-f0-9]{24}$/)
    await database.db.dropDatabase()
  } finally {
    await database.close()
  }
})

async function newUser(name) {
  const email = randomBytes(8).toString('hex') + '@example.test'
  // A fresh app per registration, so the sign-up rate limit is not hit (same as boards.test.js).
  const registrationApp = createApp({ config, database, logger: { error() {} } })
  const response = await request(registrationApp).post('/api/auth/register')
    .set('X-Requested-With', 'XMLHttpRequest')
    .send({ name, email, password: 'a long enough test password' })
    .expect(201)
  const cookie = response.headers['set-cookie'].find((c) => c.startsWith('sid=')).split(';')[0]
  const call = (method, path) => {
    const r = request(app)[method](path).set('Cookie', cookie)
    return method === 'get' ? r : r.set('X-Requested-With', 'XMLHttpRequest')
  }
  return {
    user: response.body.user,
    email,
    cookie,
    get: (path) => call('get', path),
    post: (path, body) => (body === undefined ? call('post', path) : call('post', path).send(body)),
    patch: (path, body) => call('patch', path).send(body),
    delete: (path) => call('delete', path),
  }
}

async function boardWithMember() {
  const owner = await newUser('Owner')
  const member = await newUser('Member')
  const { body: { board } } = await owner.post('/api/boards', { title: 'Team board' }).expect(201)
  const { body: { invitation } } = await owner.post(`/api/boards/${board.id}/invitations`, { email: member.email }).expect(201)
  await member.post(`/api/invitations/${invitation.id}/accept`).expect(200)
  return { owner, member, board }
}

// Open a socket as this user and wait until it is connected (or refused).
function connect(cookie, origin = ORIGIN) {
  const socket = connectSocket(baseUrl, {
    transports: ['websocket'],
    extraHeaders: { cookie, origin },
    reconnection: false,
    forceNew: true,
  })
  sockets.push(socket)
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket))
    socket.once('connect_error', reject)
  })
}

const join = (socket, boardId) => socket.timeout(2000).emitWithAck('board:join', boardId)

function nextEvent(socket, event, ms = 2000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no "${event}" event`)), ms)
    socket.once(event, (payload) => { clearTimeout(timer); resolve(payload) })
  })
}

function noEvent(socket, event, ms = 300) {
  return new Promise((resolve, reject) => {
    const onEvent = () => reject(new Error(`unexpected "${event}" event`))
    socket.once(event, onEvent)
    setTimeout(() => { socket.off(event, onEvent); resolve() }, ms)
  })
}

// ---------- Board search ----------

test('search finds only my boards, by part of the title, ignoring case', async () => {
  const me = await newUser('Searcher')
  const stranger = await newUser('Stranger')
  await me.post('/api/boards', { title: 'Marketing Plan' }).expect(201)
  await me.post('/api/boards', { title: 'Holiday trip' }).expect(201)
  await stranger.post('/api/boards', { title: 'Secret marketing board' }).expect(201)

  const { body } = await me.get('/api/boards/search?q=market').expect(200)
  assert.deepEqual(body.boards.map((b) => b.title), ['Marketing Plan'])
  assert.equal(body.boards[0].role, 'owner')
})

test('search includes boards shared with me', async () => {
  const { member } = await boardWithMember()
  const { body } = await member.get('/api/boards/search?q=team').expect(200)
  assert.deepEqual(body.boards.map((b) => [b.title, b.role]), [['Team board', 'member']])
})

test('search treats special characters as plain text', async () => {
  const me = await newUser('Regex')
  await me.post('/api/boards', { title: 'Q1 (draft)' }).expect(201)
  await me.post('/api/boards', { title: 'Release 1x0' }).expect(201)
  assert.equal((await me.get('/api/boards/search?q=' + encodeURIComponent('(draft)')).expect(200)).body.boards.length, 1)
  assert.equal((await me.get('/api/boards/search?q=1.0').expect(200)).body.boards.length, 0)
})

test('search rejects an empty or too long query, and needs sign-in', async () => {
  const me = await newUser('Validator')
  assert.equal((await me.get('/api/boards/search?q=%20%20').expect(400)).body.error.code, 'VALIDATION_ERROR')
  assert.equal((await me.get('/api/boards/search').expect(400)).body.error.code, 'VALIDATION_ERROR')
  await me.get('/api/boards/search?q=' + 'a'.repeat(101)).expect(400)
  assert.equal((await request(app).get('/api/boards/search?q=a').expect(401)).body.error.code, 'UNAUTHENTICATED')
})

test('search finds cards on my boards, with their board and list, but not cards on other boards', async () => {
  const { owner, member, board } = await boardWithMember()
  const stranger = await newUser('Stranger')
  const todo = await database.statuses.findOne({ key: 'todo' })
  const { body: { list } } = await owner.post(`/api/boards/${board.id}/lists`, { title: 'Doing', statusId: todo._id.toHexString() }).expect(201)
  await owner.post(`/api/boards/${board.id}/cards`, { title: 'Quarterly Budget review', listId: list.id }).expect(201)

  const { body } = await member.get('/api/boards/search?q=budget').expect(200)
  assert.equal(body.cards.length, 1)
  const [card] = body.cards
  assert.equal(card.title, 'Quarterly Budget review')
  assert.equal(card.listTitle, 'Doing')
  assert.deepEqual([card.board.id, card.board.title, card.board.role], [board.id, 'Team board', 'member'])

  // Someone who is not on the board finds nothing.
  assert.deepEqual((await stranger.get('/api/boards/search?q=budget').expect(200)).body.cards, [])
})

// ---------- Real-time ----------

test('socket connection requires a valid session and an allowed origin', async () => {
  await assert.rejects(connect('sid=not-a-real-session'))
  const me = await newUser('Origin')
  await assert.rejects(connect(me.cookie, 'http://evil.example'))
  await connect(me.cookie)
})

test('changing a password disconnects older sockets and rejects their sessions', async () => {
  const me = await newUser('Password change')
  const currentPassword = 'a long enough test password'
  const olderSocket = await connect(me.cookie)
  const disconnected = nextEvent(olderSocket, 'disconnect')
  const response = await me.patch('/api/auth/me/password', { currentPassword, newPassword: 'a new test password' }).expect(204)
  await disconnected
  await assert.rejects(connect(me.cookie), /UNAUTHENTICATED/)
  const newCookie = response.headers['set-cookie'].find(cookie => cookie.startsWith('sid=')).split(';')[0]
  await connect(newCookie)
})

test('only board members can watch a board', async () => {
  const { owner, board } = await boardWithMember()
  const stranger = await newUser('Stranger')
  assert.deepEqual(await join(await connect(owner.cookie), board.id), { ok: true })
  assert.deepEqual(await join(await connect(stranger.cookie), board.id), { ok: false })
  assert.deepEqual(await join(await connect(stranger.cookie), 'not-an-id'), { ok: false })
})

test('renaming a board reaches other members live, but not outsiders', async () => {
  const { owner, member, board } = await boardWithMember()
  const memberSocket = await connect(member.cookie)
  await join(memberSocket, board.id)
  const strangerSocket = await connect((await newUser('Stranger')).cookie)
  await join(strangerSocket, board.id)

  const received = nextEvent(memberSocket, 'board:updated')
  const ignored = noEvent(strangerSocket, 'board:updated')
  await owner.patch(`/api/boards/${board.id}`, { title: 'Renamed live' }).expect(200)

  const { board: changed } = await received
  assert.equal(changed.title, 'Renamed live')
  assert.equal(changed.role, undefined) // each viewer keeps their own role
  await ignored
})

test('creating a label sends its metadata to other members of the board only', async () => {
  const { owner, member, board } = await boardWithMember()
  const memberSocket = await connect(member.cookie)
  assert.deepEqual(await join(memberSocket, board.id), { ok: true })
  const strangerSocket = await connect((await newUser('Stranger')).cookie)
  assert.deepEqual(await join(strangerSocket, board.id), { ok: false })

  const path = `/api/boards/${board.id}/cards/labels`
  const received = nextEvent(memberSocket, 'label:created')
  const ignored = noEvent(strangerSocket, 'label:created')
  const { body } = await owner.post(path, { name: 'Live label' }).expect(201)

  assert.deepEqual(await received, body)
  assert.equal(body.label.name, 'Live label')
  assert.match(body.label.id, /^[a-f0-9]{24}$/)
  assert.match(body.label.color, /^#[a-f0-9]{6}$/i)
  assert.deepEqual((await member.get(path).expect(200)).body.labels, [body.label])
  await ignored
})

test('accepting an invitation updates the member list and the invitee dashboard live', async () => {
  const owner = await newUser('Owner')
  const invitee = await newUser('Invitee')
  const { body: { board } } = await owner.post('/api/boards', { title: 'Live board' }).expect(201)
  const ownerSocket = await connect(owner.cookie)
  await join(ownerSocket, board.id)
  const inviteeSocket = await connect(invitee.cookie)

  const invited = nextEvent(inviteeSocket, 'invitations:changed')
  const { body: { invitation } } = await owner.post(`/api/boards/${board.id}/invitations`, { email: invitee.email }).expect(201)
  await invited

  const joined = nextEvent(ownerSocket, 'members:changed')
  await invitee.post(`/api/invitations/${invitation.id}/accept`).expect(200)
  assert.deepEqual(await joined, { boardId: board.id })
})

test('a removed member is kicked out of the board live', async () => {
  const { owner, member, board } = await boardWithMember()
  const memberSocket = await connect(member.cookie)
  await join(memberSocket, board.id)

  const revoked = nextEvent(memberSocket, 'board:access-revoked')
  await owner.delete(`/api/boards/${board.id}/members/${member.user.id}`).expect(204)
  assert.deepEqual(await revoked, { boardId: board.id })

  // After removal they no longer receive this board's events.
  const ignored = noEvent(memberSocket, 'board:updated')
  await owner.patch(`/api/boards/${board.id}`, { title: 'After removal' }).expect(200)
  await ignored
})

test('deleting a board tells members viewing it', async () => {
  const { owner, member, board } = await boardWithMember()
  const memberSocket = await connect(member.cookie)
  await join(memberSocket, board.id)

  const deleted = nextEvent(memberSocket, 'board:deleted')
  await owner.delete(`/api/boards/${board.id}`).expect(204)
  assert.deepEqual(await deleted, { boardId: board.id })
})

// ---------- Resend invitation ----------

test('resending gives a pending invitation 7 more days and tells the invited person', async () => {
  const owner = await newUser('Owner')
  const invitee = await newUser('Invitee')
  const { body: { board } } = await owner.post('/api/boards', { title: 'Resend board' }).expect(201)
  const { body: { invitation } } = await owner.post(`/api/boards/${board.id}/invitations`, { email: invitee.email }).expect(201)

  // Pretend the invitation is about to expire (1 day left).
  const soon = new Date(Date.now() + 24 * 60 * 60 * 1000)
  await database.db.collection('boardInvitations').updateOne({ _id: new ObjectId(invitation.id) }, { $set: { expiresAt: soon } })

  const inviteeSocket = await connect(invitee.cookie)
  const told = nextEvent(inviteeSocket, 'invitations:changed')
  const { body } = await owner.post(`/api/boards/${board.id}/invitations/${invitation.id}/resend`).expect(200)
  await told

  const daysLeft = (new Date(body.invitation.expiresAt) - Date.now()) / (24 * 60 * 60 * 1000)
  assert.ok(daysLeft > 6.9 && daysLeft <= 7, `expected about 7 days, got ${daysLeft}`)
  assert.equal(body.invitation.status, 'pending')
})

test('only the owner can resend, and only pending invitations of that board', async () => {
  const { owner, member, board } = await boardWithMember()
  const outsider = await newUser('Outsider')
  const { body: { invitation } } = await owner.post(`/api/boards/${board.id}/invitations`, { email: outsider.email }).expect(201)
  const resend = `/api/boards/${board.id}/invitations/${invitation.id}/resend`

  assert.equal((await member.post(resend).expect(403)).body.error.code, 'OWNER_ONLY')
  assert.equal((await outsider.post(resend).expect(404)).body.error.code, 'BOARD_NOT_FOUND')

  // Another board's owner can't resend it through their own board.
  const { body: { board: other } } = await outsider.post('/api/boards', { title: 'Other' }).expect(201)
  await outsider.post(`/api/boards/${other.id}/invitations/${invitation.id}/resend`).expect(404)

  // Once answered it is no longer pending.
  await outsider.post(`/api/invitations/${invitation.id}/decline`).expect(204)
  assert.equal((await owner.post(resend).expect(404)).body.error.code, 'INVITATION_NOT_FOUND')
  await owner.post(`/api/boards/${board.id}/invitations/not-an-id/resend`).expect(404)
})

test('removing a member also takes them off the cards they were assigned to, live', async () => {
  const { owner, member, board } = await boardWithMember()
  // A list needs a status: use the built-in "To Do".
  const todo = await database.statuses.findOne({ key: 'todo' })
  const { body: { list } } = await owner.post(`/api/boards/${board.id}/lists`, { title: 'Doing', statusId: todo._id.toHexString() }).expect(201)
  const { body: { card } } = await owner.post(`/api/boards/${board.id}/cards`, {
    title: 'Write the report', listId: list.id, assigneeId: [member.user.id, owner.user.id],
  }).expect(201)
  assert.deepEqual([...card.assigneeId].sort(), [member.user.id, owner.user.id].sort())

  // The owner has the board open: the card should update without a reload.
  const ownerSocket = await connect(owner.cookie)
  await join(ownerSocket, board.id)
  const updated = nextEvent(ownerSocket, 'card:updated')

  await owner.delete(`/api/boards/${board.id}/members/${member.user.id}`).expect(204)

  const { card: live } = await updated
  assert.equal(live.id, card.id)
  assert.deepEqual(live.assigneeId, [owner.user.id])

  const { body: { cards } } = await owner.get(`/api/boards/${board.id}/cards`).expect(200)
  assert.deepEqual(cards.find((c) => c.id === card.id).assigneeId, [owner.user.id])
})
