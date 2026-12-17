// The contract between the main process (which owns the library folder) and the page.
// Everything the page knows about a library arrives as these types through window.stacks (StacksApi).
//
// On disk (see PRODUCT.md): a library is a folder with a stacks.json marker:
//   stacks.json                      LibraryFile below
//   items/<key>/item.json            Item (minus `key`, which is the folder name)
//   items/<key>/notes.md             the user's notes, with a YAML header Stacks generates
//   items/<key>/highlights.json      Highlight[]
//   files/<h0h1>/<hash>.pdf          PDFs, named by the SHA-256 of their bytes
//   collections.json                 Collection[]
//   .cache/                          index and extracted text, git-ignored, rebuildable

export type ItemType = 'article' | 'book' | 'inproceedings' | 'incollection' | 'thesis' | 'report' | 'preprint' | 'misc'

export interface Person {
  family: string
  given?: string
}

export type ReadState = 'unread' | 'reading' | 'read'

export interface PdfRef {
  hash: string // SHA-256 hex of the PDF's bytes; the file is files/<hash[0..2]>/<hash>.pdf
  pages?: number
  size?: number // bytes
}

export interface Item {
  key: string // citation key and folder name, e.g. vaswani2017attention. Never changes once set.
  type: ItemType
  title: string
  authors: Person[]
  year?: number
  journal?: string // or proceedings / publisher for books
  volume?: string
  issue?: string
  pages?: string
  doi?: string
  arxiv?: string
  url?: string
  abstract?: string
  tags: string[]
  collections: string[] // Collection ids
  added: string // ISO date-time
  read: ReadState
  lastPage?: number // where reading stopped (1-based)
  lastOpened?: string // ISO date-time the reader last opened it (Recently read)
  opened?: boolean // ever opened in the reader
  starred?: boolean
  rating?: number // 0..5
  pdf?: PdfRef
  retracted?: boolean
  publishedVersion?: string // for a preprint: DOI of the published version, when one is known
  inbox?: boolean // new and not yet triaged: waits on the New arrivals cart
  /** Details were guessed from the file (name, PDF info), not confirmed online. Cleared when the user edits the details. */
  unverified?: boolean
  proposedBy?: string // set when an agent proposed this item; it stays in the Inbox until accepted
}

export interface Collection {
  id: string
  name: string
  parent?: string // nesting
  row?: string // which row (aisle) of the Shelf view it stands in, e.g. "Reading"; default "Collections"
  /** Hand-arranged order of its books in the Shelf view room (item keys). Keys missing from it go at the end
   *  in the order they were filed; keys no longer in the collection are ignored. Absent: sorted by year. */
  order?: string[]
}

export type SignKind = 'local' | 'git-local' | 'git-remote' | 'cloud'

/** Where a library's files live, shown as a plaque on its shelf. */
export interface ShelfSign {
  kind: SignKind
  dirty?: boolean // uncommitted changes
  ahead?: number // commits to push (as of the last fetch)
  behind?: number // commits to pull
  remote?: string // remote URL, for the tooltip
  cloud?: 'Dropbox' | 'OneDrive' | 'Google Drive' | 'iCloud Drive'
}

export interface LibraryInfo {
  root: string // absolute folder path
  name: string
  kind: 'main' | 'project'
  sign: ShelfSign
  count?: number // items, when known without opening it
}

/** stacks.json */
export interface LibraryFile {
  stacks: 1 // schema version
  name: string
  kind: 'main' | 'project'
  projects?: string[] // main library only: project library folders Stacks has seen
}

export interface Rect {
  x: number // fractions of the page, 0..1, from the top-left
  y: number
  w: number
  h: number
}

export interface Highlight {
  id: string
  page: number // 1-based
  color: number // 0..4, one of five highlight colours
  kind: 'highlight' | 'underline' | 'strike' | 'box' | 'note'
  rects: Rect[]
  text?: string // the selected text, cleaned
  note?: string
  created: string // ISO
  by?: string // an agent's name, when an agent made it
  proposed?: boolean // an agent's highlight not yet kept by the user
}

export interface LibrarySnapshot {
  library: LibraryInfo
  items: Item[]
  collections: Collection[]
  projects: LibraryInfo[] // project libraries known to this (main) library, each drawn as a shelf
}

