// One collection's room: a cozy, lamp-lit room with bookcases along the wall holding its books in hand
// order, a door back to the hall on the left, a plaque with the name (and a project's git sign), and a
// reading nook with an armchair, a lamp and a window at the far end. The same decor in every room.
import { BookBox, bookHeight, bookWidth, drawSpine, spineTexts } from './books'
import { Bitmap } from './bitmap'
import { bookcase, bookend, brassCard, CASE, caseHeight, plank, signPlate, signPlateWidth } from './furniture'
import { BLACK, gradient, NIGHT, pool } from './light'
import { plural, StackSpec } from './order'
import { rgb, ShelfPalette } from './palette'
import * as P from './props'
import { DECOR_SIZE } from './props'
import { Box, DrawState, outline, seed } from './scene'
import { TextItem } from './text'

export const LIFT = 5 // a selected book slides up out of the row

export interface PlankBox {
  x0: number
  x1: number
  y: number // top surface: books stand on it
  books: RoomBook[]
  first: number // index (in the room's order) of the first book that would stand here
}

export interface RoomBook extends BookBox {
  index: number
  plank: PlankBox
}

export interface CaseBox extends Box {
  planks: PlankBox[]
}

export interface Room {
  kind: 'room'
  W: number
  H: number
  floorLine: number
  floorY: number
  spec: StackSpec
  caseTop: number
  rows: number
  cases: CaseBox[]
  planks: PlankBox[]
  books: RoomBook[]
  door: Box
  plaque: Box
  windows: Box[]
  paintings: { box: Box; variant: number }[]
  clock: Box | null
  sideTable: Box
  shelfPlant: Box | null // a little pot plant on a shelf with room to spare
  lamp: Box
  chair: Box
  plant: Box
  rug: Box
}

const RUN = 4 // bookcases side by side before a window bay
const BAY = 60
const CAP = CASE.innerW - 3 // usable width of a full-size plank

/** How many planks the books need, packed tight. */
function planksNeeded(widths: number[]): number {
  let n = widths.length ? 1 : 0
  let used = 0
  for (const w of widths) {
    if (used + w > CAP && used > 0) (n += 1), (used = 0)
    used += w
  }
  return n
}

