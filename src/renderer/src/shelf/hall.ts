// The hall: the library seen from its main aisle. You face the end panels of tall stacks, one per collection,
// with aisles between them running back into the gloom. Every stack is the same length (the count on its card
// says how big the collection is); its books show along one side of the aisle and fill in as it grows. Each
// group of stacks (Projects, Reading…) hangs its sign above; the New arrivals cart waits on the left; an
// ornate red runner lies down the main aisle.
import { Item, LibrarySnapshot } from '../../../shared/types'
import { BookBox, drawFlatBook, FLAT_H, flatTexts, flatWidth } from './books'
import { Bitmap } from './bitmap'
import { brassCard, chains, signPlate } from './furniture'
import { BLACK, gradient, NIGHT, pool } from './light'
import { onCart, plural, stackGroups, StackSpec } from './order'
import { hex, inkOn, mix, rgb, RGB, ShelfPalette, spineColor } from './palette'
import * as P from './props'
import { Box, DrawState, outline, seed } from './scene'
import { artWidth, TextItem } from './text'

export const PANEL_W = 66
const GAP = 42
const GROUP_GAP = 30
const ROWS = 5 // shelves down a stack's side
const DEPTH = 120 // every stack runs the same way back
const SLOT = 4 // depth one book takes on a stack's side, so a row holds DEPTH / SLOT books
const F = 64 // perspective: a stack's far end at depth z looks F/(F+z) as big

export interface StackBox extends Box {
  spec: StackSpec
  index: number
  depth: number
  card: Box
  look: number // chooses this stack end's carving, crown and wood, the same every time
}

/** The New arrivals truck: its box (SIZE.cart) and the tray surfaces the books lie on. */
export interface CartFrame {
  x: number
  w: number
  topTray: number
  lowTray: number
  ground: number
  body: Box
}

export interface Gap {
  x0: number
  x1: number
  left: StackBox | null
  right: StackBox | null
}

export interface CartBox extends Box, CartFrame {
  books: BookBox[]
  more: number
  count: number
}

export interface Hall {
  kind: 'hall'
  W: number
  H: number
  floorLine: number
  floorY: number
  top: number // top of the stack ends
  eye: number
  zBack: number
  stacks: StackBox[]
  gaps: Gap[]
  signs: { box: Box; text: string; target: string | null }[]
  cart: CartBox
  rug: Box
  /** A chalkboard on an easel beside the cart, when the library has no books yet. */
  board: Box | null
}

