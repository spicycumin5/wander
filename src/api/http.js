import { backoffLeft, gate, record, serviceOf } from './monitor.js'

// fetch() that gives up after `timeoutMs` and also honours an outer AbortSignal.
// Every call is logged by the service monitor, strictly limited services are
// spaced out app-wide, and a service that asked us to slow down is skipped
// until it's ready (callers then fall back to another source).
export async function fetchJSON(url, { timeoutMs = 15000, signal, ...init } = {}) {
  const service = serviceOf(url)
  const wait = backoffLeft(service)
  if (wait) {
    const e = new Error(`rate limited, retrying in ${Math.ceil(wait / 1000)} s`)
    e.rateLimited = true
    throw e
  }
  await gate(service, signal)

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(new Error('timeout')), timeoutMs)
  const onAbort = () => ctrl.abort(signal.reason)
  signal?.addEventListener('abort', onAbort)
  const t0 = performance.now()
  let res
  try {
    res = await fetch(url, { ...init, signal: ctrl.signal })
  } catch (error) {
    record(service, { error, ms: performance.now() - t0 })
    throw error
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
  record(service, { status: res.status, ms: performance.now() - t0, retryAfter: Number(res.headers.get('retry-after')) || 0 })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}
