// Look up a reference's BibTeX by DOI (doi.org, falling back to Crossref) or arXiv ID (arxiv.org).
// Ported from OpenTex's src/main/doi.ts. The fetch function is passed in (Electron's net.fetch in the
// app) so this module has no Electron import. Only the identifier is sent; nothing about the user.
import { parseBibtex } from './bibtex'
import { tidyCaps } from './identify'
import type { RefId } from './ids'
import { parseRefs, type Ref } from './refs'

export type Fetch = (url: string, init: { headers: Record<string, string>; redirect: 'follow'; signal: AbortSignal }) => Promise<{ status: number; text(): Promise<string> }>

export type LookUpResult = { ok: true; bibtex: string; source: string } | { ok: false; reason: 'not-found' | 'network' | 'no-bibtex' | 'bad-reply'; detail?: string }

const UA = 'Stacks (https://github.com/AustinHouston/Stacks)'
const TIMEOUT_MS = 10_000

type Got = { status: number; text: string } | { error: string }

async function get(fetch: Fetch, url: string, accept: string): Promise<Got> {
  try {
    const r = await fetch(url, { headers: { Accept: accept, 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS) })
    const text = r.status === 200 ? await r.text() : ''
    return { status: r.status, text }
  } catch (e) {
    return { error: (e as Error).name === 'TimeoutError' ? 'timed out' : (e as Error).message }
  }
}

