import { describe, expect, it } from 'vitest'
import { closedAllWindow, parseHours, visitStatus } from '../src/lib/hours.js'

// 7 Dec 2026 is a Monday.
const day = (offset) => new Date(2026, 11, 7 + offset)
const MON = day(0)
const SAT = day(5)
const SUN = day(6)
const h = (hh, mm = 0) => hh * 60 + mm

describe('opening hours', () => {
  const office = 'Mo-Fr 09:00-17:00; Sa 10:00-16:00'

  it('parses the common format', () => {
    const week = parseHours(office)
    expect(week[0]).toEqual([[540, 1020]])
    expect(week[5]).toEqual([[600, 960]])
    expect(week[6] ?? []).toEqual([]) // closed on Sunday
  })

  it('returns null for formats it does not understand', () => {
    expect(parseHours('Jan-Mar Mo 10:00-12:00')).toBeNull()
    expect(parseHours('sunrise-sunset')).toBeNull()
    expect(parseHours('')).toBeNull()
  })

  it('says open, closing soon or closed', () => {
    expect(visitStatus(office, MON, h(10), h(11)).state).toBe('open')
    expect(visitStatus(office, MON, h(16, 30), h(17, 30))).toMatchObject({ state: 'closes', text: 'Closes at 17:00' })
    expect(visitStatus(office, MON, h(8), h(9)).state).toBe('closed')
    expect(visitStatus(office, SUN, h(12), h(13))).toMatchObject({ state: 'closed', text: 'Closed that day' })
  })

  it('handles hours that run past midnight', () => {
    const bar = 'Fr 18:00-02:00'
    expect(visitStatus(bar, SAT, h(1), h(1, 30)).state).toBe('open')
    expect(visitStatus(bar, SAT, h(3), h(4)).state).toBe('closed')
  })

  it('treats 24/7 as always open', () => {
    expect(visitStatus('24/7', SUN, h(3), h(4))).toMatchObject({ state: 'open', text: 'Open 24 hours' })
  })

  it('knows when a place is shut for the whole trip', () => {
    expect(closedAllWindow(office, SUN, h(10), h(14))).toBe(true)
    expect(closedAllWindow(office, MON, h(16), h(20))).toBe(false)
    expect(closedAllWindow('nonsense', MON, h(10), h(14))).toBe(false)
  })
})
