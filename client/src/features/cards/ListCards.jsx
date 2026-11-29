import { useState } from 'react'
import './cards.css'
import CardItem from './CardItem.jsx'
import { useCards } from './CardsContext.jsx'

// Everything to do with cards inside ONE list/column:
// the cards, the "+ Add card" input, and the drop area for dragged cards.
// This is the only thing ListColumn.jsx needs to render:  <ListCards listId={list.id} />
export default function ListCards({ listId }) {
  const { cardsInList, addCard, draggedId, dropOn } = useCards()
  const [title, setTitle] = useState('')
  const [isOver, setIsOver] = useState(false)

  const cards = cardsInList(listId)

  return (
    <div
      className={`tm-cards ${isOver ? 'tm-cards--over' : ''}`}
      onDragOver={(e) => {
        if (!draggedId) return // only react to cards being dragged
        e.preventDefault() // required, otherwise the drop is refused
        setIsOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setIsOver(false)
      }}
      onDrop={() => {
        setIsOver(false)
        dropOn(listId)
      }}
    >
      {cards.map((card) => (
        <CardItem key={card.id} card={card} />
      ))}

      {cards.length === 0 && <p className="tm-cards__empty">No cards yet</p>}

      <input
        className="tm-cards__add"
        type="text"
        placeholder="+ Add card"
        maxLength={200}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={async (e) => {
          if (e.key !== 'Enter') return
          if (await addCard(title, listId)) setTitle('')
        }}
      />
    </div>
  )
}
