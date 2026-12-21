// import { useState } from 'react'
// import './cards.css'
// import CardItem from './CardItem.jsx'
// import { useCards } from './CardsContext.jsx'

// // Everything to do with cards inside ONE list/column:
// // the cards, the "+ Add card" input, and the drop area for dragged cards.
// // This is the only thing ListColumn.jsx needs to render:  <ListCards listId={list.id} />

// export default function ListCards({ listId, statuses = [] }) {
//   const { cardsInList, addCard, draggedId, dropOn } = useCards()
//   const [title, setTitle] = useState('')
//   const [isOver, setIsOver] = useState(false)
//   const [CardNum ,setCardNum]= useState(0)
//   const cards = cardsInList(listId)
//   function handleCount(){
//   setCardNum(CardNum+1)
//  }

//   return (
//     <div

//       className={`tm-cards ${isOver ? 'tm-cards--over' : ''}`}

      
//       onDragOver={(e) => {
//         if (!draggedId) return // only react to cards being dragged

//         e.preventDefault() // required, otherwise the drop is refused(hyml usual doesnt let you put on other elements)
//         e.stopPropagation() // prevent the event from reaching ListColumn
//         setIsOver(true) //Updates the React state to indicate that a card is hovering over this list.
//       }}
//       onDragLeave={(e) => {
//         if (!e.currentTarget.contains(e.relatedTarget)) {//This runs when the dragged card leaves the drop area
//           setIsOver(false)//If the new element is NOT inside this list, remove the highlight.
//         }
//       }}
//       onDrop={(e) => {
//         e.preventDefault()
//         e.stopPropagation() // prevent the card drop from triggering column reordering

//         setIsOver(false)
//         dropOn(listId)
//       }}
//     > 
//       {cards.map((card) => (
        
//         <CardItem
//           key={card.id}
//           card={card}
//           statuses={statuses}
//         />
//       ))}

//       {cards.length === 0 && <p className="tm-cards__empty">No cards yet</p>}

//       <input
//         className="tm-cards__add"
//         type="text"
//         placeholder="+ Add card"
//         maxLength={200}
//         value={title}
//         onChange={(e) => setTitle(e.target.value)}
//         onKeyDown={async (e) => {
//           if (e.key !== 'Enter') return
//           if (await addCard(title, listId)) setTitle('')
//         }}
//       />
//     </div>
//   )
// }
import { useRef, useState } from 'react'
import './cards.css'
import CardItem from './CardItem.jsx'
import { useCards } from './CardsContext.jsx'
import { slotFromPointer } from './CardRank.js'

export default function ListCards({ listId,statuses = [] }) {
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

  const [dropSlot, setDropSlot] = useState(null)
  const container = useRef(null)

  const cards = cardsInList(listId) // get all cards in the list remove
  const others = cards.filter((c) => c.id !== draggedId)//remove the card being dragged so only the other cards 

  const hovering = dropSlot !== null // check we are still hovering (valid position to drop on but not used yet )
  const lineBefore = hovering ? others[dropSlot]?.id : null //if we are hovering get the id of the card after we want to drop so we put a line before it
  const lineAfter = hovering && dropSlot === others.length ? others[others.length - 1]?.id : null
                  //if hovering and the slot is the size of the other cards(end of list)    //put line after
  return (
    <div
      ref={container}
      className={`tm-cards ${hovering ? 'tm-cards--over' : ''}`}
      onDragOver={(e) => {//2card moving 
        if (!draggedId) return
        e.preventDefault()// tells the browser dropping is allowed which isnt the default
        e.stopPropagation() // prevent the event from reaching ListColumn #
        setDropSlot(slotFromPointer(container.current, e.clientY, draggedId))//set where to drop
        //e.clienty the height of the pointer  ... container is the page element created using ref
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) 
          setDropSlot(null)
      }}
      onDrop={(e) => {//3 card relased 
        if (!draggedId) return
        e.preventDefault()
        const slot = slotFromPointer(container.current, e.clientY, draggedId)//get spot again ust incease
        setDropSlot(null)
        dropOn(listId, slot)//4
      }}
    > 
      {visibleCards.map((card) => ( //by Malak: was cards.map
        
        <CardItem
          key={card.id}
          card={card}
          statuses={statuses}
          dropMark={card.id === lineBefore ? 'before' : card.id === lineAfter ? 'after' : null}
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
        }}></input>  
    </div>
  )
}