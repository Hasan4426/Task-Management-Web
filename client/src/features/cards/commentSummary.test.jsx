import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CardCommentSummary from './CardCommentSummary.jsx'
import CardComments from './CardComments.jsx'

let realtimeHandlers = {}
vi.mock('./CardsContext.jsx', () => ({ useCards: () => ({ boardId: 'b1' }) }))
vi.mock('../../api/realtime.js', () => ({
  useRealtime: (handlers) => { realtimeHandlers = handlers },
}))

const json = (status, data, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json', ...headers },
})
const apiError = (status, code, message, headers) => json(status, { error: { code, message } }, headers)

// A controllable fake server. Each summary request waits until the test answers it.
function fakeServer({ comments = [] } = {}) {
  const pending = []
  const fetch = vi.fn((url, options = {}) => {
    const path = new URL(url, 'http://localhost').pathname
    const method = options.method ?? 'GET'
    if (method === 'POST' && path.endsWith('/comment-summary')) {
      return new Promise((resolve, reject) => {
        const entry = { path, options, resolve, reject }
        pending.push(entry)
        options.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
      })
    }
    if (method === 'GET' && path.endsWith('/comments')) return Promise.resolve(json(200, { comments }))
    if (method === 'POST' && path.endsWith('/comments')) {
      const { text } = JSON.parse(options.body)
      return Promise.resolve(json(201, { comment: { id: 'new', cardId: 'c1', authorName: 'Me', text, createdAt: new Date().toISOString() } }))
    }
    if (method === 'DELETE' && path.includes('/comments/')) {
      return Promise.resolve(json(200, { message: 'Comment deleted' }))
    }
    throw new Error(`Unexpected request: ${method} ${path}`)
  })
  vi.stubGlobal('fetch', fetch)
  return { fetch, pending, answer: (response, index = pending.length - 1) => pending[index].resolve(response) }
}

const summarizeButton = () => screen.getByRole('button', { name: /summarize comments|regenerate|try again|generating/i })