export function layoutHall(snap: LibrarySnapshot | null, viewW: number, H: number, override?: { id: string; keys: string[] } | null): Hall {
  const floorLine = H - 66
  const panelH = Math.max(150, Math.min(220, floorLine - 70))
  const top = floorLine - panelH
  const eye = floorLine - Math.round(panelH * 0.6)

  // ---------- The cart, far left ----------
  const inbox = (snap?.items ?? []).filter(onCart).sort((a, b) => a.added.localeCompare(b.added))
  const cx = 18
  const cw = P.SIZE.cart.w
  const ground = floorLine + 28
  const body: Box = { x: cx, y: ground - P.SIZE.cart.h, w: cw, h: P.SIZE.cart.h }
  const trays = P.cartShelves(body)
  const frame: CartFrame = { x: cx, w: cw, topTray: trays[0].y, lowTray: trays[1].y, ground, body }
  const books: BookBox[] = []
  const put = (tray: { x0: number; x1: number; y: number }, max: number, from: number): number => {
    let n = from
    for (let k = 0; k < max && n < inbox.length; k++, n++) {
      const it = inbox[inbox.length - 1 - n] // newest on top of the pile
      const w = Math.min(flatWidth(it), tray.x1 - tray.x0 - 2)
      const jig = ((n * 5) % 5) - 2
      books.push({ item: it, x: tray.x0 + Math.floor((tray.x1 - tray.x0 - w) / 2) + jig, y: tray.y - (k + 1) * FLAT_H, w, h: FLAT_H })
    }
    return n
  }
  // Fill from the bottom of each pile up; the top tray holds more.
  const nTop = put(trays[0], 5, 0)
  const n = put(trays[1], 2, nTop)
  const pileTop = Math.min(body.y, ...books.map((b) => b.y))
  const cartBox: CartBox = { ...frame, y: pileTop, h: ground - pileTop, books, more: inbox.length - n, count: inbox.length }

  // ---------- Stacks ----------
  const groups = stackGroups(snap, override)
  const stacks: StackBox[] = []
  const gaps: Gap[] = []
  const signs: Hall['signs'] = []
  const cartSignW = Math.max(P.SIZE.hangingSign.w, artWidth(`New arrivals  ${inbox.length}`, 14, 650) + 22)
  signs.push({ box: { x: cx + Math.floor((cw - cartSignW) / 2) + 4, y: Math.max(6, pileTop - 34 - P.SIZE.hangingSign.h), w: cartSignW, h: P.SIZE.hangingSign.h }, text: inbox.length ? `New arrivals · ${inbox.length}` : 'New arrivals', target: 'cart' })
  let x = cx + cw + 14
  let board: Box | null = null
  if (snap && !snap.items.length) {
    const bw = 156
    const bh = 66
    board = { x: x + 18, y: floorLine - 86, w: bw, h: bh }
    x += bw + 40
  }
  let prev: StackBox | null = null
  let maxDepth = 0
  groups.forEach((g, gi) => {
    const gapW = GAP + (gi > 0 ? GROUP_GAP : 0)
    const first = stacks.length
    for (const spec of g.stacks) {
      const gx0 = x
      x += stacks.length === first ? gapW : GAP
      const depth = DEPTH
      maxDepth = Math.max(maxDepth, depth)
      const look = seed(String(spec.id ?? spec.name))
      const s: StackBox = { x, y: top, w: PANEL_W, h: panelH, spec, index: stacks.length, depth, look, card: { x: x + 6, y: top + 13, w: PANEL_W - 12, h: 44 } }
      gaps.push({ x0: gx0, x1: x, left: prev, right: s })
      stacks.push(s)
      prev = s
      x += PANEL_W
    }
    const a = stacks[first]
    const b = stacks[stacks.length - 1]
    const span = b.x + b.w - a.x
    const w = Math.max(P.SIZE.hangingSign.w, artWidth(g.row, 15, 650) + 26)
    signs.push({ box: { x: a.x + Math.floor((span - w) / 2), y: Math.max(6, top - 18 - P.SIZE.hangingSign.h), w, h: P.SIZE.hangingSign.h }, text: g.row, target: null })
  })
  gaps.push({ x0: x, x1: x + GAP, left: prev, right: null })
  x += GAP + 22
  const W = Math.max(viewW, x)
  const rug: Box = { x: 8, y: floorLine + 16, w: W - 16, h: 30 }
  return { kind: 'hall', W, H, floorLine, floorY: floorLine + 38, top, eye, zBack: Math.max(160, maxDepth + 50), stacks, gaps, signs, cart: cartBox, rug, board }
}

// ---------- Drawing ----------

