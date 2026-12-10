import { Suspense, lazy, useCallback, useMemo, useRef, useState } from 'react'
import {
  ArrowCounterClockwise,
  ArrowRight,
  ArrowsClockwise,
  ArrowsDownUp,
  Bicycle,
  Car,
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Crosshair,
  DiceFive,
  LinkSimple,
  MapPin,
  PencilSimple,
  PersonSimpleWalk,
  Sun,
  SlidersHorizontal,
  SunHorizon,
  X,
} from '@phosphor-icons/react'
import FoodPrefs from './components/FoodPrefs.jsx'
import ServiceStatus from './components/ServiceStatus.jsx'

// The map (Leaflet) is the biggest part of the app: load it separately so the panel shows first.
const MapView = lazy(() => import('./components/MapView.jsx'))
import NowCard from './components/NowCard.jsx'
import ReachCheck from './components/ReachCheck.jsx'
import SearchBox from './components/SearchBox.jsx'
import StopList from './components/StopList.jsx'
import Suggestions from './components/Suggestions.jsx'
import TripDiagram from './components/TripDiagram.jsx'
import { reverseGeocode } from './api/geocode.js'
import { getPois } from './api/pois.js'
import { optimizeStops } from './api/routing.js'
import { findEateries } from './api/food.js'
import { MODES, addMinutes, cheapestInsertion, fmtMin, uid } from './lib/geo.js'
import { MEAL, defaultFood, filterByPrefs, mealSpot, mealsInTrip, pickEatery, prefsKey } from './lib/meals.js'
import { fitToTime } from './lib/fit.js'
import { buildIcs, downloadIcs } from './lib/ics.js'
import { visitStatus } from './lib/hours.js'
import { useWeather } from './api/weather.js'
import { PACES, poiToStop, surpriseDestination, surpriseStops } from './lib/surprise.js'
import { exploreRadius, todayKey, useDeck, useNow, usePois, useRoute, useSchedule, useStopHours, useWaypoints } from './state/hooks.js'
import { isoDate, shareUrl, tripDate, useTrip } from './state/useTrip.js'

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

  // The day: weather for it, and opening hours checked against arrival times.
  const date = useMemo(() => tripDate(trip.day), [trip.day])
  const fromMin = toMinutes(trip.depart)
  const toMin = fromMin + trip.budget
  const weather = useWeather(trip.start, isoDate(date), fromMin, toMin)
  const ctx = useMemo(() => ({ mood: weather.data, date, from: fromMin, to: toMin }), [weather.data, date, fromMin, toMin])
  const schedule = useSchedule(trip, waypoints, route)
  // Straight from start to destination, to tell whether it's reachable at all.
  const directPts = useMemo(
    () => (trip.start && trip.end && trip.endMode !== 'loop' ? [trip.start, trip.end] : []),
    [trip.start, trip.end, trip.endMode],
  )
  const direct = useRoute(directPts, trip.mode)
  const now = useNow(trip.day === 0)
  useStopHours(trip.stops, dispatch)
  const statuses = useMemo(() => {
    const out = new Map()
    for (const s of trip.stops) {
      const at = schedule.byId.get(s.id)
      const st = at && s.hours ? visitStatus(s.hours, date, at.arrive, at.leave) : null
      if (st) out.set(s.id, st)
    }
    return out
  }, [trip.stops, schedule, date])

  const deck = useDeck(pois.list, trip, waypoints, ctx)
  const [ideaId, setIdeaId] = useState(null)
  // Phones: the panel is a bottom sheet with Plan / Ideas tabs. Scrolling it
  // down shrinks the map so there's room to read; back at the top, it grows.
  const [tab, setTab] = useState('plan')
  const [sheetTall, setSheetTall] = useState(false)
  const panelRef = useRef(null)
  const onPanelScroll = (e) => {
    const y = e.currentTarget.scrollTop
    if (y > 60 && !sheetTall) setSheetTall(true)
    else if (y < 8 && sheetTall) setSheetTall(false)
  }
  const switchTab = (t) => {
    setTab(t)
    panelRef.current?.scrollTo({ top: 0 })
  }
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
      const point = { id: uid(), lat: latlng.lat, lng: latlng.lng, name: name || '…', ...(latlng.key ? { osm: latlng.key } : {}) }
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
    dispatch({ type: 'addStop', stop: poiToStop(p, trip.pace), index: p.insertAt })
    flash(`Added ${p.name}`)
  }

  // Keep each meal at the point in the day where its time falls.
  const retimeMeals = (stops, t0 = trip) => {
    let out = stops.filter((s) => !s.meal)
    for (const m of stops.filter((s) => s.meal)) {
      const at = mealsInTrip(t0).find((x) => x.key === m.meal)?.at
      if (at == null) continue
      const t = { ...trip, stops: out }
      const wps = [trip.start, ...out, ...(trip.endMode === 'loop' ? [trip.start] : trip.end ? [trip.end] : [])]
      const { index } = mealSpot(t, wps, at)
      out = [...out.slice(0, index), m, ...out.slice(index)]
    }
    return out
  }

  const triedFood = useRef(new Set())

  const food = trip.food || defaultFood

  /** Pick a place for a meal that suits the preferences and is open then. */
  const findMeal = async (meal, base) => {
    const t = { ...trip, stops: base }
    const wps = [trip.start, ...base, ...(trip.endMode === 'loop' ? [trip.start] : trip.end ? [trip.end] : [])]
    const spot = mealSpot(t, wps, meal.at)
    const places = await findEateries(spot.point, meal.kinds, trip.mode)
    const open = (p) => !p.hours || visitStatus(p.hours, date, meal.at, meal.at + meal.dwell)?.state !== 'closed'
    const { places: fits, note } = filterByPrefs(places, food, open)
    const p = pickEatery(fits, spot, uid(), triedFood.current)
    if (!p) return null
    const stop = {
      id: uid(), poiId: p.id, lat: p.lat, lng: p.lng, name: p.name, cat: 'food', dwell: meal.dwell, meal: meal.key,
      hours: p.hours || undefined, prefs: prefsKey(food),
      blurb: [p.cuisine && p.cuisine.split(';').slice(0, 2).join(', ').replace(/_/g, ' '), p.kind].filter(Boolean).join(' · '),
    }
    return { stop, index: spot.index, note }
  }

  /** Add (or swap) a sit-down meal at the right time along the route. */
  const addMeal = async (meal, replacing) => {
    setBusy(`meal-${meal.key}`)
    try {
      const base = replacing ? trip.stops.filter((s) => s.id !== replacing.id) : trip.stops
      if (replacing) triedFood.current.add(replacing.poiId)
      const found = await findMeal(meal, base)
      if (!found) return flash(`Couldn’t find a place for ${meal.label.toLowerCase()} nearby`)
      const { stop, index, note } = found
      dispatch({ type: 'setStops', stops: [...base.slice(0, index), stop, ...base.slice(index)] })
      flash(`${meal.label} around ${addMinutes('00:00', meal.at)}: ${stop.name}${note ? ` (${note})` : ''}`)
    } catch {
      flash('Restaurant search is slow right now. Try again.')
    } finally {
      setBusy('')
    }
  }

  // Meals picked before the food preferences last changed (any place suits no preferences).
  const hasPrefs = prefsKey(food) !== prefsKey(defaultFood)
  const staleMeals = hasPrefs ? trip.stops.filter((s) => s.meal && (s.prefs ?? prefsKey(defaultFood)) !== prefsKey(food)) : []

  const repickMeals = async () => {
    setBusy('repick')
    try {
      let stops = trip.stops
      const notes = []
      for (const old of staleMeals) {
        const meal = mealsInTrip(trip).find((m) => m.key === old.meal)
        if (!meal) continue
        const base = stops.filter((s) => s.id !== old.id)
        const found = await findMeal(meal, base)
        if (!found) {
          notes.push(`kept ${old.name}`)
          stops = stops.map((s) => (s.id === old.id ? { ...s, prefs: prefsKey(food) } : s))
          continue
        }
        stops = [...base.slice(0, found.index), found.stop, ...base.slice(found.index)]
        notes.push(`${meal.label.toLowerCase()} at ${found.stop.name}`)
      }
      dispatch({ type: 'setStops', stops })
      flash(notes.length ? `Updated: ${notes.join(', ')}` : 'Meals updated')
    } catch {
      flash('Restaurant search is slow right now. Try again.')
    } finally {
      setBusy('')
    }
  }

  const setFood = (patch) => dispatch({ type: 'food', patch })

  /** A preferred mealtime ('' = back to the usual time). Moves that meal's stop to match. */
  const setMealTime = (key, value) => {
    const times = { ...food.times }
    if (value) times[key] = value
    else delete times[key]
    const next = { ...trip, food: { ...food, times } }
    dispatch({ type: 'food', patch: { times } })
    if (trip.stops.some((s) => s.meal === key)) {
      const stops = retimeMeals(trip.stops, next)
      if (stops.length < trip.stops.length) flash(`${MEAL[key].label} is now outside your trip, so it was removed`)
      dispatch({ type: 'setStops', stops })
    }
  }

  const [prefsOpen, setPrefsOpen] = useState(false)

  const toggleMeal = (meal) => {
    const existing = trip.stops.find((s) => s.meal === meal.key)
    if (existing) return removeStop(existing)
    addMeal(meal)
  }

  const swapMeal = (stop) => {
    const meal = mealsInTrip(trip).find((m) => m.key === stop.meal)
    if (meal) addMeal(meal, stop)
  }

  /** Now mode: leave right now (rounded up to 5 min), keeping the same amount of time. */
  const startNow = () => {
    const d = new Date()
    const m = Math.ceil((d.getHours() * 60 + d.getMinutes()) / 5) * 5
    dispatch({ type: 'startNow', depart: addMinutes('00:00', m) })
    flash(`Leaving at ${addMinutes('00:00', m)}`)
  }

  const checkIn = (id, at) => {
    dispatch({ type: 'checkin', checkin: { id, at: Math.floor(at), day: todayKey() } })
    flash('Updated the rest of the day from now')
  }

  const exportCalendar = () => {
    const text = buildIcs({ trip, waypoints, schedule, date })
    downloadIcs(text, `wander-${isoDate(date)}.ics`)
    flash('Calendar file downloaded. Open it to add the stops.')
  }

  /** Bring a late trip back inside the time window (undoable). */
  const makeItFit = () => {
    const { stops, removed, trimmed, late } = fitToTime(trip, schedule.factor)
    if (!removed.length && !trimmed) return flash('Pinned stops and meals take longer than you have. Try a later arrival time.')
    withUndo(
      [
        removed.length && `Removed ${removed.map((s) => s.name).join(', ')}`,
        trimmed && `shortened visits by ${fmtMin(trimmed)}`,
      ]
        .filter(Boolean)
        .join(', ')
        .replace(/^s/, 'S') + (late ? `. Still ${fmtMin(late)} over: pinned stops and meals stay.` : ''),
    )
    dispatch({ type: 'setStops', stops: retimeMeals(stops) })
  }

  const surpriseMe = () => {
    const stops = retimeMeals(surpriseStops(trip, pois.list, uid(), ctx))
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
    <div className={`app ${sheetTall ? 'sheet-tall' : ''}`}>
      <aside className="panel" ref={panelRef} onScroll={onPanelScroll} data-tab={trip.start ? tab : 'plan'}>
        <header className="brand">
          <h1>Wander</h1>
          <div className="row-actions">
            <ServiceStatus />
            {trip.start && (
              <>
                <button className="icon" onClick={share} title="Copy share link" aria-label="Copy share link"><LinkSimple size={18} /></button>
                <button className="icon" onClick={clearAll} title="Start over" aria-label="Start over"><ArrowCounterClockwise size={18} /></button>
              </>
            )}
          </div>
        </header>

        {trip.start && (
          <nav className="tabs" role="tablist" aria-label="Panel">
            <button role="tab" aria-selected={tab === 'plan'} className={tab === 'plan' ? 'on' : ''} onClick={() => switchTab('plan')}>
              Plan{trip.stops.length > 0 && <span className="count">{trip.stops.length}</span>}
            </button>
            <button role="tab" aria-selected={tab === 'ideas'} className={tab === 'ideas' ? 'on' : ''} onClick={() => switchTab('ideas')}>
              Ideas{deck.length > 0 && <span className="count">{deck.length}</span>}
            </button>
          </nav>
        )}

        {trip.start && <NowCard trip={trip} waypoints={waypoints} schedule={schedule} now={now} onCheckin={checkIn} />}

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

        {trip.start && <ReachCheck trip={trip} direct={direct} dispatch={dispatch} />}

        {trip.start && (
          <>
            {/* Which day, and what the weather will be like */}
            <section className="day-row" aria-label="Day and weather">
              <select
                className="day-select"
                value={trip.day}
                onChange={(e) => dispatch({ type: 'set', key: 'day', value: Number(e.target.value) })}
                aria-label="Day of the trip"
              >
                {[0, 1, 2, 3, 4, 5, 6].map((d) => (
                  <option key={d} value={d}>{dayLabel(d)}</option>
                ))}
              </select>
              <WeatherLine weather={weather} />
            </section>

            {/* When: leave at / need to be there by */}
            <section className="when" aria-label="Times">
              <TimeField label="Leave at" value={trip.depart} onChange={(v) => dispatch({ type: 'set', key: 'depart', value: v })}>
                <button className="now-btn" onClick={startNow} title="Leave now, keeping the same amount of time">Now</button>
              </TimeField>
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
                {[['car', Car], ['bike', Bicycle], ['foot', PersonSimpleWalk]].map(([m, Icon]) => (
                  <button key={m} className={trip.mode === m ? 'on' : ''} onClick={() => dispatch({ type: 'set', key: 'mode', value: m })} aria-pressed={trip.mode === m} title={MODES[m].label}>
                    <Icon size={14} /> {MODES[m].label}
                  </button>
                ))}
              </div>
            </section>

            <section className="pref-row" aria-label="Pace">
              <span className="time-label">Pace</span>
              <div className="seg" role="group" aria-label="Pace">
                {Object.entries(PACES).map(([k, p]) => (
                  <button key={k} className={(trip.pace || 'balanced') === k ? 'on' : ''} aria-pressed={(trip.pace || 'balanced') === k} onClick={() => dispatch({ type: 'set', key: 'pace', value: k })} title={p.hint}>
                    {p.label}
                  </button>
                ))}
              </div>
            </section>

            {/* Meals: offered when the trip spans the usual (or chosen) time */}
            <MealPicker
              meals={mealsInTrip(trip)}
              stops={trip.stops}
              busy={busy}
              onToggle={toggleMeal}
              prefsOpen={prefsOpen}
              onPrefs={() => setPrefsOpen((o) => !o)}
              custom={food.diet !== 'any' || food.style !== 'any' || !!food.cuisine?.trim() || Object.keys(food.times || {}).length > 0}
            />
            {prefsOpen && <FoodPrefs id="food-prefs" food={food} onChange={setFood} onTime={setMealTime} />}
            {staleMeals.length > 0 && (
              <button className="btn block repick" onClick={repickMeals} disabled={busy === 'repick'}>
                {busy === 'repick' ? 'Finding places…' : `Find ${staleMeals.length > 1 ? 'meals' : MEAL[staleMeals[0].meal]?.label.toLowerCase() || 'a meal'} matching your preferences`}
              </button>
            )}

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
                <StopList stops={trip.stops} dispatch={dispatch} onRemove={removeStop} onSwapMeal={swapMeal} busy={busy} statuses={statuses} />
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
            <section className="group ideas-part">
              <div className="group-head">
                <h2>{corridor ? 'Ideas along the way' : 'Ideas nearby'}</h2>
              </div>
              <Suggestions deck={deck} status={pois.status} trip={trip} dispatch={dispatch} onAdd={addPoi} selectedId={focusIdea?.id} onSelect={setIdeaId} />
            </section>
          </>
        )}
      </aside>

      <main className="stage">
        <Suspense fallback={<div className="map map-loading" aria-label="Loading map" role="img" />}>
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
        </Suspense>
        {placing && (
          <div className="hint">
            {PLACE_HINT[placing]}
            {(trip.start || placing !== 'start') && (
              <button className="icon" onClick={() => setPlacing(null)} aria-label="Cancel"><X size={14} /></button>
            )}
          </div>
        )}
        <TripDiagram trip={trip} waypoints={waypoints} route={route} statuses={statuses} onFit={makeItFit} schedule={schedule} onExport={exportCalendar} />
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
function TimeField({ label, value, onChange, children }) {
  return (
    <label className="time-field">
      <span className="time-label">{label}{children}</span>
      <input type="time" value={value} onChange={(e) => e.target.value && onChange(e.target.value)} aria-label={label} />
    </label>
  )
}

/** Breakfast / lunch / dinner toggles for the meals that fall inside the trip, plus food preferences. */
function MealPicker({ meals, stops, busy, onToggle, prefsOpen, onPrefs, custom }) {
  return (
    <section className="meals" aria-label="Meals">
      <span className="time-label meals-label">
        Eat along the way
        <button
          className={`icon small ${custom ? 'on' : ''}`}
          onClick={onPrefs}
          aria-expanded={prefsOpen}
          aria-controls="food-prefs"
          aria-label="Food preferences"
          title="Diet, cuisine and mealtimes"
        >
          <SlidersHorizontal size={15} weight={custom ? 'bold' : 'regular'} />
        </button>
      </span>
      <div className="meal-chips">
        {!meals.length && <span className="muted-text meal-none">No mealtimes in this trip</span>}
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

const toMinutes = (t) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

function dayLabel(d) {
  if (d === 0) return 'Today'
  if (d === 1) return 'Tomorrow'
  return tripDate(d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })
}

const WEATHER_ICON = { clear: Sun, partly: CloudSun, cloud: Cloud, fog: CloudFog, rain: CloudRain, snow: CloudSnow, storm: CloudLightning }

/** "☁ 8–11° · Rain 70% ~13:00 · Sunset 15:41", plus a note when rain changes the picks. */
function WeatherLine({ weather }) {
  if (weather.loading) return <span className="weather muted-text">Checking the weather…</span>
  const w = weather.data
  if (!w) return <span className="weather muted-text">No forecast for this day</span>
  const Icon = WEATHER_ICON[w.kind] || Cloud
  const t = (m) => addMinutes('00:00', m)
  return (
    <span className="weather" title={w.wet ? 'Rain likely, so indoor places are suggested first' : undefined}>
      <Icon size={18} className="weather-icon" weight="duotone" />
      <span>{w.low === w.high ? `${w.low}°` : `${w.low}–${w.high}°`}</span>
      {w.rainChance >= 30 && <span className={w.wet ? 'weather-wet' : ''}>Rain {w.rainChance}% ~{t(w.rainAt)}</span>}
      {w.sunsetInTrip && <span><SunHorizon size={14} aria-hidden /> Sunset {t(w.sunset)}</span>}
      {w.wet && <span className="weather-note">Indoor ideas first</span>}
    </span>
  )
}
