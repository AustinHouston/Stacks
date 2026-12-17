// The triage room, opened from the cart: new arrivals lie in piles on a table, every collection is a
// labelled crate along the wall, and dragging a book onto a crate files it there.
import { LibrarySnapshot } from '../../../shared/types'
import { BookBox, drawFlatBook, FLAT_H, flatTexts, flatWidth } from './books'
import { Bitmap } from './bitmap'
import { BLACK, gradient, NIGHT, pool } from './light'
import { onCart, StackSpec, stackGroups, UNSHELVED } from './order'
import { rgb, ShelfPalette, spineColor, hex, mix } from './palette'
import * as P from './props'
import { Box, DrawState, outline } from './scene'
import { chains } from './furniture'
import { upperWall } from './room'
import { artWidth, TextItem } from './text'

export interface CrateBox extends Box {
  spec: StackSpec
  top: boolean // nothing stacked on it
}

export interface Triage {
  kind: 'triage'
  W: number
  H: number
  floorLine: number
  floorY: number
  door: Box
  table: Box
  surface: { x0: number; x1: number; y: number }
  books: BookBox[]
  note: Box
  sign: Box
  window: Box
  lamp: Box
  clock: Box
  pendant: Box | null
  band: number
  sconces: Box[]
  rug: Box
  crates: CrateBox[]
  /** A small brass label over each row's crates, in the hall's order. */
  rowLabels: { box: Box; text: string }[]
  unverified: number
}

const PER_PILE = 6
const PILE_W = 70
const ROW_GAP = 16 // between one row's crates and the next

export function layoutTriage(snap: LibrarySnapshot | null, viewW: number, H: number): Triage {
  const floorLine = H - 44
  const floorY = floorLine + 2 // the raccoon's floor; it comes in at the door's foot
  const door: Box = { x: 22, y: floorY - P.SIZE.door.h, ...P.SIZE.door }
  const inbox = (snap?.items ?? []).filter(onCart).sort((a, b) => a.added.localeCompare(b.added))
  const piles = Math.max(1, Math.ceil(inbox.length / PER_PILE))
  const tw = Math.max(P.SIZE.table.w, piles * PILE_W + 20)
  const table: Box = { x: door.x + door.w + 30, y: floorLine - P.SIZE.table.h + 2, w: tw, h: P.SIZE.table.h }
  const surface = P.tableTop(table)
  const books: BookBox[] = inbox.map((it, n) => {
    const p = Math.floor(n / PER_PILE)
    const k = n % PER_PILE
    const w = flatWidth(it)
    const jig = ((n * 7) % 5) - 2
    return { item: it, x: surface.x0 + 10 + p * PILE_W + Math.floor((PILE_W - 6 - w) / 2) + jig, y: surface.y - (k + 1) * FLAT_H, w, h: FLAT_H }
  })
  // A chalkboard on the wall above the table says what to do here.
  const note: Box = { x: table.x + Math.floor((table.w - 132) / 2), y: surface.y - PER_PILE * FLAT_H - 58, w: 132, h: 46 }
  const signW = Math.max(P.SIZE.hangingSign.w, 120)
  const sign: Box = { x: table.x + Math.floor((table.w - signW) / 2), y: Math.max(26, note.y - 56), w: signW, h: P.SIZE.hangingSign.h }

  // Crates, grouped by row in the hall's order, each row under a small label; a row of more than four
  // crates stacks them two high (the first half along the floor, the rest on top).
  const groups = stackGroups(snap)
    .map((g) => ({ row: g.row, specs: g.stacks.filter((s) => s.id && s.id !== UNSHELVED) }))
    .filter((g) => g.specs.length)
  const cw = Math.max(P.SIZE.crate.w, 58)
  const ch = P.SIZE.crate.h
  const lamp: Box = { x: table.x + table.w + 14, y: floorLine - P.SIZE.lamp.h + 4, ...P.SIZE.lamp }
  const x0 = lamp.x + lamp.w + 18
  // Lay the crates out with rows of more than `most` crates stacked two high. Four is the usual limit; if the
  // crates would then run past the window, any row of more than two stacks, so the room fits without scrolling.
  function place(most: number): { crates: CrateBox[]; rowLabels: Triage['rowLabels']; twoHigh: boolean; end: number } {
    const crates: CrateBox[] = []
    const rowLabels: Triage['rowLabels'] = []
    let gx = x0
    let twoHigh = false
    for (const g of groups) {
      const n = g.specs.length
      const stacked = n > most
      twoHigh ||= stacked
      const perRow = stacked ? Math.ceil(n / 2) : n
      g.specs.forEach((spec, i) => {
        const upper = stacked && i >= perRow
        const col = upper ? i - perRow : i
        crates.push({ spec, x: gx + col * (cw + 4) + (upper ? 2 : 0), y: floorLine + 4 - ch - (upper ? ch + 1 : 0), w: cw, h: ch, top: !stacked || upper || col >= n - perRow })
      })
      const gw = perRow * (cw + 4) - 4
      const lw = Math.min(gw, artWidth(g.row, 11, 650) + 12)
      const top = floorLine + 4 - ch - (stacked ? ch + 1 : 0)
      rowLabels.push({ box: { x: gx + Math.floor((gw - lw) / 2), y: top - 20, w: lw, h: 12 }, text: g.row })
      gx += gw + 4 + ROW_GAP
    }
    return { crates, rowLabels, twoHigh, end: crates.length ? Math.max(...crates.map((c) => c.x + c.w)) : x0 }
  }
  let laid = place(4)
  if (laid.end + 16 > viewW) {
    const tight = place(2)
    if (tight.end < laid.end) laid = tight
  }
  const { crates, rowLabels, twoHigh } = laid
  const end = crates.length ? Math.max(...crates.map((c) => c.x + c.w)) : x0
  const W = Math.max(viewW, end + 16)
  const rowW = end - x0
  const window: Box = { x: x0 + Math.floor((rowW - P.SIZE.window.w) / 2), y: Math.max(26, floorLine - (twoHigh ? 2 : 1) * ch - P.SIZE.window.h - 60), ...P.SIZE.window }
  const rug: Box = { x: table.x - 16, y: floorLine + 12, w: table.w + 32, h: 22 }
  const noteR = note.x + note.w
  const clock: Box = { x: Math.round((noteR + window.x - P.DECOR_SIZE.clock.w) / 2), y: window.y + 18, ...P.DECOR_SIZE.clock }
  const ph = Math.min(44, window.y - 4)
  const pendant: Box | null = ph >= 30 ? { x: x0 + Math.floor((rowW - P.SIZE.pendantLamp.w) / 2), y: 0, w: P.SIZE.pendantLamp.w, h: ph } : null
  const wallTop = Math.min(sign.y + sign.h <= note.y - 4 ? sign.y : note.y, window.y)
  const BANDS = P.BAND.crownMoulding - 2 + P.BAND.frieze + P.BAND.pictureRail
  const band = wallTop >= BANDS + 2 ? BANDS : wallTop >= P.BAND.crownMoulding + 2 ? P.BAND.crownMoulding : 0
  const sconces: Box[] = [
    { x: window.x - 8 - P.SIZE.wallSconce.w, y: window.y + 14, ...P.SIZE.wallSconce },
    { x: window.x + window.w + 8, y: window.y + 14, ...P.SIZE.wallSconce }
  ]
  return { kind: 'triage', W, H, floorLine, floorY, door, table, surface, books, note, sign, window, lamp, clock, pendant, band, sconces, rug, crates, rowLabels, unverified: inbox.filter((i) => i.unverified).length }
}

