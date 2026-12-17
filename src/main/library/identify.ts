// Working out what a PDF is when it carries no DOI or arXiv ID: a Crossref search on its first
// page, accepted only when the found title can be checked against the page itself; and, failing
// that, careful guesses from the PDF's Info fields and the file name. Pure (fetch is passed in).
import type { Person } from '../../shared/types'
import { parseName } from './bibtex'
import type { Fetch } from './lookup'
import type { Ref } from './refs'

/** Letters and digits only, lower case: survives letter-spacing ("P A R ALL E L"), line breaks and hyphenation. */
export const squash = (s: string): string =>
  s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/<[^>]+>/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')

// ---------- Junk in PDF Info fields ----------

/**
 * Info titles are often junk: a download URL, "Microsoft Word - draft3.docx", a file or scan name
 * ("yex4084.PDF"), a number ("12505996"), "untitled". Keep a plausible one only.
 */
export function plausibleTitle(t: string | undefined): string | undefined {
  if (!t) return undefined
  const s = t.replace(/\s+/g, ' ').trim()
  const letters = s.replace(/[^\p{L}]/gu, '').length
  const digits = s.replace(/[^0-9]/g, '').length
  if (letters < 8 || !/\s/.test(s)) return undefined // very short, or one token (a file or scan name)
  if (/:\/|^www\.|\bhttps?\b|\.(com|org|net|edu|gov)\b/i.test(s)) return undefined // a URL
  if (/^(microsoft (word|powerpoint)|untitled|title|document|paper|manuscript|slide|presentation|doi)\b/i.test(s)) return undefined
  if (/\.(pdf|docx?|tex|dvi|ps|rtf|odt|pages|indd|qxd|xps|tiff?|jpe?g|png)\b/i.test(s)) return undefined
  if (digits > letters) return undefined
  return s
}

/**
 * Info authors that the first page bears out. The Info author is often whoever saved or scanned the
 * file, not who wrote it. With no page text, they're trusted only if the Info title was plausible.
 */
export function plausibleAuthors(author: string | undefined, pageText: string, titleWasPlausible: boolean): Person[] {
  if (!author || /^(admin(istrator)?|user|owner|author|unknown|default|[a-z]?\d+)$/i.test(author.trim()) || /:\/|@/.test(author)) return []
  const people = author
    .split(/\s*(?:;|,(?=\s*\S+\s+\S)|\band\b|&)\s*/)
    .map((a) => a.trim())
    .filter(Boolean)
    .slice(0, 50)
    .map((a) => parseName(a, false))
    .filter((p) => p.family && /\p{L}{2}/u.test(p.family))
  if (!pageText.trim()) return titleWasPlausible ? people : []
  const page = squash(pageText.slice(0, 4000))
  return people.filter((p) => squash(p.family).length >= 2 && page.includes(squash(p.family)))
}

// ---------- Checking a found title against the page ----------

/** True if `needle` occurs in `hay` with at most `k` edits (Sellers' approximate substring match). */
export function approxContains(hay: string, needle: string, k: number): boolean {
  const m = needle.length
  let prev = Array.from({ length: m + 1 }, (_, i) => i)
  if (prev[m] <= k) return true
  for (let j = 1; j <= hay.length; j++) {
    const cur = [0]
    for (let i = 1; i <= m; i++) cur[i] = Math.min(prev[i] + 1, cur[i - 1] + 1, prev[i - 1] + (needle[i - 1] === hay[j - 1] ? 0 : 1))
    if (cur[m] <= k) return true
    prev = cur
  }
  return false
}

/**
 * Is this the title printed on the page? 'exact': the whole title appears in the first ~2000
 * characters (compared squashed). 'close': it appears with a few OCR slips (at most 5% of its letters
 * wrong: "CUGED" for "CHARGED" in a 72-letter title, but not a missing word); trusted only alongside
 * the first author's name. A title under 15 letters proves nothing (and pickVerified asks more of one under 30).
 */
export function titleOnPage(title: string, pageText: string): 'exact' | 'close' | null {
  const t = squash(title)
  if (t.length < 15) return null
  const page = squash(pageText.slice(0, 2000))
  if (page.includes(t)) return 'exact'
  const k = Math.floor(t.length * 0.05)
  return t.length >= 30 && k > 0 && approxContains(page, t, k) ? 'close' : null
}

// ---------- The file name ----------

export interface FromFileName {
  title: string // the cleaned name, as a last-resort title
  authors: Person[]
  year?: number
  /** A cleaned name worth searching for: has a few words beyond the author and year. */
  query?: string
}

