import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import NotificationBell from './NotificationBell.jsx'
import ThemeToggle from './ThemeToggle.jsx'

const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
const invitation = {
  id: 'inv1',
  invitedBy: { id: 'u2', name: 'Omar Said' },
  board: { id: '0123456789abcdef01234567', title: 'Design Sprint', background: 'pink' },
  expiresAt: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(),
}

beforeEach(() => {
  window.location.hash = '#/'
  window.localStorage.clear()
  delete document.documentElement.dataset.theme
})
afterEach(() => vi.unstubAllGlobals())

describe('NotificationBell', () => {
  it('shows a board invitation with a count, and joining opens the board', async () => {
    const fetch = vi.fn((url, options) => {
      if (url.endsWith('/api/invitations') && options.method === 'GET') return Promise.resolve(json(200, { invitations: [invitation] }))
      if (url.endsWith('/api/invitations/inv1/accept')) return Promise.resolve(json(200, { board: invitation.board }))
      return Promise.reject(new Error(`unexpected ${url}`))
    })
    vi.stubGlobal('fetch', fetch)
    const browser = userEvent.setup()
    render(<NotificationBell />)

    await browser.click(await screen.findByRole('button', { name: 'Notifications, 1 new' }))
    const panel = within(screen.getByRole('dialog', { name: 'Notifications' }))
    expect(panel.getByText('Design Sprint')).toBeInTheDocument()
    await browser.click(panel.getByRole('button', { name: 'Accept invitation to Design Sprint' }))

    await waitFor(() => expect(window.location.hash).toBe('#/b/0123456789abcdef01234567'))
    expect(fetch.mock.calls.some(([url, options]) => url.endsWith('/api/invitations/inv1/accept') && options.method === 'POST')).toBe(true)
  })

  it('declining removes the invitation from the list', async () => {
    vi.stubGlobal('fetch', vi.fn((url, options) => {
      if (url.endsWith('/api/invitations') && options.method === 'GET') return Promise.resolve(json(200, { invitations: [invitation] }))
      if (url.endsWith('/api/invitations/inv1/decline')) return Promise.resolve(json(200, {}))
      return Promise.reject(new Error(`unexpected ${url}`))
    }))
    const browser = userEvent.setup()
    render(<NotificationBell />)
    await browser.click(await screen.findByRole('button', { name: 'Notifications, 1 new' }))
    await browser.click(screen.getByRole('button', { name: 'Decline invitation to Design Sprint' }))
    expect(await screen.findByText(/all caught up/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument()
  })
})

describe('ThemeToggle', () => {
  it('switches between light and dark and remembers the choice', async () => {
    document.documentElement.dataset.theme = 'light'
    const browser = userEvent.setup()
    render(<ThemeToggle />)
    const toggle = screen.getByRole('switch', { name: 'Dark mode' })
    expect(toggle).toHaveAttribute('aria-checked', 'false')

    await browser.click(toggle)
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(window.localStorage.getItem('tm-theme')).toBe('dark')

    await browser.click(toggle)
    expect(document.documentElement.dataset.theme).toBe('light')
  })
})