export type LibraryEvent =
  | { type: 'added'; keys: string[] }
  | { type: 'changed'; keys: string[] }
  | { type: 'removed'; keys: string[] }
  | { type: 'duplicate'; keys: string[] } // an add found an existing copy
  | { type: 'proposed'; keys: string[]; by: string }
  | { type: 'collections' }
  | { type: 'reloaded' } // files changed on disk; take a new snapshot

/** Where an add should go. With a collection, new items are filed there directly (not left in the Inbox),
 *  and papers that were already in the library are added to it too. */
export interface AddOptions {
  collection?: string
}

/** `errors` lists the parts of a partly successful add that failed (one PDF of four, a lookup). */
export type AddResult = { ok: true; keys: string[]; duplicates: string[]; errors?: string[] } | { ok: false; error: string }

/** window.stacks. Every method is an IPC call named `stacks:<method>` (see src/preload/index.ts). */
export interface StacksApi {
  /** Open a library folder (or, with no root, the last one used, creating ~/Stacks the first time). */
  openLibrary(root?: string): Promise<LibrarySnapshot>
  /** Ask for a folder and open it as a library (creating stacks.json if it has none). */
  chooseLibrary(): Promise<LibrarySnapshot | null>
  snapshot(): Promise<LibrarySnapshot>
  updateItem(key: string, patch: Partial<Omit<Item, 'key'>>): Promise<Item>
  /** The same patch on many items, with one `changed` event. A null/undefined value deletes the field. */
  updateItems(keys: string[], patch: Partial<Omit<Item, 'key'>>): Promise<void>
  /** Save the hand-arranged order of a collection's books (the Shelf view room). */
  setOrder(collection: string, keys: string[]): Promise<void>
  /** Add PDFs (or .bib/.ris/EndNote XML/CSL JSON files) by absolute path. New items land in the Inbox. */
  addFiles(paths: string[], opts?: AddOptions): Promise<AddResult>
  /** Add from a DOI, arXiv ID, URL, or pasted BibTeX/RIS text. */
  addText(text: string, opts?: AddOptions): Promise<AddResult>
  removeItems(keys: string[]): Promise<void>
  createCollection(name: string, parent?: string, row?: string): Promise<Collection>
  updateCollection(id: string, patch: Partial<Omit<Collection, 'id'>>): Promise<Collection>
  deleteCollection(id: string): Promise<void>
  /** The item's PDF bytes, or null when it has none. */
  readPdf(key: string): Promise<Uint8Array | null>
  getNotes(key: string): Promise<string>
  setNotes(key: string, markdown: string): Promise<void>
  getHighlights(key: string): Promise<Highlight[]>
  setHighlights(key: string, highlights: Highlight[]): Promise<void>
  acceptProposal(keys: string[]): Promise<void>
  rejectProposal(keys: string[]): Promise<void>
  exportBibtex(keys: string[]): Promise<string>
  reveal(key?: string): Promise<void> // in Finder; no key = the library folder
  /** Ask for files with the system's open dialog: PDFs, or reference files (.bib, .ris, EndNote XML, CSL JSON).
   *  Resolves to their absolute paths, or [] when cancelled. Pass the paths to addFiles. */
  chooseFiles(kind: 'pdf' | 'bib'): Promise<string[]>
  /** Absolute path of a dropped File (Electron's webUtils). */
  pathForFile(file: File): string
  /** Library events (from this window's actions, agents, or files changing on disk). Returns an unsubscribe. */
  onEvent(cb: (e: LibraryEvent) => void): () => void
}

/** Method names forwarded over IPC; keep in step with StacksApi (pathForFile and onEvent are local). */
export const API_METHODS = [
  'openLibrary', 'chooseLibrary', 'snapshot', 'updateItem', 'updateItems', 'setOrder', 'addFiles', 'addText', 'removeItems',
  'createCollection', 'updateCollection', 'deleteCollection', 'readPdf', 'getNotes', 'setNotes',
  'getHighlights', 'setHighlights', 'acceptProposal', 'rejectProposal', 'exportBibtex', 'reveal', 'chooseFiles'
] as const

export type ApiMethod = (typeof API_METHODS)[number]

/** "Vaswani", "Vaswani & Shazeer", "Vaswani et al." */
export function authorShort(authors: Person[]): string {
  if (!authors.length) return 'Anon.'
  if (authors.length === 1) return authors[0].family
  if (authors.length === 2) return `${authors[0].family} & ${authors[1].family}`
  return `${authors[0].family} et al.`
}
