import React, { useCallback, useEffect, useRef, useState } from 'react'
import Avatar from '../../components/Avatar.jsx'
import { useAuth } from '../auth/AuthContext.jsx'
import { navigate } from '../../router.js'
import { useAccent } from '../../theme.js'
import { backgroundAccent, backgroundColor } from './backgrounds.js'
import { archiveBoard, deleteBoard, getBoard, removeMember, restoreBoard, setBoardStarred, updateBoard } from './boardsApi.js'
import ActivityPanel from './ActivityPanel.jsx'
import ShareDialog from './ShareDialog.jsx'
import StarButton from './StarButton.jsx'
import BoardLists from '../lists/BoardLists.jsx'
import Planning from '../agile/Planning.jsx'
import { CardsProvider } from '../cards/CardsContext.jsx'
import WorkflowEditor from './WorkflowEditor.jsx'
import { useRealtime } from '../../api/realtime.js'
import Buddy from '../rag/Buddy.jsx'
import BoardCardSearch from '../cards/BoardCardSearch.jsx' //by Malak

// Messages shown instead of the board when it can't be displayed.
const EMPTY_STATES = {
  missing: {
    title: 'Board not found',
    text: 'This board may be private or deleted. If someone gave you a link, ask them to invite you.',
  },
  deleted: { title: 'This board was deleted', text: 'The owner deleted this board while you were viewing it.' },
  revoked: { title: 'You were removed from this board', text: 'Ask the board owner to invite you again.' },
}

