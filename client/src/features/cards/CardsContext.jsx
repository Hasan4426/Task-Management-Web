import { createContext, useContext, useEffect, useState } from 'react'
import { createCard, deleteCard, getCards, updateCard } from './cardsApi.js'

// This file is what App.jsx's card state and handlers were in your original project.
// It lives in a "context" so ANY component under <CardsProvider> can read the cards
// without passing props through every file in between.

const CardsContext = createContext(null)

export function CardsProvider({ boardId, children }) {
  const [cards, setCards] = useState([])
  const [error, setError] = useState('')
  const [draggedId, setDraggedId] = useState(null) // card being dragged

  // load the board's cards every time the board changes
  useEffect(() => {
    setCards([])
    if (!boardId) return
    let cancelled = false // ignore the reply if the user already switched boards
    getCards(boardId)
      .then((data) => {
        if (cancelled) return
        setCards(data)
        setError('')
      })
      .catch((err) => {
        if (!cancelled) setError(err.message)
      })
    return () => {
      cancelled = true
    }
  }, [boardId])

  // Load again. Call this after deleting a list: the backend moves that list's cards
  // to another list, so the cards in memory are out of date.
  const reload = async () => {
    if (!boardId) return
    try {
      setCards(await getCards(boardId))
      setError('')
    } catch (err) {
      setError(err.message)
    }
  }

  const cardsInList = (listId) => cards.filter((c) => c.listId === listId)

  // your handleAddCard
  const addCard = async (title, listId) => {
    if (!title.trim() || !listId) return false
    try {
      const card = await createCard(boardId, { title, listId })
      setCards((prev) => [...prev, card])
      setError('')
      return true
    } catch (err) {
      setError(err.message)
      return false
    }
  }

  // your handleMoveCard: the screen changes first, and is undone if the server refuses
  const changeCard = async (cardId, updates) => {
    const before = cards
    setCards((prev) => prev.map((c) => (c.id === cardId ? { ...c, ...updates } : c)))
    try {
      const saved = await updateCard(boardId, cardId, updates)
      setCards((prev) => prev.map((c) => (c.id === cardId ? saved : c)))
      setError('')
    } catch (err) {
      setCards(before)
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
  const dropOn = (listId) => {
    const card = cards.find((c) => c.id === draggedId)
    setDraggedId(null)
    if (card && card.listId !== listId) changeCard(card.id, { listId })
  }

  const value = {
    cards,
    error,
    clearError: () => setError(''),
    reload,
    cardsInList,
    addCard,
    changeCard,
    removeCard,
    draggedId,
    setDraggedId,
    dropOn,
  }

  return <CardsContext.Provider value={value}>{children}</CardsContext.Provider>
}

export function useCards() {
  const value = useContext(CardsContext)
  if (!value) throw new Error('useCards must be used inside <CardsProvider>')
  return value
}
