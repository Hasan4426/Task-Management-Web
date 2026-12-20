import { useCards } from './CardsContext.jsx'

// by Malak: one search bar for the whole board. Every list filters its cards by this text.
export default function BoardCardSearch() {
  const { cards, search, setSearch } = useCards()
  const query = search.trim().toLowerCase()
  const matches = query ? cards.filter((card) => card.title.toLowerCase().includes(query)).length : 0

  return (
    <div className="board-card-search">
      <input
        className="list-search-input"
        type="search"
        placeholder="Search cards in this board"
        aria-label="Search cards in this board"
        maxLength={100}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {query && (
        <span className="board-card-search-count" role="status">
          {matches} {matches === 1 ? 'card' : 'cards'} found
        </span>
      )}
    </div>
  )
}