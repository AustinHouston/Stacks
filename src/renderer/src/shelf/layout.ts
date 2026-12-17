// Where everything stands, in art pixels: rows (aisles) of bookcases on floors, a bookcase section per
// shelf that grows a plank when its books outgrow one (then another bookcase), and the New arrivals cart
// at the end of the first aisle. Pure: the same snapshot and width give the same layout.
import { Collection, Item, LibraryInfo, LibrarySnapshot } from '../../../shared/types'
import { fitText, fontText, GLYPH_H, textWidth } from './font'

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export interface BookBox extends Box {
  item: Item
  shelf: ShelfBox
  plank: PlankBox
  index: number // position along the shelf
}

export interface PlankBox {
  x0: number
  x1: number
  y: number // top surface: books stand on it
  books: BookBox[]
  case: CaseBox
}

export interface CaseBox extends Box {
  planks: PlankBox[]
  shelf: ShelfBox
}

export type ShelfKind = 'collection' | 'project' | 'unshelved'

export interface ShelfBox {
  kind: ShelfKind
  id: string | null // the collection's id; null for "Unshelved" and for a project library with no collection
  name: string
  row: string
  project?: LibraryInfo
  cases: CaseBox[]
  books: BookBox[]
  plaque: Box
  label: string // cleaned, fitted text for the plaque
}

export interface FlatBook extends Box {
  item: Item
}

export interface CartBox extends Box {
  books: FlatBook[]
  more: number // inbox items that don't fit on the cart
  count: number
  plaque: Box
  topTray: number // y of the top tray's surface
  lowTray: number
  floorY: number
}

export interface RowBox {
  name: string
  label: Box // the row's name on the wall
  y: number
}

export interface LineBox {
  top: number
  floorY: number
}

export interface Layout {
  W: number
  H: number
  compact: boolean
  dims: Dims
  rows: RowBox[]
  lines: LineBox[]
  shelves: ShelfBox[]
  cases: CaseBox[]
  planks: PlankBox[]
  books: BookBox[]
  cart: CartBox
  firstFloor: number
}

export interface Dims {
  inner: number // interior height between planks
  plank: number
  crown: number
  plinth: number
  side: number
  innerW: number
  planksPerCase: number
  plaqueH: number
  plaqueGap: number
  floor: number
  margin: number
  gap: number
  lineGap: number
  rowHead: number
  textK: number // font scale for plaques and row names
}

export const NORMAL: Dims = { inner: 64, plank: 3, crown: 4, plinth: 3, side: 3, innerW: 72, planksPerCase: 3, plaqueH: 9, plaqueGap: 3, floor: 6, margin: 10, gap: 10, lineGap: 12, rowHead: 13, textK: 1 }
export const COMPACT: Dims = { inner: 22, plank: 2, crown: 3, plinth: 2, side: 2, innerW: 60, planksPerCase: 3, plaqueH: 26, plaqueGap: 3, floor: 4, margin: 8, gap: 8, lineGap: 10, rowHead: 18, textK: 2 }

/** Spine height by kind of work: articles short, conference papers and preprints a little taller,
 *  books tall, theses tallest. */
export function bookHeight(item: Item, compact: boolean): number {
  const h: Record<Item['type'], number> = { misc: 46, article: 48, inproceedings: 50, preprint: 50, incollection: 52, report: 52, book: 58, thesis: 62 }
  return compact ? Math.round(h[item.type] / 3) : h[item.type]
}

/** Spine thickness from the page count, clamped so the lettering always fits. */
export function bookThickness(item: Item, compact: boolean): number {
  const fallback: Record<Item['type'], number> = { misc: 8, article: 12, inproceedings: 12, preprint: 14, incollection: 30, report: 40, book: 300, thesis: 150 }
  const pages = item.pdf?.pages ?? fallback[item.type]
  if (compact) return pages >= 100 ? 3 : 2
  return Math.max(7, Math.min(12, 7 + Math.round(Math.log2(Math.max(1, pages) / 4))))
}

