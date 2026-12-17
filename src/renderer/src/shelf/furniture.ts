// Pixel furniture the shelf draws itself (the props module has the scenery): brass card holders, sign
// plates, bookcases, chains. Each returns the boxes its crisp words go in.
import { LibraryInfo } from '../../../shared/types'
import { Paint } from '../contracts'
import { signParts } from './order'
import { ShelfPalette } from './palette'
import { Box } from './scene'
import { artWidth, TextItem } from './text'

/** A brass card holder with a cream card: the label on a stack end and on a room's plaque. Returns the card. */
export function brassCard(paint: Paint, b: Box, C: ShelfPalette, lit: string | null = null): Box {
  const { x, y, w, h } = b
  paint(x, y, w, h, C.brassDark)
  paint(x + 1, y, w - 2, 1, C.brassLight)
  paint(x + 1, y + 1, w - 2, h - 2, lit ?? C.brass)
  paint(x + 1, y + h - 2, w - 2, 1, C.brassDark)
  const card = { x: x + 2, y: y + 2, w: w - 4, h: h - 4 }
  paint(card.x, card.y, card.w, card.h, C.card)
  paint(card.x, card.y, card.w, 1, C.cardEdge)
  paint(card.x, card.y, 1, card.h, C.cardEdge)
  // Screws.
  for (const [sx, sy] of [[x + 1, y + 1], [x + w - 2, y + 1], [x + 1, y + h - 2], [x + w - 2, y + h - 2]]) paint(sx, sy, 1, 1, C.brassLight)
  return card
}

const TONES: Record<string, string> = { ink: '#f1e8d6', green: '#6ad879', amber: '#f4b848', red: '#ff7a6b', blue: '#8cbcff' }

// The git mark is drawn in pixels: the ⎇ glyph renders unevenly in system fonts.
const GIT = ['.#....#.', '#.#..#.#', '.#....#.', '.#...#..', '.#..#...', '.#.#....', '.##.....', '.#......', '#.#.....', '.#......']
const GIT_W = GIT[0].length
const partWidth = (t: string): number => (t === '⎇' ? GIT_W : artWidth(t, 11, 600) + 1)

/** A small dark enamel plate with a project library's sign on it, centred in `b`. */
export function signPlate(paint: Paint, p: LibraryInfo, b: Box, C: ShelfPalette): TextItem[] {
  const parts = signParts(p)
  const ws = parts.map((s) => partWidth(s.text))
  const inner = ws.reduce((a, v) => a + v, 0) + (parts.length - 1) * 2
  const w = Math.min(b.w, inner + 8)
  const x = b.x + Math.floor((b.w - w) / 2)
  paint(x, b.y, w, b.h, C.brassDark)
  paint(x + 1, b.y + 1, w - 2, b.h - 2, '#2a221d')
  let tx = x + Math.floor((w - inner) / 2)
  const out: TextItem[] = []
  parts.forEach((s, i) => {
    if (s.text === '⎇') {
      const gy = b.y + Math.floor((b.h - GIT.length) / 2)
      GIT.forEach((row, ry) => [...row].forEach((ch, rx) => ch === '#' && paint(tx + rx, gy + ry, 1, 1, TONES[s.tone])))
    } else out.push({ text: s.text, x: tx, y: b.y + 1, w: ws[i], h: b.h - 2, size: 11, min: 10, weight: 700, color: TONES[s.tone], align: 'center' })
    tx += ws[i] + 2
  })
  return out
}

/** Width a sign plate wants, in art pixels. */
export function signPlateWidth(p: LibraryInfo): number {
  const parts = signParts(p)
  return parts.reduce((a, s) => a + partWidth(s.text), 0) + (parts.length - 1) * 2 + 8
}

/** Chains from the ceiling down to a hanging sign. */
export function chains(paint: Paint, x0: number, x1: number, y0: number, y1: number, C: ShelfPalette): void {
  for (const x of [x0, x1])
    for (let y = y0; y < y1; y++) paint(x, y, 1, 1, y % 3 === 0 ? C.metal : C.metalDark)
}

// ---------- Bookcases ----------

export const CASE = { inner: 72, plank: 4, crown: 9, plinth: 8, side: 5, innerW: 118 }
export const CASE_W = CASE.innerW + 2 * CASE.side

export function caseHeight(rows: number): number {
  return CASE.crown + rows * (CASE.inner + CASE.plank) + CASE.plinth
}

/** A bookcase's carcass: back, sides, crown, plinth. Planks are drawn with plank(). */
export function bookcase(paint: Paint, b: Box, C: ShelfPalette): void {
  const { x, y, w, h } = b
  const s = CASE.side
  paint(x + s, y + CASE.crown, w - 2 * s, h - CASE.crown - CASE.plinth, C.back)
  for (let bx = x + s + 19; bx < x + w - s - 4; bx += 20) paint(bx, y + CASE.crown, 1, h - CASE.crown - CASE.plinth, C.backLight)
  const side = (sx: number, cols: string[]): void => cols.forEach((col, i) => paint(sx + i, y + 4, 1, h - 4, col))
  side(x, [C.woodDark, C.woodTop, C.wood, C.wood, C.woodDark])
  side(x + w - s, [C.woodDark, C.wood, C.wood, C.woodDark, C.woodDark])
  // Crown moulding, stepping out.
  paint(x - 3, y, w + 6, 1, C.woodDark)
  paint(x - 3, y + 1, w + 6, 1, C.woodTop)
  paint(x - 3, y + 2, w + 6, 2, C.wood)
  paint(x - 2, y + 4, w + 4, 1, C.woodDark)
  paint(x - 1, y + 5, w + 2, 1, C.woodTop)
  paint(x, y + 6, w, 2, C.wood)
  paint(x, y + 8, w, 1, C.woodDark)
  // Plinth.
  const by = y + h
  paint(x - 1, by - CASE.plinth, w + 2, 1, C.woodTop)
  paint(x - 1, by - CASE.plinth + 1, w + 2, CASE.plinth - 2, C.wood)
  paint(x + 4, by - CASE.plinth + 3, w - 8, 1, C.woodDark)
  paint(x - 1, by - 1, w + 2, 1, C.woodDark)
}

/** A plank whose top surface is at y. */
export function plank(paint: Paint, x0: number, x1: number, y: number, C: ShelfPalette): void {
  paint(x0, y, x1 - x0, 1, C.woodTop)
  paint(x0, y + 1, x1 - x0, CASE.plank - 2, C.wood)
  paint(x0, y + CASE.plank - 1, x1 - x0, 1, C.woodDark)
}

export function bookend(paint: Paint, x: number, plankY: number, C: ShelfPalette): void {
  paint(x, plankY - 16, 3, 16, C.metal)
  paint(x + 2, plankY - 16, 1, 16, C.metalDark)
  paint(x, plankY - 1, 7, 1, C.metalDark)
  paint(x, plankY - 16, 3, 1, '#c8ced4')
}
