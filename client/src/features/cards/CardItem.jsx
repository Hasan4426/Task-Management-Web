import './cards.css'
import { useCards } from './CardsContext.jsx'

// Set to false if the team's lists already use drag and drop (see the note in the message).
const DRAG_ENABLED = true

const PRIORITIES = ['low', 'medium', 'high']

// "2026-12-01T00:00:00.000Z" -> "Dec 1, 2026"
const formatDate = (iso) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

export default function CardItem({ card }) {
  const { changeCard, removeCard, draggedId, setDraggedId } = useCards()

  return (
    <div
      className={`tm-card ${draggedId === card.id ? 'tm-card--dragging' : ''}`}
      draggable={DRAG_ENABLED}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', card.id) // Firefox needs this to start a drag
        e.dataTransfer.effectAllowed = 'move'
        setDraggedId(card.id)
      }}
      onDragEnd={() => setDraggedId(null)}
    >
      <div className="tm-card__top">
        <p className="tm-card__title">{card.title}</p>
        <button
          className="tm-card__delete"
          type="button"
          title="Delete card"
          aria-label={`Delete card ${card.key}`}
          onClick={() => removeCard(card.id)}
        >
          ✕
        </button>
      </div>

      <div className="tm-card__meta">
        <span className="tm-card__key">{card.key}</span>
        {card.dueDate && <span className="tm-card__due">📅 {formatDate(card.dueDate)}</span>}
        <select
          className={`tm-priority tm-priority--${card.priority}`}
          value={card.priority}
          title="Priority"
          aria-label={`Priority of ${card.key}`}
          onChange={(e) => changeCard(card.id, { priority: e.target.value })}
        >
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>
      </div>
    </div>
  )
}
