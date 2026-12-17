// What the three scenes (hall, room, triage room) share: boxes, the state they're drawn in, and sizes.
import { Item } from '../../../shared/types'
import { Bitmap } from './bitmap'
import { ShelfPalette } from './palette'
import { TextItem } from './text'

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export const contains = (b: Box, x: number, y: number): boolean => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h

/** The art height every scene is designed for; taller windows get more wall above. */
export const SCENE_MIN_H = 330

export interface DrawState {
  selected: Set<string>
  dim: (it: Item) => boolean // misses the search
  searching: boolean
  hidden: Set<string> // books drawn over the scene instead (being dragged, arriving)
  night: boolean
  /** Evening or early morning by the clock: the light is warm and low. */
  dusk?: boolean
  hover: string | null // 'door', 'cart', a stack's index as 's3', a crate's collection id as 'c:<id>'
  target: string | null // where a drag would land, in the same terms
  hits: Map<string, number> // hall: matches per stack id
  cartHits: number
}

export interface Painted {
  /** Paint the scene into the bitmap, then list its crisp words (which may read colours back from the bitmap). */
  draw(bm: Bitmap, C: ShelfPalette, s: DrawState): TextItem[]
}

/** An outline one art pixel outside a box. */
export function outline(paint: (x: number, y: number, w: number, h: number, c: string) => void, b: Box, color: string, t = 1): void {
  paint(b.x - t, b.y - t, b.w + 2 * t, t, color)
  paint(b.x - t, b.y + b.h, b.w + 2 * t, t, color)
  paint(b.x - t, b.y, t, b.h, color)
  paint(b.x + b.w, b.y, t, b.h, color)
}

/** A small stable number from a string, for choosing a collection's decor the same way every time. */
export function seed(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}
