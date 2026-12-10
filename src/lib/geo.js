// Small geometry + formatting helpers. Points are { lat, lng }.

const R_KM = 6371

export function haversine(a, b) {
  const toRad = (d) => (d * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R_KM * Math.asin(Math.sqrt(s))
}

// Pick at most `max` evenly spaced points from a line (always keeps both ends).
export function samplePoints(line, max) {
  if (line.length <= max) return line
  const out = []
  for (let i = 0; i < max; i++) {
    out.push(line[Math.round((i * (line.length - 1)) / (max - 1))])
  }
  return out
}

// Rough travel speeds (km/h) and a "roads aren't straight" factor for estimates.
export const SPEED = { car: 50, foot: 4.8 }
const WIND = 1.3

export function kmToMin(km, mode) {
  return ((km * WIND) / SPEED[mode]) * 60
}

export function pathKm(points) {
  let km = 0
  for (let i = 1; i < points.length; i++) km += haversine(points[i - 1], points[i])
  return km
}

/**
 * Cheapest place to insert `p` into the waypoint list [start, ...stops, end?].
 * Returns the index into the *stops* array and the extra distance in km.
 * With `openEnd` (no end point) appending after the last waypoint is allowed.
 */
export function cheapestInsertion(waypoints, p, openEnd) {
  if (waypoints.length === 0) return { index: 0, extraKm: 0 }
  let best = { index: 0, extraKm: Infinity }
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i]
    const b = waypoints[i + 1]
    const extra = haversine(a, p) + haversine(p, b) - haversine(a, b)
    if (extra < best.extraKm) best = { index: i, extraKm: extra }
  }
  if (openEnd || waypoints.length === 1) {
    const extra = haversine(waypoints[waypoints.length - 1], p)
    if (extra < best.extraKm) best = { index: waypoints.length - 1, extraKm: extra }
  }
  return best
}

// Deterministic pseudo-random number in [0,1) from a string — lets us
// "shuffle" suggestions reproducibly per seed.
export function seededRandom(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  h ^= h >>> 13
  h = Math.imul(h, 0x5bd1e995)
  h ^= h >>> 15
  return (h >>> 0) / 4294967296
}

export function fmtMin(min) {
  const m = Math.max(0, Math.round(min))
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  const r = m % 60
  return r ? `${h}h${String(r).padStart(2, '0')}` : `${h}h`
}

export function fmtKm(km) {
  if (km < 1) return `${Math.round(km * 1000)} m`
  return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`
}

export function addMinutes(hhmm, min) {
  const [h, m] = hhmm.split(':').map(Number)
  const total = (h * 60 + m + Math.round(min)) % (24 * 60)
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

/** Minutes from one "HH:MM" to the next (wraps past midnight; equal times = 24h). */
export function minutesBetween(from, to) {
  const m = (t) => {
    const [h, mm] = t.split(':').map(Number)
    return h * 60 + mm
  }
  return (m(to) - m(from) + 1440) % 1440 || 1440
}

export const uid = () => Math.random().toString(36).slice(2, 10)
