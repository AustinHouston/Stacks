// Drawing the Shelf view in art pixels through a Paint function: the room, bookcases, books with their
// lettering and marks, plaques and signs, and the New arrivals cart. Everything is whole-pixel rectangles.
import { Item, LibraryInfo } from '../../../shared/types'
import { Paint } from '../contracts'
import { drawText, drawTextDown, fitText, fontText, GLYPH_H, textWidth } from './font'
import { BookBox, CaseBox, CartBox, Dims, FlatBook, Layout, ShelfBox, signParts } from './layout'
import { ShelfPalette, spineTones } from './palette'
import { Bitmap } from './bitmap'

export interface SceneState {
  selected: Set<string>
  dimmed: (item: Item) => boolean // misses the search
  hidden: Set<string> // books being animated onto the cart (drawn over the scene instead)
}

// ---------- Room ----------
function room(paint: Paint, L: Layout, C: ShelfPalette): void {
  const d = L.dims
  paint(0, 0, L.W, L.H, C.bg)
  for (const line of L.lines) {
    // Wainscoting behind the bookcases, a rail, then floorboards.
    const wain = d.inner > 30 ? 34 : 14
    paint(0, line.floorY - wain, L.W, wain, C.wainscot)
    paint(0, line.floorY - wain - 2, L.W, 1, C.rail)
    paint(0, line.floorY - wain - 1, L.W, 1, C.shadow)
    paint(0, line.floorY, L.W, 1, C.floorTop)
    paint(0, line.floorY + 1, L.W, d.floor - 2, C.floor)
    paint(0, line.floorY + d.floor - 1, L.W, 1, C.floorDark)
    // Board seams, staggered.
    for (let r = 0; r < d.floor - 2; r += 2) {
      const off = ((line.floorY + r) * 7) % 24
      for (let x = off; x < L.W; x += 24) paint(x, line.floorY + 1 + r, 1, Math.min(2, d.floor - 2 - r), C.floorDark)
    }
  }
  for (const r of L.rows) drawText(paint, fontText(r.name), r.label.x, r.label.y, C.muted, d.textK)
}

// ---------- Bookcases ----------
function bookcase(paint: Paint, c: CaseBox, d: Dims, C: ShelfPalette): void {
  const { x, y, w, h } = c
  const bottom = y + h
  paint(x + d.side, y + d.crown, w - 2 * d.side, h - d.crown - d.plinth, C.back)
  // A soft shadow under the crown and under each plank.
  paint(x + d.side, y + d.crown, w - 2 * d.side, 1, darker(C))
  for (const p of c.planks) paint(x + d.side, p.y + d.plank, w - 2 * d.side, 1, darker(C))
  // Sides.
  const side = (sx: number, cols: string[]): void => cols.forEach((col, i) => paint(sx + i, y, 1, h, col))
  if (d.side >= 3) {
    side(x, [C.woodTop, C.wood, C.woodDark])
    side(x + w - 3, [C.wood, C.wood, C.woodDark])
  } else {
    side(x, [C.woodTop, C.woodDark])
    side(x + w - 2, [C.wood, C.woodDark])
  }
  // Crown, overhanging a pixel each side.
  paint(x - 1, y, w + 2, 1, C.woodTop)
  paint(x - 1, y + 1, w + 2, d.crown - 2, C.wood)
  paint(x, y + d.crown - 1, w, 1, C.woodDark)
  // Planks.
  for (const p of c.planks) {
    paint(p.x0, p.y, p.x1 - p.x0, 1, C.woodTop)
    if (d.plank > 2) paint(p.x0, p.y + 1, p.x1 - p.x0, d.plank - 2, C.wood)
    paint(p.x0, p.y + d.plank - 1, p.x1 - p.x0, 1, C.woodDark)
  }
  // Plinth.
  paint(x, bottom - d.plinth, w, 1, C.wood)
  paint(x, bottom - d.plinth + 1, w, d.plinth - 1, C.woodDark)
}

let darkCache: [ShelfPalette | null, string] = [null, '']
function darker(C: ShelfPalette): string {
  if (darkCache[0] !== C) {
    const v = C.back.slice(1).match(/../g)!.map((h) => Math.round(parseInt(h, 16) * 0.72))
    darkCache = [C, '#' + v.map((n) => n.toString(16).padStart(2, '0')).join('')]
  }
  return darkCache[1]
}

