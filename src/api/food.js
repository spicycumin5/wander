import { fetchJSON } from './http.js'
import { DAY, cached } from '../lib/persist.js'
import { modeOf } from '../lib/geo.js'

// Restaurants, cafés and pubs near a point. Nominatim first: its extra tags
// carry cuisine, diet options and opening hours, which meal preferences need.
// Photon (no tags) is the fallback.
const cache = new Map()
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

function box(point, radiusKm) {
  const dLat = radiusKm / 111
  const dLng = radiusKm / (111 * Math.cos((point.lat * Math.PI) / 180))
  return { w: point.lng - dLng, n: point.lat + dLat, e: point.lng + dLng, s: point.lat - dLat }
}

async function nominatimKind(kind, point, radiusKm, signal) {
  const b = box(point, radiusKm)
  const params = new URLSearchParams({
    q: kind,
    format: 'jsonv2',
    limit: '40',
    bounded: '1',
    extratags: '1',
    viewbox: [b.w, b.n, b.e, b.s].map((n) => n.toFixed(5)).join(','),
  })
  const data = await fetchJSON(`https://nominatim.openstreetmap.org/search?${params}`, { signal, timeoutMs: 10000 })
  return data
    .filter((r) => r.name)
    .map((r) => {
      const t = r.extratags || {}
      const diet = Object.fromEntries(Object.entries(t).filter(([k]) => k.startsWith('diet:')).map(([k, v]) => [k.slice(5), v]))
      return {
        id: `food-${r.osm_type[0].toUpperCase()}${r.osm_id}`,
        lat: +r.lat,
        lng: +r.lon,
        name: r.name,
        cat: 'food',
        kind: r.type || kind,
        cuisine: t.cuisine || '',
        diet,
        hours: t.opening_hours || '',
      }
    })
}

async function photonKind(kind, point, radiusKm, signal) {
  const b = box(point, radiusKm)
  const params = new URLSearchParams({
    q: kind,
    osm_tag: `amenity:${kind}`,
    lat: point.lat.toFixed(5),
    lon: point.lng.toFixed(5),
    bbox: [b.w, b.s, b.e, b.n].map((n) => n.toFixed(5)).join(','),
    limit: '20',
  })
  const data = await fetchJSON(`https://photon.komoot.io/api/?${params}`, { signal, timeoutMs: 6000 })
  return data.features
    .filter((f) => f.properties.name)
    .map((f) => {
      const [lng, lat] = f.geometry.coordinates
      return { id: `food-${f.properties.osm_type}${f.properties.osm_id}`, lat, lng, name: f.properties.name, cat: 'food', kind, cuisine: '', diet: {} }
    })
}

async function search(kinds, point, radiusKm, signal) {
  const out = []
  let ok = 0
  for (const k of kinds) {
    try {
      out.push(...(await nominatimKind(k, point, radiusKm, signal)))
      ok++
    } catch (e) {
      if (signal?.aborted) throw e
    }
    if (kinds.length > 1) await wait(1100) // Nominatim: one request per second
  }
  if (!ok) {
    const lists = await Promise.allSettled(kinds.map((k) => photonKind(k, point, radiusKm, signal)))
    out.push(...lists.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])))
    if (lists.every((r) => r.status === 'rejected')) throw new Error('food search down')
  }
  return out
}

export async function findEateries(point, kinds, mode, signal) {
  const radiusKm = modeOf(mode).food
  const key = `v2:${point.lat.toFixed(3)},${point.lng.toFixed(3)},${kinds.join()},${mode}`
  if (!cache.has(key)) {
    const p = cached(
      'food',
      key,
      7 * DAY,
      async () => {
        let places = await search(kinds, point, radiusKm, signal)
        // Nothing that close? Look further once.
        if (!places.length) places = await search(kinds, point, radiusKm * 2.5, signal)
        const seen = new Set()
        return places.filter((x) => !seen.has(x.id) && seen.add(x.id))
      },
      { max: 30, keep: (l) => l.length > 0 },
    )
    cache.set(key, p)
    p.catch(() => cache.delete(key))
  }
  return cache.get(key)
}
