import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import BoardLists from '../features/lists/BoardLists.jsx'
import { CardsProvider } from '../features/cards/CardsContext.jsx'

const boardId = 'b'.repeat(24)
const id = (letter) => letter.repeat(24)
const statusId = (letter) => `a${letter.repeat(23)}`
const statuses = [
  { id: statusId('1'), name: 'To Do', category: 'todo' },
  { id: statusId('2'), name: 'In Progress', category: 'inprogress' },
  { id: statusId('3'), name: 'Done', category: 'done' },
]
const makeList = (letter, title, position) => ({
  id: id(letter), boardId, title, position, statusId: statusId(letter),
})
const makeCard = (title, listLetter) => ({
  id: `c${id(listLetter).slice(1)}`, key: `TASK-${listLetter}`, title, listId: id(listLetter), statusId: statusId(listLetter),
})
const json = (status, data) => new Response(status === 204 ? null : JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json' },
})
const failure = (status, code, message, fields) => json(status, { error: { code, message, fields } })

function fakeApi(initial, { cards: initialCards = [], firstListError } = {}) {
  let lists = [...initial]
  let cards = [...initialCards]
  let listError = firstListError
  const calls = []
  const boardPath = `/api/boards/${boardId}`
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    const { pathname, searchParams } = new URL(url)
    const method = options.method ?? 'GET'
    const body = options.body ? JSON.parse(options.body) : undefined
    calls.push({ method, path: pathname + (searchParams.size ? `?${searchParams}` : ''), body, headers: options.headers, credentials: options.credentials })
    if (method === 'GET' && pathname === `${boardPath}/statuses`) return json(200, { statuses })
    if (method === 'GET' && pathname === `${boardPath}/cards`) return json(200, { cards })
    if (method === 'GET' && pathname === `${boardPath}/cards/assignees`) return json(200, { assignees: [] })
    if (method === 'GET' && pathname === `${boardPath}/cards/labels`) return json(200, { labels: [] })
    const match = pathname.match(new RegExp(`^${boardPath}/lists(?:/([a-f0-9]{24}))?$`))
    if (!match) return failure(404, 'NOT_FOUND', 'Not found')
    const listId = match[1]

    if (method === 'GET') {
      if (listError) {
        const error = listError
        listError = undefined
        return error
      }
      return json(200, { lists })
    }
    if (method === 'POST') {
      if (!statuses.some((status) => status.id === body.statusId)) {
        return failure(400, 'VALIDATION_ERROR', 'Choose a valid status.')
      }
      if (body.title === 'duplicate-limit') return failure(409, 'LIST_LIMIT_REACHED', 'A board can have at most 50 lists.')
      const list = { ...makeList(String(lists.length + 1), body.title, lists.length), statusId: body.statusId }
      lists = [...lists, list]
      return json(201, { list })
    }
    if (method === 'PATCH') {
      if (body.title === 'boom') return failure(400, 'VALIDATION_ERROR', 'Check the submitted fields.', { title: 'Server says no.' })
      lists = lists.map((list) => (list.id === listId ? { ...list, title: body.title } : list))
      return json(200, { list: lists.find((list) => list.id === listId) })
    }
    if (method === 'DELETE') {
      const targetList = lists.find((list) => list.id === searchParams.get('moveCardsTo'))
      if (!targetList && cards.some((card) => card.listId === listId)) {
        return failure(409, 'LIST_NOT_EMPTY', 'This list still has cards. Choose another list to move them to.')
      }
      if (targetList) {
        cards = cards.map((card) => card.listId === listId
          ? { ...card, listId: targetList.id, statusId: targetList.statusId }
          : card)
      }
      lists = lists.filter((list) => list.id !== listId)
      return json(204)
    }
    return failure(405, 'METHOD', 'nope')
  }))
  return { calls, mutations: () => calls.filter((call) => call.method !== 'GET') }
}

const threeLists = () => [makeList('1', 'To Do', 0), makeList('2', 'In Progress', 1), makeList('3', 'Done', 2)]
const renderLists = (props) => ({
  browser: userEvent.setup(),
  ...render(<CardsProvider boardId={boardId}>
    <div className="board-canvas"><BoardLists boardId={boardId} {...props} /></div>
  </CardsProvider>),
})

