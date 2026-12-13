import React from 'react'
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../../App.jsx'
import { AuthProvider } from './AuthContext.jsx'
import { apiRequest } from '../../api/client.js'

const user = { id: 'abc123', name: 'Test User', email: 'test@example.com', createdAt: '2026-11-22T14:00:00.000Z' }
const password = ' a long unique passphrase '
const response = (status, data, headers = {}) => new Response(status === 204 ? null : JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json', ...headers },
})
const failure = (status, code, message, fields) => response(status, { error: { code, message, fields } })

function setup(initial = failure(401, 'UNAUTHENTICATED', 'Sign in to continue.'), profileBoards = () => response(200, { boards: [], hasMore: false })) {
  const fetch = vi.fn().mockResolvedValueOnce(initial)
  vi.stubGlobal('fetch', vi.fn((url, options) => {
    if (options.method === 'GET' && url.endsWith('/api/boards')) return Promise.resolve(response(200, { boards: [], page: 1, limit: 50, hasMore: false }))
    if (options.method === 'GET' && url.includes('/api/boards?')) return Promise.resolve(profileBoards(url))
    if (options.method === 'GET' && url.endsWith('/api/invitations')) return Promise.resolve(response(200, { invitations: [] }))
    return fetch(url, options)
  }))
  render(<AuthProvider><App /></AuthProvider>)
  return { fetch, browser: userEvent.setup() }
}
async function fill(browser) {
  await browser.type(await screen.findByLabelText('Email'), user.email)
  await browser.type(screen.getByLabelText('Password'), password)
}

async function openAccount(browser) {
  await browser.click(await screen.findByRole('button', { name: 'Account' }))
  return within(screen.getByRole('dialog', { name: 'Account' }))
}

function mockGoogleIdentity() {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-project.apps.googleusercontent.com')
  const initialize = vi.fn()
  const renderButton = vi.fn(container => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = 'Continue with Google'
    container.append(button)
  })
  vi.stubGlobal('google', { accounts: { id: { initialize, renderButton } } })
  return {
    initialize,
    deliver: credential => initialize.mock.lastCall[0].callback({ credential }),
  }
}

beforeEach(() => vi.stubEnv('VITE_GOOGLE_CLIENT_ID', ''))
afterEach(() => vi.unstubAllEnvs())