/** The side of a stack seen down the aisle beside it, receding toward the aisle's vanishing point. */
function sideFace(bm: Bitmap, h: Hall, s: StackBox, edge: number, vp: number, C: ShelfPalette, dim: boolean): void {
  const deep = mix(rgb(C.woodDark), BLACK, 0.45)
  const sFar = F / (F + s.depth)
  const dir = edge < vp ? 1 : -1
  const rowH = (h.floorLine - s.y - 8) / ROWS
  // Books fill the side from the front: book k stands in row k % ROWS, k / ROWS slots back.
  const wood = rgb(C.woodDark)
  const plankC = rgb(C.wood)
  const back = rgb(C.back)
  const cache = new Map<number, RGB>()
  const bookColor = (k: number, j: number): RGB | null => {
    const it: Item | undefined = s.spec.items[j * ROWS + k]
    if (!it) return null
    const key = k * 10000 + j
    let c = cache.get(key)
    if (!c) cache.set(key, (c = spineColor(it)))
    return c
  }
  const countBased = !s.spec.items.length && s.spec.count > 0
  let prevJ = -1
  for (let i = 0; ; i++) {
    const x = edge + dir * i + (dir < 0 ? -1 : 0)
    const sc = (x + 0.5 - vp) / (edge - vp)
    if (sc < sFar || sc > 1.0001 || x < 0 || x >= bm.w) break
    const z = F * (1 / sc - 1)
    const fog = Math.min(0.6, 0.08 + (0.45 * z) / s.depth) + (dim ? 0.15 : 0)
    const yt = Math.round(h.eye + (s.y + 6 - h.eye) * sc)
    const yb = Math.round(h.eye + (h.floorLine - h.eye) * sc)
    const j = Math.floor(z / SLOT)
    const seam = prevJ >= 0 && prevJ !== j
    prevJ = j
    for (let y = yt; y < yb; y++) {
      const y0 = h.eye + (y + 0.5 - h.eye) / sc
      const rel = y0 - s.y - 6
      let c: RGB
      if (rel < 3) c = wood
      else if (y0 > h.floorLine - 8) c = wood // plinth
      else {
        const k = Math.floor(rel / rowH)
        const f = (rel - k * rowH) / rowH
        if (f > 0.9) c = plankC
        else if (f < 0.2) c = back
        else {
          const bc = countBased ? (j * ROWS + k < s.spec.count ? spineColor({ key: `${s.spec.name}${k}-${j}` } as Item) : null) : bookColor(k, j)
          c = bc ? (seam ? mix(bc, BLACK, 0.35) : bc) : back
        }
      }
      bm.blend(x, y, 1, 1, c, 1)
      bm.blend(x, y, 1, 1, deep, fog)
    }
  }
  // The far end of the stack.
  const xf = Math.round(vp + (edge - vp) * sFar) - (dir < 0 ? 1 : 0)
  const yt = Math.round(h.eye + (s.y - h.eye) * sFar)
  const yb = Math.round(h.eye + (h.floorLine - h.eye) * sFar)
  bm.blend(xf, yt, 1, yb - yt, mix(rgb(C.wood), deep, 0.5), 1)
}

/** The floor of an aisle, from the hall's front edge back to where the stacks end: boards running back toward
 *  the vanishing point, darker with distance, so the side above it stands on something. */
function aisleFloor(bm: Bitmap, h: Hall, g: Gap, vp: number, C: ShelfPalette): void {
  const sFar = F / (F + DEPTH)
  const yBack = Math.round(h.eye + (h.floorLine - h.eye) * sFar)
  const base = rgb(C.floor)
  const board = mix(base, rgb(C.woodDark), 0.25)
  const seamC = mix(base, BLACK, 0.4)
  const deep = mix(rgb(C.woodDark), BLACK, 0.5)
  const BOARD = 7 // board width at the front edge
  const x0 = Math.round(g.x0)
  const x1 = Math.round(g.x1)
  for (let y = yBack; y < h.floorLine; y++) {
    const sc = (y + 0.5 - h.eye) / (h.floorLine - h.eye)
    const z = F * (1 / sc - 1)
    const fog = Math.min(0.62, 0.12 + (0.5 * z) / DEPTH)
    const scNext = (y + 1.5 - h.eye) / (h.floorLine - h.eye)
    const zNext = F * (1 / scNext - 1)
    for (let x = x0; x < x1; x++) {
      const u = vp + (x + 0.5 - vp) / sc // where this pixel's board is at the front edge
      const uNext = vp + (x + 1.5 - vp) / sc
      const k = Math.floor(u / BOARD)
      let c = k & 1 ? board : base
      if (Math.floor(uNext / BOARD) !== k) c = seamC
      else {
        const off = ((k * 37) % 24) / 24
        if (Math.floor(z / 24 + off) !== Math.floor(zNext / 24 + off)) c = seamC
      }
      bm.blend(x, y, 1, 1, c, 1)
      bm.blend(x, y, 1, 1, deep, fog)
    }
  }
  // Where the floor meets the far wall, in shadow.
  bm.blend(x0, yBack - 1, x1 - x0, 2, BLACK, 0.3)
}

