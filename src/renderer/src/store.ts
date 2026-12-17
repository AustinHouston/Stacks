// The page's state: the open library, what's selected, the filter, and which view shows.
// Every module reads from here and listens for changes; only the shell and the modules' own
// user actions write to it.
import { Item, LibraryEvent, LibrarySnapshot, StacksApi } from '../../shared/types'

/** Which list the sidebar points at. */
export type Source =
  | { kind: 'all' }
  | { kind: 'inbox' }
  | { kind: 'unread' }
  | { kind: 'recent' } // recently read
  | { kind: 'collection'; id: string }
  | { kind: 'tag'; tag: string }
  | { kind: 'smart'; id: 'no-pdf' | 'retracted' | 'starred' | 'agent' }

export type View = 'table' | 'shelves' | 'reader'

export type StoreEvent = 'snapshot' | 'selection' | 'filter' | 'view' | 'library-event'

export class Store {
  snap: LibrarySnapshot | null = null
  /** The main library's snapshot, kept while a project library is open, so the sidebar and shelf can list them all. */
  main: LibrarySnapshot | null = null
  selection: string[] = [] // item keys, in the order selected; the last is the "current" one
  source: Source = { kind: 'all' }
  query = ''
  view: View = 'table'
  readerKey: string | null = null // the item open in the reader
  lastEvent: LibraryEvent | null = null
  private listeners = new Map<StoreEvent, Set<() => void>>()

  constructor(readonly api: StacksApi) {
    api.onEvent(async (e) => {
      this.lastEvent = e
      this.emit('library-event')
      if (e.type !== 'duplicate') this.setSnapshot(await api.snapshot())
    })
  }

  on(ev: StoreEvent, cb: () => void): () => void {
    let s = this.listeners.get(ev)
    if (!s) this.listeners.set(ev, (s = new Set()))
    s.add(cb)
    return () => s!.delete(cb)
  }

  private emit(ev: StoreEvent): void {
    for (const cb of this.listeners.get(ev) ?? []) cb()
  }

  /** Items hidden from every view while an Undo can still bring them back (see AppHost.discardProposals). */
  private withheld = new Set<string>()
  private raw: LibrarySnapshot | null = null

  /** Hide items from every view, or show them again, without touching the library. */
  withhold(keys: string[], on: boolean): void {
    for (const k of keys) on ? this.withheld.add(k) : this.withheld.delete(k)
    if (this.raw) this.setSnapshot(this.raw)
  }

  setSnapshot(raw: LibrarySnapshot): void {
    this.raw = raw
    const snap = this.withheld.size ? { ...raw, items: raw.items.filter((i) => !this.withheld.has(i.key)) } : raw
    this.snap = snap
    if (snap.library.kind === 'main') this.main = snap
    const keys = new Set(snap.items.map((i) => i.key))
    this.selection = this.selection.filter((k) => keys.has(k))
    this.emit('snapshot')
  }

  item(key: string): Item | undefined {
    return this.snap?.items.find((i) => i.key === key)
  }

  get current(): Item | undefined {
    const k = this.selection[this.selection.length - 1]
    return k ? this.item(k) : undefined
  }

  select(keys: string[]): void {
    this.selection = keys
    this.emit('selection')
  }

  setSource(source: Source): void {
    this.source = source
    this.emit('filter')
  }

  setQuery(q: string): void {
    this.query = q
    this.emit('filter')
  }

  setView(view: View, readerKey?: string): void {
    this.view = view
    if (readerKey !== undefined) this.readerKey = readerKey
    this.emit('view')
  }

  /** Items in the current source (ignoring the search). */
  sourceItems(): Item[] {
    const items = this.snap?.items ?? []
    const s = this.source
    switch (s.kind) {
      case 'all':
        return this.libraryItems()
      case 'inbox':
        return items.filter((i) => i.inbox)
      case 'unread':
        return items.filter((i) => i.read === 'unread' && !i.proposedBy)
      case 'recent':
        return items.filter((i) => i.lastOpened).sort((a, b) => b.lastOpened!.localeCompare(a.lastOpened!))
      case 'collection':
        return items.filter((i) => i.collections.includes(s.id))
      case 'tag':
        return items.filter((i) => i.tags.includes(s.tag))
      case 'smart':
        if (s.id === 'no-pdf') return items.filter((i) => !i.pdf)
        if (s.id === 'retracted') return items.filter((i) => i.retracted)
        if (s.id === 'starred') return items.filter((i) => i.starred)
        return items.filter((i) => i.proposedBy)
    }
  }

  /** The source's name as the sidebar shows it ("All papers", a collection's name, "New arrivals"…). */
  sourceName(s: Source = this.source): string {
    switch (s.kind) {
      case 'all':
        return 'All papers'
      case 'inbox':
        return 'New arrivals'
      case 'unread':
        return 'Unread'
      case 'recent':
        return 'Recently read'
      case 'collection':
        return this.snap?.collections.find((c) => c.id === s.id)?.name ?? 'this collection'
      case 'tag':
        return `tag “${s.tag}”`
      case 'smart':
        return s.id === 'no-pdf' ? 'No PDF' : s.id === 'retracted' ? 'Retracted' : s.id === 'starred' ? 'Starred' : 'Added by an agent'
    }
  }

  /** Papers in the whole library (agents' proposals waiting in New arrivals don't count, as in All papers). */
  libraryItems(): Item[] {
    return (this.snap?.items ?? []).filter((i) => !i.proposedBy)
  }

  /** Does an item match the search box? Words must all appear in title, authors, journal, year, tags or key. */
  matches(item: Item, q = this.query): boolean {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return true
    const hay = [item.title, item.key, item.journal ?? '', String(item.year ?? ''), item.doi ?? '', ...item.tags, ...item.authors.map((a) => `${a.given ?? ''} ${a.family}`)]
      .join(' ')
      .toLowerCase()
    return words.every((w) => hay.includes(w))
  }

  /** What the table shows: the source, filtered by the search. */
  visibleItems(): Item[] {
    return this.sourceItems().filter((i) => this.matches(i))
  }
}
