import { useEffect, useMemo, useState } from 'react'
import { getRoute } from '../api/routing.js'
import { getPois } from '../api/pois.js'
import { CAT } from '../lib/categories.js'
import { cheapestInsertion, kmToMin, seededRandom } from '../lib/geo.js'

/** The ordered points the route goes through. */
export function useWaypoints(trip) {
  return useMemo(() => {
    if (!trip.start) return []
    const wps = [trip.start, ...trip.stops]
    if (trip.endMode === 'loop' && trip.stops.length) wps.push({ ...trip.start, id: 'loop-end' })
    else if (trip.end) wps.push(trip.end)
    return wps
  }, [trip.start, trip.stops, trip.end, trip.endMode])
}

/** Fetch a road route through the waypoints (debounced, cancellable). */
export function useRoute(waypoints, mode) {
  const [state, setState] = useState({ status: 'idle', data: null })
  const key = waypoints.map((w) => `${w.lat.toFixed(5)},${w.lng.toFixed(5)}`).join(';') + mode

  useEffect(() => {
    if (waypoints.length < 2) {
      setState({ status: 'idle', data: null })
      return
    }
    const ctrl = new AbortController()
    setState((s) => ({ ...s, status: 'loading' }))
    const t = setTimeout(() => {
      getRoute(waypoints, mode, ctrl.signal)
        .then((data) => setState({ status: 'ok', data }))
        .catch((e) => {
          if (!ctrl.signal.aborted) setState({ status: 'error', data: null, error: e.message })
        })
    }, 300)
    return () => {
      clearTimeout(t)
      ctrl.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return state
}

/** Search radius for "around me" exploration, based on the time budget. */
export function exploreRadius(mode, budgetMin) {
  const h = budgetMin / 60
  return mode === 'car'
    ? Math.round(Math.min(10000, Math.max(3000, h * 2000)))
    : Math.round(Math.min(2500, Math.max(800, h * 500)))
}

/**
 * Points of interest for the trip. With a start AND end: along the direct road
 * between them. Otherwise: in a circle around the start, sized by the time budget.
 * Deliberately ignores the stops so the suggestion deck stays stable while you add things.
 */
export function usePois(trip) {
  const [state, setState] = useState({ status: 'idle', list: [] })
  const { start, end, endMode, mode, budget } = trip
  const corridor = endMode === 'point' && end
  const radius = corridor ? (mode === 'car' ? 2500 : 400) : exploreRadius(mode, budget)
  const key = [start?.lat, start?.lng, corridor && end.lat, corridor && end.lng, mode, radius].join('|')

  useEffect(() => {
    if (!start) {
      setState({ status: 'idle', list: [] })
      return
    }
    const ctrl = new AbortController()
    setState((s) => ({ ...s, status: 'loading' }))
    const t = setTimeout(async () => {
      try {
        let area
        if (corridor) {
          const base = await getRoute([start, end], mode, ctrl.signal)
          area = { line: base.line, radius }
        } else {
          area = { center: { lat: start.lat, lng: start.lng }, radius }
        }
        const list = await getPois(area, ctrl.signal, (partial) =>
          setState({ status: 'loading', list: partial, area }),
        )
        setState({ status: 'ok', list, area })
      } catch (e) {
        if (!ctrl.signal.aborted) setState({ status: 'error', list: [], error: e.message })
      }
    }, 700)
    return () => {
      clearTimeout(t)
      ctrl.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return state
}

/**
 * Turn raw POIs into a ranked "deck": filtered by category, minus skipped/added
 * ones, each with a detour estimate. Ranking mixes in seeded randomness so every
 * shuffle is a new surprise.
 */
export function useDeck(pois, trip, waypoints) {
  return useMemo(() => {
    const added = new Set(trip.stops.map((s) => s.poiId))
    const skipped = new Set(trip.skipped)
    const openEnd = !trip.end && trip.endMode !== 'loop'
    const wps = waypoints.length ? waypoints : trip.start ? [trip.start] : []
    return pois
      .filter((p) => trip.cats.includes(p.cat) && !added.has(p.id) && !skipped.has(p.id))
      .map((p) => {
        const ins = cheapestInsertion(wps, p, openEnd)
        const detourMin = kmToMin(ins.extraKm, trip.mode)
        const fame = p.famous ? (trip.gems ? -0.6 : 0.5) : trip.gems ? 0.5 : 0
        const score =
          seededRandom(p.id + trip.seed) * 1.2 +
          fame +
          (p.thumb ? 0.2 : 0) +
          (p.blurb ? 0.1 : 0) -
          Math.min(1, detourMin / (trip.mode === 'car' ? 40 : 25))
        return { ...p, insertAt: ins.index, detourMin, score }
      })
      .sort((a, b) => b.score - a.score)
  }, [pois, trip.cats, trip.stops, trip.skipped, trip.end, trip.endMode, trip.mode, trip.gems, trip.seed, trip.start, waypoints])
}

export const defaultDwell = (cat) => CAT[cat]?.dwell ?? 20
