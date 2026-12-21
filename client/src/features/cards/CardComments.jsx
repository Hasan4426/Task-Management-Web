import { useState, useEffect } from 'react'
import { useCards } from './CardsContext.jsx'
import { useRealtime } from '../../api/realtime.js'
import { getComments, createComment, deleteComment } from './CommentApi.js'
import CardCommentSummary from './CardCommentSummary.jsx'
const initials = (name) =>
  name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
export default function CardComments({ card }) {

  const { boardId } = useCards()
  const [comments, setComments] = useState([])
  const [loadedKey, setLoadedKey] = useState('')
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const cardKey = `${boardId}:${card.id}`

  useEffect(() => {
    let cancelled = false
    setComments([])
    setLoadedKey('')
    setError('')
    getComments(boardId, card.id)
      .then((data) => {
        if (!cancelled) {
          setComments(data)
          setLoadedKey(cardKey)
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err.message)
      })
    return () => {
      cancelled = true
    }
  }, [boardId, card.id, cardKey])

 useRealtime(
  {
    'comment:created': ({ comment }) => {
      if (comment.cardId !== card.id) return   // the event goes to the whole board
      setComments((prev) => (prev.some((c) => c.id === comment.id) ? prev : [comment, ...prev]))
    },
    'comment:deleted': ({ commentId }) =>
      setComments((prev) => prev.filter((c) => c.id !== commentId)),
  },
  { boardId }
)

  async function add() {
    // 1. ignore empty text
   
    // 2. const comment = await createComment(...)
    // 3. put it FIRST in the list: setComments((prev) => [comment, ...prev])
    // 4. clear the box
     if (!text.trim()) return
    try {
      const comment = await createComment(boardId, card.id, text)
      //setComments((prev) => [comment, ...prev]) // newest first
      setComments((prev) => (prev.some((c) => c.id === comment.id) ? prev : [...prev,comment]))
      setText('')
      setError('')
    } catch (err) {
      setError(err.message)
    }
  }

  async function remove(commentId) {
    // delete on the server, then filter it out of the list
     try {
      await deleteComment(boardId, card.id, commentId)
      setComments((prev) => prev.filter((c) => c.id !== commentId))
      setError('')
    } catch (err) {
      setError(err.message) // e.g. "You can only delete your own comments"
    }
  }

 return (
  <div className="tm-comments">
    <h3 className="tm-comments__title">Comments</h3>

    <CardCommentSummary
      key={cardKey}
      boardId={boardId}
      cardId={card.id}
      threadVersion={loadedKey === cardKey ? comments.map((c) => c.id).join(',') : null}
    />

    <div className="tm-comments__form">
      <textarea
        placeholder="Add a comment..."
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {text.trim() && (
        <button type="button" className="tm-comments__submit" onClick={add}>
          Comment
        </button>
      )}
    </div>

    {error && <p className="form-error" role="alert">{error}</p>}
    {loadedKey === cardKey && comments.length === 0 && <p className="tm-comments__empty">No comments yet</p>}

    {comments.map((c) => (
      <div key={c.id} className="tm-comment">
        <span className="tm-avatar">{initials(c.authorName)}</span>
        <div className="tm-comment__content">
          <div className="tm-comment__head">
            <strong>{c.authorName}</strong>
            <span className="tm-comment__time">
              {new Date(c.createdAt).toLocaleString()}
            </span>
          </div>
          <p className="tm-comment__text">{c.text}</p>
          <button type="button" className="tm-comment__delete" onClick={() => remove(c.id)}>
            Delete
          </button>
        </div>
      </div>
    ))}
  </div>
)
}