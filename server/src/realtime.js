import { Server } from 'socket.io'
import { ObjectId } from 'mongodb'
import { BoardMember } from './models/BoardMember.js'
import { requireAuth } from './middleware/auth.js'

// Real-time board updates.
// REST routes still do every change. After a change succeeds, the route calls toBoard() or toUser()
// and everyone viewing that board receives an event and updates their screen.

const boardRoom = (boardId) => `board:${boardId}`
const userRoom = (userId) => `user:${userId}`
const isObjectId = (value) => typeof value === 'string' && /^[a-f0-9]{24}$/.test(value)

export function createRealtime({ server, config, loadSession }) {
  const io = new Server(server, {
    cors: { origin: [...config.allowedOrigins], credentials: true },
    // Same origin rule as the REST API (CORS alone does not cover WebSocket connections).
    allowRequest: (req, callback) => {
      const origin = req.headers.origin
      callback(null, origin === undefined || config.allowedOrigins.has(origin))
    },
  })

  // Read the same session cookie the REST API uses, so the socket knows who the user is.
  io.engine.use(loadSession)

  io.use(async (socket, next) => {
    try {
      await requireAuth(socket.request, undefined, () => {})
    } catch {
      return next(new Error('UNAUTHENTICATED'))
    }
    socket.data.userId = socket.request.user.id
    next()
  })

  io.on('connection', (socket) => {
    const { userId } = socket.data
    // A personal room, so we can reach every tab of one user (e.g. to revoke access).
    socket.join(userRoom(userId))

    // The client asks to watch a board. Only members are allowed in (same rule as the REST API).
    socket.on('board:join', async (boardId, reply = () => {}) => {
      try {
        if (!isObjectId(boardId)) return reply({ ok: false })
        const membership = await BoardMember.exists({
          boardId: new ObjectId(boardId),
          userId: new ObjectId(userId),
        })
        if (!membership) return reply({ ok: false })
        socket.join(boardRoom(boardId))
        reply({ ok: true })
      } catch {
        reply({ ok: false })
      }
    })

    socket.on('board:leave', (boardId) => {
      if (isObjectId(boardId)) socket.leave(boardRoom(boardId))
    })
  })

  return {
    // Send an event to everyone currently viewing the board.
    toBoard(boardId, event, payload) {
      io.to(boardRoom(String(boardId))).emit(event, payload)
    },
    // Send an event to every open tab of one user.
    toUser(userId, event, payload) {
      io.to(userRoom(String(userId))).emit(event, payload)
    },
    // A removed member stops receiving this board's events immediately.
    removeUserFromBoard(boardId, userId) {
      io.in(userRoom(String(userId))).socketsLeave(boardRoom(String(boardId)))
      io.to(userRoom(String(userId))).emit('board:access-revoked', { boardId: String(boardId) })
    },
    // After a board is deleted nobody should stay in its room.
    closeBoard(boardId) {
      io.in(boardRoom(String(boardId))).socketsLeave(boardRoom(String(boardId)))
    },
    disconnectUser(userId) {
      io.in(userRoom(String(userId))).disconnectSockets(true)
    },
    disconnectAll() {
      io.disconnectSockets(true)
    },
  }
}

// Used by routes. Does nothing when real-time is not running (for example in tests using only supertest).
export function realtimeOf(req) {
  return req.app.locals.realtime ?? null
}
