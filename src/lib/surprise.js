import { isClosedForTrip, moodBoost } from './mood.js'
import { CAT } from './categories.js'
import { cheapestInsertion, haversine, kmToMin, modeOf, pathKm, seededRandom, uid } from './geo.js'

export function poiToStop(p) {
  return {
    id: uid(),
    poiId: p.id,
    lat: p.lat,
    lng: p.lng,
    name: p.name,
    cat: p.cat,
    dwell: CAT[p.cat]?.dwell ?? 20,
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

  const maxStops = modeOf(trip.mode).maxStops
  let stops = [...pinned]
  for (const p of ordered) {
    if (stops.length >= maxStops) break
    const ins = cheapestInsertion(waypointsFor(trip, stops), p, openEnd)
    if (kmToMin(ins.extraKm, trip.mode) > trip.budget / 3) continue
    const next = [...stops]
    next.splice(ins.index, 0, poiToStop(p))
    // Aim a little under budget: real roads are usually slower than our estimate.
    if (estimateMinutes(trip, next) <= trip.budget * 0.88) stops = next
  }
  return stops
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
