import { Warning } from '@phosphor-icons/react'
import { MODES, addMinutes, fmtMin } from '../lib/geo.js'

const toMin = (t) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}
// Route distance → minutes for a mode (real road distance, so no "winding" factor).
const minutesFor = (km, mode) => (km / MODES[mode].speed) * 60

/**
 * Warn when the destination is too far for the time window, with one-tap fixes:
 * a later arrival time, or a faster way to travel that fits.
 * `direct` is the road route straight from start to destination.
 */
export default function ReachCheck({ trip, direct, dispatch }) {
  if (!trip.end || trip.endMode === 'loop' || direct.status !== 'ok' || !direct.data) return null
  const travel = direct.data.duration / 60
  const km = direct.data.distance / 1000
  const budget = trip.budget
  const verb = MODES[trip.mode].doing.toLowerCase()

  if (travel <= budget * 0.75) return null

  // Too far: the trip can't even get there in time.
  if (travel > budget) {
    // Arrive-by that leaves a little slack, rounded up to 15 minutes.
    const need = Math.ceil((travel + 15) / 15) * 15
    const arriveAt = toMin(trip.depart) + need
    const arriveBy = addMinutes('00:00', arriveAt)
    // A window longer than a day can't be expressed with leave/arrive times.
    const canStretch = need < 1440
    const faster = Object.keys(MODES)
      .filter((m) => m !== trip.mode && minutesFor(km, m) < travel)
      .map((m) => ({ m, min: minutesFor(km, m) }))
      .filter((x) => x.min <= budget * 0.75)
      .sort((a, b) => b.min - a.min)[0] // the slowest mode that still fits: closest to what they picked

    return (
      <div className="reach warn" role="alert">
        <Warning size={16} weight="fill" className="reach-icon" aria-hidden />
        <div className="reach-body">
          <p>
            <strong>{trip.end.name}</strong> is about {fmtMin(travel)} away {verb}, but you have {fmtMin(budget)}.
          </p>
          <div className="reach-actions">
            {canStretch && (
              <button className="btn sm ghost" onClick={() => dispatch({ type: 'set', key: 'arriveBy', value: arriveBy })}>
                Arrive by {arriveBy}
                {arriveAt >= 1440 ? ' tomorrow' : ''}
              </button>
            )}
            {faster && (
              <button className="btn sm ghost" onClick={() => dispatch({ type: 'set', key: 'mode', value: faster.m })}>
                {MODES[faster.m].label} instead (~{fmtMin(faster.min)})
              </button>
            )}
          </div>
        </div>
      </div>
    )
  }

  // Reachable, but most of the time is travel.
  return (
    <p className="reach note">
      Getting there takes about {fmtMin(travel)} of your {fmtMin(budget)}, so there’s little time for stops.
    </p>
  )
}