describe('CardCommentSummary', () => {
  it('requests a summary for the card and shows it as labelled AI output', async () => {
    const server = fakeServer()
    render(<CardCommentSummary boardId="b1" cardId="c1" threadVersion="a" />)
    expect(screen.getByText(/external AI service/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Summarize comments' }))

    expect(screen.getByRole('status')).toHaveTextContent('Generating summary…')
    expect(summarizeButton()).toBeDisabled()
    expect(server.pending).toHaveLength(1)
    expect(server.pending[0].path).toBe('/api/boards/b1/cards/c1/comment-summary')
    expect(server.pending[0].options.headers['X-Requested-With']).toBe('XMLHttpRequest')
    expect(server.pending[0].options.body).toBeUndefined()

    server.answer(json(200, { summary: 'Sam will test login.\n- Mobile bug still open', truncated: false }))
    expect(await screen.findByText('AI-generated summary')).toBeInTheDocument()
    expect(screen.getByText(/Sam will test login\./)).toHaveTextContent('Sam will test login. - Mobile bug still open')
    expect(screen.queryByText(/most recent comments/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Regenerate' })).toBeEnabled()
  })

  it('renders model output as plain text, never HTML', async () => {
    const server = fakeServer()
    const { container } = render(<CardCommentSummary boardId="b1" cardId="c1" threadVersion="a" />)
    await userEvent.click(summarizeButton())
    server.answer(json(200, { summary: '<img src=x onerror=alert(1)> done', truncated: false }))
    expect(await screen.findByText('<img src=x onerror=alert(1)> done')).toBeInTheDocument()
    expect(container.querySelector('img')).toBeNull()
  })

  it('tells the user when only part of a long thread was summarized', async () => {
    const server = fakeServer()
    render(<CardCommentSummary boardId="b1" cardId="c1" threadVersion="a" />)
    await userEvent.click(summarizeButton())
    server.answer(json(200, { summary: 'Recent work.', truncated: true }))
    expect(await screen.findByText(/only the most recent comments were summarized/)).toBeInTheDocument()
  })

  it('explains an empty thread', async () => {
    const server = fakeServer()
    render(<CardCommentSummary boardId="b1" cardId="c1" threadVersion="" />)
    await userEvent.click(summarizeButton())
    server.answer(json(200, { summary: null, truncated: false }))
    expect(await screen.findByText('There are no comments to summarize yet.')).toBeInTheDocument()
    expect(screen.queryByText('AI-generated summary')).not.toBeInTheDocument()
  })

  it('shows a safe error and lets the user retry', async () => {
    const server = fakeServer()
    render(<CardCommentSummary boardId="b1" cardId="c1" threadVersion="a" />)
    await userEvent.click(summarizeButton())
    server.answer(apiError(502, 'AI_SUMMARY_FAILED', 'The summary could not be generated. Please try again.'))
    expect(await screen.findByRole('alert')).toHaveTextContent('The summary could not be generated.')

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    server.answer(json(200, { summary: 'Works now.', truncated: false }))
    expect(await screen.findByText('Works now.')).toBeInTheDocument()
    expect(server.fetch).toHaveBeenCalledTimes(2)
  })

  it('waits for Retry-After before allowing another attempt', async () => {
    const server = fakeServer()
    render(<CardCommentSummary boardId="b1" cardId="c1" threadVersion="a" />)
    await userEvent.click(summarizeButton())
    server.answer(apiError(429, 'RATE_LIMITED', 'You have reached the summary limit. Try again later.', { 'Retry-After': '1' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('You can try again in 1 second.')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeDisabled()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled(), { timeout: 2500 })
  })

  it('does not send duplicate requests while one is running', async () => {
    const server = fakeServer()
    render(<CardCommentSummary boardId="b1" cardId="c1" threadVersion="a" />)
    const button = summarizeButton()
    await userEvent.click(button)
    await userEvent.click(button)
    await userEvent.dblClick(button)
    expect(server.fetch).toHaveBeenCalledTimes(1)
  })

  it('cancels the request when the card closes', async () => {
    const server = fakeServer()
    const { unmount } = render(<CardCommentSummary boardId="b1" cardId="c1" threadVersion="a" />)
    await userEvent.click(summarizeButton())
    const { signal } = server.pending[0].options
    unmount()
    expect(signal.aborted).toBe(true)
  })

  it('never shows a result for a different card', async () => {
    const server = fakeServer()
    const { rerender } = render(<CardCommentSummary key="b1:c1" boardId="b1" cardId="c1" threadVersion="a" />)
    await userEvent.click(summarizeButton())
    const first = server.pending[0]
    rerender(<CardCommentSummary key="b1:c2" boardId="b1" cardId="c2" threadVersion="z" />)
    expect(first.options.signal.aborted).toBe(true)
    first.resolve(json(200, { summary: 'Summary of card one', truncated: false }))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(screen.queryByText('Summary of card one')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Summarize comments' })).toBeEnabled()
  })

  it('marks a summary out of date when comments change, including during generation', async () => {
    const server = fakeServer()
    const { rerender } = render(<CardCommentSummary boardId="b1" cardId="c1" threadVersion="a" />)
    await userEvent.click(summarizeButton())
    server.answer(json(200, { summary: 'Current summary.', truncated: false }))
    await screen.findByText('Current summary.')
    expect(screen.queryByText(/Comments have changed/)).not.toBeInTheDocument()

    rerender(<CardCommentSummary boardId="b1" cardId="c1" threadVersion="a,b" />)
    expect(screen.getByText(/Comments have changed since this summary was generated/)).toBeInTheDocument()

    // A comment arriving while a new summary is generated makes that result out of date too.
    await userEvent.click(screen.getByRole('button', { name: 'Regenerate' }))
    rerender(<CardCommentSummary boardId="b1" cardId="c1" threadVersion="a,b,c" />)
    server.answer(json(200, { summary: 'Newer summary.', truncated: false }))
    await screen.findByText('Newer summary.')
    expect(screen.getByText(/Comments have changed since this summary was generated/)).toBeInTheDocument()
  })
})

describe('CardComments with the summary', () => {
  it('shows the error when comments cannot be loaded', async () => {
    const server = fakeServer()
    server.fetch.mockResolvedValueOnce(apiError(500, 'INTERNAL_ERROR', 'Unable to load comments.'))
    render(<CardComments card={{ id: 'c1' }} />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load comments.')
    expect(screen.queryByText('No comments yet')).not.toBeInTheDocument()
  })

  it('shows comment mutation errors and clears them after a successful retry', async () => {
    const server = fakeServer({ comments: [{ id: 'k1', cardId: 'c1', authorName: 'Hla', text: 'First', createdAt: new Date().toISOString() }] })
    render(<CardComments card={{ id: 'c1' }} />)
    await screen.findByText('First')
    const input = screen.getByPlaceholderText('Add a comment...')
    await userEvent.type(input, 'Second')

    server.fetch.mockResolvedValueOnce(apiError(400, 'VALIDATION_ERROR', 'Invalid comment.'))
    await userEvent.click(screen.getByRole('button', { name: 'Comment' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid comment.')
    expect(input).toHaveValue('Second')

    await userEvent.click(screen.getByRole('button', { name: 'Comment' }))
    await screen.findByText('Second')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    server.fetch.mockResolvedValueOnce(apiError(403, 'FORBIDDEN', 'You can only delete your own comments.'))
    await userEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0])
    expect(await screen.findByRole('alert')).toHaveTextContent('You can only delete your own comments.')
    expect(screen.getByText('First')).toBeInTheDocument()
  })

  it('shows the summary control and marks the summary stale after adding a comment', async () => {
    const server = fakeServer({ comments: [{ id: 'k1', cardId: 'c1', authorName: 'Hla', text: 'First', createdAt: new Date().toISOString() }] })
    render(<CardComments card={{ id: 'c1' }} />)
    await screen.findByText('First')
    await userEvent.click(screen.getByRole('button', { name: 'Summarize comments' }))
    server.answer(json(200, { summary: 'Hla started.', truncated: false }))
    await screen.findByText('Hla started.')

    await userEvent.type(screen.getByPlaceholderText('Add a comment...'), 'Second')
    await userEvent.click(screen.getByRole('button', { name: 'Comment' }))
    expect(await screen.findByText(/Comments have changed since this summary was generated/)).toBeInTheDocument()
  })

  it('marks the summary stale after deleting a comment or receiving a realtime comment event', async () => {
    const server = fakeServer({ comments: [{ id: 'k1', cardId: 'c1', authorName: 'Hla', text: 'First', createdAt: new Date().toISOString() }] })
    render(<CardComments card={{ id: 'c1' }} />)
    await screen.findByText('First')
    await userEvent.click(screen.getByRole('button', { name: 'Summarize comments' }))
    server.answer(json(200, { summary: 'Hla started.', truncated: false }))
    await screen.findByText('Hla started.')

    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText(/Comments have changed since this summary was generated/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Regenerate' }))
    server.answer(json(200, { summary: 'Updated.', truncated: false }))
    await screen.findByText('Updated.')
    expect(screen.queryByText(/Comments have changed/)).not.toBeInTheDocument()

    act(() => {
      realtimeHandlers['comment:created']?.({
        comment: { id: 'k2', cardId: 'c1', authorName: 'Sama', text: 'Live comment', createdAt: new Date().toISOString() },
      })
    })
    expect(await screen.findByText(/Comments have changed since this summary was generated/)).toBeInTheDocument()
  })

  it('does not falsely mark a summary stale if initial comments finish loading afterward', async () => {
    let resolveComments
    const pending = []
    vi.stubGlobal('fetch', vi.fn((url, options = {}) => {
      const path = new URL(url, 'http://localhost').pathname
      const method = options.method ?? 'GET'
      if (method === 'GET' && path.endsWith('/comments')) {
        return new Promise((resolve) => { resolveComments = resolve })
      }
      if (method === 'POST' && path.endsWith('/comment-summary')) {
        return new Promise((resolve) => { pending.push(resolve) })
      }
      throw new Error(`Unexpected request: ${method} ${path}`)
    }))
    render(<CardComments card={{ id: 'c1' }} />)
    await userEvent.click(screen.getByRole('button', { name: 'Summarize comments' }))
    pending[0](json(200, { summary: 'Fresh summary.', truncated: false }))
    await screen.findByText('Fresh summary.')
    resolveComments(json(200, { comments: [{ id: 'k1', cardId: 'c1', authorName: 'Hla', text: 'Loaded late', createdAt: new Date().toISOString() }] }))
    await screen.findByText('Loaded late')
    expect(screen.queryByText(/Comments have changed/)).not.toBeInTheDocument()
  })
})
