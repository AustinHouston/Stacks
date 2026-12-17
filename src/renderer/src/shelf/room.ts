// One collection's room: a cozy, lamp-lit room with bookcases along the wall holding its books in hand
// order, a door back to the hall on the left, a plaque with the name (and a project's git sign), and a
// reading nook with an armchair, a lamp and a window at the far end. The same decor in every room.
import { BookBox, bookWidth, drawSpine, spineHeight, spineTexts } from './books'
import { Bitmap } from './bitmap'
import { bookcase, bookend, brassCard, CASE, caseHeight, plank, signPlate, signPlateWidth } from './furniture'
import { BLACK, gradient, NIGHT, pool } from './light'
import { plural, StackSpec } from './order'
import { rgb, ShelfPalette } from './palette'
import * as P from './props'
import { DECOR_SIZE } from './props'
import { Box, DrawState, outline, seed } from './scene'
import { artWidth, TextItem } from './text'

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
  plaqueLook: PlaqueLook
  windows: Box[]
  paintings: { box: Box; variant: number }[]
  charts: { box: Box; variant: number }[] // framed charts on a project room's wall
  pendants: Box[]
  sconces: Box[]
  band: number // how far down the wall the crown, frieze and rail reach (0: none, in a very short room)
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
  const door: Box = { x: 14, y: floorY - P.SIZE.door.h, ...P.SIZE.door }
  // The plaque hangs over the door, below the breadcrumb, clear of the bands when it can be.
  const pf = plaqueFor(spec, door.y - 6 - CRUMB_CLEAR)
  const plaqueLook = pf.look
  const entryW = Math.max(P.SIZE.door.w + 8 + P.SIZE.plant.w, pf.w)
  const plant: Box = { x: door.x + door.w + 8, y: floorLine - P.SIZE.plant.h + 3, ...P.SIZE.plant }
  const py0 = door.y - pf.h - 14
  const py = py0 >= 44 ? py0 : Math.max(CRUMB_CLEAR, Math.min(44, door.y - pf.h - 6))
  const plaque: Box = { x: 14 + Math.floor((entryW - pf.w) / 2), y: py, w: pf.w, h: pf.h }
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
  if (cases.length === 1 && caseTop - P.SIZE.painting.h - 14 >= 44) {
    const c = cases[0]
    paintings.push({ box: { x: c.x + Math.floor((c.w - P.SIZE.painting.w) / 2), y: Math.max(44, Math.min(artY, caseTop - P.SIZE.painting.h - 14)), ...P.SIZE.painting }, variant: v })
  }
  let W = contentW
  let dx = 0
  const charts: Room['charts'] = []
  if (contentW < viewW) {
    W = viewW
    // Spare wall, in turn: a painting between the bookcases and the nook; then, past a comfortable margin at
    // each end, wider gaps between the entry and the bookcases (a painting) and before the nook (a window).
    let spare = viewW - contentW
    const caseGroup: { x: number }[] = [...cases, ...books, ...paintings.map((p) => p.box), ...windows.filter((w) => w !== nookWindow)]
    if (shelfPlant) caseGroup.push(shelfPlant)
    const nook: { x: number }[] = [sideTable, chair, lamp, nookWindow, clock]
    // A project room hangs a chart there instead.
    const art = spec.project ? P.SIZE.chart : P.SIZE.painting
    const slot = art.w + 36
    if (spare >= slot) {
      const box = { x: casesEnd + Math.floor((22 + slot - art.w) / 2), y: artY + (spec.project ? 0 : 10), ...art }
      ;(spec.project ? charts : paintings).push({ box, variant: spec.project ? v : v + 1 })
      caseGroup.push(box)
      for (const b of nook) b.x += slot
      spare -= slot
    }
    const margin = Math.min(Math.floor(spare / 2), 40)
    const open = spare - 2 * margin
    const gA = Math.floor(open / 2)
    const gB = open - gA
    if (gA > 0) {
      const gx = plant.x + plant.w
      for (const b of [...caseGroup, ...nook]) b.x += gA
      for (const p of planks) (p.x0 += gA), (p.x1 += gA)
      if (gA >= P.SIZE.painting.w + 24) paintings.push({ box: { x: gx + Math.floor((22 + gA - P.SIZE.painting.w) / 2), y: artY + 10, ...P.SIZE.painting }, variant: v + 2 })
    }
    if (gB > 0) {
      const gx = sideTable.x
      for (const b of nook) b.x += gB
      if (gB >= P.SIZE.window.w + 24) windows.push({ x: gx - 22 + Math.floor((22 + gB - P.SIZE.window.w) / 2), y: nookWindow.y, w: nookWindow.w, h: nookWindow.h })
    }
    dx = margin
  }
  // Shift everything right by dx (the centring).
  const shift = (b: { x: number }): void => void (b.x += dx)
  for (const b of [door, plant, plaque, sideTable, chair, lamp, clock, ...windows, ...paintings.map((p) => p.box), ...charts.map((c) => c.box), ...cases]) shift(b)
  if (shelfPlant) shift(shelfPlant)
  for (const p of planks) (p.x0 += dx), (p.x1 += dx)
  for (const b of books) b.x += dx
  const rug: Box = { x: cases[0].x - 6, y: floorLine + 12, w: lamp.x + lamp.w + 6 - cases[0].x + 6, h: 22 }

  // Light from above: a pendant over the reading nook and over every other pair of bookcases; sconces on the
  // wall either side of the bookcases.
  // Its shade hangs just below the picture rail, clear of the bookcases' crowns.
  const pendant = (cx: number, h: number): Box => ({ x: Math.round(cx - P.SIZE.pendantLamp.w / 2), y: 0, w: P.SIZE.pendantLamp.w, h })
  const overCase = Math.max(40, Math.min(P.SIZE.pendantLamp.h, caseTop - 4))
  // The bands fit above whatever hangs highest; in a very short room they shrink to the crown or go.
  const wallTop = Math.min(caseTop, plaque.y, ...windows.map((w) => w.y), ...[...paintings, ...charts].map((p) => p.box.y))
  const BANDS = P.BAND.crownMoulding - 2 + P.BAND.frieze + P.BAND.pictureRail
  const band = wallTop >= BANDS + 2 ? BANDS : wallTop >= P.BAND.crownMoulding + 2 ? P.BAND.crownMoulding : 0
  const pendants: Box[] = nookWindow.y - 6 >= 30 ? [pendant(chair.x + chair.w / 2, Math.min(P.SIZE.pendantLamp.h, nookWindow.y - 6))] : []
  if (caseTop >= 44) for (let k = 2; k < cases.length; k += 4) pendants.push(pendant(cases[k].x, overCase))
  if (caseTop >= 44 && cases.length === 2) pendants.push(pendant(cases[1].x, overCase))
  const sconces: Box[] = []
  const sy = Math.max(P.BAND.crownMoulding + P.BAND.frieze + 30, floorLine - 168)
  const first = cases[0]
  const lastC = cases[cases.length - 1]
  if (first.x - (plant.x + plant.w) >= 20) sconces.push({ x: first.x - 3 - P.SIZE.wallSconce.w, y: sy, ...P.SIZE.wallSconce })
  sconces.push({ x: lastC.x + lastC.w + 3, y: sy, ...P.SIZE.wallSconce })

  return { kind: 'room', W, H, floorLine, floorY, spec, caseTop, rows, cases, planks, books, door, plaque, plaqueLook, windows, paintings, charts, pendants, sconces, band, clock, sideTable, shelfPlant, lamp, chair, plant, rug }
}

