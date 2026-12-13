import React from 'react'
import { useAuth } from './features/auth/AuthContext.jsx'
import AuthForm from './features/auth/AuthForm.jsx'
import AppHeader from './components/AppHeader.jsx'
import Dashboard from './features/boards/Dashboard.jsx'
import BoardPage from './features/boards/BoardPage.jsx'
import ProfilePage from './features/profile/ProfilePage.jsx'
import { useRoute } from './router.js'

function SignedInApp() {
  const route = useRoute()
  let page = <Dashboard />
  if (route.name === 'board') page = <BoardPage key={route.boardId} boardId={route.boardId} />
  if (route.name === 'profile') page = <ProfilePage />

  return <div className="app-shell">
    <AppHeader />
    {page}
  </div>
}

export default function App() {
  const { status, error, restore } = useAuth()
  if (status === 'authenticated') return <SignedInApp />

  return <main className="auth-page">
    <div className="auth-panel">
      <h1 className="auth-brand">
        <span className="app-logo-mark" aria-hidden="true"><span /><span /></span>
        Task Management
      </h1>
      {status === 'loading' && <p className="auth-status" role="status">Checking your session…</p>}
      {status === 'unavailable' && <section aria-labelledby="session-error-heading">
        <h2 id="session-error-heading">Unable to check your session</h2>
        <p className="auth-feedback form-error" role="alert">{error}</p>
        <button className="button primary full" type="button" onClick={() => void restore()}>Retry</button>
      </section>}
      {status === 'anonymous' && <>
        {error && <p className="auth-feedback" role="status">{error}</p>}
        <AuthForm />
      </>}
    </div>
  </main>
}
