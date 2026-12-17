// One open library folder: reads it into memory, writes every change back as plain files, adds
// PDFs and references, and watches the folder for edits made by other tools. The folder is the
// truth; the in-memory index and .cache/index.json can always be rebuilt from it.
// No Electron import: trashing, fetching and event delivery are passed in (see ipc.ts), so tests run in Node.
import { watch, type FSWatcher } from 'fs'
import { mkdir, readdir, readFile, stat } from 'fs/promises'
import { basename, dirname, extname, join, sep } from 'path'
import type { AddOptions, AddResult, Collection, Highlight, Item, LibraryEvent, LibraryFile, LibraryInfo, PdfRef } from '../../shared/types'
import { itemsToBibtex } from './bibtex'
import {
  notesBody, notesFile, parseCollections, parseHighlights, parseItem, parseLibraryFile, pdfPath, serializeCollections,
  serializeHighlights, serializeItem, serializeLibraryFile
} from './format'
import { copyAtomic, exists, readText, sha256File, TMP_PREFIX, writeAtomic } from './fsutil'
import { parseFileName, plausibleAuthors, plausibleTitle, searchCrossref, squash, tidyCaps, titleOnPage } from './identify'
import { arxivBase, parseIds, type RefId } from './ids'
import { makeKey, slugId } from './keys'
import { lookUpRef, type Fetch } from './lookup'
import { politeFetch } from './polite'
import { readPdfMeta, type PdfMeta } from './pdfmeta'
import { detectFormat, parseRefs, refToItem, type Ref } from './refs'
import { shelfSign } from './sign'

export interface LibraryDeps {
  emit: (e: LibraryEvent) => void
  /** Move a file or folder to the OS trash (Electron's shell.trashItem). */
  trash: (path: string) => Promise<void>
  /** For DOI/arXiv lookups (Electron's net.fetch). Without it, adds use only what files say about themselves. */
  fetch?: Fetch
}

type NewItem = Omit<Item, 'key' | 'added' | 'read' | 'collections'>

const REF_EXT = new Set(['.bib', '.bibtex', '.ris', '.xml', '.json', '.nbib', '.txt'])
const CACHE_VERSION = 1
const OWN_WRITE_MS = 3000 // FSEvents can report a change a second or two late
const OFFLINE_MS = 60_000 // after a lookup finds no network, don't keep trying (and waiting) for a minute

/** A library's display name: its folder's, or for <paper>/library the paper folder's. */
export const defaultName = (root: string): string => (/^library$/i.test(basename(root)) && basename(dirname(root)) ? basename(dirname(root)) : basename(root)) || 'Stacks'

/** Make `root` a library if it isn't one: stacks.json, items/, files/, collections.json and a .gitignore for .cache/. */
export async function initLibrary(root: string, kind: 'main' | 'project', name = defaultName(root)): Promise<void> {
  const marker = join(root, 'stacks.json')
  await mkdir(join(root, 'items'), { recursive: true })
  await mkdir(join(root, 'files'), { recursive: true })
  if (!(await exists(marker))) await writeAtomic(marker, serializeLibraryFile({ stacks: 1, name, kind }))
  if (!(await exists(join(root, 'collections.json')))) await writeAtomic(join(root, 'collections.json'), serializeCollections([]))
  const gi = join(root, '.gitignore')
  const old = (await readText(gi)) ?? ''
  if (!/^\/?\.cache\/?\s*$/m.test(old)) await writeAtomic(gi, `${old}${old && !old.endsWith('\n') ? '\n' : ''}.cache/\n`)
}

/** What a library is, read cheaply from its folder (for project shelves). Null if it isn't a library any more. */
export async function peekLibrary(root: string): Promise<LibraryInfo | null> {
  const text = await readText(join(root, 'stacks.json')).catch(() => null)
  if (text === null) return null
  let file: LibraryFile
  try {
    file = parseLibraryFile(text, defaultName(root))
  } catch {
    file = { stacks: 1, name: defaultName(root), kind: 'project' }
  }
  const count = (await readdir(join(root, 'items'), { withFileTypes: true }).catch(() => [])).filter((d) => d.isDirectory() && !d.name.startsWith('.')).length
  return { root, name: file.name, kind: file.kind, sign: await shelfSign(root), count }
}

type Prepared =
  // `ref` is set when the metadata is trustworthy: looked up from the PDF's own DOI/arXiv ID, or a search hit whose title is on the page.
  // `unsure`: the found record's year isn't borne out (another edition?), so it waits in the Inbox to be checked.
  // `match`: the key of a paper already here without a PDF whose title and first author are on the PDF's first page.
  | { kind: 'pdf'; path: string; hash: string; size: number; meta: PdfMeta; ref?: Ref; unsure?: boolean; error?: string; match?: string }
  | { kind: 'refs'; path: string; refs: Ref[] }
  | { kind: 'error'; error: string }