export function layoutRoom(spec: StackSpec, viewW: number, H: number): Room {
  const floorLine = H - 44
  const floorY = floorLine + 2 // the raccoon's floor; it comes in at the door's foot
  const maxRows = Math.max(2, Math.min(5, Math.floor((floorLine - 40 - CASE.crown - CASE.plinth) / (CASE.inner + CASE.plank))))
  const widths = spec.items.map(bookWidth)
  const need = planksNeeded(widths)
  // A small collection gets a shorter bookcase rather than empty shelves; a big one, full-height runs.
  const rows = need <= maxRows ? Math.max(2, Math.min(maxRows, Math.max(need, Math.ceil(spec.items.length / 4)))) : maxRows
  const nCases = Math.max(1, Math.ceil(need / rows))
  // One bookcase for a few books is made narrower, so they don't stand lost in it.
  const total = widths.reduce((a, w) => a + w, 0)
  const innerW = nCases === 1 ? Math.max(64, Math.min(CASE.innerW, Math.ceil((total / rows) * 1.25) + 30)) : CASE.innerW
  const caseW = innerW + 2 * CASE.side
  const cap = innerW - 3
  const caseH = caseHeight(rows)
  const caseTop = floorLine - caseH
  const fullTop = floorLine - caseHeight(maxRows)
  const v = seed(String(spec.id ?? spec.name))

  // ---------- Left to right, from x = 0; centred afterwards if the room is narrower than the window ----------
  const plaqueW = Math.max(100, spec.project ? signPlateWidth(spec.project) + 16 : 0)
  const plaqueH = spec.project ? 54 : 40
  const entryW = Math.max(P.SIZE.door.w + 8 + P.SIZE.plant.w, plaqueW)
  const door: Box = { x: 14, y: floorY - P.SIZE.door.h, ...P.SIZE.door }
  const plant: Box = { x: door.x + door.w + 8, y: floorLine - P.SIZE.plant.h + 3, ...P.SIZE.plant }
  const plaque: Box = { x: 14 + Math.floor((entryW - plaqueW) / 2), y: door.y - plaqueH - 14, w: plaqueW, h: plaqueH }
  let x = 14 + entryW + 22

  // ---------- Bookcases ----------
  const cases: CaseBox[] = []
  const planks: PlankBox[] = []
  const windows: Box[] = []
  const newCase = (): void => {
    if (cases.length && cases.length % RUN === 0) {
      windows.push({ x: x + Math.floor((BAY - P.SIZE.window.w) / 2), y: fullTop + 34, ...P.SIZE.window })
      x += BAY
    }
    const c: CaseBox = { x, y: caseTop, w: caseW, h: caseH, planks: [] }
    x += caseW
    cases.push(c)
    for (let r = 0; r < rows; r++) {
      const p: PlankBox = { x0: c.x + CASE.side, x1: c.x + caseW - CASE.side, y: caseTop + CASE.crown + r * (CASE.inner + CASE.plank) + CASE.inner, books: [], first: 0 }
      c.planks.push(p)
      planks.push(p)
    }
  }
  for (let k = 0; k < nCases; k++) newCase()

  // Books flow in order, spread evenly over the planks so none stands empty.
  const books: RoomBook[] = []
  const per = total / Math.max(1, planks.length)
  let pi = 0
  let used = 0
  let cum = 0
  spec.items.forEach((it, index) => {
    const w = widths[index]
    let pl = planks[pi]
    const full = used + w > cap
    const ahead = cum + w / 2 > per * (pi + 1) && pi < planks.length - 1
    if (pl.books.length && (full || ahead)) {
      pi += 1
      if (pi >= planks.length) newCase()
      pl = planks[pi]
      pl.first = index
      used = 0
    }
    const h = bookHeight(it)
    const b: RoomBook = { x: pl.x0 + 2 + used, y: pl.y - h, w, h, item: it, index, plank: pl }
    pl.books.push(b)
    books.push(b)
    used += w
    cum += w
  })
  for (let i = pi + 1; i < planks.length; i++) planks[i].first = books.length
  const casesEnd = x

  // A pot plant on the plank with the most room, in a one-bookcase room.
  let shelfPlant: Box | null = null
  if (cases.length === 1) {
    let best: PlankBox | null = null
    let free = 0
    for (const p of planks) {
      const end = p.books.length ? p.books[p.books.length - 1].x + p.books[p.books.length - 1].w : p.x0
      if (p.x1 - end > free) (free = p.x1 - end), (best = p)
    }
    if (best && free >= 30) shelfPlant = { x: best.x1 - 22, y: best.y - 24, w: 18, h: 24 }
  }

  // ---------- The reading nook, close beside the bookcases ----------
  x += 22
  const sideTable: Box = { x, y: floorLine - DECOR_SIZE.sideTable.h + 3, ...DECOR_SIZE.sideTable }
  const chair: Box = { x: sideTable.x + sideTable.w + 4, y: floorLine - P.SIZE.armchair.h + 6, ...P.SIZE.armchair }
  const lamp: Box = { x: chair.x + chair.w + 6, y: floorLine - P.SIZE.lamp.h + 4, ...P.SIZE.lamp }
  // A tall window over the armchair.
  const winH = Math.max(P.SIZE.window.h, Math.min(110, chair.y - 30 - (fullTop + 16)))
  const nookWindow: Box = { x: chair.x + Math.floor((chair.w - P.SIZE.window.w) / 2), y: chair.y - 30 - winH, w: P.SIZE.window.w, h: winH }
  windows.push(nookWindow)
  const clock: Box = { x: sideTable.x + 3, y: Math.max(nookWindow.y + 10, sideTable.y - 70), ...DECOR_SIZE.clock }
  x = lamp.x + lamp.w + P.LAMP_SPILL.side + 6
  const contentW = x

  // Paintings: above a short bookcase, and on whatever wall the window leaves over.
  const paintings: Room['paintings'] = []
  const artY = Math.max(fullTop + 24, floorLine - 196)
  if (cases.length === 1 && caseTop - P.SIZE.painting.h - 14 >= 26) {
    const c = cases[0]
    paintings.push({ box: { x: c.x + Math.floor((c.w - P.SIZE.painting.w) / 2), y: Math.max(26, Math.min(artY, caseTop - P.SIZE.painting.h - 14)), ...P.SIZE.painting }, variant: v })
  }
  let W = contentW
  let dx = 0
  if (contentW < viewW) {
    W = viewW
    // Some of the spare wall goes between the bookcases and the nook (with a painting), the rest to the sides.
    const spare = viewW - contentW
    const inner = Math.min(spare, P.SIZE.painting.w + 36)
    if (inner >= P.SIZE.painting.w + 24) {
      const gx = casesEnd + Math.floor((22 + inner - P.SIZE.painting.w) / 2)
      paintings.push({ box: { x: gx, y: artY + 10, ...P.SIZE.painting }, variant: v + 1 })
      for (const b of [sideTable, chair, lamp, nookWindow, clock]) b.x += inner
    }
    const side = Math.floor((spare - (inner >= P.SIZE.painting.w + 24 ? inner : 0)) / 2)
    dx = side
    // Wide margins get a painting on the left and a window on the right, so the room runs on.
    if (side >= P.SIZE.painting.w + 16) {
      paintings.push({ box: { x: -side + Math.floor((side - P.SIZE.painting.w) / 2), y: artY + 10, ...P.SIZE.painting }, variant: v + 2 })
      windows.push({ x: W - side - dx + Math.floor((side - P.SIZE.window.w) / 2) - (inner >= P.SIZE.painting.w + 24 ? 0 : 0), y: nookWindow.y, ...P.SIZE.window })
    }
  }
  // Shift everything right by dx (the centring).
  const shift = (b: { x: number }): void => void (b.x += dx)
  for (const b of [door, plant, plaque, sideTable, chair, lamp, clock, ...windows, ...paintings.map((p) => p.box), ...cases]) shift(b)
  if (shelfPlant) shift(shelfPlant)
  for (const p of planks) (p.x0 += dx), (p.x1 += dx)
  for (const b of books) b.x += dx
  const rug: Box = { x: cases[0].x - 6, y: floorLine + 12, w: lamp.x + lamp.w + 6 - cases[0].x + 6, h: 22 }

  return { kind: 'room', W, H, floorLine, floorY, spec, caseTop, rows, cases, planks, books, door, plaque, windows, paintings, clock, sideTable, shelfPlant, lamp, chair, plant, rug }
}