export default function BoardPage({ boardId }) {
  const { user } = useAuth()
  const boardCanvasRef = useRef(null)

  const [state, setState] = useState({
    status: 'loading',
    board: null,
    members: [],
    error: '',
  })

  const [sharing, setSharing] = useState(false)
  const [reports, setReports] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [activityOpen, setActivityOpen] = useState(false)
  const [workflowSettingsOpen, setWorkflowSettingsOpen] = useState(false)
  const [listsVersion, setListsVersion] = useState(0)
  const [chatOpen, setChatOpen] = useState(false)


  useEffect(() => {
    const controller = new AbortController()

    setState({
      status: 'loading',
      board: null,
      members: [],
      error: '',
    })

    getBoard(boardId, controller.signal)
      .then(({ board, members }) => {
        setState({
          status: 'ready',
          board,
          members,
          error: '',
        })
      })
      .catch((failure) => {
        if (controller.signal.aborted) return

        setState({
          status: failure.status === 404 ? 'missing' : 'error',
          board: null,
          members: [],
          error: failure.message,
        })
      })

    return () => controller.abort()
  }, [boardId])

  // Reload board + members from the server (after a members change or a lost connection).
  const reloadBoard = useCallback(() => {
    getBoard(boardId)
      .then(({ board, members }) => setState((s) => ({ ...s, status: 'ready', board, members, error: '' })))
      .catch((failure) => {
        if (failure.status === 404) setState((s) => ({ ...s, status: 'missing', board: null, members: [] }))
      })
  }, [boardId])

  // Live updates from other members of this board.
  useRealtime({
    // Someone renamed the board or changed its background/workflow. Keep my own role.
    'board:updated': ({ board: changed }) => {
      setState((s) => (s.board ? { ...s, board: { ...s.board, ...changed, role: s.board.role } } : s))
    },
    'members:changed': reloadBoard,
    'board:deleted': () => setState((s) => ({ ...s, status: 'deleted', board: null, members: [] })),
    'board:access-revoked': ({ boardId: revokedId }) => {
      if (revokedId === boardId) setState((s) => ({ ...s, status: 'revoked', board: null, members: [] }))
    },
    onReconnect: reloadBoard,
  }, { boardId, enabled: state.status === 'ready' })

  const closeShare = useCallback(() => setSharing(false), [])
  const closeActivity = useCallback(() => setActivityOpen(false), [])

  // the whole UI (buttons, header, Buddy...) takes the colour of this board
  useAccent(state.board?.background)

  if (state.status === 'loading') {
    return (
      <main className="board-page board-page-empty">
        <p role="status">Loading board…</p>
      </main>
    )
  }

  if (state.status !== 'ready') {
    return (
      <main className="board-page board-page-empty">
        <div className="empty-card">
          <h2>{EMPTY_STATES[state.status]?.title ?? 'Something went wrong'}</h2>
          <p>{EMPTY_STATES[state.status]?.text ?? state.error}</p>

          <a className="button primary" href="#/">
            Back to boards
          </a>
        </div>
      </main>
    )
  }

  const { board } = state

  const members = state.members.map((member) =>
    member.id === user.id
      ? { ...member, name: user.name }
      : member
  )

  const isOwner = board.role === 'owner'

  async function handleRename(title) {
    const trimmed = title.trim()

    if (!trimmed || trimmed === board.title) return

    const previous = board

    setState((s) => ({
      ...s,
      board: {
        ...s.board,
        title: trimmed,
      },
    }))

    try {
      const { board: saved } = await updateBoard(board.id, {
        title: trimmed,
      })

      setState((s) => ({
        ...s,
        board: {
          ...s.board,
          ...saved,
        },
      }))
    } catch (failure) {
      setState((s) => ({
        ...s,
        board: previous,
      }))

      window.alert(failure.message)
    }
  }

  async function handleBackground(background) {
    setMenuOpen(false)

    try {
      const { board: saved } = await updateBoard(board.id, {
        background,
      })

      setState((s) => ({
        ...s,
        board: {
          ...s.board,
          ...saved,
        },
      }))
    } catch (failure) {
      window.alert(failure.message)
    }
  }

  async function handleDelete() {
    setMenuOpen(false)

    if (
      !window.confirm(
        `Delete "${board.title}"? All lists, cards and comments on it will be deleted. This cannot be undone.`
      )
    ) {
      return
    }

    try {
      await deleteBoard(board.id)
      navigate('/')
    } catch (failure) {
      window.alert(failure.message)
    }
  }

  async function handleStar() {
    const starred = !board.starred
    const apply = (value) => setState((s) => (s.board ? { ...s, board: { ...s.board, starred: value } } : s))
    apply(starred)
    try {
      await setBoardStarred(board.id, starred)
    } catch (failure) {
      apply(!starred)
      window.alert(failure.message)
    }
  }

  async function changeArchived(request) {
    try {
      const { board: saved } = await request(board.id)
      setState((s) => (s.board ? { ...s, board: { ...s.board, ...saved } } : s))
    } catch (failure) {
      window.alert(failure.message)
    }
  }

  async function handleArchive() {
    setMenuOpen(false)
    if (!window.confirm(`Archive "${board.title}"? Nobody can change it until you restore it. Nothing is deleted.`)) return
    await changeArchived(archiveBoard)
  }

  async function handleLeave() {
    setMenuOpen(false)

    if (
      !window.confirm(
        `Leave "${board.title}"? You will lose access until you are invited again.`
      )
    ) {
      return
    }

    try {
      await removeMember(board.id, user.id)
      navigate('/')
    } catch (failure) {
      window.alert(failure.message)
    }
  }

  function handleWorkflowSaved(updatedBoard) {
    setState((current) => ({
      ...current,
      board: {
        ...current.board,
        ...updatedBoard,
      },
    }))

    setWorkflowSettingsOpen(false)
  }

  if (board.archivedAt) {
    return (
      <main className="board-page board-page-empty">
        <div className="empty-card">
          <h2>{board.title} is archived</h2>
          <p>
            {isOwner
              ? 'Its lists and cards are safe. Restore the board to work on it again.'
              : 'Ask the board owner to restore it.'}
          </p>
          <div className="archived-actions">
            <a className="button subtle" href="#/">Back to boards</a>
            {isOwner && (
              <>
                <button type="button" className="button danger" onClick={handleDelete}>Delete board</button>
                <button type="button" className="button primary" onClick={() => void changeArchived(restoreBoard)}>Restore board</button>
              </>
            )}
            {!isOwner && <button type="button" className="button danger" onClick={handleLeave}>Leave board</button>}
          </div>
        </div>
      </main>
    )
  }

  return (
    <main
      className="board-page"
      style={{ background: backgroundColor(board.background) }}
    >
      <div className="board-header">
        <div className="board-header-left">
          <BoardTitle
            title={board.title}
            onSave={handleRename}
          />
          <StarButton starred={Boolean(board.starred)} title={board.title} onToggle={() => void handleStar()} />
        </div>

        <div className="board-header-right">
          <ul className="member-stack" aria-label="Board members">
            {members.slice(0, 5).map((member) => (
              <li key={member.id}>
                <Avatar name={member.name} size="sm" />
              </li>
            ))}

            {members.length > 5 && (
              <li className="avatar avatar-sm more">
                +{members.length - 5}
              </li>
            )}
          </ul>

          <button className="button header-button" onClick={() => setReports(true)}>Reports</button>
          {reports && <Planning board={board} onClose={() => setReports(false)} />}
          {/* Workflow settings: visible only to the board owner */}
          {isOwner && (
            <button
              className="button header-button workflow-settings-button"
              onClick={() => setWorkflowSettingsOpen(true)}
            >
              Workflow Settings
            </button>
          )}

          <button
            className="button header-button share-button"
            onClick={() => setSharing(true)}
          >
            Share
          </button>

          <div className="menu-wrapper">
            <button
              className="button header-button"
              aria-label="Board menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(!menuOpen)}
            >
              ⋯
            </button>

            {menuOpen && (
              <div className="popover board-menu" role="menu">
                <p className="popover-title">Menu</p>

                <p className="menu-label">Change background</p>

                <div className="background-picker compact">
                  {[
                    'blue',
                    'orange',
                    'green',
                    'red',
                    'purple',
                    'pink',
                    'lime',
                    'sky',
                    'grey',
                  ].map((name) => (
                    <button
                      key={name}
                      className={
                        'swatch' +
                        (name === board.background ? ' selected' : '')
                      }
                      style={{ background: backgroundColor(name) }}
                      aria-label={name}
                      onClick={() => handleBackground(name)}
                    />
                  ))}
                </div>

                <hr />

                <button
                  className="menu-item"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false)
                    setActivityOpen(true)
                  }}
                >
                  Activity
                </button>

                {isOwner && (
                  <button className="menu-item" role="menuitem" onClick={() => void handleArchive()}>
                    Archive board
                  </button>
                )}

                {isOwner ? (
                  <button
                    className="menu-item danger"
                    role="menuitem"
                    onClick={handleDelete}
                  >
                    Delete board
                  </button>
                ) : (
                  <button
                    className="menu-item"
                    role="menuitem"
                    onClick={handleLeave}
                  >
                    Leave board
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

    <CardsProvider key={board.id} boardId={board.id}>
      <BoardCardSearch /> {/* by Malak */}
      <div className="board-canvas" ref={boardCanvasRef}>
        <BoardLists
          key={listsVersion}
          boardId={board.id}
          chatOpen={chatOpen}
          boardName={board.title}
          onCloseChat={() => setChatOpen(false)}
        />
      </div>
    </CardsProvider>

      <BoardMiniMap scrollRef={boardCanvasRef} />
      
      {!chatOpen && (
        <button
          type="button"
          className="buddy-launcher"
          onClick={() => setChatOpen(true)}
          title="Ask Buddy"
          aria-label="Open Buddy AI assistant"
          aria-expanded={false}
        >
          <Buddy mood="idle" size={44} />
        </button>
      )}

      {activityOpen && <ActivityPanel boardId={board.id} onClose={closeActivity} />}

      {sharing && (
        <ShareDialog
          board={board}
          members={members}
          currentUser={user}
          onClose={closeShare}
          onMembersChanged={(next) =>
            setState((s) => ({
              ...s,
              members: next,
            }))
          }
          onLeft={() => navigate('/')}
        />
      )}

{/* Workflow editor */}
    {workflowSettingsOpen && isOwner && (
      <WorkflowEditor
        boardId={board.id}
        board={board}
        boardColor={backgroundAccent(board.background)}
        onClose={() => setWorkflowSettingsOpen(false)}
        onSaved={handleWorkflowSaved}
        onListsChanged={() => setListsVersion((v) => v + 1)}
      />
    )}
    </main>
  )
}

function BoardTitle({ title, onSave }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(title)

  if (!editing) {
    return (
      <h1 className="board-title">
        <button
          className="board-title-button"
          onClick={() => {
            setDraft(title)
            setEditing(true)
          }}
        >
          {title}
        </button>
      </h1>
    )
  }

  return (
    <input
      className="board-title-input"
      aria-label="Board title"
      value={draft}
      maxLength={100}
      autoFocus
      onFocus={(event) => event.target.select()}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        setEditing(false)
        void onSave(draft)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()

        if (event.key === 'Escape') {
          setDraft(title)
          setEditing(false)
        }
      }}
    />
  )
}

