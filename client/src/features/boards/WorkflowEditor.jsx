import React, { useEffect, useMemo, useRef, useState } from 'react'
import { listLists, getStatuses } from '../lists/listsApi.js'
import AddListForm from '../lists/AddListForm.jsx'
import { updateWorkflow } from './boardsApi.js'

const ANY = 'any'

// diagram geometry
const NODE_W = 150
const NODE_H = 44
const GAP = 110
const PAD_X = 150
const ROW_Y = 230
const CANVAS_H = 520
const MM_W = 190
const MM_H = 100

const CATEGORY_LABEL = { todo: 'To Do', inprogress: 'In progress', done: 'Done' }

const uid = () =>
  't' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36)

function categoryKey(category) {
  const raw =
    category && typeof category === 'object'
      ? category.key ?? category.id ?? category.name
      : category
  const s = String(raw ?? '').toLowerCase().replace(/[^a-z]/g, '')
  if (s.includes('progress')) return 'inprogress'
  if (s.includes('done')) return 'done'
  return 'todo'
}

// One node per list (each list has exactly one status), in list order.
function buildNodes(lists, statuses) {
  const byId = new Map(statuses.map((s) => [s.id, s]))
  return [...lists]
    .sort((a, b) => a.position - b.position)
    .filter((l) => l.statusId)
    .map((l) => {
      const s = byId.get(l.statusId)
      return {
        id: l.statusId,
        name: s?.name ?? l.title,
        listTitle: l.title,
        category: categoryKey(s?.category),
      }
    })
}

// Default = Jira's default: "Any status" -> every status.
function buildInitial(board, nodes) {
  const ids = new Set(nodes.map((n) => n.id))
  if (!board.workflowEnabled) {
    return nodes.map((n) => ({
      id: uid(),
      name: n.name,
      fromStatusIds: [ANY],
      toStatusId: n.id,
    }))
  }
  return (board.workflowTransitions ?? [])
    .map((t) => ({
      ...t,
      fromStatusIds: t.fromStatusIds.filter((f) => f === ANY || ids.has(f)),
    }))
    .filter((t) => t.fromStatusIds.length && ids.has(t.toStatusId))
}

/* ---------- small shared pieces ---------- */

function Chip({ node, any }) {
  if (any) return <span className="wf-chip wf-chip--any">Any status</span>
  if (!node) return null
  return <span className={`wf-chip wf-chip--${node.category}`}>{node.name}</span>
}

