import { modeOf } from './geo.js'
// Deep links that open a place or the whole route in Google Maps / Apple Maps.
// Both use public URL schemes (no API key); on phones they open the native apps.

const ll = (p) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`

export function googlePlaceUrl(p) {
  // Name + coordinates finds the actual place listing rather than a bare pin.
  const query = p.name && p.name !== '…' ? `${p.name} ${ll(p)}` : ll(p)
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
}

export function applePlaceUrl(p) {
  const q = p.name && p.name !== '…' ? `&q=${encodeURIComponent(p.name)}` : ''
  return `https://maps.apple.com/?ll=${ll(p)}${q}`
}

/** Whole trip in Google Maps directions. Google allows up to 9 intermediate waypoints. */
export function googleRouteUrl(waypoints, mode) {
  if (waypoints.length < 2) return null
  const [origin, ...rest] = waypoints
  const destination = rest.pop()
  const params = new URLSearchParams({
    api: '1',
    origin: ll(origin),
    destination: ll(destination),
    travelmode: modeOf(mode).google,
  })
  if (rest.length) params.set('waypoints', rest.slice(0, 9).map(ll).join('|'))
  return `https://www.google.com/maps/dir/?${params}`
}
