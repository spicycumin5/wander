import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useState } from 'react'
import { ArrowsClockwise, CaretDown, Clock, DotsSixVertical, MapPin, Warning, Minus, Plus, PushPin, X } from '@phosphor-icons/react'
import { useDetails } from '../api/details.js'
import MapLinks from './MapLinks.jsx'
import { fmtMin } from '../lib/geo.js'
import { CAT } from '../lib/categories.js'
import { MEAL } from '../lib/meals.js'

function Row({ stop, index, dispatch, onRemove, onSwapMeal, busy, status }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: stop.id })
  const style = { transform: CSS.Transform.toString(transform), transition }
  const [open, setOpen] = useState(false)
  const d = useDetails(stop)
  const cat = CAT[stop.cat]
  const meal = MEAL[stop.meal]
  const Icon = meal?.Icon || cat?.Icon || MapPin
  // One short line: meal name, else the article's first sentence, else the category.
  const line = meal ? [meal.label, stop.blurb].filter(Boolean).join(' · ') : stop.note === 'sunset' ? 'Timed for sunset' : firstSentence(d.text) || cat?.label || ''
  const dwell = (d) => dispatch({ type: 'patch', id: stop.id, patch: { dwell: Math.max(0, stop.dwell + d) } })
  return (
    <li ref={setNodeRef} style={style} className={`stop ${isDragging ? 'dragging' : ''} ${open ? 'open' : ''}`}>
      <div className="stop-row">
      <button className="handle" {...attributes} {...listeners} aria-label={`Reorder ${stop.name}`} title="Drag to reorder">
        <DotsSixVertical size={16} weight="bold" />
      </button>
      <span className="num">{index + 1}</span>
      <button className="stop-main" onClick={() => setOpen(!open)} aria-expanded={open} title={open ? 'Hide details' : 'Show details'}>
        {d.image ? (
          <img className="stop-thumb" src={d.image} alt="" width={40} height={40} loading="lazy" />
        ) : (
          <span className="stop-thumb icon-thumb" aria-hidden>{d.loading ? null : <Icon size={18} />}</span>
        )}
        <span className="stop-text">
          <span className="stop-name">
            <span>{stop.name}</span>
            {stop.pinned && <PushPin size={12} weight="fill" className="pinned-mark" aria-label="Pinned" />}
            <CaretDown size={12} className="caret" aria-hidden />
          </span>
          <span className="stop-line">
            <span className="stop-time">{fmtMin(stop.dwell)}</span>
            {status && status.state !== 'open' ? (
              <span className="stop-warn"><Warning size={12} weight="fill" aria-hidden /> {status.text}</span>
            ) : d.loading ? (
              <span className="sk sk-line" aria-hidden />
            ) : (
              line && <span className="stop-desc">{line}</span>
            )}
          </span>
        </span>
      </button>
      <button className="icon quiet" onClick={() => onRemove(stop)} title="Remove" aria-label={`Remove ${stop.name}`}>
        <X size={16} />
      </button>
      </div>
      {open && (
        <div className="stop-expand">
          <div className="stop-controls">
            <span className="dwell" title="Time spent here">
              <button onClick={() => dwell(-15)} aria-label="Less time"><Minus size={12} weight="bold" /></button>
              <span>{fmtMin(stop.dwell)}</span>
              <button onClick={() => dwell(15)} aria-label="More time"><Plus size={12} weight="bold" /></button>
            </span>
            {!meal && <button
              className={`btn ghost sm ${stop.pinned ? 'on' : ''}`}
              onClick={() => dispatch({ type: 'patch', id: stop.id, patch: { pinned: !stop.pinned } })}
              aria-pressed={!!stop.pinned}
              title="Pinned stops are kept when you press Surprise me again"
            >
              <PushPin size={14} weight={stop.pinned ? 'fill' : 'regular'} /> {stop.pinned ? 'Pinned' : 'Pin'}
            </button>}
            {meal && (
              <button className="btn ghost sm" onClick={() => onSwapMeal(stop)} disabled={busy === `meal-${stop.meal}`} title="Pick a different place to eat">
                <ArrowsClockwise size={14} /> {busy === `meal-${stop.meal}` ? 'Finding…' : 'Somewhere else'}
              </button>
            )}
          </div>
          {stop.hours && (
            <p className="stop-hours">
              <Clock size={14} aria-hidden /> <span>{status ? `${status.text}. ` : ''}Hours: {stop.hours}</span>
            </p>
          )}
          <StopDetails stop={stop} d={d} />
        </div>
      )}
    </li>
  )
}

function firstSentence(text) {
  if (!text) return ''
  const m = text.match(/^.+?[.!?](?=\s+[A-Z]|$)/)
  return (m ? m[0] : text).trim()
}

function StopDetails({ stop, d }) {
  return (
    <div className="stop-details">
      {d.image && <img src={d.image} alt={stop.name} width={120} height={90} loading="lazy" />}
      <div className="stop-details-text">
        {d.text && <p>{d.text}</p>}
        <MapLinks place={stop} wikiUrl={d.url} />
      </div>
    </div>
  )
}

export default function StopList({ stops, dispatch, onRemove, onSwapMeal, busy, statuses }) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const onDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return
    const from = stops.findIndex((s) => s.id === active.id)
    const to = stops.findIndex((s) => s.id === over.id)
    dispatch({ type: 'setStops', stops: arrayMove(stops, from, to) })
  }
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={stops.map((s) => s.id)} strategy={verticalListSortingStrategy}>
        <ol className="stops">
          {stops.map((s, i) => (
            <Row key={s.id} stop={s} index={i} dispatch={dispatch} onRemove={onRemove} onSwapMeal={onSwapMeal} busy={busy} status={statuses?.get(s.id)} />
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  )
}