describe('authentication UI and API contract', () => {
  it('uses a fresh Google challenge after a rejected credential and signs in on retry', async () => {
    const google = mockGoogleIdentity()
    const { fetch, browser } = setup()
    fetch.mockResolvedValueOnce(response(200, { nonce: 'first-nonce' }))
    await screen.findByRole('button', { name: 'Continue with Google' })
    expect(google.initialize.mock.lastCall[0]).toMatchObject({
      client_id: 'test-project.apps.googleusercontent.com', nonce: 'first-nonce', ux_mode: 'popup',
    })
    expect(fetch.mock.calls[1][0]).toMatch(/\/auth\/google\/challenge$/)
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ mode: 'signin' })
    fetch.mockResolvedValueOnce(failure(400, 'INVALID_GOOGLE_CHALLENGE', 'The Google sign-in expired.'))
    await act(async () => google.deliver('expired-google-token'))
    expect(await screen.findByRole('alert')).toHaveTextContent('The Google sign-in expired.')
    expect(screen.getByRole('button', { name: 'Log in' })).toBeEnabled()

    fetch.mockResolvedValueOnce(response(200, { nonce: 'second-nonce' }))
    await browser.click(screen.getByRole('button', { name: 'Retry Google' }))
    await screen.findByRole('button', { name: 'Continue with Google' })
    expect(google.initialize.mock.lastCall[0].nonce).toBe('second-nonce')
    fetch.mockResolvedValueOnce(response(200, { user: { ...user, googleLinked: true, hasPassword: false } }))
    await act(async () => google.deliver('fresh-google-token'))
    expect(await screen.findByRole('heading', { name: 'Your boards' })).toBeVisible()
    const [url, request] = fetch.mock.lastCall
    expect(url).toMatch(/\/auth\/google$/)
    expect(JSON.parse(request.body)).toEqual({ credential: 'fresh-google-token' })
    expect(request.credentials).toBe('include')
    expect(request.headers['X-Requested-With']).toBe('XMLHttpRequest')

    const account = await openAccount(browser)
    try {
      await browser.click(account.getByRole('link', { name: 'Profile settings' }))
      expect(await screen.findByText('You sign in with Google. Manage your password in your Google Account.')).toBeVisible()
      expect(screen.queryByLabelText('Current password', { exact: true })).not.toBeInTheDocument()
    } finally {
      window.location.hash = ''
    }
  })

  it('links Google from the signed-in profile only with the current password', async () => {
    const google = mockGoogleIdentity()
    const { fetch, browser } = setup(response(200, { user }))
    const account = await openAccount(browser)
    try {
      fetch.mockResolvedValueOnce(response(200, { nonce: 'link-nonce' }))
      await browser.click(account.getByRole('link', { name: 'Profile settings' }))
      await waitFor(() => expect(google.initialize).toHaveBeenCalled())
      expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ mode: 'link' })
      await act(async () => google.deliver('ignored-google-token'))
      expect(fetch).toHaveBeenCalledTimes(2)

      await browser.type(screen.getByLabelText('Current password to link Google'), password)
      fetch.mockResolvedValueOnce(response(200, { user: { ...user, googleLinked: true } }))
      await act(async () => google.deliver('link-google-token'))
      expect(await screen.findByText('Your Google account is linked.')).toBeVisible()
      const [url, request] = fetch.mock.lastCall
      expect(url).toMatch(/\/auth\/me\/google$/)
      expect(JSON.parse(request.body)).toEqual({ credential: 'link-google-token', currentPassword: password })
      expect(screen.queryByLabelText('Current password to link Google')).not.toBeInTheDocument()
      expect(screen.getByLabelText('Current password', { exact: true })).toBeVisible()
    } finally {
      window.location.hash = ''
    }
  })

  it('links to owned and shared boards from the profile and retries a failed page', async () => {
    const owned = { id: '0123456789abcdef01234567', title: 'Team roadmap', role: 'owner', background: 'purple' }
    const shared = { id: '0123456789abcdef01234568', title: 'Launch project', role: 'member', background: 'green' }
    const profileBoards = vi.fn()
      .mockReturnValueOnce(response(200, { boards: [owned], hasMore: true }))
      .mockReturnValueOnce(failure(503, 'UNAVAILABLE', 'Boards temporarily unavailable.'))
      .mockReturnValueOnce(response(200, { boards: [shared], hasMore: false }))
    const { browser } = setup(response(200, { user }), profileBoards)
    const account = await openAccount(browser)
    try {
      await browser.click(account.getByRole('link', { name: 'Profile settings' }))
      const boards = within(await screen.findByRole('region', { name: 'Your boards' }))
      expect(await boards.findByRole('link', { name: 'Team roadmap Owner' })).toHaveAttribute('href', `#/b/${owned.id}`)
      await browser.click(boards.getByRole('button', { name: 'Load more boards' }))
      expect(await boards.findByRole('alert')).toHaveTextContent('Boards temporarily unavailable.')
      expect(boards.getByRole('link', { name: 'Team roadmap Owner' })).toBeVisible()
      await browser.click(boards.getByRole('button', { name: 'Try again' }))
      expect(await boards.findByRole('link', { name: 'Launch project Member' })).toHaveAttribute('href', `#/b/${shared.id}`)
      expect(boards.queryByRole('button', { name: 'Load more boards' })).not.toBeInTheDocument()
      expect(profileBoards.mock.calls.map(([url]) => new URL(url).searchParams.get('page'))).toEqual(['1', '2', '2'])
    } finally {
      window.location.hash = ''
    }
  })

  it('waits for the password change before sending logout from the profile page', async () => {
    const { fetch, browser } = setup(response(200, { user }))
    const account = await openAccount(browser)
    try {
      await browser.click(account.getByRole('link', { name: 'Profile settings' }))
      expect(await screen.findByRole('heading', { name: 'Profile settings' })).toBeVisible()
      await browser.type(screen.getByLabelText('Current password'), password)
      await browser.type(screen.getByLabelText('New password', { exact: true }), 'new-pwd!')
      await browser.type(screen.getByLabelText('Confirm new password'), 'new-pwd!')

      let finish
      fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
      await browser.click(screen.getByRole('button', { name: 'Change password' }))
      expect(fetch.mock.calls[1][0]).toMatch(/\/me\/password$/)
      expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ currentPassword: password, newPassword: 'new-pwd!' })

      const profileAccount = await openAccount(browser)
      await browser.click(profileAccount.getByRole('button', { name: 'Log out' }))
      expect(fetch).toHaveBeenCalledTimes(2)

      fetch.mockResolvedValueOnce(response(204))
      await act(async () => finish(response(204)))
      expect(await screen.findByRole('heading', { name: 'Log in' })).toBeVisible()
      expect(fetch.mock.calls[2][0]).toMatch(/\/auth\/logout$/)
    } finally {
      window.location.hash = ''
    }
  })

  it('restores an existing session using credentials', async () => {
    const { fetch } = setup(response(200, { user }))
    expect(screen.getByRole('status')).toHaveTextContent('Checking your session')
    expect(await screen.findByRole('heading', { name: 'Your boards' })).toBeVisible()
    expect(fetch.mock.calls[0][0]).toBe('http://localhost:3000/api/auth/me')
    expect(fetch.mock.calls[0][1].credentials).toBe('include')
  })

  it('saves only the display name, using the returned profile to update the account', async () => {
    const { fetch, browser } = setup(response(200, { user }))
    const account = await openAccount(browser)
    const name = await account.findByRole('textbox', { name: 'Display name' })
    expect(name).toHaveValue(user.name)
    expect(screen.getByText(user.email)).toBeVisible()
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument()
    await browser.clear(name)
    await browser.type(name, '  Updated User  ')

    let finish
    fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    await browser.dblClick(screen.getByRole('button', { name: 'Save name' }))
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Log out' })).toBeDisabled()
    const [url, options] = fetch.mock.calls[1]
    expect(url).toMatch(/\/api\/auth\/me$/)
    expect(options.method).toBe('PATCH')
    expect(options.credentials).toBe('include')
    expect(options.headers).toEqual({ 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' })
    expect(JSON.parse(options.body)).toEqual({ name: '  Updated User  ' })

    await act(async () => finish(response(200, { user: { ...user, name: 'Updated User' } })))
    expect(await account.findByText('Updated User', { selector: 'strong' })).toBeVisible()
    expect(name).toHaveValue('Updated User')
    expect(account.getByRole('status')).toHaveTextContent('Display name saved.')
  })

  it('updates the signed-in member name on an already-open board', async () => {
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      disconnect() {}
    })
    const board = { id: '0123456789abcdef01234567', title: 'Team board', role: 'member', background: 'blue' }
    const member = { id: user.id, name: user.name, email: user.email, role: 'member' }
    const originalUrl = window.location.href
    window.history.replaceState(null, '', '#/b/' + board.id)
    try {
      const { fetch, browser } = setup(response(200, { user }))
      fetch.mockResolvedValueOnce(response(200, { board, members: [member] }))
      const memberStack = within(await screen.findByRole('list', { name: 'Board members' }))
      expect(memberStack.getByTitle(user.name)).toBeInTheDocument()

      const account = await openAccount(browser)
      const name = account.getByRole('textbox', { name: 'Display name' })
      const updated = { ...user, name: 'Renamed Member' }
      await browser.clear(name)
      await browser.type(name, updated.name)
      fetch.mockResolvedValueOnce(response(200, { user: updated }))
      await browser.click(account.getByRole('button', { name: 'Save name' }))
      expect(await memberStack.findByTitle(updated.name)).toBeInTheDocument()

      await browser.click(screen.getByRole('button', { name: 'Share', exact: true }))
      const share = within(screen.getByRole('dialog', { name: 'Share board' }))
      expect(share.getByText(updated.name + ' (you)')).toBeVisible()
    } finally {
      window.history.replaceState(null, '', originalUrl)
    }
  })

  it('preserves the draft and associates a server validation error with the display-name field', async () => {
    const { fetch, browser } = setup(response(200, { user }))
    const account = await openAccount(browser)
    const name = await account.findByRole('textbox', { name: 'Display name' })
    await browser.clear(name)
    await browser.type(name, '   ')
    const message = 'Enter a name of 1 to 80 characters.'
    fetch.mockResolvedValueOnce(failure(400, 'VALIDATION_ERROR', 'Check the submitted fields.', { name: message }))
    await browser.keyboard('{Enter}')

    expect(await account.findByRole('alert')).toHaveTextContent(message)
    expect(name).toHaveAccessibleDescription(message)
    expect(name).toHaveValue('   ')
    expect(account.getByText(user.name, { selector: 'strong' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Save name' })).toBeEnabled()
  })

  it('returns to login when a profile save finds an expired session', async () => {
    const { fetch, browser } = setup(response(200, { user }))
    const account = await openAccount(browser)
    fetch.mockResolvedValueOnce(failure(401, 'UNAUTHENTICATED', 'Sign in to continue.'))
    await browser.click(account.getByRole('button', { name: 'Save name' }))
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeVisible()
    expect(screen.queryByRole('textbox', { name: 'Display name' })).not.toBeInTheDocument()
  })

  it('waits for a pending name save before restoring a page session', async () => {
    const { fetch, browser } = setup(response(200, { user }))
    const account = await openAccount(browser)
    const name = await account.findByRole('textbox', { name: 'Display name' })
    const updated = { ...user, name: 'Restored User' }
    await browser.clear(name)
    await browser.type(name, updated.name)

    let finish
    fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    await browser.click(screen.getByRole('button', { name: 'Save name' }))
    await act(async () => { window.dispatchEvent(new Event('pageshow')) })
    expect(screen.getByRole('status')).toHaveTextContent('Checking your session')
    expect(fetch).toHaveBeenCalledTimes(2)

    fetch.mockResolvedValueOnce(response(200, { user: updated }))
    await act(async () => finish(response(200, { user: updated })))
    const restoredAccount = await openAccount(browser)
    expect(restoredAccount.getByText(updated.name, { selector: 'strong' })).toBeVisible()
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(fetch.mock.calls[2][1].method).toBe('GET')
  })

  it('shows retry on unavailable restoration instead of claiming the user is signed out', async () => {
    const { fetch, browser } = setup(failure(500, 'INTERNAL_ERROR', 'Temporarily unavailable.'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Temporarily unavailable')
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
    fetch.mockResolvedValueOnce(response(200, { user }))
    await browser.click(screen.getByRole('button', { name: 'Retry', exact: true }))
    expect(await screen.findByRole('heading', { name: 'Your boards' })).toBeVisible()
  })

  it('registers with only contract fields and immediately displays the signed-in account', async () => {
    const { fetch, browser } = setup()
    await browser.click(await screen.findByRole('button', { name: 'Create an account' }))
    await browser.type(screen.getByLabelText('Name'), ' Test User ')
    await fill(browser)
    await browser.type(screen.getByLabelText('Confirm password'), password)
    fetch.mockResolvedValueOnce(response(201, { user }))
    await browser.click(screen.getByRole('button', { name: 'Create account', exact: true }))
    expect(await screen.findByRole('heading', { name: 'Your boards' })).toBeVisible()
    const [url, options] = fetch.mock.calls[1]
    expect(url).toMatch(/\/register$/)
    expect(JSON.parse(options.body)).toEqual({ name: user.name, email: user.email, password })
    expect(options.headers).toEqual({ 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' })
    expect(options.credentials).toBe('include')
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
  })

  it('checks confirmation locally and accepts passwords measured in Unicode code points', async () => {
    const { fetch, browser } = setup()
    await browser.click(await screen.findByRole('button', { name: 'Create an account' }))
    await browser.type(screen.getByLabelText('Name'), user.name)
    await browser.type(screen.getByLabelText('Email'), user.email)
    const passwordInput = screen.getByLabelText('Password')
    const confirmInput = screen.getByLabelText('Confirm password')
    await browser.type(passwordInput, '😀'.repeat(7))
    await browser.click(screen.getByRole('button', { name: 'Create account', exact: true }))
    expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('Confirm password')).toHaveAttribute('aria-invalid', 'true')
    expect(fetch).toHaveBeenCalledTimes(1)

    const minimumPassword = '😀'.repeat(8)
    await browser.clear(passwordInput)
    await browser.type(passwordInput, minimumPassword)
    await browser.type(confirmInput, minimumPassword)
    fetch.mockResolvedValueOnce(response(201, { user }))
    await browser.click(screen.getByRole('button', { name: 'Create account', exact: true }))
    expect(await screen.findByRole('heading', { name: 'Your boards' })).toBeVisible()
    expect(JSON.parse(fetch.mock.calls[1][1].body).password).toBe(minimumPassword)
  })

  it('preserves email and displays server field errors after rejected login', async () => {
    const { fetch, browser } = setup()
    await fill(browser)
    fetch.mockResolvedValueOnce(failure(400, 'VALIDATION_ERROR', 'Check the submitted fields.', { email: 'Email was rejected.' }))
    await browser.click(screen.getByRole('button', { name: 'Log in', exact: true }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Check the submitted fields')
    expect(screen.getByLabelText('Email')).toHaveValue(user.email)
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription('Email was rejected.')
    expect(screen.getByLabelText('Password')).toHaveValue('')
  })

  it('keeps the password when toggling visibility and masks it again on mode change', async () => {
    const { browser } = setup()
    const field = await screen.findByLabelText('Password', { selector: 'input' })
    await browser.type(field, 'eight888')
    expect(field).toHaveAttribute('type', 'password')
    await browser.click(screen.getByRole('button', { name: 'Show password' }))
    expect(field).toHaveAttribute('type', 'text')
    expect(field).toHaveValue('eight888')
    await browser.click(screen.getByRole('button', { name: 'Hide password' }))
    expect(field).toHaveAttribute('type', 'password')
    await browser.click(screen.getByRole('button', { name: 'Show password' }))
    await browser.click(screen.getByRole('button', { name: 'Create an account' }))
    expect(screen.getByLabelText('Password', { selector: 'input' })).toHaveAttribute('type', 'password')
  })

  it('prevents duplicate login submissions and displays generic credential errors', async () => {
    const { fetch, browser } = setup()
    await fill(browser)
    let finish
    fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    await browser.dblClick(screen.getByRole('button', { name: 'Log in', exact: true }))
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: 'Please wait…' })).toBeDisabled()
    await act(async () => finish(failure(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.')))
    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect.')
  })

  it('honors Retry-After and keeps login and registration limits separate', async () => {
    const { fetch, browser } = setup()
    await fill(browser)
    fetch.mockResolvedValueOnce(response(429, { error: { code: 'RATE_LIMITED', message: 'Too many attempts.' } }, { 'Retry-After': '120' }))
    await browser.click(screen.getByRole('button', { name: 'Log in', exact: true }))
    expect(await screen.findByRole('status')).toHaveTextContent('Try again in 120 seconds')
    expect(screen.getByRole('button', { name: 'Log in', exact: true })).toBeDisabled()
    await browser.click(screen.getByRole('button', { name: 'Create an account' }))
    expect(screen.getByRole('button', { name: 'Create account', exact: true })).toBeEnabled()
    await browser.click(screen.getByRole('button', { name: 'Log in', exact: true }))
    expect(screen.getByRole('button', { name: 'Log in', exact: true })).toBeDisabled()
  })

  it('directs a partially successful registration to login', async () => {
    const { fetch, browser } = setup()
    await browser.click(await screen.findByRole('button', { name: 'Create an account' }))
    await browser.type(screen.getByLabelText('Name'), user.name)
    await fill(browser)
    await browser.type(screen.getByLabelText('Confirm password'), password)
    fetch.mockResolvedValueOnce(failure(503, 'ACCOUNT_CREATED_LOGIN_REQUIRED', 'Your account was created.'))
    await browser.click(screen.getByRole('button', { name: 'Create account', exact: true }))
    expect(await screen.findByRole('status')).toHaveTextContent('Your account was created. Please log in')
    expect(screen.queryByLabelText('Confirm password')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toHaveValue(user.email)
  })

  it('retains the account on failed logout, then clears it after a successful 204 response', async () => {
    const { fetch, browser } = setup(response(200, { user }))
    fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await browser.click(await screen.findByRole('button', { name: 'Account' }))
    await browser.click(await screen.findByRole('button', { name: 'Log out' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Logout was not confirmed')
    expect(screen.getByRole('heading', { name: 'Your boards' })).toBeVisible()
    fetch.mockResolvedValueOnce(response(204))
    await browser.click(screen.getByRole('button', { name: 'Retry logout' }))
    expect(await screen.findByLabelText('Password')).toBeVisible()
    expect(screen.queryByText(user.email)).not.toBeInTheDocument()
    expect(fetch.mock.calls[2][0]).toMatch(/\/logout$/)
    expect(fetch.mock.calls[2][1].headers['X-Requested-With']).toBe('XMLHttpRequest')
  })

  it('clears the account on a protected API 401 without an automatic login loop', async () => {
    const { fetch } = setup(response(200, { user }))
    await screen.findByRole('heading', { name: 'Your boards' })
    fetch.mockResolvedValueOnce(failure(401, 'UNAUTHENTICATED', 'Sign in to continue.'))
    await act(async () => { await expect(apiRequest('/api/protected')).rejects.toMatchObject({ status: 401 }) })
    expect(await screen.findByLabelText('Password')).toBeVisible()
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
  })
})
