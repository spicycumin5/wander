#!/usr/bin/env node
// Live check of the free services Wander uses: one small request to each
// (about 15 in total, spaced out), reporting HTTP status, response time and
// any rate-limit information the service sends back.
//
//   npm run check:services
//
// This checks from your computer's network. The in-app Service status panel
// shows what the browser actually experienced while planning.

import { readFileSync } from 'node:fs'

const UA = 'wander-trip-planner/0.1 (service check)'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const RATE_HEADERS = /^(retry-after|x-?rate-?limit.*|ratelimit.*|x-ratelimit.*)$/i

// Overpass mirrors, as listed in the app.
const overpass = [...readFileSync(new URL('../src/api/pois.js', import.meta.url), 'utf8').matchAll(/'(https:\/\/[^']+\/api\/interpreter)'/g)].map((m) => m[1])

const checks = [
  { service: 'Nominatim', url: 'https://nominatim.openstreetmap.org/status?format=json', after: 1100 },
  { service: 'Nominatim', url: 'https://nominatim.openstreetmap.org/search?q=Edinburgh+Castle&format=jsonv2&limit=1', after: 1100 },
  { service: 'Photon', url: 'https://photon.komoot.io/api/?q=Edinburgh&limit=1' },
  // A tiny real query (one node by id); the mirror's /status page adds free-slot info where it exists.
  ...overpass.map((u) => ({ service: 'Overpass', url: u, overpass: true, label: new URL(u).host })),
  ...['routed-car', 'routed-bike', 'routed-foot'].map((p) => ({
    service: 'OSRM',
    label: p,
    url: `https://routing.openstreetmap.de/${p}/route/v1/driving/-3.1999,55.9486;-3.1883,55.9533?overview=false`,
    after: 1000,
  })),
  { service: 'Wikipedia', url: 'https://en.wikipedia.org/api/rest_v1/page/summary/Edinburgh_Castle' },
  { service: 'OSM API', url: 'https://api.openstreetmap.org/api/capabilities.json' },
  { service: 'Open-Meteo', url: 'https://api.open-meteo.com/v1/forecast?latitude=55.95&longitude=-3.19&hourly=temperature_2m&forecast_days=1' },
  { service: 'Map tiles', url: 'https://tile.openstreetmap.org/0/0/0.png', method: 'HEAD' },
]

function verdict(status, ms, err) {
  if (err) return /timeout/i.test(err) ? 'TIMEOUT' : 'DOWN'
  if (status === 429) return 'RATE-LIMITED'
  if (status === 403) return 'BLOCKED?'
  if (status >= 500) return 'SERVER ERROR'
  if (status >= 400) return `HTTP ${status}`
  return ms > 4000 ? 'SLOW' : 'OK'
}

const rows = []
for (const c of checks) {
  const t0 = performance.now()
  let status = 0
  let err = ''
  const extra = []
  try {
    const init = c.overpass
      ? { method: 'POST', body: new URLSearchParams({ data: '[out:json][timeout:10];node(1);out;' }) }
      : { method: c.method || 'GET' }
    const res = await fetch(c.url, { ...init, headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) })
    status = res.status
    for (const [k, v] of res.headers) if (RATE_HEADERS.test(k)) extra.push(`${k}: ${v}`)
    if (c.overpass) {
      await res.arrayBuffer()
      // Overpass /status: "Rate limit: 2" and "N slots available now." (not every mirror has it)
      try {
        const st = await fetch(c.url.replace(/interpreter$/, 'status'), { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) })
        const body = st.ok ? await st.text() : ''
        const limit = body.match(/Rate limit: (\d+)/)?.[1]
        const slots = body.match(/(\d+) slots? available now/)?.[1]
        if (limit) extra.push(`${limit} queries at once allowed, ${slots ?? 0} free now`)
        if (limit && !slots) extra.push('all slots busy: queries would wait or be refused')
      } catch {
        /* no status page */
      }
    } else if (c.url.includes('capabilities')) {
      const body = await res.json()
      const rl = body.api?.rate_limit || body.policy?.rate_limit
      if (rl) extra.push(`rate limit ${JSON.stringify(rl)}`)
    } else await res.arrayBuffer()
  } catch (e) {
    err = e.name === 'TimeoutError' ? 'timeout' : e.cause?.code || e.message
  }
  const ms = Math.round(performance.now() - t0)
  rows.push({ service: c.service, target: c.label || new URL(c.url).host, verdict: verdict(status, ms, err), status: status || '-', ms, info: [err, ...extra].filter(Boolean).join('; ') })
  if (c.after) await sleep(c.after)
}

const w = (s, n) => String(s).padEnd(n)
console.log(`\n${w('Service', 11)} ${w('Target', 32)} ${w('Result', 13)} ${w('HTTP', 5)} ${w('Time', 8)} Notes`)
console.log('-'.repeat(100))
for (const r of rows) console.log(`${w(r.service, 11)} ${w(r.target, 32)} ${w(r.verdict, 13)} ${w(r.status, 5)} ${w(r.ms + ' ms', 8)} ${r.info}`)

const bad = rows.filter((r) => r.verdict !== 'OK')
const limited = rows.filter((r) => /RATE|BLOCKED/.test(r.verdict))
console.log('')
if (limited.length) console.log(`Rate limiting: ${limited.map((r) => `${r.service} (${r.target})`).join(', ')} refused or limited this check.`)
else console.log('Rate limiting: no service refused or limited this check.')
if (bad.length && bad.length > limited.length) console.log(`Other problems: ${bad.filter((r) => !limited.includes(r)).map((r) => `${r.service} (${r.target}) ${r.verdict.toLowerCase()}`).join(', ')}. Wander falls back to other sources where it can.`)
process.exitCode = limited.length ? 2 : 0
