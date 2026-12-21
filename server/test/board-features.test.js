import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, test } from 'node:test'
import { ObjectId } from 'mongodb'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { connectDatabase } from '../src/database.js'
import { registerRoutes } from '../src/routes.js'

const dbName = 'boards_test_' + randomBytes(12).toString('hex')
const config = loadConfig({
  NODE_ENV: 'test',
  MONGODB_URI: process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017',
  MONGODB_DB: dbName,
  SESSION_SECRET: randomBytes(32).toString('hex'),
  ALLOWED_ORIGINS: 'http://localhost:5173',
})
let database
let app

before(async () => {
  database = await connectDatabase(config)
  app = createApp({ config, database, logger: { error() {} }, registerRoutes })
})

after(async () => {
  if (!database) return
  try {
    assert.match(database.db.databaseName, /^boards_test_[a-f0-9]{24}$/)
    await database.db.dropDatabase()
  } finally {
    await database.close()
  }
})

async function newUser(name = 'Test User') {
  const email = randomBytes(8).toString('hex') + '@example.test'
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
    get: (path) => call('get', path),
    post: (path, body) => (body === undefined ? call('post', path) : call('post', path).send(body)),
    patch: (path, body) => call('patch', path).send(body),
    put: (path) => call('put', path),
    delete: (path) => call('delete', path),
  }
}

function errorCode(response, status, code) {
  assert.equal(response.status, status, JSON.stringify(response.body))
  assert.equal(response.body.error.code, code)
}

async function boardWithMember() {
  const owner = await newUser('Owner')
  const member = await newUser('Member')
  const { body: { board } } = await owner.post('/api/boards', { title: 'Team board' }).expect(201)
  const { body: { invitation } } = await owner.post(`/api/boards/${board.id}/invitations`, { email: member.email }).expect(201)
  await member.post(`/api/invitations/${invitation.id}/accept`).expect(200)
  return { owner, member, board }
}

async function statusId(user, boardId, name) {
  const { body } = await user.get(`/api/boards/${boardId}/statuses`).expect(200)
  return body.statuses.find((status) => status.name === name).id
}

async function actions(user, boardId) {
  const { body } = await user.get(`/api/boards/${boardId}/activity`).expect(200)
  return body.activities.map((activity) => activity.action)
}

test('starring is personal and puts the board first', async () => {
  const { owner, member, board } = await boardWithMember()
  const newer = (await member.post('/api/boards', { title: 'Newer' }).expect(201)).body.board
  assert.equal(newer.starred, false)

  await member.put(`/api/boards/${board.id}/star`).expect(204)
  await member.put(`/api/boards/${board.id}/star`).expect(204)
  const mine = (await member.get('/api/boards').expect(200)).body.boards
  assert.deepEqual(mine.map((b) => [b.id, b.starred]), [[board.id, true], [newer.id, false]])
  assert.equal((await member.get(`/api/boards/${board.id}`).expect(200)).body.board.starred, true)
  assert.equal((await owner.get(`/api/boards/${board.id}`).expect(200)).body.board.starred, false)

  await member.delete(`/api/boards/${board.id}/star`).expect(204)
  const after = (await member.get('/api/boards').expect(200)).body.boards
  assert.deepEqual(after.map((b) => b.id), [newer.id, board.id])
})

test('outsiders cannot star, archive or read the activity of a board', async () => {
  const owner = await newUser()
  const outsider = await newUser()
  const { body: { board } } = await owner.post('/api/boards', { title: 'Private' }).expect(201)
  errorCode(await outsider.put(`/api/boards/${board.id}/star`), 404, 'BOARD_NOT_FOUND')
  errorCode(await outsider.post(`/api/boards/${board.id}/archive`), 404, 'BOARD_NOT_FOUND')
  errorCode(await outsider.post(`/api/boards/${board.id}/restore`), 404, 'BOARD_NOT_FOUND')
  errorCode(await outsider.get(`/api/boards/${board.id}/activity`), 404, 'BOARD_NOT_FOUND')
})

