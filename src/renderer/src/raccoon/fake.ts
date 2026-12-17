// Fake scenes for the raccoon lab and tests, at the Shelf view's scale (books 54–66 px tall and 18–24
// wide, planks 76 px apart, the raccoon 64 px): the hall of stack ends with the cart on the far left,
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
  while (bx < p.x1 - 24) {
    const w = lying ? 34 + Math.floor(r() * 10) : 18 + Math.floor(r() * 7)
    const h = lying ? 8 : 54 + Math.floor(r() * 13)
    const id = `book${key.k++}`
    const item = { key: id, type: 'article', title: id, authors: [], tags: [], collections: [], added: '', read: 'unread', opened: r() < 0.6 } as unknown as Item
    books.push({ x: bx, y: p.y - h, w, h, item, color: CLOTH[Math.floor(r() * CLOTH.length)] })
    bx += w + (lying ? 6 : 0) + (r() < 0.12 ? 4 : 0)
    if (lying) break // one small pile per tray is plenty
  }
}

/** A fake scene, laid out like the Shelf view's own (a 44 x 100 door, 80-wide bookcases with planks 76 apart,
 *  books 18–24 wide and 54–66 tall, 58 x 36 crates). The default is a room. */
export function fakeLibrary(opts: FakeOptions = {}): FakeLibrary {
  const scene = opts.scene ?? 'room'
  const W = opts.width ?? 720
  const H = opts.height ?? 350
  const floorY = scene === 'hall' ? H - 28 : H - 42
  const wallY = floorY - 14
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
    // stack ends with aisles between (a skyline: small collections stand lower), the cart on the far left,
    // a runner down the main aisle
    cart = { x: 18, y: floorY - 88, w: 92, h: 78 }
    const n = opts.cases ?? 6
    for (let i = 0; i < n; i++) {
      const x = 163 + i * 108
      if (x + 72 > W - 8) break
      const top = 70 + [0, 18, 9][i % 3]
      const box = { x: x + 3, y: top, w: 66, h: floorY - 6 - top }
      decor.push({ kind: 'stack', box, name: i < 3 ? `Project ${i + 1}` : `Reading ${i - 2}` })
      tops.push({ x0: x, x1: x + 72, y: top })
      if (i < 3) signs.push({ x: x + 9, y: top + 13, w: 54, h: 44, unpushed: i === 2 })
    }
    rug = { x0: 8, x1: W - 8, y: floorY - 14, h: 26 }
    extras.rug = { x0: 8, x1: W - 8 }
  } else if (scene === 'room') {
    door = { x: 49, y: floorY - 100, w: 44, h: 100 }
    decor.push({ kind: 'door', box: door })
    const n = opts.cases ?? 3
    const xs = [168, 300, 520, 620].slice(0, n)
    for (const x of xs) {
      const cw = 80
      if (x + cw > W - 6) break
      const top = 61
      cases.push({ x, y: top, w: cw, h: floorY - top })
      tops.push({ x0: x - 3, x1: x + cw + 3, y: top })
      for (let py = floorY - 14; py >= top + 70; py -= 76) {
        const p = { x0: x + 8, x1: x + cw - 8, y: py }
        planks.push(p)
        fillPlank(p, r, books, key)
      }
    }
    if (W >= 520) {
      extras.lamp = { x: 423, y: floorY - 62, w: 18, h: 64 }
      decor.push({ kind: 'window', box: { x: 440, y: 120, w: 40, h: 64 } })
      decor.push({ kind: 'lamp', box: extras.lamp })
      decor.push({ kind: 'armchair', box: { x: 448, y: floorY - 40, w: 44, h: 40 } })
    }
    signs.push({ x: 49, y: 140, w: 100, h: 54, unpushed: true })
    rug = { x0: 165, x1: Math.min(W - 40, 560), y: floorY - 12, h: 24 }
    extras.rug = { x0: rug.x0, x1: rug.x1 }
  } else {
    door = { x: 22, y: floorY - 100, w: 44, h: 100 }
    decor.push({ kind: 'door', box: door })
    const table = { x: 96, y: floorY - 34, w: 96, h: 34 }
    decor.push({ kind: 'table', box: table })
    extras.table = table
    const tp = { x0: table.x + 2, x1: table.x + table.w - 2, y: table.y + 1 }
    planks.push(tp)
    fillPlank(tp, r, books, key, true)
    extras.lamp = { x: 206, y: floorY - 62, w: 18, h: 64 }
    decor.push({ kind: 'lamp', box: extras.lamp })
    extras.crates = []
    const names = ['Thesis', 'Methods', 'Reading', 'Detectors', 'Later', 'Misc', 'Optics', 'Theory']
    for (const row of [0, 1]) {
      for (let i = 0; i < 4; i++) {
        const x = 242 + row * 2 + i * 62
        if (x + 58 > W - 6) break
        const c = { x, y: floorY - 34 - row * 37, w: 58, h: 36 }
        extras.crates.push(c)
        decor.push({ kind: 'crate', box: c, name: names[row * 4 + i] })
        if (row === 1) tops.push({ x0: c.x, x1: c.x + c.w, y: c.y })
      }
    }
    rug = { x0: 80, x1: 208, y: floorY - 12, h: 22 }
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
