import { fetchJSON } from './http.js'
import { haversine } from '../lib/geo.js'

// Opening hours for stops that arrived without them (Wikipedia places, picked
// restaurants, searched places). Uses OpenStreetMap's own API, which reads
// elements by id quickly (unlike the Overpass mirrors, which are often down).
// Places without an OSM id are matched by name nearby via Photon first.

const TYPES = { N: 'node', W: 'way', R: 'relation' }

/** "node/123", "food-N123", "N123" → { type: 'node', id: '123' } */
export function osmRef(id) {
  if (!id) return null
  let m = String(id).match(/^(node|way|relation)\/(\d+)$/)
  if (m) return { type: m[1], id: m[2] }
  m = String(id).match(/^(?:food-)?([NWR])(\d+)$/)
  if (m) return { type: TYPES[m[1]], id: m[2] }
  return null
}

const norm = (s) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/,.*$|\(.*?\)/g, '')
    .replace(/\b(the)\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

const close = (stop, lat, lng) => haversine(stop, { lat, lng }) < 0.4
const sameName = (a, b) => {
  const x = norm(a || '')
  return Boolean(x) && (x === b || x.includes(b) || b.includes(x))
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
// When Photon is struggling, skip it for a while instead of waiting on every stop.
let photonDownUntil = 0

/**
 * Find the OSM element for a named place near its coordinates: Photon first,
 * then Nominatim (bounded to ~1 km). Throws if both services fail, so the
 * caller can retry later instead of recording "no hours".
 */
async function findRef(stop, signal) {
  const name = stop.name?.split(',')[0]
  if (!name || name === '…') return null
  const want = norm(name)
  if (Date.now() > photonDownUntil) try {
    const params = new URLSearchParams({ q: name, lat: stop.lat.toFixed(5), lon: stop.lng.toFixed(5), limit: '5' })
    const data = await fetchJSON(`https://photon.komoot.io/api/?${params}`, { signal, timeoutMs: 6000 })
    const hit = data.features.find((f) => sameName(f.properties.name, want) && close(stop, f.geometry.coordinates[1], f.geometry.coordinates[0]))
    return hit ? { type: TYPES[hit.properties.osm_type], id: String(hit.properties.osm_id) } : null
  } catch (e) {
    if (signal?.aborted) throw e
    photonDownUntil = Date.now() + 2 * 60 * 1000
  }
  const d = 0.01
  const params = new URLSearchParams({
    q: name,
    format: 'jsonv2',
    limit: '5',
    bounded: '1',
    viewbox: [stop.lng - d * 1.8, stop.lat + d, stop.lng + d * 1.8, stop.lat - d].map((n) => n.toFixed(4)).join(','),
  })
  const data = await fetchJSON(`https://nominatim.openstreetmap.org/search?${params}`, { signal, timeoutMs: 10000 })
  const hit = data.find((r) => sameName(r.name, want) && close(stop, +r.lat, +r.lon))
  return hit ? { type: hit.osm_type, id: String(hit.osm_id) } : null
}

/** refs: [{ type, id }] → Map("type/id" → opening_hours string or '') */
async function getHours(refs, signal) {
  const out = new Map(refs.map((r) => [`${r.type}/${r.id}`, '']))
  const by = { node: [], way: [], relation: [] }
  for (const r of refs) by[r.type].push(r.id)
  await Promise.all(
    Object.entries(by)
      .filter(([, ids]) => ids.length)
      .map(async ([type, ids]) => {
        const data = await fetchJSON(`https://api.openstreetmap.org/api/0.6/${type}s.json?${type}s=${ids.join(',')}`, { signal, timeoutMs: 15000 })
        for (const el of data.elements) out.set(`${el.type}/${el.id}`, el.tags?.opening_hours || '')
      }),
  )
  return out
}

/**
 * stops → Map(stopId → opening_hours, or '' when the place has none).
 * Stops whose lookup failed are left out, so they're retried later.
 */
export async function hoursForStops(stops, signal) {
  const refs = new Map() // stopId → ref | null
  for (const s of stops) {
    const direct = osmRef(s.poiId) || osmRef(s.osm)
    if (direct) {
      refs.set(s.id, direct)
      continue
    }
    const usedNominatim = Date.now() <= photonDownUntil
    try {
      refs.set(s.id, await findRef(s, signal))
    } catch (e) {
      if (signal?.aborted) throw e
    }
    if (usedNominatim || Date.now() <= photonDownUntil) await wait(1100) // Nominatim allows one request per second
  }
  const known = [...refs.values()].filter(Boolean)
  const hours = known.length ? await getHours(known, signal) : new Map()
  const out = new Map()
  for (const [id, ref] of refs) out.set(id, ref ? hours.get(`${ref.type}/${ref.id}`) ?? '' : '')
  return out
}
