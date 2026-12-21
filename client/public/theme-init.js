// Apply the saved or system theme before the first paint.
(() => {
  let theme
  try {
    theme = window.localStorage.getItem('tm-theme')
  } catch {
    // Storage may be unavailable in private mode.
  }
  if (theme !== 'light' && theme !== 'dark') {
    theme = window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  document.documentElement.dataset.theme = theme
  document.documentElement.style.colorScheme = theme
})()
