import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ActivityPanel from './ActivityPanel.jsx'
import CreateBoardPopover from './CreateBoardPopover.jsx'
import Dashboard from './Dashboard.jsx'
import { activityText, timeAgo } from './activityText.js'

const json = (status, data) => new Response(status === 204 ? null : JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json' },
})
const failure = (message) => json(500, { error: { code: 'INTERNAL_ERROR', message } })

function fakeServer(routes) {
  const fetch = vi.fn(async (url, options = {}) => {
    const { pathname, search } = new URL(url, 'http://localhost')
    const key = `${options.method ?? 'GET'} ${pathname}${search}`
    if (!routes[key]) throw new Error(`Unexpected request: ${key}`)
    return routes[key](options.body ? JSON.parse(options.body) : undefined)
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

const board = (id, title, extra = {}) => ({ id, title, background: 'blue', role: 'owner', starred: false, ...extra })
const entry = (id, action, details = {}) => ({
  id, action, details, actor: { id: 'u1', name: 'Mona' }, createdAt: new Date().toISOString(),
})
const dashboardRoutes = (boards, extra = {}) => ({
  'GET /api/boards': () => json(200, { boards }),
  'GET /api/invitations': () => json(200, { invitations: [] }),
  ...extra,
})

afterEach(() => vi.restoreAllMocks())

describe('starred boards', () => {
  it('moves a board between the starred and normal sections', async () => {
    fakeServer(dashboardRoutes([board('b1', 'Alpha'), board('b2', 'Beta')], {
      'PUT /api/boards/b2/star': () => json(204),
      'DELETE /api/boards/b2/star': () => json(204),
    }))
    render(<Dashboard />)
    await userEvent.click(await screen.findByRole('button', { name: 'Star Beta' }))

    const starred = within(screen.getByRole('region', { name: 'Starred boards' }))
    expect(starred.getByRole('link', { name: 'Beta' })).toHaveAttribute('href', '#/b/b2')
    expect(within(screen.getByRole('region', { name: 'Your boards' })).queryByRole('link', { name: 'Beta' })).toBeNull()

    await userEvent.click(starred.getByRole('button', { name: 'Unstar Beta' }))
    expect(screen.queryByRole('region', { name: 'Starred boards' })).toBeNull()
  })

  it('puts the board back when starring fails', async () => {
    fakeServer(dashboardRoutes([board('b1', 'Alpha')], { 'PUT /api/boards/b1/star': () => failure('Try later.') }))
    render(<Dashboard />)
    await userEvent.click(await screen.findByRole('button', { name: 'Star Alpha' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Try later.')
    expect(screen.getByRole('button', { name: 'Star Alpha' })).toBeInTheDocument()
  })
})

describe('archived boards', () => {
  const archivedPath = 'GET /api/boards?archived=true&limit=100'

  it('restores a board and reloads the dashboard', async () => {
    let boards = []
    fakeServer({
      ...dashboardRoutes([]),
      'GET /api/boards': () => json(200, { boards }),
      [archivedPath]: () => json(200, { boards: [board('b1', 'Old plan')] }),
      'POST /api/boards/b1/restore': () => {
        boards = [board('b1', 'Old plan')]
        return json(200, { board: boards[0] })
      },
    })
    render(<Dashboard />)
    await userEvent.click(screen.getByRole('button', { name: 'Show archived boards' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Restore Old plan' }))
    expect(await screen.findByRole('link', { name: 'Old plan' })).toBeInTheDocument()
    expect(screen.getByText('No archived boards.')).toBeInTheDocument()
  })

  it('asks before deleting and hides owner actions from members', async () => {
    const fetch = fakeServer(dashboardRoutes([], {
      [archivedPath]: () => json(200, { boards: [board('b1', 'Mine'), board('b2', 'Theirs', { role: 'member' })] }),
    }))
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(<Dashboard />)
    await userEvent.click(screen.getByRole('button', { name: 'Show archived boards' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Delete Mine' }))
    expect(window.confirm).toHaveBeenCalled()
    expect(fetch.mock.calls.some(([, options]) => options?.method === 'DELETE')).toBe(false)
    expect(screen.queryByRole('button', { name: 'Restore Theirs' })).toBeNull()
  })
})

describe('board templates', () => {
  async function createPlan(loadTemplates, template) {
    let sent
    fakeServer({
      'GET /api/boards/templates': loadTemplates,
      'POST /api/boards': (body) => {
        sent = body
        return json(201, { board: board('b1', body.title) })
      },
    })
    const onCreated = vi.fn()
    render(<CreateBoardPopover onCreated={onCreated} onClose={vi.fn()} />)
    if (template) {
      await userEvent.selectOptions(await screen.findByLabelText('Template'), template)
      expect(screen.getByText(/Lists: To Do, Done\./)).toBeInTheDocument()
    }
    await userEvent.type(screen.getByLabelText(/Board title/), 'Plan')
    await userEvent.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    return sent
  }

  it('sends the chosen template', async () => {
    const templates = [{ id: 'kanban', name: 'Kanban', description: 'A simple flow.', lists: ['To Do', 'Done'] }]
    const sent = await createPlan(() => json(200, { templates }), 'kanban')
    expect(sent).toEqual({ title: 'Plan', background: 'blue', template: 'kanban' })
  })

  it('still creates an empty board when templates cannot load', async () => {
    const sent = await createPlan(() => failure('Down.'))
    expect(sent).toEqual({ title: 'Plan', background: 'blue' })
  })
})

describe('board activity', () => {
  it('shows entries and loads older ones', async () => {
    fakeServer({
      'GET /api/boards/b1/activity': () => json(200, {
        activities: [entry('a3', 'card.moved', { title: 'Report', from: 'To Do', to: 'Done' }), entry('a2', 'member.joined')],
        hasMore: true,
      }),
      'GET /api/boards/b1/activity?before=a2': () => json(200, { activities: [entry('a1', 'board.created')], hasMore: false }),
    })
    render(<ActivityPanel boardId="b1" onClose={vi.fn()} />)
    expect(await screen.findByText(/moved "Report" from To Do to Done/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Show older activity' }))
    expect(await screen.findByText(/created this board/)).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    expect(screen.queryByRole('button', { name: 'Show older activity' })).toBeNull()
  })

  it('retries after an error and closes with Escape', async () => {
    let calls = 0
    fakeServer({
      'GET /api/boards/b1/activity': () => {
        calls += 1
        return calls === 1 ? failure('Try later.') : json(200, { activities: [], hasMore: false })
      },
    })
    const onClose = vi.fn()
    render(<ActivityPanel boardId="b1" onClose={onClose} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Nothing has happened here yet.')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalled()
  })

  it('describes unknown actions and times', () => {
    expect(activityText({ action: 'something.new' })).toBe('updated this board')
    const now = Date.parse('2026-12-20T12:00:00Z')
    expect(timeAgo('2026-12-20T11:59:40Z', now)).toBe('just now')
    expect(timeAgo('2026-12-20T11:30:00Z', now)).toBe('30 min ago')
    expect(timeAgo('2026-12-20T09:00:00Z', now)).toBe('3 h ago')
    expect(timeAgo('2026-12-19T09:00:00Z', now)).toBe('yesterday')
  })
})
