import { describe, expect, it } from 'vitest'
import { defaultFood, filterByPrefs, mealsInTrip, prefsKey } from '../src/lib/meals.js'

const at = (list, key) => list.find((m) => m.key === key)?.at
const trip = (depart, budget, food) => ({ depart, budget, food })

describe('meals in a trip', () => {
  it('offers meals whose usual time overlaps the trip', () => {
    expect(mealsInTrip(trip('10:00', 240)).map((m) => m.key)).toEqual(['lunch'])
    expect(mealsInTrip(trip('07:00', 14 * 60)).map((m) => m.key)).toEqual(['breakfast', 'lunch', 'dinner'])
    expect(mealsInTrip(trip('14:45', 120))).toEqual([])
  })

  it('aims for the usual time', () => {
    expect(at(mealsInTrip(trip('10:00', 240)), 'lunch')).toBe(12 * 60 + 45)
  })

  it('uses a chosen mealtime when it is inside the trip', () => {
    const food = { ...defaultFood, times: { lunch: '11:15' } }
    const m = mealsInTrip(trip('10:00', 240, food))[0]
    expect(m).toMatchObject({ key: 'lunch', at: 11 * 60 + 15, custom: true })
  })

  it('drops a chosen mealtime outside the trip', () => {
    const food = { ...defaultFood, times: { lunch: '15:00' } }
    expect(mealsInTrip(trip('10:00', 240, food))).toEqual([])
  })

  it('handles meals after midnight', () => {
    const food = { ...defaultFood, times: { dinner: '00:30' } }
    expect(at(mealsInTrip(trip('21:00', 300, food)), 'dinner')).toBe(1440 + 30)
  })

  it('only searches the chosen kind of place', () => {
    const food = { ...defaultFood, style: 'cafe' }
    expect(mealsInTrip(trip('10:00', 240, food))[0].kinds).toEqual(['cafe'])
  })
})

describe('food preferences', () => {
  const places = [
    { id: 1, name: 'Mama Roma', cuisine: 'italian;pizza', diet: {} },
    { id: 2, name: 'Green Leaf', cuisine: 'vegan', diet: { vegan: 'only' } },
    { id: 3, name: 'Thai Orchid', cuisine: 'thai', diet: { vegetarian: 'yes' } },
    { id: 4, name: 'Steak House', cuisine: 'steak_house', diet: { vegetarian: 'no' } },
    { id: 5, name: 'Corner Café', cuisine: '', diet: {}, closed: true },
  ]
  const names = (r) => r.places.map((p) => p.name)

  it('keeps places marked for the diet (vegan counts as vegetarian)', () => {
    expect(names(filterByPrefs(places, { ...defaultFood, diet: 'vegetarian' }))).toEqual(['Green Leaf', 'Thai Orchid'])
  })

  it('matches cuisine words, case-insensitively', () => {
    expect(names(filterByPrefs(places, { ...defaultFood, cuisine: 'Pizza' }))).toEqual(['Mama Roma'])
    expect(names(filterByPrefs(places, { ...defaultFood, cuisine: 'sushi, thai' }))).toEqual(['Thai Orchid'])
  })

  it('loosens with a note when nothing fits, but never picks a place marked "no"', () => {
    const r = filterByPrefs(places, { ...defaultFood, diet: 'gluten_free', cuisine: 'sushi' })
    expect(r.note).toMatch(/gluten-free/)
    expect(r.note).toMatch(/sushi/)
    const veg = filterByPrefs(places.filter((p) => p.id === 4 || p.id === 1), { ...defaultFood, diet: 'vegetarian' })
    expect(names(veg)).toEqual(['Mama Roma'])
  })

  it('skips places closed at mealtime, unless all are', () => {
    const open = (p) => !p.closed
    expect(names(filterByPrefs(places, defaultFood, open))).not.toContain('Corner Café')
    expect(names(filterByPrefs([places[4]], defaultFood, open))).toEqual(['Corner Café'])
  })

  it('has a stable key for the preferences', () => {
    expect(prefsKey(defaultFood)).toBe(prefsKey({ ...defaultFood, times: { lunch: '12:00' } }))
    expect(prefsKey({ ...defaultFood, cuisine: ' Thai ' })).toBe(prefsKey({ ...defaultFood, cuisine: 'thai' }))
  })
})
