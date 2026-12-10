import { closedAllWindow } from './hours.js'

// How the day's conditions nudge suggestions.
//  • Rain: indoor places (museums, cafés, galleries) first, views and nature later.
//  • Clear evening with sunset during the trip: viewpoints get a small boost.
const WET = { museum: 0.5, food: 0.4, art: 0.15, fun: 0, historic: -0.1, nature: -0.5, view: -0.6 }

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
