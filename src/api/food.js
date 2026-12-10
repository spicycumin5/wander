import { fetchJSON } from './http.js'
import { DAY, cached } from '../lib/persist.js'
import { modeOf } from '../lib/geo.js'

// Restaurants, cafés and pubs near a point, via Photon's tag filter (fast, no key).
const cache = new Map()

async function byKind(kind, point, radiusKm, signal) {
  const dLat = radiusKm / 111
  const dLng = radiusKm / (111 * Math.cos((point.lat * Math.PI) / 180))
  const params = new URLSearchParams({
    q: kind,
    osm_tag: `amenity:${kind}`,
    lat: point.lat.toFixed(5),
    lon: point.lng.toFixed(5),
    bbox: [point.lng - dLng, point.lat - dLat, point.lng + dLng, point.lat + dLat].map((n) => n.toFixed(5)).join(','),
    limit: '20',
  })
  const data = await fetchJSON(`https://photon.komoot.io/api/?${params}`, { signal, timeoutMs: 12000 })
  return data.features
    .filter((f) => f.properties.name)
    .map((f) => {
      const [lng, lat] = f.geometry.coordinates
      return { id: `food-${f.properties.osm_type}${f.properties.osm_id}`, lat, lng, name: f.properties.name, cat: 'food', kind }
    })
}

export async function findEateries(point, kinds, mode, signal) {
  const radiusKm = modeOf(mode).food
  const key = `${point.lat.toFixed(3)},${point.lng.toFixed(3)},${kinds.join()},${mode}`
  if (!cache.has(key)) {
    const p = cached('food', key, 7 * DAY, async () => {
      const lists = await Promise.allSettled(kinds.map((k) => byKind(k, point, radiusKm, signal)))
      let places = lists.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
      // Nothing that close? Look twice as far once.
      if (!places.length) {
        const wider = await Promise.allSettled(kinds.map((k) => byKind(k, point, radiusKm * 2.5, signal)))
        places = wider.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
      }
      const seen = new Set()
      return places.filter((x) => !seen.has(x.id) && seen.add(x.id))
    }, { max: 30, keep: (l) => l.length > 0 })
    cache.set(key, p)
    p.catch(() => cache.delete(key))
  }
  return cache.get(key)
}
