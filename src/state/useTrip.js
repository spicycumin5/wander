import { useEffect, useReducer } from 'react'
import { CATEGORIES } from '../lib/categories.js'
import { addMinutes, minutesBetween, uid } from '../lib/geo.js'
import { defaultFood } from '../lib/meals.js'

const STORAGE_KEY = 'wander-trip-v1'

export const initialTrip = {
  start: null, // { id, lat, lng, name }
  end: null,
  endMode: 'point', // 'point' | 'loop'
  stops: [], // { id, lat, lng, name, cat?, dwell, pinned?, poiId? }
  mode: 'car', // 'car' | 'bike' | 'foot'
  day: 0, // 0 = today, 1 = tomorrow, … (for weather and opening hours)
  checkin: null, // Now mode: { id, at, day } = arrived at waypoint `id` at minute `at`
  depart: '10:00', // leave the start at
  arriveBy: '14:00', // be at the destination (or done) by
  budget: 240, // minutes; always derived from depart → arriveBy
  cats: CATEGORIES.map((c) => c.key),
  gems: false,
  pace: 'balanced', // 'chill' | 'balanced' | 'packed'
  food: defaultFood, // { diet, style, cuisine, times: { lunch: '12:00', … } }
  skipped: [],
  seed: uid(),
}

function patchPoint(state, id, patch) {
  if (state.start?.id === id) return { ...state, start: { ...state.start, ...patch } }
  if (state.end?.id === id) return { ...state, end: { ...state.end, ...patch } }
  return { ...state, stops: state.stops.map((s) => (s.id === id ? { ...s, ...patch } : s)) }
}

function reducer(state, a) {
  switch (a.type) {
    case 'start':
      return { ...state, start: a.point }
    case 'end':
      return { ...state, end: a.point, endMode: 'point' }
    case 'endMode':
      return { ...state, endMode: a.value, end: a.value === 'loop' ? null : state.end }
    case 'addStop': {
      const stops = [...state.stops]
      stops.splice(a.index ?? stops.length, 0, a.stop)
      return { ...state, stops }
    }
    case 'patch':
      return patchPoint(state, a.id, a.patch)
    case 'removeStop':
      return { ...state, stops: state.stops.filter((s) => s.id !== a.id) }
    case 'setStops':
      return { ...state, stops: a.stops }
    case 'checkin':
      return { ...state, checkin: a.checkin }
    case 'startNow': {
      // Leave now, keep the same amount of time, forget earlier check-ins.
      const next = { ...state, day: 0, depart: a.depart, arriveBy: addMinutes(a.depart, state.budget), checkin: null }
      return next
    }
    case 'set': {
      const next = { ...state, [a.key]: a.value }
      // The time budget is simply the window between leaving and arriving.
      if (a.key === 'depart' || a.key === 'arriveBy') next.budget = minutesBetween(next.depart, next.arriveBy)
      return next
    }
    case 'food':
      return { ...state, food: { ...defaultFood, ...state.food, ...a.patch } }
    case 'toggleCat': {
      const on = state.cats.includes(a.key)
      return { ...state, cats: on ? state.cats.filter((k) => k !== a.key) : [...state.cats, a.key] }
    }
    case 'skip':
      return { ...state, skipped: [...state.skipped, a.id] }
    case 'reshuffle':
      return { ...state, seed: uid(), skipped: [] }
    case 'restore':
      return a.state
    case 'reset':
      return { ...initialTrip, pace: state.pace, food: state.food, mode: state.mode, day: state.day, depart: state.depart, arriveBy: state.arriveBy, budget: state.budget, seed: uid() }
    default:
      return state
  }
}

// ---- persistence: URL hash (shareable) wins over localStorage ----

const toB64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)))
const fromB64 = (b) => new TextDecoder().decode(Uint8Array.from(atob(b), (c) => c.charCodeAt(0)))

// Older saved trips only had a duration; derive the arrival time from it.
function withTimes(t) {
  if (!t.arriveBy) t.arriveBy = addMinutes(t.depart, t.budget)
  t.budget = minutesBetween(t.depart, t.arriveBy)
  return t
}

function load() {
  try {
    const hash = location.hash.startsWith('#t=') ? location.hash.slice(3) : ''
    const saved = localStorage.getItem(STORAGE_KEY)
    if (hash) {
      // Shared trip, but keep your own food preferences.
      const food = saved ? JSON.parse(saved).food : undefined
      return withTimes({ ...initialTrip, ...(food ? { food } : {}), ...JSON.parse(fromB64(decodeURIComponent(hash))) })
    }
    if (saved) return withTimes({ ...initialTrip, ...JSON.parse(saved) })
  } catch {
    /* ignore corrupt state */
  }
  return initialTrip
}

export function shareUrl(trip) {
  const { start, end, endMode, stops, mode, day, depart, arriveBy, pace } = trip
  const payload = toB64(JSON.stringify({ start, end, endMode, stops, mode, day, depart, arriveBy, pace }))
  return `${location.origin}${location.pathname}#t=${encodeURIComponent(payload)}`
}

export function useTrip() {
  const [trip, dispatch] = useReducer(reducer, undefined, load)

  useEffect(() => {
    const t = setTimeout(() => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(trip))
      // Keep the address bar shareable without adding history entries.
      if (trip.start) history.replaceState(null, '', shareUrl(trip))
      else history.replaceState(null, '', location.pathname)
    }, 400)
    return () => clearTimeout(t)
  }, [trip])

  return [trip, dispatch]
}

/** The trip's calendar day (local midnight). */
export function tripDate(day = 0) {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + day)
  return d
}

export const isoDate = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
