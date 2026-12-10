import { googlePlaceUrl } from './links.js'
import { fmtMin } from './geo.js'

// Calendar export: one event per stop (plus arrival at the destination),
// as an .ics file that Google, Apple and Outlook calendars can import.
// Times are "floating" (no time zone), so they show as the local times planned.

const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')

// Lines longer than 75 octets must be folded (RFC 5545).
function fold(line) {
  const bytes = new TextEncoder().encode(line)
  if (bytes.length <= 75) return line
  const out = []
  let cur = ''
  let len = 0
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length
    if (len + n > (out.length ? 74 : 75)) {
      out.push(cur)
      cur = ''
      len = 0
    }
    cur += ch
    len += n
  }
  out.push(cur)
  return out.join('\r\n ')
}

const pad = (n) => String(n).padStart(2, '0')
function stamp(date, minutes) {
  const d = new Date(date)
  d.setMinutes(Math.round(minutes))
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`
}
function utcNow() {
  const d = new Date()
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
}

/**
 * @param date      the trip day (local midnight)
 * @param schedule  { arrivals[], leaves[] } in minutes since that midnight
 */
export function buildIcs({ trip, waypoints, schedule, date }) {
  const verb = trip.mode === 'car' ? 'Drive' : 'Walk'
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Wander//Trip planner//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Wander trip']
  const day = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
  const stopIds = new Set(trip.stops.map((s) => s.id))

  waypoints.forEach((w, i) => {
    if (i === 0) return
    const isStop = stopIds.has(w.id)
    const isLast = i === waypoints.length - 1
    if (!isStop && !isLast) return
    const prev = waypoints[i - 1]
    const travel = schedule.arrivals[i] - schedule.leaves[i - 1]
    const n = trip.stops.findIndex((s) => s.id === w.id) + 1
    const title = isStop ? `${n}. ${w.name}` : trip.endMode === 'loop' ? `Back at ${w.name}` : `Arrive at ${w.name}`
    const desc = [
      `${verb} ${fmtMin(travel)} from ${prev.name}.`,
      w.hours ? `Hours: ${w.hours}` : '',
      `Map: ${googlePlaceUrl(w)}`,
      'Planned with Wander.',
    ].filter(Boolean)
    const end = isStop ? schedule.leaves[i] : schedule.arrivals[i] + 15
    lines.push(
      'BEGIN:VEVENT',
      `UID:${w.id}-${i}-${day}@wander`,
      `DTSTAMP:${utcNow()}`,
      `DTSTART:${stamp(date, schedule.arrivals[i])}`,
      `DTEND:${stamp(date, end)}`,
      `SUMMARY:${esc(title)}`,
      `LOCATION:${esc(w.name)}`,
      `GEO:${w.lat.toFixed(6)};${w.lng.toFixed(6)}`,
      `DESCRIPTION:${esc(desc.join('\n'))}`,
      `URL:${googlePlaceUrl(w)}`,
      'END:VEVENT',
    )
  })
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}

export function downloadIcs(text, filename) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
