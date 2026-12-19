import { useEffect, useRef, useState } from 'react'
import { apiRequest } from '../../api/client.js'
import Reports from './Reports.jsx'
import './agile.css'

export default function Planning({ board, onClose }) {
  const creation = useRef(null)
  const dialog = useRef(null)
  const [data, setData] = useState(null)
  const [selected, select] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const owner = board.role === 'owner'
  const path = '/api/boards/' + board.id + '/sprints'
  const sprint = data?.sprints.find(s => s._id === selected) ?? data?.sprints[0]

  async function load(signal) {
    setBusy(true)
    setError('')
    try {
      const result = await apiRequest(path, { signal })
      if (!signal?.aborted) setData(result)
    } catch (e) {
      if (!signal?.aborted) setError(e.message)
    } finally {
      if (!signal?.aborted) setBusy(false)
    }
  }

  useEffect(() => {
    dialog.current.showModal()
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [path])

  async function write(url, method = 'POST', body) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const result = await apiRequest(path + url, { method, body })
      select(result.sprint._id)
      await load()
      return true
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }

  const available = data?.cards.filter(c => !c.done &&
    !data.sprints.some(s => s.state !== 'completed' && s.items.some(i => i.id === c.id)))
  const active = data?.sprints.some(s => s.state === 'active')
  const closed = sprint?.state === 'completed'

  function rows(cards, remove) {
    return cards.length ? <ul>{cards.map(c => <li key={c.id}>
      <span>{c.key} {c.title} · {c.points ?? 'Unestimated'}{c.done && ' · Done'}</span>
      {owner && <button className="button subtle" disabled={busy}
        aria-label={(remove ? 'Remove ' : 'Add ') + c.title}
        onClick={() => write('/' + sprint._id + '/cards/' + c.id, remove ? 'DELETE' : 'PUT')}>
        {remove ? 'Remove' : 'Add'}
      </button>}
    </li>)}</ul> : <p>No cards here.</p>
  }

  return <dialog ref={dialog} className="agile" aria-label="Sprint planning and reports" onCancel={onClose}>
    <div className="agile-row">
      <h2>Reports · {board.title}</h2>
      <button className="button subtle" disabled={busy} onClick={() => load()}>Refresh</button>
      <button className="button subtle" onClick={onClose}>Close reports</button>
    </div>
    {busy && <p role="status">Loading sprint data…</p>}
    {error && <p role="alert" className="form-error">{error} <button onClick={() => load()}>Retry</button></p>}
    {data && owner && <details open={!sprint}>
      <summary>New sprint</summary>
      <form className="agile-row" onSubmit={async e => {
        e.preventDefault()
        const form = e.currentTarget
        const draft = Object.fromEntries(new FormData(form))
        const key = JSON.stringify(draft)
        if (creation.current?.key !== key) creation.current = { key, requestId: crypto.getRandomValues(new Uint32Array(4)).join('-') }
        if (await write('', 'POST', { ...draft, requestId: creation.current.requestId })) {
          creation.current = null
          form.reset()
          form.parentElement.open = false
        }
      }}>
        <label>Sprint name<input required maxLength={100} name="name" className="text-input" /></label>
        <label>Planned start<input required type="date" name="plannedStart" className="text-input" /></label>
        <label>Planned end<input required type="date" name="plannedEnd" className="text-input" /></label>
        <button className="button primary" disabled={busy}>Create sprint</button>
      </form>
    </details>}
    {data && !sprint && <p>No sprints yet.</p>}
    {sprint && <>
      <div className="agile-row">
        <label>Sprint <select disabled={busy} value={sprint._id} onChange={e => select(e.target.value)}>
          {data.sprints.map(s => <option key={s._id} value={s._id}>{s.name} · {s.state}</option>)}
        </select></label>
        <span>{sprint.plannedStart} – {sprint.plannedEnd}</span>
        {owner && !closed && (sprint.state === 'planned'
          ? <button className="button primary" disabled={busy || active} onClick={() => write('/' + sprint._id + '/start')}>Start sprint</button>
          : <button className="button primary" disabled={busy} onClick={() => {
            if (window.confirm('Close this sprint and freeze its results?')) void write('/' + sprint._id + '/close')
          }}>Close sprint</button>)}
      </div>
      {!closed && <details open={sprint.state === 'planned'}>
        <summary>Plan sprint · {sprint.items.length} cards</summary>
        <h3>In this sprint</h3>{rows(sprint.items, true)}
        <h3>Available tasks and stories</h3>{rows(available, false)}
      </details>}
      <Reports sprint={sprint} sprints={data.sprints} />
    </>}
  </dialog>
}
