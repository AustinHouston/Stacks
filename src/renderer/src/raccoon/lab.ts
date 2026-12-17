// The raccoon lab (raccoon-lab.html): the raccoon in a fake library, on its own, with buttons for
// every idle bit and reaction, night, reduced motion, a fast-forward and a 2x/4x scale.
//
// For screenshots, query parameters set up a frozen, deterministic frame:
//   ?play=nap&at=12000   play a bit or reaction and freeze `at` ms after it starts
//   &seed=3 &night=1 &reduced=1 &scale=2 &shot=1 (hide the controls) &crop=x,y,w,h (art px)
import type { Paint, PixelPalette, RaccoonEvent } from '../contracts'
import { BIT_LIST, REACTION_LIST, createRaccoon } from './index'
import { fakeLibrary } from './fake'

const q = new URLSearchParams(location.search)
let S = Number(q.get('scale') ?? 4)
const lib = fakeLibrary({ width: Number(q.get('w') ?? 320), height: Number(q.get('h') ?? 180) })
const G = lib.geometry
let crop: number[] | null = q.get('crop') && q.get('crop') !== 'auto' ? q.get('crop')!.split(',').map(Number) : null

const DAY: PixelPalette = { bg: '#d8c7a6', floor: '#9b7653', wood: '#8a5a3b', woodTop: '#a8724c', woodDark: '#5e3a26', shadow: '#3b2a22', ink: '#2a211c', paper: '#f4ead2', accent: '#cc4a3c' }
const NIGHT: PixelPalette = { ...DAY, bg: '#3a3346', floor: '#5a4a44', wood: '#5d4335', woodTop: '#6f5040', woodDark: '#3d2a22', shadow: '#221a1c' }

let night = q.get('night') === '1'
let reduced = q.get('reduced') === '1'
let speed = 1
let hovered: (typeof lib.books)[number] | null = null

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

function shade(c: string, k: number): string {
  const n = parseInt(c.slice(1), 16)
  const f = (v: number): number => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)))
  return '#' + [f(n >> 16), f((n >> 8) & 255), f(n & 255)].map((v) => v.toString(16).padStart(2, '0')).join('')
}

function scene(): void {
  const P = night ? NIGHT : DAY
  paint(0, 0, G.width, G.height, P.bg)
  // wainscot and floor
  paint(0, G.floorY - 20, G.width, 1, shade(P.bg, -0.15))
  paint(0, G.floorY, G.width, G.height - G.floorY, P.floor)
  paint(0, G.floorY, G.width, 1, shade(P.floor, 0.2))
  for (const c of lib.cases) {
    paint(c.x - 2, c.y - 2, c.w + 4, c.h + 2, P.woodDark)
    paint(c.x - 1, c.y - 1, c.w + 2, 2, P.woodTop)
    paint(c.x, c.y + 1, c.w, c.h - 1, shade(P.shadow, 0.1))
  }
  for (const b of lib.books) {
    const col = b.item.opened ? b.color : shade(b.color, 0.25)
    paint(b.x, b.y, b.w, b.h, col)
    paint(b.x, b.y + 2, b.w, 1, shade(col, 0.3))
    paint(b.x, b.y + b.h - 3, b.w, 1, shade(col, 0.3))
    paint(b.x + b.w - 1, b.y, 1, b.h, shade(col, -0.25))
    if (b === hovered) paint(b.x, b.y - 2, b.w, 1, '#fff1e8')
  }
  for (const p of G.planks) {
    paint(p.x0 - 3, p.y, p.x1 - p.x0 + 6, 3, P.wood)
    paint(p.x0 - 3, p.y, p.x1 - p.x0 + 6, 1, P.woodTop)
  }
  // signs
  for (const s of G.signs) {
    paint(s.x - 1, s.y - 1, s.w + 2, s.h + 2, P.woodDark)
    paint(s.x, s.y, s.w, s.h, '#c9a25a')
    paint(s.x + 3, s.y + 3, s.w - 12, 2, P.woodDark)
    if (s.unpushed) {
      paint(s.x + s.w - 6, s.y + 2, 3, 3, '#ff6c24')
    }
  }
  // the New arrivals cart
  const c = G.cart!
  paint(c.x + 2, c.y - 6, 3, 6, '#be4a2f')
  paint(c.x + 6, c.y - 4, 4, 4, '#36604a')
  paint(c.x + 11, c.y - 7, 3, 7, '#b28c3e')
  paint(c.x, c.y, c.w, c.h - 4, '#6b7a8f')
  paint(c.x, c.y, c.w, 2, '#9fb0c4')
  paint(c.x + 3, c.y + 4, c.w - 6, 1, '#55637a')
  paint(c.x + 3, c.y + 7, c.w - 6, 1, '#55637a')
  paint(c.x + 3, c.y + c.h - 4, 4, 4, '#1e1622')
  paint(c.x + c.w - 7, c.y + c.h - 4, 4, 4, '#1e1622')
  paint(c.x + c.w, c.y - 6, 1, 8, '#55637a')
  if (night) paint(0, 0, G.width, G.height, 'rgba(10,8,30,0.25)')
}

