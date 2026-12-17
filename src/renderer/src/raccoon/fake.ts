// A small fake library for the raccoon lab and tests: a few bookcases with planks of coloured
// spines, a New arrivals cart and two project signs (one with commits to push).
import type { Plank, StageGeometry } from '../contracts'
import type { Item } from '../../../shared/types'

export interface FakeBook {
  x: number
  y: number
  w: number
  h: number
  item: Item
  color: string
}

export interface FakeLibrary {
  geometry: StageGeometry
  cases: { x: number; y: number; w: number; h: number }[]
  books: FakeBook[]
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

export function fakeLibrary(opts: { width?: number; height?: number; cases?: number; seed?: number } = {}): FakeLibrary {
  const W = opts.width ?? 320
  const H = opts.height ?? 180
  const floorY = H - 12
  const r = rng(opts.seed ?? 7)
  const n = opts.cases ?? 3
  const cw = 64
  const cases: FakeLibrary['cases'] = []
  const planks: Plank[] = []
  const tops: Plank[] = []
  const books: FakeBook[] = []
  let k = 0
  for (let i = 0; i < n; i++) {
    const x = 14 + i * (cw + 14)
    if (x + cw > W - 50) break
    const y = 44
    cases.push({ x, y, w: cw, h: floorY - y })
    tops.push({ x0: x - 1, x1: x + cw + 1, y })
    for (let py = y + 30; py < floorY; py += 30) {
      const p = { x0: x + 3, x1: x + cw - 3, y: py }
      planks.push(p)
      let bx = p.x0 + 1
      while (bx < p.x1 - 6) {
        const w = 3 + Math.floor(r() * 3)
        const h = 15 + Math.floor(r() * 9)
        const key = `book${k++}`
        const item = { key, type: 'article', title: key, authors: [], tags: [], collections: [], added: '', read: 'unread', opened: r() < 0.6 } as Item
        books.push({ x: bx, y: py - h, w, h, item, color: CLOTH[Math.floor(r() * CLOTH.length)] })
        bx += w + (r() < 0.1 ? 3 : 0)
      }
    }
  }
  const cart = { x: W - 46, y: floorY - 16, w: 32, h: 16 }
  const signs = cases.slice(0, 2).map((c, i) => ({ x: c.x + 16, y: c.y - 11, w: 32, h: 8, unpushed: i === 1 }))
  const geometry: StageGeometry = {
    width: W,
    height: H,
    floorY,
    planks,
    bookcaseTops: tops,
    cart,
    signs,
    bookNear(x, y) {
      let best: FakeBook | null = null
      let score = Infinity
      for (const b of books) {
        const s = Math.abs(b.y + b.h - y) * 2 + Math.abs(b.x + b.w / 2 - x)
        if (s < score) (score = s), (best = b)
      }
      return best ? { x: best.x, y: best.y, w: best.w, h: best.h, item: best.item } : null
    }
  }
  return { geometry, cases, books }
}

export const EMPTY: StageGeometry = { width: 1, height: 1, floorY: 0, planks: [], bookcaseTops: [], cart: null, signs: [], bookNear: () => null }
