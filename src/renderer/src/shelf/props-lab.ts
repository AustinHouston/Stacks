// The props lab (props-lab.html): every piece of shelf scenery from props.ts on its own, day and night and in
// its hover states, plus a composed hall strip (wall, floor and rug each drawn in two adjacent calls, to prove
// the seams) and composed room and triage strips. A theme switcher re-derives the palette.
//
// Query parameters: ?theme=Dark &scale=3 &seams=1 (mark where adjacent calls meet) &only=lamp|door (captions starting with)
import type { Paint } from '../contracts'
import { applyTheme, THEMES, theme } from '../theme'
import { palette, resetPalette } from './palette'
import * as P from './props'
import type { PropBox } from './props'

const q = new URLSearchParams(location.search)
let S = Number(q.get('scale') ?? 3)
let seams = q.get('seams') === '1'
const only = q.get('only') // show only figures whose caption contains this
applyTheme(q.get('theme') ?? 'Light')

const out = document.getElementById('out')!
const bar = document.getElementById('bar')!

type Draw = (paint: Paint, text: (b: PropBox, s: string) => void) => void

function fig(row: HTMLElement, caption: string, w: number, h: number, draw: Draw, backdrop = true): void {
  if (only && !only.toLowerCase().split('|').some((o) => caption.toLowerCase().startsWith(o))) return
  const f = document.createElement('figure')
  const cv = document.createElement('canvas')
  cv.width = w * S
  cv.height = h * S
  const g = cv.getContext('2d')!
  const paint: Paint = (x, y, ww, hh, c) => {
    g.fillStyle = c
    g.fillRect(x * S, y * S, ww * S, hh * S)
  }
  const pal = palette()
  if (backdrop) paint(0, 0, w, h, pal.bg)
  const text = (b: PropBox, s: string): void => {
    g.save()
    g.fillStyle = pal.ink
    g.font = `600 ${Math.round(b.h * S * 0.78)}px -apple-system, BlinkMacSystemFont, sans-serif`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.beginPath()
    g.rect(b.x * S, b.y * S, b.w * S, b.h * S)
    g.clip()
    g.fillText(s, (b.x + b.w / 2) * S, (b.y + b.h / 2) * S + 1)
    g.restore()
  }
  draw(paint, text)
  f.append(cv)
  const c = document.createElement('figcaption')
  c.textContent = caption
  f.append(c)
  row.append(f)
}

function section(title: string): HTMLElement {
  const h = document.createElement('h2')
  h.textContent = title
  const row = document.createElement('div')
  row.className = 'row'
  out.append(h, row)
  return row
}

function seam(paint: Paint, x: number, y: number, h: number): void {
  if (seams) for (let i = 0; i < h; i += 2) paint(x, y + i, 1, 1, '#ff00ff')
}

const S_ = P.SIZE
const BOOKS = ['#7c3632', '#36604a', '#30446c', '#b28c3e', '#326e70', '#64426a', '#a2583a']

/** Flat books on the cart's trays, as the shelf lays them, then the trays' lips over them. */
function cartWithBooks(paint: Paint, b: PropBox): void {
  const pal = palette()
  P.cart(paint, pal, b)
  P.cartShelves(b).forEach((s, si) => {
    const n = si === 0 ? 4 : 2
    for (let k = 0; k < n; k++) {
      const w = 52 + ((k * 13 + si * 7) % 18)
      const x = s.x0 + Math.floor((s.x1 - s.x0 - w) / 2) + ((k * 5) % 5) - 2
      const y = s.y - (k + 1) * 10
      const c = BOOKS[(k + si * 3) % BOOKS.length]
      paint(x, y, w, 10, c)
      paint(x, y, w, 1, '#f4ead2')
      paint(x + w - 3, y + 1, 3, 8, '#efe4cc')
    }
  })
  P.cart(paint, pal, b, { front: true })
}

function hall(row: HTMLElement, night: boolean): void {
  const W = 520
  const wallH = 170
  const floorH = 44
  fig(row, `Hall ${night ? 'night' : 'day'}: wall split at 197, floor at 260, rug at 231 (two calls each)`, W, wallH + floorH, (paint, text) => {
    const pal = palette()
    P.hallWall(paint, pal, { x: 0, y: 0, w: 197, h: wallH }, night)
    P.hallWall(paint, pal, { x: 197, y: 0, w: W - 197, h: wallH }, night)
    P.hallFloor(paint, pal, { x: 0, y: wallH, w: 260, h: floorH })
    P.hallFloor(paint, pal, { x: 260, y: wallH, w: W - 260, h: floorH })
    const ry = wallH + 11
    const rh = 24
    P.rug(paint, pal, { x: 0, y: ry, w: 231, h: rh }, { left: true, right: false })
    P.rug(paint, pal, { x: 231, y: ry, w: W - 231, h: rh }, { left: false, right: true })
    // the cart stands on the floor behind the rug, far left
    cartWithBooks(paint, { x: 14, y: wallH + 8 - S_.cart.h, ...S_.cart })
    const s1 = { x: 24, y: 20, w: 92, h: 22 }
    const s2 = { x: 300, y: 0, w: 96, h: 22 }
    P.hangingSign(paint, pal, s1)
    P.hangingSign(paint, pal, s2)
    text(P.hangingSignFace(s1), 'New arrivals · 6')
    text(P.hangingSignFace(s2), 'Reading list')
    seam(paint, 197, 30, wallH - 30)
    seam(paint, 260, wallH, floorH)
    seam(paint, 231, ry - 6, rh + 12)
  })
}

