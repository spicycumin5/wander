import { useMemo, useState } from 'react'
import { ArrowSquareOut, Diamond, Plus, Shuffle, X } from '@phosphor-icons/react'
import { useDetails } from '../api/details.js'
import MapLinks from './MapLinks.jsx'
import { CATEGORIES, CAT } from '../lib/categories.js'
import { fmtMin } from '../lib/geo.js'

const PAGE = 8
const detourText = (p) => (p.detourMin >= 1 ? `+${fmtMin(p.detourMin)}` : 'On your way')

/**
 * Ideas nearby: a featured card for the selected idea, then a browsable list.
 * Tap a row to feature it (and highlight it on the map), + to add, × to hide.
 */
export default function Suggestions({ deck, status, trip, dispatch, onAdd, selectedId, onSelect }) {
  const [sort, setSort] = useState('picks') // picks | near
  const [shown, setShown] = useState(PAGE)

  const list = useMemo(
    () => (sort === 'near' ? [...deck].sort((a, b) => a.detourMin - b.detourMin) : deck),
    [deck, sort],
  )
  const card = list.find((p) => p.id === selectedId) || list[0]
  const rest = list.filter((p) => p !== card)

  const shuffle = () => {
    setSort('picks')
    setShown(PAGE)
    onSelect(null)
    dispatch({ type: 'reshuffle' })
  }

  return (
    <div className="ideas">
      <div className="filters" role="group" aria-label="Kinds of places">
        {CATEGORIES.map(({ key, Icon, label }) => {
          const on = trip.cats.includes(key)
          return (
            <button
              key={key}
              className={`filter ${on ? 'on' : ''}`}
              onClick={() => dispatch({ type: 'toggleCat', key })}
              title={label}
              aria-label={label}
              aria-pressed={on}
            >
              <Icon size={18} />
            </button>
          )
        })}
        <span className="filters-sep" aria-hidden />
        <button
          className={`filter ${trip.gems ? 'on' : ''}`}
          onClick={() => dispatch({ type: 'set', key: 'gems', value: !trip.gems })}
          title="Prefer lesser-known places"
          aria-label="Prefer lesser-known places"
          aria-pressed={trip.gems}
        >
          <Diamond size={18} />
        </button>
      </div>

      {!card && status === 'loading' && (
        <div className="idea skeleton" aria-label="Loading ideas">
          <span className="sk sk-title" />
          <span className="sk sk-line" />
          <span className="sk sk-line short" />
        </div>
      )}
      {!card && status === 'error' && <p className="empty">Couldn’t reach the places services. Try again in a moment.</p>}
      {!card && status === 'ok' && <p className="empty">Nothing left here. Turn on more kinds of places or shuffle.</p>}

      {card && <Featured card={card} onAdd={onAdd} onSkip={() => dispatch({ type: 'skip', id: card.id })} />}

      {rest.length > 0 && (
        <>
          <div className="ideas-bar">
            <div className="seg" role="group" aria-label="Sort ideas">
              <button className={sort === 'picks' ? 'on' : ''} aria-pressed={sort === 'picks'} onClick={() => setSort('picks')}>Picks</button>
              <button className={sort === 'near' ? 'on' : ''} aria-pressed={sort === 'near'} onClick={() => setSort('near')}>Least detour</button>
            </div>
            <button className="btn ghost sm" onClick={shuffle} title="New random picks"><Shuffle size={14} /> Shuffle</button>
          </div>
          <ul className="idea-list">
            {rest.slice(0, shown).map((p) => (
              <IdeaRow
                key={p.id}
                place={p}
                onSelect={() => onSelect(p.id)}
                onAdd={() => onAdd(p)}
                onSkip={() => dispatch({ type: 'skip', id: p.id })}
              />
            ))}
          </ul>
          <p className="deck-count">
            {rest.length > shown ? (
              <button className="btn ghost sm" onClick={() => setShown(shown + PAGE)}>
                Show more ({rest.length - shown})
              </button>
            ) : (
              `${rest.length + 1} ideas`
            )}
            {status === 'loading' && ' · still searching…'}
          </p>
        </>
      )}
    </div>
  )
}

function Featured({ card, onAdd, onSkip }) {
  const details = useDetails(card)
  return (
    <article className="idea" key={card.id}>
      {details.image && <img className="idea-photo" src={details.image} alt={card.name} width={320} height={160} />}
      <header className="idea-head">
        {!details.image && <CardIcon cat={card.cat} />}
        <div className="idea-title">
          <h3>{card.name}</h3>
          <p className="meta">
            {CAT[card.cat].label}, {card.detourMin >= 1 ? `+${fmtMin(card.detourMin)} detour` : 'on your way'}
          </p>
        </div>
        {details.url && (
          <a className="icon" href={details.url} target="_blank" rel="noreferrer" title="Read more" aria-label={`Read more about ${card.name}`}>
            <ArrowSquareOut size={16} />
          </a>
        )}
      </header>
      {details.text ? <p className="blurb">{details.text}</p> : details.loading && <span className="sk sk-line" aria-hidden />}
      <MapLinks place={card} />
      <footer className="idea-actions">
        <button className="btn ghost" onClick={onSkip}><X size={16} /> Not for me</button>
        <button className="btn primary grow" onClick={() => onAdd(card)}><Plus size={16} weight="bold" /> Add stop</button>
      </footer>
    </article>
  )
}

function IdeaRow({ place, onSelect, onAdd, onSkip }) {
  const d = useDetails(place)
  const Icon = CAT[place.cat].Icon
  return (
    <li className="idea-row">
      <button className="idea-row-main" onClick={onSelect} title="Show details">
        {d.image ? (
          <img className="stop-thumb" src={d.image} alt="" width={40} height={40} loading="lazy" />
        ) : (
          <span className="stop-thumb icon-thumb" aria-hidden>{d.loading ? null : <Icon size={18} />}</span>
        )}
        <span className="stop-text">
          <span className="stop-name"><span>{place.name}</span></span>
          <span className="stop-line">
            <span className="stop-desc">{CAT[place.cat].label}</span>
            <span className="idea-detour">{detourText(place)}</span>
          </span>
        </span>
      </button>
      <button className="icon quiet" onClick={onSkip} title="Not for me" aria-label={`Hide ${place.name}`}><X size={16} /></button>
      <button className="icon add" onClick={onAdd} title="Add stop" aria-label={`Add ${place.name}`}><Plus size={16} weight="bold" /></button>
    </li>
  )
}

function CardIcon({ cat }) {
  const Icon = CAT[cat].Icon
  return (
    <span className="idea-icon" aria-hidden>
      <Icon size={18} />
    </span>
  )
}
