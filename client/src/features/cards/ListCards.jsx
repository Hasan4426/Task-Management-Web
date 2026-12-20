import { useState } from 'react'
import './cards.css'
import CardItem from './CardItem.jsx'
import { useCards } from './CardsContext.jsx'

// Everything to do with cards inside ONE list/column:
// the cards, the "+ Add card" input, and the drop area for dragged cards.
// This is the only thing ListColumn.jsx needs to render:  <ListCards listId={list.id} />

export default function ListCards({ listId, statuses = [] }) {
  const { cardsInList, addCard, draggedId, dropOn, search } = useCards() //by Malak: search added
  const [title, setTitle] = useState('')
  const [isOver, setIsOver] = useState(false)
  const [CardNum ,setCardNum]= useState(0)
  const cards = cardsInList(listId)
  const query = search.trim().toLowerCase() //by Malak
  const visibleCards = query ? cards.filter((card) => card.title.toLowerCase().includes(query)) : cards //by Malak
  function handleCount(){
  setCardNum(CardNum+1)
 }

  return (
    <div

      className={`tm-cards ${isOver ? 'tm-cards--over' : ''}`}

      
      onDragOver={(e) => {
        if (!draggedId) return // only react to cards being dragged

        e.preventDefault() // required, otherwise the drop is refused
        e.stopPropagation() // prevent the event from reaching ListColumn
        setIsOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          setIsOver(false)
        }
      }}
      onDrop={(e) => {
        e.preventDefault()
        e.stopPropagation() // prevent the card drop from triggering column reordering

        setIsOver(false)
        dropOn(listId)
      }}
    > 
      {visibleCards.map((card) => ( //by Malak: was cards.map
        
        <CardItem
          key={card.id}
          card={card}
          statuses={statuses}
        />
      ))}

      {cards.length === 0 && <p className="tm-cards__empty">No cards yet</p>}

      {cards.length > 0 && visibleCards.length === 0 && ( //by Malak
        <p className="tm-cards__empty">No matching cards</p>
      )}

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