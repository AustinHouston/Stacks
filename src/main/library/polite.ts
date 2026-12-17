// Pacing for the lookup services. Crossref's public API (which doi.org's metadata also comes from)
// answers 429 when a client runs more than about one query at a time, so dropping ten PDFs at once
// used to lose lookups at random. Requests here wait their turn per host, the timeout starts when a
// request is actually sent, and a 429/503 is retried after the wait the server asks for. No Electron import.
import type { Fetch } from './lookup'

const PER_HOST: Record<string, number> = { 'api.crossref.org': 1 }
const DEFAULT_PER_HOST = 2
const TIMEOUT_MS = 12_000
const RETRIES = 2

type Res = Awaited<ReturnType<Fetch>> & { headers?: { get(n: string): string | null } }

export function politeFetch(fetch: Fetch, sleep = (ms: number) => new Promise<void>((d) => setTimeout(d, ms))): Fetch {
  const running = new Map<string, number>()
  const waiting = new Map<string, (() => void)[]>()
  // A finished request hands its slot straight to the next in line, so the limit is never overshot.
  const acquire = async (host: string): Promise<void> => {
    if ((running.get(host) ?? 0) < (PER_HOST[host] ?? DEFAULT_PER_HOST)) return void running.set(host, (running.get(host) ?? 0) + 1)
    await new Promise<void>((go) => waiting.set(host, [...(waiting.get(host) ?? []), go]))
  }
  const release = (host: string): void => {
    const next = waiting.get(host)?.shift()
    if (next) next()
    else running.set(host, (running.get(host) ?? 1) - 1)
  }
  return async (url, init) => {
    const host = new URL(url).host
    for (let attempt = 0; ; attempt++) {
      await acquire(host)
      let r: Res
      try {
        r = (await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })) as Res
      } finally {
        release(host)
      }
      if ((r.status !== 429 && r.status !== 503) || attempt >= RETRIES) return r
      const asked = Number(r.headers?.get('retry-after'))
      await sleep(Math.min(10, Number.isFinite(asked) && asked > 0 ? asked : 2 * (attempt + 1)) * 1000)
    }
  }
}
