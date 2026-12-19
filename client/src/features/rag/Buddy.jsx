import './Buddy.css'

function Buddy({ mood = 'idle', size = 40 }) {
  return (
    <svg
      className={'buddy buddy-' + mood}
      viewBox="0 0 64 64"
      width={size}
      height={size}
      aria-hidden="true"
    >
      <line x1="32" y1="8" x2="32" y2="15" className="buddy-stalk" strokeWidth="3" strokeLinecap="round" />
      <circle className="buddy-antenna" cx="32" cy="6" r="4" />

      <rect className="buddy-body" x="8" y="14" width="48" height="42" rx="19" />
      <rect x="14" y="21" width="36" height="27" rx="13" fill="#ffffff" />

      <g className="buddy-eyes">
        <ellipse className="buddy-eye" cx="25" cy="33" rx="3.5" ry="4.5" fill="#1f2937" />
        <ellipse className="buddy-eye" cx="39" cy="33" rx="3.5" ry="4.5" fill="#1f2937" />
      </g>

      <path
        className="buddy-mouth"
        d="M26 41 Q32 46 38 41"
        stroke="#1f2937"
        strokeWidth="2.5"
        fill="none"
        strokeLinecap="round"
      />

      <circle cx="19" cy="40" r="2.5" fill="#fda4af" opacity="0.8" />
      <circle cx="45" cy="40" r="2.5" fill="#fda4af" opacity="0.8" />
    </svg>
  )
}

export default Buddy