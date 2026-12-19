export default function Estimate({ card, changeCard }) {
  if (card.parentId || !['task', 'story'].includes(card.type ?? 'task')) return null
  return <label>Story points
    <select value={card.storyPoints ?? ''} onChange={({ target }) =>
      changeCard(card.id, { storyPoints: target.value === '' ? null : Number(target.value) })}>
      <option value="">Unestimated</option>
      {[0, 1, 2, 3, 5, 8, 13, 21].map(n => <option key={n} value={n}>{n}</option>)}
    </select>
  </label>
}
