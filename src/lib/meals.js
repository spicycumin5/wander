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

export const DIETS = [
  { key: 'any', label: 'Any' },
  { key: 'vegetarian', label: 'Vegetarian' },
  { key: 'vegan', label: 'Vegan' },
  { key: 'gluten_free', label: 'Gluten-free' },
]
export const STYLES = [
  { key: 'any', label: 'Any' },
  { key: 'cafe', label: 'Café' },
  { key: 'restaurant', label: 'Restaurant' },
  { key: 'pub', label: 'Pub' },
]
export const defaultFood = { diet: 'any', style: 'any', cuisine: '', times: {} }

/**
 * Meals that fit the trip, with the time we'd aim for.
 *  • A time the user set for a meal wins, as long as it's inside the trip.
 *  • Otherwise: meals whose usual window overlaps the trip by 45+ minutes,
 *    aimed at the usual time (nudged into the trip if needed).
 * Times are "minutes since the trip's day started" and may run past midnight.
 */
export function mealsInTrip(trip) {
  const start = toMin(trip.depart)
  const end = start + trip.budget
  const food = trip.food || defaultFood
  const kindsFor = (m) => (food.style && food.style !== 'any' ? [food.style] : m.kinds)
  const out = []
  for (const m of MEALS) {
    const custom = food.times?.[m.key]
    if (custom) {
      const t = toMin(custom)
      const at = [t, t + 1440].find((x) => x >= start && x <= end - 20)
      if (at != null) out.push({ ...m, kinds: kindsFor(m), at, custom: true })
      continue
    }
    for (const shift of [0, 1440]) {
      const from = Math.max(m.from + shift, start)
      const to = Math.min(m.to + shift, end)
      if (to - from >= 45) {
        const at = Math.min(Math.max(m.target + shift, from), to - m.dwell / 2)
        out.push({ ...m, kinds: kindsFor(m), at })
        break
      }
    }
  }
  return out
}

/** A short key for the current food preferences, to tell when meals were picked under older ones. */
export const prefsKey = (food = defaultFood) => [food.diet, food.style, (food.cuisine || '').trim().toLowerCase()].join('|')

const yes = (v) => v === 'yes' || v === 'only'
const DIET_WORDS = { vegetarian: /vegetarian|veggie|vegan/i, vegan: /vegan/i, gluten_free: /gluten/i }

/** Does a place suit the diet? true / false / null (unknown). */
function dietFit(p, diet) {
  if (!diet || diet === 'any') return true
  if (yes(p.diet?.[diet]) || (diet === 'vegetarian' && yes(p.diet?.vegan))) return true
  if (DIET_WORDS[diet]?.test(`${p.name} ${p.cuisine}`)) return true
  if (p.diet?.[diet] === 'no') return false
  return null
}

function cuisineFit(p, cuisine) {
  const words = (cuisine || '').toLowerCase().split(/[,;/]|\s+or\s+/).map((w) => w.trim()).filter(Boolean)
  if (!words.length) return true
  const hay = `${p.cuisine} ${p.name}`.toLowerCase().replace(/_/g, ' ')
  return words.some((w) => hay.includes(w))
}

/**
 * Narrow eateries to the user's preferences, loosening when nothing nearby fits.
 * Returns { places, note } where note explains any compromise.
 */
export function filterByPrefs(places, food = defaultFood, isOpen = () => true) {
  let list = places.filter((p) => isOpen(p))
  if (!list.length) list = places
  const notes = []
  if (food.diet && food.diet !== 'any') {
    const label = DIETS.find((d) => d.key === food.diet).label.toLowerCase()
    const sure = list.filter((p) => dietFit(p, food.diet) === true)
    if (sure.length) list = sure
    else {
      list = list.filter((p) => dietFit(p, food.diet) !== false)
      notes.push(`no places marked ${label} nearby`)
    }
  }
  if (food.cuisine?.trim()) {
    const match = list.filter((p) => cuisineFit(p, food.cuisine))
    if (match.length) list = match
    else notes.push(`no ${food.cuisine.trim()} nearby`)
  }
  return { places: list, note: notes.length ? `${notes.join(', ')}, so this is the closest good option` : null }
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
