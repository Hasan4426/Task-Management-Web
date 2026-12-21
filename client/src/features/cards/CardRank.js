
export const RANK_STEP = 1000


export function slotFromPointer(container, clientY, draggedId) {//contaior is the list //dragover
  let slot = 0
  for (const element of container.querySelectorAll('[data-card-id]')) {//for all the ids (cards) inside the list
    if (element.dataset.cardId === draggedId) continue // skip the dragged card we dont use it to calculate position
    const box = element.getBoundingClientRect()//get dimintions
    if (clientY > box.top + box.height / 2) slot += 1 //if past half of the current card increase slot (be after it)
  }
  return slot
}

export function rankFor(others, slot) {//relased //slot where we drop
  const before = others[slot - 1]//card before the place we want to drop
  const after = others[slot]//card after where we want to put it

  if (!before && !after) return RANK_STEP //no cards
  if (!before) return after.rank - RANK_STEP //no before so subract from after to be above it
  if (!after) return before.rank + RANK_STEP//no after so add step to be after it
  return (before.rank + after.rank) / 2 //else you are in the middle
}