import React from 'react'
import { useTheme } from '../theme.js'

// Sun, switch and moon, like the mock-ups. It is one switch button for keyboards and screen readers.
export default function ThemeToggle() {
  const { theme, toggleTheme } = useTheme()
  const dark = theme === 'dark'
  return <button type="button" role="switch" aria-checked={dark} aria-label="Dark mode"
    title={dark ? 'Switch to light mode' : 'Switch to dark mode'} className="theme-toggle" onClick={toggleTheme}>
    <svg className="theme-toggle-sun" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
    <span className="theme-toggle-track" aria-hidden="true">
      <span className="theme-toggle-thumb">
        <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" /></svg>
      </span>
    </span>
  </button>
}