test('only the owner archives and restores a board', async () => {
  const { owner, member, board } = await boardWithMember()
  errorCode(await member.post(`/api/boards/${board.id}/archive`), 403, 'OWNER_ONLY')

  const archived = await owner.post(`/api/boards/${board.id}/archive`).expect(200)
  assert.ok(archived.body.board.archivedAt)
  assert.deepEqual((await owner.get('/api/boards').expect(200)).body.boards, [])
  assert.deepEqual((await owner.get('/api/boards?archived=true').expect(200)).body.boards.map((b) => b.id), [board.id])
  assert.deepEqual((await owner.get('/api/boards/search?q=team').expect(200)).body.boards, [])
  errorCode(await owner.get('/api/boards?archived=maybe'), 400, 'VALIDATION_ERROR')

  errorCode(await member.post(`/api/boards/${board.id}/restore`), 403, 'OWNER_ONLY')
  const restored = await owner.post(`/api/boards/${board.id}/restore`).expect(200)
  assert.equal(restored.body.board.archivedAt, null)
  assert.deepEqual((await member.get('/api/boards').expect(200)).body.boards.map((b) => b.id), [board.id])
})

test('an archived board can be read but not changed', async () => {
  const { owner, member, board } = await boardWithMember()
  await owner.post(`/api/boards/${board.id}/archive`).expect(200)

  await member.get(`/api/boards/${board.id}`).expect(200)
  await member.get(`/api/boards/${board.id}/lists`).expect(200)
  await member.get(`/api/boards/${board.id}/cards/labels`).expect(200)
  errorCode(await owner.patch(`/api/boards/${board.id}`, { title: 'New' }), 409, 'BOARD_ARCHIVED')
  errorCode(await member.post(`/api/boards/${board.id}/lists`, { title: 'List' }), 409, 'BOARD_ARCHIVED')
  errorCode(await member.post(`/api/boards/${board.id}/cards`, { title: 'Card' }), 409, 'BOARD_ARCHIVED')
  errorCode(await member.post(`/api/boards/${board.id}/cards/labels`, { name: 'Label' }), 409, 'BOARD_ARCHIVED')
  errorCode(await owner.post(`/api/boards/${board.id}/invitations`, { email: 'x@example.test' }), 409, 'BOARD_ARCHIVED')

  await member.delete(`/api/boards/${board.id}/members/${member.user.id}`).expect(204)
  await owner.delete(`/api/boards/${board.id}`).expect(204)
})

test('search skips archived boards and their cards', async () => {
  const owner = await newUser()
  const { body: { board } } = await owner.post('/api/boards', { title: 'Launch', template: 'kanban' }).expect(201)
  const { body: { lists } } = await owner.get(`/api/boards/${board.id}/lists`).expect(200)
  await owner.post(`/api/boards/${board.id}/cards`, { title: 'Launch party', listId: lists[0].id }).expect(201)
  const found = (await owner.get('/api/boards/search?q=launch').expect(200)).body
  assert.deepEqual([found.boards.length, found.cards.length], [1, 1])

  await owner.post(`/api/boards/${board.id}/archive`).expect(200)
  assert.deepEqual((await owner.get('/api/boards/search?q=launch').expect(200)).body, { boards: [], cards: [] })
})

test('archiving twice at once is recorded once', async () => {
  const owner = await newUser()
  const { body: { board } } = await owner.post('/api/boards', { title: 'Twice' }).expect(201)
  const results = await Promise.all([
    owner.post(`/api/boards/${board.id}/archive`),
    owner.post(`/api/boards/${board.id}/archive`),
  ])
  assert.deepEqual(results.map((r) => r.status), [200, 200])
  assert.deepEqual(await actions(owner, board.id), ['board.archived', 'board.created'])
})

test('every template creates its lists in order', async () => {
  const owner = await newUser()
  const { body: { templates } } = await owner.get('/api/boards/templates').expect(200)
  assert.deepEqual(templates.map((t) => t.id), ['kanban', 'study', 'bugs'])
  for (const template of templates) {
    const { body: { board } } = await owner.post('/api/boards', { title: template.name, template: template.id }).expect(201)
    const { body: { lists } } = await owner.get(`/api/boards/${board.id}/lists`).expect(200)
    assert.deepEqual(lists.map((list) => list.title), template.lists)
    assert.ok(lists.every((list) => list.statusId))
  }
})

test('a board without a template starts empty and unknown templates are rejected', async () => {
  const owner = await newUser()
  const { body: { board } } = await owner.post('/api/boards', { title: 'Empty' }).expect(201)
  assert.deepEqual((await owner.get(`/api/boards/${board.id}/lists`).expect(200)).body.lists, [])
  errorCode(await owner.post('/api/boards', { title: 'Bad', template: 'nope' }), 400, 'VALIDATION_ERROR')
  errorCode(await owner.patch(`/api/boards/${board.id}`, { template: 'kanban' }), 400, 'VALIDATION_ERROR')
})

