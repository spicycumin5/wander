import { describe, expect, it } from 'vitest'
import { fitToTime } from '../src/lib/fit.js'

// Points ~0.5 km apart along a line, walking.
const p = (i) => ({ id: `p${i}`, lat: 55.95, lng: -3.2 + i * 0.008 })
const stop = (i, dwell, extra = {}) => ({ ...p(i), name: `Stop ${i}`, dwell, ...extra })
const base = { start: p(0), end: null, endMode: 'point', mode: 'foot' }

describe('make it fit', () => {
  it('leaves a trip that already fits alone', () => {
    const trip = { ...base, budget: 240, stops: [stop(1, 30), stop(2, 30)] }
    const r = fitToTime(trip)
    expect(r).toMatchObject({ removed: [], trimmed: 0, late: 0 })
  })

  it('shortens visits before dropping anything', () => {
    const trip = { ...base, budget: 120, stops: [stop(1, 60), stop(2, 60)] }
    const r = fitToTime(trip)
    expect(r.removed).toEqual([])
    expect(r.trimmed).toBeGreaterThan(0)
    expect(r.late).toBe(0)
    for (const s of r.stops) expect(s.dwell).toBeGreaterThanOrEqual(45)
  })

  it('drops stops when trimming is not enough, never meals or pinned ones', () => {
    const stops = [stop(1, 90, { pinned: true }), stop(2, 90), stop(3, 60, { meal: 'lunch' }), stop(4, 90)]
    const r = fitToTime({ ...base, budget: 200, stops })
    expect(r.removed.length).toBeGreaterThan(0)
    const kept = r.stops.map((s) => s.id)
    expect(kept).toContain('p1')
    expect(kept).toContain('p3')
    expect(r.late).toBe(0)
  })

  it('reports how late it still is when only meals and pins remain', () => {
    const stops = [stop(1, 120, { pinned: true }), stop(2, 120, { meal: 'lunch' })]
    const r = fitToTime({ ...base, budget: 60, stops })
    expect(r.stops).toHaveLength(2)
    expect(r.late).toBeGreaterThan(0)
  })
})
