import { describe, expect, it } from 'vitest'
import { rainAt, timingCost } from '../src/lib/mood.js'

const rainByHour = Array.from({ length: 24 }, (_, h) => (h >= 12 && h < 14 ? 0.9 : 0.1))
const mood = { rainByHour, sunset: 16 * 60 + 40, sunsetInTrip: true }
const t = (h, m = 0) => h * 60 + m

describe('weather timing', () => {
  it('reads the chance of rain for a minute of the day', () => {
    expect(rainAt(mood, t(12, 30))).toBe(0.9)
    expect(rainAt(mood, t(9))).toBe(0.1)
    expect(rainAt(null, t(9))).toBe(0)
  })

  it('makes outdoor places costly in the rain, but not museums', () => {
    expect(timingCost('nature', t(12, 30), mood)).toBeGreaterThan(30)
    expect(timingCost('nature', t(10), mood)).toBeLessThan(10)
    expect(timingCost('museum', t(12, 30), mood)).toBe(0)
  })

  it('draws viewpoints towards sunset', () => {
    expect(timingCost('view', t(16, 20), mood)).toBeLessThan(-20)
    expect(timingCost('view', t(18), mood)).toBeGreaterThan(0)
  })

  it('costs nothing without a forecast', () => {
    expect(timingCost('view', t(12), null)).toBe(0)
  })
})
