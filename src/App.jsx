import { useCallback, useRef, useState } from 'react'
import {
  ArrowCounterClockwise,
  ArrowRight,
  ArrowsClockwise,
  ArrowsDownUp,
  Car,
  Crosshair,
  DiceFive,
  LinkSimple,
  MapPin,
  PencilSimple,
  PersonSimpleWalk,
  X,
} from '@phosphor-icons/react'
import MapView from './components/MapView.jsx'
import SearchBox from './components/SearchBox.jsx'
import StopList from './components/StopList.jsx'
import Suggestions from './components/Suggestions.jsx'
import TripDiagram from './components/TripDiagram.jsx'
import { reverseGeocode } from './api/geocode.js'
import { getPois } from './api/pois.js'
import { optimizeStops } from './api/routing.js'
import { findEateries } from './api/food.js'
import { addMinutes, cheapestInsertion, fmtMin, uid } from './lib/geo.js'
import { MEAL, mealSpot, mealsInTrip, pickEatery } from './lib/meals.js'
import { poiToStop, surpriseDestination, surpriseStops } from './lib/surprise.js'
import { exploreRadius, useDeck, usePois, useRoute, useWaypoints } from './state/hooks.js'
import { shareUrl, useTrip } from './state/useTrip.js'

const PLACE_HINT = {
  start: 'Tap the map to set your start',
  end: 'Tap the map to set your destination',
  stop: 'Tap the map to add a stop',
}

