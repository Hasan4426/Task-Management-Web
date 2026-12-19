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

const dbName = 'agile_test_' + randomBytes(12).toString('hex')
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
    assert.match(database.db.databaseName, /^agile_test_[a-f0-9]{24}$/)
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
    cookie,
    user: response.body.user,
    email,
    get: (path) => call('get', path),
    post: (path, body) => (body === undefined ? call('post', path) : call('post', path).send(body)),
    patch: (path, body) => call('patch', path).send(body),
    delete: (path) => call('delete', path),
  }
}


async function newBoard(owner, title = 'Team board') {
  return (await owner.post('/api/boards', { title }).expect(201)).body.board
}

async function newList(user, board, title, statusKey = 'todo') {
  return (await user.post(`/api/boards/${board.id}/lists`, { title, statusId: statusIds[statusKey] }).expect(201)).body.list
}

import { Sprint } from '../src/features/agile/history.js'

test('sprint history, scope, permissions, conflicts and immutable outcomes', async t => {
  if (!database.transactions) return t.skip('Run with a replica set for sprint transactions')
  const owner = await newUser()
  const other = await newUser()
  const board = await newBoard(owner)
  const foreign = await newBoard(owner)
  const todo = await newList(owner, board, 'Ready')
  const done = await newList(owner, board, 'Released', 'closed')
  const base = '/api/boards/' + board.id
  const url = base + '/sprints'
  const cards = base + '/cards'
  const plan = { name: 'Cycle', plannedStart: '2026-11-01', plannedEnd: '2026-11-14' }
  const create = async () => (await owner.post(url, plan).expect(201)).body.sprint._id
  const read = async id => (await owner.get(url).expect(200)).body.sprints.find(s => s._id === id)
  const make = async (title, points, type = 'task') => (await owner.post(cards, {
    title, type, storyPoints: points, listId: todo.id
  }).expect(201)).body.card.id
  const add = (id, card) => request(app).put(url + '/' + id + '/cards/' + card)
    .set('Cookie', owner.cookie).set('X-Requested-With', 'XMLHttpRequest')
  await other.get(url).expect(404)
  await database.boardMembers.insertOne({ boardId: new ObjectId(board.id), userId: new ObjectId(other.user.id), role: 'member' })
  await other.get(url).expect(200)
  await other.post(url, plan).expect(403)
  const a = await make('Five', 5)
  const b = await make('Three', null, 'story')
  await other.patch(cards + '/' + b, { storyPoints: 3 }).expect(200)
  for (const value of [-1, 4, 1.5, '5']) await owner.patch(cards + '/' + a, { storyPoints: value }).expect(400)
  await owner.post(cards, { title: 'Child', type: 'subtask', parentId: a, listId: todo.id, storyPoints: 5 }).expect(400)
  const retry = () => owner.post(url, { ...plan, requestId: 'first' }).expect(201)
  const id = (await retry()).body.sprint._id
  assert.equal((await retry()).body.sprint._id, id)
  const second = await create()
  const path = url + '/' + id
  const f = await newList(owner, foreign, 'Foreign')
  const foreignCard = (await owner.post('/api/boards/' + foreign.id + '/cards', { title: 'Foreign', listId: f.id }).expect(201)).body.card
  await add(id, foreignCard.id).expect(404)
  await owner.post('/api/boards/' + foreign.id + '/sprints/' + id + '/start').expect(404)
  await add(id, a).expect(200)
  await add(id, a).expect(200)
  await add(id, b).expect(200)
  const race = async endpoint => {
    const results = await Promise.all([owner.post(endpoint), owner.post(endpoint)])
    assert.deepEqual(results.map(r => r.status).sort(), [200, 409])
  }
  await race(path + '/start')
  await owner.post(url + '/' + second + '/start').expect(409)
  const remaining = async () => (await read(id)).items.reduce((n,c) => n + (c.done ? 0 : c.points), 0)
  assert.equal(await remaining(), 8)
  const move = list => owner.patch(cards + '/' + a, { listId: list.id })
  const failure = t.mock.method(Sprint.prototype, 'save', async () => { throw Error('write failed') })
  await move(done).expect(500)
  failure.mock.restore()
  assert.equal((await owner.get(cards)).body.cards.find(c => c.id === a).listId, todo.id)
  await move(done).expect(200)
  assert.equal(await remaining(), 3)
  await move(todo).expect(200)
  assert.equal(await remaining(), 8)
  await move(done).expect(200)
  const extra = await make('Extra', 0)
  await add(id, extra).expect(200)
  await owner.patch(cards + '/' + extra, { storyPoints: 8 }).expect(200)
  await owner.delete(path + '/cards/' + extra).expect(200)
  await add(id, extra).expect(200)
  await owner.delete(cards + '/' + extra).expect(200)
  await race(path + '/close')
  const closed = await read(id)
  assert.deepEqual(closed.baseline.map(c => c.points), [5,3])
  assert.deepEqual(closed.items.map(c => c.done), [true,false])
  assert.deepEqual(closed.events.map(e => e.kind), ['added','added','completed','reopened','completed','added','re-estimated','removed','added','deleted'])
  await owner.patch(cards + '/' + a, { storyPoints: 21 }).expect(200)
  await owner.delete(cards + '/' + a).expect(200)
  await owner.post(url + '/' + second + '/start').expect(200)
  await add(second, b).expect(200)
  await owner.delete(base + '/lists/' + todo.id + '?moveCardsTo=' + done.id).expect(204)
  assert.equal((await read(second)).events.at(-1).kind, 'completed')
  assert.deepEqual(await read(id), closed)
  await owner.delete(base).expect(204)
  assert.equal(await Sprint.countDocuments({ boardId: board.id }), 0)
})
