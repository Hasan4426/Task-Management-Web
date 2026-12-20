import React from 'react'

export default function StarButton({ starred, title, onToggle, className = '' }) {
  return (
    <button
      type="button"
      className={`star-button ${starred ? 'starred' : ''} ${className}`}
      aria-label={starred ? `Unstar ${title}` : `Star ${title}`}
      title={starred ? 'Remove from starred boards' : 'Add to starred boards'}
      onClick={onToggle}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z" />
      </svg>
    </button>
  )
}
