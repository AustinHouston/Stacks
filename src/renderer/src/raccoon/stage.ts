// The raccoon lab's stage: the raccoon in a fake hall, room or triage room (fake.ts) drawn with the
// shelf's own prop painters, with buttons for every bit and reaction, the scenes, night, reduced
// motion, a fast-forward and the scale.
//
// For screenshots, query parameters set up a frozen, deterministic frame:
//   ?scene=hall&play=sweep&at=12000   play a bit or reaction and freeze `at` ms after it starts
//   &seed=3 &night=1 &reduced=1 &scale=2 &shot=1 (hide the controls) &crop=x,y,w,h | crop=auto (&cw=&ch=)
//   &strip=every,count   a contact sheet of `count` frames `every` ms apart, from `at`
import type { Paint, PixelPalette, RaccoonEvent, StageGeometry } from '../contracts'
import * as props from '../shelf/props'
import { BIT_LIST, REACTION_LIST, createRaccoon } from './index'
import { FakeBook, FakeLibrary, fakeLibrary } from './fake'
import { shade } from './draw'

const q = new URLSearchParams(location.search)
let S = Number(q.get('scale') ?? 1)
const W = Number(q.get('w') ?? 720)
const H = Number(q.get('h') ?? 360)
let lib: FakeLibrary = fakeLibrary({ scene: (q.get('scene') as StageGeometry['scene']) ?? 'room', width: W, height: H })
let G = lib.geometry
let crop: number[] | null = q.get('crop') && q.get('crop') !== 'auto' ? q.get('crop')!.split(',').map(Number) : null

const DAY: PixelPalette = { bg: '#d8c7a6', floor: '#9b7653', wood: '#8a5a3b', woodTop: '#a8724c', woodDark: '#5e3a26', shadow: '#3b2a22', ink: '#2a211c', paper: '#f4ead2', accent: '#cc4a3c' }
const NIGHT: PixelPalette = { ...DAY, bg: '#3a3346', floor: '#5a4a44', wood: '#5d4335', woodTop: '#6f5040', woodDark: '#3d2a22', shadow: '#221a1c' }

let night = q.get('night') === '1'
let reduced = q.get('reduced') === '1'
let speed = 1
let hovered: FakeBook | null = null

const cv = document.getElementById('stage') as HTMLCanvasElement
const g = cv.getContext('2d')!
if (q.get('shot') === '1') document.body.classList.add('shot')

const raccoon = createRaccoon(
  {
    geometry: () => G,
    palette: () => (night ? NIGHT : DAY),
    requestRedraw: () => (dirty = true),
    avoid: () => (hovered ? { x: hovered.x, y: hovered.y - 2, w: hovered.w, h: hovered.h + 2 } : null)
  },
  { seed: Number(q.get('seed') ?? 1) }
)
raccoon.setNight(night)
raccoon.setReducedMotion(reduced)

let dirty = true

function size(): void {
  const [, , cw, ch] = crop ?? [0, 0, G.width, G.height]
  cv.width = cw * S
  cv.height = ch * S
}

let cell = [0, 0]
const paint: Paint = (x, y, w, h, c) => {
  g.fillStyle = c
  const ox = crop ? crop[0] : 0
  const oy = crop ? crop[1] : 0
  g.fillRect(cell[0] + (x - ox) * S, cell[1] + (y - oy) * S, w * S, h * S)
}

function book(b: FakeBook): void {
  const col = b.item.opened ? b.color : shade(b.color, 0.2)
  paint(b.x, b.y, b.w, b.h, col)
  paint(b.x, b.y, 1, b.h, shade(col, 0.2))
  paint(b.x + b.w - 1, b.y, 1, b.h, shade(col, -0.3))
  if (b.h > 20) {
    paint(b.x, b.y + 5, b.w, 2, '#d4a24a')
    paint(b.x, b.y + b.h - 7, b.w, 2, '#d4a24a')
    paint(b.x + 3, b.y + 14, b.w - 6, 3, shade(col, 0.45)) // where the name would go
    paint(b.x + 4, b.y + 20, b.w - 8, 2, shade(col, 0.45))
  } else paint(b.x + b.w - 4, b.y + 1, 3, b.h - 2, '#f4ead2')
  if (!b.item.opened) for (let i = 0; i < b.w; i += 3) paint(b.x + i, b.y, 1, 1, '#e8e2d6')
  if (b === hovered) paint(b.x, b.y - 3, b.w, 2, '#fff1e8')
}

