import { useEffect, useMemo, useState } from 'react'
import { fetchJSON } from './http.js'
import { HOUR, cached } from '../lib/persist.js'

// Forecast for the trip's day from Open-Meteo (free, no key, ~16 days ahead).
const cache = new Map()

// WMO weather codes → simple groups.
export function weatherKind(code) {
  if (code == null) return 'cloud'
  if (code <= 1) return 'clear'
  if (code <= 3) return 'partly'
  if (code <= 48) return 'fog'
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow'
  if (code >= 95) return 'storm'
  return 'rain'
}

async function getForecast(lat, lng, date) {
  const key = `${lat.toFixed(2)},${lng.toFixed(2)},${date}`
  if (!cache.has(key)) {
    const params = new URLSearchParams({
      latitude: lat.toFixed(3),
      longitude: lng.toFixed(3),
      hourly: 'temperature_2m,precipitation_probability,weather_code',
      daily: 'sunrise,sunset',
      timezone: 'auto',
      start_date: date,
      end_date: date,
    })
    const p = cached('weather', key, HOUR, () => fetchJSON(`https://api.open-meteo.com/v1/forecast?${params}`, { timeoutMs: 10000 }), { max: 20 })
    cache.set(key, p)
    p.catch(() => cache.delete(key))
  }
  return cache.get(key)
}

const toMin = (iso) => {
  const [h, m] = iso.slice(11, 16).split(':').map(Number)
  return h * 60 + m
}

/**
 * Weather summary over the trip window [from, to] (minutes since midnight).
 * → { kind, temp, rainChance, rainAt, sunset, wet, sunsetInTrip } or null.
 */
export function useWeather(start, date, from, to) {
  const [state, setState] = useState({ key: null, data: null })
  const key = start ? `${start.lat.toFixed(2)},${start.lng.toFixed(2)},${date}` : null
  useEffect(() => {
    if (!key) return
    let live = true
    getForecast(start.lat, start.lng, date)
      .then((d) => live && setState({ key, data: d }))
      .catch(() => live && setState({ key, data: null }))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const d = state.key === key ? state.data : null
  const loading = Boolean(key) && state.key !== key
  const data = useMemo(() => summarize(d, from, to), [d, from, to])
  return { loading, data }
}

function summarize(d, from, to) {
  if (!d?.hourly) return null

  const hours = d.hourly.time
    .map((t, i) => ({
      min: toMin(t),
      temp: d.hourly.temperature_2m[i],
      rain: d.hourly.precipitation_probability[i] ?? 0,
      code: d.hourly.weather_code[i],
    }))
    .filter((h) => h.min + 60 > from && h.min < Math.min(to, 1440))
  if (!hours.length) return null

  const temps = hours.map((h) => h.temp)
  const wettest = hours.reduce((a, b) => (b.rain > a.rain ? b : a))
  const wetHours = hours.filter((h) => ['rain', 'snow', 'storm'].includes(weatherKind(h.code))).length
  const mid = hours[Math.floor(hours.length / 2)]
  const sunset = d.daily?.sunset?.[0] ? toMin(d.daily.sunset[0]) : null
  const wet = wettest.rain >= 50 || wetHours >= hours.length / 2
  // Chance of rain (0–1) for each hour of the day, used to time outdoor stops.
  const rainByHour = d.hourly.time.map((t, i) => {
    const p = (d.hourly.precipitation_probability[i] ?? 0) / 100
    const wetCode = ['rain', 'snow', 'storm'].includes(weatherKind(d.hourly.weather_code[i]))
    return Math.max(p, wetCode ? 0.6 : 0)
  })
  const sunsetDry = sunset != null && (rainByHour[Math.floor(sunset / 60)] ?? 0) < 0.5
  return {
      kind: wet ? weatherKind(wettest.code) === 'clear' ? 'rain' : weatherKind(wettest.code) : weatherKind(mid.code),
      low: Math.round(Math.min(...temps)),
      high: Math.round(Math.max(...temps)),
      rainChance: wettest.rain,
      rainAt: wettest.min,
      wet,
      sunset,
      sunsetInTrip: sunset != null && sunset >= from && sunset <= to && sunsetDry,
      rainByHour,
  }
}