/** The name on a spine: the first author's family name, or the title's first word when there are no authors. */
export function spineName(item: Item): string {
  const fam = item.authors[0]?.family?.trim()
  if (fam) return fontText(fam)
  return fontText(item.title.split(/\s+/)[0] ?? '') || 'ANON'
}

export interface SpineOpts {
  labels: boolean
  compact: boolean
  lift: number
}

/** One book standing on a plank, top-left at (b.x, b.y - lift). */
export function drawSpine(paint: Paint, b: { x: number; y: number; w: number; h: number; item: Item }, C: ShelfPalette, o: SpineOpts): void {
  const it = b.item
  const x = b.x
  const y = b.y - o.lift
  const { w, h } = b
  const dusty = !it.opened
  const t = spineTones(it, dusty)
  if (o.compact) {
    paint(x, y, w, h, it.pdf ? t.cloth : t.dark)
    if (it.starred) paint(x, y + 2, w, 1, C.gold)
    if (it.retracted) paint(x, y + Math.floor(h / 2) - 1, w, 3, C.red)
    if (it.read === 'reading') paint(x, y - 2, 1, 3, C.ribbon)
    return
  }
  const hollow = !it.pdf
  if (hollow) {
    paint(x, y, w, h, C.backLight)
    paint(x, y, w, 1, t.light)
    paint(x, y + h - 1, w, 1, t.light)
    paint(x, y, 1, h, t.light)
    paint(x + w - 1, y, 1, h, t.light)
  } else {
    paint(x, y, w, h, t.cloth)
    paint(x, y, 1, h, t.light)
    paint(x + w - 1, y, 1, h, t.dark)
    paint(x, y, w, 1, dusty ? '#cbc5ba' : t.light) // dust settles on the tops of books never opened
    if (dusty) paint(x + 1 + ((it.key.length * 3) % Math.max(1, w - 3)), y + 1, 1, 1, '#b8b2a7')
    paint(x + 1, y + h - 2, w - 2, 1, t.band)
  }
  let nameTop = y + 4
  if (it.starred) {
    paint(x + 1, y + 2, w - 2, 1, C.goldLight)
    paint(x + 1, y + 3, w - 2, 1, C.gold)
    paint(x + 1, y + 4, w - 2, 1, C.goldDark)
    nameTop = y + 7
  } else if (!hollow) paint(x + 1, y + 2, w - 2, 1, t.band)
  if (o.labels) {
    const ink = hollow ? t.light : t.ink
    const lx = x + Math.floor((w - GLYPH_H) / 2)
    const year = it.year ? String(it.year) : ''
    const yw = textWidth(year)
    const yearTop = y + h - 3 - yw
    const room = (year ? yearTop - 2 : y + h - 3) - nameTop
    const name = fitText(spineName(it), room)
    drawTextDown(paint, name, lx, nameTop, ink)
    if (year) drawTextDown(paint, year, lx, yearTop, ink)
  }
  if (it.retracted) {
    // A red stamp across the middle of the spine.
    const sy = y + Math.floor(h / 2) - 4
    paint(x + 1, sy, w - 2, 8, C.red)
    const lx = x + Math.floor((w - 5) / 2)
    for (let k = 0; k < 5; k++) {
      paint(lx + k, sy + 1 + k + (k > 1 ? 1 : 0), 1, 1, C.tag)
      paint(lx + 4 - k, sy + 1 + k + (k > 1 ? 1 : 0), 1, 1, C.tag)
    }
  }
  if (it.read === 'reading') {
    // A ribbon bookmark sticking out of the top, cut on the slant.
    paint(x + 1, y - 3, 1, 6, C.ribbon)
    paint(x + 2, y - 4, 1, 7, C.ribbonDark)
  }
  if (it.type === 'preprint' && it.publishedVersion) {
    // A paper tag poking out of the top: "this preprint has a published version".
    const tx = x + w - 7
    const ty = y - 13
    paint(tx, ty, 7, 13, C.paperDark)
    paint(tx + 1, ty + 1, 5, 11, C.tag)
    drawTextDown(paint, 'PRE', tx + 1, ty + 1, C.ink)
  }
}

function bookend(paint: Paint, x: number, plankY: number, C: ShelfPalette): void {
  paint(x, plankY - 13, 2, 13, C.metal)
  paint(x + 1, plankY - 13, 1, 13, C.metalDark)
  paint(x, plankY - 1, 5, 1, C.metalDark)
}

