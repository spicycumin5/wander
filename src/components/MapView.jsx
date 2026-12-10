import { useEffect, useMemo, useRef } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { Circle, MapContainer, Marker, Polyline, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import { ArrowsClockwise, FlagCheckered, Plus } from '@phosphor-icons/react'
import { CAT } from '../lib/categories.js'
import { fmtMin } from '../lib/geo.js'
import { useDetails } from '../api/details.js'
import MapLinks from './MapLinks.jsx'
import { record } from '../api/monitor.js'

// Map tiles load outside fetchJSON, so report them to the service monitor here.
const tileEvents = {
  tileload: () => record('tiles', { status: 200 }),
  tileerror: () => record('tiles', { error: new Error('tile failed') }),
}

// Leaflet markers take HTML strings, so icons are rendered to static SVG once and cached.
const iconCache = new Map()
function pin(kind, key, render, size) {
  const k = `${kind}:${key}`
  if (!iconCache.has(k)) {
    iconCache.set(
      k,
      L.divIcon({
        className: '',
        html: `<div class="pin pin-${kind}">${render()}</div>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
        popupAnchor: [0, -size / 2],
      }),
    )
  }
  return iconCache.get(k)
}
// Render an icon to an SVG string with the React DOM we already ship (avoids bundling
// react-dom/server). Done once at module load, outside React's render cycle.
const toSvg = (Icon, size) => {
  const el = document.createElement('div')
  const root = createRoot(el)
  flushSync(() => root.render(<Icon size={size} weight="bold" />))
  const html = el.innerHTML
  root.unmount()
  return html
}
const SVG = {
  flag: toSvg(FlagCheckered, 13),
  loop: toSvg(ArrowsClockwise, 13),
  ...Object.fromEntries(Object.entries(CAT).flatMap(([k, c]) => [[k, toSvg(c.Icon, 12)], [`${k}-focus`, toSvg(c.Icon, 15)]])),
}
const svg = (key) => SVG[key]
const poiPin = (cat, focus) => pin(focus ? 'poi-focus' : 'poi', cat, () => svg(focus ? `${cat}-focus` : cat), focus ? 30 : 22)
const stopPin = (n) => pin('stop', n, () => String(n), 26)
const startPin = (loop) => pin('start', loop, () => (loop ? svg('loop') : ''), loop ? 26 : 18)
const endPin = () => pin('end', 'end', () => svg('flag'), 26)

function ClickToPlace({ placing, onPlace }) {
  useMapEvents({
    click(e) {
      if (placing) onPlace(placing, { lat: e.latlng.lat, lng: e.latlng.lng })
    },
  })
  return null
}

// Report the map centre upward (used to bias search results).
function CenterReporter({ onCenter }) {
  const map = useMapEvents({ moveend: () => onCenter(map.getCenter()) })
  return null
}

// Fit the view when the trip's frame changes (start, end, stop count), not on every tweak.
/** Leaflet doesn't notice its container resizing (the phone sheet grows and shrinks). */
function ResizeWatcher() {
  const map = useMap()
  useEffect(() => {
    const ro = new ResizeObserver(() => map.invalidateSize({ pan: false }))
    ro.observe(map.getContainer())
    return () => ro.disconnect()
  }, [map])
  return null
}

function AutoFit({ points, line, area }) {
  const map = useMap()
  const frameKey = points.map((p) => p.id).join() + (area?.center ? `r${area.radius}` : '')
  const last = useRef('')
  useEffect(() => {
    if (!points.length || frameKey === last.current) return
    last.current = frameKey
    if (points.length === 1 && area?.center) {
      map.fitBounds(L.latLng(area.center).toBounds(area.radius * 2), { padding: [40, 40] })
    } else if (points.length === 1) {
      map.setView([points[0].lat, points[0].lng], Math.max(map.getZoom(), 13))
    } else {
      const b = L.latLngBounds(points.map((p) => [p.lat, p.lng]))
      if (line?.length) line.forEach((ll) => b.extend(ll))
      map.fitBounds(b, { padding: [60, 60] })
    }
  }, [frameKey, points, line, area, map])
  return null
}

function PlacePopup({ place }) {
  return (
    <div className="popup">
      <strong>{place.name}</strong>
      <MapLinks place={place} />
    </div>
  )
}

// Popup content only mounts while open, so details are fetched for places you actually look at.
function PoiPopup({ p, onAdd }) {
  const d = useDetails(p)
  return (
    <div className="popup">
      {d.image && <img src={d.image} alt={p.name} width={220} height={120} />}
      <strong>{p.name}</strong>
      <span className="meta">{CAT[p.cat].label}{p.detourMin >= 1 ? `, +${fmtMin(p.detourMin)} detour` : ''}</span>
      {d.text && <p className="popup-text">{d.text}</p>}
      <MapLinks place={p} />
      <button className="btn primary sm" onClick={() => onAdd(p)}>
        <Plus size={14} weight="bold" /> Add stop
      </button>
    </div>
  )
}

export default function MapView({ trip, waypoints, route, deck, focusId, area, placing, onPlace, onMovePoint, onAddPoi, onCenter }) {
  const routeLine = route.data?.line
  const fallbackLine = useMemo(
    () => (waypoints.length > 1 && !routeLine ? waypoints.map((w) => [w.lat, w.lng]) : null),
    [waypoints, routeLine],
  )
  const drag = (id) => ({ dragend: (e) => onMovePoint(id, e.target.getLatLng()) })
  // Walking: dotted line. Cycling: dashed. Driving: solid.
  const dash = trip.mode === 'foot' ? '1 8' : trip.mode === 'bike' ? '8 7' : null

  return (
    <MapContainer center={[48.8566, 2.3522]} zoom={5} className={`map ${placing ? 'placing' : ''}`} zoomControl={false}>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, OSRM, Wikipedia'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        eventHandlers={tileEvents}
      />
      <ClickToPlace placing={placing} onPlace={onPlace} />
      <CenterReporter onCenter={onCenter} />
      <ResizeWatcher />
      <AutoFit points={waypoints.length ? waypoints : trip.start ? [trip.start] : []} line={routeLine} area={area} />

      {area?.center && (
        <Circle center={area.center} radius={area.radius} pathOptions={{ className: 'area-ring', weight: 1, dashArray: '3 6', fillOpacity: 0.03 }} />
      )}

      {routeLine && (
        <>
          <Polyline positions={routeLine} pathOptions={{ className: 'route-casing', weight: 8, opacity: 1 }} />
          <Polyline positions={routeLine} pathOptions={{ className: 'route-line', weight: 4, dashArray: dash, lineCap: 'round' }} />
        </>
      )}
      {fallbackLine && <Polyline positions={fallbackLine} pathOptions={{ className: 'route-fallback', weight: 2, dashArray: '6 8' }} />}

      {deck.slice(0, 60).map((p) => (
        <Marker key={p.id} position={[p.lat, p.lng]} icon={poiPin(p.cat, p.id === focusId)} zIndexOffset={p.id === focusId ? 500 : 0}>
          <Popup closeButton={false}>
            <PoiPopup p={p} onAdd={onAddPoi} />
          </Popup>
        </Marker>
      ))}

      {trip.stops.map((s, i) => (
        <Marker key={s.id} position={[s.lat, s.lng]} draggable icon={stopPin(i + 1)} eventHandlers={drag(s.id)} zIndexOffset={800}>
          <Popup closeButton={false}><PlacePopup place={s} /></Popup>
        </Marker>
      ))}
      {trip.end && (
        <Marker position={[trip.end.lat, trip.end.lng]} draggable icon={endPin()} eventHandlers={drag(trip.end.id)} zIndexOffset={900}>
          <Popup closeButton={false}><PlacePopup place={trip.end} /></Popup>
        </Marker>
      )}
      {trip.start && (
        <Marker position={[trip.start.lat, trip.start.lng]} draggable icon={startPin(trip.endMode === 'loop')} eventHandlers={drag(trip.start.id)} zIndexOffset={1000}>
          <Popup closeButton={false}><PlacePopup place={trip.start} /></Popup>
        </Marker>
      )}
    </MapContainer>
  )
}