const collator = new Intl.Collator(undefined, { sensitivity: 'base' })
const byAuthor = (a: Item, b: Item): number =>
  collator.compare(a.authors[0]?.family ?? '', b.authors[0]?.family ?? '') || (a.year ?? 0) - (b.year ?? 0) || collator.compare(a.title, b.title)

const onCart = (i: Item): boolean => !!(i.inbox || i.proposedBy)

export const CART_W = 58

export function layout(snap: LibrarySnapshot | null, width: number, compact: boolean): Layout {
  const d = compact ? COMPACT : NORMAL
  const caseW = d.innerW + 2 * d.side
  const W = Math.max(width, caseW + 2 * d.margin, CART_W + 2 * d.margin)
  const items = snap?.items ?? []
  const collections = snap?.collections ?? []
  const projects = snap?.projects ?? []

  // ---------- Shelves, grouped into rows ----------
  const known = new Set(collections.map((c) => c.id))
  const shelved = items.filter((i) => !onCart(i))
  const inShelf = new Map<string, Item[]>()
  for (const c of collections) inShelf.set(c.id, [])
  const unshelved: Item[] = []
  for (const it of shelved) {
    const ids = it.collections.filter((id) => known.has(id))
    if (!ids.length) unshelved.push(it)
    for (const id of ids) inShelf.get(id)!.push(it)
  }

  const rowNames: string[] = []
  const rowOf = (c: Collection): string => c.row?.trim() || 'Collections'
  for (const c of collections) if (!rowNames.includes(rowOf(c))) rowNames.push(rowOf(c))
  const matchedProjects = new Set<string>()
  const projectRowNeeded = projects.length > 0
  if (projectRowNeeded && !rowNames.includes('Projects')) rowNames.unshift('Projects')
  rowNames.sort((a, b) => (a === 'Projects' ? -1 : b === 'Projects' ? 1 : 0))
  if (!rowNames.length) rowNames.push('Collections')

  interface ShelfSpec {
    kind: ShelfKind
    id: string | null
    name: string
    row: string
    project?: LibraryInfo
    items: Item[]
  }
  const specs: ShelfSpec[] = []
  for (const row of rowNames) {
    for (const c of collections) {
      if (rowOf(c) !== row) continue
      const project = row === 'Projects' ? projects.find((p) => p.name === c.name) : undefined
      if (project) matchedProjects.add(project.root)
      specs.push({ kind: project ? 'project' : 'collection', id: c.id, name: c.name, row, project, items: inShelf.get(c.id)!.sort(byAuthor) })
    }
    if (row === 'Projects')
      for (const p of projects) if (!matchedProjects.has(p.root)) specs.push({ kind: 'project', id: null, name: p.name, row, project: p, items: [] })
  }
  if (unshelved.length) specs.push({ kind: 'unshelved', id: null, name: 'Unshelved', row: rowNames[rowNames.length - 1], items: unshelved.sort(byAuthor) })

  // ---------- Bookcases for each shelf (positions relative to the case, fixed up when placed) ----------
  const shelves: ShelfBox[] = []
  const caseH = (planks: number): number => d.crown + planks * (d.inner + d.plank) + d.plinth
  for (const s of specs) {
    const shelf: ShelfBox = { kind: s.kind, id: s.id, name: s.name, row: s.row, project: s.project, cases: [], books: [], plaque: { x: 0, y: 0, w: 0, h: 0 }, label: '' }
    let cur: CaseBox | null = null
    let plank: PlankBox | null = null
    let px = 0
    const newCase = (): CaseBox => {
      const c: CaseBox = { x: 0, y: 0, w: caseW, h: 0, planks: [], shelf }
      shelf.cases.push(c)
      return c
    }
    const newPlank = (): PlankBox => {
      if (!cur || cur.planks.length >= d.planksPerCase) cur = newCase()
      const p: PlankBox = { x0: 0, x1: d.innerW, y: 0, books: [], case: cur }
      cur.planks.push(p)
      px = 0
      return p
    }
    plank = newPlank()
    for (const it of s.items) {
      const w = bookThickness(it, compact)
      // Leave room for a bookend on a plank that isn't full.
      if (px + w > d.innerW) plank = newPlank()
      const b: BookBox = { x: px, y: 0, w, h: bookHeight(it, compact), item: it, shelf, plank, index: shelf.books.length }
      plank.books.push(b)
      shelf.books.push(b)
      px += w
    }
    for (const c of shelf.cases) c.h = caseH(c.planks.length)
    shelves.push(shelf)
  }

  // ---------- Flow rows and lines ----------
  const rows: RowBox[] = []
  const lines: LineBox[] = []
  const cases: CaseBox[] = []
  const planks: PlankBox[] = []
  const books: BookBox[] = []
  const plaqueSpace = d.plaqueH + d.plaqueGap
  const cartH = 54
  let y = d.margin
  let cart: CartBox | null = null

  type Piece = { kind: 'case'; c: CaseBox; joined: boolean } | { kind: 'cart' }
  rowNames.forEach((row, ri) => {
    const label = fontText(row)
    rows.push({ name: row, label: { x: d.margin, y: y + 2, w: textWidth(label) * d.textK, h: GLYPH_H * d.textK }, y })
    y += d.rowHead
    const pieces: Piece[] = []
    for (const s of shelves.filter((s) => s.row === row)) s.cases.forEach((c, i) => pieces.push({ kind: 'case', c, joined: i > 0 }))
    if (ri === 0) pieces.push({ kind: 'cart' })
    if (!pieces.length) return

    let i = 0
    while (i < pieces.length) {
      // Fill one line.
      const line: { p: Piece; x: number }[] = []
      let x = d.margin
      while (i < pieces.length) {
        const p = pieces[i]
        const w = p.kind === 'case' ? p.c.w : CART_W
        const gap = line.length === 0 ? 0 : p.kind === 'case' && p.joined ? -d.side : d.gap
        if (line.length && x + gap + w > W - d.margin) break
        x += gap
        line.push({ p, x })
        x += w
        i++
      }
      const tallest = Math.max(...line.map(({ p }) => (p.kind === 'case' ? p.c.h : cartH)))
      const top = y
      const floorY = top + plaqueSpace + tallest
      lines.push({ top, floorY })
      for (const { p, x } of line) {
        if (p.kind === 'cart') {
          cart = buildCart(items.filter(onCart), x, floorY, d, compact)
          continue
        }
        const c = p.c
        c.x = x
        c.y = floorY - c.h
        cases.push(c)
        c.planks.forEach((pl, j) => {
          const dx = x + d.side
          pl.x0 = dx
          pl.x1 = dx + d.innerW
          pl.y = c.y + d.crown + j * (d.inner + d.plank) + d.inner
          planks.push(pl)
          for (const b of pl.books) {
            b.x += dx
            b.y = pl.y - b.h
            books.push(b)
          }
        })
      }
      y = floorY + d.floor + d.lineGap
    }
  })

  // Plaques: centred over the shelf's bookcases on its first line.
  for (const s of shelves) {
    const c = s.cases[0]
    if (!c) continue
    const run = s.cases.filter((x) => x.y + x.h === c.y + c.h && x.x >= c.x)
    const span = run[run.length - 1].x + run[run.length - 1].w - c.x
    const max = Math.min(span, compact ? 140 : 120) - 6
    const signW = s.project && !compact ? signWidth(s.project) + 3 : 0
    s.label = fitText(fontText(s.name), Math.floor((max - 4 - signW) / d.textK))
    const count = compact ? textWidth(String(s.books.length)) : 0
    const w = Math.max(textWidth(s.label), count) * d.textK + 6 + signW
    s.plaque = { x: c.x + Math.floor((span - w) / 2), y: c.y - d.plaqueGap - d.plaqueH, w, h: d.plaqueH }
  }

  const cartBox: CartBox = cart ?? buildCart([], d.margin, d.margin + plaqueSpace + cartH, d, compact)
  const H = Math.max(y + d.margin, cartBox.floorY + d.floor + d.margin)
  const cartLine = lines.find((l) => l.floorY === cartBox.floorY)
  return { W, H, compact, dims: d, rows, lines, shelves, cases, planks, books, cart: cartBox, firstFloor: cartLine?.floorY ?? lines[0]?.floorY ?? cartBox.floorY }
}

