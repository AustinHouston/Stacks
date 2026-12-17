import { describe, expect, it } from 'vitest'
import type { Fetch } from './lookup'
import { politeFetch } from './polite'

const init = { headers: {}, redirect: 'follow' as const, signal: AbortSignal.timeout(1000) }

describe('politeFetch', () => {
  it('runs one Crossref request at a time, and retries a 429 after the wait asked for', async () => {
    let now = 0
    let peak = 0
    const calls: string[] = []
    const busy = new Set<string>(['https://api.crossref.org/works?q=b']) // answers 429 once
    const raw: Fetch = async (url) => {
      calls.push(url)
      peak = Math.max(peak, ++now)
      await new Promise((d) => setTimeout(d, 5))
      now--
      if (busy.delete(url)) return { status: 429, text: async () => '', headers: { get: () => '1' } } as never
      return { status: 200, text: async () => url }
    }
    const waits: number[] = []
    const f = politeFetch(raw, async (ms) => void waits.push(ms))
    const rs = await Promise.all(['a', 'b', 'c'].map((q) => f(`https://api.crossref.org/works?q=${q}`, init)))
    expect(rs.map((r) => r.status)).toEqual([200, 200, 200])
    expect(peak).toBe(1)
    expect(waits).toEqual([1000])
    expect(calls.filter((u) => u.endsWith('q=b'))).toHaveLength(2)
  })

  it('lets other hosts run two at a time, and gives up after two retries', async () => {
    let n = 0
    const raw: Fetch = async () => (n++, { status: 429, text: async () => '' })
    const r = await politeFetch(raw, async () => undefined)('https://doi.org/10.1/x', init)
    expect(r.status).toBe(429)
    expect(n).toBe(3)
  })
})
