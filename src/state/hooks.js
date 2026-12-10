import { useEffect, useMemo, useState } from 'react'
import { getRoute } from '../api/routing.js'
import { getPois } from '../api/pois.js'
import { CAT } from '../lib/categories.js'
import { cheapestInsertion, haversine, kmToMin, seededRandom } from '../lib/geo.js'
import { isClosedForTrip, moodBoost } from '../lib/mood.js'
import { hoursForStops } from '../api/osmhours.js'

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
export function useDeck(pois, trip, waypoints, ctx) {
  return useMemo(() => {
    const added = new Set(trip.stops.map((s) => s.poiId))
    const skipped = new Set(trip.skipped)
    const openEnd = !trip.end && trip.endMode !== 'loop'
    const wps = waypoints.length ? waypoints : trip.start ? [trip.start] : []
    return pois
      .filter((p) => trip.cats.includes(p.cat) && !added.has(p.id) && !skipped.has(p.id) && !isClosedForTrip(p, ctx))
      .map((p) => {
        const ins = cheapestInsertion(wps, p, openEnd)
        const detourMin = kmToMin(ins.extraKm, trip.mode)
        const fame = p.famous ? (trip.gems ? -0.6 : 0.5) : trip.gems ? 0.5 : 0
        const score =
          seededRandom(p.id + trip.seed) * 1.2 +
          fame +
          (p.thumb ? 0.2 : 0) +
          (p.blurb ? 0.1 : 0) +
          moodBoost(p.cat, ctx?.mood) -
          Math.min(1, detourMin / (trip.mode === 'car' ? 40 : 25))
        return { ...p, insertAt: ins.index, detourMin, score }
      })
      .sort((a, b) => b.score - a.score)
  }, [pois, trip.cats, trip.stops, trip.skipped, trip.end, trip.endMode, trip.mode, trip.gems, trip.seed, trip.start, waypoints, ctx])
}

export const defaultDwell = (cat) => CAT[cat]?.dwell ?? 20

const hhmm = (t) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

/**
 * When we arrive at and leave each waypoint (minutes since midnight of the trip day).
 * Uses the road route when it matches the current stops, else straight-line estimates.
 * A check-in ({ id, at }) re-anchors the plan: from that stop on, times follow reality.
 * Also returns `factor` (real travel / estimate) to calibrate "Make it fit",
 * and `planned` finish (ignoring the check-in) to say how early/late you're running.
 */
export function useSchedule(trip, waypoints, route) {
  return useMemo(() => {
    const legs = route.data?.legs
    const real = route.status === 'ok' && legs?.length === waypoints.length - 1
    const checkin = trip.checkin?.day === todayKey() ? trip.checkin : null
    const isStop = (w) => w.dwell != null && w !== trip.start && w !== trip.end && w.id !== 'loop-end'

    const run = (useCheckin) => {
      let t = hhmm(trip.depart)
      let est = 0
      const arrivals = []
      const leaves = []
      for (let i = 0; i < waypoints.length; i++) {
        const w = waypoints[i]
        if (i > 0) {
          const guess = kmToMin(haversine(waypoints[i - 1], w), trip.mode)
          est += guess
          t += real ? legs[i - 1].duration / 60 : guess
        }
        if (useCheckin && checkin && w.id === checkin.id) t = checkin.at
        arrivals.push(t)
        if (isStop(w)) t += w.dwell || 0
        leaves.push(t)
      }
      return { arrivals, leaves, finish: t, est }
    }

    const now = run(true)
    const plan = checkin ? run(false) : now
    const byId = new Map()
    waypoints.forEach((w, i) => isStop(w) && byId.set(w.id, { arrive: now.arrivals[i], leave: now.leaves[i] }))
    const travel = real ? route.data.duration / 60 : now.est
    const factor = real && now.est > 0 ? Math.min(3, Math.max(0.5, travel / now.est)) : 1
    return { byId, factor, real, arrivals: now.arrivals, leaves: now.leaves, finish: now.finish, planned: plan.finish, checkin }
  }, [trip.depart, trip.mode, trip.start, trip.end, trip.checkin, waypoints, route])
}

/** Today's date as a key, so yesterday's check-ins don't leak into today. */
export function todayKey() {
  const d = new Date()
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}

/** Current time in minutes since midnight, refreshed every 30 s. */
export function useNow(enabled = true) {
  const read = () => {
    const d = new Date()
    return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60
  }
  const [now, setNow] = useState(read)
  useEffect(() => {
    if (!enabled) return
    setNow(read())
    const t = setInterval(() => setNow(read()), 30000)
    return () => clearInterval(t)
  }, [enabled])
  return now
}

/** Fetch opening hours (once) for stops that came without them. '' = looked up, none known. */
export function useStopHours(stops, dispatch) {
  const missing = stops.filter((s) => s.hours == null && s.name && s.name !== '…')
  const key = missing.map((s) => s.id).join(',')
  useEffect(() => {
    if (!missing.length) return
    const ctrl = new AbortController()
    const t = setTimeout(() => {
      hoursForStops(missing, ctrl.signal)
        .then((map) => {
          for (const [id, hours] of map) dispatch({ type: 'patch', id, patch: { hours } })
        })
        .catch(() => {}) // try again next time the stops change
    }, 1500)
    return () => {
      clearTimeout(t)
      ctrl.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
}