// ---------- The cart ----------
const PILES_TOP = 2
const PER_PILE_TOP = 6
const PILES_LOW = 2
const PER_PILE_LOW = 2

function buildCart(inbox: Item[], x: number, floorY: number, d: Dims, compact: boolean): CartBox {
  const sorted = [...inbox].sort((a, b) => a.added.localeCompare(b.added))
  const lowTray = floorY - 7
  const topTray = floorY - 24
  const bh = compact ? 3 : 5
  const books: FlatBook[] = []
  const pileX = [x + 4, x + 4 + 25]
  let n = 0
  const put = (tray: number, piles: number, per: number): void => {
    for (let p = 0; p < piles; p++)
      for (let k = 0; k < per && n < sorted.length; k++, n++) {
        const it = sorted[n]
        const w = Math.max(14, Math.min(22, Math.round(bookHeight(it, false) / 2.5)))
        // Piles are a little untidy: each book sits a pixel or two off the one below.
        const jig = ((n * 7) % 3) - 1
        books.push({ item: it, x: pileX[p] + jig + (22 - w) / 2, y: tray - (k + 1) * bh, w, h: bh })
      }
  }
  put(topTray, PILES_TOP, PER_PILE_TOP)
  put(lowTray, PILES_LOW, PER_PILE_LOW)
  for (const b of books) b.x = Math.round(b.x)
  const h = 54
  const label = fontText('New arrivals')
  const pw = textWidth(label) * d.textK + 6
  const ph = GLYPH_H * d.textK + 4
  return {
    x, y: floorY - h, w: CART_W, h, books, more: sorted.length - n, count: sorted.length,
    plaque: { x, y: floorY - h - d.plaqueGap - ph, w: pw, h: ph },
    topTray, lowTray, floorY
  }
}

