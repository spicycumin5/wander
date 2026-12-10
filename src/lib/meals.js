import { Coffee, ForkKnife, Wine } from '@phosphor-icons/react'
import { haversine, kmToMin, seededRandom } from './geo.js'

const h = (hh, mm = 0) => hh * 60 + mm

/** Typical meal windows (minutes after midnight), when we aim to sit down, and how long. */
export const MEALS = [
  { key: 'breakfast', label: 'Breakfast', Icon: Coffee, from: h(7), to: h(10, 30), target: h(8, 45), dwell: 40, kinds: ['cafe', 'restaurant'] },
  { key: 'lunch', label: 'Lunch', Icon: ForkKnife, from: h(11, 30), to: h(14, 30), target: h(12, 45), dwell: 60, kinds: ['restaurant', 'cafe', 'pub'] },
  { key: 'dinner', label: 'Dinner', Icon: Wine, from: h(17, 30), to: h(21, 30), target: h(19), dwell: 75, kinds: ['restaurant', 'pub'] },
]
export const MEAL = Object.fromEntries(MEALS.map((m) => [m.key, m]))

const toMin = (t) => {
  const [hh, mm] = t.split(':').map(Number)
  return hh * 60 + mm
}

/**
 * Meals whose usual window overlaps the trip by at least 45 minutes, with the
 * time we'd aim for (the usual time, nudged into the trip if needed).
 * Times are "minutes since the trip's day started" and may run past midnight.
 */
export function mealsInTrip(trip) {
  const start = toMin(trip.depart)
  const end = start + trip.budget
  const out = []
  for (const m of MEALS) {
    for (const shift of [0, 1440]) {
      const from = Math.max(m.from + shift, start)
      const to = Math.min(m.to + shift, end)
      if (to - from >= 45) {
        const at = Math.min(Math.max(m.target + shift, from), to - m.dwell / 2)
        out.push({ ...m, at })
        break
      }
    }
  }
  return out
}

/**
 * Estimated timeline: for each leg between consecutive waypoints, when we
 * leave A and when we reach B. Uses straight-line estimates so it works
 * before the road route arrives.
 */
function timeline(trip, waypoints) {
  let t = toMin(trip.depart)
  const legs = []
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i]
    const b = waypoints[i + 1]
    if (i > 0) t += a.dwell || 0
    const travel = kmToMin(haversine(a, b), trip.mode)
    legs.push({ a, b, index: i, leave: t, arrive: t + travel })
    t += travel
  }
  return legs
}

/**
 * Where along the route we'd be at the meal time, and which stop index to
 * insert the meal at. With no destination yet, the meal goes at the end.
 */
export function mealSpot(trip, waypoints, at) {
  const wps = waypoints.length > 1 ? waypoints : [trip.start]
  const legs = timeline(trip, wps)
  if (!legs.length) return { point: trip.start, index: trip.stops.length, a: trip.start, b: null }
  const openEnd = !trip.end && trip.endMode !== 'loop'
  // Pick the leg we're on (or have just finished a stop before) at meal time.
  let leg = legs.find((l) => at <= l.arrive) || legs[legs.length - 1]
  if (openEnd && at > legs[legs.length - 1].arrive) {
    const last = wps[wps.length - 1]
    return { point: last, index: trip.stops.length, a: last, b: null }
  }
  const f = leg.arrive > leg.leave ? Math.min(1, Math.max(0, (at - leg.leave) / (leg.arrive - leg.leave))) : 0
  const point = { lat: leg.a.lat + (leg.b.lat - leg.a.lat) * f, lng: leg.a.lng + (leg.b.lng - leg.a.lng) * f }
  // Waypoint i is start (i=0) or stop i-1, so the meal goes into stops[] at position i.
  return { point, index: leg.index, a: leg.a, b: leg.b }
}

/** Pick a place to eat with little detour, with a bit of chance among the closest. */
export function pickEatery(places, spot, seed, exclude = new Set()) {
  const ranked = places
    .filter((p) => !exclude.has(p.id))
    .map((p) => {
      const detour = spot.b ? haversine(spot.a, p) + haversine(p, spot.b) - haversine(spot.a, spot.b) : haversine(spot.a, p)
      return { p, detour }
    })
    .sort((x, y) => x.detour - y.detour)
    .slice(0, 4)
  if (!ranked.length) return null
  return ranked.map((x) => ({ ...x, s: seededRandom(x.p.id + seed) })).sort((x, y) => y.s - x.s)[0].p
}
