import { isClosedForTrip, moodBoost, timingCost } from './mood.js'
import { CAT } from './categories.js'
import { cheapestInsertion, haversine, kmToMin, modeOf, pathKm, seededRandom, uid } from './geo.js'

/**
 * How full a day "Surprise me" plans.
 *  stops: multiplier on the mode's usual stop count
 *  dwell: multiplier on time spent at each stop
 *  fill:  share of the time window to fill (the rest is slack)
 */
export const PACES = {
  chill: { label: 'Chill', hint: 'Fewer stops, longer at each', stops: 0.6, dwell: 1.4, fill: 0.8 },
  balanced: { label: 'Balanced', hint: 'A bit of everything', stops: 1, dwell: 1, fill: 0.88 },
  packed: { label: 'Packed', hint: 'See as much as you can', stops: 1.5, dwell: 0.7, fill: 0.92 },
}
export const paceOf = (pace) => PACES[pace] || PACES.balanced

/** Usual visit length for a category, scaled by pace (rounded to 5 min, at least 10). */
export function paceDwell(cat, pace) {
  const base = CAT[cat]?.dwell ?? 20
  return Math.max(10, Math.round((base * paceOf(pace).dwell) / 5) * 5)
}

export function poiToStop(p, pace) {
  return {
    id: uid(),
    poiId: p.id,
    lat: p.lat,
    lng: p.lng,
    name: p.name,
    cat: p.cat,
    dwell: paceDwell(p.cat, pace),
    // Kept so the stop can show the same photo and summary as its suggestion.
    wiki: p.wiki || null,
    thumb: p.thumb || null,
    blurb: p.blurb || '',
    url: p.url || null,
    // Opening hours: known from OSM, or looked up later by OSM id.
    hours: p.hours || undefined,
  }
}

function waypointsFor(trip, stops) {
  const wps = [trip.start, ...stops]
  if (trip.endMode === 'loop') wps.push(trip.start)
  else if (trip.end) wps.push(trip.end)
  return wps
}

export function estimateMinutes(trip, stops) {
  const travel = kmToMin(pathKm(waypointsFor(trip, stops)), trip.mode)
  return travel + stops.reduce((s, x) => s + (x.dwell || 0), 0)
}

/**
 * 🎲 Build a fresh, varied set of stops that fits the time budget.
 * Pinned stops are kept; everything else is re-rolled (preferring places
 * that weren't in the previous roll).
 */
export function surpriseStops(trip, pois, seed, ctx) {
  // Pinned stops and planned meals survive a re-roll.
  const pinned = trip.stops.filter((s) => s.pinned || s.meal)
  const pinnedIds = new Set(pinned.map((s) => s.poiId))
  const previous = new Set(trip.stops.filter((s) => !s.pinned && !s.meal).map((s) => s.poiId))
  const skipped = new Set(trip.skipped)
  const openEnd = !trip.end && trip.endMode !== 'loop'

  const pool = pois
    .filter((p) => trip.cats.includes(p.cat) && !skipped.has(p.id) && !pinnedIds.has(p.id) && !isClosedForTrip(p, ctx))
    .map((p) => ({
      p,
      score:
        seededRandom(p.id + seed) +
        (p.famous ? (trip.gems ? -0.4 : 0.35) : trip.gems ? 0.35 : 0) +
        (p.thumb ? 0.15 : 0) +
        moodBoost(p.cat, ctx?.mood) -
        (previous.has(p.id) ? 0.9 : 0),
    }))
    .sort((a, b) => b.score - a.score)

  // Round-robin across categories (in random order) for variety.
  const byCat = new Map()
  for (const x of pool) {
    if (!byCat.has(x.p.cat)) byCat.set(x.p.cat, [])
    byCat.get(x.p.cat).push(x.p)
  }
  const cats = [...byCat.keys()].sort((a, b) => seededRandom(a + seed) - seededRandom(b + seed))
  const ordered = []
  for (let round = 0; ordered.length < pool.length; round++) {
    for (const c of cats) if (byCat.get(c)[round]) ordered.push(byCat.get(c)[round])
  }

  // A clear sunset during the trip: make sure one viewpoint is in the running early.
  const mood = ctx?.mood
  if (mood?.sunsetInTrip) {
    const v = ordered.findIndex((p) => p.cat === 'view')
    if (v > 0) ordered.unshift(...ordered.splice(v, 1))
  }

  const pace = paceOf(trip.pace)
  const maxStops = Math.max(2, Math.round(modeOf(trip.mode).maxStops * pace.stops))
  let stops = [...pinned]
  for (const p of ordered) {
    if (stops.length >= maxStops) break
    const ins = timedInsertion(trip, stops, p, openEnd, mood)
    if (kmToMin(ins.extraKm, trip.mode) > trip.budget / 3) continue
    const next = [...stops]
    const stop = poiToStop(p, trip.pace)
    if (ins.sunset) stop.note = 'sunset'
    next.splice(ins.index, 0, stop)
    // Aim under budget: real roads are usually slower than our estimate,
    // and a chill pace leaves more slack.
    if (estimateMinutes(trip, next) <= trip.budget * pace.fill) stops = next
  }
  return stops
}

