import { fetchJSON } from './http.js'

// Photon (komoot) — free OSM geocoder that allows search-as-you-type.
const PHOTON = 'https://photon.komoot.io'

function labelFromProps(p) {
  const main = p.name || [p.street, p.housenumber].filter(Boolean).join(' ')
  const area = p.city || p.town || p.village || p.county || p.state
  if (main && area && main !== area) return { name: main, area }
  return { name: main || area || p.country || 'Dropped pin', area: main ? p.country : '' }
}

export async function searchPlaces(q, near, signal) {
  const params = new URLSearchParams({ q, limit: '6' })
  if (near) {
    params.set('lat', near.lat.toFixed(4))
    params.set('lon', near.lng.toFixed(4))
  }
  const data = await fetchJSON(`${PHOTON}/api/?${params}`, { signal, timeoutMs: 6000 })
  return data.features.map((f) => {
    const { name, area } = labelFromProps(f.properties)
    const [lng, lat] = f.geometry.coordinates
    return { lat, lng, name, area, key: `${f.properties.osm_type}${f.properties.osm_id}` }
  })
}

/**
 * Explicit search (user pressed Enter): Photon first, then Nominatim as a fallback.
 * Nominatim's policy forbids search-as-you-type, so it is only used here.
 */
// When Photon is struggling, go straight to Nominatim for a couple of minutes.
let photonDownUntil = 0

export async function searchPlacesNow(q, near, signal) {
  if (Date.now() > photonDownUntil) {
    try {
      const r = await searchPlaces(q, near, signal)
      if (r.length) return r
    } catch (e) {
      if (signal?.aborted) throw e
      photonDownUntil = Date.now() + 2 * 60 * 1000
    }
  }
  const params = new URLSearchParams({ q, format: 'jsonv2', limit: '5' })
  if (near) {
    const d = 0.5
    params.set('viewbox', [near.lng - d, near.lat + d, near.lng + d, near.lat - d].map((n) => n.toFixed(3)).join(','))
  }
  const data = await fetchJSON(`https://nominatim.openstreetmap.org/search?${params}`, { signal, timeoutMs: 10000 })
  return data.map((r) => {
    const [name, ...rest] = r.display_name.split(', ')
    return { lat: Number(r.lat), lng: Number(r.lon), name: r.name || name, area: rest.slice(0, 2).join(', '), key: `${r.osm_type}${r.osm_id}` }
  })
}

export async function reverseGeocode({ lat, lng }) {
  try {
    const data = await fetchJSON(`${PHOTON}/reverse?lat=${lat}&lon=${lng}&limit=1`, {
      timeoutMs: 8000,
    })
    const f = data.features?.[0]
    if (f) return labelFromProps(f.properties).name
  } catch {
    /* fall through */
  }
  return `📍 ${lat.toFixed(3)}, ${lng.toFixed(3)}`
}