// ---------- Plaques and signs ----------
const LOCAL = ['#####', '#...#', '#.#.#', '#...#', '#####']
const GIT = ['#..##', '#..##', '#.#..', '##...', '#....']
const CLOUD = ['..##...', '.####..', '######.', '#######', '.#####.']
const DOT = ['###', '###', '###']
const PENCIL = ['..##', '.##.', '##..', '#...']

function sprite(paint: Paint, rows: string[], x: number, y: number, color: string): void {
  rows.forEach((r, dy) => [...r].forEach((c, dx) => c === '#' && paint(x + dx, y + dy, 1, 1, color)))
}

/** A project library's sign: where its files live. Returns its width. */
export function drawSign(paint: Paint, p: LibraryInfo, x: number, y: number, C: ShelfPalette): number {
  const s = signParts(p)
  const x0 = x
  if (s.icon === 'local') sprite(paint, LOCAL, x, y, C.ink), (x += 5)
  else if (s.icon === 'git') sprite(paint, GIT, x, y, C.ink), (x += 5)
  else sprite(paint, CLOUD, x, y, '#5d8fb8'), (x += 7)
  if (s.synced) sprite(paint, DOT, x + 1, y + 1, C.green), (x += 4)
  if (s.dirty) sprite(paint, PENCIL, x + 1, y + 1, C.amber), (x += 5)
  if (s.ahead) {
    const t = '^' + Math.min(99, s.ahead)
    drawText(paint, t, x + 1, y, C.red)
    x += 1 + textWidth(t)
  }
  if (s.behind) {
    const t = '_' + Math.min(99, s.behind)
    drawText(paint, t, x + 1, y, '#3d6fa0')
    x += 1 + textWidth(t)
  }
  return x - x0
}

function plaque(paint: Paint, s: ShelfBox, L: Layout, C: ShelfPalette): void {
  const { x, y, w, h } = s.plaque
  if (!w) return
  const k = L.dims.textK
  paint(x, y, w, h, C.paperDark)
  paint(x + 1, y + 1, w - 2, h - 2, C.paper)
  paint(x + 1, y + h - 2, w - 2, 1, mixHex(C.paper, C.paperDark))
  if (L.compact) {
    const n = String(s.books.length)
    drawText(paint, s.label, x + Math.floor((w - textWidth(s.label) * k) / 2), y + 3, C.ink, k)
    drawText(paint, n, x + Math.floor((w - textWidth(n) * k) / 2), y + 3 + GLYPH_H * k + 2, C.ink, k)
    return
  }
  let tx = x + 3
  if (s.project) tx += drawSign(paint, s.project, tx, y + 2, C) + 3
  drawText(paint, s.label, tx, y + 2, C.ink, k)
}

const mixCache = new Map<string, string>()
function mixHex(a: string, b: string): string {
  const key = a + b
  let v = mixCache.get(key)
  if (!v) {
    const pa = a.slice(1).match(/../g)!.map((h) => parseInt(h, 16))
    const pb = b.slice(1).match(/../g)!.map((h) => parseInt(h, 16))
    v = '#' + pa.map((n, i) => Math.round((n + pb[i]) / 2).toString(16).padStart(2, '0')).join('')
    mixCache.set(key, v)
  }
  return v
}

// ---------- The cart ----------
export function drawFlatBook(paint: Paint, b: FlatBook, C: ShelfPalette, compact: boolean, dx = 0, dy = 0): void {
  const it = b.item
  const t = spineTones(it, false)
  const x = b.x + dx
  const y = b.y + dy
  const { w, h } = b
  if (compact) {
    paint(x, y, w, h, t.cloth)
    paint(x, y + h - 1, w, 1, t.dark)
    return
  }
  paint(x, y, w, h, t.cloth)
  paint(x, y, w, 1, t.light)
  paint(x, y + h - 1, w, 1, t.dark)
  paint(x + 2, y + 1, 1, h - 2, t.band)
  paint(x + w - 3, y + 1, 1, h - 2, t.band)
  if (it.proposedBy) {
    // A little robot sticker: an agent proposed this one.
    const rx = x + Math.floor(w / 2) - 2
    paint(rx + 2, y - 1, 1, 1, C.robotEye)
    paint(rx, y + 1, 5, 3, C.robot)
    paint(rx + 1, y + 2, 1, 1, C.robotEye)
    paint(rx + 3, y + 2, 1, 1, C.robotEye)
    paint(rx + 2, y, 1, 1, C.robot)
  }
}