const isBibtex = (s: string): boolean => /^\s*@\w+\s*\{/.test(s)

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** The first version's date from arXiv's API (Atom): <published>, not <updated> (the latest revision). */
export function arxivPublished(atom: string): { year: string; month: string } | null {
  const m = atom.match(/<entry\b[\s\S]*?<published>\s*(\d{4})-(\d{2})-\d{2}/)
  return m ? { year: m[1], month: MONTHS[Number(m[2]) - 1] ?? '' } : null
}

/** arXiv's abstract from its API, which the BibTeX lacks. */
export function arxivAbstract(atom: string): string | undefined {
  const m = atom.match(/<entry\b[\s\S]*?<summary[^>]*>([\s\S]*?)<\/summary>/)
  return m ? m[1].replace(/\s+/g, ' ').trim() || undefined : undefined
}

/**
 * arxiv.org's BibTeX gives the year of the latest revision (Attention Is All You Need, 2017, comes
 * out as 2023). Put the first version's year in, and its month if the entry has a month.
 */
export function withArxivDate(bibtex: string, date: { year: string; month: string }): string {
  let out = bibtex.replace(/(\byear\s*=\s*)(\{\s*\d{4}\s*\}|"\s*\d{4}\s*"|\d{4})/i, (_m, a: string, v: string) => a + v.replace(/\d{4}/, date.year))
  if (date.month) out = out.replace(/(\bmonth\s*=\s*)(\{[^{}]*\}|"[^"]*"|[a-z]+)/i, (_m, a: string, v: string) => a + (/^[a-z]+$/i.test(v) ? date.month : `${v[0]}${date.month[0].toUpperCase()}${date.month.slice(1)}${v[v.length - 1]}`))
  return out
}

/** `id` is a bare DOI (10.xxxx/…) or a bare arXiv ID (2101.00001, hep-th/9901001). */
export async function lookUp(fetch: Fetch, id: string, kind: 'doi' | 'arxiv'): Promise<LookUpResult & { abstract?: string; published?: string }> {
  if (kind === 'arxiv') {
    const enc = encodeURIComponent(id).replace(/%2F/gi, '/')
    // The API knows when the first version came out; the BibTeX only the latest revision's year.
    const [r, api] = await Promise.all([get(fetch, `https://arxiv.org/bibtex/${enc}`, 'text/plain'), get(fetch, `https://export.arxiv.org/api/query?id_list=${enc}`, 'application/atom+xml')])
    if ('error' in r) return { ok: false, reason: 'network', detail: r.error }
    if (r.status === 404 || (r.status === 200 && !isBibtex(r.text))) return { ok: false, reason: 'not-found' }
    if (r.status !== 200) return { ok: false, reason: 'bad-reply', detail: `arxiv.org answered ${r.status}` }
    const date = 'error' in api ? null : arxivPublished(api.text)
    const abstract = 'error' in api ? undefined : arxivAbstract(api.text)
    // The journal version's DOI, when the authors told arXiv about it.
    const published = 'error' in api ? undefined : api.text.match(/<arxiv:doi[^>]*>\s*([^<\s]+)\s*<\/arxiv:doi>/)?.[1]
    return { ok: true, bibtex: date ? withArxivDate(r.text, date) : r.text, source: 'arxiv.org', abstract, published }
  }
  // DOIs may contain characters like < > # ; keep the slashes readable.
  const path = id.split('/').map(encodeURIComponent).join('/')
  const first = await get(fetch, `https://doi.org/${path}`, 'application/x-bibtex')
  if (!('error' in first)) {
    if (first.status === 200 && isBibtex(first.text)) return { ok: true, bibtex: first.text, source: 'doi.org' }
    if (first.status === 404) return { ok: false, reason: 'not-found' }
  }
  // doi.org unreachable, or the DOI's registrar didn't send BibTeX: ask Crossref directly.
  const second = await get(fetch, `https://api.crossref.org/works/${path}/transform/application/x-bibtex`, 'application/x-bibtex')
  if (!('error' in second) && second.status === 200 && isBibtex(second.text)) return { ok: true, bibtex: second.text, source: 'Crossref' }
  if ('error' in first) return { ok: false, reason: 'network', detail: first.error }
  // doi.org knows the DOI (it answered, just not with BibTeX), but Crossref doesn't have it.
  if (first.status === 200) return { ok: false, reason: 'no-bibtex' }
  return { ok: false, reason: 'bad-reply', detail: `doi.org answered ${first.status}` }
}

/** A plain-English reason a lookup failed. */
export function failure(r: Extract<LookUpResult, { ok: false }>, ref: RefId): string {
  const what = ref.kind === 'arxiv' ? `arXiv ID ${ref.id}` : `DOI ${ref.id}`
  if (r.reason === 'not-found') return `The ${what} wasn’t found. Check it for typos.`
  if (r.reason === 'network') return `Couldn’t reach ${ref.kind === 'arxiv' ? 'arxiv.org' : 'doi.org'} to look up the ${what}. Check your internet connection.`
  if (r.reason === 'no-bibtex') return `The ${what} exists, but its publisher doesn’t offer the reference details. Paste the BibTeX from the publisher’s page instead.`
  return `Looking up the ${what} didn’t work${r.detail ? ` (${r.detail})` : ''}. Try again in a moment.`
}

/** Look up an identifier and read the answer as a Ref (with the identifier filled in if the answer lacked it). */
export async function lookUpRef(fetch: Fetch, ref: RefId): Promise<{ ok: true; ref: Ref } | { ok: false; error: string; offline?: boolean }> {
  const r = await lookUp(fetch, ref.id, ref.kind)
  if (!r.ok) return { ok: false, error: failure(r, ref), ...(r.reason === 'network' ? { offline: true } : {}) }
  if (!parseBibtex(r.bibtex).length) return { ok: false, error: failure({ ok: false, reason: 'bad-reply', detail: 'the reply was not BibTeX' }, ref) }
  const got = parseRefs(r.bibtex, 'bibtex')[0]
  got.key = '' // publishers' keys (Vaswani_2017) aren't ours
  if (ref.kind === 'doi' && !got.fields.doi) got.fields.doi = ref.id
  if (ref.kind === 'arxiv') {
    got.fields.eprint = ref.id
    got.fields.archiveprefix = 'arXiv'
  }
  if (r.abstract && !got.fields.abstract) got.fields.abstract = r.abstract
  if (r.published) got.fields.publishedversion = r.published
  return { ok: true, ref: tidyCaps(got) }
}
