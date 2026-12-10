// Watches every request to the free services Wander depends on, so you can
// see whether any of them is rate-limiting us (or close to it).
//
//  • record()   logs each request's outcome: ok, limited (429, or a 403 ban),
//               server error, timeout or network failure, and how long it took.
//  • gate()     spaces out requests for services with a strict rate
//               (Nominatim: one per second, across the whole app).
//  • backoff    after a "slow down" answer, calls to that service fail fast for
//               a while (Retry-After, or 60 s), so fallbacks take over instead
//               of hammering it.
//  • summary()  per-service verdicts for the Service status panel.

export const SERVICES = [
  { key: 'nominatim', name: 'Nominatim', use: 'Search fallback, restaurants, opening hours', host: /nominatim\.openstreetmap\.org/, rule: '1 request per second', perSec: 1, spacingMs: 1100 },
  { key: 'photon', name: 'Photon', use: 'Place search', host: /photon\.komoot\.io/, rule: 'Fair use, heavy use is throttled', perMin: 120 },
  { key: 'overpass', name: 'Overpass', use: 'Ideas (hidden gems)', host: /overpass|maps\.mail\.ru/, rule: 'A couple of queries at a time, 10,000 a day', perMin: 20 },
  { key: 'osrm', name: 'OSRM routing', use: 'Routes and travel times', host: /routing\.openstreetmap\.de/, rule: 'Fair use, about 1 request per second', perSec: 2 },
  { key: 'wikipedia', name: 'Wikipedia', use: 'Ideas, photos and summaries', host: /wikipedia\.org/, rule: 'About 200 requests per second', perSec: 50 },
  { key: 'osmapi', name: 'OpenStreetMap API', use: 'Opening hours', host: /api\.openstreetmap\.org/, rule: 'Light use only', perMin: 60 },
  { key: 'weather', name: 'Open-Meteo', use: 'Weather', host: /open-meteo\.com/, rule: '600 a minute, 10,000 a day', perMin: 600 },
  { key: 'tiles', name: 'OSM map tiles', use: 'Map images', host: /tile\.openstreetmap\.org/, rule: 'No bulk downloading' },
]
const BY_KEY = Object.fromEntries(SERVICES.map((s) => [s.key, s]))

export function serviceOf(url) {
  const u = String(url)
  return SERVICES.find((s) => s.host.test(u))?.key || null
}

const WINDOW = 10 * 60 * 1000 // look at the last 10 minutes
const events = Object.fromEntries(SERVICES.map((s) => [s.key, []]))
const blockedUntil = {}
const listeners = new Set()
let version = 0

function emit() {
  version++
  for (const l of listeners) l()
}
export const subscribe = (fn) => (listeners.add(fn), () => listeners.delete(fn))
export const getVersion = () => version

/** How a finished request went. */
export function classify({ status, error, service }) {
  if (error) {
    if (error.name === 'AbortError' && error.message !== 'timeout' && String(error.cause || '') !== 'timeout') return 'aborted'
    if (/timeout/i.test(error.message) || /timeout/i.test(String(error.cause || ''))) return 'timeout'
    return 'network' // includes rate-limit answers the browser hides (no CORS headers)
  }
  if (status === 429) return 'limited'
  // Nominatim and Overpass answer 403 when they've blocked a client for heavy use.
  if (status === 403 && (service === 'nominatim' || service === 'overpass')) return 'limited'
  if (status >= 500) return 'server'
  if (status >= 400) return 'client'
  return 'ok'
}

/** Log a request. `retryAfter` (seconds) comes from the response header, if any. */
export function record(service, { status, ms, error, retryAfter, now = Date.now() }) {
  if (!service || !events[service]) return
  const outcome = classify({ status, error, service })
  if (outcome === 'aborted') return
  const list = events[service]
  list.push({ t: now, outcome, ms: ms == null ? null : Math.round(ms), status: status || null })
  while (list.length && (list.length > 300 || list[0].t < now - WINDOW)) list.shift()
  if (outcome === 'limited') blockedUntil[service] = now + (retryAfter > 0 ? Math.min(retryAfter, 600) : 60) * 1000
  emit()
}

