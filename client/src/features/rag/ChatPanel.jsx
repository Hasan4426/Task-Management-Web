import { useState, useEffect, useRef } from 'react'
import { apiRequest } from '../../api/client.js'
import Buddy from './Buddy'
import './ChatPanel.css'

const SUGGESTIONS = [
  'Which cards are overdue?',
  'Who has the most cards?',
  'What is in progress?',
  'Which lists are empty?',
  'Give me a summary of the board',
]

// shows the text letter by letter
function TypewriterText({ text, onTick, onDone }) {
  const [count, setCount] = useState(0)

  useEffect(() => {
    if (onTick) onTick()

    if (count >= text.length) {
      onDone()
      return
    }

    const timer = setTimeout(() => setCount(count + 2), 15)
    return () => clearTimeout(timer)
  }, [count])

  return <span>{text.slice(0, count)}</span>
}

function ChatPanel({ boardId, boardName, onClose, onOpenCard }) {
  const [messages, setMessages] = useState([])
  const [question, setQuestion] = useState('')
  const [loading, setLoading] = useState(false)
  const [typingId, setTypingId] = useState(null) // the answer that is being typed now
  const [sourceError, setSourceError] = useState('')

  const bottomRef = useRef(null)

  function scrollToBottom() {
    bottomRef.current?.scrollIntoView?.({ block: 'end' })
  }

  // scroll when a message is added or the "thinking" bubble appears
  useEffect(() => {
    scrollToBottom()
  }, [messages, loading])

  // Buddy's mood
  let mood = 'idle'
  if (loading) mood = 'thinking'
  else if (typingId !== null) mood = 'talking'

  async function sendQuestion(rawText) {
    const text = rawText.trim()
    if (text === '' || loading) return

    // the last 6 normal messages, so follow-up questions work
    const history = messages
      .filter((m) => !m.isError)
      .slice(-6)
      .map((m) => ({ role: m.role, text: m.text.slice(0, 2000) }))

    setMessages([...messages, { id: Date.now(), role: 'user', text: text }])
    setQuestion('')
    setLoading(true)
    setTypingId(null)
    setSourceError('')

    try {
      const data = await apiRequest(`/api/boards/${boardId}/chat`, {
        method: 'POST',
        body: {
          question: text,
          history,
        },
      })

      const id = Date.now() + 1
      setMessages((old) => [
        ...old,
        { id: id, role: 'assistant', text: data.answer, sources: data.sources },
      ])
      setTypingId(id) // start the typewriter effect
    } catch (err) {
      setMessages((old) => [
        ...old,
        { id: Date.now() + 1, role: 'assistant', text: err.message, isError: true },
      ])
    }

    setLoading(false)
  }

  function handleClear() {
    setMessages([])
    setTypingId(null)
    setSourceError('')
  }

  function openSource(sourceId) {
    setSourceError(onOpenCard?.(sourceId) ? '' : 'This card is no longer available on this board.')
  }

  return (
    <div className="chat-panel">
      <div className="chat-header">
        <span className="chat-avatar">
          <Buddy mood={mood} size={44} />
        </span>
        <div className="chat-title">
          <b>Buddy</b>
          <span>{loading ? 'Thinking...' : 'Ask me about ' + boardName}</span>
        </div>
        <button className="chat-header-btn" onClick={handleClear} disabled={loading}>
          New chat
        </button>
        <button className="chat-header-btn" onClick={onClose}>
          ✕
        </button>
      </div>

      <div className="chat-body">
        {messages.length === 0 && (
          <div className="chat-welcome">
            <Buddy mood="idle" size={84} />
            <h3>Hi, I'm Buddy!</h3>
            <p>Ask me anything about the cards on {boardName}.</p>

            <div className="chat-chips">
              {SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  className="chat-chip"
                  onClick={() => sendQuestion(suggestion)}
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((message) => {
          const isTyping = message.id === typingId

          return (
            <div
              key={message.id}
              className={
                'chat-message ' + message.role + (message.isError ? ' error' : '')
              }
              title={isTyping ? 'Click to show the full answer' : undefined}
              onClick={isTyping ? () => setTypingId(null) : undefined}
            >
              <p>
                {isTyping ? (
                  <TypewriterText
                    text={message.text}
                    onTick={scrollToBottom}
                    onDone={() => setTypingId(null)}
                  />
                ) : (
                  message.text
                )}
              </p>

              {!isTyping && message.sources && message.sources.length > 0 && (
                <div className="chat-sources">
                  {message.sources.map((source) => (
                    <button
                      type="button"
                      key={source.id}
                      onClick={() => openSource(source.id)}
                    >
                      {source.key || source.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        })}

        {loading && (
          <div className="chat-message assistant chat-dots">
            <span></span>
            <span></span>
            <span></span>
          </div>
        )}

        {sourceError && <p className="form-error" role="alert">{sourceError}</p>}
        <div ref={bottomRef} />
      </div>

      <div className="chat-footer">
        <input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') sendQuestion(question)
          }}
          maxLength={500}
          placeholder="Ask Buddy a question..."
        />
        <button
          className="chat-send"
          onClick={() => sendQuestion(question)}
          disabled={loading}
        >
          ➤
        </button>
      </div>
    </div>
  )
}

export default ChatPanel