/** Each stack shows the side that faces the middle of the hall, down the aisle beside it, in one-point perspective:
 *  left of the middle a stack shows its right side running back to the right, and the mirror image right of it.
 *  Where two sides face each other across the aisle in the middle, both show, meeting at the aisle's centre.
 *  The sides stand in the room like the rest of the stack: the hall's wall shows above the aisle floor. */
function aisles(bm: Bitmap, h: Hall, C: ShelfPalette, s: DrawState): void {
  const mid = h.W / 2
  const dim = (st: StackBox): boolean => s.searching && !(s.hits.get(String(st.spec.id)) ?? 0)
  for (const g of h.gaps) {
    const L = g.left && g.left.x + g.left.w / 2 < mid ? g.left : null
    const R = g.right && g.right.x + g.right.w / 2 >= mid ? g.right : null
    if (!L && !R) continue
    const centre = (g.x0 + g.x1) / 2
    const vpL = R ? centre : g.x1 - 2
    const vpR = L ? centre : g.x0 + 2
    aisleFloor(bm, h, g, L ? vpL : vpR, C)
    if (L) sideFace(bm, h, L, g.x0, vpL, C, dim(L))
    if (R) sideFace(bm, h, R, g.x1, vpR, C, dim(R))
  }
}

/** Enamel colours for each collection's band, finial and medallion: deep, library-like, distinct. */
const ENAMEL = ['#8e2f2b', '#2f5e45', '#2c4a7a', '#a8772a', '#2d6b6e', '#6a3a63', '#4a5560', '#7a4a2a']
export const enamelOf = (look: number): string => ENAMEL[(look >>> 11) % ENAMEL.length]

/** Wood tones a shade apart, so neighbouring stacks don't look stamped from one mould. */
export function woodFor(C: ShelfPalette, look: number): { wood: string; top: string; dark: string } {
  const t = [0, 0.07, -0.05, 0.12][look % 4]
  const shift = (c: string): string => hex(t >= 0 ? mix(rgb(c), rgb(C.woodDark), t) : mix(rgb(c), rgb(C.woodTop), -t))
  return { wood: shift(C.wood), top: shift(C.woodTop), dark: C.woodDark }
}

/** The carving on a stack end's lower panel: a diamond, an oval, a rosette or crossed ribs. */
function carving(paint: (x: number, y: number, w: number, h: number, c: string) => void, kind: number, cx: number, cy: number, wd: { top: string; dark: string }): void {
  const lo = wd.dark
  const hi = wd.top
  if (kind === 0) {
    for (let k = 0; k < 7; k++) {
      paint(cx - k, cy - 7 + k, 1, 1, lo)
      paint(cx + k, cy - 7 + k, 1, 1, hi)
      paint(cx - k, cy + 7 - k, 1, 1, lo)
      paint(cx + k, cy + 7 - k, 1, 1, hi)
    }
  } else if (kind === 1) {
    // An oval medallion.
    for (let a = 0; a < 48; a++) {
      const th = (a / 48) * Math.PI * 2
      const px = Math.round(cx + Math.cos(th) * 7)
      const py = Math.round(cy + Math.sin(th) * 10)
      paint(px, py, 1, 1, Math.sin(th) + Math.cos(th) > 0 ? hi : lo)
    }
    paint(cx - 1, cy - 1, 3, 3, lo)
    paint(cx, cy, 1, 1, hi)
  } else if (kind === 2) {
    // A rosette: four petals round a boss.
    for (const [dx, dy] of [[0, -4], [4, 0], [0, 4], [-4, 0]]) {
      paint(cx + dx - 1, cy + dy - 1, 3, 3, lo)
      paint(cx + dx - 1, cy + dy - 1, 2, 1, hi)
    }
    paint(cx - 1, cy - 1, 3, 3, hi)
    paint(cx, cy, 1, 1, lo)
  } else {
    // Two ribs with a bead between.
    paint(cx - 9, cy - 5, 19, 1, lo)
    paint(cx - 9, cy - 4, 19, 1, hi)
    paint(cx - 9, cy + 4, 19, 1, lo)
    paint(cx - 9, cy + 5, 19, 1, hi)
    paint(cx - 1, cy - 1, 3, 3, lo)
    paint(cx - 1, cy - 1, 2, 1, hi)
  }
}

