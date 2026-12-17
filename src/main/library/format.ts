// How a library's files look on disk. Pure (no fs, no Electron) so tests run in Node.
// Everything is written in a fixed order, one field per line, so git diffs stay small and readable.
import type { Collection, Highlight, Item, LibraryFile, Person } from '../../shared/types'

/** item.json's field order: the order of Item in src/shared/types.ts, without `key`. */
export const ITEM_FIELDS = [
  'type', 'title', 'authors', 'year', 'journal', 'volume', 'issue', 'pages', 'doi', 'arxiv', 'url', 'abstract',
  'tags', 'collections', 'added', 'read', 'lastPage', 'lastOpened', 'opened', 'starred', 'rating', 'pdf', 'retracted',
  'publishedVersion', 'inbox', 'unverified', 'proposedBy'
] as const

/** Optional yes/no fields of an item, absent meaning no. */
const FLAG_FIELDS = ['opened', 'starred', 'retracted', 'inbox', 'unverified']
const PERSON_FIELDS = ['family', 'given']
const PDF_FIELDS = ['hash', 'pages', 'size']
const COLLECTION_FIELDS = ['id', 'name', 'parent', 'row', 'order']
const LIBRARY_FIELDS = ['stacks', 'name', 'kind', 'projects']

/** An object as one line of JSON with its keys in `order` (unknown keys after, sorted), undefined left out. */
function inline(o: Record<string, unknown>, order: string[]): string {
  const parts = Object.entries(ordered(o, order)).map(([k, v]) => `${JSON.stringify(k)}: ${Array.isArray(v) ? `[${v.map((x) => JSON.stringify(x)).join(', ')}]` : JSON.stringify(v)}`)
  return parts.length ? `{ ${parts.join(', ')} }` : '{}'
}

function ordered(o: Record<string, unknown>, order: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const extra = Object.keys(o).filter((k) => !order.includes(k)).sort()
  for (const k of [...order, ...extra]) if (o[k] !== undefined && o[k] !== null) out[k] = o[k]
  return out
}

/** One value of item.json: arrays of objects one element per line, short arrays and small objects inline. */
function value(k: string, v: unknown): string {
  if (Array.isArray(v)) {
    if (!v.length) return '[]'
    if (typeof v[0] === 'object') {
      const order = k === 'authors' ? PERSON_FIELDS : []
      return `[\n${v.map((x) => `    ${inline(x as Record<string, unknown>, order)}`).join(',\n')}\n  ]`
    }
    return `[${v.map((x) => JSON.stringify(x)).join(', ')}]`
  }
  if (v && typeof v === 'object') return inline(v as Record<string, unknown>, k === 'pdf' ? PDF_FIELDS : [])
  return JSON.stringify(v)
}

/** item.json text for an item (its key is the folder name, so it isn't written). */
export function serializeItem(item: Item): string {
  const { key: _key, ...rest } = item
  // A flag that is off is left out, as if never set: `"inbox": false` lines would only be noise in git diffs.
  for (const k of FLAG_FIELDS) if ((rest as Record<string, unknown>)[k] === false) delete (rest as Record<string, unknown>)[k]
  const o = ordered(rest as Record<string, unknown>, [...ITEM_FIELDS])
  const lines = Object.entries(o).map(([k, v]) => `  ${JSON.stringify(k)}: ${value(k, v)}`)
  return `{\n${lines.join(',\n')}\n}\n`
}

const TYPES = new Set(['article', 'book', 'inproceedings', 'incollection', 'thesis', 'report', 'preprint', 'misc'])
const READ = new Set(['unread', 'reading', 'read'])

/** An Item from item.json text, with defaults for anything missing so a hand-edited file still loads. */
export function parseItem(key: string, text: string): Item {
  const o = JSON.parse(text) as Record<string, unknown>
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error(`items/${key}/item.json is not an object`)
  const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [])
  const people = (v: unknown): Person[] =>
    Array.isArray(v)
      ? v.flatMap((p) => (typeof p === 'string' ? [{ family: p }] : p && typeof p.family === 'string' ? [p.given ? { family: p.family, given: String(p.given) } : { family: p.family }] : []))
      : []
  return {
    ...(o as object),
    key,
    type: (TYPES.has(o.type as string) ? o.type : 'misc') as Item['type'],
    title: typeof o.title === 'string' ? o.title : '',
    authors: people(o.authors),
    tags: strs(o.tags),
    collections: strs(o.collections),
    added: typeof o.added === 'string' ? o.added : new Date(0).toISOString(),
    read: (READ.has(o.read as string) ? o.read : 'unread') as Item['read']
  } as Item
}