// ---------- Shelf signs ----------
export interface SignParts {
  icon: 'local' | 'git' | 'cloud'
  synced: boolean
  dirty: boolean
  ahead: number
  behind: number
}

export function signParts(p: LibraryInfo): SignParts {
  const s = p.sign
  const ahead = s.ahead ?? 0
  const behind = s.behind ?? 0
  return {
    icon: s.kind === 'local' ? 'local' : s.kind === 'cloud' ? 'cloud' : 'git',
    synced: s.kind === 'git-remote' && !s.dirty && !ahead && !behind,
    dirty: (s.kind === 'git-local' || s.kind === 'git-remote') && !!s.dirty,
    ahead: s.kind === 'git-remote' ? ahead : 0,
    behind: s.kind === 'git-remote' ? behind : 0
  }
}

/** Width in pixels of a sign drawn by draw.ts's drawSign. */
export function signWidth(p: LibraryInfo): number {
  const s = signParts(p)
  let w = s.icon === 'cloud' ? 7 : 5
  if (s.synced) w += 4
  if (s.dirty) w += 5
  if (s.ahead) w += 1 + textWidth('^' + Math.min(99, s.ahead))
  if (s.behind) w += 1 + textWidth('_' + Math.min(99, s.behind))
  return w
}

export function signText(p: LibraryInfo): string {
  const s = p.sign
  const parts: string[] = []
  if (s.kind === 'local') parts.push('Local folder')
  else if (s.kind === 'git-local') parts.push('Git, no remote')
  else if (s.kind === 'git-remote') parts.push('Git with a remote')
  else parts.push(s.cloud ? `In ${s.cloud}` : 'In a cloud folder')
  if (s.dirty) parts.push('uncommitted changes')
  if (s.ahead) parts.push(`${s.ahead} to push`)
  if (s.behind) parts.push(`${s.behind} to pull`)
  if (s.kind === 'git-remote' && !s.dirty && !s.ahead && !s.behind) parts.push('in sync')
  return parts.join(', ')
}
