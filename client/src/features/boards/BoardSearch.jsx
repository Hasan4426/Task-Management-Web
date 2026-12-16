import React, { useEffect, useRef, useState } from 'react'
import { navigate } from '../../router.js'
import { backgroundColor } from './backgrounds.js'
import { searchBoards } from './boardsApi.js'

const SEARCH_DELAY_MS = 250

// Trello-style search box in the header: results appear in a dropdown while typing.
export default function BoardSearch() {
  const [query, setQuery] = useState('')
  const [state, setState] = useState({ status: 'idle', boards: [], error: '' })
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1) // highlighted result for keyboard use
  const [filter, setFilter] = useState('all') // 'all' | 'shared'
  const wrapper = useRef(null)

  // Wait until typing pauses, then search. A newer search cancels the older request.
  useEffect(() => {
    const q = query.trim()
    if (!q) {
      setState({ status: 'idle', boards: [], error: '' })
      return undefined
    }
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setState((previous) => ({ ...previous, status: 'loading', error: '' }))
      searchBoards(q, controller.signal)
        .then(({ boards }) => {
          setState({ status: 'ready', boards, error: '' })
          setActive(-1)
        })
        .catch((failure) => {
          if (!controller.signal.aborted) setState({ status: 'error', boards: [], error: failure.message })
        })
    }, SEARCH_DELAY_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query])

  // Clicking anywhere outside the search closes the dropdown.
  useEffect(() => {
    const onDown = (event) => { if (!wrapper.current?.contains(event.target)) setOpen(false) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [])

  function openBoard(board) {
    setOpen(false)
    setQuery('')
    navigate(`/b/${board.id}`)
  }

  // "Shared with you" = boards where I am a member but not the owner.
  const results = filter === 'shared' ? state.boards.filter((board) => board.role === 'member') : state.boards

  function chooseFilter(next) {
    setFilter(next)
    setActive(-1)
  }

  function onKeyDown(event) {
    const count = results.length
    if (event.key === 'Escape') {
      setOpen(false)
      event.currentTarget.blur()
    } else if (event.key === 'ArrowDown' && count) {
      event.preventDefault()
      setOpen(true)
      setActive((index) => (index + 1) % count)
    } else if (event.key === 'ArrowUp' && count) {
      event.preventDefault()
      setActive((index) => (index <= 0 ? count - 1 : index - 1))
    } else if (event.key === 'Enter' && count) {
      event.preventDefault()
      openBoard(results[active >= 0 ? active : 0])
    }
  }

  const showDropdown = open && query.trim() !== ''

  return <div className="board-search" ref={wrapper}>
    <label className="visually-hidden" htmlFor="board-search-input">Search boards</label>
    <input
      id="board-search-input"
      className="board-search-input"
      type="search"
      placeholder="Search boards"
      autoComplete="off"
      value={query}
      role="combobox"
      aria-expanded={showDropdown}
      aria-controls="board-search-results"
      aria-activedescendant={active >= 0 ? `board-search-result-${active}` : undefined}
      onChange={(event) => { setQuery(event.target.value); setOpen(true) }}
      onFocus={() => setOpen(true)}
      onKeyDown={onKeyDown}
    />
    {showDropdown && <div className="popover board-search-popover">
      <p className="menu-label">Boards</p>
      <div className="board-search-filters" role="group" aria-label="Filter results">
        {[['all', 'All'], ['shared', 'Shared with me']].map(([value, label]) => (
          <button key={value} type="button" aria-pressed={filter === value}
            className={'board-search-filter' + (filter === value ? ' active' : '')}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => chooseFilter(value)}>
            {label}
          </button>
        ))}
      </div>
      {state.status === 'loading' && state.boards.length === 0 && <p className="muted" role="status">Searching…</p>}
      {state.status === 'error' && <p className="form-error" role="alert">{state.error}</p>}
      {state.status === 'ready' && results.length === 0 && <p className="muted" role="status">
        {filter === 'shared' ? 'No shared boards match' : 'No boards match'} “{query.trim()}”.
      </p>}
      {results.length > 0 && <ul id="board-search-results" className="board-search-results" role="listbox" aria-label="Board results">
        {results.map((board, index) => (
          <li key={board.id} id={`board-search-result-${index}`} role="option" aria-selected={index === active}
            className={'board-search-result' + (index === active ? ' active' : '')}
            onMouseDown={(event) => event.preventDefault()}
            onMouseEnter={() => setActive(index)}
            onClick={() => openBoard(board)}>
            <span className="board-search-thumb" style={{ background: backgroundColor(board.background) }} aria-hidden="true" />
            <span className="board-search-title">{board.title}</span>
            {board.role === 'member' && <span className="muted">Shared with you</span>}
          </li>
        ))}
      </ul>}
    </div>}
  </div>
}
