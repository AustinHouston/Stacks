// Drawing the raccoon and its things with the shelf's Paint (whole art pixels, CSS colours), at the
// scene's scale: the raccoon stands 48 px, a book it carries is about a third of that.
import type { Paint, PixelPalette } from '../contracts'
import type { Look } from './brain'
import type { Fx, Held, Prop } from './steps'
import { BOX_H, CX, FONT, Figure, K, hangingTail, raccoonFigure } from './sprites'

const OUT = '#1e1622'
const RUG = '#8e2a2a'
const RUG_DARK = '#5e1c20'
const RUG_GOLD = '#d4a24a'
const FRINGE = '#e8dcc0'

/** Paint a figure's pixels with its top-left at (x, y), merging runs; rows at or below `clip` and
 *  columns outside `clipX` are skipped. */
export function paintPixels(
  paint: Paint,
  px: (string | null)[],
  w: number,
  h: number,
  x: number,
  y: number,
  clip: number | null = null,
  clipX: [number, number] | null = null
): void {
  const i0 = clipX ? Math.max(0, clipX[0] - x) : 0
  const i1 = clipX ? Math.min(w, clipX[1] - x + 1) : w
  for (let j = 0; j < h; j++) {
    if (clip !== null && y + j >= clip) break
    let i = i0
    while (i < i1) {
      const c = px[j * w + i]
      if (!c) {
        i++
        continue
      }
      let k = i + 1
      while (k < i1 && px[j * w + k] === c) k++
      paint(x + i, y + j, k - i, 1, c)
      i = k
    }
  }
}

export function paintFigure(paint: Paint, f: Figure, x: number, y: number, clip: number | null = null, clipX: [number, number] | null = null): void {
  paintPixels(paint, f.px, f.w, f.h, x, y, clip, clipX)
}