/** A medallion's letter: the first letter of the first word that starts with one ("4D-STEM & microscopy" → M). */
export function initialOf(name: string): string {
  for (const word of name.split(/\s+/)) if (/^\p{L}/u.test(word)) return word[0].toLocaleUpperCase()
  return name.match(/\p{L}/u)?.[0]?.toLocaleUpperCase() ?? '·'
}

export function endPanel(bm: Bitmap, st: StackBox, C: ShelfPalette, s: DrawState): TextItem[] {
  const hits = s.hits.get(String(st.spec.id)) ?? 0
  const dimmed = s.searching && !hits
  const paint = dimmed ? bm.paintDim : bm.paint
  const { x, y, w, h } = st
  const wd = woodFor(C, st.look)
  const crownKind = (st.look >>> 3) % 3 // flat, a raised centre, or a scrolled pediment
  const carve = (st.look >>> 5) % 4
  const twin = (st.look >>> 7) % 3 === 0 // two stacked panels instead of one
  // Body.
  paint(x, y + 6, w, h - 6, wd.wood)
  paint(x, y + 6, 1, h - 6, wd.dark)
  paint(x + 1, y + 6, 1, h - 6, wd.top)
  paint(x + w - 2, y + 6, 2, h - 6, wd.dark)
  // Crown.
  paint(x - 3, y, w + 6, 1, wd.dark)
  paint(x - 3, y + 1, w + 6, 1, wd.top)
  paint(x - 3, y + 2, w + 6, 2, wd.wood)
  paint(x - 2, y + 4, w + 4, 1, wd.dark)
  paint(x - 1, y + 5, w + 2, 1, wd.top)
  paint(x, y + 6, w, 1, wd.dark)
  if (crownKind === 1) {
    paint(x + 14, y - 3, w - 28, 1, wd.dark)
    paint(x + 14, y - 2, w - 28, 2, wd.top)
  } else if (crownKind === 2) {
    const cx = x + Math.floor(w / 2)
    for (let k = 0; k < 6; k++) {
      paint(cx - 12 + k * 2, y - 1 - k, 24 - k * 4, 1, k === 5 ? wd.dark : wd.top)
    }
    paint(cx - 1, y - 8, 3, 2, C.brass)
  }
  // The collection's enamel: a band under the crown and a finial on top.
  const en = enamelOf(st.look)
  const enLight = hex(mix(rgb(en), [255, 255, 255], 0.25))
  paint(x + 2, y + 6, w - 4, 1, C.brassDark)
  paint(x + 2, y + 7, w - 4, 4, en)
  paint(x + 2, y + 7, w - 4, 1, enLight)
  paint(x + 2, y + 11, w - 4, 1, C.brass)
  const fx = x + Math.floor(w / 2)
  const fy = crownKind === 2 ? y - 8 : crownKind === 1 ? y - 3 : y
  paint(fx - 1, fy - 2, 3, 2, C.brassDark)
  paint(fx - 2, fy - 7, 5, 5, en)
  paint(fx - 1, fy - 8, 3, 1, en)
  paint(fx - 1, fy - 6, 1, 2, enLight)
  paint(fx, fy - 10, 1, 2, C.brass)
  // Shade toward the floor, a highlight where the lamp catches the top.
  gradient(bm, x, w, y + h - 9, Math.round(h * 0.45), BLACK, dimmed ? 0.1 : 0.22, 4, false)
  // The brass card holder.
  const lit = s.target === `s${st.index}` || s.hover === `s${st.index}`
  const card = brassCard(paint, { x: st.card.x, y: st.card.y, w: st.card.w, h: st.card.h }, C, lit ? C.brassLight : null)
  // Raised, carved panels below.
  const py = st.card.y + st.card.h + 21
  const pb = y + h - 14
  const px = x + 9
  const pw = w - 18
  const panel = (y0: number, y1: number): void => {
    if (y1 - y0 <= 20) return
    paint(px, y0, pw, y1 - y0, wd.dark)
    paint(px + 1, y0 + 1, pw - 1, y1 - y0 - 1, wd.top)
    paint(px + 1, y0 + 1, pw - 2, y1 - y0 - 2, wd.wood)
    paint(px + 4, y0 + 4, pw - 8, y1 - y0 - 8, wd.dark)
    paint(px + 5, y0 + 5, pw - 9, y1 - y0 - 9, wd.top)
    paint(px + 5, y0 + 5, pw - 10, y1 - y0 - 10, wd.wood)
    carving(paint, carve, px + Math.floor(pw / 2), y0 + Math.floor((y1 - y0) / 2), wd)
  }
  if (twin && pb - py > 70) {
    const mid = py + Math.floor((pb - py) * 0.42)
    panel(py, mid - 2)
    panel(mid + 2, pb)
  } else panel(py, pb)
  // Plinth.
  paint(x - 1, y + h - 8, w + 2, 1, wd.top)
  paint(x - 1, y + h - 7, w + 2, 6, wd.dark)
  paint(x - 1, y + h - 1, w + 2, 1, hex(mix(rgb(C.woodDark), BLACK, 0.3)))

  const ink = '#2a1f14'
  const alpha = dimmed ? 0.5 : 1
  const out: TextItem[] = [
    { text: st.spec.name, x: card.x + 2, y: card.y + 2, w: card.w - 4, h: 25, size: 13, weight: 650, color: ink, lines: 2, alpha },
    { text: plural(st.spec.count, 'paper'), x: card.x + 2, y: card.y + 28, w: card.w - 4, h: 10, size: 11, weight: 500, color: '#6e5c46', alpha }
  ]
  if (st.spec.project) out.push(...signPlate(paint, st.spec.project, { x: x + 6, y: st.card.y + st.card.h + 4, w: w - 12, h: 12 }, C))
  else {
    // A reading collection's engraved brass medallion with its initial: plain brass, the letter cut into it, so
    // it can't be mistaken for the match count's coloured tab.
    const mx = x + Math.floor(w / 2) - 7
    const my = st.card.y + st.card.h + 3
    paint(mx + 2, my, 11, 15, C.brassDark)
    paint(mx, my + 2, 15, 11, C.brassDark)
    paint(mx + 1, my + 1, 13, 13, C.brassDark)
    paint(mx + 2, my + 1, 11, 13, C.brass)
    paint(mx + 1, my + 2, 13, 11, C.brass)
    // A bevel: lit along the top left, in shade along the bottom right.
    paint(mx + 3, my + 1, 9, 1, C.brassLight)
    paint(mx + 1, my + 3, 1, 9, C.brassLight)
    paint(mx + 3, my + 13, 9, 1, hex(mix(rgb(C.brassDark), rgb(C.brass), 0.5)))
    paint(mx + 13, my + 3, 1, 9, hex(mix(rgb(C.brassDark), rgb(C.brass), 0.5)))
    out.push({ text: initialOf(st.spec.name), x: mx + 1, y: my + 1, w: 13, h: 13, size: 15, min: 11, weight: 750, color: '#4a3412', alpha })
  }
  if (hits) {
    // How many matched, on a tab clipped to the card.
    const label = String(hits)
    const bw = Math.max(13, artWidth(label, 11, 700) + 7)
    const bx = x + w - bw - 2
    const by = st.card.y - 7
    bm.paint(bx, by, bw, 11, C.accent)
    bm.paint(bx, by + 11, bw, 1, hex(mix(rgb(C.accent), BLACK, 0.3)))
    out.push({ text: label, x: bx, y: by, w: bw, h: 11, size: 11, min: 10, weight: 700, color: inkOn(rgb(C.accent)), tabular: true })
  }
  if (s.target === `s${st.index}`) outline(bm.paint, { x: x - 3, y, w: w + 6, h }, C.accent)
  return out
}

