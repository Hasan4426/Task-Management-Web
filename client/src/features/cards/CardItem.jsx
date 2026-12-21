
import { useState, useEffect, useRef } from 'react'
import './cards.css'
import { useCards } from './CardsContext.jsx'
import CardDetails from './CardDetails.jsx'
import AssigneeAvatars from './AssigneeAvatars.jsx'
import TypeIcon from './TypeIcon.jsx'


// Set to false if the team's lists already use drag and drop (see the note in the message).
const DRAG_ENABLED = true //constraint since doesnt need to changewhile component is running

const PRIORITIES = ['low', 'medium', 'high']

// "2026-12-01T00:00:00.000Z" -> "Dec 1, 2026"
const formatDate = (iso) =>
  new Date(iso).toLocaleDateString('en-US', {//to make date readable 
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })

  const formatTimeInList = (iso, now) => { //by Malak
  if (!iso) return null
  const enteredAt = new Date(iso).getTime()
  if (Number.isNaN(enteredAt)) return null
  const elapsedMinutes = Math.max(
    0,
    Math.floor((now - enteredAt) / 60000)
  )
  if (elapsedMinutes < 1) return 'Just now'
  if (elapsedMinutes < 60) {
    return `${elapsedMinutes} min${elapsedMinutes === 1 ? '' : 's'}`
  }
  const elapsedHours = Math.floor(elapsedMinutes / 60)
  if (elapsedHours < 24) {
    return `${elapsedHours} hour${elapsedHours === 1 ? '' : 's'}`
  }
  const elapsedDays = Math.floor(elapsedHours / 24)
  return `${elapsedDays} day${elapsedDays === 1 ? '' : 's'}`
}

