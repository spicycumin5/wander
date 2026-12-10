import { CheckCircle, NavigationArrow } from '@phosphor-icons/react'
import { addMinutes, fmtMin } from '../lib/geo.js'

const clock = (m) => addMinutes('00:00', m)

/** Google Maps directions from wherever you are to a place. */
function directionsUrl(to, mode) {
  const params = new URLSearchParams({
    api: '1',
    destination: `${to.lat.toFixed(6)},${to.lng.toFixed(6)}`,
    travelmode: mode === 'car' ? 'driving' : 'walking',
  })
  return `https://www.google.com/maps/dir/?${params}`
}

/**
 * Now mode: where you should be right now, what's next, and a one-tap
 * check-in that moves the rest of the day to match reality.
 */
export default function NowCard({ trip, waypoints, schedule, now, onCheckin }) {
  if (trip.day !== 0 || waypoints.length < 2) return null
  const { arrivals, leaves, finish, planned, checkin } = schedule
  const depart = arrivals[0]
  // Only while the trip is (nearly) happening.
  if (now < depart - 60 || now > finish + 60) return null

  const name = (w, i) => (i === waypoints.length - 1 && trip.endMode === 'loop' ? `back at ${w.name}` : w.name)
  let headline
  let sub
  let next // index of the next place to reach

  if (now < depart) {
    next = 1
    const mins = Math.round(depart - now)
    headline = mins <= 1 ? `Time to leave ${waypoints[0].name}` : `Leave in ${fmtMin(mins)}`
    sub = `First: ${name(waypoints[1], 1)}, ~${clock(arrivals[1])}`
  } else if (now >= finish) {
    headline = trip.endMode === 'loop' ? 'Back where you started' : 'You’ve arrived'
    sub = 'That’s the trip. Nice one.'
  } else {
    const at = waypoints.findIndex((w, i) => i > 0 && now >= arrivals[i] && now < leaves[i])
    if (at > 0) {
      next = at + 1 < waypoints.length ? at + 1 : null
      headline = `At ${waypoints[at].name}`
      sub = next ? `Until ${clock(leaves[at])}, then ${name(waypoints[next], next)}` : `Until ${clock(leaves[at])}`
    } else {
      next = arrivals.findIndex((t, i) => i > 0 && t > now)
      if (next < 0) next = waypoints.length - 1
      headline = `On the way to ${name(waypoints[next], next)}`
      sub = `Arrive ~${clock(arrivals[next])}`
    }
  }

  const drift = checkin ? Math.round(finish - planned) : 0
  const late = finish - depart - trip.budget
  const target = next != null ? waypoints[next] : null

  return (
    <section className="now-card" aria-live="polite" aria-label="Now">
      <div className="now-head">
        <span className="now-dot" aria-hidden />
        <span className="now-label">Now · {clock(now)}</span>
        {Math.abs(drift) >= 5 && (
          <span className={`now-drift ${drift > 0 ? 'late' : ''}`}>
            {drift > 0 ? `${fmtMin(drift)} behind plan` : `${fmtMin(-drift)} ahead of plan`}
          </span>
        )}
      </div>
      <strong className="now-title">{headline}</strong>
      <span className="now-sub">
        {sub}
        {late > 0 && ` · finishing ${fmtMin(late)} after ${trip.arriveBy}`}
      </span>
      {target && (
        <div className="now-actions">
          <button className="btn sm primary" onClick={() => onCheckin(target.id, now)} title="Update the rest of the day from now">
            <CheckCircle size={16} weight="bold" /> I’m at {target === waypoints[waypoints.length - 1] && trip.endMode === 'loop' ? 'the start' : target.name}
          </button>
          <a className="btn sm ghost" href={directionsUrl(target, trip.mode)} target="_blank" rel="noreferrer" title="Directions from where you are">
            <NavigationArrow size={14} /> Directions
          </a>
        </div>
      )}
    </section>
  )
}