/** Crown moulding, a frieze and a picture rail across the top of a room's wall. */
export function upperWall(paint: Bitmap['paint'], C: ShelfPalette, W: number, night: boolean, band: number): void {
  if (!band) return
  P.crownMoulding(paint, C, { x: 0, y: 0, w: W, h: P.BAND.crownMoulding })
  if (band <= P.BAND.crownMoulding) return
  P.frieze(paint, C, { x: 0, y: P.BAND.crownMoulding - 2, w: W, h: P.BAND.frieze }, night)
  P.pictureRail(paint, C, { x: 0, y: P.BAND.crownMoulding - 2 + P.BAND.frieze, w: W, h: P.BAND.pictureRail })
}

/** Where the plaque's lines go, in art px from the top of its card. */
interface PlaqueLook {
  nameH: number
  nameSize: number
  nameLines: number
  countY: number
  countSize: number
  signY: number
}

const CRUMB_CLEAR = 24 // the breadcrumb overlays the top left of the scene: keep the plaque below it

/** A big plaque, the name on up to two lines, when the wall has room; a compact one-line one when it doesn't. */
function plaqueFor(spec: StackSpec, room: number): { w: number; h: number; look: PlaqueLook } {
  const sign = spec.project ? signPlateWidth(spec.project) + 16 : 0
  const w = Math.max(140, sign, Math.min(176, artWidth(spec.name, 21, 650) + 16))
  const two = artWidth(spec.name, 21, 650) > w - 10
  const big: PlaqueLook = { nameH: two ? 26 : 14, nameSize: 21, nameLines: two ? 2 : 1, countY: 0, countSize: 14, signY: 0 }
  big.countY = 3 + big.nameH + 1
  big.signY = big.countY + 11
  const bigH = (spec.project ? big.signY + 14 : big.countY + 11) + 4
  if (bigH <= room) return { w, h: bigH, look: big }
  const small: PlaqueLook = { nameH: 12, nameSize: 15, nameLines: 1, countY: 15, countSize: 11, signY: 25 }
  return { w: Math.max(100, sign), h: (spec.project ? 25 + 14 : 25) + 4, look: small }
}

