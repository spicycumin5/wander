import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Pulse, X } from '@phosphor-icons/react'
import { getVersion, overall, subscribe, summary } from '../api/monitor.js'

const LABEL = {
  ok: 'OK',
  idle: 'Not used',
  slow: 'Slow',
  flaky: 'Some failures',
  over: 'Near its limit',
  down: 'Not responding',
  limited: 'Rate-limited',
}
const HEADLINE = {
  ok: 'All services are working normally.',
  idle: 'No requests yet.',
  slow: 'A service is responding slowly.',
  flaky: 'A service is failing some requests. Wander falls back where it can.',
  over: 'Wander is using a service more than its usage policy allows.',
  down: 'A service is not responding. Wander uses fallbacks and saved results.',
  limited: 'A service has asked Wander to slow down. It’s paused and fallbacks are in use.',
}

const fmtMs = (ms) => (ms == null ? '–' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`)

/** Header button that shows how the free services are doing, and whether any is rate-limiting us. */
export default function ServiceStatus() {
  const version = useSyncExternalStore(subscribe, getVersion)
  const [open, setOpen] = useState(false)
  const [tick, setTick] = useState(0)
  const dialog = useRef(null)

  // Refresh "last 10 minutes" numbers while the panel is open.
  useEffect(() => {
    if (!open) return
    const t = setInterval(() => setTick((n) => n + 1), 5000)
    return () => clearInterval(t)
  }, [open])

  const rows = useMemo(() => summary(), [version, tick]) // eslint-disable-line react-hooks/exhaustive-deps
  const worst = overall(rows)
  const alert = ['limited', 'down', 'over'].includes(worst)

  const show = () => {
    setOpen(true)
    dialog.current?.showModal()
  }
  const hide = () => dialog.current?.close()

  return (
    <>
      <button
        className={`icon status-btn s-${worst}`}
        onClick={show}
        title={`Service status: ${LABEL[worst]}`}
        aria-label={`Service status: ${LABEL[worst]}`}
      >
        <Pulse size={18} weight={alert ? 'bold' : 'regular'} />
        {worst !== 'ok' && worst !== 'idle' && <span className="status-dot" aria-hidden="true" />}
      </button>

      <dialog
        ref={dialog}
        className="status-dialog"
        aria-labelledby="status-title"
        onClose={() => setOpen(false)}
        onClick={(e) => e.target === e.currentTarget && hide()}
      >
        {open && (
          <div className="status-body">
            <header className="status-head">
              <div>
                <h2 id="status-title">Service status</h2>
                <p className={`status-headline s-${worst}`} role="status">{HEADLINE[worst]}</p>
              </div>
              <button className="icon" onClick={hide} aria-label="Close" autoFocus>
                <X size={18} />
              </button>
            </header>

            <ul className="status-list">
              {rows.map((r) => (
                <li key={r.key} className="status-row">
                  <div className="status-main">
                    <span className={`status-pill s-${r.state}`}>{LABEL[r.state]}</span>
                    <strong>{r.name}</strong>
                    <span className="muted-text">{r.use}</span>
                  </div>
                  <div className="status-meta">
                    {r.requests > 0 ? (
                      <>
                        <span>{r.requests} request{r.requests > 1 ? 's' : ''}</span>
                        {r.avgMs != null && <span>{fmtMs(r.avgMs)} avg</span>}
                        <span title="Most requests in any one second / one minute">
                          peak {r.perSecPeak}/s · {r.perMinPeak}/min
                        </span>
                        {r.limited > 0 && <span className="bad">{r.limited} rate-limited</span>}
                        {r.timeouts > 0 && <span className="bad">{r.timeouts} timed out</span>}
                        {r.network + r.server > 0 && <span className="bad">{r.network + r.server} failed</span>}
                      </>
                    ) : (
                      <span>No requests yet{r.key !== 'tiles' ? ' (saved results may be in use)' : ''}</span>
                    )}
                  </div>
                  <div className="status-rule">
                    {r.note && `${r.note}. `}Limit: {r.rule}.
                  </div>
                </li>
              ))}
            </ul>
            <p className="status-foot">
              Last 10 minutes, this browser only. Wander waits one second between Nominatim requests, pauses any service that
              answers “too many requests”, and keeps saved results to use when a service is down. Run <code>npm run check:services</code>{' '}
              for a live check from your computer.
            </p>
          </div>
        )}
      </dialog>
    </>
  )
}
