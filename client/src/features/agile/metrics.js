const points = items => items.reduce((sum, c) => sum + (c.points ?? 0), 0)
const remaining = card => card && !card.done ? card.points ?? 0 : 0
const day = value => new Date(value).toISOString().slice(0, 10)

export function totals(sprint) {
  return {
    committed: points(sprint.baseline),
    completed: points(sprint.items.filter(c => c.done)),
    unfinished: points(sprint.items.filter(c => !c.done)),
    unestimated: sprint.items.filter(c => c.points == null).length
  }
}

export function burndown(sprint, now = Date.now()) {
  if (!sprint.startedAt) return []
  const start = day(sprint.startedAt)
  const end = day(sprint.completedAt ?? now)
  let value = sprint.baseline.reduce((sum, c) => sum + remaining(c), 0)
  const rows = [{ label: 'At start', value }]
  const events = sprint.events.slice(sprint.startIndex)
  let index = 0
  for (let time = Date.parse(start); time <= Date.parse(end); time += 86400000) {
    const label = day(time)
    while (index < events.length && day(events[index].at) <= label) {
      const { before, after } = events[index++]
      value += remaining(after) - remaining(before)
    }
    rows.push({ label, value })
  }
  return rows
}
