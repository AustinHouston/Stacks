// The raccoon lab's sprite sheet (raccoon-lab.html?sheet=1): every pose, every expression and the
// tails, at a big scale on a wall-and-floor strip, for looking at the art without running a scene.
//   &scale=4   &face=-1 (mirrored)   &bg=night
import { BOX_H, BOX_W, HEADS, POSES, TAILS, raccoonFigure } from './sprites'
import { drawHeld } from './draw'
import type { Held } from './steps'
import type { PixelPalette } from '../contracts'

const q = new URLSearchParams(location.search)
const S = Number(q.get('scale') ?? 3)
const face = (Number(q.get('face') ?? 1) === -1 ? -1 : 1) as 1 | -1
const night = q.get('bg') === 'night'
const P: PixelPalette = { bg: night ? '#3a3346' : '#d8c7a6', floor: night ? '#5a4a44' : '#9b7653', wood: '#8a5a3b', woodTop: '#a8724c', woodDark: '#5e3a26', shadow: '#3b2a22', ink: '#2a211c', paper: '#f4ead2', accent: '#cc4a3c' }

const HELD: Record<string, Held[]> = {
  carry: [{ k: 'book', at: 'chest', color: '#36604a' }],
  sitHold: [{ k: 'book', at: 'chest', color: '#30446c', open: true, flip: true }],
  hold2: [
    { k: 'book', at: '1', color: '#7c3632' },
    { k: 'book', at: '2', color: '#7c3632' }
  ],
  sweep1: [{ k: 'broom', at: 'chest' }],
  sweep2: [{ k: 'broom', at: 'chest' }],
  reach: [{ k: 'duster', at: '2' }],
  front: [{ k: 'hammer', at: '2' }],
  wrist1: [],
  toss: [{ k: 'book', at: '2', color: '#b28c3e' }]
}

const cv = document.getElementById('stage') as HTMLCanvasElement
const g = cv.getContext('2d')!
document.body.classList.add('shot')

const CX0 = BOX_W / 2
const CW = BOX_W
const CH = BOX_H + 6
const items: { body: string; head: string; tail: string; label: string }[] = []
for (const b of Object.keys(POSES)) items.push({ body: b, head: b.startsWith('sleep') ? 'sleep' : b.startsWith('sprawl') ? 'happy' : 'front', tail: b.startsWith('rear') ? 'rear' : 'up', label: b })
for (const h of Object.keys(HEADS)) items.push({ body: 'stand', head: h, tail: 'up', label: 'head ' + h })
for (const t of Object.keys(TAILS)) items.push({ body: 'stand', head: 'front', tail: t, label: 'tail ' + t })
// &only=stand,carry  or  &from=8&n=6 to page through
const only = q.get('only')?.split(',')
const from = Number(q.get('from') ?? 0)
const picked = (only ? items.filter((it) => only.includes(it.label) || only.includes(it.label.replace(/^(head|tail) /, ''))) : items).slice(from, from + Number(q.get('n') ?? 999))
items.splice(0, items.length, ...picked)
const cols = Number(q.get('cols') ?? 8)
const rowsN = Math.ceil(items.length / cols)
cv.width = cols * CW * S
cv.height = rowsN * (CH * S + 14)
g.fillStyle = '#1b1720'
g.fillRect(0, 0, cv.width, cv.height)

items.forEach((it, i) => {
  const ox = (i % cols) * CW * S
  const oy = Math.floor(i / cols) * (CH * S + 14) + 14
  const paint = (x: number, y: number, w: number, h: number, c: string): void => {
    g.fillStyle = c
    g.fillRect(ox + x * S, oy + y * S, w * S, h * S)
  }
  paint(0, 0, CW, BOX_H, P.bg)
  paint(0, BOX_H, CW, CH - BOX_H, P.floor)
  paint(0, BOX_H - 48, 2, 1, '#ff004d') // the 48 px mark
  const f = raccoonFigure(it.body, it.head, it.tail, face)
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    const c = f.px[y * f.w + x]
    if (c) paint(x, y, 1, 1, c)
  }
  const held = HELD[it.body]
  if (held) {
    const L = { x: CX0, y: BOX_H, face, body: it.body, clip: null } as never
    for (const h of held) drawHeld(paint, P, h, f, 0, 0, L)
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
      const c = f.over[y * f.w + x]
      if (c) paint(x, y, 1, 1, c)
    }
  }
  g.fillStyle = '#f6c63c'
  g.font = '11px ui-monospace, monospace'
  g.fillText(it.label, ox + 3, oy - 3)
})
;(window as unknown as { labReady: boolean }).labReady = true