export function drawHall(bm: Bitmap, h: Hall, C: ShelfPalette, s: DrawState): TextItem[] {
  const paint = bm.paint
  bm.setDim(C.aisleDeep, 0.5)
  P.hallWall(paint, C, { x: 0, y: 0, w: h.W, h: h.floorLine }, s.night)
  // Gloom gathers up toward the ceiling.
  gradient(bm, 0, h.W, 0, Math.min(90, h.top), BLACK, s.night ? 0.45 : 0.28, 5)
  aisles(bm, h, C, s)
  P.hallFloor(paint, C, { x: 0, y: h.floorLine, w: h.W, h: h.H - h.floorLine })
  // Shadows of the stacks on the floor, deep at the aisles' mouths.
  bm.blend(0, h.floorLine, h.W, 2, BLACK, 0.18)
  P.rug(paint, C, h.rug, { left: true, right: true })

  const texts: TextItem[] = []
  for (const st of h.stacks) texts.push(...endPanel(bm, st, C, s))

  // Light: a lamp above each stack end, pooling on the runner.
  const warm = rgb(C.warm)
  for (const st of h.stacks) {
    const cx = st.x + st.w / 2
    pool(bm, cx, h.floorLine + 22, 56, 16, warm, s.night ? 0.26 : 0.16, 4, { y0: h.floorLine, y1: h.H })
    pool(bm, cx, st.card.y + 20, 44, 52, warm, s.night ? 0.16 : 0.08, 3)
  }
  pool(bm, h.cart.x + h.cart.w / 2, h.floorLine + 24, 70, 18, warm, s.night ? 0.26 : 0.16, 4, { y0: h.floorLine, y1: h.H })
  if (s.night) bm.blend(0, 0, h.W, h.H, NIGHT, 0.12)

  // Hanging signs.
  for (const sg of h.signs) {
    const b = sg.box
    chains(paint, b.x + 6, b.x + b.w - 7, 0, b.y, C)
    P.hangingSign(paint, C, b)
    const lit = sg.target && (s.hover === sg.target || s.target === sg.target)
    const face = P.hangingSignFace(b)
    if (lit) outline(paint, face, C.accent)
    texts.push({ text: sg.text, x: face.x, y: face.y, w: face.w, h: face.h, size: sg.target ? 14 : 15, weight: 650, color: C.ink })
  }

  if (h.board) texts.push(...easelBoard(bm, h.board, h.floorLine + 14, C))

  // The cart and its piles.
  const k = h.cart
  bm.blend(k.x + 2, k.ground - 2, k.w - 2, 3, BLACK, 0.3)
  P.cart(paint, C, k.body)
  for (const b of k.books) {
    if (s.hidden.has(b.item.key)) continue
    const dimmed = s.searching && s.dim(b.item)
    drawFlatBook(dimmed ? bm.paintDim : paint, b, C)
    texts.push(...flatTexts(b, false, dimmed ? 0.45 : 1))
    if (s.selected.has(b.item.key)) outline(paint, b, C.accent)
  }
  P.cart(paint, C, k.body, { front: true })
  if (k.more > 0) {
    const t = `+${Math.min(999, k.more)}`
    const tw = artWidth(t, 11, 700) + 8
    const tx = k.x + k.w - tw - 8
    const ty = k.lowTray - 13
    paint(tx, ty, tw, 12, C.paperDark)
    paint(tx + 1, ty + 1, tw - 2, 10, C.tag)
    texts.push({ text: t, x: tx, y: ty + 1, w: tw, h: 10, size: 11, min: 10, weight: 700, color: '#2a1f14', tabular: true })
  }
  if (s.target === 'cart' || s.hover === 'cart') outline(paint, { x: k.x - 1, y: k.body.y - 1, w: k.w + 2, h: k.ground - k.body.y + 1 }, C.accent)
  if (s.searching && s.cartHits) {
    const label = String(s.cartHits)
    const bw = Math.max(13, artWidth(label, 11, 700) + 7)
    const bx = k.x + k.w - bw
    const by = Math.min(k.body.y, k.y) - 13
    paint(bx, by, bw, 11, C.accent)
    texts.push({ text: label, x: bx, y: by, w: bw, h: 11, size: 11, min: 10, weight: 700, color: inkOn(rgb(C.accent)), tabular: true })
  }
  return texts
}

