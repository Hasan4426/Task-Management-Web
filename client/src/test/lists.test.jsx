import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import BoardLists from './BoardLists.jsx'

const boardId = 'b'.repeat(24)
const id = (letter) => letter.repeat(24)
const makeList = (letter, title, position) => ({
  id: id(letter), boardId, title, position, createdAt: '2026-11-28T10:00:00.000Z', updatedAt: '2026-11-28T10:00:00.000Z',
})
const json = (status, data) => new Response(status === 204 ? null : JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json' },
})
const failure = (status, code, message, fields) => json(status, { error: { code, message, fields } })

// Minimal in-memory stand-in for /api/boards/:boardId/lists.
function fakeApi(initial, { cardsInLists = [] } = {}) {
  let lists = [...initial]
  const calls = []
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    const { pathname, searchParams } = new URL(url)
    const method = options.method ?? 'GET'
    const body = options.body ? JSON.parse(options.body) : undefined
    calls.push({ method, path: pathname + (searchParams.size ? `?${searchParams}` : ''), body, headers: options.headers })
    const match = pathname.match(new RegExp(`^/api/boards/${boardId}/lists(?:/([a-f0-9]{24}))?$`))
    if (!match) return failure(404, 'NOT_FOUND', 'Not found')
    const listId = match[1]

    if (method === 'GET') return json(200, { lists })
    if (method === 'POST') {
      if (body.title === 'duplicate-limit') return failure(409, 'LIST_LIMIT_REACHED', 'A board can have at most 50 lists.')
      const list = makeList(String(lists.length + 1), body.title, lists.length)
      lists = [...lists, list]
      return json(201, { list })
    }
    if (method === 'PATCH') {
      if (body.title === 'boom') return failure(400, 'VALIDATION_ERROR', 'Check the submitted fields.', { title: 'Server says no.' })
      lists = lists.map((list) => (list.id === listId ? { ...list, title: body.title } : list))
      return json(200, { list: lists.find((list) => list.id === listId) })
    }
    if (method === 'DELETE') {
      if (!searchParams.has('moveCardsTo') && cardsInLists.includes(listId)) {
        return failure(409, 'LIST_NOT_EMPTY', 'This list still has cards. Choose another list to move them to.')
      }
      lists = lists.filter((list) => list.id !== listId)
      return json(204)
    }
    return failure(405, 'METHOD', 'nope')
  }))
  return { calls, mutations: () => calls.filter((call) => call.method !== 'GET') }
}

const threeLists = () => [makeList('1', 'To Do', 0), makeList('2', 'In Progress', 1), makeList('3', 'Done', 2)]
const renderLists = (props) => ({ browser: userEvent.setup(), ...render(<div className="board-canvas"><BoardLists boardId={boardId} {...props} /></div>) })

async function openDeleteDialog(browser, title) {
  await browser.click(screen.getByRole('button', { name: `Actions for ${title}` }))
  await browser.click(screen.getByRole('menuitem', { name: 'Delete list' }))
  return screen.getByRole('dialog')
}

