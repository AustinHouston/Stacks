// Books in pixel art: standing on a shelf (spine out) or lying flat on the cart and the triage table.
// The spine carries the family name (rotated, bottom to top, or stacked upright if the reader prefers) and the year on a cream library label at
// its foot; both are crisp text (text.ts), placed in the boxes these functions report.
import { Item } from '../../../shared/types'
import { Paint } from '../contracts'
import { spineName, spineYear } from './order'
import { hex, inkOn, mix, palette, rgb, ShelfPalette, spineColor, spineTones } from './palette'
import { spineStyle } from './prefs'
import { artWidth, TextItem } from './text'

export interface BookBox {
  x: number
  y: number
  w: number
  h: number
  item: Item
}

/** Spine height by kind of work: articles shorter, books and theses tall. */
export function bookHeight(item: Item): number {
  const h: Record<Item['type'], number> = { misc: 60, article: 62, inproceedings: 64, preprint: 64, incollection: 66, report: 66, book: 70, thesis: 72 }
  return h[item.type] ?? 62
}

/** How tall a book stands on a shelf: its type's height, taller (up to the shelf's room) when its name needs it. */
export function spineHeight(item: Item): number {
  const extra = (item.starred ? 2 : 0) + (item.retracted ? 7 : 0)
  const need = artWidth(spineName(item), 12, 600) + LABEL_H + 10 + extra
  return Math.max(bookHeight(item), Math.min(72, need))
}

/** Spine thickness from the page count, wide enough for the lettering. */
export function bookWidth(item: Item): number {
  const fallback: Record<Item['type'], number> = { misc: 8, article: 12, inproceedings: 12, preprint: 14, incollection: 30, report: 40, book: 300, thesis: 150 }
  const pages = item.pdf?.pages ?? fallback[item.type] ?? 12
  return Math.max(18, Math.min(23, 17 + Math.round(Math.log2(Math.max(1, pages) / 4))))
}

const LABEL_H = 10 // the year label at the foot of the spine
const QMARK = ['.##.', '#..#', '...#', '..#.', '..#.', '....', '..#.']

function sprite(paint: Paint, rows: string[], x: number, y: number, color: string): void {
  rows.forEach((r, dy) => [...r].forEach((c, dx) => c === '#' && paint(x + dx, y + dy, 1, 1, color)))
}

/** A book with no PDF is only an outline, filled with a shadow of its colour. */
function hollowFill(it: Item, C: ShelfPalette): string {
  return hex(mix(spineColor(it), rgb(C.back), 0.62))
}

/** One book standing on a plank, its top-left at (x, y - lift). */
export function drawSpine(paint: Paint, b: BookBox, C: ShelfPalette, lift = 0): void {
  const it = b.item
  const x = b.x
  const y = b.y - lift
  const { w, h } = b
  const dusty = !it.opened && !!it.pdf
  const t = spineTones(it, dusty)
  const hollow = !it.pdf
  if (hollow) {
    // No PDF: just the outline of a book, a reference without the paper.
    paint(x, y, w, h, hollowFill(it, C))
    for (let yy = y; yy < y + h; yy += 2) {
      paint(x, yy, 1, 1, t.light)
      paint(x + w - 1, yy + 1, 1, 1, t.light)
    }
    for (let xx = x; xx < x + w; xx += 2) {
      paint(xx, y, 1, 1, t.light)
      paint(xx + 1, y + h - 1, 1, 1, t.light)
    }
  } else {
    paint(x, y, w, h, t.cloth)
    paint(x, y, 1, h, t.dark) // the gap to the next book
    paint(x + 1, y + 1, 1, h - 2, t.light)
    paint(x + w - 2, y + 1, 1, h - 2, t.band)
    paint(x + w - 1, y, 1, h, t.dark)
    paint(x, y, w, 1, dusty ? '#d2ccc0' : t.light) // dust settles on the tops of books never opened
    if (dusty) {
      paint(x + 2 + ((it.key.length * 3) % Math.max(1, w - 5)), y + 1, 2, 1, '#c4beb2')
      paint(x + 1 + ((it.key.length * 7) % Math.max(1, w - 3)), y + 1, 1, 1, '#bcb6aa')
    }
    paint(x, y + h - 1, w, 1, t.dark)
    // Gilt head bands, or the gold band of a starred book.
    if (it.starred) {
      paint(x + 1, y + 2, w - 2, 1, C.goldLight)
      paint(x + 1, y + 3, w - 2, 2, C.gold)
      paint(x + 1, y + 5, w - 2, 1, C.goldDark)
    } else {
      paint(x + 2, y + 3, w - 4, 1, t.band)
    }
    // The year label: a cream library sticker at the foot.
    const ly = y + h - LABEL_H - 3
    paint(x + 1, ly, w - 2, LABEL_H, C.tag)
    paint(x + 1, ly + LABEL_H - 1, w - 2, 1, C.paperDark)
    paint(x + 1, ly, w - 2, 1, '#fffaf0')
  }
  if (it.retracted) {
    // A red band below the head: withdrawn.
    paint(x + 1, y + 7, w - 2, 5, C.red)
    paint(x + 1, y + 7, w - 2, 1, '#e0675c')
  }
  if (it.read === 'reading') {
    // A ribbon bookmark hanging out of the top, cut on the slant.
    paint(x + 3, y - 4, 2, 6, C.ribbon)
    paint(x + 4, y - 5, 1, 1, C.ribbon)
    paint(x + 4, y - 4, 1, 6, C.ribbonDark)
  }
  if (it.unverified) {
    // A paper slip with a question mark: the details were guessed.
    const tx = x + w - 8
    const ty = y - 9
    paint(tx, ty, 7, 11, C.paperDark)
    paint(tx + 1, ty + 1, 5, 9, C.tag)
    sprite(paint, QMARK, tx + 1, ty + 2, '#a05a12')
  } else if (it.type === 'preprint' && it.publishedVersion) {
    const tx = x + w - 6
    paint(tx, y - 6, 5, 8, C.paperDark)
    paint(tx + 1, y - 5, 3, 6, '#cfe6c8')
  }
}

