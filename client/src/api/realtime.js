import { useEffect, useRef } from 'react'
import { io } from 'socket.io-client'
import { API_BASE } from './client.js'

// Listen to live server events while a component is on screen.
//
// handlers: { 'event:name': (payload) => {...}, onReconnect: () => {...} }
// boardId:  when given, also watch that board (the server checks membership first).
//
// Each component opens its own connection and closes it when it unmounts, so the
// connection always belongs to whoever is signed in right now.
export function useRealtime(handlers, { boardId, enabled = true } = {}) {
  // Keep the newest handlers without reconnecting every time the component re-renders.
  const latest = useRef(handlers)
  latest.current = handlers

  useEffect(() => {
    // Unit tests run without a server, so no connection there.
    if (!enabled || import.meta.env.MODE === 'test') return undefined

    const socket = io(API_BASE || undefined, { withCredentials: true })
    let connectedBefore = false

    socket.on('connect', () => {
      if (boardId) socket.emit('board:join', boardId)
      // After a lost connection we may have missed events, so reload the data.
      if (connectedBefore) latest.current.onReconnect?.()
      connectedBefore = true
    })
    socket.onAny((event, payload) => latest.current[event]?.(payload))

    return () => { socket.disconnect() }
  }, [boardId, enabled])
}