export class Library {
  file: LibraryFile = { stacks: 1, name: '', kind: 'main' }
  items = new Map<string, Item>()
  collections: Collection[] = []
  /** Lower-case keys taken, including folders that failed to load: a key is never reused. */
  private taken = new Set<string>()
  private mtimes = new Map<string, number>()
  private queue: Promise<unknown> = Promise.resolve()
  private recent = new Map<string, number>() // relative paths we wrote, and when
  private watcher: FSWatcher | null = null
  private reloadTimer: NodeJS.Timeout | null = null
  private cacheTimer: NodeJS.Timeout | null = null
  private offlineUntil = 0
  /** A hand order in `collections` changed (an item filed or removed) and collections.json needs writing. */
  private ordersDirty = false
  /** deps.fetch, paced per host so a big drop doesn't get refused by Crossref (polite.ts). */
  private net: Fetch | undefined
  private timeouts = 0 // searches that got no answer in time; two in a row count as offline
  /** Problems met while loading (unreadable item.json files), for the log. */
  problems: string[] = []

  private constructor(
    readonly root: string,
    private deps: LibraryDeps
  ) {
    this.net = deps.fetch && politeFetch(deps.fetch)
  }

  static async open(root: string, deps: LibraryDeps): Promise<Library> {
    if (!(await exists(join(root, 'stacks.json')))) throw new Error(`${root} is not a Stacks library (it has no stacks.json).`)
    const lib = new Library(root, deps)
    await lib.load()
    return lib
  }

  // ---------- Reading ----------