function frame(): void {
  scene()
  raccoon.draw(paint)
  const d = document.getElementById('doing')
  if (d) d.textContent = `doing: ${raccoon.doing ?? '—'}   ·   night: ${raccoon.night}   ·   speed ×${speed}   ·   scale ${S}×`
  dirty = false
}

// ---------- frozen frame for screenshots ----------
const play = q.get('play')
const autoCrop = (): number[] => {
  const L = raccoon.look()!
  const cw = Number(q.get('cw') ?? 100)
  const ch = Number(q.get('ch') ?? 64)
  const cx = Math.max(0, Math.min(G.width - cw, L.x - cw / 2))
  const cy = Math.max(0, Math.min(G.height - ch, L.y - ch + 10))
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
  if (strip) {
    // a contact sheet: `count` frames, `every` ms apart, from `at`, 4 to a row
    const [every, count] = strip
    const cols = Math.min(4, count)
    const cw = Number(q.get('cw') ?? 100)
    const ch = Number(q.get('ch') ?? 64)
    const lab = 14
    cv.width = cols * (cw * S + 4)
    cv.height = Math.ceil(count / cols) * (ch * S + lab + 4)
    g.fillStyle = '#1b1720'
    g.fillRect(0, 0, cv.width, cv.height)
    const t0 = t
    for (let i = 0; i < count; i++) {
      const end = t0 + at + i * every
      for (; t <= end; t += 125) raccoon.tick(t)
      crop = autoCrop()
      cell = [(i % cols) * (cw * S + 4), Math.floor(i / cols) * (ch * S + lab + 4) + lab]
      g.save()
      g.beginPath()
      g.rect(cell[0], cell[1], cw * S, ch * S)
      g.clip()
      frame()
      g.restore()
      g.fillStyle = '#f6c63c'
      g.font = '11px ui-monospace, monospace'
      g.fillText(`${play} +${((end - t0) / 1000).toFixed(1)}s  ${raccoon.look()!.body}/${raccoon.look()!.head}`, cell[0] + 2, cell[1] - 3)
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

for (const n of [...BIT_LIST, 'read']) button('bits', n, () => raccoon.debugPlay(n))
for (const e of REACTION_LIST) button('reactions', e, () => raccoon.react(e as RaccoonEvent))
for (const s of [1, 10, 60]) button('options', `×${s}`, () => (speed = s), () => speed === s)
button('options', 'night', () => raccoon.setNight((night = !night)), () => night)
button('options', 'reduced motion', () => raccoon.setReducedMotion((reduced = !reduced)), () => reduced)
button('options', 'add a plank', () => {
  // a new plank high on the last bookcase, then the event, as the shelf would send it
  const c = lib.cases[lib.cases.length - 1]
  const y = c.y + 12 + 4 * (G.planks.filter((p) => p.x0 === c.x + 3).length % 3)
  G.planks.push({ x0: c.x + 3, x1: c.x + c.w - 3, y })
  raccoon.react('new-plank')
})
button('options', 'narrow / wide', () => {
  G.width = G.width === 320 ? 200 : 320
})
button('options', 'click it', () => raccoon.click())
button('options', '2× / 4×', () => {
  S = S === 4 ? 2 : 4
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
