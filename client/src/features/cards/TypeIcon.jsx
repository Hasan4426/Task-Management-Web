// cardTypes.js
export const CARD_TYPES = {
  task: { label: 'Task', icon: '✓', color: '#4bade8' },
  bug: { label: 'Bug', icon: '●', color: '#e5493a' },
  story: { label: 'Story', icon: '★', color: '#63ba3c' },
  subtask: { label: 'Subtask', icon: '↳', color: '#4bade8' },
}
export default function TypeIcon({ type = 'task' }) {

  const t = CARD_TYPES[type] || CARD_TYPES.task
  return (
    <span className="tm-type" style={{ background: t.color }} title={t.label}>
      {t.icon}
    </span>
  )
}