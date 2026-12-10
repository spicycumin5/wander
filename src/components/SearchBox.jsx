import { useEffect, useRef, useState } from 'react'
import { MagnifyingGlass } from '@phosphor-icons/react'
import { searchPlaces, searchPlacesNow } from '../api/geocode.js'

/**
 * Type-ahead place search; picking a result places it. `children` render as
 * small trailing buttons inside the field (e.g. tap-the-map, my location).
 * Enter picks the first result, waiting for it if the search is still running.
 */
export default function SearchBox({ near, onPick, placeholder, children, autoFocus }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState([])
  const [status, setStatus] = useState('idle') // idle | loading | ok | error
  const [open, setOpen] = useState(false)
  const pendingEnter = useRef(false)
  const ctrlRef = useRef(null)

  const run = (query, explicit) => {
    ctrlRef.current?.abort()
    const ctrl = new AbortController()
    ctrlRef.current = ctrl
    setStatus('loading')
    setOpen(true)
    ;(explicit ? searchPlacesNow : searchPlaces)(query, near, ctrl.signal)
      .then((r) => {
        if (ctrl.signal.aborted) return
        setResults(r)
        setStatus('ok')
        if (pendingEnter.current && r[0]) pick(r[0])
      })
      .catch(() => !ctrl.signal.aborted && setStatus('error'))
      .finally(() => {
        if (!ctrl.signal.aborted) pendingEnter.current = false
      })
  }

  useEffect(() => {
    if (q.trim().length < 3) {
      ctrlRef.current?.abort()
      setResults([])
      setStatus('idle')
      return
    }
    // Don't let the type-ahead cancel an explicit (Enter) search already running.
    const t = setTimeout(() => !pendingEnter.current && run(q.trim(), false), 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q])

  useEffect(() => () => ctrlRef.current?.abort(), [])

  function pick(r) {
    pendingEnter.current = false
    onPick(r)
    setQ('')
    setResults([])
    setStatus('idle')
    setOpen(false)
  }

  const onKeyDown = (e) => {
    if (e.key !== 'Enter' || q.trim().length < 2) return
    if (results[0] && status === 'ok') return pick(results[0])
    pendingEnter.current = true
    run(q.trim(), true) // explicit search, with fallback provider
  }

  const showList = open && status !== 'idle'

  return (
    <div className={`search ${children ? 'has-actions' : ''}`}>
      <MagnifyingGlass size={16} className="search-icon" aria-hidden />
      <input
        type="search"
        name="place-search"
        autoComplete="off"
        spellCheck={false}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        aria-label={placeholder}
        aria-busy={status === 'loading'}
        autoFocus={autoFocus}
      />
      {children && <div className="search-actions">{children}</div>}
      {showList && (
        <ul className="search-results" aria-live="polite">
          {status === 'loading' && !results.length && <li className="search-note">Searching…</li>}
          {status === 'ok' && !results.length && <li className="search-note">No matches. Try another name.</li>}
          {status === 'error' && <li className="search-note">Search is slow right now. Press Enter to try again.</li>}
          {results.map((r) => (
            <li key={r.key + r.lat}>
              <button onMouseDown={(e) => e.preventDefault()} onClick={() => pick(r)}>
                <span>{r.name}</span>
                {r.area && <span className="meta">{r.area}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
