// Small localStorage cache with expiry, per namespace and size-capped.
// `cached()` serves fresh copies, refetches stale ones, and falls back to a
// stale copy when the network fails, so reopening a trip still works when a
// free service is down (or you're offline).

const PREFIX = 'wander-cache:'
const stores = new Map()

function load(ns) {
  if (!stores.has(ns)) {
    let data = {}
    try {
      data = JSON.parse(localStorage.getItem(PREFIX + ns)) || {}
    } catch {
      /* corrupt or unavailable: start empty */
    }
    stores.set(ns, data)
  }
  return stores.get(ns)
}

function save(ns, max) {
  const data = stores.get(ns)
  const keys = Object.keys(data)
  if (keys.length > max) {
    keys.sort((a, b) => data[a].t - data[b].t)
    for (const k of keys.slice(0, keys.length - max)) delete data[k]
  }
  try {
    localStorage.setItem(PREFIX + ns, JSON.stringify(data))
  } catch {
    // Storage full: drop the oldest half of this namespace and try once more.
    for (const k of Object.keys(data).sort((a, b) => data[a].t - data[b].t).slice(0, Math.ceil(keys.length / 2))) delete data[k]
    try {
      localStorage.setItem(PREFIX + ns, JSON.stringify(data))
    } catch {
      /* give up quietly: the cache is an optimisation */
    }
  }
}

export function peek(ns, key) {
  return load(ns)[key] || null
}

export function put(ns, key, value, max = 50) {
  load(ns)[key] = { t: Date.now(), v: value }
  save(ns, max)
}

/**
 * @param ns      namespace (one localStorage entry each)
 * @param key     cache key within the namespace
 * @param ttlMs   how long a copy counts as fresh
 * @param fetcher () => Promise<value>
 * @param opts    { max: entries kept, keep: (value) => boolean whether to store it }
 */
export async function cached(ns, key, ttlMs, fetcher, { max = 50, keep = () => true } = {}) {
  const hit = peek(ns, key)
  if (hit && Date.now() - hit.t < ttlMs) return hit.v
  try {
    const v = await fetcher()
    if (keep(v)) put(ns, key, v, max)
    return v
  } catch (e) {
    if (hit && e?.name !== 'AbortError') return hit.v // stale beats nothing
    throw e
  }
}

export const HOUR = 3600 * 1000
export const DAY = 24 * HOUR
