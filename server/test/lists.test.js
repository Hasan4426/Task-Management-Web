import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, test } from 'node:test'
import { ObjectId } from 'mongodb'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { connectDatabase } from '../src/database.js'
import { registerRoutes } from '../src/routes.js'
import { MAX_LISTS_PER_BOARD } from '../src/features/lists/lists.shared.js'
import { resolveScope } from '../src/rag/scope.js'
import { SYSTEM_PROMPT } from '../src/rag/prompt.js'

const dbName = 'lists_test_' + randomBytes(12).toString('hex')
const config = loadConfig({
  NODE_ENV: 'test',
  MONGODB_URI: process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017',
  MONGODB_DB: dbName,
  SESSION_SECRET: randomBytes(32).toString('hex'),
  ALLOWED_ORIGINS: 'http://localhost:5173',
})
let database
let app
let statusIds

before(async () => {
  database = await connectDatabase(config)
  app = createApp({ config, database, logger: { error() {} }, registerRoutes })
  const statuses = await database.statuses.find({ scope: 'system' }).toArray()
  statusIds = Object.fromEntries(statuses.map(({ key, _id }) => [key, _id.toHexString()]))
})

after(async () => {
  if (!database) return
  try {
    assert.match(database.db.databaseName, /^lists_test_[a-f0-9]{24}$/)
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
    delete: (path) => call('delete', path),
  }
}

function errorCode(response, status, code) {
  assert.equal(response.status, status, JSON.stringify(response.body))
  assert.equal(response.body.error.code, code)
}

async function newBoard(owner, title = 'Team board') {
  return (await owner.post('/api/boards', { title }).expect(201)).body.board
}

async function newList(user, board, title, statusKey = 'todo') {
  return (await user.post(`/api/boards/${board.id}/lists`, { title, statusId: statusIds[statusKey] }).expect(201)).body.list
}

// Cards belong to another feature; tests insert the minimum shape this feature relies on.
const cardsCollection = () => database.db.collection('cards')
async function insertCards(board, list, count) {
  const docs = Array.from({ length: count }, () => ({
    _id: new ObjectId(), boardId: new ObjectId(board.id), listId: new ObjectId(list.id), statusId: new ObjectId(list.statusId),
  }))
  await cardsCollection().insertMany(docs)
  return docs.map((doc) => doc._id)
}
const cardListIds = async (ids) => (await cardsCollection().find({ _id: { $in: ids } }).toArray())
  .map((card) => card.listId.toHexString())

test('requires sign-in', async () => {
  const id = new ObjectId().toHexString()
  errorCode(await request(app).get(`/api/boards/${id}/lists`), 401, 'UNAUTHENTICATED')
})

test('creates lists at the end of the board and retrieves them in order', async () => {
  const owner = await newUser()
  const board = await newBoard(owner)
  const other = await newBoard(owner, 'Other board')

  const first = await newList(owner, board, '  To Do  ')
  assert.equal(first.title, 'To Do')
  assert.equal(first.boardId, board.id)
  assert.equal(first.statusId, statusIds.todo)
  assert.equal(first.position, 0)
  await newList(owner, board, 'Doing', 'inprogress')
  await newList(owner, board, 'Done', 'done')
  await newList(owner, other, 'Elsewhere')

  const listed = await owner.get(`/api/boards/${board.id}/lists`).expect(200)
  assert.deepEqual(listed.body.lists.map((l) => [l.title, l.position]), [['To Do', 0], ['Doing', 1], ['Done', 2]])
  assert.deepEqual((await owner.get(`/api/boards/${other.id}/lists`).expect(200)).body.lists.map((l) => l.title), ['Elsewhere'])
})

test('a new board has no lists', async () => {
  const owner = await newUser()
  const board = await newBoard(owner)
  assert.deepEqual((await owner.get(`/api/boards/${board.id}/lists`).expect(200)).body.lists, [])
})

test('validates list input', async () => {
  const owner = await newUser()
  const board = await newBoard(owner)
  const path = `/api/boards/${board.id}/lists`
  const list = await newList(owner, board, 'Valid')

  for (const body of [{}, { title: '' }, { title: '   ' }, { title: 42 }, { title: 'x'.repeat(101) }]) {
    const response = await owner.post(path, { ...body, statusId: statusIds.done })
    errorCode(response, 400, 'VALIDATION_ERROR')
    assert.ok(response.body.error.fields.title)
    errorCode(await owner.patch(`${path}/${list.id}`, body), 400, 'VALIDATION_ERROR')
  }
  errorCode(await owner.post(path, { title: 'ok', statusId: statusIds.done, position: 5 }), 400, 'VALIDATION_ERROR')
  errorCode(await owner.patch(`${path}/${list.id}`, { title: 'ok', boardId: board.id }), 400, 'VALIDATION_ERROR')
  const missingStatus = await owner.post(path, { title: 'No status' })
  errorCode(missingStatus, 400, 'VALIDATION_ERROR')
  assert.ok(missingStatus.body.error.fields.statusId)
  errorCode(await owner.post(path, { title: 'Unknown status', statusId: new ObjectId().toHexString() }), 400, 'INVALID_STATUS')
  errorCode(await owner.post(path, { title: 'Duplicate status', statusId: list.statusId }), 409, 'STATUS_ALREADY_ASSIGNED')
  await newList(owner, board, 'x'.repeat(100), 'done')
})

test('a board holds a limited number of lists', async () => {
  const owner = await newUser()
  const board = await newBoard(owner)
  const now = new Date()
  await database.lists.insertMany(Array.from({ length: MAX_LISTS_PER_BOARD }, (_, position) => ({
    _id: new ObjectId(), boardId: new ObjectId(board.id), title: `L${position}`, position, createdAt: now, updatedAt: now,
  })))
  errorCode(await owner.post(`/api/boards/${board.id}/lists`, { title: 'One too many', statusId: statusIds.todo }), 409, 'LIST_LIMIT_REACHED')
})

test('outsiders cannot see or change lists; members can', async () => {
  const owner = await newUser('Owner')
  const member = await newUser('Member')
  const outsider = await newUser('Outsider')
  const board = await newBoard(owner)
  const list = await newList(owner, board, 'Private')
  const spare = await newList(owner, board, 'Spare', 'inprogress')
  const path = `/api/boards/${board.id}/lists`

  errorCode(await outsider.get(path), 404, 'BOARD_NOT_FOUND')
  errorCode(await outsider.post(path, { title: 'Hacked', statusId: statusIds.done }), 404, 'BOARD_NOT_FOUND')
  errorCode(await outsider.patch(`${path}/${list.id}`, { title: 'Hacked' }), 404, 'BOARD_NOT_FOUND')
  errorCode(await outsider.delete(`${path}/${list.id}?moveCardsTo=${spare.id}`), 404, 'BOARD_NOT_FOUND')
  errorCode(await outsider.get('/api/boards/not-an-id/lists'), 404, 'BOARD_NOT_FOUND')

  const { body: { invitation } } = await owner.post(`/api/boards/${board.id}/invitations`, { email: member.email }).expect(201)
  await member.post(`/api/invitations/${invitation.id}/accept`).expect(200)
  const created = await newList(member, board, 'From member', 'done')
  await member.patch(`${path}/${created.id}`, { title: 'Renamed by member' }).expect(200)
  await member.delete(`${path}/${created.id}`).expect(204)
  assert.deepEqual((await outsider.get(`/api/boards`).expect(200)).body.boards, [])
})

test('board members see statuses assigned to that board while unassigned custom statuses stay private', async () => {
  const owner = await newUser('Owner')
  const member = await newUser('Member')
  const outsider = await newUser('Outsider')
  const board = await newBoard(owner)
  const otherBoard = await newBoard(owner, 'Other board')
  const base = `/api/boards/${board.id}`
  const otherBase = `/api/boards/${otherBoard.id}`
  for (const target of [base, otherBase]) {
    const { body: { invitation } } = await owner.post(target + '/invitations', { email: member.email }).expect(201)
    await member.post(`/api/invitations/${invitation.id}/accept`).expect(200)
  }

  const custom = async (user, name) =>
    (await user.post(base + '/statuses', { name, category: 'inprogress' }).expect(201)).body.status
  const shared = await custom(member, 'Peer review')
  const memberPrivate = await custom(member, 'Private member status')
  const ownerPrivate = await custom(owner, 'Private owner status')
  const done = await newList(owner, board, 'Done', 'done')
  const list = (await member.post(base + '/lists', { title: 'Review', statusId: shared.id }).expect(201)).body.list

  const statuses = async (user, target = base) =>
    (await user.get(target + '/statuses').expect(200)).body.statuses
  const customIds = async (user, target) =>
    (await statuses(user, target)).filter((status) => status.isCustom).map((status) => status.id).sort()

  assert.deepEqual(await customIds(owner), [ownerPrivate.id, shared.id].sort())
  assert.deepEqual(await customIds(member), [memberPrivate.id, shared.id].sort())
  assert.deepEqual(await customIds(owner, otherBase), [ownerPrivate.id])
  assert.deepEqual(await customIds(member, otherBase), [memberPrivate.id, shared.id].sort())
  const visible = (await statuses(owner)).find((status) => status.id === shared.id)
  assert.deepEqual(visible, shared)
  errorCode(await outsider.get(base + '/statuses'), 404, 'BOARD_NOT_FOUND')
  errorCode(await owner.post(base + '/lists', { title: 'Duplicate', statusId: shared.id }), 409, 'STATUS_ALREADY_ASSIGNED')
  errorCode(await owner.post(base + '/lists', { title: 'Private', statusId: memberPrivate.id }), 400, 'INVALID_STATUS')
  errorCode(await owner.post(otherBase + '/lists', { title: 'Foreign', statusId: shared.id }), 400, 'INVALID_STATUS')
  errorCode(await owner.post(base + '/statuses', { name: 'peer review', category: 'inprogress' }), 409, 'STATUS_ALREADY_EXISTS')

  // Workflow can reference a member's status once it has been shared via a list.
  const transition = { name: 'Complete review', fromStatusIds: [shared.id], toStatusId: done.statusId }
  await owner.patch(base + '/workflow', { workflowEnabled: true, transitions: [transition] }).expect(200)
  const { body: { card } } = await member.post(base + '/cards', { title: 'Review card', listId: list.id }).expect(201)
  const moved = await member.patch(base + '/cards/' + card.id, { statusId: done.statusId }).expect(200)
  assert.equal(moved.body.card.listId, done.id)
  errorCode(await owner.patch(base + '/workflow', {
    workflowEnabled: true,
    transitions: [{ ...transition, fromStatusIds: [memberPrivate.id] }],
  }), 400, 'VALIDATION_ERROR')

  await owner.delete(base + '/lists/' + list.id).expect(204)
  assert.deepEqual(await customIds(owner), [ownerPrivate.id])
  assert.deepEqual(await customIds(member), [memberPrivate.id, shared.id].sort())
})

test('RAG scope uses the stored inprogress category and stays within the board', async () => {
  const owner = await newUser()
  const board = await newBoard(owner)
  const foreign = await newBoard(owner, 'Foreign board')
  const todo = await newList(owner, board, 'Todo')
  const progress = await newList(owner, board, 'Doing', 'inprogress')
  const foreignProgress = await newList(owner, foreign, 'Foreign doing', 'inprogress')
  await insertCards(board, todo, 1)
  const progressCards = await insertCards(board, progress, 1)
  await insertCards(foreign, foreignProgress, 1)

  const scope = await resolveScope(new ObjectId(board.id), { type: 'categories', ids: ['inprogress'] })
  assert.deepEqual(scope.listIds.map(String), [progress.id])
  assert.deepEqual(scope.cardIds.map(String), progressCards.map(String))
  assert.match(SYSTEM_PROMPT, /Category values are: todo, inprogress, done\./)
})

test('updates a list title and nothing else', async () => {
  const owner = await newUser()
  const board = await newBoard(owner)
  const list = await newList(owner, board, 'Old')
  await newList(owner, board, 'Second', 'inprogress')
  const path = `/api/boards/${board.id}/lists/${list.id}`

  const renamed = await owner.patch(path, { title: '  New title ' }).expect(200)
  assert.equal(renamed.body.list.title, 'New title')
  assert.equal(renamed.body.list.id, list.id)
  assert.equal(renamed.body.list.position, list.position)
  assert.equal(renamed.body.list.statusId, list.statusId)
  assert.ok(renamed.body.list.updatedAt >= list.updatedAt)
  assert.deepEqual((await owner.get(`/api/boards/${board.id}/lists`).expect(200)).body.lists.map((l) => l.title), ['New title', 'Second'])
})

test('list ids are scoped to their board', async () => {
  const owner = await newUser()
  const board = await newBoard(owner)
  const elsewhere = await newBoard(owner, 'Elsewhere')
  const foreign = await newList(owner, elsewhere, 'Foreign')
  const own = await newList(owner, board, 'Own')
  const path = `/api/boards/${board.id}/lists`
  const missing = new ObjectId().toHexString()

  errorCode(await owner.patch(`${path}/${foreign.id}`, { title: 'x' }), 404, 'LIST_NOT_FOUND')
  errorCode(await owner.patch(`${path}/${missing}`, { title: 'x' }), 404, 'LIST_NOT_FOUND')
  errorCode(await owner.patch(`${path}/not-an-id`, { title: 'x' }), 404, 'LIST_NOT_FOUND')
  errorCode(await owner.delete(`${path}/${foreign.id}?moveCardsTo=${own.id}`), 404, 'LIST_NOT_FOUND')
  errorCode(await owner.delete(`${path}/${missing}`), 404, 'LIST_NOT_FOUND')
  assert.deepEqual((await owner.get(`/api/boards/${elsewhere.id}/lists`).expect(200)).body.lists.map((l) => l.title), ['Foreign'])
})

test('deleting a list moves its cards to the chosen list instead of deleting them', async () => {
  const owner = await newUser()
  const board = await newBoard(owner)
  const elsewhere = await newBoard(owner, 'Elsewhere')
  const todo = await newList(owner, board, 'To Do')
  const progress = await newList(owner, board, 'In Progress', 'inprogress')
  const done = await newList(owner, board, 'Done', 'done')
  const foreign = await newList(owner, elsewhere, 'Foreign')

  const moving = await insertCards(board, progress, 2)
  const staying = await insertCards(board, done, 1)
  const foreignCards = await insertCards(elsewhere, foreign, 1)

  await owner.delete(`/api/boards/${board.id}/lists/${progress.id}?moveCardsTo=${todo.id}`).expect(204)

  assert.deepEqual(await cardListIds(moving), [todo.id, todo.id])
  const movedCards = await cardsCollection().find({ _id: { $in: moving } }).toArray()
  assert.deepEqual(movedCards.map(card => card.statusId.toHexString()), [todo.statusId, todo.statusId])
  assert.deepEqual(await cardListIds(staying), [done.id])
  assert.deepEqual(await cardListIds(foreignCards), [foreign.id])
  assert.equal(await cardsCollection().countDocuments({ boardId: new ObjectId(board.id) }), 3)
  assert.deepEqual((await owner.get(`/api/boards/${board.id}/lists`).expect(200)).body.lists.map((l) => l.title), ['To Do', 'Done'])
})

test('an empty list can be deleted without choosing a target', async () => {
  const owner = await newUser()
  const board = await newBoard(owner)
  const list = await newList(owner, board, 'Empty')
  await owner.delete(`/api/boards/${board.id}/lists/${list.id}`).expect(204)
  assert.deepEqual((await owner.get(`/api/boards/${board.id}/lists`).expect(200)).body.lists, [])
  errorCode(await owner.delete(`/api/boards/${board.id}/lists/${list.id}`), 404, 'LIST_NOT_FOUND')
})

test('a list with cards is not deleted unless the cards have somewhere to go', async () => {
  const owner = await newUser()
  const board = await newBoard(owner)
  const elsewhere = await newBoard(owner, 'Elsewhere')
  const list = await newList(owner, board, 'Busy')
  const foreign = await newList(owner, elsewhere, 'Foreign')
  const cards = await insertCards(board, list, 1)
  const path = `/api/boards/${board.id}/lists/${list.id}`

  errorCode(await owner.delete(path), 409, 'LIST_NOT_EMPTY')
  for (const target of [list.id, foreign.id, new ObjectId().toHexString(), 'nope']) {
    const response = await owner.delete(`${path}?moveCardsTo=${target}`)
    errorCode(response, 400, 'VALIDATION_ERROR')
    assert.ok(response.body.error.fields.moveCardsTo)
  }
  errorCode(await owner.delete(`${path}?moveCardsTo=${foreign.id}&moveCardsTo=${list.id}`), 400, 'VALIDATION_ERROR')

  assert.deepEqual(await cardListIds(cards), [list.id])
  assert.deepEqual((await owner.get(`/api/boards/${board.id}/lists`).expect(200)).body.lists.map((l) => l.title), ['Busy'])
})

test('deleting a board deletes its lists', async () => {
  const owner = await newUser()
  const board = await newBoard(owner)
  await newList(owner, board, 'A')
  await owner.delete(`/api/boards/${board.id}`).expect(204)
  assert.equal(await database.lists.countDocuments({ boardId: new ObjectId(board.id) }), 0)
})
