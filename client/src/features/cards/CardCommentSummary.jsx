import { useEffect, useRef, useState } from 'react'
import { summarizeComments } from './commentSummaryApi.js'

// On-demand AI summary of a card's saved comments.
// threadVersion changes whenever the visible comment thread changes, so an older
// summary can be marked out of date. Mount with a key per board and card.
export default function CardCommentSummary({ boardId, cardId, threadVersion }) {
  const [state, setState] = useState({ status: 'idle' })
  const [now, setNow] = useState(() => Date.now())
  const controller = useRef(null)
  const latestVersion = useRef(threadVersion)
  latestVersion.current = threadVersion

  // Closing the card, switching cards or logging out unmounts this and cancels the request.
  useEffect(() => () => controller.current?.abort(), [])

  // If the user summarized before initial comments finished loading, adopt the first loaded version
  // so subsequent edits still mark the summary stale without a false warning on initial load.
  useEffect(() => {
    if (threadVersion === null) return
    setState((prev) => ((prev.status === 'done' || prev.status === 'empty') && prev.version === null
      ? { ...prev, version: threadVersion }
      : prev))
  }, [threadVersion])

  const retryAt = state.status === 'error' ? state.retryAt : 0
  useEffect(() => {
    if (!retryAt || retryAt <= Date.now()) return undefined
    const timer = setInterval(() => {
      const current = Date.now()
      setNow(current)
      if (current >= retryAt) clearInterval(timer)
    }, 1000)
    return () => clearInterval(timer)
  }, [retryAt])

  async function generate() {
    if (controller.current) return
    const request = new AbortController()
    controller.current = request
    const version = latestVersion.current
    setState({ status: 'loading' })
    try {
      const { summary, truncated } = await summarizeComments(boardId, cardId, request.signal)
      if (request.signal.aborted) return
      const resolvedVersion = version ?? latestVersion.current
      setState(summary == null
        ? { status: 'empty', version: resolvedVersion }
        : { status: 'done', summary, truncated: Boolean(truncated), version: resolvedVersion })
    } catch (error) {
      if (request.signal.aborted || error.name === 'AbortError') return
      const retryAfter = error.status === 429 || error.status === 503 ? error.retryAfter : 0
      setState({ status: 'error', message: error.message, retryAt: retryAfter ? Date.now() + retryAfter * 1000 : 0 })
      setNow(Date.now())
    } finally {
      if (controller.current === request) controller.current = null
    }
  }

  const { status } = state
  const loading = status === 'loading'
  const stale = (status === 'done' || status === 'empty')
    && state.version !== null
    && threadVersion !== null
    && state.version !== threadVersion
  const waitSeconds = retryAt ? Math.max(0, Math.ceil((retryAt - now) / 1000)) : 0
  const label = status === 'done' ? 'Regenerate' : status === 'error' ? 'Try again' : 'Summarize comments'

  return (
    <section className="tm-summary" aria-labelledby={`tm-summary-${cardId}`}>
      <div className="tm-summary__bar">
        <h4 id={`tm-summary-${cardId}`} className="tm-summary__title">AI summary</h4>
        <button
          type="button"
          className="tm-summary__button"
          onClick={generate}
          disabled={loading || waitSeconds > 0}
          aria-describedby={`tm-summary-note-${cardId}`}
        >
          {loading ? 'Generating…' : label}
        </button>
      </div>
      <p id={`tm-summary-note-${cardId}`} className="tm-summary__note">
        Sends this card’s saved comments to an external AI service. Summaries can be inaccurate.
      </p>

      <div role="status" aria-live="polite" className="tm-summary__live">
        {loading && <p className="tm-summary__muted">Generating summary…</p>}
        {status === 'empty' && <p className="tm-summary__muted">There are no comments to summarize yet.</p>}
        {status === 'done' && (
          <div className="tm-summary__result">
            <p className="tm-summary__label">AI-generated summary</p>
            <p className="tm-summary__text" dir="auto">{state.summary}</p>
            {state.truncated && (
              <p className="tm-summary__muted">This thread is long, so only the most recent comments were summarized.</p>
            )}
          </div>
        )}
        {stale && (
          <p className="tm-summary__stale">
            {status === 'done'
              ? 'Comments have changed since this summary was generated. Regenerate to include them.'
              : 'Comments have been added. Summarize again to include them.'}
          </p>
        )}
      </div>
      {status === 'error' && (
        <p className="tm-summary__error" role="alert">
          {state.message}
          {waitSeconds > 0 && ` You can try again in ${waitSeconds} second${waitSeconds === 1 ? '' : 's'}.`}
        </p>
      )}
    </section>
  )
}