/** The crisp words on a standing book: name up the spine, year on the label. */
export function spineTexts(b: BookBox, C: ShelfPalette, lift = 0, alpha = 1): TextItem[] {
  const it = b.item
  const y = b.y - lift
  const hollow = !it.pdf
  const t = spineTones(it, !it.opened && !!it.pdf)
  const top = y + (it.starred ? 7 : 5) + (it.retracted ? 7 : 0)
  const out: TextItem[] = []
  const stacked = spineStyle() === 'stacked'
  // The family name: up the spine, or (a reader's choice) upright capitals stacked one under another.
  const name = (x: number, w: number, h: number, color: string, a: number): TextItem =>
    stacked
      ? { text: spineName(it).toLocaleUpperCase(), x, y: top, w, h, size: 12.5, shrink: 9, weight: 700, color, stack: true, alpha: a }
      : { text: spineName(it), x, y: top, w, h, size: 13, shrink: 11, weight: 600, color, rot: true, alpha: a }
  if (hollow) {
    const ink = inkOn(rgb(hollowFill(it, C)))
    out.push(name(b.x + 1, b.w - 2, y + b.h - 4 - top - 12, ink, alpha * 0.85))
    out.push({ text: spineYear(it), x: b.x + 1, y: y + b.h - 14, w: b.w - 2, h: 11, size: 11, min: 9, weight: 600, color: ink, tabular: true, alpha: alpha * 0.85 })
    return out
  }
  const ly = y + b.h - LABEL_H - 3
  out.push(name(b.x + 2, b.w - 4, ly - 1 - top, inkOn(rgb(t.cloth)), alpha))
  // The year is never cut: on a thin spine at a small scale it shrinks to fit instead.
  out.push({ text: spineYear(it), x: b.x + 1, y: ly, w: b.w - 2, h: LABEL_H - 1, size: 11, min: 9, shrink: 5, weight: 600, color: '#2a1f14', tabular: true, alpha })
  return out
}

// ---------- Flat books (cart, table) ----------

export const FLAT_H = 10

/** A flat book's length, from its height when standing. */
export function flatWidth(item: Item): number {
  return bookHeight(item) - 10
}

export function drawFlatBook(paint: Paint, b: BookBox, C: ShelfPalette, dx = 0, dy = 0): void {
  const it = b.item
  const t = spineTones(it, false)
  const x = b.x + dx
  const y = b.y + dy
  const { w, h } = b
  paint(x, y, w, h, t.cloth)
  paint(x, y, w, 1, t.light)
  paint(x, y + h - 1, w, 1, t.dark)
  paint(x, y, 1, h, t.dark)
  paint(x + w - 1, y, 1, h, t.dark)
  paint(x + 2, y + 1, 1, h - 2, t.band)
  paint(x + w - 3, y + 1, 1, h - 2, t.band)
  if (!it.pdf) {
    paint(x + 1, y + 1, w - 2, h - 2, hollowFill(it, C))
    for (let xx = x + 1; xx < x + w - 1; xx += 2) paint(xx, y + 1, 1, 1, t.light)
  }
  if (it.proposedBy) {
    // A little robot sticker: an agent proposed this one.
    const rx = x + w - 10
    paint(rx + 2, y - 2, 1, 1, C.robotEye)
    paint(rx + 2, y - 1, 1, 1, C.robot)
    paint(rx, y, 5, 4, C.robot)
    paint(rx + 1, y + 1, 1, 1, C.robotEye)
    paint(rx + 3, y + 1, 1, 1, C.robotEye)
  }
  if (it.unverified) {
    // A slip sticking out of the end, with a question mark: the details were guessed.
    const tx = x + w - 3
    paint(tx, y + 1, 9, h - 1, C.paperDark)
    paint(tx + 1, y + 1, 8, h - 2, C.tag)
    sprite(paint, QMARK, tx + 4, y + 2, '#a05a12')
  }
}

export function flatTexts(b: BookBox, withYear: boolean, alpha = 1, dx = 0, dy = 0): TextItem[] {
  const it = b.item
  const t = spineTones(it, false)
  const name = withYear ? `${spineName(it)} ${spineYear(it)}` : spineName(it)
  return [{ text: name, x: b.x + dx + 4, y: b.y + dy + 1, w: b.w - 8, h: b.h - 2, size: 11, min: 9, weight: 600, color: inkOn(rgb(it.pdf ? t.cloth : hollowFill(it, palette()))), alpha: it.pdf ? alpha : alpha * 0.85 }]
}

/** A shade darker, for shadows painted with solid pixels. */
export function darken(c: string, t: number): string {
  return hex(mix(rgb(c), [0, 0, 0], t))
}
