// A collection's shelf: its stack seen side-on, the books on its planks in hand order, with the stack's carved
// end (the same one the hall shows) at the left, which takes you back. It stands out in the library, so behind
// it is the library itself: the far side of the gothic nave, its piers, windows and vaulted roof.
import { BookBox, bookWidth, drawSpine, spineHeight, spineTexts } from './books'
import { Bitmap } from './bitmap'
import { bookcase, bookend, CASE, caseHeight, plank } from './furniture'
import { endPanel, enamelOf, PANEL_W, StackBox, woodFor } from './hall'
import { BLACK, gradient, NIGHT, pool } from './light'
import { drawNave } from './nave'
import { StackSpec } from './order'
import { hex, mix, rgb, ShelfPalette } from './palette'
import * as P from './props'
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
  /** The stack's carved end, face on, at the left of its run of shelves. */
  end: StackBox
  cases: CaseBox[]
  planks: PlankBox[]
  books: RoomBook[]
  door: Box // the stack's end: it takes you back to the hall
  plaque: Box // the card on the stack's end
  base: number // where the nave's far wall meets the floor
  shelfPlant: Box | null // a little pot plant on a shelf with room to spare
  rug: Box
}

const CAP = CASE.innerW - 3 // usable width of a full-size plank
const MARGIN = 36 // floor either side of the stack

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
  const floorLine = H - 40
  const floorY = floorLine + 2 // the raccoon's floor
  // The roof is the point of the view: the stack leaves the top third or more of it to the nave.
  const vault = Math.max(108, Math.round(floorLine * 0.36))
  const maxRows = Math.max(2, Math.min(5, Math.floor((floorLine - vault - CASE.crown - CASE.plinth) / (CASE.inner + CASE.plank))))
  const widths = spec.items.map(bookWidth)
  const need = planksNeeded(widths)
  // A small collection gets a shorter stack rather than empty shelves; a big one, a long run.
  const rows = need <= maxRows ? Math.max(2, Math.min(maxRows, Math.max(need, Math.ceil(spec.items.length / 4)))) : maxRows
  const nCases = Math.max(1, Math.ceil(need / rows))
  // One section for a few books is made narrower, so they don't stand lost in it.
  const total = widths.reduce((a, w) => a + w, 0)
  const innerW = nCases === 1 ? Math.max(64, Math.min(CASE.innerW, Math.ceil((total / rows) * 1.25) + 30)) : CASE.innerW
  const caseW = innerW + 2 * CASE.side
  const cap = innerW - 3
  const caseH = caseHeight(rows)
  const caseTop = floorLine - caseH
  const look = seed(String(spec.id ?? spec.name))

  // ---------- Left to right, from the margin; centred afterwards if the stack is narrower than the window ----------
  let x = MARGIN
  const end: StackBox = { x, y: caseTop, w: PANEL_W, h: caseH, spec, index: -1, depth: 0, look, card: { x: x + 6, y: caseTop + 13, w: PANEL_W - 12, h: 44 } }
  x += PANEL_W

  // ---------- The run of shelves, section after section ----------
  const cases: CaseBox[] = []
  const planks: PlankBox[] = []
  const newCase = (): void => {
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

  // Books flow in order. A big collection packs its shelves tight, as a real library does, and only its last
  // bookcase spreads what's left evenly; a small one spreads its books evenly so no shelf stands empty.
  const books: RoomBook[] = []
  const flow = (from: number, ps: PlankBox[], balanced: boolean, grow: boolean): void => {
    const per = widths.slice(from).reduce((a, w) => a + w, 0) / Math.max(1, ps.length)
    let pi = 0
    let used = 0
    let cum = 0
    ps[0].first = from
    for (let index = from; index < spec.items.length; index++) {
      const it = spec.items[index]
      const w = widths[index]
      let pl = ps[pi]
      const full = used + w > cap
      const ahead = balanced && cum + w / 2 > per * (pi + 1) && pi < ps.length - 1
      if (pl.books.length && (full || ahead)) {
        pi += 1
        if (pi >= ps.length) {
          if (!grow) pi = ps.length - 1
          else newCase(), (ps = planks)
        }
        pl = ps[pi]
        pl.first = index
        used = 0
      }
      const h = spineHeight(it)
      const b: RoomBook = { x: pl.x0 + 2 + used, y: pl.y - h, w, h, item: it, index, plank: pl }
      pl.books.push(b)
      books.push(b)
      used += w
      cum += w
    }
    for (let i = pi + 1; i < ps.length; i++) ps[i].first = spec.items.length
  }
  if (spec.items.length) {
    flow(0, planks, nCases === 1, true)
    const last = cases[cases.length - 1].planks
    if (cases.length > 1 && last.some((p) => !p.books.length)) {
      const from = last[0].books.length ? last[0].books[0].index : spec.items.length
      books.length = from
      for (const p of last) p.books = []
      if (from < spec.items.length) flow(from, last, true, false)
    }
    // Full shelves close up: their spines thicken a little to take up the slack, leaving room for a bookend.
    if (cases.length > 1) {
      const last = new Set(cases[cases.length - 1].planks)
      for (const p of planks) {
        if (last.has(p) || !p.books.length) continue
        const used = p.books.reduce((a, b) => a + b.w, 0)
        const add = Math.min(4, Math.floor((cap - 8 - used) / p.books.length))
        if (add <= 0) continue
        let bx = p.x0 + 2
        for (const b of p.books) (b.x = bx), (b.w += add), (bx += b.w)
      }
    }
  } else for (const p of planks) p.first = 0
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

  const contentW = x + MARGIN
  let W = contentW
  let dx = 0
  if (contentW < viewW) {
    W = viewW
    dx = Math.floor((viewW - contentW) / 2)
  }
  end.x += dx
  end.card.x += dx
  for (const c of cases) c.x += dx
  for (const p of planks) (p.x0 += dx), (p.x1 += dx)
  for (const b of books) b.x += dx
  if (shelfPlant) shelfPlant.x += dx
  const runEnd = x + dx
  const rug: Box = { x: end.x - 10, y: floorLine + 10, w: runEnd - end.x + 20, h: 22 }
  const door: Box = { x: end.x - 3, y: end.y - 10, w: end.w + 6, h: end.h + 10 }
  return { kind: 'room', W, H, floorLine, floorY, spec, caseTop, rows, end, cases, planks, books, door, plaque: { ...end.card }, base: floorLine - 16, shelfPlant, rug }
}