export default function CardItem({ card, statuses = [] }) {
  const { changeCard, removeCard, draggedId, setDraggedId } = useCards()
export default function CardItem({ card, statuses = [] ,dropMark}) {
  const { changeCard, removeCard, draggedId, setDraggedId,labels } = useCards()

  const [statusOpen, setStatusOpen] = useState(false)//states droup down 
  const [priorityOpen, setPriorityOpen] = useState(false)//priority drop down
  const [showDetails, setShowDetails] = useState(false)//pop up

  const statusMenuRef = useRef(null) //reference to the status menu html object
  const priorityMenuRef = useRef(null)//reference to the prioty menu object

  const currentStatus = statuses.find(
    (status) => status.id === card.statusId
  )

  const currentPriority = card.priority || 'medium'
  const [currentTime, setCurrentTime] = useState(Date.now())

  useEffect(() => {//auto rerender the time in list every minute by Malak
    const interval = setInterval(() => {
      setCurrentTime(Date.now())
    }, 60000)
    return () => clearInterval(interval)
  }, []) 

  // Close both dropdowns when clicking outside or pressing Escape.
  useEffect(() => {
    if (!statusOpen && !priorityOpen) return

    const handleOutsideClick = (event) => {// event of click outside 
      const clickedInsideStatus = 
        statusMenuRef.current?.contains(event.target)

      const clickedInsidePriority =
        priorityMenuRef.current?.contains(event.target)

      if (!clickedInsideStatus && !clickedInsidePriority) {
        setStatusOpen(false)
        setPriorityOpen(false)
      }
    }

    const handleEscape = (event) => {
      if (event.key === 'Escape') {
        setStatusOpen(false)
        setPriorityOpen(false)
      }
    }

    document.addEventListener('mousedown', handleOutsideClick)
    window.addEventListener('keydown', handleEscape)

    return () => {
      document.removeEventListener('mousedown', handleOutsideClick)
      window.removeEventListener('keydown', handleEscape)
    }
  }, [statusOpen, priorityOpen])

  function selectStatus(status) {
    setStatusOpen(false)

    if (status.id !== card.statusId) {
      changeCard(card.id, { statusId: status.id })
    }
  }

  function selectPriority(priority) {
    setPriorityOpen(false)

    if (priority !== currentPriority) {
      changeCard(card.id, { priority })
    }
  }

  return (
    <>
    <div 
      data-card-id={card.id}
      /*className={`tm-card ${draggedId === card.id ? 'tm-card--dragging' : ''}`}*/
      className={`tm-card tm-card--${currentStatus?.category || 'todo'} ${draggedId === card.id ? 'tm-card--dragging' : ''} ${dropMark ? `tm-card--drop-${dropMark}` : ''}`}
      draggable={DRAG_ENABLED}
      onClick={(e) => { {/* pop up click if in button or very close dont produce pop up */}
      if (e.target.closest('button')) 
        return
      setShowDetails(true)}}

      onDragStart={(e) => {// 1first thing card picked up
        e.dataTransfer.setData('text/plain', card.id) // Firefox needs this to start a drag
        e.dataTransfer.effectAllowed = 'move'//tell browser its a move
        setDraggedId(card.id)
      }}
      onDragEnd={() => setDraggedId(null)}//6 clean up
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
          <div className="tm-card__labels">
       {labels.filter((label) => (card.labelIds || []).includes(label.id)).map((label) => (
      <span  key={label.id} className="tm-card__label" style={{ backgroundColor: label.color }}>
        {label.name}
      </span>
    ))}
     </div>

      <div className="tm-card__meta">
        <div className='tm-card__info'>
          <TypeIcon type={card.type} />
        <span className="tm-card__key">{card.key}</span>
        {card.listEnteredAt && (
        <span className="tm-card__time">
          ⏱ {currentStatus?.name || 'Current list'} ·{' '}
          {formatTimeInList(card.listEnteredAt, currentTime)}
        </span>
      )}
        {card.dueDate && (
          <span className="tm-card__due">
            📅 {formatDate(card.dueDate)}
          </span>
        )}
        <AssigneeAvatars card={card} />
       </div>
        {/* Change card priority */}
        <div className='tm-card__controls'>
        <div className="tm-priority-dropdown" ref={priorityMenuRef}>
          <button
            type="button"
            className={`tm-priority tm-priority--${currentPriority}`}
            aria-haspopup="true"
            aria-expanded={priorityOpen}
            aria-label={`Priority of ${card.key}: ${currentPriority}`}
            title="Priority"
            onClick={() => {
              setPriorityOpen((value) => !value)
              setStatusOpen(false)
            }}
          >
            {currentPriority.charAt(0).toUpperCase() +
              currentPriority.slice(1)}
            <span className="tm-priority-arrow">▾</span>
          </button>

          {priorityOpen && (
            <div className="tm-priority-menu" role="menu">
              {PRIORITIES.map((priority) => (
                <button
                  key={priority}
                  type="button"
                  role="menuitem"
                  className={`tm-priority-option tm-priority--${priority} ${
                    priority === currentPriority ? 'selected' : ''
                  }`}
                  onClick={() => selectPriority(priority)}
                >
                  <span>
                    {priority.charAt(0).toUpperCase() +
                      priority.slice(1)}
                  </span>

                  {priority === currentPriority && <span>✓</span>}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Change card status. The backend also moves it to the matching list. */}
        <div className="tm-status-dropdown" ref={statusMenuRef}>
          <button
            type="button"
            className={`tm-status tm-status--${currentStatus?.category || 'todo'}`}
            aria-haspopup="true"
            aria-expanded={statusOpen}
            onClick={() => {
              setStatusOpen((value) => !value)
              setPriorityOpen(false)
            }}
          >
            {currentStatus?.name || 'Choose status'}
            <span className="tm-status-arrow">▾</span>
          </button>

          {statusOpen && (
            <div className="tm-status-menu" role="menu">
              {statuses.map((status) => (
                <button
                  key={status.id}
                  type="button"
                  role="menuitem"
                  className={`tm-status-option status-option--${status.category} ${
                    status.id === card.statusId ? 'selected' : ''
                  }`}
                  onClick={() => selectStatus(status)}
                >
                  <span>{status.name}</span>

                  {status.id === card.statusId && (
                    <span className="tm-status-check">✓</span>
                  )}
                </button>
              ))}

              {statuses.length === 0 && (
                <p className="tm-status-empty">
                  No statuses available
                </p>
              )}
            </div>
          )}
        </div>
          </div>
      </div>
    </div>
    {showDetails && (
      <CardDetails
        card={card}
        statuses={statuses}
        onClose={() => setShowDetails(false)}
      />
    )}
    </>
  )
}