function StatusSelect({
  nodes,
  value,
  onChange,
  multi = false,
  withAny = false,
  disabledIds = [],
  placeholder = 'Select status',
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return
    const close = (e) => {
      if (!ref.current?.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  const byId = new Map(nodes.map((n) => [n.id, n]))
  const selected = multi ? value : value ? [value] : []

  function pick(id) {
    if (!multi) {
      onChange(id)
      setOpen(false)
      return
    }
    if (id === ANY) return onChange([ANY])
    const base = value.filter((v) => v !== ANY)
    onChange(base.includes(id) ? base.filter((v) => v !== id) : [...base, id])
  }

  const options = [
    ...(withAny ? [{ id: ANY, any: true }] : []),
    ...nodes,
  ]

  return (
    <div className="wf-select-wrap" ref={ref}>
      <button
        type="button"
        className="wf-select"
        onClick={() => setOpen((o) => !o)}
      >
        <span className="wf-select-value">
          {selected.length === 0 && (
            <span className="wf-placeholder">{placeholder}</span>
          )}
          {selected.map((id) =>
            id === ANY ? (
              <Chip key={id} any />
            ) : (
              <Chip key={id} node={byId.get(id)} />
            )
          )}
        </span>
        <span aria-hidden="true">▾</span>
      </button>

      {open && (
        <div className="wf-menu" role="listbox">
          {options.map((opt) => {
            const checked = selected.includes(opt.id)
            const disabled = disabledIds.includes(opt.id)
            return (
              <button
                type="button"
                key={opt.id}
                className="wf-option"
                disabled={disabled}
                onClick={() => pick(opt.id)}
              >
                {multi && (
                  <input
                    type="checkbox"
                    checked={checked}
                    readOnly
                    tabIndex={-1}
                  />
                )}
                <Chip node={opt} any={opt.any} />
                {!multi && checked && <span className="wf-tick">✓</span>}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

function Dialog({ title, onClose, light, children }) {
  return (
    <div className="wf-dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={'wf-dialog' + (light ? ' wf-dialog--light' : '')} role="dialog" aria-modal="true">
        {title && <h2>{title}</h2>}
        {children}
      </div>
    </div>
  )
}

function TransitionDialog({ nodes, preset, existing, onCreate, onCancel }) {
  const [from, setFrom] = useState(preset?.from ? [preset.from] : [])
  const [to, setTo] = useState(preset?.to ?? '')
  const [name, setName] = useState('')

  const key = (f, t) => [...f].sort().join(',') + '>' + t
  const duplicate =
    to &&
    from.length > 0 &&
    existing.some((t) => key(t.fromStatusIds, t.toStatusId) === key(from, to))
  const valid = from.length > 0 && to && name.trim() && !duplicate

  function chooseTo(id) {
    setTo(id)
    setFrom((cur) => cur.filter((f) => f !== id))
  }

  return (
    <Dialog title="Create transition" onClose={onCancel}>
      <p className="wf-dialog-text">
        Transitions connect statuses. They represent actions people take to
        move work items through your workflow. They also appear as drop zones
        when people move cards across your board.
      </p>
      <p className="wf-dialog-text">Required fields are marked with an asterisk <span className="wf-req">*</span></p>

      <div className="wf-from-to">
        <div>
          <label className="wf-label-text">From statuses <span className="wf-req">*</span></label>
          <StatusSelect
            multi
            withAny
            nodes={nodes}
            value={from}
            disabledIds={to ? [to] : []}
            onChange={setFrom}
            placeholder="Select from status"
          />
        </div>
        <span className="wf-arrow">→</span>
        <div>
          <label className="wf-label-text">To status <span className="wf-req">*</span></label>
          <StatusSelect
            nodes={nodes}
            value={to}
            onChange={chooseTo}
            placeholder="Select to status"
          />
        </div>
      </div>

      <label className="wf-label-text">Name <span className="wf-req">*</span></label>
      <input
        className="wf-input"
        value={name}
        maxLength={60}
        placeholder="Give your transition a name"
        onChange={(e) => setName(e.target.value)}
      />
      <p className="wf-hint">Tip: Name your transition as an action people take to move an issue, like "start work" or "merge".</p>
      {duplicate && <p className="wf-error">A transition between these statuses already exists.</p>}

      <div className="wf-dialog-actions">
        <button type="button" className="wf-btn" onClick={onCancel}>Cancel</button>
        <button
          type="button"
          className="wf-btn wf-btn--primary"
          disabled={!valid}
          onClick={() => onCreate({ name, fromStatusIds: from, toStatusId: to })}
        >
          Create
        </button>
      </div>
    </Dialog>
  )
}

/* ---------- right-hand panel ---------- */

function TransitionPanel({ t, nodes, onChange, onDelete }) {
  return (
    <>
      <h3>Transition</h3>
      <p className="wf-panel-sub">Transitions connect statuses as actions that move work through your flow.</p>

      <label className="wf-label-text">Name</label>
      <input
        className="wf-input"
        value={t.name}
        maxLength={60}
        onChange={(e) => onChange({ name: e.target.value })}
      />

      <label className="wf-label-text">From statuses</label>
      <StatusSelect
        multi
        withAny
        nodes={nodes}
        value={t.fromStatusIds}
        disabledIds={[t.toStatusId]}
        onChange={(v) => v.length && onChange({ fromStatusIds: v })}
      />

      <label className="wf-label-text">To status</label>
      <StatusSelect
        nodes={nodes}
        value={t.toStatusId}
        onChange={(id) => {
          const rest = t.fromStatusIds.filter((f) => f !== id)
          onChange({ toStatusId: id, fromStatusIds: rest.length ? rest : [ANY] })
        }}
      />

      <div className="wf-panel-footer">
        <button type="button" className="wf-btn" onClick={onDelete}>🗑 Delete</button>
      </div>
    </>
  )
}

function Collapsible({ title, count, onAdd, children }) {
  const [open, setOpen] = useState(true)
  return (
    <div className="wf-collapsible">
      <div className="wf-collapsible-head">
        <button type="button" onClick={() => setOpen(!open)}>
          <span>{open ? '▾' : '▸'}</span> {title} <b>{count}</b>
        </button>
        {onAdd && (
          <button type="button" className="wf-plus" onClick={onAdd} aria-label={`Add ${title} transition`}>+</button>
        )}
      </div>
      {open && <div className="wf-collapsible-body">{children}</div>}
    </div>
  )
}

function StatusPanel({ node, nodes, transitions, onSelect, onAdd }) {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const incoming = transitions.filter((t) => t.toStatusId === node.id)
  const outgoing = transitions.filter((t) => t.fromStatusIds.includes(node.id))

  const describe = (t) => (
    <button type="button" key={t.id} className="wf-trans-link" onClick={() => onSelect(t.id)}>
      <strong>{t.name || 'Untitled'}</strong>
      <span>
        {t.fromStatusIds.map((f) => (f === ANY ? 'Any status' : byId.get(f)?.name)).join(', ')}
        {' → '}
        {byId.get(t.toStatusId)?.name}
      </span>
    </button>
  )

  return (
    <>
      <h3>Status</h3>
      <p className="wf-panel-sub">Statuses capture the stages of your working process.</p>

      <label className="wf-label-text">Name</label>
      <p className="wf-static"><Chip node={node} /></p>

      <label className="wf-label-text">List</label>
      <p className="wf-static">{node.listTitle}</p>

      <label className="wf-label-text">Category</label>
      <p className="wf-static">{CATEGORY_LABEL[node.category]}</p>

      <label className="wf-label-text">Transitions</label>
      <Collapsible title="Incoming" count={incoming.length} onAdd={() => onAdd({ to: node.id })}>
        {incoming.length ? incoming.map(describe) : <p className="wf-hint">None</p>}
      </Collapsible>
      <Collapsible title="Outgoing" count={outgoing.length} onAdd={() => onAdd({ from: node.id })}>
        {outgoing.length ? outgoing.map(describe) : <p className="wf-hint">None</p>}
      </Collapsible>
    </>
  )
}

/* ---------- text view ---------- */

function TextView({ nodes, transitions, selection, onSelect }) {
  const [closed, setClosed] = useState(new Set())
  const byId = new Map(nodes.map((n) => [n.id, n]))

  const toggle = (id) =>
    setClosed((cur) => {
      const next = new Set(cur)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })

  return (
    <div className="wf-text">
      <div className="wf-text-head">
        <div>Status</div>
        <div>Transitions</div>
      </div>

      {nodes.map((node) => {
        const related = transitions.filter(
          (t) => t.toStatusId === node.id || t.fromStatusIds.includes(node.id)
        )
        const isOpen = !closed.has(node.id)
        const isSel = selection?.kind === 'status' && selection.id === node.id

        return (
          <div key={node.id} className={'wf-text-row' + (isSel ? ' selected' : '')}>
            <div className="wf-text-status" onClick={() => onSelect({ kind: 'status', id: node.id })}>
              <button
                type="button"
                className="wf-icon-btn"
                aria-label="Toggle"
                onClick={(e) => { e.stopPropagation(); toggle(node.id) }}
              >
                {isOpen ? '▾' : '▸'}
              </button>
              <Chip node={node} /> <span className="wf-count">({related.length})</span>
            </div>

            <div className="wf-text-trans">
              {isOpen && related.length === 0 && <p className="wf-hint">No transitions</p>}
              {isOpen && related.map((t) => {
                const isIn = t.toStatusId === node.id
                const tSel = selection?.kind === 'transition' && selection.id === t.id
                return (
                  <div
                    key={t.id}
                    className={'wf-text-trans-item' + (tSel ? ' selected' : '')}
                    onClick={() => onSelect({ kind: 'transition', id: t.id })}
                  >
                    <strong>{t.name || 'Untitled'}</strong>
                    <span className="wf-badge">{isIn ? 'Incoming' : 'Outgoing'}</span>
                    <div className="wf-text-flow">
                      {t.fromStatusIds.map((f) =>
                        f === ANY ? <Chip key={f} any /> : <Chip key={f} node={byId.get(f)} />
                      )}
                      <span>→</span>
                      <Chip node={byId.get(t.toStatusId)} />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}

/* ---------- main component ---------- */

export default function WorkflowEditor({ boardId, board, onClose, onSaved, boardColor, onListsChanged }) {
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [lists, setLists] = useState([])
  const [statuses, setStatuses] = useState([])
  const [transitions, setTransitions] = useState([])
  const [baseline, setBaseline] = useState('[]')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const [viewMode, setViewMode] = useState('diagram')
  const [showLabels, setShowLabels] = useState(true)
  const [zoom, setZoom] = useState(1)
  const [panelOpen, setPanelOpen] = useState(true)
  const [selection, setSelection] = useState(null) // {kind:'transition'|'status', id}
  const [dialog, setDialog] = useState(null) // {type:'transition', preset} | {type:'status'} | {type:'discard'}
  const [allowAny, setAllowAny] = useState(false)
  const [viewport, setViewport] = useState({ left: 0, top: 0, w: 0, h: 0 })

  const canvasRef = useRef(null)
  const miniRef = useRef(null)

  // ----- load -----
  useEffect(() => {
    const controller = new AbortController()
    ;(async () => {
      try {
        const [l, s] = await Promise.all([
          listLists(boardId, controller.signal),
          getStatuses(boardId, controller.signal),
        ])
        if (controller.signal.aborted) return
        const loadedLists = l.lists ?? []
        const loadedStatuses = s.statuses ?? []
        const initial = buildInitial(board, buildNodes(loadedLists, loadedStatuses))
        setLists(loadedLists)
        setStatuses(loadedStatuses)
        setTransitions(initial)
        setBaseline(JSON.stringify(initial))
      } catch (err) {
        if (err.name !== 'AbortError') setLoadError(err.message || 'Could not load the workflow.')
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    })()
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardId])

  const nodes = useMemo(() => buildNodes(lists, statuses), [lists, statuses])
  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes])
  const usedStatusIds = useMemo(
    () => new Set(lists.map((l) => l.statusId).filter(Boolean)),
    [lists]
  )
  const dirty = JSON.stringify(transitions) !== baseline

  // ----- keyboard -----
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && dialog) setDialog(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dialog])

  // ----- canvas scroll tracking (for the minimap) -----
  useEffect(() => {
    const el = canvasRef.current
    if (!el) return
    const update = () =>
      setViewport({ left: el.scrollLeft, top: el.scrollTop, w: el.clientWidth, h: el.clientHeight })
    update()
    el.addEventListener('scroll', update)
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => {
      el.removeEventListener('scroll', update)
      ro.disconnect()
    }
  }, [loading, viewMode, zoom, panelOpen, nodes.length])

  // ----- diagram geometry -----
  const nodeX = (i) => PAD_X + i * (NODE_W + GAP)
  const canvasW = PAD_X + nodes.length * (NODE_W + GAP) + 40

  const geometry = useMemo(() => {
    const index = new Map(nodes.map((n, i) => [n.id, i]))
    const incoming = {}
    const outgoing = {}
    const anyCount = {}
    const edges = []
    const anyPills = []

    for (const t of transitions) {
      const ti = index.get(t.toStatusId)
      if (ti === undefined) continue

      for (const f of t.fromStatusIds) {
        if (f === ANY) {
          anyCount[t.toStatusId] = (anyCount[t.toStatusId] ?? -1) + 1
          anyPills.push({ t, ti, row: anyCount[t.toStatusId] })
          continue
        }
        const si = index.get(f)
        if (si === undefined || si === ti) continue

        const ko = (outgoing[f] = (outgoing[f] ?? -1) + 1)
        const ki = (incoming[t.toStatusId] = (incoming[t.toStatusId] ?? -1) + 1)
        const forward = si < ti
        const h = Math.min(60 + 30 * (Math.abs(ti - si) - 1), 200)
        const sx = nodeX(si) + NODE_W / 2 + ((ko % 3) - 1) * 18
        const tx = nodeX(ti) + NODE_W / 2 + ((ki % 3) - 1) * 18
        const y0 = forward ? ROW_Y : ROW_Y + NODE_H
        const yc = forward ? ROW_Y - h : ROW_Y + NODE_H + h
        const yEnd = forward ? y0 - 2 : y0 + 2

        edges.push({
          key: `${t.id}:${f}`,
          t,
          path: `M ${sx} ${y0} C ${sx} ${yc}, ${tx} ${yc}, ${tx} ${yEnd}`,
          lx: (sx + tx) / 2,
          ly: forward ? y0 - 0.75 * h : y0 + 0.75 * h,
        })
      }
    }
    return { edges, anyPills }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transitions, nodes])

  // ----- mutations -----
  const patchTransition = (id, patch) =>
    setTransitions((cur) => cur.map((t) => (t.id === id ? { ...t, ...patch } : t)))

  function deleteTransition(id) {
    setTransitions((cur) => cur.filter((t) => t.id !== id))
    setSelection(null)
  }

  function createTransition({ name, fromStatusIds, toStatusId }) {
    const t = { id: uid(), name: name.trim(), fromStatusIds, toStatusId }
    setTransitions((cur) => [...cur, t])
    setSelection({ kind: 'transition', id: t.id })
    setPanelOpen(true)
    setDialog(null)
  }

  function handleListCreated(list) {
    setLists((cur) => [...cur, list])
    onListsChanged?.()
    if (allowAny && list.statusId) {
      const name =
        statuses.find((s) => s.id === list.statusId)?.name ?? list.title
      setTransitions((cur) => [
        ...cur,
        { id: uid(), name, fromStatusIds: [ANY], toStatusId: list.statusId },
      ])
    }
    if (list.statusId) setSelection({ kind: 'status', id: list.statusId })
    setAllowAny(false)
    setDialog(null)
  }

  async function handleSave() {
    const unnamed = transitions.find((t) => !t.name.trim())
    if (unnamed) {
      setSelection({ kind: 'transition', id: unnamed.id })
      setPanelOpen(true)
      setError('Every transition needs a name.')
      return
    }
    try {
      setSaving(true)
      setError('')
      const result = await updateWorkflow(
        boardId,
        true,
        transitions.map((t) => ({ ...t, name: t.name.trim() }))
      )
      onSaved?.(result.board)
      onClose()
    } catch (err) {
      setError(err.message || 'Could not save the workflow.')
    } finally {
      setSaving(false)
    }
  }

  // ----- minimap -----
  const stageW = canvasW * zoom
  const stageH = CANVAS_H * zoom
  const mmScale = Math.min(MM_W / stageW, MM_H / stageH)
  const mmW = stageW * mmScale
  const mmH = stageH * mmScale

  function moveViewFromMini(e) {
    const mini = miniRef.current
    const el = canvasRef.current
    if (!mini || !el) return
    const r = mini.getBoundingClientRect()
    el.scrollLeft = (e.clientX - r.left) / mmScale - viewport.w / 2
    el.scrollTop = (e.clientY - r.top) / mmScale - viewport.h / 2
  }

  // ----- render -----
  if (loading || loadError) {
    return (
            <div
                className="wf wf-overlay"
                style={{ '--wf-board-color': boardColor }}
            >
        <div className="wf-loading">
          {loadError ? (
            <>
              <p>{loadError}</p>
              <button className="wf-btn" onClick={onClose}>Close</button>
            </>
          ) : (
            <p>Loading workflow…</p>
          )}
        </div>
      </div>
    )
  }

  const selectedTransition =
    selection?.kind === 'transition' ? transitions.find((t) => t.id === selection.id) : null
  const selectedNode = selection?.kind === 'status' ? nodeById.get(selection.id) : null
  const selectedTransitionId = selectedTransition?.id

  return (
    <div
    className="wf wf-overlay"
    style={{ '--wf-board-color': boardColor }}
    >
      {/* header */}
      <header className="wf-header">
        <div className="wf-title">
          <strong>Workflow for</strong>
          <span className="wf-board-name">{board.title}</span>
        </div>

        <div className="wf-toolbar">
          <button type="button" onClick={() => setDialog({ type: 'status' })}>
            <span>▭</span>Add status
          </button>
          <button
            type="button"
            disabled={nodes.length < 2}
            onClick={() => setDialog({ type: 'transition', preset: null })}
          >
            <span>⤳</span>Add Transition
          </button>
        </div>

        <div className="wf-actions">
          <button
            type="button"
            className="wf-btn wf-btn--primary"
            disabled={!dirty || saving}
            onClick={handleSave}
          >
            {saving ? 'Saving…' : 'Update workflow'}
          </button>
          {dirty ? (
            <button type="button" className="wf-btn" disabled={saving} onClick={() => setDialog({ type: 'discard' })}>
              Discard changes
            </button>
          ) : (
            <button type="button" className="wf-btn" onClick={onClose}>Close</button>
          )}
        </div>
      </header>

      {error && <p className="wf-banner-error" role="alert">{error}</p>}

      <div className="wf-body">
        {/* main area */}
        <section className="wf-main">
          <div className="wf-subbar">
            <div className="wf-tabs">
              <button className={viewMode === 'diagram' ? 'active' : ''} onClick={() => setViewMode('diagram')}>Diagram</button>
              <button className={viewMode === 'text' ? 'active' : ''} onClick={() => setViewMode('text')}>Text</button>
            </div>

            {viewMode === 'diagram' && (
              <label className="wf-check">
                <input
                  type="checkbox"
                  checked={showLabels}
                  onChange={(e) => setShowLabels(e.target.checked)}
                />
                Show transition labels
              </label>
            )}
          </div>

          {viewMode === 'text' ? (
            <TextView
              nodes={nodes}
              transitions={transitions}
              selection={selection}
              onSelect={(s) => { setSelection(s); setPanelOpen(true) }}
            />
          ) : (
            <div className="wf-canvas-wrap">
              <div className="wf-canvas" ref={canvasRef} onClick={() => setSelection(null)}>
                <div className="wf-stage" style={{ width: stageW, height: stageH }}>
                  <div
                    className="wf-scaled"
                    style={{ width: canvasW, height: CANVAS_H, transform: `scale(${zoom})` }}
                  >
                    <svg className="wf-svg" width={canvasW} height={CANVAS_H}>
                      <defs>
                        <marker id="wf-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">
                          <path d="M0 0 L10 5 L0 10 z" fill="context-stroke" />
                        </marker>
                      </defs>

                      {nodes.length > 0 && (
                        <path
                          d={`M 82 ${ROW_Y + NODE_H / 2} L ${nodeX(0) - 3} ${ROW_Y + NODE_H / 2}`}
                          className="wf-edge-line"
                          markerEnd="url(#wf-arrow)"
                        />
                      )}

                      {geometry.edges.map((e) => (
                        <g
                          key={e.key}
                          onClick={(ev) => {
                            ev.stopPropagation()
                            setSelection({ kind: 'transition', id: e.t.id })
                            setPanelOpen(true)
                          }}
                        >
                          <path d={e.path} className="wf-edge-hit" />
                          <path
                            d={e.path}
                            className={'wf-edge-line' + (e.t.id === selectedTransitionId ? ' selected' : '')}
                            markerEnd="url(#wf-arrow)"
                          />
                        </g>
                      ))}

                      {geometry.anyPills.map((p) => {
                        const x = nodeX(p.ti) + NODE_W - 28
                        const y = ROW_Y - 40 - p.row * 30
                        return (
                          <path
                            key={`${p.t.id}:any`}
                            d={`M ${x} ${y + 24} L ${x} ${ROW_Y - 2}`}
                            className={'wf-edge-line' + (p.t.id === selectedTransitionId ? ' selected' : '')}
                            markerEnd="url(#wf-arrow)"
                          />
                        )
                      })}
                    </svg>

                    {/* START */}
                    <div className="wf-start" style={{ left: 38, top: ROW_Y + NODE_H / 2 - 22 }}>START</div>
                    {showLabels && nodes.length > 0 && (
                      <div className="wf-label" style={{ left: (82 + nodeX(0)) / 2, top: ROW_Y + NODE_H / 2 - 18 }}>
                        Create
                      </div>
                    )}

                    {/* transition labels */}
                    {showLabels &&
                      geometry.edges.map((e) => (
                        <div
                          key={`l-${e.key}`}
                          className={'wf-label' + (e.t.id === selectedTransitionId ? ' selected' : '')}
                          style={{ left: e.lx, top: e.ly }}
                          onClick={(ev) => {
                            ev.stopPropagation()
                            setSelection({ kind: 'transition', id: e.t.id })
                            setPanelOpen(true)
                          }}
                        >
                          {e.t.name || 'Untitled'}
                        </div>
                      ))}

                    {/* "Any" pills */}
                    {geometry.anyPills.map((p) => (
                      <div
                        key={`a-${p.t.id}`}
                        className={'wf-label wf-any' + (p.t.id === selectedTransitionId ? ' selected' : '')}
                        style={{ left: nodeX(p.ti) + NODE_W - 28, top: ROW_Y - 28 - p.row * 30 }}
                        onClick={(ev) => {
                          ev.stopPropagation()
                          setSelection({ kind: 'transition', id: p.t.id })
                          setPanelOpen(true)
                        }}
                      >
                        Any
                      </div>
                    ))}

                    {/* statuses */}
                    {nodes.map((n, i) => (
                      <div
                        key={n.id}
                        className={
                          `wf-node wf-node--${n.category}` +
                          (selection?.kind === 'status' && selection.id === n.id ? ' selected' : '')
                        }
                        style={{ left: nodeX(i), top: ROW_Y, width: NODE_W, height: NODE_H }}
                        onClick={(ev) => {
                          ev.stopPropagation()
                          setSelection({ kind: 'status', id: n.id })
                          setPanelOpen(true)
                        }}
                      >
                        {n.name}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* minimap + zoom */}
              <div className="wf-minimap">
                <div className="wf-mm-box" style={{ width: MM_W, height: MM_H }}>
                  <div
                    ref={miniRef}
                    className="wf-mm-content"
                    style={{ width: mmW, height: mmH }}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId)
                      moveViewFromMini(e)
                    }}
                    onPointerMove={(e) => e.buttons === 1 && moveViewFromMini(e)}
                  >
                    {nodes.map((n, i) => (
                      <span
                        key={n.id}
                        className={`wf-mm-node wf-mm-node--${n.category}`}
                        style={{
                          left: nodeX(i) * zoom * mmScale,
                          top: ROW_Y * zoom * mmScale,
                          width: NODE_W * zoom * mmScale,
                          height: NODE_H * zoom * mmScale,
                        }}
                      />
                    ))}
                    <span
                      className="wf-mm-view"
                      style={{
                        left: viewport.left * mmScale,
                        top: viewport.top * mmScale,
                        width: Math.min(viewport.w, stageW) * mmScale,
                        height: Math.min(viewport.h, stageH) * mmScale,
                      }}
                    />
                  </div>
                </div>

                <div className="wf-zoom">
                  <button type="button" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(2)))}>🔍−</button>
                  <input
                    type="range"
                    min="0.4"
                    max="1.6"
                    step="0.05"
                    value={zoom}
                    onChange={(e) => setZoom(Number(e.target.value))}
                    aria-label="Zoom"
                  />
                  <button type="button" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.1).toFixed(2)))}>🔍+</button>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* collapse toggle + panel */}
        <button
          type="button"
          className="wf-panel-toggle"
          aria-label={panelOpen ? 'Collapse panel' : 'Expand panel'}
          onClick={() => setPanelOpen((o) => !o)}
        >
          {panelOpen ? '›' : '‹'}
        </button>

        {panelOpen && (
          <aside className="wf-panel">
            {selectedTransition ? (
              <TransitionPanel
                t={selectedTransition}
                nodes={nodes}
                onChange={(patch) => patchTransition(selectedTransition.id, patch)}
                onDelete={() => deleteTransition(selectedTransition.id)}
              />
            ) : selectedNode ? (
              <StatusPanel
                node={selectedNode}
                nodes={nodes}
                transitions={transitions}
                onSelect={(id) => setSelection({ kind: 'transition', id })}
                onAdd={(preset) => setDialog({ type: 'transition', preset })}
              />
            ) : (
              <>
                <h3>Workflow</h3>
                <p className="wf-panel-sub">
                  Select a status or a transition to see its details. Cards can
                  only move along the transitions defined here.
                </p>
              </>
            )}
          </aside>
        )}
      </div>

      {/* dialogs */}
      {dialog?.type === 'transition' && (
        <TransitionDialog
          nodes={nodes}
          preset={dialog.preset}
          existing={transitions}
          onCreate={createTransition}
          onCancel={() => setDialog(null)}
        />
      )}

      {dialog?.type === 'status' && (
        <Dialog title="Add a status" light onClose={() => setDialog(null)}>
          <label className="wf-check wf-check--light">
            <input type="checkbox" checked={allowAny} onChange={(e) => setAllowAny(e.target.checked)} />
            Allow transitions from any status
          </label>
          <p className="wf-hint wf-hint--light">This adds a new list to your board.</p>
          <AddListForm
            boardId={boardId}
            hasLists={lists.length > 0}
            statuses={statuses}
            usedStatusIds={usedStatusIds}
            onStatusCreated={(s) => setStatuses((cur) => [...cur, s])}
            onCreated={handleListCreated}
          />
          <div className="wf-dialog-actions">
            <button type="button" className="wf-btn wf-btn--light" onClick={() => setDialog(null)}>Cancel</button>
          </div>
        </Dialog>
      )}

      {dialog?.type === 'discard' && (
        <Dialog onClose={() => setDialog(null)}>
          <div className="wf-warning">
            <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 2 1 21h22L12 2z" fill="#f5cd47" />
              <path d="M12 9v5" stroke="#1d2125" strokeWidth="2" strokeLinecap="round" />
              <circle cx="12" cy="17.2" r="1.2" fill="#1d2125" />
            </svg>
            <h2>Are you sure you want to leave?</h2>
          </div>
          <p className="wf-dialog-text">You'll lose any changes you made to your workflow.</p>
          <div className="wf-dialog-actions">
            <button type="button" className="wf-btn" onClick={() => setDialog(null)}>Stay</button>
            <button type="button" className="wf-btn wf-btn--primary" onClick={onClose}>Leave</button>
          </div>
        </Dialog>
      )}
    </div>
  )
}