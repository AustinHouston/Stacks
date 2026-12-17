// Reference files to Items: EndNote XML, RIS (Zotero, Mendeley, EndNote, Web of Science, PubMed),
// CSL JSON and BibTeX. The RIS, CSL and EndNote readers are ported from OpenTex's
// src/renderer/src/refs-import.ts; EndNote XML is read with regular expressions since the main
// process has no DOMParser. Pure.
import type { Item, ItemType, Person } from '../../shared/types'
import { latexToUnicode, parseBibtex, parseName, splitNames } from './bibtex'
import { arxivBase, parseId } from './ids'

/** A reference as read from a file, with BibTeX field names. */
export interface Ref {
  type: string // BibTeX entry type
  key: string // the source's own citation key, when it had a usable one
  fields: Record<string, string>
  authors: Person[]
}

export type RefFormat = 'endnote-xml' | 'ris' | 'csl-json' | 'bibtex'

export function detectFormat(text: string, fileName = ''): RefFormat | null {
  const t = text.trimStart()
  if (/\.(bib|bibtex)$/i.test(fileName) || /^@\w+\s*[{(]/m.test(t.slice(0, 5000))) return 'bibtex'
  if (/\.xml$/i.test(fileName) || /^<\?xml|^<xml>|<records>/i.test(t.slice(0, 500))) return 'endnote-xml'
  if (/\.ris$/i.test(fileName) || /^\s*TY\s+-/m.test(t.slice(0, 2000))) return 'ris'
  if (/\.json$/i.test(fileName) || /^[[{]/.test(t)) return 'csl-json'
  return null
}

export function parseRefs(text: string, fmt: RefFormat): Ref[] {
  if (fmt === 'endnote-xml') return parseEndNoteXml(text)
  if (fmt === 'ris') return parseRis(text)
  if (fmt === 'csl-json') return parseCsl(text)
  return parseBibtex(text).map((e) => {
    const f: Record<string, string> = {}
    for (const [k, v] of Object.entries(e.fields)) if (k !== 'author') f[k] = k === 'url' || k === 'doi' || k === 'eprint' ? v.replace(/[{}]/g, '').trim() : latexToUnicode(v)
    return { type: e.type, key: e.key, fields: f, authors: splitNames(e.fields.author ?? '').map((a) => parseName(a)) }
  })
}

/** "Last, First" or "First Last" as written in RIS/EndNote/CSL, already plain text. */
const plainName = (s: string): Person => parseName(s, false)

const containerField = (type: string): string => (type === 'article' ? 'journal' : type === 'incollection' || type === 'inproceedings' ? 'booktitle' : 'series')

// ---------- EndNote XML (File → Export… → XML) ----------
const ENDNOTE_TYPES: Record<string, string> = {
  'journal article': 'article', 'magazine article': 'article', 'newspaper article': 'article', 'electronic article': 'article',
  book: 'book', 'edited book': 'book', 'electronic book': 'book', 'book section': 'incollection', 'electronic book section': 'incollection',
  'conference proceedings': 'inproceedings', 'conference paper': 'inproceedings', thesis: 'phdthesis', report: 'techreport',
  'government document': 'techreport', patent: 'misc', 'web page': 'misc', dataset: 'misc', generic: 'misc', manuscript: 'unpublished'
}

const decodeXml = (s: string): string =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '') // EndNote wraps text in <style> runs
    .replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()

/** The inner XML of the first <tag> inside `xml` (following a path of nested tags). */
function inner(xml: string, ...path: string[]): string {
  let cur = xml
  for (const tag of path) {
    const m = cur.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`))
    if (!m) return ''
    cur = m[1]
  }
  return cur
}
const all = (xml: string, tag: string): string[] => [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => m[1])
const txt = (xml: string, ...path: string[]): string => decodeXml(inner(xml, ...path))

function parseEndNoteXml(text: string): Ref[] {
  if (!/<record[\s>]/.test(text)) throw new Error('This XML file has no EndNote records. In EndNote, use File → Export… and choose “XML” as the type.')
  return all(text, 'record').map((r) => {
    const typeName = (r.match(/<ref-type[^>]*\bname="([^"]*)"/)?.[1] ?? 'Generic').toLowerCase()
    const type = ENDNOTE_TYPES[typeName] ?? 'misc'
    const authors = all(inner(r, 'contributors', 'authors'), 'author').map(decodeXml).filter(Boolean)
    const editors = all(inner(r, 'contributors', 'secondary-authors'), 'author').map(decodeXml).filter(Boolean)
    const f: Record<string, string> = {}
    f.title = txt(r, 'titles', 'title')
    const secondary = txt(r, 'titles', 'secondary-title') || txt(r, 'periodical', 'full-title')
    if (secondary) f[containerField(type)] = secondary
    f.year = txt(r, 'dates', 'year')
    f.volume = txt(r, 'volume')
    f.number = txt(r, 'number') || txt(r, 'issue')
    f.pages = txt(r, 'pages')
    f.publisher = txt(r, 'publisher')
    f.doi = txt(r, 'electronic-resource-num').replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    f.url = txt(r, 'urls', 'related-urls', 'url') || txt(r, 'urls', 'url')
    f.abstract = txt(r, 'abstract')
    const kw = all(inner(r, 'keywords'), 'keyword').map(decodeXml).filter(Boolean)
    if (kw.length) f.keywords = kw.join(', ')
    if (type === 'phdthesis') f.school = f.publisher
    if (type === 'techreport') f.institution = f.publisher
    if (editors.length) f.editor = editors.join(' and ')
    return { type, key: '', fields: f, authors: authors.map(plainName) }
  })
}

// ---------- RIS ----------
const RIS_TYPES: Record<string, string> = {
  JOUR: 'article', JFULL: 'article', MGZN: 'article', NEWS: 'article', EJOUR: 'article', BOOK: 'book', EBOOK: 'book', EDBOOK: 'book',
  CHAP: 'incollection', ECHAP: 'incollection', CONF: 'inproceedings', CPAPER: 'inproceedings', THES: 'phdthesis', RPRT: 'techreport',
  GOVDOC: 'techreport', UNPB: 'unpublished', ELEC: 'misc', DATA: 'misc', GEN: 'misc'
}

function parseRis(text: string): Ref[] {
  const out: Ref[] = []
  let cur: Record<string, string[]> | null = null
  let lastTag = ''
  for (const line of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const m = line.match(/^([A-Z][A-Z0-9])\s{1,2}-\s?(.*)$/)
    if (m) {
      const [, tag, value] = m
      if (tag === 'TY') cur = {}
      if (!cur) continue
      if (tag === 'ER') {
        out.push(risToRef(cur))
        cur = null
        continue
      }
      ;(cur[tag] ??= []).push(value.trim())
      lastTag = tag
    } else if (cur && lastTag && line.trim()) {
      const arr = cur[lastTag]
      arr[arr.length - 1] += ' ' + line.trim() // a wrapped line
    }
  }
  if (cur) out.push(risToRef(cur))
  return out
}

function risToRef(t: Record<string, string[]>): Ref {
  const one = (...tags: string[]): string => tags.map((x) => t[x]?.[0]).find(Boolean) ?? ''
  const type = RIS_TYPES[one('TY')] ?? 'misc'
  const f: Record<string, string> = {}
  f.title = one('TI', 'T1', 'CT')
  const container = one('T2', 'JO', 'JF', 'JA', 'BT')
  if (container) f[containerField(type)] = container
  f.year = (one('PY', 'Y1', 'DA').match(/\d{4}/) ?? [''])[0]
  f.volume = one('VL')
  f.number = one('IS', 'CP')
  const sp = one('SP')
  const ep = one('EP')
  f.pages = sp && ep ? `${sp}–${ep}` : sp
  f.publisher = one('PB')
  f.doi = one('DO').replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
  f.url = one('UR', 'L2')
  f.abstract = one('AB', 'N2')
  if (t.KW?.length) f.keywords = t.KW.join(', ')
  if (type === 'phdthesis') f.school = f.publisher
  if (type === 'techreport') f.institution = f.publisher
  return { type, key: '', fields: f, authors: [...(t.AU ?? []), ...(t.A1 ?? [])].map(plainName) }
}

// ---------- CSL JSON ----------
const CSL_TYPES: Record<string, string> = {
  'article-journal': 'article', 'article-magazine': 'article', 'article-newspaper': 'article', article: 'article', book: 'book',
  chapter: 'incollection', 'paper-conference': 'inproceedings', thesis: 'phdthesis', report: 'techreport', manuscript: 'unpublished'
}

function parseCsl(text: string): Ref[] {
  let data = JSON.parse(text)
  if (!Array.isArray(data)) data = data.items ?? [data]
  type Name = { family?: string; given?: string; literal?: string }
  const person = (n: Name): Person => (n.literal ? { family: n.literal } : n.given ? { family: n.family ?? '', given: n.given } : { family: n.family ?? '' })
  return (data as Record<string, unknown>[]).map((it) => {
    const s = (k: string): string => (it[k] == null ? '' : String(it[k]))
    const type = CSL_TYPES[s('type')] ?? 'misc'
    const f: Record<string, string> = {}
    f.title = s('title')
    const container = s('container-title')
    if (container) f[containerField(type)] = container
    const issued = it.issued as { 'date-parts'?: number[][]; raw?: string } | undefined
    f.year = String(issued?.['date-parts']?.[0]?.[0] ?? (issued?.raw ?? '').match(/\d{4}/)?.[0] ?? '')
    f.volume = s('volume')
    f.number = s('issue')
    f.pages = s('page')
    f.publisher = s('publisher')
    f.doi = s('DOI')
    f.url = s('URL')
    f.abstract = s('abstract')
    if (/arxiv/i.test(s('publisher') + s('container-title')) && s('number')) f.eprint = s('number')
    const key = s('citation-key') || s('id')
    return {
      type,
      key: !/^\d+$/.test(key) && !/^item-?\d+$/i.test(key) ? key : '',
      fields: f,
      authors: ((it.author as Name[]) ?? []).map(person).filter((p) => p.family)
    }
  })
}

// ---------- Ref → Item ----------

const TYPE_MAP: Record<string, ItemType> = {
  article: 'article', book: 'book', booklet: 'book', inbook: 'incollection', incollection: 'incollection',
  inproceedings: 'inproceedings', conference: 'inproceedings', proceedings: 'book', phdthesis: 'thesis',
  mastersthesis: 'thesis', thesis: 'thesis', techreport: 'report', report: 'report', misc: 'misc',
  unpublished: 'misc', online: 'misc', electronic: 'misc', manual: 'misc', preprint: 'preprint'
}

/** The arXiv ID in a reference: eprint (with archivePrefix arXiv), or "arXiv:…" in note/journal/howpublished/url. */
function arxivOf(f: Record<string, string>): string | undefined {
  if (f.eprint && (!f.archiveprefix || /arxiv/i.test(f.archiveprefix))) {
    const r = parseId(f.eprint)
    if (r?.kind === 'arxiv') return arxivBase(r.id)
  }
  for (const k of ['journal', 'note', 'howpublished', 'url', 'doi']) {
    const v = f[k]
    if (!v) continue
    const m = v.match(/arxiv(?:\.org\/abs\/|:\s?|\s+preprint\s+arxiv:\s?)(\d{4}\.\d{4,5}(?:v\d+)?|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})/i) ?? (k === 'doi' ? v.match(/^10\.48550\/arxiv\.(.+)$/i) : null)
    if (m) return arxivBase(m[1])
  }
  return undefined
}

const PAGES = (p: string): string => p.replace(/\s*(?:--?|–|—)\s*/g, '–')

/** A reference to the fields of a new Item (key, dates and state are set by the library). */
export function refToItem(r: Ref): Omit<Item, 'key' | 'added' | 'read' | 'collections'> {
  const f = r.fields
  const arxiv = arxivOf(f)
  let doi = f.doi?.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').trim() || undefined
  if (doi && /^10\.48550\/arxiv\./i.test(doi)) doi = undefined // arXiv's own DOI: the arXiv ID says it
  const venue = f.journal || f.journaltitle || f.booktitle || (r.type === 'book' ? f.publisher : '') || f.school || f.institution || f.howpublished || ''
  let type: ItemType = TYPE_MAP[r.type] ?? 'misc'
  if (arxiv && (type === 'misc' || (type === 'article' && (!venue || /arxiv/i.test(venue))))) type = 'preprint'
  const year = Number((f.year || f.date || '').match(/\d{4}/)?.[0])
  let url = f.url?.trim() || undefined
  // A URL that only repeats the DOI or arXiv ID adds nothing.
  if (url && ((doi && url.toLowerCase().includes(doi.toLowerCase())) || (arxiv && url.includes(arxiv)))) url = undefined
  const tags = (f.keywords ?? '').split(/[,;]/).map((t) => t.trim()).filter(Boolean)
  const it: Omit<Item, 'key' | 'added' | 'read' | 'collections'> = {
    type,
    title: (f.title ?? '').replace(/\s+/g, ' ').trim(),
    authors: r.authors.filter((a) => a.family),
    year: Number.isFinite(year) && year > 0 ? year : undefined,
    journal: type === 'preprint' && (!venue || /arxiv/i.test(venue)) ? 'arXiv' : venue || undefined,
    volume: f.volume || undefined,
    issue: f.number || f.issue || undefined,
    pages: f.pages ? PAGES(f.pages) : undefined,
    doi,
    arxiv,
    url,
    abstract: f.abstract || undefined,
    publishedVersion: f.publishedversion || undefined,
    tags: [...new Set(tags)]
  }
  for (const k of Object.keys(it) as (keyof typeof it)[]) if (it[k] === undefined) delete it[k]
  return it
}
