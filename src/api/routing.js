import { fetchJSON } from './http.js'
import { MODES, haversine } from '../lib/geo.js'
import { DAY, cached } from '../lib/persist.js'

// FOSSGIS-hosted OSRM servers: separate car, bike and foot profiles, no API key.
const BASE = Object.fromEntries(Object.entries(MODES).map(([k, v]) => [k, `https://routing.openstreetmap.de/${v.osrm}`]))

const coordStr = (pts) => pts.map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join(';')

/** Route through points in order → { line: [[lat,lng]...], legs: [{distance(m), duration(s)}], distance, duration } */
export function getRoute(points, mode, signal) {
  const url = `${BASE[mode]}/route/v1/driving/${coordStr(points)}?overview=full&geometries=geojson&steps=false`
  return cached('route', url, DAY, () => fetchRoute(url, signal), { max: 15 })
}

async function fetchRoute(url, signal) {
  const data = await fetchJSON(url, { signal, timeoutMs: 20000 })
  if (data.code !== 'Ok') throw new Error(data.message || data.code)
  const r = data.routes[0]
  return {
    line: r.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
    legs: r.legs.map((l) => ({ distance: l.distance, duration: l.duration })),
    distance: r.distance,
    duration: r.duration,
  }
}

/**
 * Best visiting order for the stops. Returns a new array of stops.
 * - end point given  → OSRM trip, fixed start + fixed end
 * - loop             → OSRM trip roundtrip from start
 * - open end         → nearest-neighbour from start (OSRM can't do a free end)
 */
export async function optimizeStops({ start, stops, end, loop, mode }) {
  if (stops.length < 2) return stops
  if (!end && !loop) {
    const left = [...stops]
    const out = []
    let cur = start
    while (left.length) {
      left.sort((a, b) => haversine(cur, a) - haversine(cur, b))
      cur = left.shift()
      out.push(cur)
    }
    return out
  }
  const pts = end ? [start, ...stops, end] : [start, ...stops]
  const q = end ? 'source=first&destination=last&roundtrip=false' : 'source=first&roundtrip=true'
  const data = await fetchJSON(`${BASE[mode]}/trip/v1/driving/${coordStr(pts)}?overview=false&${q}`, {
    timeoutMs: 20000,
  })
  if (data.code !== 'Ok') throw new Error(data.message || data.code)
  return stops
    .map((s, i) => ({ s, order: data.waypoints[i + 1].waypoint_index }))
    .sort((a, b) => a.order - b.order)
    .map((x) => x.s)
}