export function drawRoom(bm: Bitmap, r: Room, C: ShelfPalette, s: DrawState): TextItem[] {
  const paint = bm.paint
  bm.setDim(C.back, 0.6)
  P.roomWall(paint, C, { x: 0, y: 0, w: r.W, h: r.floorLine }, s.night)
  P.roomFloor(paint, C, { x: 0, y: r.floorLine, w: r.W, h: r.H - r.floorLine })
  P.roomRug(paint, C, r.rug)
  for (const w of r.windows) P.windowProp(paint, C, w, s.night)
  for (const p of r.paintings) {
    bm.blend(p.box.x + 2, p.box.y + 6, p.box.w, p.box.h - 4, BLACK, 0.16)
    P.painting(paint, C, p.box, p.variant)
  }
  if (r.clock) P.decor(paint, C, r.clock, 'clock', s.night)
  P.door(paint, C, r.door, s.hover === 'door')
  if (s.hover === 'door') outline(paint, r.door, C.accent)
  P.plant(paint, C, r.plant)

  const texts: TextItem[] = []
  // The plaque: name, count, and a project's sign.
  const card = brassCard(paint, r.plaque, C)
  texts.push({ text: r.spec.name, x: card.x + 3, y: card.y + 2, w: card.w - 6, h: 24, size: 13, weight: 650, color: '#2a1f14', lines: 2 })
  texts.push({ text: plural(r.spec.items.length, 'paper'), x: card.x + 3, y: card.y + 25, w: card.w - 6, h: 9, size: 11, color: '#6e5c46' })
  if (r.spec.project) texts.push(...signPlate(paint, r.spec.project, { x: card.x + 4, y: card.y + 36, w: card.w - 8, h: 12 }, C))

  // Bookcases and their books.
  for (const c of r.cases) {
    bm.blend(c.x - 2, r.floorLine, c.w + 4, 3, BLACK, 0.3)
    bookcase(paint, c, C)
    gradient(bm, c.x + CASE.side, c.w - 2 * CASE.side, c.y + CASE.crown, 4, BLACK, 0.4, 3)
    for (const p of c.planks) {
      plank(paint, p.x0, p.x1, p.y, C)
      gradient(bm, p.x0, p.x1 - p.x0, p.y + CASE.plank, 3, BLACK, 0.35, 3)
      const lifted: RoomBook[] = []
      for (const b of p.books) {
        if (s.hidden.has(b.item.key)) continue
        if (s.selected.has(b.item.key)) {
          lifted.push(b)
          continue
        }
        const dimmed = s.searching && s.dim(b.item)
        drawSpine(dimmed ? bm.paintDim : paint, b, C)
        texts.push(...spineTexts(b, C, 0, dimmed ? 0.4 : 1))
      }
      const last = p.books[p.books.length - 1]
      if (last) {
        bm.blend(last.x + last.w, p.y - last.h + 2, 2, last.h - 2, BLACK, 0.3)
        if (last.x + last.w + 8 <= p.x1) bookend(paint, last.x + last.w, p.y, C)
      }
      for (const b of lifted) {
        bm.blend(b.x, p.y - 2, b.w, 2, BLACK, 0.4)
        const dimmed = s.searching && s.dim(b.item)
        drawSpine(dimmed ? bm.paintDim : paint, b, C, LIFT)
        outline(paint, { x: b.x, y: b.y - LIFT, w: b.w, h: b.h }, C.accent)
        texts.push(...spineTexts(b, C, LIFT, dimmed ? 0.4 : 1))
      }
    }
  }

  if (r.shelfPlant) P.plant(paint, C, r.shelfPlant)

  // The nook.
  bm.blend(r.sideTable.x + 1, r.floorLine + 1, r.sideTable.w - 2, 2, BLACK, 0.25)
  P.decor(paint, C, r.sideTable, 'sideTable', s.night)
  bm.blend(r.chair.x + 2, r.floorLine + 4, r.chair.w - 4, 3, BLACK, 0.25)
  P.armchair(paint, C, r.chair)
  P.lamp(paint, C, r.lamp, s.night)

  // Light and shade.
  gradient(bm, 0, r.W, 0, Math.min(70, r.caseTop), BLACK, s.night ? 0.5 : 0.3, 5)
  if (s.night) bm.blend(0, 0, r.W, r.H, NIGHT, 0.3)
  const warm = rgb(C.warm)
  const lx = r.lamp.x + r.lamp.w / 2
  pool(bm, lx, r.lamp.y + 10, 130, 110, warm, s.night ? 0.22 : 0.12, 5)
  pool(bm, lx, r.floorLine + 14, 80, 16, warm, s.night ? 0.22 : 0.12, 4, { y0: r.floorLine, y1: r.H })
  for (const w of r.windows) {
    if (!s.night) pool(bm, w.x + w.w / 2, r.floorLine + 16, w.w, 14, [255, 252, 236], 0.14, 3, { y0: r.floorLine, y1: r.H })
    pool(bm, w.x + w.w / 2, w.y + w.h / 2, w.w * 1.4, w.h, s.night ? [120, 140, 220] : [255, 250, 232], s.night ? 0.08 : 0.1, 3)
  }
  return texts
}