function scene(): void {
  const P = night ? NIGHT : DAY
  const L = lib
  const full = { x: 0, y: 0, w: G.width, h: L.wallY }
  const floor = { x: 0, y: L.wallY, w: G.width, h: G.height - L.wallY }
  if (L.scene === 'hall') {
    props.hallWall(paint, P, full, night)
    props.hallFloor(paint, P, floor)
  } else {
    props.roomWall(paint, P, full, night)
    props.roomFloor(paint, P, floor)
  }
  if (L.rug) {
    if (L.scene === 'hall') props.rug(paint, P, { x: L.rug.x0, y: L.rug.y, w: L.rug.x1 - L.rug.x0, h: L.rug.h }, { left: true, right: true })
    else props.roomRug(paint, P, { x: L.rug.x0, y: L.rug.y, w: L.rug.x1 - L.rug.x0, h: L.rug.h })
  }
  for (const d of L.decor) {
    const b = d.box
    if (d.kind === 'window') props.windowProp(paint, P, b, night)
    if (d.kind === 'lamp') props.lamp(paint, P, b, night)
    if (d.kind === 'armchair') props.armchair(paint, P, b)
    if (d.kind === 'door') props.door(paint, P, b, false)
    if (d.kind === 'table') props.table(paint, P, b)
    if (d.kind === 'crate') props.crate(paint, P, b, false)
    if (d.kind === 'stack') {
      // a stack end: a tall panel with a name plate, the shelves receding behind it
      paint(b.x + b.w, b.y + 6, 10, b.h - 6, shade(P.woodDark, -0.3))
      paint(b.x - 2, b.y - 3, b.w + 4, b.h + 3, P.woodDark)
      paint(b.x, b.y, b.w, b.h, P.wood)
      paint(b.x, b.y, b.w, 2, P.woodTop)
      paint(b.x + 8, b.y + 30, b.w - 16, 22, P.paper)
      paint(b.x + 12, b.y + 36, b.w - 24, 3, P.ink)
      paint(b.x + 12, b.y + 43, b.w - 34, 2, shade(P.ink, 0.4))
      paint(b.x + 6, b.y + 70, b.w - 12, b.h - 80, shade(P.wood, -0.1))
    }
  }
  for (const c of L.cases) {
    paint(c.x - 4, c.y - 4, c.w + 8, c.h + 4, P.woodDark)
    paint(c.x - 3, c.y - 3, c.w + 6, 3, P.woodTop)
    paint(c.x + 2, c.y + 2, c.w - 4, c.h - 2, shade(P.shadow, 0.1))
  }
  if (L.scene !== 'triage') for (const b of L.books) book(b)
  if (L.scene !== 'triage')
    for (const p of G.planks) {
      paint(p.x0 - 4, p.y, p.x1 - p.x0 + 8, 4, P.wood)
      paint(p.x0 - 4, p.y, p.x1 - p.x0 + 8, 1, P.woodTop)
    }
  if (L.scene === 'triage') for (const b of L.books) book(b)
  // project signs (in the hall, the project stack ends carry them)
  for (const s of G.signs) {
    if (L.scene === 'hall') {
      paint(s.x + 18, s.y + 58, 24, 8, s.unpushed ? '#ff6c24' : '#36604a')
      continue
    }
    paint(s.x - 1, s.y - 1, s.w + 2, s.h + 2, P.woodDark)
    paint(s.x, s.y, s.w, s.h, '#c9a25a')
    paint(s.x + 6, s.y + 6, s.w - 24, 3, P.woodDark)
    if (s.unpushed) paint(s.x + s.w - 12, s.y + 5, 6, 6, '#ff6c24')
  }
  const c = G.cart
  if (c) {
    // the New arrivals cart: a book trolley with two trays
    paint(c.x, c.y, 3, c.h - 6, '#55637a')
    paint(c.x + c.w - 3, c.y, 3, c.h - 6, '#55637a')
    paint(c.x, c.y, c.w, 4, '#9fb0c4')
    paint(c.x, c.y + 28, c.w, 4, '#9fb0c4')
    let bx = c.x + 6
    for (const [w, h, col] of [[14, 22, '#be4a2f'], [12, 18, '#36604a'], [16, 24, '#b28c3e'], [12, 20, '#30446c']] as const) {
      paint(bx, c.y - h, w, h, col)
      bx += w + 2
    }
    paint(c.x + 6, c.y + 14, 30, 14, '#64426a')
    for (const wx of [c.x + 4, c.x + c.w - 12]) {
      paint(wx, c.y + c.h - 8, 8, 8, '#1e1622')
      paint(wx + 3, c.y + c.h - 5, 2, 2, '#83769c')
    }
  }
  if (night) paint(0, 0, G.width, G.height, 'rgba(10,8,30,0.30)')
}

function frame(): void {
  scene()
  raccoon.draw(paint)
  const d = document.getElementById('doing')
  if (d) d.textContent = `${lib.scene} · doing: ${raccoon.doing ?? '—'} · night: ${raccoon.night} · speed ×${speed} · scale ${S}×`
  dirty = false
}

function setScene(s: StageGeometry['scene']): void {
  lib = fakeLibrary({ scene: s, width: W, height: H })
  G = lib.geometry
  hovered = null
  raccoon.react('scene')
  size()
  dirty = true
}