/** A chalkboard on an easel standing on the floor (feet at `foot`), with the empty library's words in chalk. */
function easelBoard(bm: Bitmap, n: Box, foot: number, C: ShelfPalette): TextItem[] {
  const paint = bm.paint
  // Legs: two splayed at the front, one behind.
  const legs = (x0: number, x1: number, c: string): void => {
    const top = n.y + 6
    for (let y = top; y < foot; y++) {
      const t = (y - top) / (foot - top)
      paint(Math.round(x0 + (x1 - x0) * t), y, 2, 1, c)
    }
  }
  legs(n.x + Math.floor(n.w / 2) - 1, n.x + Math.floor(n.w / 2) - 1, hex(mix(rgb(C.woodDark), BLACK, 0.3)))
  bm.blend(n.x + 4, foot - 1, n.w - 8, 2, BLACK, 0.25)
  bm.blend(n.x + 2, n.y + 3, n.w, n.h, BLACK, 0.25)
  paint(n.x, n.y, n.w, n.h, C.woodDark)
  paint(n.x + 1, n.y + 1, n.w - 2, n.h - 2, C.wood)
  paint(n.x + 1, n.y + 1, n.w - 2, 1, C.woodTop)
  const slate: RGB = C.dark ? [38, 48, 44] : [46, 60, 54]
  paint(n.x + 3, n.y + 3, n.w - 6, n.h - 8, hex(slate))
  for (let k = 0; k < 11; k++) {
    const sx = n.x + 6 + ((k * 37) % (n.w - 16))
    const sy = n.y + 5 + ((k * 19) % (n.h - 14))
    paint(sx, sy, 3 + (k % 3), 1, hex(mix(slate, [220, 220, 210], 0.12)))
  }
  // The chalk ledge, with a stub of chalk.
  paint(n.x - 2, n.y + n.h - 5, n.w + 4, 1, C.woodTop)
  paint(n.x - 2, n.y + n.h - 4, n.w + 4, 3, C.wood)
  paint(n.x - 2, n.y + n.h - 1, n.w + 4, 1, C.woodDark)
  paint(n.x + n.w - 24, n.y + n.h - 7, 6, 2, '#efeee6')
  legs(n.x + 10, n.x + 2, C.woodDark)
  legs(n.x + n.w - 12, n.x + n.w - 4, C.woodDark)
  const chalk = '#ecebe2'
  return [
    { text: 'No books in this library yet', x: n.x + 8, y: n.y + 6, w: n.w - 16, h: 14, size: 13, weight: 650, color: chalk, align: 'left' },
    { text: 'Drop PDFs anywhere. They wait on the New arrivals cart until you file them.', x: n.x + 8, y: n.y + 21, w: n.w - 16, h: n.h - 30, size: 12, weight: 500, color: chalk, alpha: 0.9, lines: 3, align: 'left', leading: 1.12 }
  ]
}

/** The stack end (or the aisle just beside it) under an art pixel. */
export function stackAt(h: Hall, x: number, y: number): StackBox | null {
  if (y < h.top - 4 || y > h.floorLine + 10) return null
  for (const s of h.stacks) if (x >= s.x - 8 && x < s.x + s.w + 8) return s
  return null
}

export function onCartAt(h: Hall, x: number, y: number): boolean {
  const k = h.cart
  return x >= k.x - 2 && x < k.x + k.w + 2 && y >= k.y - 4 && y < k.ground
}