export function drawRoom(bm: Bitmap, r: Room, C: ShelfPalette, s: DrawState): TextItem[] {
  const paint = bm.paint
  bm.setDim(C.back, 0.6)
  P.roomWall(paint, C, { x: 0, y: 0, w: r.W, h: r.floorLine }, s.night)
  P.roomFloor(paint, C, { x: 0, y: r.floorLine, w: r.W, h: r.H - r.floorLine })
  upperWall(paint, C, r.W, s.night, r.band)
  P.roomRug(paint, C, r.rug)
  for (const w of r.windows) P.windowProp(paint, C, w, s.night)
  for (const c of r.charts) {
    bm.blend(c.box.x + 2, c.box.y + 6, c.box.w, c.box.h - 4, BLACK, 0.16)
    P.chart(paint, C, c.box, c.variant)
  }
  for (const b of r.sconces) P.wallSconce(paint, C, b, s.night)
  for (const b of r.pendants) P.pendantLamp(paint, C, b, s.night)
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
  const pl = r.plaqueLook
  texts.push({ text: r.spec.name, x: card.x + 3, y: card.y + 2, w: card.w - 6, h: pl.nameH, size: pl.nameSize, min: 13, weight: 650, color: '#2a1f14', lines: pl.nameLines, leading: 1.08, ...(pl.nameLines === 1 ? { shrink: 11 } : {}) })
  texts.push({ text: plural(r.spec.items.length, 'paper'), x: card.x + 3, y: card.y + pl.countY - 2, w: card.w - 6, h: 10, size: pl.countSize, min: 11, color: '#6e5c46' })
  if (r.spec.project) texts.push(...signPlate(paint, r.spec.project, { x: card.x + 4, y: card.y + pl.signY - 2, w: card.w - 8, h: 12 }, C))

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
  gradient(bm, 0, r.W, 0, Math.min(56, r.caseTop), BLACK, s.night ? 0.35 : 0.18, 4)
  if (s.night) bm.blend(0, 0, r.W, r.H, NIGHT, 0.3)
  const warm = rgb(C.warm)
  const lx = r.lamp.x + r.lamp.w / 2
  pool(bm, lx, r.lamp.y + 10, 130, 110, warm, s.night ? 0.22 : 0.12, 5)
  pool(bm, lx, r.floorLine + 14, 80, 16, warm, s.night ? 0.22 : 0.12, 4, { y0: r.floorLine, y1: r.H })
  // Daylight through the windows; at night, or at dusk in a dark theme, only a faint blue glow.
  const dim = s.night || !!C.dark
  for (const w of r.windows) {
    if (!dim) pool(bm, w.x + w.w / 2, r.floorLine + 16, w.w, 14, [255, 252, 236], 0.14, 3, { y0: r.floorLine, y1: r.H })
    pool(bm, w.x + w.w / 2, w.y + w.h / 2, w.w * 1.4, w.h, dim ? [120, 140, 220] : [255, 250, 232], dim ? 0.08 : 0.1, 3)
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