function BoardMiniMap({ scrollRef }) {
  const [position, setPosition] = useState(0)

  const [sizes, setSizes] = useState({
    viewport: 0,
    content: 0,
  })

  const trackRef = useRef(null)
  const dragging = useRef(false)

  useEffect(() => {
    const element = scrollRef.current
    if (!element) return

    function update() {
      setPosition(element.scrollLeft)

      setSizes({
        viewport: element.clientWidth,
        content: element.scrollWidth,
      })
    }

    update()

    element.addEventListener('scroll', update)

    const observer = new ResizeObserver(update)
    observer.observe(element)

    return () => {
      element.removeEventListener('scroll', update)
      observer.disconnect()
    }
  }, [scrollRef])

  if (sizes.content <= sizes.viewport) return null

  const ratio = sizes.viewport / sizes.content
  const thumbWidth = Math.max(20, ratio * 120)
  const maxPosition = sizes.content - sizes.viewport
  const thumbPosition =
    (position / maxPosition) * (120 - thumbWidth)

  function navigateTo(event) {
    const track = trackRef.current
    const element = scrollRef.current

    if (!track || !element) return

    const rect = track.getBoundingClientRect()
    const clickPosition = event.clientX - rect.left
    const percentage = clickPosition / rect.width

    element.scrollLeft = percentage * maxPosition
  }

  function handlePointerMove(event) {
    if (!dragging.current) return

    const track = trackRef.current
    const element = scrollRef.current

    if (!track || !element) return

    const rect = track.getBoundingClientRect()
    const percentage = (event.clientX - rect.left) / rect.width

    element.scrollLeft = Math.max(
      0,
      Math.min(maxPosition, percentage * maxPosition)
    )
  }

  return (
    <div className="board-mini-map">
      <div
        className="board-mini-map-track"
        ref={trackRef}
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) {
            navigateTo(event)
          }
        }}
      >
        <div className="board-mini-map-lists">
          {Array.from({
            length: Math.max(
              1,
              scrollRef.current?.children[0]?.children.length ?? 1
            ),
          }).map((_, index) => (
            <span key={index} />
          ))}
        </div>

        <div
          className="board-mini-map-viewport"
          style={{
            width: `${thumbWidth}px`,
            left: `${thumbPosition}px`,
          }}
          onPointerDown={(event) => {
            event.stopPropagation()
            dragging.current = true
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerMove={handlePointerMove}
          onPointerUp={() => {
            dragging.current = false
          }}
          onPointerCancel={() => {
            dragging.current = false
          }}
        />
      </div>
    </div>
  )
}