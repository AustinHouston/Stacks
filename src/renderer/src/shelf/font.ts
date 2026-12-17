// A tiny bitmap font for spines, plaques and signs: capitals, digits and a little punctuation,
// five pixels tall and mostly three wide (M, N and W are wider so they stay readable).
// Accented letters are drawn as their plain letters (É → E, Ł → L, ß → SS).
import { Paint } from '../contracts'

const RAW: Record<string, string> = {
  A: '.#./#.#/###/#.#/#.#',
  B: '##./#.#/##./#.#/##.',
  C: '.##/#../#../#../.##',
  D: '##./#.#/#.#/#.#/##.',
  E: '###/#../##./#../###',
  F: '###/#../##./#../#..',
  G: '.##/#../#.#/#.#/.##',
  H: '#.#/#.#/###/#.#/#.#',
  I: '###/.#./.#./.#./###',
  J: '..#/..#/..#/#.#/.#.',
  K: '#.#/#.#/##./#.#/#.#',
  L: '#../#../#../#../###',
  M: '#...#/##.##/#.#.#/#...#/#...#',
  N: '#..#/##.#/#.##/#..#/#..#',
  O: '.#./#.#/#.#/#.#/.#.',
  P: '##./#.#/##./#../#..',
  Q: '.#./#.#/#.#/##./.##',
  R: '##./#.#/##./#.#/#.#',
  S: '.##/#../.#./..#/##.',
  T: '###/.#./.#./.#./.#.',
  U: '#.#/#.#/#.#/#.#/###',
  V: '#.#/#.#/#.#/#.#/.#.',
  W: '#...#/#...#/#.#.#/##.##/#...#',
  X: '#.#/#.#/.#./#.#/#.#',
  Y: '#.#/#.#/.#./.#./.#.',
  Z: '###/..#/.#./#../###',
  '0': '###/#.#/#.#/#.#/###',
  '1': '.#./##./.#./.#./###',
  '2': '##./..#/.#./#../###',
  '3': '##./..#/.#./..#/##.',
  '4': '#.#/#.#/###/..#/..#',
  '5': '###/#../##./..#/##.',
  '6': '.##/#../###/#.#/###',
  '7': '###/..#/.#./.#./.#.',
  '8': '###/#.#/###/#.#/###',
  '9': '###/#.#/###/..#/##.',
  '-': '.../.../###/.../...',
  '+': '.../.#./###/.#./...',
  '.': './././././#',
  ',': '././././#/#',
  "'": '#/#/./././',
  ':': './#/./#/.',
  '/': '..#/..#/.#./#../#..',
  '&': '.#../#.#./.#../#.#./.#.#',
  '?': '##./..#/.#./.../.#.',
  '!': '#/#/#/./#',
  '(': '.#/#./#./#./.#',
  ')': '#./.#/.#/.#/#.',
  '#': '#.#/###/#.#/###/#.#',
  '^': '.#./###/.#./.#./.#.', // up arrow, for "commits to push"
  _: '.#./.#./.#./###/.#.' // down arrow, for "commits to pull"
}

export const GLYPH_H = 5

interface Glyph {
  w: number
  px: [number, number][] // lit pixels (x, y)
}

const GLYPHS = new Map<string, Glyph>()
for (const [ch, rows] of Object.entries(RAW)) {
  const lines = rows.split('/')
  const px: [number, number][] = []
  lines.forEach((line, y) => [...line].forEach((c, x) => c === '#' && px.push([x, y])))
  GLYPHS.set(ch, { w: lines[0].length, px })
}

const SPECIAL: Record<string, string> = { Ł: 'L', Ø: 'O', Đ: 'D', Æ: 'AE', Œ: 'OE', ẞ: 'SS', Þ: 'TH', ı: 'I' }

/** Uppercase, accents removed, and only characters the font has (spaces kept). */
export function fontText(s: string): string {
  let out = ''
  for (const raw of s.toUpperCase().replace(/ß/g, 'SS')) {
    const ch = SPECIAL[raw] ?? raw.normalize('NFD').replace(/[̀-ͯ]/g, '')
    for (const c of ch) if (c === ' ' || GLYPHS.has(c)) out += c
  }
  return out.replace(/\s+/g, ' ').trim()
}

const SPACE = 2

/** Length in pixels of an already-cleaned string (see fontText), with one pixel between glyphs. */
export function textWidth(s: string): number {
  let w = 0
  for (const c of s) w += (c === ' ' ? SPACE : GLYPHS.get(c)?.w ?? 0) + 1
  return Math.max(0, w - 1)
}

/** The longest start of `s` that fits in `max` pixels (no ellipsis: there's no room for one). */
export function fitText(s: string, max: number): string {
  let out = s
  while (out && textWidth(out) > max) out = out.slice(0, -1).trimEnd()
  return out
}

/** Left to right, top-left at (x, y); each font pixel is `k` art pixels square. */
export function drawText(paint: Paint, s: string, x: number, y: number, color: string, k = 1): void {
  for (const c of s) {
    if (c === ' ') {
      x += (SPACE + 1) * k
      continue
    }
    const g = GLYPHS.get(c)
    if (!g) continue
    for (const [gx, gy] of g.px) paint(x + gx * k, y + gy * k, k, k, color)
    x += (g.w + 1) * k
  }
}

/** Down a spine, top to bottom, letters' tops facing right (as English spines are printed).
 *  The text occupies the five columns x..x+4, starting at row y. */
export function drawTextDown(paint: Paint, s: string, x: number, y: number, color: string): void {
  for (const c of s) {
    if (c === ' ') {
      y += SPACE + 1
      continue
    }
    const g = GLYPHS.get(c)
    if (!g) continue
    for (const [gx, gy] of g.px) paint(x + (GLYPH_H - 1 - gy), y + gx, 1, 1, color)
    y += g.w + 1
  }
}