test('nothing is left behind when a template cannot be created', async () => {
  const owner = await newUser()
  const todo = await database.statuses.findOne({ key: 'todo' })
  await database.statuses.deleteOne({ _id: todo._id })
  try {
    assert.equal((await owner.post('/api/boards', { title: 'Broken', template: 'kanban' })).status, 500)
  } finally {
    await database.statuses.insertOne(todo)
  }
  assert.equal(await database.boards.countDocuments({ title: 'Broken' }), 0)
  assert.equal(await database.boardMembers.countDocuments({ userId: new ObjectId(owner.user.id) }), 0)
})

test('the activity log records what members do, newest first', async () => {
  const { owner, member, board } = await boardWithMember()
  const base = `/api/boards/${board.id}`
  await member.patch(base, { title: 'Renamed' }).expect(200)
  await member.patch(base, { title: 'Renamed' }).expect(200)
  await owner.patch(base, { background: 'green' }).expect(200)

  const todo = (await owner.post(base + '/lists', { title: 'Todo', statusId: await statusId(owner, board.id, 'To Do') }).expect(201)).body.list
  const done = (await owner.post(base + '/lists', { title: 'Done', statusId: await statusId(owner, board.id, 'Done') }).expect(201)).body.list
  await owner.patch(`${base}/lists/${todo.id}`, { title: 'Next' }).expect(200)
  const card = (await member.post(base + '/cards', { title: 'Report', listId: todo.id }).expect(201)).body.card
  await member.patch(`${base}/cards/${card.id}`, { listId: done.id }).expect(200)
  await member.patch(`${base}/cards/${card.id}`, { priority: 'high' }).expect(200)
  await member.post(`${base}/cards/${card.id}/comments`, { text: 'Secret text' }).expect(201)
  await member.delete(`${base}/cards/${card.id}`).expect(200)
  await owner.delete(`${base}/lists/${todo.id}`).expect(204)

  const { body } = await owner.get(base + '/activity').expect(200)
  assert.deepEqual(body.activities.map((a) => a.action), [
    'list.deleted', 'card.deleted', 'comment.added', 'card.moved', 'card.created', 'list.renamed',
    'list.created', 'list.created', 'board.background_changed', 'board.renamed',
    'member.joined', 'member.invited', 'board.created',
  ])
  const moved = body.activities.find((a) => a.action === 'card.moved')
  assert.deepEqual(moved.details, { title: 'Report', from: 'Next', to: 'Done' })
  assert.deepEqual(moved.actor, { id: member.user.id, name: 'Member' })
  assert.ok(!JSON.stringify(body).includes('Secret text'))
  assert.ok(!JSON.stringify(body).includes(member.email))
})

test('removing and leaving are recorded differently', async () => {
  const first = await boardWithMember()
  await first.owner.delete(`/api/boards/${first.board.id}/members/${first.member.user.id}`).expect(204)
  const { body } = await first.owner.get(`/api/boards/${first.board.id}/activity?limit=1`).expect(200)
  assert.equal(body.activities[0].action, 'member.removed')
  assert.deepEqual(body.activities[0].details, { name: 'Member' })
  errorCode(await first.member.get(`/api/boards/${first.board.id}/activity`), 404, 'BOARD_NOT_FOUND')

  const second = await boardWithMember()
  await second.member.delete(`/api/boards/${second.board.id}/members/${second.member.user.id}`).expect(204)
  assert.equal((await actions(second.owner, second.board.id))[0], 'member.left')
})

test('activity pages do not repeat or skip entries', async () => {
  const owner = await newUser()
  const { body: { board } } = await owner.post('/api/boards', { title: 'v0' }).expect(201)
  for (const title of ['v1', 'v2', 'v3']) await owner.patch(`/api/boards/${board.id}`, { title }).expect(200)

  const path = `/api/boards/${board.id}/activity?limit=2`
  const first = (await owner.get(path).expect(200)).body
  assert.deepEqual(first.activities.map((a) => a.details.to), ['v3', 'v2'])
  assert.equal(first.hasMore, true)
  const second = (await owner.get(`${path}&before=${first.activities[1].id}`).expect(200)).body
  assert.deepEqual(second.activities.map((a) => a.action), ['board.renamed', 'board.created'])
  assert.equal(second.hasMore, false)

  errorCode(await owner.get(`/api/boards/${board.id}/activity?limit=0`), 400, 'VALIDATION_ERROR')
  errorCode(await owner.get(`/api/boards/${board.id}/activity?before=abc`), 400, 'VALIDATION_ERROR')
})