  async load(): Promise<void> {
    const problems: string[] = []
    const text = (await readText(this.abs('stacks.json'))) ?? ''
    try {
      this.file = parseLibraryFile(text, defaultName(this.root))
    } catch {
      problems.push('stacks.json is not valid JSON')
      this.file = parseLibraryFile('', defaultName(this.root))
    }
    try {
      this.collections = parseCollections((await readText(this.abs('collections.json'))) ?? '[]')
    } catch {
      problems.push('collections.json is not valid JSON')
    }
    const cache = await this.readCache()
    const dirs = (await readdir(this.abs('items'), { withFileTypes: true }).catch(() => [])).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name)
    const items = new Map<string, Item>()
    const mtimes = new Map<string, number>()
    const taken = new Set<string>()
    for (let i = 0; i < dirs.length; i += 64) {
      await Promise.all(
        dirs.slice(i, i + 64).map(async (key) => {
          taken.add(key.toLowerCase())
          const p = this.abs('items', key, 'item.json')
          const st = await stat(p).catch(() => null)
          if (!st) return // a folder without item.json (being written, or not ours)
          const hit = cache[key]
          try {
            const item = hit && hit.m === st.mtimeMs ? hit.item : parseItem(key, await readFile(p, 'utf8'))
            items.set(key, { ...item, key })
            mtimes.set(key, st.mtimeMs)
          } catch (e) {
            problems.push(`items/${key}/item.json: ${(e as Error).message}`)
          }
        })
      )
    }
    this.items = new Map([...items].sort(([a], [b]) => (a < b ? -1 : 1)))
    this.mtimes = mtimes
    this.taken = taken
    this.problems = problems
    this.ordersDirty = false
    this.scheduleCache()
  }

  get(key: string): Item {
    const it = this.items.get(key)
    if (!it) throw new Error(`There is no item ${key} in this library.`)
    return it
  }

  list(): Item[] {
    return [...this.items.values()]
  }

  async info(): Promise<LibraryInfo> {
    return { root: this.root, name: this.file.name, kind: this.file.kind, sign: await shelfSign(this.root), count: this.items.size }
  }

  async readPdf(key: string): Promise<Uint8Array | null> {
    const it = this.get(key)
    if (!it.pdf) return null
    const buf = await readFile(this.abs(pdfPath(it.pdf.hash))).catch(() => null)
    return buf ? new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) : null
  }

  async getNotes(key: string): Promise<string> {
    this.get(key)
    return notesBody((await readText(this.abs('items', key, 'notes.md'))) ?? '')
  }

  async getHighlights(key: string): Promise<Highlight[]> {
    this.get(key)
    const t = await readText(this.abs('items', key, 'highlights.json'))
    return t ? parseHighlights(t) : []
  }

  exportBibtex(keys: string[]): string {
    const items = keys.length ? keys.map((k) => this.get(k)) : this.list()
    return itemsToBibtex(items)
  }

  // ---------- Changing ----------

  updateItem(key: string, patch: Partial<Omit<Item, 'key'>>): Promise<Item> {
    return this.serial(async () => {
      const item = await this.patchItem(key, patch)
      this.deps.emit({ type: 'changed', keys: [key] })
      await this.flushOrders()
      return structuredClone(item)
    })
  }

  /** The same patch on many items, with one `changed` event (bulk actions in the inspector). */
  updateItems(keys: string[], patch: Partial<Omit<Item, 'key'>>): Promise<void> {
    return this.serial(async () => {
      const done: string[] = []
      for (const key of keys) {
        await this.patchItem(key, patch)
        done.push(key)
      }
      if (done.length) this.deps.emit({ type: 'changed', keys: done })
      await this.flushOrders()
    })
  }

  private async patchItem(key: string, patch: Partial<Omit<Item, 'key'>>): Promise<Item> {
    const old = this.get(key)
    const next = { ...old } as Record<string, unknown>
    for (const [k, v] of Object.entries(patch ?? {})) {
      if (k === 'key') continue // a key never changes: it's the folder name and what papers cite
      if (v === undefined || v === null) delete next[k]
      else next[k] = v
    }
    // Details the user corrects are no longer a guess (unless the patch says otherwise).
    if (old.unverified && !Object.hasOwn(patch ?? {}, 'unverified') && DETAIL_FIELDS.some((k) => JSON.stringify(old[k]) !== JSON.stringify(next[k]))) delete next.unverified
    const item = parseItem(key, JSON.stringify(next)) // re-applies defaults, so a bad patch can't break item.json
    await this.writeItem(item, headerChanged(old, item))
    return item
  }

  removeItems(keys: string[]): Promise<void> {
    return this.serial(async () => {
      const gone: string[] = []
      for (const key of keys) {
        const it = this.items.get(key)
        if (!it) continue
        this.items.delete(key)
        this.mtimes.delete(key)
        for (const c of this.collections) if (c.order?.includes(key)) (c.order = c.order.filter((k) => k !== key)), (this.ordersDirty = true)
        this.touch(`items/${key}`)
        await this.deps.trash(this.abs('items', key))
        // The PDF goes too, unless another item shares it.
        if (it.pdf && !this.list().some((o) => o.pdf?.hash === it.pdf!.hash)) {
          const p = pdfPath(it.pdf.hash)
          this.touch(p)
          if (await exists(this.abs(p))) await this.deps.trash(this.abs(p))
        }
        gone.push(key)
      }
      this.scheduleCache()
      if (gone.length) this.deps.emit({ type: 'removed', keys: gone })
      await this.flushOrders()
    })
  }

  setNotes(key: string, markdown: string): Promise<void> {
    return this.serial(async () => {
      const it = this.get(key)
      // The page may send back a header it was shown; Stacks writes its own.
      const body = /^---\r?\n[\s\S]*?^key:/m.test(markdown.slice(0, 2000)) ? notesBody(markdown) : markdown
      await this.write(`items/${key}/notes.md`, notesFile(it, body))
    })
  }

  setHighlights(key: string, highlights: Highlight[]): Promise<void> {
    return this.serial(async () => {
      this.get(key)
      await this.write(`items/${key}/highlights.json`, serializeHighlights(Array.isArray(highlights) ? highlights : []))
    })
  }

  acceptProposal(keys: string[]): Promise<void> {
    return this.serial(async () => {
      const done: string[] = []
      for (const key of keys) {
        const it = this.items.get(key)
        if (!it) continue
        const next = { ...it }
        delete next.proposedBy
        delete next.inbox
        await this.writeItem(next, false)
        // An agent may have filed it before it was accepted (by writing item.json): give it a place now.
        this.appendToOrders(key, next.collections)
        done.push(key)
      }
      if (done.length) this.deps.emit({ type: 'changed', keys: done })
      await this.flushOrders()
    })
  }

  rejectProposal(keys: string[]): Promise<void> {
    return this.removeItems(keys)
  }

  // ---------- Collections ----------

  createCollection(name: string, parent?: string, row?: string): Promise<Collection> {
    return this.serial(async () => {
      const clean = String(name ?? '').trim() || 'Untitled'
      const c: Collection = { id: slugId(clean, new Set(this.collections.map((x) => x.id))), name: clean }
      if (parent && this.collections.some((x) => x.id === parent)) c.parent = parent
      if (row) c.row = row
      this.collections.push(c)
      await this.writeCollections()
      return { ...c }
    })
  }

  updateCollection(id: string, patch: Partial<Omit<Collection, 'id'>>): Promise<Collection> {
    return this.serial(async () => {
      const c = this.collections.find((x) => x.id === id)
      if (!c) throw new Error(`There is no collection ${id}.`)
      const rec = c as unknown as Record<string, unknown>
      for (const [k, v] of Object.entries(patch ?? {})) {
        if (k === 'id') continue
        if (k === 'parent' && (v === id || (v && this.isUnder(v as string, id)))) throw new Error('A collection can’t go inside itself.')
        if (v === undefined || v === null || v === '') delete rec[k]
        else if (k === 'order') c.order = this.cleanOrder(id, v)
        else rec[k] = v
      }
      if (!c.name) c.name = id
      await this.writeCollections()
      return { ...c }
    })
  }

  deleteCollection(id: string): Promise<void> {
    return this.serial(async () => {
      const c = this.collections.find((x) => x.id === id)
      if (!c) return
      // Sub-collections move up a level rather than vanish.
      for (const x of this.collections) if (x.parent === id) c.parent ? (x.parent = c.parent) : delete x.parent
      this.collections = this.collections.filter((x) => x !== c)
      const changed: string[] = []
      for (const it of this.list()) {
        if (!it.collections.includes(id)) continue
        await this.writeItem({ ...it, collections: it.collections.filter((x) => x !== id) }, false)
        changed.push(it.key)
      }
      await this.writeCollections()
      if (changed.length) this.deps.emit({ type: 'changed', keys: changed })
    })
  }

  /** Save the hand-arranged order of a collection's books (the Shelf view room), keeping only its own items, once each. */
  setOrder(collection: string, keys: string[]): Promise<void> {
    return this.serial(async () => {
      const c = this.collections.find((x) => x.id === collection)
      if (!c) throw new Error(`There is no collection ${collection}.`)
      c.order = this.cleanOrder(collection, keys)
      await this.writeCollections()
    })
  }

  /** Keys of items that exist and are in the collection, first occurrence only. */
  private cleanOrder(collection: string, keys: unknown): string[] {
    if (!Array.isArray(keys)) return []
    const out = new Set<string>()
    for (const k of keys) if (typeof k === 'string' && this.items.get(k)?.collections.includes(collection)) out.add(k)
    return [...out]
  }

  /** Put a newly filed item at the end of each of these collections' hand order (those that have one). */
  private appendToOrders(key: string, collections: string[]): void {
    for (const id of collections) {
      const c = this.collections.find((x) => x.id === id)
      if (c?.order && !c.order.includes(key)) c.order.push(key), (this.ordersDirty = true)
    }
  }

  /** Keep hand orders in step when an item joins or leaves collections. */
  private tidyOrders(key: string, before: string[], after: string[]): void {
    this.appendToOrders(key, after.filter((id) => !before.includes(id)))
    for (const id of before) {
      if (after.includes(id)) continue
      const c = this.collections.find((x) => x.id === id)
      if (c?.order?.includes(key)) (c.order = c.order.filter((k) => k !== key)), (this.ordersDirty = true)
    }
  }

  /** Write collections.json if filing or removing items changed a hand order. Runs inside the write lock. */
  private async flushOrders(): Promise<void> {
    if (this.ordersDirty) await this.writeCollections()
  }

  private isUnder(id: string, ancestor: string): boolean {
    for (let c = this.collections.find((x) => x.id === id), n = 0; c && n < 100; c = this.collections.find((x) => x.id === c!.parent), n++) if (c.id === ancestor) return true
    return false
  }

  private async writeCollections(): Promise<void> {
    this.ordersDirty = false
    await this.write('collections.json', serializeCollections(this.collections))
    this.deps.emit({ type: 'collections' })
  }

  // ---------- Adding ----------

  /** PDFs, reference files, or folders of them. */
  async addFiles(paths: string[], opts: AddOptions = {}): Promise<AddResult> {
    const files = await expand(paths)
    if (!files.length) return { ok: false, error: 'Nothing to add: drop PDFs or .bib, .ris, EndNote XML or CSL JSON files.' }
    const prepared = await pool(files, 4, (p) => this.prepare(p))
    return this.serial(async () => {
      const r = new Collector()
      for (const p of prepared) {
        if (p.kind === 'error') r.errors.push(p.error)
        else if (p.kind === 'refs') for (const ref of p.refs) await this.commitRef(ref, r)
        else await this.commitPdf(p, r)
      }
      await this.fileInto(r, opts.collection)
      return this.finish(r)
    })
  }

  /** A DOI, arXiv ID or URL (several, one per line), or pasted BibTeX, RIS or CSL JSON. */
  async addText(text: string, opts: AddOptions = {}): Promise<AddResult> {
    const t = String(text ?? '').trim()
    if (!t) return { ok: false, error: 'Paste a DOI, arXiv ID, URL or BibTeX.' }
    const fmt = detectFormat(t)
    if (fmt === 'bibtex' || fmt === 'ris' || (fmt === 'csl-json' && /^[[{]\s*["{]/.test(t))) {
      let refs: Ref[]
      try {
        refs = parseRefs(t, fmt)
      } catch (e) {
        return { ok: false, error: `That text couldn’t be read as ${fmt === 'ris' ? 'RIS' : fmt === 'bibtex' ? 'BibTeX' : 'CSL JSON'}: ${(e as Error).message}` }
      }
      if (!refs.length) return { ok: false, error: 'No references were found in that text.' }
      return this.serial(async () => {
        const r = new Collector()
        for (const ref of refs) await this.commitRef(ref, r)
        await this.fileInto(r, opts.collection)
        return this.finish(r)
      })
    }
    const ids = parseIds(t)
    if (!ids.length) return { ok: false, error: 'That doesn’t look like a DOI, arXiv ID, URL or BibTeX.' }
    // Identifiers already in the library need no lookup.
    const fresh = ids.filter((id) => !this.findById(id))
    const looked = await pool(fresh, 4, (id) => this.look(id))
    return this.serial(async () => {
      const r = new Collector()
      for (const id of ids) {
        const have = this.findById(id)
        if (have) {
          r.dups.push(have.key)
          continue
        }
        const got = looked[fresh.indexOf(id)]
        if (!got) continue
        if (got.ok) await this.commitRef(got.ref, r)
        else r.errors.push(got.error)
      }
      await this.fileInto(r, opts.collection)
      return this.finish(r)
    })
  }

  private async look(id: RefId): Promise<{ ok: true; ref: Ref } | { ok: false; error: string }> {
    if (!this.net) return { ok: false, error: `Can’t look up ${id.id}: lookups are off.` }
    const r = await lookUpRef(this.net, id)
    if (!r.ok && r.offline) this.offlineUntil = Date.now() + OFFLINE_MS
    return r
  }

  private get online(): boolean {
    return !!this.net && Date.now() >= this.offlineUntil
  }

  /**
   * A PDF without an identifier: search Crossref with its first page and accept a hit only if its
   * title is on the page. Sets meta.id to the DOI found, so a copy already in the library is recognized.
   */
  private async identify(meta: PdfMeta, path: string, ownDoi?: string): Promise<{ ref: Ref; unsure: boolean } | undefined> {
    if (!this.online || !this.net || !meta.firstPage.trim()) return undefined
    const s = await searchCrossref(this.net, meta.firstPage, parseFileName(basename(path), meta.firstPage))
    if (!s.found) {
      if (s.offline || (s.timedOut && ++this.timeouts >= 2)) (this.offlineUntil = Date.now() + OFFLINE_MS), (this.timeouts = 0)
      return undefined
    }
    this.timeouts = 0
    // Backing up the PDF's own DOI: only the same DOI will do, and its lookup already failed.
    if (ownDoi) return s.found.doi.toLowerCase() === ownDoi.toLowerCase() ? { ref: tidyCaps(s.found.ref), unsure: !s.found.yearConfirmed } : undefined
    meta.id = { kind: 'doi', id: s.found.doi }
    if (this.findById(meta.id)) return undefined
    // The full record (abstract-free BibTeX with volume and pages); the search hit itself if that fails.
    const got = await this.look(meta.id)
    return { ref: got.ok ? got.ref : tidyCaps(s.found.ref), unsure: !s.found.yearConfirmed }
  }

  /** Read a file and do the slow parts (hashing, PDF text, lookups) before taking the write lock. */
  private async prepare(path: string): Promise<Prepared> {
    const ext = extname(path).toLowerCase()
    try {
      if (ext === '.pdf') {
        const bytes = await readFile(path)
        if (bytes.subarray(0, 1024).indexOf('%PDF') < 0) return { kind: 'error', error: `${basename(path)} isn’t a PDF.` }
        const hash = await sha256File(path)
        if (this.byHash(hash)) return { kind: 'pdf', path, hash, size: bytes.length, meta: { id: null, firstPage: '' } }
        const meta = await readPdfMeta(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength))
        let ref: Ref | undefined
        let unsure = false
        let error: string | undefined
        if (meta.id && !this.findById(meta.id)) {
          if (this.online) {
            const got = await this.look(meta.id)
            if (got.ok) ref = got.ref
            else if (meta.id.kind === 'doi' && this.online) {
              // doi.org busy or without BibTeX: the search record for the same DOI still has the details.
              const found = await this.identify(meta, path, meta.id.id)
              if (found) (ref = found.ref), (unsure = found.unsure)
              else error = got.error
            } else error = got.error
          }
        } else if (!meta.id) {
          // A paper already here without its PDF (imported from BibTeX, say) needs no search: a search could
          // find another edition and add it as a new paper.
          const match = this.matchOnPage(meta.firstPage)
          if (match) return { kind: 'pdf', path, hash, size: bytes.length, meta, match: match.key }
          const found = await this.identify(meta, path)
          ref = found?.ref
          unsure = !!found?.unsure
        }
        return { kind: 'pdf', path, hash, size: bytes.length, meta, ref, unsure, error }
      }
      if (REF_EXT.has(ext)) {
        const text = await readFile(path, 'utf8')
        const fmt = detectFormat(text, basename(path))
        if (!fmt) return { kind: 'error', error: `${basename(path)} isn’t a reference file Stacks can read (BibTeX, RIS, EndNote XML or CSL JSON).` }
        return { kind: 'refs', path, refs: parseRefs(text, fmt) }
      }
      return { kind: 'error', error: `${basename(path)} isn’t a PDF or a reference file.` }
    } catch (e) {
      return { kind: 'error', error: `${basename(path)}: ${(e as Error).message}` }
    }
  }

  private async commitPdf(p: Extract<Prepared, { kind: 'pdf' }>, r: Collector): Promise<void> {
    const same = this.byHash(p.hash)
    if (same) return void r.dups.push(same.key)
    const pdf: PdfRef = { hash: p.hash, size: p.size, ...(p.meta.pages ? { pages: p.meta.pages } : {}) }
    const fields = p.ref ? refToItem(p.ref) : null
    // The paper is already here without this PDF (added by DOI, say): give it the PDF.
    const matched = p.match ? this.items.get(p.match) : undefined
    const existing = (fields && this.findByFields(fields)) || (p.meta.id && this.findById(p.meta.id)) || (matched && !matched.pdf ? matched : undefined) || (!fields ? this.matchOnPage(p.meta.firstPage) : undefined)
    if (existing) {
      if (!existing.pdf) {
        await this.storePdf(p.path, p.hash)
        await this.writeItem({ ...existing, pdf }, false)
        r.changed.push(existing.key)
      }
      return void r.dups.push(existing.key)
    }
    await this.storePdf(p.path, p.hash)
    // No verified record: the details are guesses from the file, marked so the user checks them.
    const item = await this.createItem(fields ? { ...fields, pdf } : { ...this.fromPdfAlone(p), pdf, unverified: true }, p.ref?.key)
    r.keys.push(item.key)
    if (!fields || p.unsure) r.unverified.add(item.key)
    if (p.error) r.errors.push(`${basename(p.path)} was added, but its details couldn’t be filled in: ${p.error}`)
  }

  /**
   * A paper already in the library without a PDF whose title is printed on this PDF's first page (with text),
   * with its first author's name there too; a short title also needs its year there. Only one clear match counts.
   */
  matchOnPage(firstPage: string): Item | undefined {
    if (!firstPage.trim()) return undefined
    const head = firstPage.slice(0, 4000)
    const page = squash(head)
    const hits = this.list().filter((i) => {
      if (i.pdf || !i.title || !titleOnPage(i.title, firstPage)) return false
      const family = squash(i.authors[0]?.family ?? '')
      if (family.length < 2 || !page.includes(family)) return false
      return squash(i.title).length >= 30 || (!!i.year && head.includes(String(i.year)))
    })
    return hits.length === 1 ? hits[0] : undefined
  }

  /**
   * What a PDF with no verified metadata can tell: its Info title if plausible, Info authors the
   * first page bears out, else author and year from the file name ("brown1983", "Guo Lupini 2023 …").
   */
  private fromPdfAlone(p: Extract<Prepared, { kind: 'pdf' }>): NewItem {
    const name = parseFileName(basename(p.path), p.meta.firstPage)
    const infoTitle = plausibleTitle(p.meta.title)
    const infoAuthors = plausibleAuthors(p.meta.author, p.meta.firstPage, !!infoTitle)
    const it: NewItem = { type: 'misc', title: infoTitle ?? name.title, authors: infoAuthors.length ? infoAuthors : name.authors, tags: [] }
    if (name.year) it.year = name.year
    if (p.meta.id?.kind === 'doi') it.doi = p.meta.id.id
    if (p.meta.id?.kind === 'arxiv') (it.arxiv = arxivBase(p.meta.id.id)), (it.type = 'preprint')
    return it
  }

  private async commitRef(ref: Ref, r: Collector): Promise<void> {
    const fields = refToItem(ref)
    if (!fields.title && !fields.doi && !fields.arxiv) return void r.errors.push('A reference with no title, DOI or arXiv ID was skipped.')
    const same = this.findByFields(fields)
    if (same) return void r.dups.push(same.key)
    const item = await this.createItem(fields, ref.key)
    r.keys.push(item.key)
  }

  private async createItem(fields: NewItem, preferredKey?: string): Promise<Item> {
    const key = makeKey(fields.authors, fields.year, fields.title, this.taken, preferredKey)
    const item: Item = { key, ...fields, tags: fields.tags ?? [], collections: [], added: new Date().toISOString(), read: 'unread', inbox: true }
    await this.writeItem(item, true)
    return item
  }

  private async storePdf(from: string, hash: string): Promise<void> {
    const rel = pdfPath(hash)
    if (await exists(this.abs(rel))) return
    this.touch(rel)
    await copyAtomic(from, this.abs(rel))
  }

  /** An add aimed at a collection (a drop on its shelf or sidebar row): file new items there, out of the
   *  Inbox, and put papers that were already in the library there too. Items whose details are only
   *  guesses (no verified metadata) stay in the Inbox as well, so the user checks them. Runs inside the write lock. */
  private async fileInto(r: Collector, collection: string | undefined): Promise<void> {
    if (!collection || !this.collections.some((c) => c.id === collection)) return
    for (const key of r.keys) {
      const it = this.get(key)
      await this.patchItem(key, { collections: [...new Set([...it.collections, collection])], inbox: r.unverified.has(key) ? true : undefined })
    }
    for (const key of new Set([...r.dups, ...r.changed])) {
      const it = this.items.get(key)
      if (!it || it.collections.includes(collection)) continue
      await this.patchItem(key, { collections: [...it.collections, collection] })
      if (!r.changed.includes(key)) r.changed.push(key)
    }
    await this.flushOrders()
  }

  private finish(r: Collector): AddResult {
    if (r.keys.length) this.deps.emit({ type: 'added', keys: r.keys })
    if (r.changed.length) this.deps.emit({ type: 'changed', keys: r.changed })
    if (r.dups.length) this.deps.emit({ type: 'duplicate', keys: [...new Set(r.dups)] })
    if (!r.keys.length && !r.dups.length && r.errors.length) return { ok: false, error: r.errors.join('\n') }
    return Object.assign({ ok: true as const, keys: r.keys, duplicates: [...new Set(r.dups)] }, r.errors.length ? { errors: r.errors } : {})
  }

  // ---------- Finding duplicates ----------

  byHash(hash: string): Item | undefined {
    return this.list().find((i) => i.pdf?.hash === hash)
  }

  findById(id: RefId): Item | undefined {
    if (id.kind === 'doi') return this.list().find((i) => i.doi?.toLowerCase() === id.id.toLowerCase())
    const a = arxivBase(id.id).toLowerCase()
    return this.list().find((i) => i.arxiv && arxivBase(i.arxiv).toLowerCase() === a)
  }

  /** The same paper by DOI, arXiv ID, or (when neither is known on both sides) title and year. */
  findByFields(f: NewItem): Item | undefined {
    if (f.doi) {
      const d = this.findById({ kind: 'doi', id: f.doi })
      if (d) return d
    }
    if (f.arxiv) {
      const a = this.findById({ kind: 'arxiv', id: f.arxiv })
      if (a) return a
    }
    const t = normTitle(f.title)
    if (t.length < 12) return undefined
    return this.list().find((i) => normTitle(i.title) === t && (i.year ?? 0) === (f.year ?? 0) && !(i.doi && f.doi))
  }

  // ---------- Writing ----------

  private async writeItem(item: Item, withNotes: boolean): Promise<void> {
    const { key } = item
    this.taken.add(key.toLowerCase())
    await this.write(`items/${key}/item.json`, serializeItem(item))
    this.tidyOrders(key, this.items.get(key)?.collections ?? [], item.collections)
    this.items.set(key, item)
    const st = await stat(this.abs('items', key, 'item.json')).catch(() => null)
    if (st) this.mtimes.set(key, st.mtimeMs)
    // notes.md's header mirrors item.json; the user's text below it is kept as it is.
    if (withNotes) {
      const old = await readText(this.abs('items', key, 'notes.md'))
      await this.write(`items/${key}/notes.md`, notesFile(item, old === null ? '' : notesBody(old)))
    }
    this.scheduleCache()
  }

  private async write(rel: string, data: string): Promise<void> {
    this.touch(rel)
    await writeAtomic(this.abs(rel), data)
    this.touch(rel)
  }

  private abs(...parts: string[]): string {
    return join(this.root, ...parts.flatMap((p) => p.split('/')))
  }

  /** Run changes one at a time so two writes to one file can't interleave. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn)
    this.queue = run.catch(() => undefined)
    return run
  }

  // ---------- The cache ----------

  private async readCache(): Promise<Record<string, { m: number; item: Item }>> {
    try {
      const c = JSON.parse((await readText(this.abs('.cache', 'index.json'))) ?? '{}')
      return c.v === CACHE_VERSION && c.items && typeof c.items === 'object' ? c.items : {}
    } catch {
      return {}
    }
  }

  private scheduleCache(): void {
    if (this.cacheTimer) clearTimeout(this.cacheTimer)
    this.cacheTimer = setTimeout(() => void this.flushCache(), 1000)
  }

  async flushCache(): Promise<void> {
    if (this.cacheTimer) clearTimeout(this.cacheTimer)
    this.cacheTimer = null
    const items: Record<string, { m: number; item: Item }> = {}
    for (const [k, it] of this.items) {
      const m = this.mtimes.get(k)
      if (m !== undefined) items[k] = { m, item: it }
    }
    await writeAtomic(this.abs('.cache', 'index.json'), JSON.stringify({ v: CACHE_VERSION, items })).catch(() => undefined)
  }

  // ---------- Watching for changes made by other tools ----------

  private touch(rel: string): void {
    this.recent.set(rel, Date.now())
  }

  private isOwn(rel: string): boolean {
    const now = Date.now()
    for (const [p, t] of this.recent) if (now - t > OWN_WRITE_MS) this.recent.delete(p)
    for (const p of this.recent.keys()) if (rel === p || rel.startsWith(p + '/') || p.startsWith(rel + '/')) return true
    return false
  }

  /** Watch the folder; edits by other tools (git pull, an agent, a text editor) reload the index and fire `reloaded`. */
  watch(): void {
    if (this.watcher) return
    try {
      this.watcher = watch(this.root, { recursive: true }, (_ev, filename) => {
        if (filename) {
          const rel = filename.toString().split(sep).join('/')
          const name = rel.split('/').pop() ?? ''
          if (/^(\.cache|\.git)(\/|$)/.test(rel) || name.startsWith(TMP_PREFIX) || name === '.DS_Store' || this.isOwn(rel)) return
        }
        if (this.reloadTimer) clearTimeout(this.reloadTimer)
        this.reloadTimer = setTimeout(() => void this.reloadFromDisk(), 400)
      })
      this.watcher.on('error', () => this.unwatch())
    } catch {
      this.watcher = null // the folder can still be used; it just won't notice outside edits
    }
  }

  private async reloadFromDisk(): Promise<void> {
    this.reloadTimer = null
    await this.serial(() => this.load()).catch(() => undefined)
    this.deps.emit({ type: 'reloaded' })
  }

  unwatch(): void {
    this.watcher?.close()
    this.watcher = null
    if (this.reloadTimer) clearTimeout(this.reloadTimer)
    this.reloadTimer = null
  }

  async close(): Promise<void> {
    this.unwatch()
    await this.queue
    if (this.cacheTimer) await this.flushCache()
  }
}

class Collector {
  keys: string[] = []
  dups: string[] = []
  changed: string[] = []
  errors: string[] = []
  unverified = new Set<string>() // new items made from guesses, not looked-up metadata
}

/** Bibliographic details: editing any of them clears `unverified`. */
const DETAIL_FIELDS = ['type', 'title', 'authors', 'year', 'journal', 'volume', 'issue', 'pages', 'doi', 'arxiv', 'url'] as const

const normTitle = (s: string): string => s.normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase().slice(0, 80)

const headerChanged = (a: Item, b: Item): boolean =>
  a.title !== b.title || a.year !== b.year || JSON.stringify(a.authors) !== JSON.stringify(b.authors) || JSON.stringify(a.tags) !== JSON.stringify(b.tags)

/** Files to add: the paths given, with folders opened (two levels deep) for PDFs and reference files. */
async function expand(paths: string[], depth = 2): Promise<string[]> {
  const out: string[] = []
  for (const p of paths ?? []) {
    const st = await stat(p).catch(() => null)
    if (!st) continue
    if (st.isFile()) out.push(p)
    else if (st.isDirectory() && depth > 0) {
      const names = (await readdir(p)).filter((n) => !n.startsWith('.')).sort()
      const inner = names.map((n) => join(p, n))
      const files = await expand(inner, depth - 1)
      out.push(...files.filter((f) => /\.(pdf|bib|ris|xml|json)$/i.test(f)))
    }
  }
  return out
}

/** Map with at most `n` running at once, keeping order. */
async function pool<T, R>(xs: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length)
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(n, xs.length) }, async () => {
      while (next < xs.length) {
        const i = next++
        out[i] = await fn(xs[i])
      }
    })
  )
  return out
}