/** Is the service asking us to wait? Returns ms left, or 0. */
export function backoffLeft(service, now = Date.now()) {
  return Math.max(0, (blockedUntil[service] || 0) - now)
}

// One queue per strictly limited service, shared by the whole app.
const queues = {}
export function gate(service, signal) {
  const spacing = BY_KEY[service]?.spacingMs
  if (!spacing) return Promise.resolve()
  const q = (queues[service] ||= { chain: Promise.resolve(), last: 0 })
  const turn = q.chain.then(async () => {
    const waitMs = q.last + spacing - Date.now()
    if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs))
    q.last = Date.now()
  })
  q.chain = turn.catch(() => {})
  return turn.then(() => {
    if (signal?.aborted) throw signal.reason ?? new DOMException('aborted', 'AbortError')
  })
}

/** Most requests seen in any `spanMs` window. */
function peak(times, spanMs) {
  let best = 0
  let i = 0
  for (let j = 0; j < times.length; j++) {
    while (times[j] - times[i] >= spanMs) i++
    best = Math.max(best, j - i + 1)
  }
  return best
}

/** Per-service numbers and a verdict, for the last 10 minutes. */
export function summary(now = Date.now()) {
  return SERVICES.map((s) => {
    const list = events[s.key].filter((e) => e.t >= now - WINDOW)
    const count = (o) => list.filter((e) => e.outcome === o).length
    const ok = list.filter((e) => e.outcome === 'ok')
    const timed = ok.filter((e) => e.ms != null)
    const times = list.map((e) => e.t)
    const perSecPeak = peak(times, 1000)
    const perMinPeak = peak(times, 60000)
    const avgMs = timed.length ? Math.round(timed.reduce((a, e) => a + e.ms, 0) / timed.length) : null
    const limited = count('limited')
    const failed = list.length - ok.length - count('client')
    const lastThree = list.slice(-3)
    const over = (s.perSec && perSecPeak > s.perSec) || (s.perMin && perMinPeak > s.perMin)
    const wait = backoffLeft(s.key, now)

    let state = 'ok'
    let note = ''
    if (!list.length) [state, note] = ['idle', '']
    else if (limited || wait) [state, note] = ['limited', wait ? `Asked us to slow down. Pausing for ${Math.ceil(wait / 1000)} s` : 'Asked us to slow down recently']
    else if (lastThree.length === 3 && lastThree.every((e) => e.outcome !== 'ok' && e.outcome !== 'client')) [state, note] = ['down', 'Last 3 requests failed']
    else if (over) [state, note] = ['over', 'Busier than its usage policy allows']
    else if (failed) [state, note] = ['flaky', `${failed} of ${list.length} failed`]
    else if (avgMs > 4000) [state, note] = ['slow', 'Responding slowly']
    else note = 'Working normally'
    // Failures that hide their reason (no CORS headers) are often rate limits too.
    if ((state === 'down' || state === 'flaky') && count('network')) note += '. Network errors can be hidden rate limits'

    return {
      ...s,
      state,
      note,
      requests: list.length,
      ok: ok.length,
      limited,
      timeouts: count('timeout'),
      network: count('network'),
      server: count('server'),
      avgMs,
      perSecPeak,
      perMinPeak,
      lastStatus: list.at(-1)?.status ?? null,
    }
  })
}

/** The worst state across services, for the header indicator. */
export function overall(rows) {
  const order = ['limited', 'down', 'over', 'flaky', 'slow', 'ok', 'idle']
  return rows.reduce((w, r) => (order.indexOf(r.state) < order.indexOf(w) ? r.state : w), 'idle')
}

/** Test helper. */
export function _reset() {
  for (const k of Object.keys(events)) events[k] = []
  for (const k of Object.keys(blockedUntil)) delete blockedUntil[k]
  for (const k of Object.keys(queues)) delete queues[k]
  emit()
}
