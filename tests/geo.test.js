import { describe, expect, it } from 'vitest'
import { addMinutes, cheapestInsertion, fmtMin, haversine, kmToMin, minutesBetween } from '../src/lib/geo.js'

const edinburgh = { lat: 55.9533, lng: -3.1883 }
const glasgow = { lat: 55.8642, lng: -4.2518 }

describe('geo', () => {
  it('measures straight-line distance in km', () => {
    expect(haversine(edinburgh, glasgow)).toBeGreaterThan(66)
    expect(haversine(edinburgh, glasgow)).toBeLessThan(68)
    expect(haversine(edinburgh, edinburgh)).toBe(0)
  })

  it('converts straight-line distance to minutes, allowing for winding roads', () => {
    // 4.8 km/h walking, and roads ~30% longer than a straight line.
    expect(kmToMin(4.8, 'foot')).toBeGreaterThan(60)
    expect(kmToMin(4.8, 'foot')).toBeLessThan(85)
    expect(kmToMin(14, 'bike')).toBeGreaterThan(kmToMin(14, 'car'))
  })

  it('adds minutes and wraps past midnight', () => {
    expect(addMinutes('10:00', 90)).toBe('11:30')
    expect(addMinutes('23:30', 45)).toBe('00:15')
  })

  it('measures time windows, including overnight', () => {
    expect(minutesBetween('10:00', '14:00')).toBe(240)
    expect(minutesBetween('22:00', '02:00')).toBe(240)
  })

  it('formats durations', () => {
    expect(fmtMin(45)).toBe('45m')
    expect(fmtMin(125)).toMatch(/^2h0?5/)
  })

  it('inserts a point where it adds the least distance', () => {
    const a = { lat: 0, lng: 0 }
    const b = { lat: 0, lng: 1 }
    const c = { lat: 0, lng: 2 }
    const mid = { lat: 0.01, lng: 1.5 }
    expect(cheapestInsertion([a, b, c], mid, false).index).toBe(1)
  })
})