function fade(c: string, a: number): string {
  const n = parseInt(c.slice(1, 7), 16)
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a)).toFixed(2)})`
}

export function shade(c: string, k: number): string {
  if (!c || c[0] !== '#' || c.length < 7) return c
  const n = parseInt(c.slice(1, 7), 16)
  const f = (v: number): number => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)))
  return '#' + [f(n >> 16), f((n >> 8) & 255), f(n & 255)].map((v) => v.toString(16).padStart(2, '0')).join('')
}

type Placed = Pick<Look, 'body' | 'head' | 'tail' | 'face' | 'headDy' | 'jingle' | 'x' | 'y' | 'dx' | 'dy'>

/** The raccoon's figure for a look, with where its box's top-left lands. */
export function figureFor(L: Placed): { f: Figure; x: number; y: number } {
  const f = raccoonFigure(L.body, L.head, L.tail, L.face, L.headDy, L.jingle)
  return { f, x: L.x - CX + L.dx, y: L.y - BOX_H + L.dy }
}

export function drawLook(paint: Paint, P: PixelPalette, L: Look, now = 0): void {
  for (const p of L.props) if (!FRONT.has(p.k)) drawProp(paint, P, p, L, now)
  if (L.rugLift) drawRugFlap(paint, L)
  if (L.night) {
    const lamp = L.props.find((p) => p.k === 'lamp' && p.on)
    if (lamp) glowAt(paint, Math.round((lamp.x * 2 + L.x) / 3), lamp.y - 22, 'rgba(255,226,140,0.09)', [46, 32, 18])
  }
  const { f, x, y } = figureFor(L)
  if (L.hang) {
    // the tail over the ledge, behind its back end
    const t = hangingTail(L.tail === 'hangSway')
    const tx = L.face === 1 ? L.x - 32 : L.x + 16
    paintPixels(paint, t.px, t.w, t.h, tx, L.y - 2)
  }
  for (const e of L.fx) if (e.k === 'glow' || e.k === 'beam') drawFx(paint, P, e)
  paintFigure(paint, f, x, y, L.clip, L.clipX)
  if (L.held.length) {
    for (const h of L.held) drawHeld(paint, P, h, f, x, y, L)
    paintPixels(paint, f.over, f.w, f.h, x, y, L.clip, L.clipX)
  }
  for (const p of L.props) if (FRONT.has(p.k)) drawProp(paint, P, p, L, now)
  for (const e of L.fx) if (e.k !== 'glow' && e.k !== 'beam') drawFx(paint, P, e)
}

/** Props drawn in front of the raccoon. */
const FRONT = new Set<Prop['k']>(['flatBook', 'hump'])

function drawRugFlap(paint: Paint, L: Look): void {
  // the runner's edge turned up beside it: its pale jute back, a red border, the fringe at the tip,
  // and nothing under it but dust
  const d = L.face
  const x0 = L.x + d * 16
  const y = L.floorY + 3
  const n = 20
  for (let i = 0; i <= n; i++) {
    const h = Math.round(i * 1.1)
    const x = x0 + d * i
    paint(x, y - h - 2, 1, h + 3, OUT)
  }
  for (let i = 0; i < n; i++) {
    const h = Math.round(i * 1.1)
    const x = x0 + d * i
    paint(x, y - h - 1, 1, h + 1, i % 3 === 0 ? '#9c8664' : '#c4ad86')
    paint(x, y - h - 1, 1, 2, RUG)
    if (h > 4) paint(x, y - Math.round(h / 2), 1, 1, '#a8916c')
  }
  for (let k = 0; k < 4; k++) paint(x0 + d * (n + 1), y - n - 3 + k * 2, 1, 1, FRINGE)
  paint(x0 + d * 3, y + 1, 4, 1, '#c9c1b4')
  paint(x0 + d * 8, y + 1, 2, 1, '#c9c1b4')
}

function glowAt(paint: Paint, cx: number, cy: number, c: string, rs: number[]): void {
  for (const r of rs) {
    for (let dy = -r; dy <= r; dy++) {
      const w = Math.round(Math.sqrt(r * r - dy * dy))
      paint(cx - w, cy + dy, w * 2 + 1, 1, c)
    }
  }
}

function box(paint: Paint, x: number, y: number, w: number, h: number, c: string): void {
  paint(x - 1, y - 1, w + 2, h + 2, OUT)
  paint(x, y, w, h, c)
}

/** A book lying flat: cover, a paper edge on the open side, a band on the spine. */
function flatBook(paint: Paint, P: PixelPalette, x: number, y: number, w: number, c: string, flipped = false, h = 6): void {
  const paper = P.paper || '#f4ead2'
  box(paint, x, y, w, h, c)
  paint(x, y, w, 1, shade(c, 0.25))
  paint(x, y + h - 1, w, 1, shade(c, -0.25))
  const px = flipped ? x : x + w - 4
  paint(px, y + 1, 4, h - 2, paper)
  paint(px, y + Math.floor(h / 2), 4, 1, shade(paper, -0.15))
  paint(flipped ? x + w - 5 : x + 2, y + 1, 2, h - 2, K.b)
}

function drawProp(paint: Paint, P: PixelPalette, p: Prop, L: Look, now: number): void {
  const a = p.alpha ?? 1
  const col = (c: string): string => (a < 1 ? fade(c, a) : c)
  switch (p.k) {
    case 'ladder': {
      const top = p.y
      const bot = L.floorY
      const rail = '#a8683c'
      const dark = '#5b3220'
      const hi = '#c98a54'
      // two rails, rungs every 10 px, hooks at the top and little wheels
      for (const rx of [p.x - 15, p.x + 11]) {
        paint(rx - 1, top, 6, bot - top - 4, col(OUT))
        paint(rx, top, 4, bot - top - 4, col(rail))
        paint(rx, top, 1, bot - top - 4, col(hi))
        paint(rx + 3, top, 1, bot - top - 4, col(dark))
      }
      for (let y = top + 8; y < bot - 8; y += 10) {
        paint(p.x - 11, y - 1, 22, 5, col(OUT))
        paint(p.x - 11, y, 22, 3, col(hi))
        paint(p.x - 11, y + 2, 22, 1, col(rail))
      }
      paint(p.x - 17, top - 4, 6, 4, col(OUT))
      paint(p.x + 11, top - 4, 6, 4, col(OUT))
      for (const wx of [p.x - 16, p.x + 10]) {
        paint(wx, bot - 6, 6, 6, col(OUT))
        paint(wx + 1, bot - 5, 4, 4, col('#83769c'))
        paint(wx + 2, bot - 4, 1, 1, col('#c2c3c7'))
      }
      break
    }
    case 'gap':
      paint(p.x, p.y, p.w ?? 4, p.h ?? 20, P.shadow)
      paint(p.x, p.y, p.w ?? 4, 2, shade(P.shadow, -0.3))
      break
    case 'flatBook':
      if (p.clip === undefined || p.y < p.clip) flatBook(paint, P, p.x, p.y, p.w ?? 22, p.color ?? '#7c3632', false, Math.min(p.h ?? 6, p.clip === undefined ? 99 : p.clip - p.y))
      break
    case 'spine': {
      // a book standing upside down where it doesn't belong
      const c = p.color ?? '#7c3632'
      const w = p.w ?? 7
      const full = p.h ?? 22
      // into a crate: only what's above the rim shows
      const h = p.clip === undefined ? full : Math.min(full, p.clip - p.y)
      if (h <= 0) break
      box(paint, p.x, p.y, w, h, c)
      paint(p.x, p.y, w, 1, shade(c, 0.3))
      if (full - 7 < h) paint(p.x, p.y + full - 7, w, 2, K.b)
      paint(p.x, p.y + 4, w, 2, K.b)
      paint(p.x + w - 1, p.y, 1, h, shade(c, -0.3))
      break
    }
    case 'basin': {
      // a tin basin: rim, soapy water, two little feet
      const x = p.x
      const y = p.y - 16
      paint(x - 1, y - 1, 36, 4, OUT)
      paint(x + 1, y + 1, 32, 13, OUT)
      paint(x + 2, y + 1, 30, 12, '#aeb4c2')
      paint(x + 2, y + 1, 30, 3, '#29adff')
      paint(x + 2, y + 1, 30, 1, '#c2e6ff')
      paint(x, y, 34, 1, '#e2e6ee')
      paint(x + 3, y + 7, 28, 1, '#8d93a3')
      paint(x + 5, y + 13, 5, 3, OUT)
      paint(x + 24, y + 13, 5, 3, OUT)
      for (const [sx, sy] of [[6, -2], [11, -3], [18, -2], [25, -3]]) paint(x + sx, y + sy, 3, 3, '#ffffff')
      break
    }
    case 'tower': {
      const cs = p.colors ?? []
      cs.forEach((c, i) => {
        const w = 30 - (i % 2) * 3
        const off = i >= 2 ? Math.round(((p.lean ?? 0) * (i - 1)) / 2) : 0
        flatBook(paint, P, p.x - 15 + (i % 2) * 2 + off, p.y - 8 * (i + 1), w, c, i % 2 === 1, 7)
      })
      break
    }
    case 'tumble': {
      const cs = p.colors ?? []
      const gone = p.n ?? 0
      const f = p.face ?? 1
      cs.forEach((c, i) => {
        if (i < gone) return
        const bx = p.x - 13 + f * (i * 12 - 5) + (i % 2 ? -5 : 3)
        const by = p.y - 8 - (i === 2 ? 5 : 0) - (i === 4 ? 4 : 0)
        flatBook(paint, P, bx, by, 25, c, i % 2 === 0, 7)
      })
      break
    }
    case 'pile': {
      // books dropped in a heap
      const cs = p.colors ?? []
      cs.forEach((c, i) => flatBook(paint, P, p.x - 12 + ((i * 9) % 12) - 5, p.y - 8 - i * 7, 24, c, i % 2 === 1, 7))
      break
    }
    case 'lamp': {
      // a little green banker's lamp it brings to read by
      const x = p.x
      const y = p.y
      const lit = !!p.on
      box(paint, x - 9, y - 4, 18, 4, '#5f574f')
      paint(x - 1, y - 24, 4, 20, OUT)
      paint(x, y - 24, 2, 20, '#c2a05a')
      paint(x - 12, y - 33, 24, 9, OUT)
      paint(x - 11, y - 32, 22, 7, '#1f7a4a')
      paint(x - 11, y - 32, 22, 2, '#3aa86a')
      paint(x - 10, y - 25, 20, 1, lit ? '#fff1a8' : '#8a8a72')
      if (lit) for (let i = 0; i < 7; i++) paint(x - 10 - i * 3, y - 24 + i * 3, 21 + i * 6, 3, 'rgba(255,236,160,0.10)')
      break
    }
    case 'robot': {
      // the little robot an agent sends: a boxy head with a blinking antenna, two blue eyes
      const blink = (Math.floor(now / 500) + (p.n ?? 0)) % 3 === 0
      const x = p.x - 9
      const y = p.y - 24
      paint(x + 8, y, 2, 4, OUT)
      paint(x + 7, y - 2, 4, 3, blink ? OUT : '#ff004d')
      box(paint, x + 1, y + 4, 16, 10, '#c2c3c7')
      paint(x + 1, y + 4, 16, 2, '#e4e5ea')
      const ex = p.face === -1 ? 0 : 2
      paint(x + 4 + ex, y + 8, 3, 3, '#29adff')
      paint(x + 10 + ex, y + 8, 3, 3, '#29adff')
      box(paint, x + 3, y + 15, 12, 6, '#83769c')
      paint(x + 7, y + 16, 4, 2, '#ffec27')
      paint(x + 3, y + 22, 4, 2, OUT)
      paint(x + 11, y + 22, 4, 2, OUT)
      break
    }
    case 'card':
      drawCard(paint, P, p.x, p.y - 5, !!p.on, true)
      break
    case 'keys':
      paint(p.x - 2, p.y - 6, 5, 1, K.y)
      paint(p.x - 3, p.y - 5, 1, 2, K.y)
      paint(p.x + 3, p.y - 5, 1, 2, K.y)
      paint(p.x - 2, p.y - 3, 5, 1, K.Y)
      paint(p.x + 3, p.y - 2, 5, 2, K.y)
      paint(p.x + 6, p.y - 1, 2, 1, K.Y)
      paint(p.x - 8, p.y - 2, 5, 2, K.y)
      paint(p.x - 8, p.y - 1, 2, 1, K.Y)
      paint(p.x - 2, p.y - 6, 1, 1, '#ffffff')
      break
    case 'door': {
      // the room's door, swung open by `n` (0 shut, 1 wide): the dark hall beyond and the leaf on its hinge
      const n = Math.max(0, Math.min(1, p.n ?? 0))
      const x = p.x
      const y = p.y
      const w = p.w ?? 30
      const h = p.h ?? 60
      const hingeLeft = p.face !== -1
      paint(x + 3, y + 3, w - 6, h - 3, '#17121c')
      paint(x + 3, y + 3, w - 6, 3, '#0d0a10')
      paint(x + 5, y + h - 5, w - 10, 2, 'rgba(255,214,140,0.25)')
      const lw = Math.max(3, Math.round((w - 6) * (1 - n)))
      const lx = hingeLeft ? x + 3 : x + w - 3 - lw
      paint(lx, y + 3, lw, h - 3, P.wood)
      paint(lx, y + 3, lw, 1, P.woodTop)
      if (lw > 6) {
        paint(lx + 2, y + 7, lw - 4, Math.round(h * 0.35), shade(P.wood, -0.12))
        paint(lx + 2, y + 10 + Math.round(h * 0.4), lw - 4, Math.round(h * 0.35), shade(P.wood, -0.12))
        paint(hingeLeft ? lx + lw - 4 : lx + 2, y + Math.round(h * 0.55), 2, 3, K.y)
      }
      paint(hingeLeft ? lx + lw - 1 : lx, y + 3, 1, h - 3, P.woodDark)
      break
    }
    case 'hump': {
      // a ruck in the runner: an arch of rug with its gold border catching the light, a shadow beneath
      const w = p.w ?? 24
      const hh = p.n ?? 4
      const y = L.floorY + 2
      if (hh > 0) paint(p.x - 2, y, w + 4, 2, 'rgba(30,22,34,0.35)')
      for (let i = 0; i < w; i++) {
        const t = Math.round(hh * Math.sin((Math.PI * (i + 0.5)) / w))
        if (t <= 0) continue
        paint(p.x + i, y - t - 2, 1, t + 2, OUT)
      }
      for (let i = 1; i < w - 1; i++) {
        const t = Math.round(hh * Math.sin((Math.PI * (i + 0.5)) / w))
        if (t <= 0) continue
        paint(p.x + i, y - t - 1, 1, t + 1, RUG)
        paint(p.x + i, y - t - 1, 1, 1, RUG_GOLD)
        if (t > 3 && i % 4 === 1) paint(p.x + i, y - Math.round(t / 2), 2, 1, '#e8c070')
      }
      break
    }
    case 'crate': {
      // its own little crate, when the room has none to sort into
      const w = p.w ?? 30
      const h = p.h ?? 20
      const x = p.x
      const y = p.y - h
      ;(p.colors ?? []).forEach((c, i) => {
        paint(x + 4 + i * 6, y - 8 + (i % 2) * 2, 5, 10, OUT)
        paint(x + 5 + i * 6, y - 7 + (i % 2) * 2, 3, 8, c)
      })
      box(paint, x, y, w, h, P.wood)
      paint(x, y, w, 2, P.woodTop)
      paint(x, y + Math.round(h / 2), w, 1, P.woodDark)
      paint(x + 2, y + 2, 1, h - 2, P.woodDark)
      paint(x + w - 3, y + 2, 1, h - 2, P.woodDark)
      break
    }
  }
}

function drawCard(paint: Paint, P: PixelPalette, x: number, y: number, stamped: boolean, flat = false): void {
  const paper = P.paper || '#f4ead2'
  const w = 18
  const h = flat ? 5 : 13
  box(paint, x, y, w, h, paper)
  paint(x, y, w, 2, '#e0303a')
  if (!flat) for (const r of [4, 7, 10]) paint(x + 2, y + r, w - 4 - (r === 10 ? 5 : 0), 1, '#8fb3d9')
  if (stamped) {
    const sy = flat ? y + 1 : y + 4
    paint(x + 5, sy, 8, flat ? 3 : 7, '#e0303a')
    paint(x + 6, sy + 1, 6, flat ? 1 : 5, paper)
    paint(x + 8, sy + 1, 2, flat ? 1 : 5, '#e0303a')
  }
}

export function drawHeld(paint: Paint, P: PixelPalette, h: Held, f: Figure, fx: number, fy: number, L: Pick<Look, 'x' | 'y' | 'face' | 'body' | 'clip'>): void {
  const a1 = f.anchors['1']
  const a2 = f.anchors['2']
  const anchor = (w: '1' | '2' | 'chest'): [number, number] => {
    if (w === 'chest' && a1 && a2) return [fx + Math.round((a1[0] + a2[0]) / 2), fy + Math.round((a1[1] + a2[1]) / 2)]
    const a = w === '1' ? a1 ?? a2 : a2 ?? a1
    return a ? [fx + a[0], fy + a[1]] : [L.x, L.y - 27]
  }
  const [ax, ay] = anchor(h.at)
  if (L.clip !== null && ay >= L.clip) return
  const d = L.face
  const paper = P.paper || '#f4ead2'
  switch (h.k) {
    case 'book': {
      const c = h.color ?? '#7c3632'
      if (h.open) {
        // held open toward its nose: you see the covers, a crease, the page edges along the top
        const w = 26
        const bh = 20
        const x = ax - 13
        const y = ay - 12
        box(paint, x, y, w, bh, c)
        paint(x, y, w, 2, paper)
        paint(x, y + 2, w, 1, shade(paper, -0.18))
        paint(x + 12, y, 2, bh, shade(c, -0.35))
        paint(x, y + 3, w, 1, shade(c, 0.25))
        // the title plate on the front cover, the right way up or not
        const tx = d === 1 ? x + 16 : x + 2
        if (!h.flip) {
          paint(tx, y + 6, 8, 5, K.b)
          paint(tx + 1, y + 7, 6, 1, shade(c, -0.3))
          paint(tx + 1, y + 9, 3, 1, shade(c, -0.3))
        } else {
          paint(tx, y + bh - 8, 8, 5, K.b)
          paint(tx + 1, y + bh - 5, 6, 1, shade(c, -0.3))
          paint(tx + 4, y + bh - 7, 3, 1, shade(c, -0.3))
        }
      } else {
        // closed, upright, spine out; a shelf book keeps something of its proportions
        const w = h.w ? Math.max(8, Math.min(16, Math.round(h.w * 0.6))) : 13
        const bh = h.h ? Math.max(18, Math.min(36, Math.round(h.h * 0.5))) : 20
        const x = ax - Math.floor(w / 2)
        const y = ay - Math.round(bh * 0.6)
        box(paint, x, y, w, bh, c)
        paint(x, y, w, 1, shade(c, 0.3))
        paint(x, y + 3, w, 2, K.b)
        paint(x, y + bh - 5, w, 2, K.b)
        paint(d === 1 ? x + w - 1 : x, y, 1, bh, shade(c, -0.3))
        if (h.flip) paint(x + 1, y + bh - 3, w - 2, 1, paper)
        if (h.stamped) {
          paint(x - 3, y + Math.round(bh / 2) - 3, w + 6, 7, OUT)
          paint(x - 2, y + Math.round(bh / 2) - 2, w + 4, 5, '#e0303a')
          paint(x, y + Math.round(bh / 2), w, 1, shade('#e0303a', 0.4))
        }
      }
      break
    }
    case 'card':
      drawCard(paint, P, ax - 9, ay - 13, !!h.stamped)
      break
    case 'stamp': {
      // a wooden handle with a knob, red rubber underneath
      paint(ax - 3, ay - 11, 7, 5, OUT)
      paint(ax - 2, ay - 10, 5, 3, '#c58a52')
      paint(ax - 1, ay - 7, 3, 8, OUT)
      paint(ax, ay - 7, 1, 8, '#9a5b34')
      paint(ax - 6, ay + 1, 13, 7, OUT)
      paint(ax - 5, ay + 2, 11, 3, '#9a5b34')
      paint(ax - 5, ay + 2, 11, 1, '#c58a52')
      paint(ax - 5, ay + 5, 11, 2, '#e0303a')
      break
    }
    case 'hammer': {
      const up = L.body === 'reach' || L.body === 'armsUp'
      if (up) {
        paint(ax - 1, ay - 16, 4, 16, OUT)
        paint(ax, ay - 16, 2, 16, '#9a5b34')
        paint(ax - 6, ay - 22, 13, 8, OUT)
        paint(ax - 5, ay - 21, 11, 6, '#6f6878')
        paint(ax - 5, ay - 21, 11, 1, '#c2c3c7')
      } else {
        paint(d === 1 ? ax : ax - 15, ay - 1, 16, 4, OUT)
        paint(d === 1 ? ax : ax - 15, ay, 16, 2, '#9a5b34')
        const hx = d === 1 ? ax + 14 : ax - 19
        paint(hx - 1, ay - 6, 7, 13, OUT)
        paint(hx, ay - 5, 5, 11, '#6f6878')
        paint(hx, ay - 5, 1, 11, '#c2c3c7')
      }
      break
    }
    case 'duster': {
      const up = L.body === 'reach'
      const hx = up ? ax : ax + d * 11
      const hy = up ? ay - 16 : ay - 7
      if (up) {
        paint(ax - 1, ay - 12, 4, 12, OUT)
        paint(ax, ay - 12, 2, 12, '#9a5b34')
      } else {
        paint(d === 1 ? ax : ax - 11, ay - 3, 12, 4, OUT)
        paint(d === 1 ? ax : ax - 11, ay - 2, 12, 2, '#9a5b34')
      }
      const puffs = [[0, 0, 5], [-4, -3, 4], [4, -3, 4], [0, -7, 4]] as const
      for (const [dx, dy, r] of puffs) paint(hx + dx - r, hy + dy - r + 1, r * 2, r * 2 - 2, OUT)
      for (const [dx, dy, r] of puffs) paint(hx + dx - r + 1, hy + dy - r + 2, r * 2 - 2, r * 2 - 4, '#ff77a8')
      paint(hx - 3, hy - 8, 2, 2, '#ffccdd')
      break
    }
    case 'flashlight': {
      paint(ax - 3, ay - 4, 7, 14, OUT)
      paint(ax - 2, ay - 3, 5, 12, '#5f6b85')
      paint(ax - 2, ay - 3, 1, 12, '#83769c')
      paint(ax - 4, ay - 7, 9, 4, OUT)
      paint(ax - 3, ay - 6, 7, 2, h.open ? '#fff1a8' : '#c2c3c7')
      break
    }
    case 'broom': {
      // a long handle through both paws, the bristles on the floor in front
      const top: [number, number] = [ax - d * 12, ay - 19]
      const foot: [number, number] = [ax + d * 17, L.y - 8]
      const n = Math.max(Math.abs(foot[0] - top[0]), Math.abs(foot[1] - top[1]))
      const at = (k: number): [number, number] => [Math.round(top[0] + ((foot[0] - top[0]) * k) / n), Math.round(top[1] + ((foot[1] - top[1]) * k) / n)]
      for (let k = 0; k <= n; k++) {
        const [x, y] = at(k)
        paint(x - 1, y - 1, 3, 3, OUT)
      }
      for (let k = 0; k <= n; k++) {
        const [x, y] = at(k)
        paint(x, y, 1, 1, '#b07a44')
      }
      const bx = foot[0] - 7
      paint(bx - 1, L.y - 11, 17, 12, OUT)
      paint(bx, L.y - 10, 15, 10, '#e0b860')
      paint(bx, L.y - 10, 15, 3, '#a5781c')
      for (let i = 1; i < 15; i += 2) paint(bx + i, L.y - 6, 1, 6, '#c69a40')
      break
    }
  }
}

function drawGlyph(paint: Paint, s: string, x: number, y: number, color: string, outline = true, k = 2): number {
  const g = FONT[s]
  if (!g) return 0
  if (outline) {
    for (let j = 0; j < g.length; j++)
      for (let i = 0; i < g[j].length; i++) if (g[j][i] === 'x') paint(x + i * k - 1, y + j * k - 1, k + 2, k + 2, OUT)
  }
  for (let j = 0; j < g.length; j++) for (let i = 0; i < g[j].length; i++) if (g[j][i] === 'x') paint(x + i * k, y + j * k, k, k, color)
  return g[0].length * k
}

function sparkle(paint: Paint, x: number, y: number, n: number, big = true): void {
  const c = n % 3 === 0 ? '#ffffff' : '#ffec27'
  if (n % 2 === 0 && big) {
    paint(x - 1, y - 4, 3, 9, OUT)
    paint(x - 4, y - 1, 9, 3, OUT)
    paint(x, y - 3, 1, 7, c)
    paint(x - 3, y, 7, 1, c)
    paint(x, y, 1, 1, '#ffffff')
  } else {
    paint(x - 1, y - 1, 3, 3, OUT)
    for (const [dx, dy] of [[-2, -2], [2, 2], [2, -2], [-2, 2]]) paint(x + dx, y + dy, 1, 1, c)
    paint(x, y, 1, 1, '#ffffff')
  }
}

function drawFx(paint: Paint, P: PixelPalette, e: Fx): void {
  const n = e.n ?? 0
  switch (e.k) {
    case 'glyph':
      drawGlyph(paint, e.s ?? '!', e.x, e.y, e.color ?? '#fff1e8')
      break
    case 'text': {
      const s = e.s ?? ''
      const widths = [...s].map((ch) => ((FONT[ch]?.[0].length ?? 3) + 1) * 2)
      const w = widths.reduce((a, b) => a + b, 0) - 2
      let x = e.x - Math.floor(w / 2)
      paint(x - 4, e.y - 4, w + 8, 18, OUT)
      paint(x - 3, e.y - 3, w + 6, 16, P.paper || '#f4ead2')
      paint(x - 2, e.y - 2, w + 4, 1, e.color ?? '#e0303a')
      paint(x - 2, e.y + 11, w + 4, 1, e.color ?? '#e0303a')
      for (const ch of s) x += drawGlyph(paint, ch, x, e.y, e.color ?? '#e0303a', false) + 2
      break
    }
    case 'sparkle':
      sparkle(paint, e.x, e.y, n)
      break
    case 'stars': {
      // dizzy: three little stars circling its head
      for (let i = 0; i < 3; i++) {
        const a = (n * 0.9 + (i * Math.PI * 2) / 3) % (Math.PI * 2)
        sparkle(paint, Math.round(e.x + Math.cos(a) * 18), Math.round(e.y + Math.sin(a) * 5), i + n, false)
      }
      break
    }
    case 'dust': {
      // a little cloud of puffs that grows and drifts up
      const k = n % 4
      const big = n >= 10
      const pts = [[0, 0], [6, -2], [-6, -2], [2, -6], [-4, -8], [8, -8], [-8, -6], [0, -12], [6, -14], [-6, -14], [10, -16], [-10, -12]]
      const m = (big ? 7 : 4) + k * 2
      for (let i = 0; i < Math.min(m, pts.length); i++) {
        const [dx, dy] = pts[(i + n) % pts.length]
        const sz = big && i % 3 === 0 ? 5 : 3
        paint(e.x + dx - 1, e.y + dy - k * 2, sz, sz, i % 3 ? '#e8e2d6' : '#c9c1b4')
      }
      break
    }
    case 'drops': {
      const k = n % 3
      const pts = [[-6, -2], [6, -4], [-2, -8], [4, -10], [0, -4], [-8, -7]]
      pts.forEach(([dx, dy], i) => {
        if ((i + k) % 3 === 0) return
        paint(e.x + dx + (k === 2 ? (dx < 0 ? -2 : 2) : 0), e.y + dy - k * 2, 2, 2, i % 2 ? '#29adff' : '#c2e6ff')
      })
      break
    }
    case 'bubble': {
      // a little speech bubble with dots, no words
      const x = e.x - 11
      const y = e.y
      paint(x - 1, y + 1, 24, 11, OUT)
      paint(x + 1, y - 1, 20, 15, OUT)
      paint(x, y + 1, 22, 11, '#fff1e8')
      paint(x + 1, y, 20, 13, '#fff1e8')
      paint(x + 6, y + 14, 4, 2, OUT)
      paint(x + 7, y + 13, 2, 2, '#fff1e8')
      paint(x + 8, y + 16, 2, 1, OUT)
      const dots = (n % 3) + 1
      for (let i = 0; i < dots; i++) paint(x + 5 + i * 5, y + 5, 3, 3, OUT)
      break
    }
    case 'glow':
      glowAt(paint, e.x, e.y, 'rgba(255,236,160,0.14)', [32, 21])
      break
    case 'beam':
      // a flashlight beam up into the dark
      for (let i = 0; i < 40; i++) {
        const w = 2 + Math.round(i * 0.55)
        paint(e.x - w, e.y - i, w * 2 + 1, 1, `rgba(255,240,170,${(0.22 - i * 0.006).toFixed(3)})`)
      }
      break
    case 'lines':
      // impact: little strokes flying out
      for (const [dx, dy, w, h] of [[-10, -3, 4, 1], [7, -3, 4, 1], [-7, -8, 2, 2], [6, -8, 2, 2], [-1, -11, 2, 4]] as const) {
        paint(e.x + dx, e.y + dy, w, h, '#fff1e8')
      }
      break
    case 'wind': {
      const d = e.s === 'l' ? -1 : 1
      const o = n % 2
      paint(e.x - d * 4 - (d === 1 ? 10 : 0), e.y + o * 2, 10, 1, '#fff1e8')
      paint(e.x - d * 8 - (d === 1 ? 7 : 0), e.y + 7 - o * 2, 7, 1, '#fff1e8')
      paint(e.x - d * 2 - (d === 1 ? 5 : 0), e.y + 13, 5, 1, '#fff1e8')
      break
    }
  }
}
