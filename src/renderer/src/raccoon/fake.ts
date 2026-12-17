// Fake scenes for the raccoon lab and tests, at the Shelf view's scale (books 44–60 px tall and 16–20
// wide, planks 64 px apart, the raccoon 48 px): the hall of stack ends with the cart on the far left,
// a collection's room with bookcases, a lamp and a door, and the triage room with a table and crates.
import type { Plank, StageGeometry } from '../contracts'
import type { Item } from '../../../shared/types'
import type { Box, StageExtras } from './steps'

export interface FakeBook {
  x: number
  y: number
  w: number
  h: number
  item: Item
  color: string
}

export type Decor = { kind: 'window' | 'lamp' | 'armchair' | 'plant' | 'door' | 'table' | 'crate' | 'stack' | 'sign'; box: Box; name?: string }

export interface FakeLibrary {
  scene: StageGeometry['scene']
  geometry: StageGeometry & StageExtras
  /** the wall/floor line, the rug band */
  wallY: number
  rug: { x0: number; x1: number; y: number; h: number } | null
  cases: Box[]
  books: FakeBook[]
  decor: Decor[]
}

const CLOTH = ['#7c3632', '#36604a', '#30446c', '#b28c3e', '#326e70', '#64426a', '#a25836', '#72703e', '#566480', '#aa6c6a', '#4a5836', '#845e3a', '#788e72', '#702a44', '#d6c6a4', '#8c9eb0']

function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface FakeOptions {
  scene?: StageGeometry['scene']
  width?: number
  height?: number
  cases?: number
  seed?: number
}

function nearest(books: FakeBook[]) {
  return (x: number, y: number) => {
    let best: FakeBook | null = null
    let score = Infinity
    for (const b of books) {
      const s = Math.abs(b.y + b.h - y) * 2 + Math.abs(b.x + b.w / 2 - x)
      if (s < score) (score = s), (best = b)
    }
    return best ? { x: best.x, y: best.y, w: best.w, h: best.h, item: best.item } : null
  }
}

function fillPlank(p: Plank, r: () => number, books: FakeBook[], key: { k: number }, lying = false): void {
  let bx = p.x0 + 2
  while (bx < p.x1 - 18) {
    const w = 16 + Math.floor(r() * 5)
    const h = lying ? 8 : 44 + Math.floor(r() * 17)
    const id = `book${key.k++}`
    const item = { key: id, type: 'article', title: id, authors: [], tags: [], collections: [], added: '', read: 'unread', opened: r() < 0.6 } as unknown as Item
    books.push({ x: bx, y: p.y - h, w: lying ? w + 10 : w, h, item, color: CLOTH[Math.floor(r() * CLOTH.length)] })
    bx += (lying ? w + 14 : w) + (r() < 0.12 ? 4 : 0)
  }
}

/** A fake scene. The default is a room. */
export function fakeLibrary(opts: FakeOptions = {}): FakeLibrary {
  const scene = opts.scene ?? 'room'
  const W = opts.width ?? 720
  const H = opts.height ?? 360
  const wallY = H - 60
  const floorY = H - 26
  const r = rng(opts.seed ?? 7)
  const planks: Plank[] = []
  const tops: Plank[] = []
  const books: FakeBook[] = []
  const cases: Box[] = []
  const decor: Decor[] = []
  const key = { k: 0 }
  let cart: StageGeometry['cart'] = null
  let door: StageGeometry['door'] = null
  const signs: StageGeometry['signs'] = []
  const extras: StageExtras = {}
  let rug: FakeLibrary['rug'] = null

  if (scene === 'hall') {
    // stack ends with aisles between, the cart on the far left, a runner down the main aisle
    cart = { x: 12, y: floorY - 62, w: 80, h: 62 }
    const n = opts.cases ?? 6
    for (let i = 0; i < n; i++) {
      const x = 130 + i * 100
      if (x + 60 > W - 8) break
      const top = 40 + (i % 3) * 6
      const box = { x, y: top, w: 60, h: wallY - top }
      decor.push({ kind: 'stack', box, name: i < 2 ? `Project ${i + 1}` : `Reading ${i - 1}` })
      tops.push({ x0: x, x1: x + 60, y: top })
      if (i < 2) signs.push({ ...box, unpushed: i === 1 })
    }
    rug = { x0: 0, x1: W, y: wallY + 10, h: 30 }
    extras.rug = { x0: 0, x1: W }
  } else if (scene === 'room') {
    door = { x: 22, y: wallY - 60, w: 30, h: 60 }
    decor.push({ kind: 'door', box: door })
    const n = opts.cases ?? 3
    const xs = [86, 228, 470, 612].slice(0, n)
    for (const x of xs) {
      const cw = 128
      if (x + cw > W - 6) break
      const top = 36
      cases.push({ x, y: top, w: cw, h: wallY - top })
      tops.push({ x0: x - 2, x1: x + cw + 2, y: top })
      for (let py = top + 72; py <= wallY - 4; py += 64) {
        const p = { x0: x + 6, x1: x + cw - 6, y: py }
        planks.push(p)
        fillPlank(p, r, books, key)
      }
    }
    if (W >= 600) {
      extras.lamp = { x: 372, y: wallY - 64, w: 18, h: 64 }
      decor.push({ kind: 'window', box: { x: 398, y: 120, w: 40, h: 56 } })
      decor.push({ kind: 'lamp', box: extras.lamp })
      decor.push({ kind: 'armchair', box: { x: 404, y: wallY - 36, w: 40, h: 36 } })
    }
    if (cases.length) signs.push({ x: cases[0].x + 24, y: 14, w: 80, h: 16, unpushed: true })
    rug = { x0: 150, x1: Math.min(W - 40, 560), y: wallY + 10, h: 26 }
    extras.rug = { x0: rug.x0, x1: rug.x1 }
  } else {
    door = { x: 22, y: wallY - 60, w: 30, h: 60 }
    decor.push({ kind: 'door', box: door })
    const table = { x: 190, y: floorY - 34, w: 130, h: 34 }
    decor.push({ kind: 'table', box: table })
    extras.table = table
    const tp = { x0: table.x + 4, x1: table.x + table.w - 4, y: table.y }
    planks.push(tp)
    fillPlank(tp, r, books, key, true)
    extras.crates = []
    for (let i = 0; i < 6; i++) {
      const x = 360 + i * 56
      if (x + 44 > W - 6) break
      const c = { x, y: wallY - 30, w: 44, h: 30 }
      extras.crates.push(c)
      decor.push({ kind: 'crate', box: c, name: ['Thesis', 'Methods', 'Reading', 'Detectors', 'Later', 'Misc'][i] })
    }
    rug = { x0: 120, x1: 360, y: wallY + 10, h: 24 }
    extras.rug = { x0: rug.x0, x1: rug.x1 }
  }

  const geometry: StageGeometry & StageExtras = {
    scene,
    width: W,
    height: H,
    floorY,
    planks,
    bookcaseTops: tops,
    cart,
    signs,
    door,
    bookNear: books.length ? nearest(books) : () => null,
    ...extras
  }
  return { scene, geometry, wallY, rug, cases, books, decor }
}

export const EMPTY: StageGeometry = { scene: 'hall', width: 1, height: 1, floorY: 0, planks: [], bookcaseTops: [], cart: null, signs: [], door: null, bookNear: () => null }