/** The top of a room's wall: crown moulding, frieze, picture rail. */
function upperWall(paint: Paint, W: number, night: boolean): void {
  const pal = palette()
  P.crownMoulding(paint, pal, { x: 0, y: 0, w: W, h: P.BAND.crownMoulding })
  P.frieze(paint, pal, { x: 0, y: P.BAND.crownMoulding - 2, w: W, h: P.BAND.frieze }, night)
  P.pictureRail(paint, pal, { x: 0, y: P.BAND.crownMoulding - 2 + P.BAND.frieze, w: W, h: P.BAND.pictureRail })
}

function room(row: HTMLElement, night: boolean): void {
  const W = 420
  const wallH = 200
  const floorH = 32
  fig(row, `Room ${night ? 'night' : 'day'}`, W, wallH + floorH, (paint) => {
    const pal = palette()
    P.roomWall(paint, pal, { x: 0, y: 0, w: W, h: wallH }, night)
    upperWall(paint, W, night)
    P.chart(paint, pal, { x: 340, y: 130 - S_.chart.h, ...S_.chart }, 1)
    P.wallSconce(paint, pal, { x: 208, y: 96, ...S_.wallSconce }, night)
    P.roomFloor(paint, pal, { x: 0, y: wallH, w: W, h: floorH })
    P.roomRug(paint, pal, { x: 80, y: wallH + 6, w: 260, h: 22 })
    P.door(paint, pal, { x: 14, y: wallH - S_.door.h, ...S_.door }, false)
    P.plant(paint, pal, { x: 66, y: wallH - S_.plant.h + 2, ...S_.plant })
    P.painting(paint, pal, { x: 120, y: 60, ...S_.painting }, 0)
    P.windowProp(paint, pal, { x: 236, y: 60, w: 40, h: 56 }, night)
    P.decor(paint, pal, { x: 186, y: 66, ...P.DECOR_SIZE.clock }, 'clock', night)
    P.decor(paint, pal, { x: 120, y: wallH - P.DECOR_SIZE.sideTable.h + 2, ...P.DECOR_SIZE.sideTable }, 'sideTable', night)
    P.armchair(paint, pal, { x: 236, y: wallH - 34, w: 40, h: 36 })
    P.lamp(paint, pal, { x: 290, y: wallH - 64, w: 18, h: 64 }, night)
    P.pendantLamp(paint, pal, { x: 170, y: 0, w: S_.pendantLamp.w, h: 48 }, night)
  })
}

function triage(row: HTMLElement, night: boolean): void {
  const W = 440
  const wallH = 170
  const floorH = 28
  fig(row, `Triage ${night ? 'night' : 'day'} (second crate highlighted)`, W, wallH + floorH, (paint, text) => {
    const pal = palette()
    P.roomWall(paint, pal, { x: 0, y: 0, w: W, h: wallH }, night)
    P.roomFloor(paint, pal, { x: 0, y: wallH, w: W, h: floorH })
    upperWall(paint, W, night)
    P.chart(paint, pal, { x: 70, y: 50, ...S_.chart }, 0)
    P.pendantLamp(paint, pal, { x: 290, y: 0, w: S_.pendantLamp.w, h: 40 }, night)
    P.door(paint, pal, { x: 8, y: wallH - S_.door.h, ...S_.door }, false)
    const tb = { x: 64, y: wallH - 34 + 4, w: 96, h: 34 }
    P.table(paint, pal, tb)
    const top = P.tableTop(tb)
    BOOKS.slice(0, 5).forEach((c, i) => {
      const bx = top.x0 + 8 + i * 16
      paint(bx, top.y - 4, 13, 4, c)
      paint(bx, top.y - 4, 13, 1, '#f4ead2')
    })
    const names = ['Thesis', 'Reading', 'Methods', 'Archive', 'Spectro', 'Machine learning', 'DFT', 'QIS']
    names.forEach((n, i) => {
      const cw = 58
      const cb = { x: 172 + (i % 4) * (cw + 3), y: wallH + 4 - S_.crate.h * (i < 4 ? 1 : 2), w: cw, h: S_.crate.h }
      P.crate(paint, pal, cb, i === 1)
      text(P.crateLabel(cb), n)
    })
  })
}

