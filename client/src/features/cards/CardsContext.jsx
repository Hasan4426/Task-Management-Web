import { createContext, use, useContext, useEffect, useState } from 'react'
import { createCard, deleteCard, getAssignees, getCards, updateCard,getLabels,createLabel } from './cardsApi.js'
import { rankFor } from './CardRank.js'
import { useRealtime } from '../../api/realtime.js'

// This file is what App.jsx's card state and handlers were in your original project.
// It lives in a "context" so ANY component under <CardsProvider> can read the cards
// without passing props through every file in between.

const CardsContext = createContext(null)

export function CardsProvider({ boardId, children }) {
  const [cards, setCards] = useState([])
  const [error, setError] = useState('')
  const [draggedId, setDraggedId] = useState(null) // card being dragged
  const [members, setmembers] = useState([]) //by Malak: stores board members
  //const [Members, setMembers] = useState([])
  const [search, setSearch] = useState('') //by Malak: board card search text
  const [labels, setLabels] = useState([])

  // load the board's cards every time the board changes
  useEffect(() => { //first time rendering also
    setCards([])//clear left cards from previous board
    //setMembers([]) //by Malak: clear members from previous board
    setmembers([])
    setSearch('') //by Malak: clear search when the board changes
    setLabels([])
    if (!boardId) return
    let cancelled = false // to prevent the old board request to overwrite the current board request

    getCards(boardId).then((data) => {if (cancelled) return //return if old request
      setCards(data)   //saves the cards in react state
      setError('')})//clears previous error
      .catch((err) => { if (!cancelled) setError(err.message)})
    getAssignees(boardId).then((data)=>{if (cancelled) return 
      setmembers(data)
      //setMembers(data)
      console.log('loading members for board', boardId)
      setError('')
    getLabels(boardId).then((data) => {
    if (!cancelled) setLabels(data)})
    .catch((err) => {if (!cancelled) setError(err.message)})
      
    }).catch((err) => { if (!cancelled) setError(err.message)})  
    return () => { //happens when boardid changes (switch) or component is removed
      cancelled = true}
  }, [boardId])//dependinces

  // Load again. Call this after deleting a list: the backend moves that list's cards
  // to another list, so the cards in memory are out of date.
  const reload = async () => {
    if (!boardId) return
    try {
      setCards(await getCards(boardId))
      setmembers(await getAssignees(boardId))
      //setMembers(await getAssignees(boardId)) //by Malak: refresh members
      setError('')
    } catch (err) {
      setError(err.message)
    }
  }

  useRealtime(
    {
      'card:created': ({ card }) =>
        setCards((prev) => (prev.some((c) => c.id === card.id) ? prev : [...prev, card])),

      'card:updated': ({ card }) =>
        setCards((prev) => prev.map((c) => (c.id === card.id ? card : c))),

      'card:deleted': ({ cardId }) =>
        setCards((prev) => prev.filter((c) => c.id !== cardId && c.parentId !== cardId)),

      'list:deleted': ({ movedCardsTo }) => { //by Malak: refresh cards after list deletion
        if (movedCardsTo) {
          void reload()
        }
      },

      onReconnect: () => reload(),
    },
    { boardId, enabled: Boolean(boardId) }
  )

  //const cardsInList = (listId) => cards.filter((c) => c.listId === listId)
const cardsInList = (listId) =>cards.filter((c) => c.listId === listId).sort((a, b) => a.rank - b.rank)
  // your handleAddCard
  const addCard = async (title, listId) => {
    if (!title.trim() || !listId) return false
    try {
      const card = await createCard(boardId, { title, listId })
      setCards((prev) => (prev.some((c) => c.id === card.id) ? prev : [...prev, card]))//so duplicates dont happen
      setError('')
      return true
    } catch (err) {
      setError(err.message)
      return false
    }
  }

  // your handleMoveCard: the screen changes first, and is undone if the server refuses
  const changeCard = async (cardId, updates) => {//5 
    const before = cards
    setCards((prev) => prev.map((c) => (c.id === cardId ? { ...c, ...updates } : c))) //if card is the card we want to update keep a copy and and change the fields that are to be updated
    try {
      const saved = await updateCard(boardId, cardId, updates)
      setCards((prev) => prev.map((c) => (c.id === cardId ? saved : c)))//backend
      setError('')
    } catch (err) {
      setCards(before)//if backend failed return the old versiom
      setError(err.message)
    }
  }

  // your handleDeleteCard
  const removeCard = async (cardId) => {
    try {
      await deleteCard(boardId, cardId)
      setCards((prev) => prev.filter((c) => c.id !== cardId && c.parentId !== cardId))
      setError('')
    } catch (err) {
      setError(err.message)
    }
  }

  // dropping the dragged card on a list moves it there
  const dropOn = (listId,slot) => {//look ento it  no.4
    const card = cards.find((c) => c.id === draggedId)//find the dragged card
    setDraggedId(null) // remove draggaed id since dropped
    // if (card && card.listId !== listId) //if card exists and isnt in the same list it is being dropped on
    //   changeCard(card.id, { listId })//update the list
    const column = cardsInList(listId)

    if (card.listId === listId && column.findIndex((c) => c.id === card.id) === slot)//if card in same list and on the same spot it already was dont do anything
       return

    const others = column.filter((c) => c.id !== card.id)
    changeCard(card.id, { listId, rank: rankFor(others, slot) })//5
  }
  //labels
  const addLabel=async(name)=> {
  const label = await createLabel(boardId, name)

  setLabels((current) => [...current, label])

  return label
}
  const value = {//shared by everyone with context
    cards,
    boardId, //new
    error,
    clearError: () => setError(''),
    reload,
    cardsInList,
    addCard,
    members, //by Malak
    search, setSearch, //by Malak
    //labels
    labels,
    addLabel,
    changeCard,
    removeCard,
    draggedId,
    setDraggedId,
    dropOn,
  }
  return <CardsContext.Provider value={value}>{children}</CardsContext.Provider>
}

export function useCards() {//function by react to make context easier
  const value = useContext(CardsContext)
  if (!value) throw new Error('useCards must be used inside <CardsProvider>')
  return value
}