// ---------- notes.md ----------

/** A YAML double-quoted string (JSON strings are valid YAML). */
const q = (s: string): string => JSON.stringify(s)

const personName = (p: Person): string => (p.given ? `${p.given} ${p.family}` : p.family)

/** The YAML header Stacks writes at the top of notes.md, from the item; the user's text follows it. */
export function notesHeader(item: Item): string {
  const lines = ['---', `title: ${q(item.title)}`, `key: ${item.key}`]
  if (item.year) lines.push(`year: ${item.year}`)
  lines.push(item.authors.length ? 'authors:' : 'authors: []', ...item.authors.map((a) => `  - ${q(personName(a))}`))
  // Obsidian reads `tags` as the page's tags; they can't contain spaces.
  lines.push(item.tags.length ? 'tags:' : 'tags: []', ...item.tags.map((t) => `  - ${q(t.replace(/\s+/g, '-'))}`))
  lines.push('---')
  return lines.join('\n') + '\n'
}

/** The user's part of notes.md: everything after the YAML header, untouched (one blank separator line dropped). */
export function notesBody(text: string): string {
  const m = text.match(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/)
  if (!m) return text
  return text.slice(m[0].length).replace(/^\r?\n/, '')
}

/** notes.md text: a fresh header from the item, a blank line, then the user's body exactly as given. */
export function notesFile(item: Item, body: string): string {
  return `${notesHeader(item)}\n${body}`
}

// ---------- collections.json, stacks.json, highlights.json ----------

export function serializeCollections(cs: Collection[]): string {
  if (!cs.length) return '[]\n'
  return `[\n${cs.map((c) => `  ${inline(c as unknown as Record<string, unknown>, COLLECTION_FIELDS)}`).join(',\n')}\n]\n`
}

export function parseCollections(text: string): Collection[] {
  const a = JSON.parse(text)
  if (!Array.isArray(a)) return []
  return a
    .filter((c) => c && typeof c.id === 'string')
    .map((c) => {
      const out = { ...c, name: typeof c.name === 'string' ? c.name : c.id }
      // A hand-edited `order` that isn't a list of keys is dropped (the room falls back to sorting by year).
      if ('order' in out) Array.isArray(out.order) ? (out.order = out.order.filter((k: unknown) => typeof k === 'string')) : delete out.order
      return out
    })
}

export function serializeLibraryFile(f: LibraryFile): string {
  return JSON.stringify(ordered(f as unknown as Record<string, unknown>, LIBRARY_FIELDS), null, 2) + '\n'
}

export function parseLibraryFile(text: string, fallbackName: string): LibraryFile {
  const o = JSON.parse(text || '{}') as Partial<LibraryFile>
  return {
    ...o,
    stacks: 1,
    name: typeof o.name === 'string' && o.name ? o.name : fallbackName,
    kind: o.kind === 'project' ? 'project' : 'main',
    projects: Array.isArray(o.projects) ? o.projects.filter((p) => typeof p === 'string') : undefined
  }
}

export function serializeHighlights(hs: Highlight[]): string {
  if (!hs.length) return '[]\n'
  // One highlight per line keeps a diff to the marks that changed.
  return `[\n${hs.map((h) => `  ${JSON.stringify(h)}`).join(',\n')}\n]\n`
}

export function parseHighlights(text: string): Highlight[] {
  const a = JSON.parse(text)
  return Array.isArray(a) ? a.filter((h) => h && typeof h.id === 'string') : []
}

/** Where a PDF with this hash lives, relative to the library root. */
export const pdfPath = (hash: string): string => `files/${hash.slice(0, 2)}/${hash}.pdf`