export default function App() {
  const [trip, dispatch] = useTrip()
  const [placing, setPlacing] = useState(trip.start ? null : 'start')
  const [busy, setBusy] = useState('')
  const [toast, setToast] = useState(null) // { msg, undo? }
  const toastTimer = useRef(0)
  const center = useRef(null)

  const waypoints = useWaypoints(trip)
  const route = useRoute(waypoints, trip.mode)
  const pois = usePois(trip)
  const deck = useDeck(pois.list, trip, waypoints)
  const [ideaId, setIdeaId] = useState(null)
  const focusIdea = deck.find((p) => p.id === ideaId) || deck[0]

  // Short status message; pass `undo` to offer an Undo button (kept up longer).
  const flash = (msg, undo) => {
    clearTimeout(toastTimer.current)
    setToast({ msg, undo })
    toastTimer.current = setTimeout(() => setToast(null), undo ? 6000 : 2200)
  }
  const withUndo = (msg) => {
    const prev = trip
    flash(msg, () => {
      dispatch({ type: 'restore', state: prev })
      setToast(null)
    })
  }

  const removeStop = (stop) => {
    withUndo(`Removed ${stop.name}`)
    dispatch({ type: 'removeStop', id: stop.id })
  }

  // Create a point instantly, then fill in its name from reverse geocoding.
  const placePoint = useCallback(
    (kind, latlng, name) => {
      const point = { id: uid(), lat: latlng.lat, lng: latlng.lng, name: name || '…' }
      if (kind === 'start') dispatch({ type: 'start', point })
      else if (kind === 'end') dispatch({ type: 'end', point })
      else {
        const openEnd = !trip.end && trip.endMode !== 'loop'
        const wps = waypoints.length ? waypoints : trip.start ? [trip.start] : []
        const { index } = cheapestInsertion(wps, point, openEnd)
        dispatch({ type: 'addStop', stop: { ...point, dwell: 30 }, index })
      }
      if (!name) reverseGeocode(latlng).then((n) => dispatch({ type: 'patch', id: point.id, patch: { name: n } }))
      setPlacing(null)
    },
    [dispatch, trip.end, trip.endMode, trip.start, waypoints],
  )

  const movePoint = (id, ll) => {
    dispatch({ type: 'patch', id, patch: { lat: ll.lat, lng: ll.lng, name: '…' } })
    reverseGeocode(ll).then((n) => dispatch({ type: 'patch', id, patch: { name: n } }))
  }

  const locate = () => {
    if (!navigator.geolocation) return flash('Location isn’t available in this browser')
    setBusy('locate')
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setBusy('')
        placePoint('start', { lat: pos.coords.latitude, lng: pos.coords.longitude })
      },
      () => {
        setBusy('')
        flash('Couldn’t get your location. Tap the map instead.')
        setPlacing('start')
      },
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }

  const addPoi = (p) => {
    dispatch({ type: 'addStop', stop: poiToStop(p), index: p.insertAt })
    flash(`Added ${p.name}`)
  }

  // Keep each meal at the point in the day where its time falls.
  const retimeMeals = (stops) => {
    let out = stops.filter((s) => !s.meal)
    for (const m of stops.filter((s) => s.meal)) {
      const at = mealsInTrip(trip).find((x) => x.key === m.meal)?.at
      if (at == null) continue
      const t = { ...trip, stops: out }
      const wps = [trip.start, ...out, ...(trip.endMode === 'loop' ? [trip.start] : trip.end ? [trip.end] : [])]
      const { index } = mealSpot(t, wps, at)
      out = [...out.slice(0, index), m, ...out.slice(index)]
    }
    return out
  }

  const triedFood = useRef(new Set())

  /** Add (or swap) a sit-down meal at the right time along the route. */
  const addMeal = async (meal, replacing) => {
    setBusy(`meal-${meal.key}`)
    try {
      const base = replacing ? trip.stops.filter((s) => s.id !== replacing.id) : trip.stops
      const t = { ...trip, stops: base }
      const wps = [trip.start, ...base, ...(trip.endMode === 'loop' ? [trip.start] : trip.end ? [trip.end] : [])]
      const spot = mealSpot(t, wps, meal.at)
      const places = await findEateries(spot.point, meal.kinds, trip.mode)
      if (replacing) triedFood.current.add(replacing.poiId)
      const p = pickEatery(places, spot, uid(), triedFood.current)
      if (!p) return flash(`Couldn’t find a place for ${meal.label.toLowerCase()} nearby`)
      const stop = { id: uid(), poiId: p.id, lat: p.lat, lng: p.lng, name: p.name, cat: 'food', dwell: meal.dwell, meal: meal.key }
      dispatch({ type: 'setStops', stops: [...base.slice(0, spot.index), stop, ...base.slice(spot.index)] })
      flash(`${meal.label} around ${addMinutes('00:00', meal.at)}: ${p.name}`)
    } catch {
      flash('Restaurant search is slow right now. Try again.')
    } finally {
      setBusy('')
    }
  }

  const toggleMeal = (meal) => {
    const existing = trip.stops.find((s) => s.meal === meal.key)
    if (existing) return removeStop(existing)
    addMeal(meal)
  }

  const swapMeal = (stop) => {
    const meal = mealsInTrip(trip).find((m) => m.key === stop.meal)
    if (meal) addMeal(meal, stop)
  }

  const surpriseMe = () => {
    const stops = retimeMeals(surpriseStops(trip, pois.list, uid()))
    dispatch({ type: 'setStops', stops })
    dispatch({ type: 'reshuffle' })
    const added = stops.filter((s) => !s.pinned && !s.meal).length
    flash(added ? `${added} surprise stop${added > 1 ? 's' : ''} added` : 'Nothing fits. Try a later arrival time.')
  }

  const surpriseEnd = async () => {
    setBusy('dest')
    try {
      const radius = exploreRadius(trip.mode, trip.budget)
      // Reuse the "around me" ideas already loaded; otherwise fetch them (Wikipedia answers first).
      const list =
        pois.area?.center && pois.area.radius === radius && pois.list.length
          ? pois.list
          : await new Promise((resolve, reject) => {
              let done = false
              const finish = (l) => !done && l.length && ((done = true), resolve(l))
              getPois({ center: { lat: trip.start.lat, lng: trip.start.lng }, radius }, undefined, finish)
                .then((l) => (finish(l), !done && reject(new Error('none'))))
                .catch((e) => !done && reject(e))
            })
      const p = surpriseDestination(trip.start, list, radius, uid(), new Set(trip.stops.map((s) => s.poiId)))
      if (!p) throw new Error('none')
      dispatch({ type: 'end', point: { id: uid(), lat: p.lat, lng: p.lng, name: p.name, surprise: true, cat: p.cat } })
      flash(`Heading to ${p.name}`)
    } catch {
      flash('Couldn’t find a destination. Try again.')
    } finally {
      setBusy('')
    }
  }

  const optimize = async () => {
    setBusy('opt')
    try {
      const stops = await optimizeStops({ start: trip.start, stops: trip.stops, end: trip.end, loop: trip.endMode === 'loop', mode: trip.mode })
      dispatch({ type: 'setStops', stops })
      flash('Stops reordered for the shortest route')
    } catch {
      flash('Couldn’t reorder right now')
    } finally {
      setBusy('')
    }
  }

  const share = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl(trip))
      flash('Link copied')
    } catch {
      flash('Copy the address bar to share')
    }
  }

  const clearAll = () => {
    withUndo('Trip cleared')
    dispatch({ type: 'reset' })
    setPlacing('start')
  }

  const area = pois.area?.center ? pois.area : null
  const corridor = trip.end && trip.endMode === 'point'

  return (
    <div className="app">
      <aside className="panel">
        <header className="brand">
          <h1>Wander</h1>
          {trip.start && (
            <div className="row-actions">
              <button className="icon" onClick={share} title="Copy share link" aria-label="Copy share link"><LinkSimple size={18} /></button>
              <button className="icon" onClick={clearAll} title="Start over" aria-label="Start over"><ArrowCounterClockwise size={18} /></button>
            </div>
          )}
        </header>

        {/* Route: start and (optional) destination, like a directions form */}
        <section className="route-card" aria-label="Route">
          <div className="route-row">
            <span className="route-dot start" aria-hidden />
            {trip.start && placing !== 'start' ? (
              <div className="field">
                <span className="field-text" title={trip.start.name}>{trip.start.name}</span>
                <button className="icon" onClick={() => setPlacing('start')} title="Change start" aria-label="Change start"><PencilSimple size={16} /></button>
              </div>
            ) : (
              <SearchBox near={center.current} onPick={(r) => placePoint('start', r, r.name)} placeholder="Where are you starting?" autoFocus={Boolean(trip.start)}>
                <button className="icon" onClick={locate} disabled={busy === 'locate'} title="Use my location" aria-label="Use my location">
                  <Crosshair size={16} weight={busy === 'locate' ? 'fill' : 'regular'} />
                </button>
              </SearchBox>
            )}
          </div>
          {trip.start && (
            <div className="route-row">
              <span className="route-dot end" aria-hidden />
              {trip.endMode === 'loop' ? (
                <div className="field"><ArrowsClockwise size={16} className="field-icon" aria-hidden /><span className="field-text muted-text">Back to the start</span></div>
              ) : trip.end && placing !== 'end' ? (
                <div className="field">
                  <span className="field-text" title={trip.end.name}>{trip.end.name}</span>
                  <button className="icon" onClick={() => setPlacing('end')} title="Change destination" aria-label="Change destination"><PencilSimple size={16} /></button>
                  <button className="icon" onClick={() => dispatch({ type: 'set', key: 'end', value: null })} title="Remove destination" aria-label="Remove destination"><X size={16} /></button>
                </div>
              ) : (
                <SearchBox near={trip.start} onPick={(r) => placePoint('end', r, r.name)} placeholder="Where to? (optional)" autoFocus={placing === 'end'}>
                  <button className={`icon ${placing === 'end' ? 'on' : ''}`} onClick={() => setPlacing(placing === 'end' ? null : 'end')} title="Tap the map instead" aria-label="Pick destination on the map" aria-pressed={placing === 'end'}>
                    <MapPin size={16} />
                  </button>
                  <button className="icon" onClick={surpriseEnd} disabled={busy === 'dest'} title="Surprise destination" aria-label="Pick a surprise destination">
                    <DiceFive size={16} />
                  </button>
                </SearchBox>
              )}
            </div>
          )}
        </section>

        {trip.start && (
          <>
            {/* When: leave at / need to be there by */}
            <section className="when" aria-label="Times">
              <TimeField label="Leave at" value={trip.depart} onChange={(v) => dispatch({ type: 'set', key: 'depart', value: v })} />
              <ArrowRight size={14} className="when-arrow" aria-hidden />
              <TimeField
                label={trip.endMode === 'loop' ? 'Back by' : trip.end ? 'Arrive by' : 'Done by'}
                value={trip.arriveBy}
                onChange={(v) => dispatch({ type: 'set', key: 'arriveBy', value: v })}
              />
              <span className="when-total">{fmtMin(trip.budget)}</span>
            </section>

            {/* How */}
            <section className="options" aria-label="Trip options">
              <div className="seg" role="group" aria-label="Route shape">
                <button className={trip.endMode !== 'loop' ? 'on' : ''} aria-pressed={trip.endMode !== 'loop'} onClick={() => dispatch({ type: 'endMode', value: 'point' })} title="End somewhere else">
                  <ArrowRight size={14} /> One way
                </button>
                <button className={trip.endMode === 'loop' ? 'on' : ''} aria-pressed={trip.endMode === 'loop'} onClick={() => dispatch({ type: 'endMode', value: 'loop' })} title="Come back to the start">
                  <ArrowsClockwise size={14} /> Loop
                </button>
              </div>
              <div className="seg" role="group" aria-label="Travel mode">
                <button className={trip.mode === 'car' ? 'on' : ''} onClick={() => dispatch({ type: 'set', key: 'mode', value: 'car' })} aria-pressed={trip.mode === 'car'}><Car size={14} /> Drive</button>
                <button className={trip.mode === 'foot' ? 'on' : ''} onClick={() => dispatch({ type: 'set', key: 'mode', value: 'foot' })} aria-pressed={trip.mode === 'foot'}><PersonSimpleWalk size={14} /> Walk</button>
              </div>
            </section>

            {/* Meals: offered only when the trip spans the usual time */}
            <MealPicker meals={mealsInTrip(trip)} stops={trip.stops} busy={busy} onToggle={toggleMeal} />

            <button className="btn primary block" onClick={surpriseMe} disabled={!pois.list.length}>
              <DiceFive size={18} weight="bold" /> {pois.list.length ? 'Surprise me' : 'Finding places…'}
            </button>

            {/* Stops */}
            <section className="group">
              <div className="group-head">
                <h2>Stops{trip.stops.length > 0 && <span className="count">{trip.stops.length}</span>}</h2>
                <div className="row-actions">
                  {trip.stops.length > 1 && (
                    <button className="btn ghost sm" onClick={optimize} disabled={busy === 'opt'} title="Reorder stops for the shortest route">
                      <ArrowsDownUp size={16} /> {busy === 'opt' ? 'Sorting…' : 'Optimize'}
                    </button>
                  )}
                </div>
              </div>
              {trip.stops.length ? (
                <StopList stops={trip.stops} dispatch={dispatch} onRemove={removeStop} onSwapMeal={swapMeal} busy={busy} />
              ) : (
                <p className="empty">No stops yet. Add ideas below or let Surprise me fill the time.</p>
              )}
              <SearchBox near={trip.start} onPick={(r) => placePoint('stop', r, r.name)} placeholder="Add a stop…">
                <button className={`icon ${placing === 'stop' ? 'on' : ''}`} onClick={() => setPlacing(placing === 'stop' ? null : 'stop')} title="Tap the map instead" aria-label="Add a stop on the map" aria-pressed={placing === 'stop'}>
                  <MapPin size={16} />
                </button>
              </SearchBox>
            </section>

            {/* Ideas */}
            <section className="group">
              <div className="group-head">
                <h2>{corridor ? 'Ideas along the way' : 'Ideas nearby'}</h2>
              </div>
              <Suggestions deck={deck} status={pois.status} trip={trip} dispatch={dispatch} onAdd={addPoi} selectedId={focusIdea?.id} onSelect={setIdeaId} />
            </section>
          </>
        )}
      </aside>

      <main className="stage">
        <MapView
          trip={trip}
          waypoints={waypoints}
          route={route}
          deck={deck}
          focusId={focusIdea?.id}
          area={area}
          placing={placing}
          onPlace={placePoint}
          onMovePoint={movePoint}
          onAddPoi={addPoi}
          onCenter={(c) => (center.current = { lat: c.lat, lng: c.lng })}
        />
        {placing && (
          <div className="hint">
            {PLACE_HINT[placing]}
            {(trip.start || placing !== 'start') && (
              <button className="icon" onClick={() => setPlacing(null)} aria-label="Cancel"><X size={14} /></button>
            )}
          </div>
        )}
        <TripDiagram trip={trip} waypoints={waypoints} route={route} />
        <div className="toast-region" aria-live="polite">
          {toast && (
            <div className="toast">
              {toast.msg}
              {toast.undo && <button onClick={toast.undo}>Undo</button>}
            </div>
          )}
        </div>
      </main>
    </div>
  )
}

