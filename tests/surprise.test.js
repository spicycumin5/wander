import { describe, expect, it } from 'vitest'
import { estimateMinutes, paceDwell, surpriseStops } from '../src/lib/surprise.js'
import { CATEGORIES } from '../src/lib/categories.js'

// A grid of places around the start, a mix of categories.
const cats = CATEGORIES.map((c) => c.key)
const pois = Array.from({ length: 60 }, (_, i) => ({
  id: `poi${i}`,
  name: `Place ${i}`,
  cat: cats[i % cats.length],
  lat: 55.95 + ((i % 8) - 4) * 0.002,
  lng: -3.19 + (Math.floor(i / 8) - 4) * 0.003,
}))
const trip = (pace, extra = {}) => ({
  start: { id: 'start', lat: 55.95, lng: -3.19, name: 'Start' },
  end: null,
  endMode: 'point',
  mode: 'foot',
  depart: '10:00',
  budget: 360,
  stops: [],
  cats,
  gems: false,
  skipped: [],
  pace,
  ...extra,
})

describe('surprise me', () => {
  it('stays within the time budget', () => {
    for (const pace of ['chill', 'balanced', 'packed']) {
      const t = trip(pace)
      const stops = surpriseStops(t, pois, 'seed1')
      expect(stops.length).toBeGreaterThan(0)
      expect(estimateMinutes(t, stops)).toBeLessThanOrEqual(t.budget)
    }
  })

  it('plans fewer, longer stops when chill and more when packed', () => {
    const chill = surpriseStops(trip('chill'), pois, 'seed1')
    const packed = surpriseStops(trip('packed'), pois, 'seed1')
    expect(packed.length).toBeGreaterThan(chill.length)
    expect(paceDwell('museum', 'chill')).toBeGreaterThan(paceDwell('museum', 'balanced'))
    expect(paceDwell('museum', 'packed')).toBeLessThan(paceDwell('museum', 'balanced'))
    expect(paceDwell('view', 'packed')).toBeGreaterThanOrEqual(10)
  })

  it('keeps pinned stops and meals', () => {
    const pinned = { id: 'x', poiId: 'poi3', lat: 55.951, lng: -3.19, name: 'Pinned', dwell: 30, pinned: true }
    const meal = { id: 'y', poiId: 'food1', lat: 55.949, lng: -3.191, name: 'Lunch spot', dwell: 60, meal: 'lunch' }
    const stops = surpriseStops(trip('balanced', { stops: [pinned, meal] }), pois, 'seed2')
    expect(stops.map((s) => s.id)).toEqual(expect.arrayContaining(['x', 'y']))
    expect(stops.filter((s) => s.poiId === 'poi3')).toHaveLength(1)
  })

  it('only uses chosen categories and skips skipped places', () => {
    const t = trip('packed', { cats: ['museum'], skipped: ['poi3'] })
    const stops = surpriseStops(t, pois, 'seed3')
    expect(stops.every((s) => s.cat === 'museum')).toBe(true)
    expect(stops.some((s) => s.poiId === 'poi3')).toBe(false)
  })

  it('gives a different set on a re-roll', () => {
    const a = surpriseStops(trip('balanced'), pois, 'seedA').map((s) => s.poiId)
    const b = surpriseStops(trip('balanced'), pois, 'seedB').map((s) => s.poiId)
    expect(a).not.toEqual(b)
  })
})
