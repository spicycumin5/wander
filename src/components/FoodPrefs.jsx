import { addMinutes } from '../lib/geo.js'
import { DIETS, MEALS, STYLES } from '../lib/meals.js'

const SHORT = { vegetarian: 'Veggie', gluten_free: 'Gluten-free' }

/** Diet, kind of place, cuisine and preferred mealtimes. */
export default function FoodPrefs({ id, food, onChange, onTime }) {
  return (
    <div className="food-prefs" id={id}>
      <div className="pref-row">
        <span className="time-label">Diet</span>
        <div className="seg" role="group" aria-label="Diet">
          {DIETS.map((d) => (
            <button key={d.key} className={food.diet === d.key ? 'on' : ''} aria-pressed={food.diet === d.key} onClick={() => onChange({ diet: d.key })} title={d.label}>
              {SHORT[d.key] || d.label}
            </button>
          ))}
        </div>
      </div>

      <div className="pref-row">
        <span className="time-label">Place</span>
        <div className="seg" role="group" aria-label="Kind of place">
          {STYLES.map((s) => (
            <button key={s.key} className={food.style === s.key ? 'on' : ''} aria-pressed={food.style === s.key} onClick={() => onChange({ style: s.key })}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <label className="pref-row">
        <span className="time-label">Cuisine</span>
        <input
          className="pref-input"
          type="text"
          name="cuisine"
          autoComplete="off"
          spellCheck={false}
          placeholder="Any, e.g. thai, pizza"
          value={food.cuisine}
          onChange={(e) => onChange({ cuisine: e.target.value })}
        />
      </label>

      <div className="pref-times" role="group" aria-label="Mealtimes">
        {MEALS.map((m) => {
          const custom = food.times?.[m.key]
          return (
            <label key={m.key} className="pref-time">
              <span className="time-label">
                {m.label}
                {custom ? (
                  <button className="pref-auto" onClick={(e) => (e.preventDefault(), onTime(m.key, ''))} title={`Use the usual ${m.label.toLowerCase()} time`}>
                    Reset
                  </button>
                ) : (
                  <span className="pref-usual"> · usual</span>
                )}
              </span>
              <input
                type="time"
                className={custom ? 'set' : ''}
                value={custom || addMinutes('00:00', m.target)}
                onChange={(e) => onTime(m.key, e.target.value)}
                aria-label={`${m.label} time`}
              />
            </label>
          )
        })}
      </div>
      <p className="pref-note">Set a time to plan that meal around it. Meals appear when they fall inside your trip.</p>
    </div>
  )
}