/** Compact time picker that reads as "Leave at 10:00". */
function TimeField({ label, value, onChange }) {
  return (
    <label className="time-field">
      <span className="time-label">{label}</span>
      <input type="time" value={value} onChange={(e) => e.target.value && onChange(e.target.value)} aria-label={label} />
    </label>
  )
}

/** Breakfast / lunch / dinner toggles for the meals that fall inside the trip. */
function MealPicker({ meals, stops, busy, onToggle }) {
  if (!meals.length) return null
  return (
    <section className="meals" aria-label="Meals">
      <span className="time-label">Eat along the way</span>
      <div className="meal-chips">
        {meals.map((m) => {
          const on = stops.some((s) => s.meal === m.key)
          const loading = busy === `meal-${m.key}`
          return (
            <button
              key={m.key}
              className={`meal-chip ${on ? 'on' : ''}`}
              aria-pressed={on}
              disabled={loading}
              onClick={() => onToggle(m)}
              title={on ? `Remove ${m.label.toLowerCase()}` : `Add a ${m.label.toLowerCase()} stop around ${addMinutes('00:00', m.at)}`}
            >
              <m.Icon size={16} weight={on ? 'fill' : 'regular'} />
              <span className="meal-name">{m.label}</span>
              <span className="meal-time">{loading ? 'Finding…' : `~${addMinutes('00:00', m.at)}`}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}
