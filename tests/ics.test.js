import { describe, expect, it } from 'vitest'
import { buildIcs } from '../src/lib/ics.js'

const date = new Date(2026, 11, 7)
const start = { id: 's', name: 'Edinburgh Castle', lat: 55.9486, lng: -3.1999 }
const museum = { id: 'm', name: 'Museum; of Art, Science\nand a very long name that goes on and on and on for a while', lat: 55.947, lng: -3.19, dwell: 60, hours: 'Mo-Su 10:00-17:00' }
const pub = { id: 'p', name: 'Late Pub', lat: 55.95, lng: -3.18, dwell: 60 }

function make(arrivals, leaves) {
  const trip = { mode: 'foot', endMode: 'point', stops: [museum, pub] }
  return buildIcs({ trip, waypoints: [start, museum, pub], schedule: { arrivals, leaves }, date })
}

describe('calendar export', () => {
  const ics = make([600, 620, 1410], [600, 680, 1470])
  const lines = ics.split('\r\n')

  it('is a calendar with one event per stop', () => {
    expect(lines[0]).toBe('BEGIN:VCALENDAR')
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true)
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2)
  })

  it('folds lines to at most 75 bytes', () => {
    for (const l of lines) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75)
  })

  it('escapes commas, semicolons and newlines in text', () => {
    const unfolded = ics.replace(/\r\n /g, '')
    const summary = unfolded.split('\r\n').find((l) => l.startsWith('SUMMARY:1.'))
    expect(summary).toContain('Museum\; of Art\\, Science\\nand')
  })

  it('uses local times and rolls past midnight into the next day', () => {
    expect(ics).toContain('DTSTART:20261207T102000')
    expect(ics).toContain('DTSTART:20261207T233000')
    expect(ics).toContain('DTEND:20261208T003000')
  })
})
