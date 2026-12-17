// Drawing the raccoon and its things with the shelf's Paint (whole art pixels, CSS colours).
import type { Paint, PixelPalette } from '../contracts'
import type { Look } from './brain'
import type { Fx, Held, Prop } from './steps'
import { BASIN, BASIN_COLORS, BOX_H, FONT, Figure, LAMP, LAMP_COLORS, ROBOT, ROBOT_COLORS, TAIL_HANG, TAIL_HANG_SWAY, COLORS, figureOf, mirror, raccoonFigure } from './sprites'

const OUT = '#1e1622'

/** Paint a figure with its top-left at (x, y), merging runs; rows at or below `clip` are skipped. */
export function paintFigure(paint: Paint, f: Figure, x: number, y: number, clip: number | null = null, alpha = 1): void {
  for (let j = 0; j < f.h; j++) {
    if (clip !== null && y + j >= clip) break
    let i = 0
    while (i < f.w) {
      const c = f.px[j * f.w + i]
      if (!c) {
        i++
        continue
      }
      let k = i + 1
      while (k < f.w && f.px[j * f.w + k] === c) k++
      paint(x + i, y + j, k - i, 1, alpha < 1 ? fade(c, alpha) : c)
      i = k
    }
  }
}

function fade(c: string, a: number): string {
  const n = parseInt(c.slice(1, 7), 16)
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a)).toFixed(2)})`
}

function shade(c: string, k: number): string {
  const n = parseInt(c.slice(1, 7), 16)
  const f = (v: number): number => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)))
  return '#' + [f(n >> 16), f((n >> 8) & 255), f(n & 255)].map((v) => v.toString(16).padStart(2, '0')).join('')
}

/** The raccoon's figure for a look, with where its box's top-left lands. */
export function figureFor(L: Look): { f: Figure; x: number; y: number } {
  const f = raccoonFigure(L.body, L.head, L.tail, L.face, L.headDy)
  return { f, x: L.x - Math.floor(f.w / 2) + L.dx, y: L.y - BOX_H + L.dy }
}

export function drawLook(paint: Paint, P: PixelPalette, L: Look, now = 0): void {
  // the rug, the raccoon's reading spot
  drawRug(paint, L)
  for (const p of L.props) if (p.k !== 'flatBook') drawProp(paint, P, p, L, now)
  if (L.night) {
    const lamp = L.props.find((p) => p.k === 'lamp' && p.on)
    if (lamp) glowAt(paint, Math.round((lamp.x * 2 + L.x) / 3), lamp.y - 6, 'rgba(255,226,140,0.10)', [13, 9, 5])
  }
  const { f, x, y } = figureFor(L)
  if (L.hang) {
    // the tail over the ledge, beside its back end
    const tx = L.face === 1 ? L.x - 12 : L.x + 10
    const g = L.tail === 'hangSway' ? TAIL_HANG_SWAY : TAIL_HANG
    paintFigure(paint, L.face === 1 ? figureOf(g) : mirror(figureOf(g)), tx, L.y - 2)
  }
  for (const e of L.fx) if (e.k === 'glow') drawFx(paint, P, e)
  paintFigure(paint, f, x, y, L.clip)
  for (const h of L.held) drawHeld(paint, P, h, f, x, y, L)
  for (const p of L.props) if (p.k === 'flatBook') drawProp(paint, P, p, L, now)
  for (const e of L.fx) if (e.k !== 'glow') drawFx(paint, P, e)
}

function drawRug(paint: Paint, L: Look): void {
  const x = L.rugX - 9
  const deep = L.height - L.floorY >= 3
  const y = deep ? L.floorY : L.floorY - 1
  const stripes = ['#5a6988', '#c28569', '#ead4aa', '#c28569', '#5a6988', '#a22633']
  const n = L.rugLift ? 12 : 18
  for (let i = 0; i < n; i++) {
    const c = stripes[Math.floor(i / 2) % stripes.length]
    paint(x + i, y, 1, 1, c)
    if (deep) paint(x + i, y + 1, 1, 1, i % 2 ? '#3e2731' : c)
  }
  // fringe
  paint(x - 1, y, 1, 1, '#ead4aa')
  if (deep) paint(x - 1, y + 1, 1, 1, '#ead4aa')
  if (L.rugLift) {
    // the far corner turned up: its plain underside, and nothing under it
    paint(x + 12, y - 1, 2, 2, '#8b7d6b')
    paint(x + 13, y - 3, 2, 2, '#8b7d6b')
    paint(x + 14, y - 5, 2, 2, '#a89880')
    paint(x + 15, y - 6, 1, 1, '#ead4aa')
    return
  }
  paint(x + 18, y, 1, 1, '#ead4aa')
  if (deep) paint(x + 18, y + 1, 1, 1, '#ead4aa')
}

function glowAt(paint: Paint, cx: number, cy: number, c: string, rs: number[]): void {
  for (const r of rs) {
    for (let dy = -r; dy <= r; dy++) {
      const w = Math.round(Math.sqrt(r * r - dy * dy))
      paint(cx - w, cy + dy, w * 2 + 1, 1, c)
    }
  }
}

function drawProp(paint: Paint, P: PixelPalette, p: Prop, L: Look, now: number): void {
  const a = p.alpha ?? 1
  const col = (c: string): string => (a < 1 ? fade(c, a) : c)
  switch (p.k) {
    case 'ladder': {
      const top = p.y
      const bot = L.floorY
      const rail = '#9a5b34'
      const dark = '#5b3220'
      // rails, rungs every 3 px, a hook at the top and little wheels
      paint(p.x - 4, top, 1, bot - top - 1, col(rail))
      paint(p.x + 3, top, 1, bot - top - 1, col(rail))
      paint(p.x - 5, top, 1, bot - top - 1, col(dark))
      paint(p.x + 4, top, 1, bot - top - 1, col(dark))
      for (let y = top + 3; y < bot - 2; y += 3) paint(p.x - 3, y, 6, 1, col('#c58a52'))
      paint(p.x - 5, top - 1, 2, 1, col(dark))
      paint(p.x + 3, top - 1, 2, 1, col(dark))
      paint(p.x - 5, bot - 2, 2, 2, col(OUT))
      paint(p.x + 3, bot - 2, 2, 2, col(OUT))
      paint(p.x - 5, bot - 2, 1, 1, col('#83769c'))
      paint(p.x + 3, bot - 2, 1, 1, col('#83769c'))
      break
    }
    case 'gap':
      paint(p.x, p.y, p.w ?? 2, p.h ?? 8, P.shadow)
      paint(p.x, p.y, p.w ?? 2, 1, shade(P.shadow, -0.3))
      break
    case 'flatBook': {
      const c = p.color ?? '#7c3632'
      const w = p.w ?? 6
      paint(p.x - 1, p.y - 1, w + 2, 4, OUT)
      paint(p.x, p.y, w, 2, c)
      paint(p.x, p.y, w, 1, shade(c, 0.2))
      paint(p.x + w - 1, p.y, 1, 2, P.paper)
      break
    }
    case 'basin':
      paintFigure(paint, figureOf(BASIN, BASIN_COLORS), p.x, p.y - BASIN.length)
      break
    case 'lamp': {
      const f = figureOf(p.on ? LAMP : LAMP.map((r) => r.replace(/L/g, '.')), LAMP_COLORS)
      paintFigure(paint, L.face === 1 ? mirror(f) : f, p.x - 4, p.y - LAMP.length)
      if (p.on) {
        // a warm pool of light on the floor and the book
        for (let i = 0; i < 4; i++) paint(p.x - 6 - i, p.y - 7 + i * 2, 13 + i * 2, 2, 'rgba(255,236,160,0.13)')
      }
      break
    }
    case 'robot': {
      const blink = (Math.floor(now / 500) + (p.n ?? 0)) % 3 === 0
      const g = blink ? ROBOT.map((r) => r.replace('a', 'o')) : ROBOT
      const f = figureOf(g, ROBOT_COLORS)
      paintFigure(paint, p.face === -1 ? mirror(f) : f, p.x - 4, p.y - ROBOT.length)
      break
    }
    case 'card':
      drawCard(paint, P, p.x, p.y - 3, !!p.on, true)
      break
    case 'keys':
      paint(p.x - 1, p.y - 2, 3, 1, '#f6c63c')
      paint(p.x - 1, p.y - 1, 1, 1, '#f6c63c')
      paint(p.x + 1, p.y - 1, 2, 1, '#a5781c')
      paint(p.x - 1, p.y - 2, 1, 1, '#ffffff')
      break
    case 'tower': {
      const cs = p.colors ?? []
      cs.forEach((c, i) => {
        const w = 8 - (i % 2)
        const off = i >= 2 ? Math.round(((p.lean ?? 0) * (i - 1)) / 2) : 0
        const bx = p.x - 4 + (i % 2) + off
        const by = p.y - 3 * (i + 1)
        paint(bx - 1, by - 1, w + 2, 4, OUT)
        paint(bx, by, w, 2, c)
        paint(bx, by, w, 1, shade(c, 0.22))
        paint(bx + (i % 2 ? 0 : w - 1), by, 1, 2, P.paper)
      })
      break
    }
    case 'tumble': {
      const cs = p.colors ?? []
      const gone = p.n ?? 0
      const f = p.face ?? 1
      cs.forEach((c, i) => {
        if (i < gone) return
        const bx = p.x - 4 + f * (i * 4 - 2) + (i % 2 ? -2 : 1)
        const by = p.y - 3 - (i === 2 ? 2 : 0)
        paint(bx - 1, by - 1, 9, 4, OUT)
        paint(bx, by, 7, 2, c)
        paint(bx, by, 7, 1, shade(c, 0.22))
      })
      break
    }
  }
}

function drawCard(paint: Paint, P: PixelPalette, x: number, y: number, stamped: boolean, flat = false): void {
  const w = 7
  const h = flat ? 3 : 5
  paint(x - 1, y - 1, w + 2, h + 2, OUT)
  paint(x, y, w, h, P.paper)
  paint(x, y, w, 1, '#e0303a')
  if (!flat) {
    paint(x + 1, y + 2, w - 2, 1, '#8fb3d9')
    paint(x + 1, y + 4, w - 3, 1, '#8fb3d9')
  }
  if (stamped) {
    paint(x + 2, y + (flat ? 1 : 2), 3, flat ? 2 : 2, '#e0303a')
    paint(x + 3, y + (flat ? 1 : 2), 1, 1, P.paper)
  }
}

function drawHeld(paint: Paint, P: PixelPalette, h: Held, f: Figure, fx: number, fy: number, L: Look): void {
  const a1 = f.anchors['1']
  const a2 = f.anchors['2']
  const anchor = (w: '1' | '2' | 'chest'): [number, number] => {
    if (w === 'chest' && a1 && a2) return [fx + Math.round((a1[0] + a2[0]) / 2), fy + Math.round((a1[1] + a2[1]) / 2)]
    const a = w === '1' ? a1 ?? a2 : a2 ?? a1
    return a ? [fx + a[0], fy + a[1]] : [L.x, L.y - 8]
  }
  const [ax, ay0] = anchor(h.at)
  // held overhead in both paws: above the head, not over the face
  const ay = h.at === 'chest' && L.body === 'armsUp' ? ay0 - 4 : ay0
  if (L.clip !== null && ay >= L.clip) return
  const d = L.face
  switch (h.k) {
    case 'book': {
      const c = h.color ?? '#7c3632'
      if (h.open) {
        // open towards the reader: cover round the edge, two pages, a crease, faint lines of text
        const x = ax - 5
        const y = ay - 2
        paint(x - 1, y - 1, 13, 7, OUT)
        paint(x, y, 11, 5, c)
        paint(x + 1, y, 4, 4, P.paper)
        paint(x + 6, y, 4, 4, P.paper)
        paint(x + 5, y, 1, 5, shade(c, -0.35))
        const line = shade(P.paper || '#f4ead2', -0.28)
        const rows = h.flip ? [2, 3] : [1, 2]
        for (const r of rows) {
          paint(x + 1, y + r, 3, 1, line)
          paint(x + 7, y + r, 3, 1, line)
        }
      } else {
        // closed, upright, spine out
        const x = ax - 1
        const y = ay - 4
        paint(x - 1, y - 1, 5, 8, OUT)
        paint(x, y, 3, 6, c)
        paint(x, y + 1, 3, 1, shade(c, 0.35))
        paint(x, y + 4, 3, 1, shade(c, 0.35))
        paint(x + (d === 1 ? 2 : 0), y, 1, 6, shade(c, -0.25))
        if (h.stamped) {
          paint(x - 1, y + 2, 5, 2, '#e0303a')
        }
      }
      break
    }
    case 'card':
      drawCard(paint, P, ax - 3, ay - 4, !!h.stamped)
      break
    case 'stamp': {
      // a wooden handle with a knob, red rubber underneath
      paint(ax - 1, ay - 3, 3, 1, OUT)
      paint(ax, ay - 3, 1, 1, '#c58a52')
      paint(ax, ay - 2, 1, 2, '#9a5b34')
      paint(ax - 2, ay + 1, 5, 2, OUT)
      paint(ax - 1, ay + 1, 3, 1, '#9a5b34')
      paint(ax - 1, ay + 2, 3, 1, '#e0303a')
      break
    }
    case 'hammer': {
      const up = L.body === 'reach'
      if (up) {
        paint(ax, ay - 4, 1, 4, '#9a5b34')
        paint(ax - 1 - (d === 1 ? 0 : 1), ay - 6, 3, 2, '#5f574f')
        paint(ax - 1 - (d === 1 ? 0 : 1), ay - 6, 3, 1, '#c2c3c7')
      } else {
        paint(ax + (d === 1 ? 1 : -4), ay, 4, 1, '#9a5b34')
        paint(ax + (d === 1 ? 4 : -5), ay - 1, 2, 3, '#5f574f')
        paint(ax + (d === 1 ? 4 : -5), ay - 1, 1, 3, '#c2c3c7')
      }
      break
    }
    case 'duster': {
      const up = L.body === 'reach'
      const fx2 = up ? ax : ax + d * 3
      const fy2 = up ? ay - 5 : ay - 2
      if (up) paint(ax, ay - 3, 1, 3, '#9a5b34')
      else paint(d === 1 ? ax + 1 : ax - 2, ay - 1, 2, 1, '#9a5b34')
      paint(fx2 - 1, fy2 - 2, 3, 3, '#ff77a8')
      paint(fx2 - 2, fy2 - 1, 5, 1, '#ff77a8')
      paint(fx2 - 1, fy2 - 2, 1, 1, '#ffccaa')
      break
    }
    case 'flashlight': {
      paint(ax - 1, ay - 1, 3, 4, OUT)
      paint(ax, ay, 1, 3, '#83769c')
      paint(ax - 1, ay - 2, 3, 1, h.open ? '#fff1a8' : '#c2c3c7')
      break
    }
  }
}

function drawGlyph(paint: Paint, s: string, x: number, y: number, color: string, outline = true): number {
  const g = FONT[s]
  if (!g) return 0
  if (outline) {
    for (let j = 0; j < g.length; j++)
      for (let i = 0; i < g[j].length; i++) if (g[j][i] === 'x') paint(x + i - 1, y + j - 1, 3, 3, OUT)
  }
  for (let j = 0; j < g.length; j++) for (let i = 0; i < g[j].length; i++) if (g[j][i] === 'x') paint(x + i, y + j, 1, 1, color)
  return g[0].length
}

function drawFx(paint: Paint, P: PixelPalette, e: Fx): void {
  const n = e.n ?? 0
  switch (e.k) {
    case 'glyph':
      drawGlyph(paint, e.s ?? '!', e.x, e.y, e.color ?? '#fff1e8')
      break
    case 'text': {
      const s = e.s ?? ''
      const widths = [...s].map((ch) => (FONT[ch]?.[0].length ?? 3) + 1)
      const w = widths.reduce((a, b) => a + b, 0) - 1
      let x = e.x - Math.floor(w / 2)
      paint(x - 2, e.y - 2, w + 4, 9, OUT)
      paint(x - 1, e.y - 1, w + 2, 7, P.paper)
      for (const ch of s) x += drawGlyph(paint, ch, x, e.y, e.color ?? '#e0303a', false) + 1
      break
    }
    case 'sparkle': {
      const big = n % 2 === 0
      const c = n % 3 === 0 ? '#ffffff' : '#ffec27'
      paint(e.x, e.y, 1, 1, '#ffffff')
      if (big) {
        paint(e.x - 2, e.y, 2, 1, c)
        paint(e.x + 1, e.y, 2, 1, c)
        paint(e.x, e.y - 2, 1, 2, c)
        paint(e.x, e.y + 1, 1, 2, c)
      } else {
        paint(e.x - 1, e.y - 1, 1, 1, c)
        paint(e.x + 1, e.y + 1, 1, 1, c)
        paint(e.x + 1, e.y - 1, 1, 1, c)
        paint(e.x - 1, e.y + 1, 1, 1, c)
      }
      break
    }
    case 'dust': {
      // a little cloud of 2 x 2 puffs that grows and drifts up
      const k = n % 4
      const big = n >= 10
      const pts = [[0, 0], [3, -1], [-3, -1], [1, -3], [-2, -4], [4, -4], [-4, -3], [0, -6], [3, -7], [-3, -7], [5, -8], [-5, -6]]
      const m = (big ? 7 : 4) + k * 2
      for (let i = 0; i < Math.min(m, pts.length); i++) {
        const [dx, dy] = pts[(i + n) % pts.length]
        const sz = big && i % 3 === 0 ? 3 : 2
        paint(e.x + dx - 1, e.y + dy - k, sz, sz, i % 3 ? '#e8e2d6' : '#c9c1b4')
      }
      break
    }
    case 'drops': {
      const k = n % 3
      const pts = [[-3, -1], [3, -2], [-1, -4], [2, -5], [0, -2]]
      pts.forEach(([dx, dy], i) => {
        if ((i + k) % 3 === 0) return
        paint(e.x + dx + (k === 2 ? (dx < 0 ? -1 : 1) : 0), e.y + dy - k, 1, 1, i % 2 ? '#29adff' : '#c2e6ff')
      })
      break
    }
    case 'bubble': {
      // a little speech bubble with dots, no words
      const x = e.x - 4
      const y = e.y
      paint(x - 1, y, 11, 5, OUT)
      paint(x, y - 1, 9, 7, OUT)
      paint(x, y, 9, 5, '#fff1e8')
      paint(x + 3, y + 6, 2, 1, OUT)
      paint(x + 3, y + 5, 2, 1, '#fff1e8')
      const dots = (n % 3) + 1
      for (let i = 0; i < dots; i++) paint(x + 2 + i * 2, y + 2, 1, 1, OUT)
      break
    }
    case 'glow':
      glowAt(paint, e.x, e.y, 'rgba(255,236,160,0.16)', [9, 6])
      break
    case 'lines':
      paint(e.x - 4, e.y - 2, 2, 1, '#fff1e8')
      paint(e.x + 3, e.y - 2, 2, 1, '#fff1e8')
      paint(e.x - 3, e.y - 4, 1, 1, '#fff1e8')
      paint(e.x + 3, e.y - 4, 1, 1, '#fff1e8')
      paint(e.x, e.y - 5, 1, 2, '#fff1e8')
      break
    case 'wind': {
      const d = e.s === 'l' ? -1 : 1
      const o = n % 2
      paint(e.x - d * 2 - (d === 1 ? 4 : 0), e.y + o, 4, 1, '#fff1e8')
      paint(e.x - d * 4 - (d === 1 ? 3 : 0), e.y + 4 - o, 3, 1, '#fff1e8')
      break
    }
  }
}

export { COLORS }