describe('board lists', () => {
  it('retrieves the lists of the board in order using credentials', async () => {
    const api = fakeApi(threeLists())
    renderLists()
    expect(screen.getByRole('status')).toHaveTextContent('Loading lists')
    const headings = await screen.findAllByRole('heading', { level: 2 })
    expect(headings.map((heading) => heading.textContent)).toEqual(['To Do', 'In Progress', 'Done'])
    expect(api.calls[0].path).toBe(`/api/boards/${boardId}/lists`)
    expect(fetch.mock.calls[0][1].credentials).toBe('include')
    expect(screen.getByRole('button', { name: '+ Add another list' })).toBeVisible()
  })

  it('invites the first list on an empty board', async () => {
    fakeApi([])
    renderLists()
    expect(await screen.findByRole('button', { name: '+ Add a list' })).toBeVisible()
  })

  it('offers a retry when the lists cannot be loaded', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(failure(500, 'INTERNAL_ERROR', 'Temporarily unavailable.')))
    const { browser } = renderLists()
    expect(await screen.findByRole('alert')).toHaveTextContent('Temporarily unavailable')
    fetch.mockResolvedValueOnce(json(200, { lists: [makeList('1', 'To Do', 0)] }))
    await browser.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'To Do' })).toBeVisible()
  })

  it('creates a list with only the title and keeps the form open for the next one', async () => {
    const api = fakeApi([])
    const { browser } = renderLists()
    await browser.click(await screen.findByRole('button', { name: '+ Add a list' }))
    const add = screen.getByRole('button', { name: 'Add list' })
    expect(add).toBeDisabled()
    await browser.type(screen.getByLabelText('List title'), '  Backlog ')
    await browser.click(add)
    expect(await screen.findByRole('heading', { name: 'Backlog' })).toBeVisible()
    expect(api.mutations()).toMatchObject([{ method: 'POST', path: `/api/boards/${boardId}/lists`, body: { title: 'Backlog' } }])
    expect(api.calls[1].headers['X-Requested-With']).toBe('XMLHttpRequest')
    expect(screen.getByLabelText('List title')).toHaveValue('')
  })

  it('shows the server error when a list cannot be created', async () => {
    fakeApi([])
    const { browser } = renderLists()
    await browser.click(await screen.findByRole('button', { name: '+ Add a list' }))
    await browser.type(screen.getByLabelText('List title'), 'duplicate-limit')
    await browser.click(screen.getByRole('button', { name: 'Add list' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('at most 50 lists')
    expect(screen.queryByRole('heading', { name: 'duplicate-limit' })).not.toBeInTheDocument()
  })

  it('renames a list by editing its title', async () => {
    const api = fakeApi(threeLists())
    const { browser } = renderLists()
    await browser.click(await screen.findByRole('button', { name: 'In Progress' }))
    await browser.clear(screen.getByLabelText('List title'))
    await browser.type(screen.getByLabelText('List title'), ' Doing{Enter}')
    expect(await screen.findByRole('heading', { name: 'Doing' })).toBeVisible()
    expect(api.mutations()).toMatchObject([{ method: 'PATCH', path: `/api/boards/${boardId}/lists/${id('2')}`, body: { title: 'Doing' } }])
  })

  it('does not call the API for an unchanged, empty or cancelled title', async () => {
    const api = fakeApi(threeLists())
    const { browser } = renderLists()
    await browser.click(await screen.findByRole('button', { name: 'To Do' }))
    await browser.type(screen.getByLabelText('List title'), '{Enter}')
    await browser.click(screen.getByRole('button', { name: 'To Do' }))
    await browser.clear(screen.getByLabelText('List title'))
    await browser.type(screen.getByLabelText('List title'), '   {Enter}')
    await browser.click(screen.getByRole('button', { name: 'To Do' }))
    await browser.type(screen.getByLabelText('List title'), ' changed{Escape}')
    expect(screen.getByRole('heading', { name: 'To Do' })).toBeVisible()
    expect(api.mutations()).toEqual([])
  })

  it('restores the old title and reports the error when renaming fails', async () => {
    fakeApi(threeLists())
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
    const { browser } = renderLists()
    await browser.click(await screen.findByRole('button', { name: 'Done' }))
    await browser.clear(screen.getByLabelText('List title'))
    await browser.type(screen.getByLabelText('List title'), 'boom{Enter}')
    await vi.waitFor(() => expect(alert).toHaveBeenCalledWith('Server says no.'))
    expect(screen.getByRole('heading', { name: 'Done' })).toBeVisible()
  })

  it('moves the cards to the list chosen by the user before deleting a list', async () => {
    const api = fakeApi(threeLists())
    const onListDeleted = vi.fn()
    const { browser } = renderLists({ onListDeleted })
    await screen.findByRole('heading', { name: 'In Progress' })

    const dialog = await openDeleteDialog(browser, 'In Progress')
    expect(within(dialog).getByText('This list will be deleted')).toBeVisible()
    const target = within(dialog).getByLabelText('Cards will be moved to')
    expect([...target.options].map((option) => option.textContent)).toEqual(['To Do', 'Done'])
    expect(target).toHaveValue(id('1'))

    await browser.selectOptions(target, 'Done')
    await browser.click(within(dialog).getByRole('button', { name: 'Delete' }))

    expect(api.mutations()).toMatchObject([{ method: 'DELETE', path: `/api/boards/${boardId}/lists/${id('2')}?moveCardsTo=${id('3')}` }])
    await vi.waitFor(() => expect(screen.queryByRole('heading', { name: 'In Progress' })).not.toBeInTheDocument())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(onListDeleted).toHaveBeenCalledWith({ list: expect.objectContaining({ id: id('2') }), movedTo: expect.objectContaining({ id: id('3') }) })
  })

  it('keeps the list when deletion is cancelled', async () => {
    const api = fakeApi(threeLists())
    const { browser } = renderLists()
    await screen.findByRole('heading', { name: 'Done' })
    await openDeleteDialog(browser, 'Done')
    await browser.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await openDeleteDialog(browser, 'Done')
    await browser.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Done' })).toBeVisible()
    expect(api.mutations()).toEqual([])
  })

  it('explains why the only list cannot be deleted while it still has cards', async () => {
    const api = fakeApi([makeList('1', 'Only', 0)], { cardsInLists: [id('1')] })
    const { browser } = renderLists()
    await screen.findByRole('heading', { name: 'Only' })
    const dialog = await openDeleteDialog(browser, 'Only')
    expect(within(dialog).queryByLabelText('Cards will be moved to')).not.toBeInTheDocument()
    await browser.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Create another list to move them to first')
    expect(api.mutations()).toMatchObject([{ method: 'DELETE', path: `/api/boards/${boardId}/lists/${id('1')}` }])
    expect(screen.getByRole('heading', { name: 'Only' })).toBeVisible()
  })

  it('renders the cards supplied by the cards feature inside each list', async () => {
    fakeApi(threeLists())
    renderLists({ renderCards: (list) => <p>cards of {list.title}</p> })
    expect(await screen.findByText('cards of In Progress')).toBeVisible()
    expect(screen.getAllByText(/^cards of/)).toHaveLength(3)
  })
})