/** Crown moulding, a frieze and a picture rail across the top of a room's wall. */
export function upperWall(paint: Bitmap['paint'], C: ShelfPalette, W: number, night: boolean, band: number): void {
  if (!band) return
  P.crownMoulding(paint, C, { x: 0, y: 0, w: W, h: P.BAND.crownMoulding })
  if (band <= P.BAND.crownMoulding) return
  P.frieze(paint, C, { x: 0, y: P.BAND.crownMoulding - 2, w: W, h: P.BAND.frieze }, night)
  P.pictureRail(paint, C, { x: 0, y: P.BAND.crownMoulding - 2 + P.BAND.frieze, w: W, h: P.BAND.pictureRail })
}

export function drawRoom(bm: Bitmap, r: Room, C: ShelfPalette, s: DrawState): TextItem[] {
  const paint = bm.paint
  bm.setDim(C.back, 0.6)
  drawNave(bm, C, { W: r.W, H: r.H, caseTop: r.caseTop, base: r.base, night: s.night })
  // The hall's boards, running back into shadow under the far wall.
  P.hallFloor(paint, C, { x: 0, y: r.base, w: r.W, h: r.H - r.base })
  gradient(bm, 0, r.W, r.base, r.floorLine - r.base + 6, BLACK, 0.42, 4)
  P.roomRug(paint, C, r.rug)

  // ---------- The stack, in its own wood, its collection's enamel along the crown ----------
  const wd = woodFor(C, r.end.look)
  const Cw: ShelfPalette = { ...C, wood: wd.wood, woodTop: wd.top, woodDark: wd.dark }
  const last = r.cases[r.cases.length - 1]
  const x0 = r.end.x
  const x1 = last.x + last.w
  bm.blend(x0 - 3, r.floorLine, x1 - x0 + 6, 3, BLACK, 0.32)
  bm.blend(x0 - 1, r.floorLine + 3, x1 - x0 + 2, 2, BLACK, 0.14)
  const texts: TextItem[] = []
  for (const c of r.cases) {
    bookcase(paint, c, Cw)
    gradient(bm, c.x + CASE.side, c.w - 2 * CASE.side, c.y + CASE.crown, 4, BLACK, 0.4, 3)
    for (const p of c.planks) {
      plank(paint, p.x0, p.x1, p.y, Cw)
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
      const lastB = p.books[p.books.length - 1]
      if (lastB) {
        bm.blend(lastB.x + lastB.w, p.y - lastB.h + 2, 2, lastB.h - 2, BLACK, 0.3)
        if (lastB.x + lastB.w + 8 <= p.x1) bookend(paint, lastB.x + lastB.w, p.y, C)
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
  // The enamel band runs the length of the crown, from the end panel on.
  const en = enamelOf(r.end.look)
  const enLight = hex(mix(rgb(en), [255, 255, 255], 0.25))
  paint(r.cases[0].x, r.caseTop + 6, x1 - r.cases[0].x, 2, en)
  paint(r.cases[0].x, r.caseTop + 6, x1 - r.cases[0].x, 1, enLight)
  if (r.shelfPlant) P.plant(paint, C, r.shelfPlant)

  // The end panel, lit like the hall's when the pointer is on it; a seam where it meets the shelves.
  bm.blend(r.end.x + r.end.w, r.caseTop + 6, 2, r.end.h - 6, BLACK, 0.35)
  texts.push(...endPanel(bm, r.end, C, { ...s, hover: s.hover === 'door' ? 's-1' : null, target: null }))
  if (s.hover === 'door') outline(paint, { x: r.end.x - 3, y: r.end.y, w: r.end.w + 6, h: r.end.h }, C.accent)

  // Night: the nave goes dark, lamplight along the stack.
  if (s.night) {
    bm.blend(0, 0, r.W, r.H, NIGHT, 0.3)
    const warm = rgb(C.warm)
    pool(bm, (x0 + x1) / 2, r.caseTop + (r.floorLine - r.caseTop) / 2, Math.max(120, (x1 - x0) * 0.6), r.floorLine - r.caseTop, warm, 0.14, 4)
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