function cart(paint: Paint, k: CartBox, L: Layout, C: ShelfPalette, hidden: Set<string>, dimmed: (i: Item) => boolean, dimPaint: Paint): void {
  const { x, w, topTray, lowTray, floorY } = k
  // Handle, posts, trays, wheels.
  paint(x + w - 3, topTray - 20, 2, 20, C.metalDark)
  paint(x + w - 9, topTray - 20, 7, 2, C.metal)
  paint(x + w - 9, topTray - 19, 7, 1, C.metalDark)
  paint(x + 1, topTray, 2, lowTray - topTray, C.woodDark)
  paint(x + w - 5, topTray, 2, lowTray - topTray, C.woodDark)
  for (const ty of [topTray, lowTray]) {
    paint(x, ty, w - 2, 1, C.woodTop)
    paint(x, ty + 1, w - 2, 2, C.wood)
    paint(x, ty + 3, w - 2, 1, C.woodDark)
  }
  paint(x, topTray - 3, 2, 3, C.wood)
  for (const wx of [x + 3, x + w - 10]) {
    paint(wx + 1, floorY - 4, 3, 1, C.metalDark)
    paint(wx, floorY - 3, 5, 2, C.metalDark)
    paint(wx + 1, floorY - 1, 3, 1, C.metalDark)
    paint(wx + 2, floorY - 3, 1, 1, C.metal)
  }
  for (const b of k.books) if (!hidden.has(b.item.key)) drawFlatBook(dimmed(b.item) ? dimPaint : paint, b, C, L.compact)
  if (k.more > 0) {
    const t = '+' + Math.min(999, k.more)
    const tw = textWidth(t) + 4
    paint(x + w - 6 - tw, lowTray - 8, tw, 8, C.paperDark)
    paint(x + w - 5 - tw, lowTray - 7, tw - 2, 6, C.tag)
    drawText(paint, t, x + w - 3 - tw, lowTray - 7, C.ink)
  }
  // The cart's plaque, on a pole from the left post.
  const p = k.plaque
  paint(x + 1, p.y + p.h, 1, topTray - p.y - p.h, C.metalDark)
  paint(p.x, p.y, p.w, p.h, C.paperDark)
  paint(p.x + 1, p.y + 1, p.w - 2, p.h - 2, C.paper)
  drawText(paint, fontText('New arrivals'), p.x + 3, p.y + 2, C.ink, L.dims.textK)
}

// ---------- The whole scene ----------
export function drawScene(bm: Bitmap, L: Layout, C: ShelfPalette, s: SceneState): void {
  const paint = bm.paint
  bm.setDim(C.back, 0.62)
  room(paint, L, C)
  const o: SpineOpts = { labels: !L.compact, compact: L.compact, lift: 0 }
  const sel: SpineOpts = { ...o, lift: L.compact ? 1 : 2 }
  for (const c of L.cases) {
    bookcase(paint, c, L.dims, C)
    for (const p of c.planks) {
      let lifted: BookBox[] | null = null
      for (const b of p.books) {
        if (s.selected.has(b.item.key)) (lifted ??= []).push(b)
        else drawSpine(s.dimmed(b.item) ? bm.paintDim : paint, b, C, o)
      }
      const last = p.books[p.books.length - 1]
      if (!L.compact && last && last.x + last.w + 4 <= p.x1) bookend(paint, last.x + last.w, p.y, C)
      for (const b of lifted ?? []) {
        drawSpine(s.dimmed(b.item) ? bm.paintDim : paint, b, C, sel)
        outline(paint, b.x, b.y - sel.lift, b.w, b.h, C.accent)
      }
    }
  }
  for (const sh of L.shelves) plaque(paint, sh, L, C)
  cart(paint, L.cart, L, C, s.hidden, s.dimmed, bm.paintDim)
  for (const b of L.cart.books) if (s.selected.has(b.item.key) && !s.hidden.has(b.item.key)) outline(paint, b.x, b.y, b.w, b.h, C.accent)
}

export function outline(paint: Paint, x: number, y: number, w: number, h: number, color: string): void {
  paint(x - 1, y - 1, w + 2, 1, color)
  paint(x - 1, y + h, w + 2, 1, color)
  paint(x - 1, y, 1, h, color)
  paint(x + w, y, 1, h, color)
}