// ---------- frozen frame for screenshots ----------
const play = q.get('play')
const autoCrop = (): number[] => {
  const L = raccoon.look()!
  const cw = Number(q.get('cw') ?? 160)
  const ch = Number(q.get('ch') ?? 100)
  const cx = Math.max(0, Math.min(G.width - cw, L.x - cw / 2))
  const cy = Math.max(0, Math.min(G.height - ch, L.y - ch + 16))
  return [Math.round(cx), Math.round(cy), cw, ch]
}
if (play) {
  const at = Number(q.get('at') ?? 3000)
  let t = 0
  raccoon.tick(t)
  // let it settle (it may start mid-walk)
  for (; t < 1000; t += 125) raccoon.tick(t)
  raccoon.debugPlay(play)
  const strip = q.get('strip')?.split(',').map(Number)
  const fixed = q.get('crop') && q.get('crop') !== 'auto' ? q.get('crop')!.split(',').map(Number) : null
  if (strip) {
    const [every, count] = strip
    const cols = Number(q.get('cols') ?? Math.min(4, count))
    const cw = fixed ? fixed[2] : Number(q.get('cw') ?? 160)
    const ch = fixed ? fixed[3] : Number(q.get('ch') ?? 100)
    const lab = 14
    cv.width = cols * (cw * S + 4)
    cv.height = Math.ceil(count / cols) * (ch * S + lab + 4)
    g.fillStyle = '#1b1720'
    g.fillRect(0, 0, cv.width, cv.height)
    const t0 = t
    for (let i = 0; i < count; i++) {
      const end = t0 + at + i * every
      for (; t <= end; t += 125) raccoon.tick(t)
      crop = fixed ?? autoCrop()
      cell = [(i % cols) * (cw * S + 4), Math.floor(i / cols) * (ch * S + lab + 4) + lab]
      g.save()
      g.beginPath()
      g.rect(cell[0], cell[1], cw * S, ch * S)
      g.clip()
      frame()
      g.restore()
      g.fillStyle = '#f6c63c'
      g.font = '11px ui-monospace, monospace'
      g.fillText(`+${((end - t0) / 1000).toFixed(1)}s ${raccoon.doing ?? ''} ${raccoon.look()!.body}/${raccoon.look()!.head}`, cell[0] + 2, cell[1] - 3)
    }
  } else {
    const end = t + at
    for (; t <= end; t += 125) raccoon.tick(t)
    if (q.get('crop') === 'auto') crop = autoCrop()
    size()
    frame()
  }
  ;(window as unknown as { labReady: boolean }).labReady = true
} else {
  size()
  let sim = 0
  let real = performance.now()
  raccoon.tick(sim)
  setInterval(() => {
    const n = performance.now()
    sim += (n - real) * speed
    real = n
    if (raccoon.tick(sim) || dirty) frame()
  }, 125)
  frame()
}

// ---------- controls ----------
function button(parent: string, label: string, on: () => void, pressed?: () => boolean): void {
  const b = document.createElement('button')
  b.textContent = label
  const sync = (): void => {
    if (pressed) b.setAttribute('aria-pressed', String(pressed()))
  }
  b.onclick = () => {
    on()
    sync()
    document.querySelectorAll<HTMLButtonElement>('button').forEach((x) => x.dispatchEvent(new Event('sync')))
    dirty = true
  }
  b.addEventListener('sync', sync)
  sync()
  document.getElementById(parent)!.append(b)
}

for (const s of ['hall', 'room', 'triage'] as const) button('scenes', s, () => setScene(s), () => lib.scene === s)
for (const n of [...BIT_LIST, 'read']) button('bits', n, () => raccoon.debugPlay(n))
for (const e of REACTION_LIST) button('reactions', e, () => raccoon.react(e as RaccoonEvent))
for (const s of [1, 10, 60]) button('options', `×${s}`, () => (speed = s), () => speed === s)
button('options', 'night', () => raccoon.setNight((night = !night)), () => night)
button('options', 'reduced motion', () => raccoon.setReducedMotion((reduced = !reduced)), () => reduced)
button('options', 'add a plank', () => {
  // a new plank high on the last bookcase, then the event, as the shelf would send it
  const c = lib.cases[lib.cases.length - 1]
  if (!c) return
  G.planks.push({ x0: c.x + 6, x1: c.x + c.w - 6, y: c.y + 20 + 4 * (G.planks.length % 3) })
  raccoon.react('new-plank')
})
button('options', 'click it', () => raccoon.click())
button('options', '1× / 2× / 3×', () => {
  S = S >= 3 ? 1 : S + 1
  size()
})

cv.addEventListener('mousemove', (ev) => {
  const r = cv.getBoundingClientRect()
  const x = Math.floor((ev.clientX - r.left) / S) + (crop ? crop[0] : 0)
  const y = Math.floor((ev.clientY - r.top) / S) + (crop ? crop[1] : 0)
  hovered = lib.books.find((b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) ?? null
  cv.style.cursor = raccoon.hit(x, y) ? 'pointer' : 'default'
  dirty = true
})
cv.addEventListener('mouseleave', () => (hovered = null))
cv.addEventListener('click', (ev) => {
  const r = cv.getBoundingClientRect()
  const x = Math.floor((ev.clientX - r.left) / S) + (crop ? crop[0] : 0)
  const y = Math.floor((ev.clientY - r.top) / S) + (crop ? crop[1] : 0)
  if (raccoon.hit(x, y)) raccoon.click()
})