const cap = (w: string): string => w.charAt(0).toUpperCase() + w.slice(1)
const NAME = /^[\p{Lu}][\p{L}'’-]+$/u
const YEAR = /^(?:19|20)\d{2}$/

/**
 * What a file name says: "brown1983", "Gubbens2010", "05 Guo Lupini 2023 Spectrometer aberrations
 * (arXiv)", "01 Egerton". Leading numbering and (tags) are dropped. `pageText` confirms a bare
 * leading name ("Brown SLAC-75 …" is by Brown only if "Brown" is on the page).
 */
export function parseFileName(fileName: string, pageText = ''): FromFileName {
  let s = fileName.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[_]+/g, ' ')
  s = s.replace(/\s*[([][^)\]]*[)\]]\s*/g, ' ') // (arXiv), (CERN conf.), [final]
  s = s.replace(/^\s*(?!(?:19|20)\d{2}\b)\d{1,3}[a-z]?(?:[\s.\-]+)/i, '') // 01 , 109 , 08b
  s = s.replace(/\s+/g, ' ').trim()
  const words = s.split(' ')
  const out: FromFileName = { title: s || fileName, authors: [] }
  // smith2020, Gubbens2010, vaswani2017attention
  const compact = words.length === 1 ? s.match(/^([a-z][a-z'’-]+?)(?:etal)?((?:19|20)\d{2})([a-z]*)$/i) : null
  if (compact) {
    out.authors = [{ family: cap(compact[1].toLowerCase()) }]
    out.year = Number(compact[2])
    return out
  }
  // "Guo Lupini 2023 Spectrometer aberrations …", "Smith et al 2020 - Title"
  const yi = words.findIndex((w) => YEAR.test(w))
  if (yi >= 1 && yi <= 4) {
    const names = words.slice(0, yi).filter((w) => !/^(and|&|et|al\.?)$/i.test(w))
    if (names.length && names.length <= 3 && names.every((w) => NAME.test(w.replace(/,$/, '')))) {
      out.authors = names.map((w) => ({ family: w.replace(/,$/, '') }))
      out.year = Number(words[yi])
      const rest = words.slice(yi + 1).join(' ').replace(/^[-–:,]\s*/, '')
      if (rest.split(' ').length >= 2) out.title = out.query = rest
      if (out.query) out.query = `${names.join(' ')} ${rest}`
      return out
    }
  }
  // "Egerton", "Rose": a lone name. "Brown SLAC-75 Matrix theory …": a leading name the page bears out.
  if (words.length === 1 && NAME.test(s) && s.length >= 3) out.authors = [{ family: s }]
  // (Not when the whole name is on the page: then the file is named by its title, "Attention Is All You Need".)
  else if (words.length > 2 && NAME.test(words[0]) && words[0].length >= 3 && pageText && new RegExp(`\\b${words[0]}\\b`, 'i').test(pageText.slice(0, 4000)) && !squash(pageText.slice(0, 4000)).includes(squash(s))) {
    out.authors = [{ family: words[0] }]
    out.title = words.slice(1).join(' ')
  }
  if (words.length >= 3) out.query = s
  return out
}

// ---------- Searching Crossref ----------

const UA = 'Stacks (https://github.com/AustinHouston/Stacks)'
const SEARCH_TIMEOUT_MS = 12_000 // Crossref's search can be slow when busy

/** Where a first page stops being title-and-authors: abstracts, notices, journal furniture. */
const STOP_AT = /\b(abstract|a\s?b\s?s\s?t\s?r\s?a\s?c\s?t|notice:|keywords|a r t i c l e\s+i n f o|article info|received|accepted|corresponding|copyright|©|introduction)\b/i

/** Search text from a first page: e-mail addresses and URLs removed (they identify people, and confuse the search). */
export function searchText(pageText: string, max = 300): string {
  const clean = pageText
    .replace(/\S+@\S+/g, ' ')
    .replace(/https?:\/\/\S+|www\.\S+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return clean.length <= max ? clean : clean.slice(0, max).replace(/\s\S*$/, '') // don't end on half a word
}

/** The queries to try, most promising first: the page's opening, its title-and-authors head, the file name. */
export function searchQueries(pageText: string, fileQuery?: string): string[] {
  const qs: string[] = []
  const open = searchText(pageText, 300)
  if (squash(open).length >= 30) qs.push(open)
  const cut = STOP_AT.exec(open)
  const head = searchText(cut ? open.slice(0, cut.index) : open, 160)
  if (squash(head).length >= 30 && head !== open) qs.push(head)
  if (fileQuery && squash(fileQuery).length >= 15) qs.push(fileQuery)
  return [...new Set(qs)]
}

interface CrossrefWork {
  DOI: string
  title?: string[]
  author?: { family?: string; given?: string; name?: string }[]
  issued?: { 'date-parts'?: (number | null)[][] }
  'container-title'?: string[]
  type?: string
  volume?: string
  issue?: string
  page?: string
  publisher?: string
}

export interface Found {
  doi: string
  score: number
  /** The record's year is on the page or in the file name. If not, it may be another edition: let the user check. */
  yearConfirmed: boolean
  ref: Ref // what the search hit itself says, in case the full lookup fails
}

const CROSSREF_TYPES: Record<string, string> = {
  'journal-article': 'article', 'proceedings-article': 'inproceedings', 'book-chapter': 'incollection', book: 'book',
  monograph: 'book', 'edited-book': 'book', report: 'techreport', dissertation: 'phdthesis', 'posted-content': 'misc'
}

function workToRef(w: CrossrefWork): Ref {
  const year = w.issued?.['date-parts']?.[0]?.[0]
  const type = CROSSREF_TYPES[w.type ?? ''] ?? 'misc'
  const fields: Record<string, string> = { title: (w.title?.[0] ?? '').replace(/<[^>]+>/g, ''), doi: w.DOI }
  if (year) fields.year = String(year)
  if (w['container-title']?.[0]) fields[type === 'article' ? 'journal' : 'booktitle'] = w['container-title'][0]
  if (w.volume) fields.volume = w.volume
  if (w.issue) fields.number = w.issue
  if (w.page) fields.pages = w.page
  if (w.publisher) fields.publisher = w.publisher
  const authors: Person[] = (w.author ?? []).map((a) => (a.family ? (a.given ? { family: a.family, given: a.given } : { family: a.family }) : { family: a.name ?? '' })).filter((a) => a.family)
  return { type, key: '', fields, authors }
}

/**
 * The best search hit whose title is verifiably on the page, scored: exact title 2 (close title 1,
 * and only with the first author on the page), +1 first author on the page, +1 year on the page.
 */
export function pickVerified(works: CrossrefWork[], pageText: string, yearHint?: number): Found | null {
  const page = squash(pageText.slice(0, 4000))
  let best: Found | null = null
  for (const w of works) {
    const full = (w.title?.[0] ?? '').replace(/<[^>]+>/g, '')
    // Archives add notes the page doesn't print: "… Systems (Rev. 2)".
    const bare = full.replace(/\s*\([^()]*\)\s*$/, '')
    const how = titleOnPage(full, pageText) ?? (bare !== full ? titleOnPage(bare, pageText) : null)
    const title = full
    if (!how) continue
    const family = squash(w.author?.[0]?.family ?? w.author?.[0]?.name ?? '')
    const byAuthor = family.length >= 2 && page.includes(family)
    if (how === 'close' && !byAuthor) continue
    const year = w.issued?.['date-parts']?.[0]?.[0]
    const onPage = !!year && (pageText.slice(0, 4000).includes(String(year)) || year === yearHint)
    // A short title ("Hybrid pixel detector") could be any phrase on the page: it needs the author and the year too.
    if (squash(title).length < 30 && !(byAuthor && onPage)) continue
    const score = (how === 'exact' ? 2 : 1) + (byAuthor ? 1 : 0) + (onPage ? 1 : 0)
    if (!best || score > best.score) best = { doi: w.DOI, score, yearConfirmed: onPage, ref: workToRef(w) }
  }
  return best
}

/** `offline`: no connection at all. `timedOut`: no answer in time (a slow server, or a network that hangs). */
export type SearchResult = { found: Found } | { found: null; offline: boolean; timedOut?: boolean }

/**
 * Search Crossref with each query in turn until a hit verifies against the page. Sends only the
 * query text. `file` is what the file name says (a query, and a year that counts as evidence).
 */
export async function searchCrossref(fetch: Fetch, pageText: string, file: { query?: string; year?: number } = {}): Promise<SearchResult> {
  for (const q of searchQueries(pageText, file.query)) {
    const url = `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(q)}&rows=5&select=DOI,title,author,issued,container-title,type,volume,issue,page,publisher`
    let works: CrossrefWork[]
    try {
      // (Pacing and retries when Crossref is busy: polite.ts.)
      const r = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS) })
      if (r.status !== 200) return { found: null, offline: false }
      works = (JSON.parse(await r.text()) as { message?: { items?: CrossrefWork[] } }).message?.items ?? []
    } catch (e) {
      // Either way, don't try the other queries.
      return (e as Error).name === 'TimeoutError' ? { found: null, offline: false, timedOut: true } : { found: null, offline: true }
    }
    const found = pickVerified(works, pageText, file.year)
    if (found) return { found }
  }
  return { found: null, offline: false }
}

/**
 * Records from report archives shout: "FIRST- AND SECOND-ORDER MATRIX THEORY." → "First- and
 * second-order matrix theory"; KRIVANEK → Krivanek (initials like "O.L." are left alone).
 */
export function tidyCaps(ref: Ref): Ref {
  let t = (ref.fields.title ?? '').trim()
  if (t.length > 12 && !/\p{Ll}/u.test(t)) t = t.charAt(0) + t.slice(1).toLowerCase()
  ref.fields.title = t.replace(/(?<![.\s]\p{Lu})\.$/u, '') // a full stop ending a title is the archive's, not the title's
  const initials = /^(\p{Lu}\.[\s-]*)+$/u
  const name = (n: string): string =>
    n.length > 2 && !/\p{Ll}/u.test(n) && !initials.test(n) ? n.toLowerCase().replace(/(^|[\s'’.-])(\p{L})/gu, (_m, a: string, c: string) => a + c.toUpperCase()) : n
  ref.authors = ref.authors.map((p) => (p.given ? { family: name(p.family), given: name(p.given) } : { family: name(p.family) }))
  return ref
}
