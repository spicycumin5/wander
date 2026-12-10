// A small parser for the common subset of OpenStreetMap's opening_hours format:
//   "24/7", "09:00-17:00", "Mo-Fr 09:00-17:00; Sa,Su 10:00-16:00", "Tu-Su 10:00-12:00,13:00-18:00",
//   "Mo off", "Fr 18:00-02:00", "PH off" (holidays are ignored).
// Anything fancier (months, dates, "sunset", week numbers…) returns null = unknown,
// and the app simply doesn't warn rather than guessing.

const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
const TIME = /^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})\+?$/

function parseDays(spec) {
  const out = new Set()
  for (const part of spec.split(',')) {
    const p = part.trim()
    if (p === 'PH' || p === 'SH') continue
    const m = p.match(/^(Mo|Tu|We|Th|Fr|Sa|Su)(?:-(Mo|Tu|We|Th|Fr|Sa|Su))?$/)
    if (!m) return null
    const a = DAYS.indexOf(m[1])
    const b = m[2] ? DAYS.indexOf(m[2]) : a
    for (let i = a; ; i = (i + 1) % 7) {
      out.add(i)
      if (i === b) break
    }
  }
  return out
}

function parseTimes(spec) {
  const out = []
  for (const part of spec.split(',')) {
    const m = part.trim().match(TIME)
    if (!m) return null
    const from = +m[1] * 60 + +m[2]
    let to = +m[3] * 60 + +m[4]
    if (to <= from) to += 1440 // runs past midnight
    out.push([from, to])
  }
  return out
}

/** Parse to a week table: week[day 0=Mo] = [[fromMin, toMin], ...]. Returns null if unsupported. */
export function parseHours(str) {
  if (!str || typeof str !== 'string') return null
  const s = str.trim()
  if (s === '24/7') return Array.from({ length: 7 }, () => [[0, 1440]])
  const week = Array.from({ length: 7 }, () => null)
  let any = false
  for (const raw of s.split(';')) {
    const rule = raw.trim()
    if (!rule) continue
    if (/^PH\b|^SH\b/.test(rule)) continue
    // "<days> <times|off>" or just "<times>"
    const m = rule.match(/^([A-Za-z,\- ]+?)\s+(.+)$/)
    let days, rest
    if (m && /^(Mo|Tu|We|Th|Fr|Sa|Su|PH|SH)/.test(m[1])) {
      days = parseDays(m[1].replace(/\s/g, ''))
      rest = m[2].trim()
    } else {
      days = new Set([0, 1, 2, 3, 4, 5, 6])
      rest = rule
    }
    if (!days) return null
    let times
    if (/^(off|closed)$/i.test(rest)) times = []
    else if (rest === '24/7' || rest === '00:00-24:00') times = [[0, 1440]]
    else times = parseTimes(rest)
    if (!times) return null
    for (const d of days) week[d] = times // later rules override earlier ones
    any = true
  }
  if (!any) return null
  // Days never mentioned are closed (OSM convention).
  return week.map((d) => d || [])
}

const dayIndex = (date) => (date.getDay() + 6) % 7 // JS Sunday=0 → Mo=0
const fmt = (min) => {
  const m = ((Math.round(min) % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** Open intervals in "minutes since the trip day's midnight" for that day and the next. */
function intervals(week, date) {
  const d = dayIndex(date)
  const prev = (d + 6) % 7
  const next = (d + 1) % 7
  return [
    ...week[prev].filter(([, t]) => t > 1440).map(([f, t]) => [f - 1440, t - 1440]),
    ...week[d],
    ...week[next].map(([f, t]) => [f + 1440, t + 1440]),
  ]
}

/**
 * Is the place open during a visit? Times are minutes since midnight of `date`
 * (may exceed 1440 for after midnight). Returns null when hours are unknown.
 */
export function visitStatus(hoursStr, date, arrive, leave) {
  const week = parseHours(hoursStr)
  if (!week) return null
  const iv = intervals(week, date)
  const at = iv.find(([f, t]) => arrive >= f && arrive < t)
  if (at) {
    if (leave > at[1] + 5) return { state: 'closes', text: `Closes at ${fmt(at[1])}`, until: at[1] }
    return { state: 'open', text: at[1] - at[0] >= 1440 ? 'Open 24 hours' : `Open until ${fmt(at[1])}` }
  }
  const next = iv.filter(([f]) => f > arrive).sort((a, b) => a[0] - b[0])[0]
  if (next && next[0] - arrive < 12 * 60) return { state: 'closed', text: `Closed when you arrive, opens ${fmt(next[0])}` }
  return { state: 'closed', text: 'Closed that day' }
}

/** True when known hours show the place closed for the whole window [from, to]. */
export function closedAllWindow(hoursStr, date, from, to) {
  const week = parseHours(hoursStr)
  if (!week) return false
  return !intervals(week, date).some(([f, t]) => f < to && t > from)
}