/** The book under an art pixel (a selected book counts from where it's lifted to). */
export function bookAt(r: Room, x: number, y: number, selected: Set<string>): RoomBook | null {
  for (const p of r.planks) {
    if (x < p.x0 || x >= p.x1 || y > p.y || y < p.y - CASE.inner) continue
    for (const b of p.books) {
      const lift = selected.has(b.item.key) ? LIFT : 0
      if (x >= b.x && x < b.x + b.w && y >= b.y - lift && y < p.y) return b
    }
  }
  return null
}

/** Where a book dropped at an art pixel would go: its index in the order and where to draw the marker. */
export function dropSpot(r: Room, x: number, y: number): { index: number; x: number; plank: PlankBox } | null {
  const c = r.cases.find((k) => x >= k.x - 6 && x < k.x + k.w + 6)
  if (!c) return null
  let p = c.planks[0]
  for (const k of c.planks) if (y >= k.y - CASE.inner - 2) p = k
  // Planks past the end of the books all mean "at the end".
  if (!p.books.length) {
    const lastPl = r.books.length ? r.books[r.books.length - 1].plank : r.planks[0]
    const b = r.books[r.books.length - 1]
    return { index: r.books.length, x: b ? b.x + b.w : lastPl.x0 + 2, plank: b ? lastPl : p }
  }
  for (const b of p.books) if (x < b.x + b.w / 2) return { index: b.index, x: b.x, plank: p }
  const last = p.books[p.books.length - 1]
  return { index: last.index + 1, x: last.x + last.w, plank: p }
}
