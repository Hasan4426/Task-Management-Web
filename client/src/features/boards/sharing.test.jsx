import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ShareDialog from './ShareDialog.jsx'
import InvitationsList from './InvitationsList.jsx'
import BoardSearch from './BoardSearch.jsx'

// Tests for the members & invitations screens and the board search box.
// The server is replaced by a fake fetch: each test says what every request should answer.

const json = (status, data) => new Response(status === 204 ? null : JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json' },
})
const apiError = (status, code, message, fields) => json(status, { error: { code, message, fields } })

// routes: { 'METHOD /path': (body) => Response }. Unknown requests fail the test.
function fakeServer(routes) {
  const fetch = vi.fn(async (url, options = {}) => {
    const path = new URL(url, 'http://localhost').pathname
    const key = `${options.method ?? 'GET'} ${path}`
    const handler = routes[key]
    if (!handler) throw new Error(`Unexpected request: ${key}`)
    return handler(options.body ? JSON.parse(options.body) : undefined, url)
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}
const callsTo = (fetch, method, path) =>
  fetch.mock.calls.filter(([url, options]) => (options?.method ?? 'GET') === method && url.endsWith(path))

const owner = { id: 'u1', name: 'Sama Owner', email: 'sama@example.com', role: 'owner' }
const member = { id: 'u2', name: 'Toqa Member', email: 'toqa@example.com', role: 'member' }
const board = { id: 'b1', title: 'Team board', background: 'blue', role: 'owner' }
const invitation = (id, email, days = 7) => ({
  id, boardId: 'b1', email, status: 'pending',
  createdAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString(),
})

function renderShare(props = {}) {
  const handlers = { onMembersChanged: vi.fn(), onLeft: vi.fn(), onClose: vi.fn() }
  render(<ShareDialog board={board} members={[owner, member]} currentUser={owner} {...handlers} {...props} />)
  return { ...handlers, browser: userEvent.setup() }
}

describe('ShareDialog', () => {
  it('invites several emails at once, one request each', async () => {
    let next = 1
    const fetch = fakeServer({
      'GET /api/boards/b1/invitations': () => json(200, { invitations: [] }),
      'POST /api/boards/b1/invitations': ({ email }) => json(201, { invitation: invitation(`i${next++}`, email) }),
    })
    const { browser } = renderShare()

    await browser.type(screen.getByLabelText('Email addresses'), 'A@example.com, b@example.com; a@example.com')
    await browser.click(screen.getByRole('button', { name: 'Share' }))

    expect(await screen.findByText('2 invitations sent.')).toBeInTheDocument()
    // Lowercased and the repeated address sent only once.
    expect(callsTo(fetch, 'POST', '/api/boards/b1/invitations').map(([, o]) => JSON.parse(o.body).email))
      .toEqual(['a@example.com', 'b@example.com'])
    expect(screen.getByRole('tab', { name: /Pending invitations/ })).toHaveTextContent('2')
    expect(screen.getByLabelText('Email addresses')).toHaveValue('')
  })

  it('sends nothing when one of the emails has a typo', async () => {
    const fetch = fakeServer({ 'GET /api/boards/b1/invitations': () => json(200, { invitations: [] }) })
    const { browser } = renderShare()

    await browser.type(screen.getByLabelText('Email addresses'), 'ok@example.com, bad@@x')
    await browser.click(screen.getByRole('button', { name: 'Share' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Not a valid email: bad@@x')
    expect(callsTo(fetch, 'POST', '/api/boards/b1/invitations')).toHaveLength(0)
  })

  it('keeps the emails that failed in the field, with the reason', async () => {
    fakeServer({
      'GET /api/boards/b1/invitations': () => json(200, { invitations: [] }),
      'POST /api/boards/b1/invitations': ({ email }) => (email === 'old@example.com'
        ? apiError(409, 'ALREADY_INVITED', 'This person already has a pending invitation.', { email: 'Already invited.' })
        : json(201, { invitation: invitation('i1', email) })),
    })
    const { browser } = renderShare()

    await browser.type(screen.getByLabelText('Email addresses'), 'new@example.com, old@example.com')
    await browser.click(screen.getByRole('button', { name: 'Share' }))

    expect(await screen.findByText(/Not sent: old@example.com: Already invited\./)).toHaveTextContent('Invitation sent to new@example.com.')
    expect(screen.getByLabelText('Email addresses')).toHaveValue('old@example.com')
  })

  it('shows a single failed email under the field', async () => {
    fakeServer({
      'GET /api/boards/b1/invitations': () => json(200, { invitations: [] }),
      'POST /api/boards/b1/invitations': () => apiError(409, 'ALREADY_MEMBER', 'Already a member of the board.', { email: 'Already a member.' }),
    })
    const { browser } = renderShare()

    await browser.type(screen.getByLabelText('Email addresses'), 'toqa@example.com')
    await browser.click(screen.getByRole('button', { name: 'Share' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Already a member.')
    expect(screen.getByLabelText('Email addresses')).toHaveAttribute('aria-invalid', 'true')
  })

  it('resends a pending invitation and shows the new expiry date', async () => {
    const later = invitation('i1', 'friend@example.com', 7)
    const fetch = fakeServer({
      'GET /api/boards/b1/invitations': () => json(200, { invitations: [invitation('i1', 'friend@example.com', 1)] }),
      'POST /api/boards/b1/invitations/i1/resend': () => json(200, { invitation: later }),
    })
    const { browser } = renderShare()

    await browser.click(await screen.findByRole('tab', { name: /Pending invitations/ }))
    await browser.click(screen.getByRole('button', { name: 'Resend invitation to friend@example.com' }))

    expect(await screen.findByText('Invitation to friend@example.com extended for 7 more days.')).toBeInTheDocument()
    expect(callsTo(fetch, 'POST', '/invitations/i1/resend')).toHaveLength(1)
    expect(screen.getByText(new RegExp(new Date(later.expiresAt).toLocaleDateString().replace(/[/.]/g, '\\$&'))))
      .toBeInTheDocument()
  })

  it('cancels a pending invitation', async () => {
    fakeServer({
      'GET /api/boards/b1/invitations': () => json(200, { invitations: [invitation('i1', 'friend@example.com')] }),
      'DELETE /api/boards/b1/invitations/i1': () => json(204),
    })
    const { browser } = renderShare()

    await browser.click(await screen.findByRole('tab', { name: /Pending invitations/ }))
    await browser.click(screen.getByRole('button', { name: 'Cancel invite' }))

    // The last invitation is gone, so the dialog goes back to the members tab.
    await waitFor(() => expect(screen.queryByRole('tab', { name: /Pending invitations/ })).not.toBeInTheDocument())
    expect(screen.getByRole('tab', { name: /Board members/ })).toHaveAttribute('aria-selected', 'true')
  })

  it('lets a member leave through the popover, with a confirm step', async () => {
    const fetch = fakeServer({ 'DELETE /api/boards/b1/members/u2': () => json(204) })
    const { browser, onLeft } = renderShare({ board: { ...board, role: 'member' }, currentUser: member })

    // Members don't see the invite form, and the owner's row has no button.
    expect(screen.queryByLabelText('Email addresses')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /options for Sama Owner/ })).not.toBeInTheDocument()

    await browser.click(screen.getByRole('button', { name: 'Member: options for Toqa Member' }))
    await browser.click(screen.getByRole('button', { name: 'Leave board' }))
    expect(screen.getByText('You will lose access to this board until someone invites you again.')).toBeInTheDocument()
    expect(callsTo(fetch, 'DELETE', '/members/u2')).toHaveLength(0) // nothing happens before confirming

    await browser.click(screen.getByRole('button', { name: 'Leave' }))
    await waitFor(() => expect(onLeft).toHaveBeenCalled())
  })

  it('Escape closes the popover first, then the dialog', async () => {
    fakeServer({ 'GET /api/boards/b1/invitations': () => json(200, { invitations: [] }) })
    const { browser, onClose } = renderShare()

    await browser.click(screen.getByRole('button', { name: 'Member: options for Toqa Member' }))
    expect(screen.getByRole('dialog', { name: 'Remove from board' })).toBeInTheDocument()

    await browser.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Remove from board' })).not.toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()

    await browser.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalled()
  })
})

// ---------------------------------------------------------------------------------------------

const myInvitation = (id, title, days) => ({
  ...invitation(id, 'me@example.com', days),
  board: { id: `board-${id}`, title, background: 'green' },
  invitedBy: { id: 'u1', name: 'Sama Owner' },
})

function renderInvitations(list) {
  const handlers = { onAccepted: vi.fn(), onRemoved: vi.fn() }
  render(<InvitationsList invitations={list} {...handlers} />)
  return { ...handlers, browser: userEvent.setup() }
}

describe('InvitationsList', () => {
  it('shows who invited me and when it expires', () => {
    fakeServer({})
    renderInvitations([myInvitation('i1', 'Marketing', 1), myInvitation('i2', 'Trip', 3.5)])

    expect(screen.getByRole('heading', { name: /Invitations/ })).toHaveTextContent('2')
    expect(screen.getAllByText('invited you to join')).toHaveLength(2)
    expect(screen.getByText('Expires tomorrow')).toBeInTheDocument()
    expect(screen.getByText('Expires in 4 days')).toBeInTheDocument()
  })

  it('shows nothing when there are no invitations', () => {
    fakeServer({})
    const { container } = render(<InvitationsList invitations={[]} onAccepted={vi.fn()} onRemoved={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('accepting passes the board to the dashboard', async () => {
    const joined = { id: 'board-i1', title: 'Marketing', role: 'member' }
    fakeServer({ 'POST /api/invitations/i1/accept': () => json(200, { board: joined }) })
    const item = myInvitation('i1', 'Marketing', 7)
    const { browser, onAccepted } = renderInvitations([item])

    await browser.click(screen.getByRole('button', { name: 'Accept invitation to Marketing' }))
    await waitFor(() => expect(onAccepted).toHaveBeenCalledWith(item, joined))
  })

  it('removes an invitation that is no longer available (404)', async () => {
    fakeServer({
      'POST /api/invitations/i1/decline': () => apiError(404, 'INVITATION_NOT_FOUND', 'This invitation is no longer available.'),
    })
    const item = myInvitation('i1', 'Marketing', 7)
    const { browser, onRemoved } = renderInvitations([item])

    await browser.click(screen.getByRole('button', { name: 'Decline invitation to Marketing' }))
    await waitFor(() => expect(onRemoved).toHaveBeenCalledWith(item))
  })

  it('shows other errors only on the invitation they belong to', async () => {
    fakeServer({ 'POST /api/invitations/i1/accept': () => apiError(500, 'INTERNAL_ERROR', 'Something went wrong.') })
    const { browser, onAccepted } = renderInvitations([myInvitation('i1', 'Marketing', 7), myInvitation('i2', 'Trip', 7)])

    await browser.click(screen.getByRole('button', { name: 'Accept invitation to Marketing' }))

    const errors = await screen.findAllByRole('alert')
    expect(errors).toHaveLength(1)
    expect(errors[0]).toHaveTextContent('Something went wrong.')
    const marketing = screen.getByText('Marketing').closest('li')
    expect(within(marketing).getByRole('alert')).toBe(errors[0])
    expect(onAccepted).not.toHaveBeenCalled()
  })
})

// ---------------------------------------------------------------------------------------------

describe('BoardSearch', () => {
  const results = [
    { id: 'aaaaaaaaaaaaaaaaaaaaaaaa', title: 'Team plan', background: 'blue', role: 'owner' },
    { id: 'bbbbbbbbbbbbbbbbbbbbbbbb', title: 'Team shared board', background: 'green', role: 'member' },
  ]

  it('searches after typing and filters to boards shared with me', async () => {
    const fetch = fakeServer({ 'GET /api/boards/search': () => json(200, { boards: results }) })
    const browser = userEvent.setup()
    render(<BoardSearch />)

    await browser.type(screen.getByRole('combobox', { name: 'Search boards and cards' }), 'team')
    const list = await screen.findByRole('listbox', { name: 'Search results' })
    expect(within(list).getAllByRole('option')).toHaveLength(2)
    // Typing 4 letters sends one request (debounce), with the text in the URL.
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0][0]).toContain('/api/boards/search?q=team')

    await browser.click(screen.getByRole('button', { name: 'Shared with me' }))
    expect(screen.getByRole('button', { name: 'Shared with me' })).toHaveAttribute('aria-pressed', 'true')
    const options = within(screen.getByRole('listbox')).getAllByRole('option')
    expect(options).toHaveLength(1)
    expect(options[0]).toHaveTextContent('Team shared board')
  })

  it('opens the highlighted board with the keyboard', async () => {
    fakeServer({ 'GET /api/boards/search': () => json(200, { boards: results }) })
    const browser = userEvent.setup()
    render(<BoardSearch />)

    const input = screen.getByRole('combobox', { name: 'Search boards and cards' })
    await browser.type(input, 'team')
    await screen.findByRole('listbox')
    await browser.keyboard('{ArrowDown}{ArrowDown}{Enter}')

    expect(window.location.hash).toBe('#/b/bbbbbbbbbbbbbbbbbbbbbbbb')
    expect(input).toHaveValue('')
  })

  it('says when nothing matches', async () => {
    fakeServer({ 'GET /api/boards/search': () => json(200, { boards: [results[0]] }) })
    const browser = userEvent.setup()
    render(<BoardSearch />)

    await browser.type(screen.getByRole('combobox', { name: 'Search boards and cards' }), 'team')
    await screen.findByRole('listbox')
    await browser.click(screen.getByRole('button', { name: 'Shared with me' }))
    expect(screen.getByRole('status')).toHaveTextContent('Nothing shared with you matches “team”.')
  })

  it('shows matching cards with their board and list, and opens the board', async () => {
    const card = { id: 'card1', title: 'Team retro notes', listTitle: 'Doing', board: { ...results[1] } }
    fakeServer({ 'GET /api/boards/search': () => json(200, { boards: [], cards: [card] }) })
    const browser = userEvent.setup()
    render(<BoardSearch />)

    await browser.type(screen.getByRole('combobox', { name: 'Search boards and cards' }), 'retro')
    const cards = await screen.findByRole('group', { name: 'Cards' })
    expect(within(cards).getByRole('option')).toHaveTextContent('Team retro notes')
    expect(within(cards).getByRole('option')).toHaveTextContent('Team shared board: Doing')

    await browser.click(within(cards).getByRole('option'))
    expect(window.location.hash).toBe('#/b/bbbbbbbbbbbbbbbbbbbbbbbb')
  })
})