const toMin = (t) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

/**
 * Like cheapest insertion, but also weighs *when* we'd arrive: outdoor places
 * avoid likely rain, and viewpoints are drawn towards sunset (see timingCost).
 * Without weather it's plain cheapest insertion by distance.
 */
function timedInsertion(trip, stops, p, openEnd, mood) {
  const wps = waypointsFor(trip, stops)
  if (!mood) return cheapestInsertion(wps, p, openEnd)
  // Estimated departure time from each waypoint.
  const leave = []
  let t = toMin(trip.depart)
  wps.forEach((w, k) => {
    if (k > 0) t += kmToMin(haversine(wps[k - 1], w), trip.mode) + (k <= stops.length ? stops[k - 1].dwell || 0 : 0)
    leave.push(t)
  })
  const options = []
  for (let i = 0; i < wps.length - 1; i++) {
    const extraKm = haversine(wps[i], p) + haversine(p, wps[i + 1]) - haversine(wps[i], wps[i + 1])
    options.push({ index: i, extraKm, at: leave[i] + kmToMin(haversine(wps[i], p), trip.mode) })
  }
  if (openEnd || wps.length === 1) {
    const last = wps.length - 1
    options.push({ index: last, extraKm: haversine(wps[last], p), at: leave[last] + kmToMin(haversine(wps[last], p), trip.mode) })
  }
  const scored = options.map((o) => ({ ...o, cost: kmToMin(o.extraKm, trip.mode) + timingCost(p.cat, o.at, mood) }))
  const best = scored.sort((a, b) => a.cost - b.cost)[0]
  best.sunset = p.cat === 'view' && mood.sunsetInTrip && Math.abs(best.at - (mood.sunset - 20)) <= 40
  return best
}

/** 🎲 Pick a random interesting place a good distance from the start to be the destination. */
const DEST_CATS = new Set(['view', 'nature', 'historic', 'museum', 'fun'])

export function surpriseDestination(start, pois, radiusM, seed, excludeIds = new Set()) {
  const r = radiusM / 1000
  const good = pois.filter((p) => DEST_CATS.has(p.cat) && !excludeIds.has(p.id))
  if (good.length) pois = good
  const far = pois.filter((p) => {
    const d = haversine(start, p)
    return d > r * 0.35 && d <= r * 1.05
  })
  const pick = (far.length ? far : pois)
    .map((p) => ({ p, s: seededRandom(p.id + seed) + (p.famous ? 0.3 : 0) + (p.thumb ? 0.2 : 0) }))
    .sort((a, b) => b.s - a.s)[0]
  return pick?.p ?? null
}