test('deleting a board also deletes its activity and assistant data', async () => {
  const owner = await newUser()
  const { body: { board } } = await owner.post('/api/boards', { title: 'Gone', template: 'kanban' }).expect(201)
  const boardId = new ObjectId(board.id)
  await owner.post(`/api/boards/${board.id}/cards/labels`, { name: 'Cleanup' }).expect(201)
  await database.db.collection('chunks').insertOne({ boardId, cardId: new ObjectId(), sourceId: new ObjectId(), kind: 'card', text: 'x', embedding: [] })
  await owner.delete(`/api/boards/${board.id}`).expect(204)
  for (const name of ['activities', 'chunks', 'lists', 'boardMembers', 'labels']) {
    assert.equal(await database.db.collection(name).countDocuments({ boardId }), 0, name)
  }
})

test('card, comment and label errors use the API error envelope without mutating cards', async () => {
  const { owner, member, board } = await boardWithMember()
  const base = `/api/boards/${board.id}`
  const cardsPath = base + '/cards'
  const todo = (await owner.post(base + '/lists', { title: 'Todo', statusId: await statusId(owner, board.id, 'To Do') }).expect(201)).body.list
  const done = (await owner.post(base + '/lists', { title: 'Done', statusId: await statusId(owner, board.id, 'Done') }).expect(201)).body.list

  errorCode(await member.post(cardsPath, { title: 42, listId: todo.id }), 400, 'VALIDATION_ERROR')
  errorCode(await member.post(cardsPath, { title: 'Bad list', listId: 'invalid' }), 400, 'VALIDATION_ERROR')
  errorCode(await member.post(cardsPath, { title: 'Foreign list', listId: new ObjectId().toHexString() }), 404, 'LIST_NOT_FOUND')
  const created = await member.post(cardsPath, { title: 'Card', listId: todo.id }).expect(201)
  const card = created.body.card
  const cardPath = cardsPath + '/' + card.id

  for (const body of [
    {}, { rank: 'invalid' }, { type: 'invalid' }, { title: null },
    { statusId: 'invalid' }, { listId: { $ne: null } },
    { priority: 'invalid' }, { labelIds: 'invalid' }, { labelIds: ['invalid'] },
    { labelIds: [new ObjectId().toHexString()] },
  ]) {
    errorCode(await member.patch(cardPath, body), 400, 'VALIDATION_ERROR')
  }
  errorCode(await member.patch(cardsPath + '/invalid', { title: 'Bad card' }), 404, 'CARD_NOT_FOUND')
  errorCode(await member.delete(cardsPath + '/invalid'), 404, 'CARD_NOT_FOUND')
  await owner.patch(base + '/workflow', { workflowEnabled: true, transitions: [] }).expect(200)
  errorCode(await member.patch(cardPath, { listId: done.id }), 403, 'WORKFLOW_TRANSITION_NOT_ALLOWED')
  const unchanged = (await owner.get(cardsPath).expect(200)).body.cards[0]
  assert.equal(unchanged.title, card.title)
  assert.equal(unchanged.listId, card.listId)
  assert.equal(unchanged.rank, card.rank)
  assert.deepEqual(unchanged.labelIds, [])

  errorCode(await member.get(cardsPath + '/invalid/comments'), 404, 'CARD_NOT_FOUND')
  errorCode(await member.post(cardPath + '/comments', { text: 42 }), 400, 'VALIDATION_ERROR')
  errorCode(await member.post(cardPath + '/comments', { text: 'x'.repeat(2001) }), 400, 'VALIDATION_ERROR')
  errorCode(await member.delete(cardPath + '/comments/invalid'), 404, 'COMMENT_NOT_FOUND')
  const { body: { comment } } = await member.post(cardPath + '/comments', { text: 'A comment' }).expect(201)
  errorCode(await owner.delete(cardPath + '/comments/' + comment.id), 403, 'COMMENT_AUTHOR_ONLY')

  errorCode(await member.post(cardsPath + '/labels', { name: 42 }), 400, 'VALIDATION_ERROR')
  const { body: { label } } = await member.post(cardsPath + '/labels', { name: 'Priority' }).expect(201)
  const { body: { card: labelledCard } } = await member.patch(cardPath, { labelIds: [label.id, label.id.toUpperCase()], rank: 50 }).expect(200)
  assert.deepEqual(labelledCard.labelIds, [label.id])
  assert.equal(labelledCard.rank, 50)
})