function alone(): void {
  const r1 = section('Props alone (day / night, hover states)')
  const pal = palette()
  for (const night of [false, true]) {
    fig(r1, `window ${night ? 'night' : 'day'}`, 48, 64, (p) => P.windowProp(p, pal, { x: 4, y: 4, w: 40, h: 56 }, night))
  }
  for (const night of [false, true]) {
    fig(r1, `lamp ${night ? 'night' : 'day'}`, 80, 80, (p) => {
      P.roomWall(p, pal, { x: 0, y: 0, w: 80, h: 70 }, night)
      P.roomFloor(p, pal, { x: 0, y: 70, w: 80, h: 10 })
      P.lamp(p, pal, { x: 31, y: 6, w: 18, h: 64 }, night)
    })
  }
  fig(r1, 'armchair', 48, 44, (p) => P.armchair(p, pal, { x: 4, y: 4, w: 40, h: 36 }))
  fig(r1, 'plant', S_.plant.w + 8, S_.plant.h + 8, (p) => P.plant(p, pal, { x: 4, y: 4, ...S_.plant }))
  fig(r1, 'plant small (18×30)', 26, 38, (p) => P.plant(p, pal, { x: 4, y: 4, w: 18, h: 30 }))
  fig(r1, 'door', S_.door.w + 8, S_.door.h + 8, (p) => P.door(p, pal, { x: 4, y: 4, ...S_.door }, false))
  fig(r1, 'door hover', S_.door.w + 8, S_.door.h + 8, (p) => P.door(p, pal, { x: 4, y: 4, ...S_.door }, true))
  fig(r1, 'door small (30×60)', 38, 68, (p) => P.door(p, pal, { x: 4, y: 4, w: 30, h: 60 }, false))
  fig(r1, 'clock', 28, 28, (p) => P.decor(p, pal, { x: 4, y: 4, ...P.DECOR_SIZE.clock }, 'clock'))
  fig(r1, 'side table', P.DECOR_SIZE.sideTable.w + 8, P.DECOR_SIZE.sideTable.h + 8, (p) => P.decor(p, pal, { x: 4, y: 4, ...P.DECOR_SIZE.sideTable }, 'sideTable'))
  for (const night of [false, true]) {
    fig(r1, `fireplace ${night ? 'night' : 'day'}`, 160, 120, (p) => {
      P.hallWall(p, pal, { x: 0, y: 0, w: 160, h: 106 }, night)
      P.chimneyBreast(p, pal, { x: 32, y: 0, w: 96, h: 106 }, night)
      P.hallFloor(p, pal, { x: 0, y: 106, w: 160, h: 14 })
      P.chimneyBreast(p, pal, { x: 32, y: 0, w: 96, h: 106 }, night) // the hearth over the floor
    })
  }
  fig(r1, 'coffee table', S_.coffeeTable.w + 8, S_.coffeeTable.h + 8, (p) => P.coffeeTable(p, pal, { x: 4, y: 4, ...S_.coffeeTable }, false))
  const ru = section('Upper wall: mouldings, frieze, lights, charts')
  for (const night of [false, true]) {
    fig(ru, `upper wall bands ${night ? 'night' : 'day'}`, 160, 48, (p) => {
      P.roomWall(p, pal, { x: 0, y: 0, w: 160, h: 48 }, night)
      upperWall(p, 160, night)
    })
  }
  for (const night of [false, true]) {
    fig(ru, `pendant ${night ? 'night' : 'day'}`, 80, 120, (p) => {
      P.roomWall(p, pal, { x: 0, y: 0, w: 80, h: 120 }, night)
      P.pendantLamp(p, pal, { x: 27, y: 0, ...S_.pendantLamp }, night)
    })
    fig(ru, `wall sconce ${night ? 'night' : 'day'}`, 50, 44, (p) => {
      P.roomWall(p, pal, { x: 0, y: 0, w: 50, h: 44 }, night)
      P.wallSconce(p, pal, { x: 17, y: 8, ...S_.wallSconce }, night)
    })
  }
  for (let v = 0; v < 2; v++) fig(ru, `chart ${v}`, S_.chart.w + 8, S_.chart.h + 8, (p) => P.chart(p, pal, { x: 4, y: 4, ...S_.chart }, v))
  fig(ru, 'chain', 20, 40, (p) => P.chain(p, pal, 10, 2, 38))

  const rp = section('Paintings (variant 0–3), the cart')
  for (let v = 0; v < 4; v++) fig(rp, `painting ${v}`, S_.painting.w + 8, S_.painting.h + 8, (p) => P.painting(p, pal, { x: 4, y: 4, ...S_.painting }, v))
  fig(rp, 'cart', S_.cart.w + 8, S_.cart.h + 8, (p) => P.cart(p, pal, { x: 4, y: 4, ...S_.cart }))
  fig(rp, 'cart with books', S_.cart.w + 8, S_.cart.h + 30, (p) => cartWithBooks(p, { x: 4, y: 26, ...S_.cart }))

  const r2 = section('Triage props, signs')
  fig(r2, 'table', 104, 42, (p) => P.table(p, pal, { x: 4, y: 4, w: 96, h: 34 }))
  const CR = { x: 4, y: 4, ...S_.crate }
  const cW = S_.crate.w + 8
  const cH = S_.crate.h + 8
  fig(r2, 'crate', cW, cH, (p, t) => {
    const b = CR
    P.crate(p, pal, b, false)
    t(P.crateLabel(b), 'Thesis')
  })
  fig(r2, 'crate highlight', cW, cH, (p, t) => {
    const b = CR
    P.crate(p, pal, b, true)
    t(P.crateLabel(b), 'Thesis')
  })
  fig(r2, 'crate, faces empty', cW, cH, (p) => P.crate(p, pal, CR, false))
  fig(r2, 'hanging sign', 80, 30, (p, t) => {
    const b = { x: 4, y: 4, w: 72, h: 22 }
    P.hangingSign(p, pal, b)
    t(P.hangingSignFace(b), 'Projects')
  })
  fig(r2, 'hanging sign, wide, face empty', 128, 30, (p) => P.hangingSign(p, pal, { x: 4, y: 4, w: 120, h: 22 }))

  const r3 = section('Rugs at several heights (both ends capped), room rugs')
  for (const h of [14, 18, 22, 26, 32]) {
    fig(r3, `rug h=${h}`, 200, h + 8, (p) => {
      P.hallFloor(p, pal, { x: 0, y: 0, w: 200, h: h + 8 })
      P.rug(p, pal, { x: 4, y: 4, w: 192, h }, { left: true, right: true })
    })
  }
  for (const [w, h] of [[120, 16], [180, 20], [260, 26]]) {
    fig(r3, `roomRug ${w}×${h}`, w + 8, h + 8, (p) => {
      P.roomFloor(p, pal, { x: 0, y: 0, w: w + 8, h: h + 8 })
      P.roomRug(p, pal, { x: 4, y: 4, w, h })
    })
  }
  const r4 = section('Runner tiling: three uncapped calls (seams at 101 and 233)')
  fig(r4, 'rug, no caps', 360, 32, (p) => {
    P.hallFloor(p, pal, { x: 0, y: 0, w: 360, h: 32 })
    P.rug(p, pal, { x: 0, y: 4, w: 101, h: 24 }, { left: false, right: false })
    P.rug(p, pal, { x: 101, y: 4, w: 132, h: 24 }, { left: false, right: false })
    P.rug(p, pal, { x: 233, y: 4, w: 127, h: 24 }, { left: false, right: false })
    seam(p, 101, 0, 32)
    seam(p, 233, 0, 32)
  })
}

