import React, { useEffect, useState } from 'react'
import Avatar from '../../components/Avatar.jsx'
import { useRealtime } from '../../api/realtime.js'
import { activityText, timeAgo } from './activityText.js'
import { listActivity } from './boardsApi.js'

export default function ActivityPanel({ boardId, onClose }) {
  const [activities, setActivities] = useState([])
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  async function load(before) {
    setLoading(true)
    setError('')
    try {
      const page = await listActivity(boardId, before)
      setActivities((current) => (before ? [...current, ...page.activities] : page.activities))
      setHasMore(page.hasMore)
    } catch (failure) {
      setError(failure.message)
    }
    setLoading(false)
  }

  useEffect(() => {
    load()
  }, [boardId])

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useRealtime({
    'activity:created': ({ activity }) => {
      setActivities((current) => (current.some((a) => a.id === activity.id) ? current : [activity, ...current]))
    },
  }, { boardId })

  const oldestId = activities.at(-1)?.id

  return (
    <aside className="activity-panel" aria-labelledby="activity-heading">
      <div className="activity-header">
        <h2 id="activity-heading">Activity</h2>
        <button type="button" className="icon-button" aria-label="Close activity" onClick={onClose} autoFocus>×</button>
      </div>

      <ol className="activity-list">
        {activities.map((activity) => (
          <li key={activity.id} className="activity-row">
            <Avatar name={activity.actor.name} size="sm" />
            <div>
              <p><strong>{activity.actor.name}</strong> {activityText(activity)}</p>
              <time className="muted" dateTime={activity.createdAt}>{timeAgo(activity.createdAt)}</time>
            </div>
          </li>
        ))}
      </ol>

      {loading && <p role="status" className="muted">Loading activity…</p>}
      {error && (
        <div role="alert" className="form-error">
          {error}{' '}
          <button type="button" className="link-button" onClick={() => load(oldestId)}>Try again</button>
        </div>
      )}
      {!loading && !error && activities.length === 0 && <p className="muted">Nothing has happened here yet.</p>}
      {!loading && !error && hasMore && (
        <button type="button" className="button subtle full" onClick={() => load(oldestId)}>Show older activity</button>
      )}
    </aside>
  )
}
