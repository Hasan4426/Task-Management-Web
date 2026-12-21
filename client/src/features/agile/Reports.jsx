import { burndown, totals } from './metrics.js'

const stamp = value => new Date(value).toISOString().replace('T', ' ').slice(0, 19)
const points = c => c ? c.points ?? 'Unestimated' : '—'

function Outcomes({ title, cards }) {
  return <div><h4>{title} ({cards.length})</h4>
    {cards.length ? <ul>{cards.map(c => <li key={c.id}>
      <span>{c.key} {c.title}</span><strong>{points(c)}</strong>
    </li>)}</ul> : <p>None</p>}
  </div>
}

function Chart({ title, rows, velocity = false }) {
  const max = rows.reduce((n, r) => Math.max(n, r.value, r.committed ?? 0), 1)
  function bar(value, color) {
    return <div className="agile-metric"><b>{value}</b>
      <span aria-hidden="true" style={{ width: (100 * value / max) + '%', background: color }} />
    </div>
  }
  return <section><h3>{title}</h3>
    {velocity ? <p>Committed points at actual start vs. completed points at actual close, including work added later.</p>
      : <p>Remaining points at start and at the end of each UTC day. The last day ends at close or the latest refresh.</p>}
    {!rows.length ? <p>No completed sprints yet.</p> :
      <div className="agile-table"><table aria-label={title}>
        <thead><tr><th>{velocity ? 'Sprint' : 'UTC day'}</th>
          {velocity && <th>Committed</th>}<th>{velocity ? 'Completed' : 'Remaining'}</th></tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}><th scope="row">{r.label}</th>
          {velocity && <td>{bar(r.committed, '#8590a2')}</td>}
          <td>{bar(r.value, velocity ? '#216e4e' : '#0c66e4')}</td></tr>)}</tbody>
      </table></div>}
  </section>
}

export default function Reports({ sprint, sprints }) {
  const stats = totals(sprint)
  const velocity = sprints.filter(s => s.state === 'completed')
    .sort((a,b) => Date.parse(a.completedAt) - Date.parse(b.completedAt))
    .map(s => ({ label: s.name, committed: totals(s).committed, value: totals(s).completed }))
  const events = sprint.events.slice(sprint.startIndex)
  return <>
    {sprint.startedAt ? <>
      <h3>Sprint report</h3>
      <p>Started {stamp(sprint.startedAt)} UTC {sprint.completedAt && ' · Closed ' + stamp(sprint.completedAt) + ' UTC'}</p>
      <div className="agile-stats">
        {Object.entries(stats).map(([key, value]) => <div key={key}>
          <strong>{value}</strong> {key} {key === 'unestimated' ? 'cards' : 'points'}
        </div>)}
      </div>
      <p>Done means a status in the Done category. Unestimated cards contribute no points.</p>
      <div className="agile-outcomes">
        <Outcomes title="Completed" cards={sprint.items.filter(c => c.done)} />
        <Outcomes title="Unfinished" cards={sprint.items.filter(c => !c.done)} />
      </div>
      <details><summary>Starting scope ({sprint.baseline.length})</summary>
        <Outcomes title="At start" cards={sprint.baseline} /></details>
      <details><summary>Scope and status changes ({events.length})</summary>
        {events.length ? <ol>{events.map((e, i) => <li key={i}>
          <span>{stamp(e.at)} UTC · {(e.after ?? e.before).title} · {e.kind}</span>
          <span>{points(e.before)} → {points(e.after)}</span>
        </li>)}</ol> : <p>No changes since start.</p>}
      </details>
      <Chart title="Daily burndown" rows={burndown(sprint)} />
    </> : <p>The sprint report and burndown will appear when the sprint starts.</p>}
    <Chart title="Velocity" rows={velocity} velocity />
  </>
}