function render(): void {
  resetPalette()
  out.textContent = ''
  const rh = section('Hall')
  hall(rh, false)
  hall(rh, true)
  const rr = section('Room')
  room(rr, false)
  room(rr, true)
  const rt = section('Triage room')
  triage(rt, false)
  triage(rt, true)
  alone()
}

// controls
for (const t of THEMES) {
  const b = document.createElement('button')
  b.textContent = t.name
  b.onclick = (): void => {
    applyTheme(t.name)
    sync()
    render()
  }
  b.dataset.theme = t.name
  bar.append(b)
}
const seamBtn = document.createElement('button')
seamBtn.textContent = 'Seams'
seamBtn.onclick = (): void => {
  seams = !seams
  sync()
  render()
}
bar.append(seamBtn)
for (const s of [2, 3, 4]) {
  const b = document.createElement('button')
  b.textContent = `${s}×`
  b.dataset.scale = String(s)
  b.onclick = (): void => {
    S = s
    sync()
    render()
  }
  bar.append(b)
}
function sync(): void {
  for (const b of bar.querySelectorAll<HTMLButtonElement>('button[data-theme]')) b.setAttribute('aria-pressed', String(b.dataset.theme === theme().name))
  for (const b of bar.querySelectorAll<HTMLButtonElement>('button[data-scale]')) b.setAttribute('aria-pressed', String(Number(b.dataset.scale) === S))
  seamBtn.setAttribute('aria-pressed', String(seams))
}
sync()
render()
