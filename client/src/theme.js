import { useCallback, useEffect, useState } from 'react'

// Light / dark theme. The choice is kept in localStorage and falls back to the
// operating system's setting. The theme is only a `data-theme` attribute on <html>;
// all colours live in theme.css.
const STORAGE_KEY = 'tm-theme'

function storedTheme() {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY)
    return value === 'light' || value === 'dark' ? value : null
  } catch {
    return null
  }
}

export function preferredTheme() {
  return storedTheme() ?? (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
}

export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme
  document.documentElement.style.colorScheme = theme
}

export function useTheme() {
  const [theme, setThemeState] = useState(() => document.documentElement.dataset.theme || preferredTheme())

  useEffect(() => { applyTheme(theme) }, [theme])

  const setTheme = useCallback((next) => {
    try { window.localStorage.setItem(STORAGE_KEY, next) } catch { /* private mode: the choice just isn't remembered */ }
    setThemeState(next)
  }, [])

  return { theme, setTheme, toggleTheme: () => setTheme(theme === 'dark' ? 'light' : 'dark') }
}

// The accent colour (buttons, gradients, header, Buddy...) follows the colour the user picked for the
// board. It is only a `data-accent` attribute on <html>; theme.css turns the name into a hue.
// Pass nothing (or an unknown name) and the app goes back to its default accent.
export function useAccent(name) {
  useEffect(() => {
    const root = document.documentElement
    if (name) root.dataset.accent = name
    else delete root.dataset.accent
    return () => { delete root.dataset.accent }
  }, [name])
}
