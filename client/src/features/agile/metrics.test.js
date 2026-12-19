import { expect, test } from 'vitest'
import { burndown, totals } from './metrics.js'

test('UTC midnight separates days, including scope, reopening and late delivery', () => {
  const a = { points: 5, done: false }
  const b = { points: 3, done: false }
  const done = { ...a, done: true }
  const late = { points: 8, done: false }
  const sprint = {
    startedAt: '2026-12-31T23:00:00Z', completedAt: '2027-01-02T00:00:00Z',
    baseline: [a,b], items: [done,b,{ ...late, done: true },{ points: null },{ points: 0 }],
    startIndex: 1, events: [
      { after: a },
      { at: '2027-01-01T01:59:59.999+02:00', before: a, after: done },
      { at: '2027-01-01T02:00:00+02:00', before: done, after: a },
      { at: '2027-01-01T10:00:00Z', after: late },
      { at: '2027-01-02T00:00:00Z', before: late, after: { ...late, done: true } },
      { at: '2027-01-02T00:00:00Z', before: a, after: done }
    ]
  }
  expect(burndown(sprint).map(r => r.value)).toEqual([8,3,16,3])
  expect(totals(sprint)).toEqual({ committed: 8, completed: 13, unfinished: 3, unestimated: 1 })
})

test('empty sprint and days without events remain visible', () => {
  const s = { startedAt: '2026-02-28', baseline: [], items: [], events: [], startIndex: 0 }
  expect(burndown(s, '2026-03-01').map(r => r.value)).toEqual([0,0,0])
})
