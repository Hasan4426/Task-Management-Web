import mongoose from 'mongoose'
import { MongoClient } from 'mongodb'

export async function connectDatabase(config) {
  const client = new MongoClient(config.mongodbUri, {
    serverSelectionTimeoutMS: 3000,
    socketTimeoutMS: 5000,
    waitQueueTimeoutMS: 5000,
  })
  const close = () => Promise.all([client.close(), mongoose.disconnect()])
  try {
    await client.connect()
    await mongoose.connect(config.mongodbUri, {dbName: config.mongodbDb,serverSelectionTimeoutMS: 3000,})
    const db = client.db(config.mongodbDb)
    const hello = await db.command({ hello: 1 })
    const transactions = Boolean(hello.setName || hello.msg === 'isdbgrid')
    const users = db.collection('users')
    await users.createIndex({ email: 1 }, { unique: true })
    await db.collection('sessions').createIndex({ expires: 1 }, { expireAfterSeconds: 0 })
    if (config.googleClientId) {
      await users.createIndex({ googleSubject: 1 }, {
        unique: true,
        partialFilterExpression: { googleSubject: { $type: 'string' } },
      })
      await db.collection('googleSignInChallenges').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    }

    const boards = db.collection('boards')
    const boardMembers = db.collection('boardMembers')
    const boardInvitations = db.collection('boardInvitations')
    const lists = db.collection('lists')
    const statuses = db.collection('statuses')
    const builtInStatuses = [
  { key: 'todo', name: 'To Do', category: 'todo' },
  { key: 'open', name: 'Open', category: 'todo' },
  { key: 'inprogress', name: 'In Progress', category: 'inprogress' },
  { key: 'building', name: 'Building', category: 'inprogress' },
  { key: 'buildbroken', name: 'Build Broken', category: 'inprogress' },
  { key: 'inreview', name: 'In Review', category: 'inprogress' },
  { key: 'reopened', name: 'Reopened', category: 'inprogress' },
  { key: 'done', name: 'Done', category: 'done' },
  { key: 'closed', name: 'Closed', category: 'done' },
  { key: 'resolved', name: 'Resolved', category: 'done' },
]
for (const status of builtInStatuses) {
  await statuses.updateOne(
    { key: status.key },
    {
      $set: {
        ...status,
        normalizedName: status.name.toLowerCase(),
        scope: 'system',
      },
      $setOnInsert: {
        createdAt: new Date(),
      },
    },
    { upsert: true },
  )
}
    await lists.createIndex({ boardId: 1, position: 1 })
    await boardMembers.createIndex({ boardId: 1, userId: 1 }, { unique: true })
    await boardMembers.createIndex({ userId: 1, joinedAt: -1 })
    await boardInvitations.createIndex(
      { boardId: 1, email: 1 },
      { unique: true, partialFilterExpression: { status: 'pending' } },
    )
    await boardInvitations.createIndex({ email: 1, status: 1, createdAt: -1 })
    await db.collection('activities').createIndex({ boardId: 1, _id: -1 })

    return { transactions, client, db, users, boards, boardMembers, boardInvitations, lists, statuses, close }
  } catch (error) {
    await close().catch(() => {})
    throw error
  }
}
