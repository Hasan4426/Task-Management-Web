import React, { useEffect, useRef, useState } from 'react'
import { navigate } from '../../router.js'
import { backgroundColor } from './backgrounds.js'
import { searchBoards } from './boardsApi.js'

const SEARCH_DELAY_MS = 250

// Trello-style search box in the header: boards and cards appear in a dropdown while typing.
export default function BoardSearch() {
  const [query, setQuery] = useState('')
  const [state, setState] = useState({ status: 'idle', boards: [], cards: [], error: '' })
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1) // highlighted result for keyboard use
  const [filter, setFilter] = useState('all') // 'all' | 'shared'
  const wrapper = useRef(null)

  // Wait until typing pauses, then search. A newer search cancels the older request.
  useEffect(() => {
    const q = query.trim()
    if (!q) {
      setState({ status: 'idle', boards: [], cards: [], error: '' })
      return undefined
    }
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setState((previous) => ({ ...previous, status: 'loading', error: '' }))
      searchBoards(q, controller.signal)
        .then(({ boards, cards = [] }) => {
          setState({ status: 'ready', boards, cards, error: '' })
          setActive(-1)
        })
        .catch((failure) => {
          if (!controller.signal.aborted) setState({ status: 'error', boards: [], cards: [], error: failure.message })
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

  // A board result opens that board; a card result opens the board the card is on.
  function openBoard(boardId) {
    setOpen(false)
    setQuery('')
    navigate(`/b/${boardId}`)
  }

  // "Shared with you" = boards where I am a member but not the owner (and the cards on them).
  const shared = filter === 'shared'
  const boards = shared ? state.boards.filter((board) => board.role === 'member') : state.boards
  const cards = shared ? state.cards.filter((card) => card.board.role === 'member') : state.cards
  // One list for the keyboard: boards first, then cards.
  const results = [
    ...boards.map((board) => ({ boardId: board.id })),
    ...cards.map((card) => ({ boardId: card.board.id })),
  ]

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
      openBoard(results[active >= 0 ? active : 0].boardId)
    }
  }

  // Props shared by every result row; `index` is its place in `results`.
  const optionProps = (index, boardId) => ({
    id: `board-search-result-${index}`,
    role: 'option',
    'aria-selected': index === active,
    className: 'board-search-result' + (index === active ? ' active' : ''),
    onMouseDown: (event) => event.preventDefault(),
    onMouseEnter: () => setActive(index),
    onClick: () => openBoard(boardId),
  })

  const showDropdown = open && query.trim() !== ''

  return <div className="board-search" ref={wrapper}>
    <label className="visually-hidden" htmlFor="board-search-input">Search boards and cards</label>
    <input
      id="board-search-input"
      className="board-search-input"
      type="search"
      placeholder="Search"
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
      {state.status === 'loading' && results.length === 0 && <p className="muted" role="status">Searching…</p>}
      {state.status === 'error' && <p className="form-error" role="alert">{state.error}</p>}
      {state.status === 'ready' && results.length === 0 && <p className="muted" role="status">
        {shared ? 'Nothing shared with you matches' : 'No boards or cards match'} “{query.trim()}”.
      </p>}
      {results.length > 0 && <div id="board-search-results" role="listbox" aria-label="Search results">
        {boards.length > 0 && <ul className="board-search-results" role="group" aria-labelledby="board-search-boards">
          <li id="board-search-boards" role="presentation" className="menu-label">Boards</li>
          {boards.map((board, index) => (
            <li key={board.id} {...optionProps(index, board.id)}>
              <span className="board-search-thumb" style={{ background: backgroundColor(board.background) }} aria-hidden="true" />
              <span className="board-search-title">{board.title}</span>
              {board.role === 'member' && <span className="muted">Shared with you</span>}
            </li>
          ))}
        </ul>}
        {cards.length > 0 && <ul className="board-search-results" role="group" aria-labelledby="board-search-cards">
          <li id="board-search-cards" role="presentation" className="menu-label">Cards</li>
          {cards.map((card, i) => (
            <li key={card.id} {...optionProps(boards.length + i, card.board.id)}>
              <span className="board-search-thumb card-thumb" style={{ background: backgroundColor(card.board.background) }} aria-hidden="true" />
              <span className="board-search-text">
                <span className="board-search-title">{card.title}</span>
                <span className="muted board-search-where">{card.board.title}{card.listTitle && `: ${card.listTitle}`}</span>
              </span>
            </li>
          ))}
        </ul>}
      </div>}
    </div>}
  </div>
}
