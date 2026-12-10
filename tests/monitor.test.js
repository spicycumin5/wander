import { afterEach, describe, expect, it, vi } from 'vitest'
import { _reset, backoffLeft, classify, gate, overall, record, serviceOf, summary } from '../src/api/monitor.js'

afterEach(() => {
  vi.useRealTimers()
  _reset()
})
const row = (key, now) => summary(now).find((r) => r.key === key)

describe('service monitor', () => {
  it('recognises each service from its URL', () => {
    expect(serviceOf('https://nominatim.openstreetmap.org/search?q=x')).toBe('nominatim')
    expect(serviceOf('https://overpass.kumi.systems/api/interpreter')).toBe('overpass')
    expect(serviceOf('https://routing.openstreetmap.de/routed-foot/route/v1')).toBe('osrm')
    expect(serviceOf('https://api.openstreetmap.org/api/0.6/nodes.json')).toBe('osmapi')
    expect(serviceOf('https://example.com')).toBeNull()
  })

  it('classifies outcomes, including bans and hidden failures', () => {
    expect(classify({ status: 200 })).toBe('ok')
    expect(classify({ status: 429 })).toBe('limited')
    expect(classify({ status: 403, service: 'nominatim' })).toBe('limited')
    expect(classify({ status: 403, service: 'wikipedia' })).toBe('client')
    expect(classify({ status: 503 })).toBe('server')
    expect(classify({ error: new Error('timeout') })).toBe('timeout')
    expect(classify({ error: new TypeError('Failed to fetch') })).toBe('network')
    expect(classify({ error: new DOMException('aborted', 'AbortError') })).toBe('aborted')
  })

  it('is idle before any request and OK after good ones', () => {
    expect(row('photon').state).toBe('idle')
    record('photon', { status: 200, ms: 120 })
    expect(row('photon')).toMatchObject({ state: 'ok', requests: 1, avgMs: 120 })
  })

  it('flags a rate limit and backs off for Retry-After seconds', () => {
    const now = 1_000_000
    record('overpass', { status: 429, retryAfter: 30, now })
    expect(row('overpass', now).state).toBe('limited')
    expect(backoffLeft('overpass', now + 10_000)).toBe(20_000)
    expect(backoffLeft('overpass', now + 31_000)).toBe(0)
  })

  it('backs off 60 s when no Retry-After is given', () => {
    record('nominatim', { status: 403, now: 0 })
    expect(backoffLeft('nominatim', 59_000)).toBeGreaterThan(0)
    expect(backoffLeft('nominatim', 61_000)).toBe(0)
  })

  it('notices use beyond a service policy', () => {
    const now = 5_000_000
    for (let i = 0; i < 3; i++) record('nominatim', { status: 200, now: now + i * 100 })
    expect(row('nominatim', now + 500)).toMatchObject({ state: 'over', perSecPeak: 3 })
  })

  it('says a service is down after three failures in a row', () => {
    for (let i = 0; i < 3; i++) record('photon', { error: new TypeError('Failed to fetch'), now: i })
    const r = row('photon', 10)
    expect(r.state).toBe('down')
    expect(r.note).toMatch(/hidden rate limits/)
  })

  it('ignores requests we cancelled ourselves', () => {
    record('wikipedia', { error: new DOMException('aborted', 'AbortError') })
    expect(row('wikipedia').requests).toBe(0)
  })

  it('reports the worst state overall', () => {
    expect(overall([{ state: 'ok' }, { state: 'slow' }, { state: 'idle' }])).toBe('slow')
    expect(overall([{ state: 'flaky' }, { state: 'limited' }])).toBe('limited')
  })

  it('spaces Nominatim requests about a second apart, app-wide', async () => {
    vi.useFakeTimers()
    const starts = []
    const run = Promise.all([0, 1, 2].map(() => gate('nominatim').then(() => starts.push(Date.now()))))
    await vi.advanceTimersByTimeAsync(5000)
    await run
    expect(starts).toHaveLength(3)
    expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(1100)
    expect(starts[2] - starts[1]).toBeGreaterThanOrEqual(1100)
  })

  it('does not hold up services without a strict limit', async () => {
    await expect(gate('wikipedia')).resolves.toBeUndefined()
  })
})
