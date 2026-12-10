import { useState } from 'react'
import { ArrowSquareOut, ArrowsClockwise, CalendarPlus, CaretDown, CaretUp, FlagCheckered, MagicWand } from '@phosphor-icons/react'
import { googleRouteUrl } from '../lib/links.js'
import { addMinutes, fmtKm, fmtMin, modeOf } from '../lib/geo.js'

const isPhone = () => window.matchMedia('(max-width: 820px)').matches

/** Trip summary plus a horizontal timeline: start, numbered stops, finish, with arrival times. */
export default function TripDiagram({ trip, waypoints, route, statuses, onFit, schedule, onExport }) {
  // On phones the timeline starts collapsed so it doesn't hide the map.
  const [open, setOpen] = useState(() => !isPhone())
  if (waypoints.length < 2) return null

  const legs = route.data?.legs
  const stopIndex = new Map(trip.stops.map((s, i) => [s.id, i]))

  const arrivals = schedule.arrivals
  const travelMin = (route.data?.duration ?? 0) / 60
  const dwellMin = trip.stops.reduce((s, x) => s + (x.dwell || 0), 0)
  const start = toMin(trip.depart)
  const total = schedule.finish - start
  const over = Boolean(legs) && total > trip.budget
  const v = (x) => (legs ? x : '-')

  const marker = (w, i) => {
    if (stopIndex.has(w.id)) return stopIndex.get(w.id) + 1
    if (i === 0) return trip.endMode === 'loop' ? <ArrowsClockwise size={14} weight="bold" /> : 'S'
    return trip.endMode === 'loop' ? <ArrowsClockwise size={14} weight="bold" /> : <FlagCheckered size={14} weight="bold" />
  }

  return (
    <section className={`diagram ${over ? 'over' : ''}`} aria-label="Trip summary">
      <header className="stats">
        <Stat label="Distance" value={v(fmtKm((route.data?.distance ?? 0) / 1000))} />
        <Stat label={modeOf(trip.mode).doing} value={v(fmtMin(travelMin))} />
        <Stat label="At stops" value={fmtMin(dwellMin)} />
        <Stat label="Finish" value={v(addMinutes('00:00', schedule.finish))} warn={over} />
        <Stat
          label={over ? 'Late by' : 'Spare'}
          value={legs ? fmtMin(Math.abs(trip.budget - total)) : '-'}
          warn={over}
          title={`Need to be done by ${trip.arriveBy}`}
        />
        {over && (
          <button className="btn sm fit-btn" onClick={onFit} title="Shorten visits or drop stops so you finish on time. Meals and pinned stops stay.">
            <MagicWand size={14} /> Make it fit
          </button>
        )}
        <button className="btn ghost sm cal-btn" aria-label="Add to calendar" onClick={onExport} disabled={!legs} title="Download a calendar file with each stop as an event">
          <CalendarPlus size={14} /> <span className="btn-text">Add to calendar</span>
        </button>
        <a className="btn ghost sm route-link" aria-label="Open route in Google Maps" href={googleRouteUrl(waypoints, trip.mode)} target="_blank" rel="noreferrer" title={waypoints.length > 11 ? 'Google Maps shows the first 9 stops' : 'Open this route in Google Maps'}>
          <span className="btn-text">Open in Google Maps</span> <ArrowSquareOut size={14} />
        </a>
        <button className="icon toggle" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? 'Hide timeline' : 'Show timeline'} title={open ? 'Hide timeline' : 'Show timeline'}>
          {open ? <CaretDown size={16} /> : <CaretUp size={16} />}
        </button>
      </header>

      {open && (
        <ol className={`timeline ${route.status === 'loading' ? 'loading' : ''}`}>
          {waypoints.map((w, i) => (
            <li className="tl-seg" key={w.id + i}>
              {i > 0 && (
                <span className={`tl-leg ${trip.mode}`} title={legs?.[i - 1] ? fmtKm(legs[i - 1].distance / 1000) : ''}>
                  <span>{legs?.[i - 1] ? fmtMin(legs[i - 1].duration / 60) : ''}</span>
                </span>
              )}
              <span className={`tl-node ${stopIndex.has(w.id) ? '' : 'end'}`}>
                <span className={`tl-dot ${['closed', 'closes'].includes(statuses?.get(w.id)?.state) ? 'warn' : ''}`} title={statuses?.get(w.id)?.text}>
                  {marker(w, i)}
                </span>
                <span className="tl-time">{legs ? addMinutes('00:00', arrivals[i]) : '--:--'}</span>
                <span className="tl-name" title={w.name}>{w.name}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      {route.status === 'error' && <p className="note">Couldn’t get a road route, so straight lines are shown.</p>}
    </section>
  )
}

function Stat({ label, value, warn, title }) {
  return (
    <span className={`stat ${warn ? 'warn' : ''}`} title={title}>
      <span className="label">{label}</span>
      <span className="value">{value}</span>
    </span>
  )
}

const toMin = (t) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}
