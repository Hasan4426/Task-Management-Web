// Per-user limit on provider-backed summary requests, plus one request in flight per user.
// In memory: correct for the current single-process deployment. Multiple replicas
// would need a shared store.
export function createSummaryQuota({ limit, windowMs, now = Date.now }) {
  const used = new Map() // userId -> timestamps of recent reservations
  const inFlight = new Set()
  let lastSweep = now()

  function recent(userId, time) {
    if (time - lastSweep >= windowMs) {
      lastSweep = time
      for (const [id, timestamps] of used) {
        const active = timestamps.filter((at) => at > time - windowMs)
        if (active.length) used.set(id, active)
        else used.delete(id)
      }
    }
    const kept = (used.get(userId) ?? []).filter((at) => at > time - windowMs)
    if (kept.length) used.set(userId, kept)
    else used.delete(userId)
    return kept
  }

  return {
    // Returns { ok: true, release } or { ok: false, reason, retryAfterSeconds }.
    reserve(userId) {
      if (inFlight.has(userId)) return { ok: false, reason: 'in_progress', retryAfterSeconds: 2 }
      const time = now()
      const times = recent(userId, time)
      if (times.length >= limit) {
        return { ok: false, reason: 'limit', retryAfterSeconds: Math.max(1, Math.ceil((times[0] + windowMs - time) / 1000)) }
      }
      used.set(userId, [...times, time])
      inFlight.add(userId)
      let released = false
      return {
        ok: true,
        release() {
          if (released) return
          released = true
          inFlight.delete(userId)
        },
      }
    },
  }
}
