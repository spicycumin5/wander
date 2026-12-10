import { kmToMin, pathKm } from './geo.js'

// "Make it fit": bring a late trip back inside the time window.
// 1. Shorten visits a little (to no less than 3/4 of their time, min 15 min).
// 2. If that's not enough, drop the unpinned, non-meal stop that saves the most
//    time, and try again. Meals and pinned stops are never dropped.

function waypointsFor(trip, stops) {
  const wps = [trip.start, ...stops]
  if (trip.endMode === 'loop') wps.push(trip.start)
  else if (trip.end) wps.push(trip.end)
  return wps
}

const floorDwell = (s) => Math.max(s.meal ? 30 : 15, Math.round((s.dwell * 0.75) / 5) * 5)

/**
 * @param factor  real travel time / straight-line estimate (calibrates the estimate to the actual route)
 * @returns { stops, removed: Stop[], trimmed: minutes, late: minutes still over }
 */
export function fitToTime(trip, factor = 1) {
  const est = (stops) =>
    kmToMin(pathKm(waypointsFor(trip, stops)), trip.mode) * factor + stops.reduce((t, s) => t + (s.dwell || 0), 0)

  const trim = (list, need) => {
    const room = list.map((s) => Math.max(0, s.dwell - floorDwell(s)))
    const total = room.reduce((a, b) => a + b, 0)
    if (!total) return list
    const f = Math.min(1, need / total)
    return list.map((s, i) =>
      room[i] ? { ...s, dwell: s.dwell - Math.min(room[i], Math.ceil((room[i] * f) / 5) * 5) } : s,
    )
  }

  let stops = trip.stops
  const removed = []
  for (;;) {
    const over = est(stops) - trip.budget
    if (over <= 0) break
    const trimmed = trim(stops, over)
    if (est(trimmed) <= trip.budget) {
      stops = trimmed
      break
    }
    const droppable = stops.filter((s) => !s.pinned && !s.meal)
    if (!droppable.length) {
      stops = trimmed
      break
    }
    const base = est(stops)
    const best = droppable
      .map((s) => ({ s, saves: base - est(stops.filter((x) => x !== s)) }))
      .sort((a, b) => b.saves - a.saves)[0].s
    removed.push(best)
    stops = stops.filter((x) => x !== best)
  }

  const before = new Map(trip.stops.map((s) => [s.id, s.dwell]))
  const trimmed = stops.reduce((t, s) => t + (before.get(s.id) - s.dwell), 0)
  return { stops, removed, trimmed, late: Math.max(0, Math.round(est(stops) - trip.budget)) }
}
