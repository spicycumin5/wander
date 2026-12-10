import { closedAllWindow } from './hours.js'

// How the day's conditions nudge suggestions.
//  • Rain: indoor places (museums, cafés, galleries) first, views and nature later.
//  • Clear evening with sunset during the trip: viewpoints get a small boost.
const WET = { museum: 0.5, food: 0.4, art: 0.15, fun: 0, historic: -0.1, nature: -0.5, view: -0.6 }

/** Chance of rain (0–1) at a minute of the trip day. */
export function rainAt(mood, minute) {
  const h = mood?.rainByHour
  if (!h?.length) return 0
  return h[Math.max(0, Math.min(h.length - 1, Math.floor(minute / 60)))] ?? 0
}

// How much a place suffers in the rain (1 = fully outdoors).
const EXPOSED = { view: 1, nature: 1, historic: 0.5, art: 0.4, fun: 0.3 }

/**
 * Minutes of "cost" for visiting a place at a given time:
 * outdoor places in likely rain cost up to 45 min; a viewpoint near sunset
 * earns up to 30 min (so it's worth a small detour to be there then).
 */
export function timingCost(cat, minute, mood) {
  if (!mood) return 0
  let cost = (EXPOSED[cat] || 0) * rainAt(mood, minute) * 45
  if (cat === 'view' && mood.sunsetInTrip) {
    const golden = mood.sunset - 20 // arrive a little before sunset
    cost -= Math.max(0, 40 - Math.abs(minute - golden)) * 0.75
  }
  return cost
}

export function moodBoost(cat, mood) {
  if (!mood) return 0
  if (mood.wet) return WET[cat] ?? 0
  if (mood.sunsetInTrip && cat === 'view') return 0.25
  return 0
}

/** Places whose known opening hours rule out a visit during the whole trip. */
export function isClosedForTrip(p, ctx) {
  if (!p.hours || !ctx?.date) return false
  return closedAllWindow(p.hours, ctx.date, ctx.from, ctx.to)
}