export function drawTriage(bm: Bitmap, t: Triage, C: ShelfPalette, s: DrawState): TextItem[] {
  const paint = bm.paint
  bm.setDim(C.back, 0.55)
  P.roomWall(paint, C, { x: 0, y: 0, w: t.W, h: t.floorLine }, s.night)
  P.roomFloor(paint, C, { x: 0, y: t.floorLine, w: t.W, h: t.H - t.floorLine })
  P.roomRug(paint, C, t.rug)
  upperWall(paint, C, t.W, s.night, t.band)
  P.windowProp(paint, C, t.window, s.night)
  P.decor(paint, C, t.clock, 'clock', s.night)
  for (const b of t.sconces) P.wallSconce(paint, C, b, s.night)
  if (t.pendant) P.pendantLamp(paint, C, t.pendant, s.night)
  P.door(paint, C, t.door, s.hover === 'door')
  if (s.hover === 'door') outline(paint, t.door, C.accent)
  const texts: TextItem[] = []

  // The room's sign, hanging from the ceiling, if there's room above the chalkboard (the breadcrumb names
  // the room in any case).
  if (t.sign.y + t.sign.h <= t.note.y - 4) {
    chains(paint, t.sign.x + 6, t.sign.x + t.sign.w - 7, t.band, t.sign.y, C)
    P.hangingSign(paint, C, t.sign)
    const face = P.hangingSignFace(t.sign)
    texts.push({ text: 'New arrivals', x: face.x, y: face.y, w: face.w, h: face.h, size: 15, weight: 650, color: C.ink })
  }

  // The chalkboard: an oak frame, slate, a chalk ledge with a stub of chalk, the words in chalk.
  const n = t.note
  bm.blend(n.x + 2, n.y + 3, n.w, n.h, BLACK, 0.25)
  paint(n.x, n.y, n.w, n.h, C.woodDark)
  paint(n.x + 1, n.y + 1, n.w - 2, n.h - 2, C.wood)
  paint(n.x + 1, n.y + 1, n.w - 2, 1, C.woodTop)
  const slate: [number, number, number] = C.dark ? [38, 48, 44] : [46, 60, 54]
  paint(n.x + 3, n.y + 3, n.w - 6, n.h - 8, hex(slate))
  // Smudges of old chalk.
  for (let k = 0; k < 9; k++) {
    const sx = n.x + 6 + ((k * 37) % (n.w - 16))
    const sy = n.y + 5 + ((k * 19) % (n.h - 14))
    paint(sx, sy, 3 + (k % 3), 1, hex(mix(slate, [220, 220, 210], 0.12)))
  }
  paint(n.x - 1, n.y + n.h - 5, n.w + 2, 1, C.woodTop)
  paint(n.x - 1, n.y + n.h - 4, n.w + 2, 3, C.wood)
  paint(n.x - 1, n.y + n.h - 1, n.w + 2, 1, C.woodDark)
  paint(n.x + n.w - 22, n.y + n.h - 7, 6, 2, '#efeee6')
  const lines = t.books.length
    ? `Drag a book onto a crate to file it.${t.unverified ? ' A ? slip means guessed details: check them.' : ''}`
    : 'Nothing waiting. New papers land here until you file them.'
  texts.push({ text: lines, x: n.x + 7, y: n.y + 5, w: n.w - 14, h: n.h - 12, size: 12, weight: 500, color: '#ecebe2', alpha: 0.92, lines: 3, align: 'left', leading: 1.12 })

  // Table and piles.
  // A shadow on the wall behind the table, so it stands clear of the wainscot.
  bm.blend(t.table.x - 3, t.table.y - 2, t.table.w + 6, t.floorLine - t.table.y + 2, BLACK, s.night || C.dark ? 0.4 : 0.18)
  bm.blend(t.table.x - 1, t.table.y - 1, t.table.w + 2, t.floorLine - t.table.y + 1, BLACK, s.night || C.dark ? 0.3 : 0.12)
  bm.blend(t.table.x + 2, t.floorLine, t.table.w - 4, 3, BLACK, 0.3)
  P.table(paint, C, t.table)
  for (const b of t.books) {
    if (s.hidden.has(b.item.key)) continue
    const dimmed = s.searching && s.dim(b.item)
    drawFlatBook(dimmed ? bm.paintDim : paint, b, C)
    texts.push(...flatTexts(b, true, dimmed ? 0.45 : 1))
    if (s.selected.has(b.item.key)) outline(paint, b, C.accent)
  }

  // Crates.
  for (const c of t.crates) {
    const id = `c:${c.spec.id}`
    if (c.top && c.spec.items.length) {
      // A few spines peek out of the top.
      const n = Math.min(7, c.spec.items.length)
      for (let i = 0; i < n; i++) {
        const it = c.spec.items[i]
        const h = 6 + ((it.key.length * 3 + i) % 5)
        const col = hex(spineColor(it))
        paint(c.x + 5 + i * 7, c.y - h + 4, 6, h, col)
        paint(c.x + 5 + i * 7, c.y - h + 4, 6, 1, hex(mix(spineColor(it), [255, 255, 255], 0.25)))
      }
    }
    bm.blend(c.x + 1, c.y + c.h, c.w - 1, 2, BLACK, 0.3)
    const lit = s.target === id || s.hover === id
    P.crate(paint, C, c, lit)
    const face = P.crateLabel(c)
    texts.push({ text: c.spec.name, x: face.x + 1, y: face.y - 2, w: face.w - 2, h: face.h + 4, size: 11, min: 11, weight: 650, color: C.ink, lines: 2, leading: 1.02 })
    if (s.target === id) outline(paint, c, C.accent)
  }
  for (const l of t.rowLabels) {
    const b = l.box
    paint(b.x, b.y, b.w, b.h, C.brassDark)
    paint(b.x + 1, b.y, b.w - 2, 1, C.brassLight)
    paint(b.x + 1, b.y + 1, b.w - 2, b.h - 2, C.brass)
    paint(b.x + 2, b.y + 2, b.w - 4, b.h - 4, C.card)
    texts.push({ text: l.text, x: b.x + 2, y: b.y + 1, w: b.w - 4, h: b.h - 2, size: 11, min: 10, weight: 650, color: C.ink })
  }
  P.lamp(paint, C, t.lamp, s.night)

  gradient(bm, 0, t.W, 0, 56, BLACK, s.night ? 0.35 : 0.18, 4)
  if (s.night) bm.blend(0, 0, t.W, t.H, NIGHT, 0.3)
  const warm = rgb(C.warm)
  const lx = t.lamp.x + t.lamp.w / 2
  pool(bm, lx, t.lamp.y + 10, 130, 110, warm, s.night ? 0.22 : 0.12, 5)
  pool(bm, t.table.x + t.table.w / 2, t.surface.y - 20, t.table.w / 2 + 30, 50, warm, s.night ? 0.2 : 0.1, 4)
  return texts
}

export function flatBookAt(t: Triage, x: number, y: number): BookBox | null {
  for (let i = t.books.length - 1; i >= 0; i--) {
    const b = t.books[i]
    if (x >= b.x && x < b.x + b.w && y >= b.y - 1 && y < b.y + b.h) return b
  }
  return null
}

export function crateAt(t: Triage, x: number, y: number): CrateBox | null {
  for (const c of t.crates) if (x >= c.x - 2 && x < c.x + c.w + 2 && y >= c.y - 10 && y < c.y + c.h) return c
  return null
}
