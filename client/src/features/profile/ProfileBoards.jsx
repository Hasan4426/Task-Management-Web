import React, { useCallback, useEffect, useRef, useState } from 'react'
import { backgroundColor } from '../boards/backgrounds.js'
import { listBoards } from '../boards/boardsApi.js'

export default function ProfileBoards() {
  const controller = useRef(null)
  const [state, setState] = useState({ boards: [], page: 0, hasMore: false, status: 'loading', error: '' })

  const load = useCallback(async (page, signal) => {
    setState(previous => ({ ...previous, status: 'loading', error: '' }))
    try {
      const { boards, hasMore } = await listBoards(signal, { page, limit: 8 })
      if (signal.aborted) return
      setState(previous => {
        const merged = new Map((page === 1 ? [] : previous.boards).map(board => [board.id, board]))
        for (const board of boards) merged.set(board.id, board)
        return { boards: [...merged.values()], page, hasMore, status: 'ready', error: '' }
      })
    } catch (error) {
      if (!signal.aborted) setState(previous => ({ ...previous, status: 'error', error: error.message }))
    }
  }, [])

  useEffect(() => {
    const request = new AbortController()
    controller.current = request
    void load(1, request.signal)
    return () => request.abort()
  }, [load])

  function loadNextPage() {
    if (state.status !== 'loading' && controller.current) {
      void load(state.page + 1, controller.current.signal)
    }
  }

  return <section className="profile-card profile-boards" aria-labelledby="profile-boards-heading">
    <h2 id="profile-boards-heading">Your boards</h2>
    {state.boards.length > 0 && <ul className="profile-board-list">
      {state.boards.map(board => <li key={board.id}>
        <a className="profile-board-link" href={`#/b/${board.id}`}>
          <span className="profile-board-color" style={{ background: backgroundColor(board.background) }} aria-hidden="true" />
          <span className="profile-board-name">{board.title}</span>{' '}
          <span className="profile-board-role">{board.role === 'owner' ? 'Owner' : 'Member'}</span>
        </a>
      </li>)}
    </ul>}
    {state.status === 'ready' && !state.boards.length && !state.hasMore &&
      <p className="profile-board-status">You haven’t joined or created a board yet.</p>}
    {state.status === 'loading' && <p className="profile-board-status" role="status">Loading boards…</p>}
    {state.status === 'error' && <p className="form-error" role="alert">{state.error}</p>}
    {(state.hasMore || state.status === 'error') && <div className="profile-actions">
      <button className="button subtle" type="button" disabled={state.status === 'loading'} onClick={loadNextPage}>
        {state.status === 'error' ? 'Try again' : 'Load more boards'}
      </button>
    </div>}
  </section>
}
