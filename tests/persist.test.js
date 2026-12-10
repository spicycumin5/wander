import { beforeEach, describe, expect, it, vi } from 'vitest'

// A minimal localStorage for Node.
const store = new Map()
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
}

const { cached, peek, put } = await import('../src/lib/persist.js')

describe('browser cache', () => {
  beforeEach(() => vi.useRealTimers())

  it('serves a fresh copy without fetching again', async () => {
    const fetcher = vi.fn().mockResolvedValue({ v: 1 })
    expect(await cached('t1', 'k', 60_000, fetcher)).toEqual({ v: 1 })
    expect(await cached('t1', 'k', 60_000, fetcher)).toEqual({ v: 1 })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('refetches a stale copy', async () => {
    put('t2', 'k', 'old')
    vi.useFakeTimers()
    vi.setSystemTime(Date.now() + 120_000)
    expect(await cached('t2', 'k', 60_000, async () => 'new')).toBe('new')
  })

  it('falls back to a stale copy when the service fails', async () => {
    put('t3', 'k', 'old')
    vi.useFakeTimers()
    vi.setSystemTime(Date.now() + 120_000)
    expect(await cached('t3', 'k', 60_000, async () => Promise.reject(new Error('down')))).toBe('old')
  })

  it('throws when there is nothing to fall back on', async () => {
    await expect(cached('t4', 'k', 60_000, async () => Promise.reject(new Error('down')))).rejects.toThrow('down')
  })

  it('does not store results it is told not to keep', async () => {
    await cached('t5', 'k', 60_000, async () => [], { keep: (l) => l.length > 0 })
    expect(peek('t5', 'k')).toBeNull()
  })

  it('keeps only the newest entries', async () => {
    for (let i = 0; i < 5; i++) {
      vi.useFakeTimers()
      vi.setSystemTime(1_000_000 + i)
      put('t6', `k${i}`, i, 3)
    }
    expect(peek('t6', 'k0')).toBeNull()
    expect(peek('t6', 'k4').v).toBe(4)
  })
})