async function chooseToDoStatus(browser) {
  await browser.type(screen.getByLabelText('Column status'), 'To Do')
  await browser.click(screen.getByRole('button', { name: /To Do/ }))
}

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
    expect(api.calls).toContainEqual(expect.objectContaining({ method: 'GET', path: `/api/boards/${boardId}/lists`, credentials: 'include' }))
    expect(screen.getByRole('button', { name: '+ Add another list' })).toBeVisible()
  })

  it('invites the first list on an empty board', async () => {
    fakeApi([])
    renderLists()
    expect(await screen.findByRole('button', { name: '+ Add a list' })).toBeVisible()
  })

  it('offers a retry when the lists cannot be loaded', async () => {
    fakeApi([makeList('1', 'To Do', 0)], { firstListError: failure(500, 'INTERNAL_ERROR', 'Temporarily unavailable.') })
    const { browser } = renderLists()
    expect(await screen.findByRole('alert')).toHaveTextContent('Temporarily unavailable')
    await browser.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'To Do' })).toBeVisible()
  })

  it('requires a status, creates a list with it and keeps the form open for the next one', async () => {
    const api = fakeApi([])
    const { browser } = renderLists()
    await browser.click(await screen.findByRole('button', { name: '+ Add a list' }))
    const add = screen.getByRole('button', { name: 'Add list' })
    expect(add).toBeDisabled()
    await browser.type(screen.getByLabelText('List title'), '  Backlog ')
    expect(add).toBeDisabled()
    await chooseToDoStatus(browser)
    await browser.click(add)
    expect(await screen.findByRole('heading', { name: 'Backlog' })).toBeVisible()
    expect(api.mutations()).toMatchObject([{
      method: 'POST', path: `/api/boards/${boardId}/lists`,
      body: { title: 'Backlog', statusId: statusId('1') },
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    }])
    expect(screen.getByLabelText('List title')).toHaveValue('')
  })

  it('shows the server error when a list cannot be created', async () => {
    fakeApi([])
    const { browser } = renderLists()
    await browser.click(await screen.findByRole('button', { name: '+ Add a list' }))
    await browser.type(screen.getByLabelText('List title'), 'duplicate-limit')
    await chooseToDoStatus(browser)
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
    const api = fakeApi(threeLists(), { cards: [makeCard('Card to move', '2')] })
    const onListDeleted = vi.fn()
    const { browser } = renderLists({ onListDeleted })
    expect(await within(await screen.findByRole('region', { name: 'In Progress' })).findByText('Card to move')).toBeVisible()

    const dialog = await openDeleteDialog(browser, 'In Progress')
    expect(within(dialog).getByText('This list will be deleted')).toBeVisible()
    const target = within(dialog).getByLabelText('Cards will be moved to')
    expect([...target.options].map((option) => option.textContent)).toEqual(['To Do', 'Done'])
    expect(target).toHaveValue(id('1'))

    await browser.selectOptions(target, 'Done')
    await browser.click(within(dialog).getByRole('button', { name: 'Delete' }))

    expect(api.mutations()).toMatchObject([{ method: 'DELETE', path: `/api/boards/${boardId}/lists/${id('2')}?moveCardsTo=${id('3')}` }])
    await vi.waitFor(() => expect(screen.queryByRole('heading', { name: 'In Progress' })).not.toBeInTheDocument())
    expect(await within(screen.getByRole('region', { name: 'Done' })).findByText('Card to move')).toBeVisible()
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
    const api = fakeApi([makeList('1', 'Only', 0)], { cards: [makeCard('Still here', '1')] })
    const { browser } = renderLists()
    await screen.findByRole('heading', { name: 'Only' })
    const dialog = await openDeleteDialog(browser, 'Only')
    expect(within(dialog).queryByLabelText('Cards will be moved to')).not.toBeInTheDocument()
    await browser.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Create another list to move them to first')
    expect(api.mutations()).toMatchObject([{ method: 'DELETE', path: `/api/boards/${boardId}/lists/${id('1')}` }])
    expect(screen.getByRole('heading', { name: 'Only' })).toBeVisible()
  })

  it('renders cards in their assigned lists', async () => {
    fakeApi(threeLists(), { cards: [makeCard('First task', '1'), makeCard('Second task', '2')] })
    renderLists()
    const todo = within(await screen.findByRole('region', { name: 'To Do' }))
    const inProgress = within(screen.getByRole('region', { name: 'In Progress' }))
    expect(await todo.findByText('First task')).toBeVisible()
    expect(await inProgress.findByText('Second task')).toBeVisible()
    expect(todo.queryByText('Second task')).not.toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Done' })).getByText('No cards yet')).toBeVisible()
  })
})
