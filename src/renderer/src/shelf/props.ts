// Scenery for the Shelf view: the hall's wall, floor and ornate red rug, the rooms' decor, the triage room's
// table and crates. Pure painting functions in art pixels, no state, no text: where a prop carries words
// (a hanging sign, a crate label), the shelf draws them crisp on top in the face box the prop reports.
// Both faces are light (cream paper): letter them in dark ink (pal.ink).
//
// Owned by the props art work; the shelf (index.ts, layout, draw) only calls these. Signatures are the
// contract between the two: change them only together.
//
// House style (as in OpenTex's Writing Garden and Starship): wood, wall and floor come from the theme's
// palette; the rug, brass, glass and greenery are fixed pixel-art tones; light is ordered dithering, never a
// smooth gradient; outlines are 1 px. Patterns that repeat along a wall or floor are aligned to absolute x,
// so two calls for adjacent spans join without a seam.
import type { Paint, PixelPalette } from '../contracts'

export interface PropBox {
  x: number
  y: number
  w: number
  h: number
}

/** Natural sizes, in art pixels, of the props that don't stretch. The shelf lays out with these. */
export const SIZE = {
  window: { w: 40, h: 56 },
  lamp: { w: 18, h: 64 },
  armchair: { w: 40, h: 36 },
  plant: { w: 28, h: 48 }, // a floor plant
  door: { w: 44, h: 100 }, // a full room door beside the tall bookcases
  hangingSign: { w: 72, h: 22 }, // plaque plus its chains; may be drawn wider for long names
  table: { w: 96, h: 34 },
  crate: { w: 52, h: 36 },
  cart: { w: 92, h: 78 }, // the New arrivals book truck; its handle top to the floor under its wheels
  painting: { w: 44, h: 38 }, // frame 44 × 34 under a 4 px hook and wire
  chart: { w: 64, h: 50 }, // frame 64 × 46 under a 4 px hook and wire
  pendantLamp: { w: 26, h: 60 }, // the chain stretches with the height; the shade is the bottom 12 px
  wallSconce: { w: 16, h: 28 },
  coffeeTable: { w: 28, h: 24 }, // a low round table with two cups of coffee
  fireplace: { w: 66, h: 50 }, // the surround and mantel on a chimney breast; the hearth is 4 px more below
} as const

/** How far the lamp's light spills outside its box. It is dithered translucent light laid over whatever is
 *  already drawn, so draw the lamp after the wall and floor (and after anything it should light). */
export const LAMP_SPILL = { side: 30, above: 0, below: 6 } as const

// ---------- Colour ----------

type RGB = [number, number, number]
const WHITE: RGB = [255, 255, 255]
const BLACK: RGB = [0, 0, 0]

function parse(c: string | undefined): RGB {
  const s = (c ?? '').trim()
  if (s[0] === '#') {
    if (s.length === 4) return [1, 2, 3].map((i) => parseInt(s[i] + s[i], 16)) as RGB
    return [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) as RGB
  }
  const m = s.match(/[\d.]+/g)
  return m ? (m.slice(0, 3).map(Number) as RGB) : [0, 0, 0]
}
const mix = (a: RGB, b: RGB, t: number): RGB => a.map((v, i) => Math.round(v + (b[i] - v) * t)) as RGB
const hex = (c: RGB): string => '#' + c.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')
const lum = (c: RGB): number => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255
const rgba = (c: RGB, a: number): string => `rgba(${c[0]},${c[1]},${c[2]},${a})`

/** Every tone the props use, derived once per palette (and per day/night). */
interface Tones {
  dark: boolean
  night: boolean
  /** A dark theme by day: the windows show dusk (a deep sky, the first stars), never daylight. */
  dusk: boolean
  wall: string
  wallHi: string
  wallLo: string
  wallDeep: string
  wood: string
  woodHi: string
  woodTop: string
  woodMid: string
  woodDark: string
  woodDeep: string
  pine: string
  pineHi: string
  pineLo: string
  pineDeep: string
  floor: string
  floorHi: string
  floorMid: string
  floorAlt: string
  floorDark: string
  floorGap: string
  paper: string
  paperLo: string
  /** Faces for words (signs, crate labels): always a light cream, so dark ink reads in every theme. */
  card: string
  cardLo: string
  wp: string
  wpHi: string
  wpLo: string
  wpDeep: string
  brass: string
  brassHi: string
  brassLo: string
  sky: [string, string, string]
  skyHi: string
  cloud: string
  star: string
  moon: string
  tree: string
  treeLo: string
  // the rug
  red: string
  redHi: string
  redLo: string
  redDeep: string
  indigo: string
  indigoHi: string
  indigoLo: string
  gold: string
  goldHi: string
  goldLo: string
  cream: string
  creamLo: string
  teal: string
  // furniture and greenery
  chair: string
  chairHi: string
  chairLo: string
  chairDeep: string
  pot: string
  potHi: string
  potLo: string
  leaf: string
  leafHi: string
  leafLo: string
  leafDeep: string
  soil: string
  shade: string
  shadeHi: string
  shadeLo: string
  flame: string
  flameCore: string
  candle: string
  /** Lamps burn bright: at night, and always in a dark theme. */
  lit: boolean
  /** Lamp and candle light, as translucent pixels laid over whatever is drawn. */
  light: string
  lightCore: string
  accent: string
  /** A fixed tone, dimmed a little in a dark theme. */
  k: (c: RGB) => string
}

const memo = [new WeakMap<PixelPalette, Tones>(), new WeakMap<PixelPalette, Tones>()]

function tones(pal: PixelPalette, night = false): Tones {
  const cache = memo[night ? 1 : 0]
  const hit = cache.get(pal)
  if (hit) return hit
  const bg0 = parse(pal.bg)
  const dark = pal.dark === 'true' || lum(bg0) < 0.32
  // Night: the lamps take over. Colours are multiplied by warm lamplight (blue falls away fastest), so walls go
  // a deep amber-brown rather than grey. A dark theme is already dim and shifts only a little.
  const mul = (c: RGB, f: RGB): RGB => c.map((v, i) => Math.round(v * f[i])) as RGB
  const fWall: RGB = night ? (dark ? [0.9, 0.82, 0.76] : [0.66, 0.5, 0.38]) : [1, 1, 1]
  const fWood: RGB = night ? (dark ? [0.9, 0.84, 0.8] : [0.74, 0.62, 0.52]) : [1, 1, 1]
  const wall = mul(dark ? mix(bg0, [92, 58, 44], 0.3) : bg0, fWall)
  const wood = mul(parse(pal.wood), fWood)
  const woodTop = mul(parse(pal.woodTop), fWood)
  const woodDark = mul(parse(pal.woodDark), fWood)
  const floor = parse(pal.floor)
  const floorTop = pal.floorTop ? parse(pal.floorTop) : mix(floor, WHITE, dark ? 0.08 : 0.16)
  const floorDark = pal.floorDark ? parse(pal.floorDark) : mix(floor, BLACK, 0.25)
  const paper = parse(pal.paper)
  const pine = mul(mix(parse(pal.wood), [214, 172, 116], 0.45), fWood)
  // Warm wallpaper for the rooms: a dusty terracotta-rose by day, a deep oxblood in a dark theme.
  const wp = mul(dark ? mix(bg0, [112, 52, 50], 0.5) : mix(bg0, [196, 132, 104], 0.36), fWall)
  // Fixed tones dim a little in a dark theme, so they glow in the lamplight instead of glaring.
  const k = (c: RGB): string => hex(dark ? mix(c, [26, 20, 28], 0.14) : c)
  const daySky: RGB[] = [[104, 160, 212], [146, 192, 228], [200, 224, 238]]
  const nightSky: RGB[] = [[18, 22, 48], [28, 38, 74], [44, 56, 98]]
  const duskSky: RGB[] = [[26, 30, 64], [54, 50, 92], [118, 80, 96]]
  const dusk = dark && !night
  const sky = (night ? nightSky : dusk ? duskSky : daySky).map(hex) as [string, string, string]
  const t: Tones = {
    dark,
    night,
    dusk,
    wall: hex(wall),
    wallHi: hex(mix(wall, WHITE, dark ? 0.06 : 0.14)),
    wallLo: hex(mix(wall, BLACK, dark ? 0.18 : 0.08)),
    wallDeep: hex(mix(wall, BLACK, dark ? 0.32 : 0.18)),
    wood: hex(wood),
    woodHi: hex(mix(woodTop, WHITE, dark ? 0.1 : 0.16)),
    woodTop: hex(woodTop),
    woodMid: hex(mix(wood, woodTop, 0.45)),
    woodDark: hex(woodDark),
    woodDeep: hex(mix(woodDark, BLACK, 0.4)),
    pine: hex(pine),
    pineHi: hex(mix(pine, WHITE, 0.2)),
    pineLo: hex(mix(pine, BLACK, 0.18)),
    pineDeep: hex(mix(pine, BLACK, 0.45)),
    floor: hex(floor),
    floorHi: hex(mix(floorTop, WHITE, 0.08)),
    floorMid: hex(mix(floor, floorTop, 0.5)),
    floorAlt: hex(mix(floor, floorDark, 0.35)),
    floorDark: hex(floorDark),
    floorGap: hex(mix(floorDark, BLACK, 0.35)),
    paper: hex(paper),
    paperLo: hex(mix(paper, parse(pal.wood), 0.3)),
    card: hex(dark ? mix(paper, [238, 226, 196], 0.55) : paper),
    cardLo: hex(mix(dark ? mix(paper, [238, 226, 196], 0.55) : paper, parse(pal.wood), 0.3)),
    wp: hex(wp),
    wpHi: hex(mix(wp, dark ? [214, 170, 100] : WHITE, dark ? 0.16 : 0.18)),
    wpLo: hex(mix(wp, BLACK, dark ? 0.16 : 0.1)),
    wpDeep: hex(mix(wp, BLACK, dark ? 0.3 : 0.22)),
    brass: k([200, 150, 62]),
    brassHi: k([242, 210, 128]),
    brassLo: k([136, 96, 38]),
    sky,
    skyHi: night ? '#3c4c84' : dusk ? '#6a5a96' : hex([228, 240, 248]),
    cloud: hex([246, 248, 250]),
    star: '#f4ecd0',
    moon: '#f6eecb',
    tree: night ? '#10162c' : dusk ? '#1a1a30' : k([86, 132, 80]),
    treeLo: night ? '#0b1022' : dusk ? '#121226' : k([60, 102, 64]),
    red: k([150, 30, 38]),
    redHi: k([182, 54, 56]),
    redLo: k([118, 22, 34]),
    redDeep: k([68, 14, 24]),
    indigo: k([30, 40, 84]),
    indigoHi: k([48, 64, 118]),
    indigoLo: k([20, 26, 58]),
    gold: k([222, 166, 66]),
    goldHi: k([246, 208, 120]),
    goldLo: k([166, 116, 42]),
    cream: k([240, 224, 186]),
    creamLo: k([206, 186, 146]),
    teal: k([54, 118, 116]),
    chair: k([62, 104, 78]),
    chairHi: k([92, 140, 104]),
    chairLo: k([42, 76, 58]),
    chairDeep: k([26, 50, 40]),
    pot: k([190, 100, 62]),
    potHi: k([220, 140, 94]),
    potLo: k([140, 68, 42]),
    leaf: k([70, 130, 72]),
    leafHi: k([120, 178, 96]),
    leafLo: k([46, 96, 58]),
    leafDeep: k([30, 66, 46]),
    soil: k([62, 42, 32]),
    shade: night || dark ? '#f2cf86' : k([236, 210, 160]),
    shadeHi: night || dark ? '#fff0c4' : k([248, 232, 194]),
    shadeLo: night || dark ? '#d6a456' : k([206, 172, 120]),
    flame: '#ffd36a',
    flameCore: '#fff6cf',
    candle: k([240, 230, 206]),
    lit: night || dark,
    light: night || dark ? rgba([255, 178, 84], dark ? 0.16 : 0.2) : rgba([255, 204, 120], 0.12),
    lightCore: night || dark ? rgba([255, 214, 140], dark ? 0.2 : 0.24) : rgba([255, 226, 160], 0.12),
    accent: pal.accent,
    k,
  }
  cache.set(pal, t)
  return t
}

// ---------- Pixel helpers ----------

const mod = (a: number, n: number): number => ((a % n) + n) % n
const ib = (b: PropBox): PropBox => ({ x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) })

/** A paint that only touches the box (so tiled patterns can be drawn in absolute coordinates). */
function clip(paint: Paint, b: PropBox): Paint {
  return (x, y, w, h, c) => {
    const x0 = Math.max(x, b.x)
    const y0 = Math.max(y, b.y)
    const x1 = Math.min(x + w, b.x + b.w)
    const y1 = Math.min(y + h, b.y + b.h)
    if (x1 > x0 && y1 > y0) paint(x0, y0, x1 - x0, y1 - y0, c)
  }
}

/** A paint that leaves the pixels where `hole` is true unpainted (box: where the hole can be, for speed). */
function except(paint: Paint, hole: (x: number, y: number) => boolean, box: PropBox): Paint {
  return (x, y, w, h, c) => {
    if (x >= box.x + box.w || x + w <= box.x || y >= box.y + box.h || y + h <= box.y) return paint(x, y, w, h, c)
    for (let yy = y; yy < y + h; yy++) {
      let start = -1
      for (let xx = x; xx <= x + w; xx++) {
        const on = xx < x + w && !hole(xx, yy)
        if (on && start < 0) start = xx
        if (!on && start >= 0) {
          paint(start, yy, xx - start, 1, c)
          start = -1
        }
      }
    }
  }
}

/** Paint a region pixel by pixel from a colour function, merging runs of one colour into one rectangle. */
function runs(p: Paint, x0: number, y0: number, w: number, h: number, f: (x: number, y: number) => string | null): void {
  for (let y = y0; y < y0 + h; y++) {
    let start = x0
    let cur: string | null = null
    for (let x = x0; x <= x0 + w; x++) {
      const c = x < x0 + w ? f(x, y) : null
      if (c !== cur) {
        if (cur) p(start, y, x - start, 1, cur)
        cur = c
        start = x
      }
    }
  }
}

function hash(a: number, b = 0): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul((b | 0) + 0x165667b1, 0x85ebca77)
  h ^= h >>> 15
  h = Math.imul(h, 0x2c1b3c6d)
  h ^= h >>> 12
  h = Math.imul(h, 0x297a2d39)
  h ^= h >>> 15
  return (h >>> 0) / 4294967296
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
const bayer = (x: number, y: number): number => BAYER[(mod(y, 4) << 2) | mod(x, 4)]

/** Warm light as banded ordered dither of translucent pixels: an ellipse centred on (cx, cy), full in the middle,
 *  then a 50% and a 25% band toward the rim. */
function glow(p: Paint, cx: number, cy: number, rx: number, ry: number, s: number, col: string): void {
  if (rx < 1 || ry < 1) return
  runs(p, Math.floor(cx - rx), Math.floor(cy - ry), Math.ceil(2 * rx) + 1, Math.ceil(2 * ry) + 1, (x, y) => {
    const dx = (x + 0.5 - cx) / rx
    const dy = (y + 0.5 - cy) / ry
    const d = Math.sqrt(dx * dx + dy * dy)
    if (d >= 1) return null
    const f = (1 - d) * s
    const cover = f > 0.36 ? 16 : f > 0.16 ? 8 : 4
    return bayer(x, y) < cover ? col : null
  })
}

/** Left and right (exclusive) of an arch-topped shape's row `ly`: a semicircle of radius w/2 on a rectangle. */
function archSpan(w: number, ly: number): [number, number] | null {
  const r = w / 2
  if (ly >= r) return [0, w]
  const dy = r - ly - 0.5
  const half = Math.sqrt(Math.max(0, r * r - dy * dy))
  const l = Math.round(r - half)
  const rr = Math.round(r + half)
  return rr > l ? [l, rr] : null
}

function fillArch(p: Paint, x: number, y: number, w: number, h: number, c: string): void {
  for (let ly = 0; ly < h; ly++) {
    const s = archSpan(w, ly)
    if (s) p(x + s[0], y + ly, s[1] - s[0], 1, c)
  }
}

// ---------- Shared pieces ----------

/** Sky behind glass: three dithered bands, clouds or stars and moon, a line of treetops. `inside` says which
 *  pixels are glass. Seeded by absolute position so every window shows its own bit of sky. */
function skyView(
  p: Paint,
  t: Tones,
  gx: number,
  gy: number,
  gw: number,
  gh: number,
  inside: (x: number, y: number) => boolean,
  seed: number,
  moon: boolean,
): void {
  const b1 = gy + Math.round(gh * 0.34)
  const b2 = gy + Math.round(gh * 0.66)
  const treeBase = gy + gh
  const treeH = (x: number): number =>
    Math.round(3 + 2 * Math.sin(x * 0.45 + seed) + 1.5 * Math.sin(x * 1.3 + seed * 3) + (hash(x, seed) < 0.25 ? 1 : 0))
  runs(p, gx, gy, gw, gh, (x, y) => {
    if (!inside(x, y)) return null
    const th = treeH(x)
    if (y >= treeBase - th) return y >= treeBase - th + 2 && (x + y) % 3 !== 0 ? t.treeLo : t.tree
    let c = y < b1 ? t.sky[0] : y < b2 ? t.sky[1] : t.sky[2]
    if (y === b1 && x & 1) c = t.sky[0]
    if (y === b2 && !(x & 1)) c = t.sky[1]
    if (t.night || t.dusk) {
      // At dusk only the brightest stars are out, high in the sky.
      const hs = hash(x * 7 + seed, y * 13)
      if (t.night ? y < b2 + 2 && hs < 0.018 : y < b1 + 1 && hs < 0.009) c = hs < 0.004 ? t.moon : t.star
    }
    return c
  })
  const day = !t.night && !t.dusk
  if (day) {
    // two short glints across the glass
    for (const [ox, oy, n] of [[0.25, 0.55, 5], [0.62, 0.7, 3]]) {
      const sx = gx + Math.round(gw * ox)
      const sy = gy + Math.round(gh * oy)
      for (let i = 0; i < n; i++) if (inside(sx + i, sy - i)) p(sx + i, sy - i, 1, 1, t.skyHi)
    }
  }
  if (!day && moon) {
    const mx = gx + gw - 8
    const my = gy + 7
    runs(p, mx - 4, my - 4, 9, 9, (x, y) => {
      const dx = x - mx
      const dy = y - my
      const inMoon = dx * dx + dy * dy <= 10
      const bite = (dx + 2) * (dx + 2) + (dy - 1) * (dy - 1) <= 7
      return inMoon && !bite && inside(x, y) ? t.moon : null
    })
  } else if (day) {
    const cloud = (cx: number, cy: number): void => {
      const pts: [number, number, number][] = [[1, 0, 4], [0, 1, 7], [3, -1, 2]]
      for (const [ox, oy, w] of pts) for (let i = 0; i < w; i++) if (inside(cx + ox + i, cy + oy)) p(cx + ox + i, cy + oy, 1, 1, t.cloud)
    }
    cloud(gx + 2 + Math.floor(hash(seed, 1) * Math.max(1, gw - 10)), gy + 4 + Math.floor(hash(seed, 2) * 6))
    if (gh > 30) cloud(gx + 1 + Math.floor(hash(seed, 3) * Math.max(1, gw - 10)), gy + Math.round(gh * 0.45))
  }
}

/** Wooden wainscot from y0 (the chair rail) to y1 (the floor), raised panels aligned to absolute x. */
function wainscot(p: Paint, t: Tones, x: number, w: number, y0: number, y1: number): void {
  const h = y1 - y0
  p(x, y0, w, h, t.wood)
  // chair rail
  p(x, y0, w, 1, t.woodHi)
  p(x, y0 + 1, w, 2, t.woodTop)
  p(x, y0 + 3, w, 1, t.woodDark)
  p(x, y0 + 4, w, 1, t.woodDeep)
  // baseboard
  const bb = y1 - 5
  p(x, bb, w, 1, t.woodTop)
  p(x, bb + 1, w, 3, t.woodMid)
  p(x, y1 - 1, w, 1, t.woodDeep)
  // panels
  const py0 = y0 + 8
  const py1 = bb - 3
  if (py1 - py0 < 5) return
  const P = 28
  for (let k = Math.floor(x / P) - 1; k * P < x + w; k++) {
    const px0 = k * P + 4
    const pw = P - 8
    const ph = py1 - py0
    // the recess: shadow on top and left, light on bottom and right
    p(px0, py0, pw, 1, t.woodDeep)
    p(px0, py0, 1, ph, t.woodDark)
    p(px0, py1 - 1, pw, 1, t.woodTop)
    p(px0 + pw - 1, py0 + 1, 1, ph - 1, t.woodTop)
    // the raised field
    p(px0 + 2, py0 + 2, pw - 4, ph - 4, t.woodMid)
    p(px0 + 2, py0 + 2, pw - 4, 1, t.woodHi)
    p(px0 + 2, py0 + 2, 1, ph - 4, t.woodTop)
    p(px0 + 2, py1 - 3, pw - 4, 1, t.woodDark)
    p(px0 + pw - 3, py0 + 3, 1, ph - 5, t.woodDark)
  }
}

/** A cornice along the top of a wall: moulding, a row of dentils, a shadow on the wall below. Returns the y
 *  where the plain wall starts. */
function cornice(p: Paint, t: Tones, x: number, w: number, y: number): number {
  p(x, y, w, 1, t.woodDeep)
  p(x, y + 1, w, 1, t.woodDark)
  p(x, y + 2, w, 1, t.wood)
  p(x, y + 3, w, 1, t.woodHi)
  p(x, y + 4, w, 2, t.woodDark)
  for (let k = Math.floor(x / 5) - 1; k * 5 < x + w; k++) {
    p(k * 5, y + 4, 3, 2, t.woodMid)
    p(k * 5, y + 4, 3, 1, t.woodTop)
  }
  p(x, y + 6, w, 1, t.woodDeep)
  p(x, y + 7, w, 1, t.wallDeep)
  for (let i = x; i < x + w; i++) if (i % 2 === 0) p(i, y + 8, 1, 1, t.wallLo)
  return y + 9
}

/** Floorboards seen at a low angle: rows that grow toward the viewer, staggered joints, a little grain. */
function boards(p: Paint, t: Tones, b: PropBox, seed: number): void {
  p(b.x, b.y, b.w, b.h, t.floor)
  let y = b.y
  let i = 0
  const shades = [t.floor, t.floorMid, t.floorAlt, t.floor, t.floorMid]
  while (y < b.y + b.h) {
    const rh = Math.min(b.y + b.h - y, 2 + Math.floor(i / 2))
    const L = 44 + Math.floor(hash(i, seed) * 36)
    const off = Math.floor(hash(seed, i) * L)
    for (let n = Math.floor((b.x + off) / L) - 1; n * L - off < b.x + b.w; n++) {
      const bx = n * L - off
      const c = shades[Math.floor(hash(n, i * 31 + seed) * shades.length)]
      p(bx, y, L, rh, c)
      if (rh >= 4) p(bx, y + 1, L, 1, c === t.floorAlt ? t.floor : t.floorHi)
      // the joint
      p(bx, y, 1, rh, t.floorGap)
      if (rh >= 3) p(bx + 1, y + 1, 1, rh - 1, t.floorHi)
      // grain
      if (rh >= 3) {
        const g = 2 + Math.floor(hash(n, i + 7) * (L - 12))
        const gl = 3 + Math.floor(hash(n + 3, i) * 6)
        const gy = y + 1 + Math.floor(hash(n, i + 11) * (rh - 1))
        const gc = c === t.floorAlt ? t.floorDark : t.floorAlt
        p(bx + g, gy, gl, 1, gc)
        if (rh >= 5) p(bx + g + gl + 3, gy + (gy + 1 < y + rh ? 1 : 0), 2, 1, gc)
      }
    }
    // the seam between rows
    p(b.x, y, b.w, 1, i === 0 ? t.floorGap : t.floorDark)
    y += rh
    i++
  }
  // contact shadow under the wall's baseboard
  p(b.x, b.y, b.w, 1, t.floorGap)
  for (let x = b.x; x < b.x + b.w; x++) if ((x + b.y) % 2 === 0) p(x, b.y + 1, 1, 1, t.floorGap)
}

// ---------- The hall ----------

const BAY = 112 // hall bay: one pilaster and one tall window

/** The hall's back wall (behind the stack ends), stretching to any width: panelling, wainscot, tall windows at
 *  intervals. `night` darkens the windows and warms the light. */
export function hallWall(paint: Paint, pal: PixelPalette, b0: PropBox, night: boolean): void {
  const b = ib(b0)
  const p = clip(paint, b)
  const t = tones(pal, night)
  const H = b.h
  p(b.x, b.y, b.w, H, t.wall)
  const top = cornice(p, t, b.x, b.w, b.y)
  const wh = Math.max(18, Math.min(34, Math.round(H * 0.2)))
  const rail = b.y + H - wh
  const k0 = Math.floor((b.x - BAY) / BAY)
  const k1 = Math.ceil((b.x + b.w + BAY) / BAY)
  const winTop = top + 10
  const winBot = Math.max(winTop + 30, rail - 12)
  for (let k = k0; k <= k1; k++) {
    const x0 = k * BAY
    archWindow(p, t, x0 + BAY / 2 - 15, winTop, 30, winBot - winTop, k)
    // recessed plaster panels either side of the window
    for (const px of [x0 + 12, x0 + BAY / 2 + 22]) {
      const pw = BAY / 2 - 34
      const py0 = winTop + 18
      const py1 = winBot
      if (py1 - py0 < 10) continue
      p(px, py0, pw, 1, t.wallLo)
      p(px, py0, 1, py1 - py0, t.wallLo)
      p(px, py1 - 1, pw, 1, t.wallHi)
      p(px + pw - 1, py0, 1, py1 - py0, t.wallHi)
    }
  }
  for (let k = k0; k <= k1; k++) pilaster(p, t, k * BAY, top, rail, winTop + Math.round((winBot - winTop) * 0.42))
  wainscot(p, t, b.x, b.w, rail, b.y + H)
}

function archWindow(p: Paint, t: Tones, x: number, y: number, w: number, h: number, k: number): void {
  // stone sill
  p(x - 2, y + h, w + 4, 1, t.wallHi)
  p(x - 2, y + h + 1, w + 4, 1, t.woodTop)
  p(x - 2, y + h + 2, w + 4, 1, t.woodDark)
  p(x - 1, y + h + 3, w + 2, 1, t.wallDeep)
  // reveal (the wall's thickness) and frame
  fillArch(p, x - 1, y - 1, w + 2, h + 1, t.wallDeep)
  fillArch(p, x, y, w, h, t.woodDark)
  fillArch(p, x + 1, y + 1, w - 2, h - 1, t.wood)
  const gx = x + 3
  const gy = y + 3
  const gw = w - 6
  const gh = h - 4
  const inside = (px: number, py: number): boolean => {
    const s = archSpan(gw, py - gy)
    return py >= gy && py < gy + gh && !!s && px >= gx + s[0] && px < gx + s[1]
  }
  skyView(p, t, gx, gy, gw, gh, inside, k * 17 + 5, hash(k, 99) < 0.34)
  // glazing bars: a centre bar, a fan in the arch, transoms below
  const cx = gx + gw / 2 - 1
  const spring = gy + gw / 2
  for (let py = gy; py < gy + gh; py++) if (inside(cx, py)) p(cx, py, 2, 1, t.wood)
  p(gx, spring, gw, 1, t.wood)
  for (let i = 1; i < gw / 2; i++) {
    if (inside(cx - i, spring - i)) p(cx - i, spring - i, 1, 1, t.wood)
    if (inside(cx + 1 + i, spring - i)) p(cx + 1 + i, spring - i, 1, 1, t.wood)
  }
  for (let py = spring + 12; py < gy + gh - 4; py += 12) p(gx, py, gw, 1, t.wood)
  // a lit edge on the frame
  for (let ly = 0; ly < h - 1; ly++) {
    const s = archSpan(w - 2, ly)
    if (s) p(x + 1 + s[0], y + 1 + ly, 1, 1, t.woodTop)
  }
}

function pilaster(p: Paint, t: Tones, cx: number, y0: number, y1: number, sconceY: number): void {
  const x = cx - 5
  // capital and base
  p(x - 1, y0, 12, 1, t.woodHi)
  p(x - 1, y0 + 1, 12, 2, t.wood)
  p(x - 1, y0 + 3, 12, 1, t.brass)
  p(x - 1, y0 + 4, 12, 1, t.woodDeep)
  p(x - 1, y1 - 5, 12, 1, t.woodTop)
  p(x - 1, y1 - 4, 12, 3, t.wood)
  p(x - 1, y1 - 1, 12, 1, t.woodDeep)
  // shaft with three flutes
  const s0 = y0 + 5
  const s1 = y1 - 5
  p(x, s0, 10, s1 - s0, t.wood)
  p(x, s0, 1, s1 - s0, t.woodTop)
  p(x + 9, s0, 1, s1 - s0, t.woodDark)
  for (const fx of [2, 4, 6]) {
    p(x + fx, s0 + 3, 1, s1 - s0 - 6, t.woodDark)
    p(x + fx + 1, s0 + 3, 1, s1 - s0 - 6, t.woodMid)
  }
  sconce(p, t, cx, sconceY)
}

/** A brass wall sconce with a candle; its light is stronger at night. */
function sconce(p: Paint, t: Tones, cx: number, y: number): void {
  glow(p, cx, y - 2, t.lit ? 22 : 11, t.lit ? 18 : 9, 1, t.light)
  glow(p, cx, y - 2, t.lit ? 10 : 5, t.lit ? 8 : 4, 1, t.lightCore)
  // backplate
  p(cx - 2, y + 2, 4, 7, t.brassLo)
  p(cx - 1, y + 2, 2, 6, t.brass)
  p(cx - 1, y + 3, 1, 3, t.brassHi)
  // arm and drip cup
  p(cx - 1, y + 9, 2, 1, t.brassLo)
  p(cx - 3, y + 1, 6, 1, t.brassLo)
  p(cx - 3, y, 6, 1, t.brass)
  p(cx - 2, y, 2, 1, t.brassHi)
  // candle and flame
  p(cx - 1, y - 5, 2, 5, t.candle)
  p(cx, y - 5, 1, 5, t.creamLo)
  p(cx - 1, y - 8, 1, 2, t.flame)
  p(cx - 1, y - 7, 1, 1, t.flameCore)
  p(cx, y - 7, 1, 1, t.flame)
  p(cx - 1, y - 9, 1, 1, t.night ? t.flame : t.flameCore)
}

/** The hall's floor band (the main aisle you stand in), floorboards seen at a low angle. */
export function hallFloor(paint: Paint, pal: PixelPalette, b0: PropBox): void {
  const b = ib(b0)
  boards(clip(paint, b), tones(pal), b, 3)
}

// ---------- The fireplace nook ----------

/** Where the fire is on a chimney breast drawn in `b` (for the light it casts). */
export function fireBox(b0: PropBox): PropBox {
  const b = ib(b0)
  const cx = b.x + Math.floor(b.w / 2)
  return { x: cx - 21, y: b.y + b.h - 31, w: 42, h: 31 }
}

/** A chimney breast standing out from the hall's wall, floor to cornice, with a fireplace at its foot: a carved
 *  stone surround under an oak mantel (a clock, candles and a few books on it), logs burning in an arched
 *  firebox, a stone hearth on the floor in front (4 px below the box). The fire always burns; at night its glow
 *  reaches further. Draw it after the wall, before anything that stands in front of it. */
export function chimneyBreast(paint: Paint, pal: PixelPalette, b0: PropBox, night: boolean): void {
  const b = ib(b0)
  const t = tones(pal, night)
  const p = clip(paint, { x: b.x - 6, y: b.y, w: b.w + 12, h: b.h + 6 })
  const base = b.y + b.h
  const { x, w } = b
  // The breast: plaster a shade lighter than the wall (it stands out into the light), its own cornice and
  // wainscot, a lit left edge, its right side turned away in shadow and a soft shadow on the wall beside it.
  const face = hex(mix(parse(t.wall), parse(t.wallHi), 0.5))
  p(x, b.y, w, b.h, face)
  const top = cornice(p, t, x - 2, w + 4, b.y)
  const wh = Math.max(18, Math.min(34, Math.round(b.h * 0.2)))
  const rail = base - wh
  wainscot(p, t, x, w, rail, base)
  p(x, top, 1, rail - top, t.wallHi)
  p(x - 1, top, 1, rail - top, t.wallLo)
  p(x + w - 3, top, 3, rail - top, t.wallLo)
  p(x + w - 1, top, 1, rail - top, t.wallDeep)
  p(x + w - 3, rail, 3, wh, t.woodDark)
  p(x + w - 1, rail, 1, wh, t.woodDeep)
  for (let yy = top; yy < rail; yy++) if (yy % 2 === 0) p(x + w, yy, 1, 1, t.wallLo)
  // a moulded panel on the breast above the mantel, where a picture can hang
  const px0 = x + 8
  const pw = w - 16
  const py0 = top + 8
  const py1 = base - SIZE.fireplace.h - 6
  if (py1 - py0 > 16) {
    p(px0, py0, pw, 1, t.wallLo)
    p(px0, py0, 1, py1 - py0, t.wallLo)
    p(px0 + 1, py1 - 1, pw - 1, 1, t.wallHi)
    p(px0 + pw - 1, py0 + 1, 1, py1 - py0 - 1, t.wallHi)
  }

  const cx = x + Math.floor(w / 2)
  const FW = SIZE.fireplace.w
  const sx = cx - FW / 2 // the surround
  const sTop = base - SIZE.fireplace.h + 6 // under the mantel
  // Stone, warmed by the firelight at night like everything else in the room.
  const lit = (c: RGB): string => t.k(night ? (c.map((v, i) => Math.round(v * (t.dark ? [0.92, 0.86, 0.8] : [0.8, 0.68, 0.56])[i])) as RGB) : c)
  const stone = lit(t.dark ? [150, 138, 124] : [204, 192, 172])
  const stoneHi = lit(t.dark ? [176, 164, 148] : [228, 218, 200])
  const stoneLo = lit(t.dark ? [110, 100, 92] : [164, 150, 130])
  const stoneDeep = lit(t.dark ? [70, 62, 58] : [118, 104, 90])
  // the surround: two jambs and a lintel with a keystone
  p(sx, sTop, FW, base - sTop, stone)
  p(sx, sTop, FW, 1, stoneHi)
  p(sx, sTop, 1, base - sTop, stoneHi)
  p(sx + FW - 1, sTop, 1, base - sTop, stoneDeep)
  for (const jx of [sx + 3, sx + FW - 9]) {
    // a fluted pilaster on each jamb
    p(jx, sTop + 10, 6, base - sTop - 12, stoneLo)
    p(jx + 1, sTop + 11, 4, base - sTop - 14, stone)
    p(jx + 2, sTop + 12, 1, base - sTop - 16, stoneLo)
    p(jx + 4, sTop + 12, 1, base - sTop - 16, stoneHi)
    p(jx - 1, base - 3, 8, 3, stoneLo)
    p(jx - 1, base - 3, 8, 1, stoneHi)
  }
  // the firebox: an arch with a dark, sooty inside
  const fb = fireBox(b)
  const soot = t.k([28, 20, 18])
  const brick = t.k([66, 36, 30])
  const brickLo = t.k([46, 26, 22])
  fillArch(p, fb.x - 1, fb.y - 1, fb.w + 2, fb.h + 1, stoneDeep)
  fillArch(p, fb.x, fb.y, fb.w, fb.h, soot)
  const inside = (px: number, py: number): boolean => {
    const s2 = archSpan(fb.w - 4, py - fb.y - 2)
    return py >= fb.y + 2 && py < base && !!s2 && px >= fb.x + 2 + s2[0] && px < fb.x + 2 + s2[1]
  }
  // the back wall's bricks, staggered, darker where the soot climbs
  runs(p, fb.x + 2, fb.y + 2, fb.w - 4, fb.h - 2, (px, py) => {
    if (!inside(px, py)) return null
    const row = Math.floor((base - py) / 3)
    const joint = (base - py) % 3 === 0 || mod(px + (row % 2) * 4, 8) === 0
    if (py < fb.y + 11) return joint && (base - py) % 3 === 0 ? brickLo : soot
    return joint ? brickLo : brick
  })
  // keystone and the lintel's moulding over the arch
  p(cx - 3, fb.y - 3, 6, 5, stoneHi)
  p(cx - 2, fb.y - 2, 4, 3, stone)
  p(cx + 2, fb.y - 2, 1, 4, stoneLo)
  p(sx + 2, sTop + 3, FW - 4, 1, stoneLo)
  p(sx + 2, sTop + 4, FW - 4, 1, stoneHi)
  // andirons and logs
  const grate = base - 5
  const iron = t.k([36, 34, 38])
  p(fb.x + 6, grate, fb.w - 12, 2, iron)
  p(fb.x + 7, grate - 5, 2, 7, iron)
  p(fb.x + fb.w - 9, grate - 5, 2, 7, iron)
  p(fb.x + 6, grate - 6, 4, 1, t.brass)
  p(fb.x + fb.w - 10, grate - 6, 4, 1, t.brass)
  const bark = t.k([92, 58, 36])
  const barkLo = t.k([60, 36, 24])
  const endGrain = t.k([196, 150, 98])
  p(fb.x + 9, grate - 4, fb.w - 18, 4, bark)
  p(fb.x + 9, grate - 1, fb.w - 18, 1, barkLo)
  p(fb.x + 9, grate - 4, 2, 4, endGrain)
  p(fb.x + 12, grate - 7, fb.w - 22, 3, barkLo)
  p(fb.x + 12, grate - 7, fb.w - 22, 1, bark)
  p(fb.x + fb.w - 12, grate - 7, 2, 3, endGrain)
  // flames: tongues of fire rising from the logs, hottest at the heart
  const fire = [t.k([196, 64, 28]), t.k([234, 120, 36]), t.flame, t.flameCore]
  const tongues = [
    [-12, 9, 3],
    [-7, 15, 4],
    [-1, 19, 5],
    [5, 14, 4],
    [10, 10, 3],
  ]
  for (let layer = 0; layer < fire.length; layer++) {
    for (const [dx, hgt, hw] of tongues) {
      const hh = Math.round(hgt * (1 - layer * 0.24))
      const ww = Math.max(1, hw - layer)
      const fx = cx + dx
      for (let i = 0; i < hh; i++) {
        const f = i / hh
        const half = Math.max(0, Math.round(ww * (1 - f * f)))
        const lean = Math.round(Math.sin((i + dx) * 0.7) * f * 1.5)
        p(fx - half + lean, grate - 5 - i + layer, half * 2 + 1, 1, fire[layer])
      }
    }
  }
  // embers glowing under the grate
  for (let ex = fb.x + 5; ex < fb.x + fb.w - 5; ex++) {
    const r = hash(ex, 41)
    p(ex, base - 2, 1, 1, r < 0.3 ? t.flame : r < 0.7 ? fire[1] : fire[0])
    if (r > 0.75) p(ex, base - 3, 1, 1, fire[0])
  }
  // the warmth on the stone round the opening
  glow(p, cx, base - 12, 30, 18, night || t.dark ? 1 : 0.7, t.lightCore)

  // the oak mantel shelf, on two corbels
  const my = sTop - 5
  p(sx - 4, my, FW + 8, 1, t.woodHi)
  p(sx - 4, my + 1, FW + 8, 2, t.woodTop)
  p(sx - 4, my + 3, FW + 8, 1, t.woodDark)
  p(sx - 2, my + 4, FW + 4, 1, t.woodDeep)
  for (const kx of [sx + 1, sx + FW - 5]) {
    p(kx, my + 5, 4, 3, t.wood)
    p(kx, my + 5, 4, 1, t.woodTop)
    p(kx + 1, my + 8, 2, 1, t.woodDark)
  }
  // on the mantel: a brass carriage clock in the middle, a candle at each end, a few books
  const clockY = my - 9
  p(cx - 4, clockY, 8, 9, t.brassLo)
  p(cx - 3, clockY, 6, 8, t.brass)
  p(cx - 3, clockY, 6, 1, t.brassHi)
  p(cx - 2, clockY + 2, 4, 4, t.card)
  p(cx, clockY + 3, 1, 2, pal.ink)
  p(cx - 1, clockY - 1, 2, 1, t.brassLo)
  for (const cxx of [sx + 3, sx + FW - 6]) {
    p(cxx - 1, my - 2, 5, 2, t.brassLo)
    p(cxx, my - 2, 3, 1, t.brass)
    p(cxx + 1, my - 9, 1, 7, t.brass)
    p(cxx, my - 12, 3, 3, t.candle)
    p(cxx + 2, my - 12, 1, 3, t.creamLo)
    p(cxx + 1, my - 15, 1, 2, t.flame)
    p(cxx + 1, my - 14, 1, 1, t.flameCore)
    glow(p, cxx + 1.5, my - 15, night || t.dark ? 7 : 4, night || t.dark ? 6 : 3, 1, t.light)
  }
  const bkx = sx + 12
  for (const [i, c, hh] of [
    [0, [124, 54, 50], 10],
    [1, [48, 68, 108], 12],
    [2, [178, 140, 62], 9],
    [3, [54, 96, 74], 11],
  ] as [number, RGB, number][]) {
    p(bkx + i * 3, my - hh, 3, hh, t.k(c))
    p(bkx + i * 3, my - hh, 1, hh, t.k(mix(c, WHITE, 0.2)))
    p(bkx + i * 3 + 1, my - hh + 2, 1, 1, t.gold)
  }
  // and a book lying on its side
  p(sx + FW - 22, my - 3, 11, 3, t.k([100, 66, 106]))
  p(sx + FW - 22, my - 3, 11, 1, t.k([130, 96, 136]))

  // the hearth: a stone slab on the floor, its front edge toward you
  const hx = sx - 6
  const hw = FW + 12
  p(hx, base, hw, 3, stoneLo)
  p(hx, base, hw, 1, stoneHi)
  p(hx + 1, base + 3, hw - 2, 1, stoneDeep)
  for (let jx = hx + 14; jx < hx + hw - 4; jx += 16) p(jx, base + 1, 1, 2, stoneDeep)
}

/** A low round coffee table with two cups of coffee on saucers, steam rising. Stands on the box's bottom edge. */
export function coffeeTable(paint: Paint, pal: PixelPalette, b0: PropBox, night: boolean): void {
  const b = ib(b0)
  const t = tones(pal, night)
  const p = clip(paint, { x: b.x, y: b.y - 2, w: b.w, h: b.h + 2 })
  const { x, w } = b
  const floor = b.y + b.h
  const topY = b.y + 12
  // top, edge-on, and a turned pedestal on a cross foot
  p(x, topY, w, 1, t.woodHi)
  p(x, topY + 1, w, 1, t.woodTop)
  p(x, topY + 2, w, 1, t.wood)
  p(x + 1, topY + 3, w - 2, 1, t.woodDark)
  p(x + 3, topY + 4, w - 6, 1, t.woodDeep)
  const cx = x + Math.floor(w / 2)
  for (let yy = topY + 5; yy < floor - 3; yy++) {
    const hw = yy - topY < 7 ? 2 : 3
    p(cx - hw, yy, hw * 2, 1, t.wood)
    p(cx - hw, yy, 1, 1, t.woodTop)
    p(cx + hw - 1, yy, 1, 1, t.woodDark)
  }
  p(cx - 9, floor - 3, 18, 2, t.wood)
  p(cx - 9, floor - 3, 18, 1, t.woodTop)
  p(cx - 10, floor - 1, 3, 1, t.woodDeep)
  p(cx + 7, floor - 1, 3, 1, t.woodDeep)
  // two cups on saucers: cream china, a blue band, dark coffee
  const china = t.k([244, 238, 226])
  const chinaLo = t.k([206, 198, 184])
  const band = t.k([70, 100, 160])
  const coffee = t.k([74, 44, 28])
  const cup = (ux: number, flip: boolean): void => {
    p(ux - 1, topY - 1, 9, 1, chinaLo)
    p(ux, topY - 1, 7, 1, china)
    p(ux + 1, topY - 6, 5, 5, china)
    p(ux + 1, topY - 6, 5, 1, coffee)
    p(ux + 1, topY - 4, 5, 1, band)
    p(ux + 5, topY - 5, 1, 4, chinaLo)
    const hx = flip ? ux - 1 : ux + 6
    p(hx, topY - 5, 1, 1, china)
    p(flip ? hx - 1 : hx + 1, topY - 4, 1, 2, china)
    p(hx, topY - 2, 1, 1, chinaLo)
  }
  cup(x + 4, true)
  cup(x + w - 11, false)
  // a little plate with a biscuit between them
  p(cx - 3, topY - 1, 6, 1, chinaLo)
  p(cx - 2, topY - 2, 4, 1, t.k([206, 160, 96]))
  // steam
  const steam = night || t.dark ? 'rgba(255,240,220,0.5)' : 'rgba(255,255,255,0.75)'
  for (const [dx, dy] of [[3, -8], [2, -9], [3, -10], [4, -11], [3, -12]]) p(x + 4 + dx, topY + dy, 1, 1, steam)
  for (const [dx, dy] of [[3, -8], [4, -9], [3, -10], [2, -11]]) p(x + w - 11 + dx, topY + dy, 1, 1, steam)
}

// ---------- The rug ----------

const enum L {
  Edge,
  Gold,
  Border,
  Cream,
  Field,
}

/** The runner (motifs on a grid of absolute x) or a room rug (`centred`: motifs centred between capped ends). */
function drawRug(paint: Paint, pal: PixelPalette, b0: PropBox, caps: { left: boolean; right: boolean }, centred: boolean): void {
  const b = ib(b0)
  if (b.w < 1 || b.h < 7) return
  const p = clip(paint, b)
  const t = tones(pal)
  const H = b.h
  const FR = 3 // fringe
  const bx0 = caps.left ? b.x + FR : -1e9
  const bx1 = caps.right ? b.x + b.w - FR : 1e9
  // Thicknesses: the near (bottom) border is a pixel deeper than the far one, as seen from a low angle.
  const bt = H >= 30 ? 5 : H >= 15 ? 3 : 1 // odd, so the rosettes centre
  const bb = H >= 20 ? bt + 1 : bt
  const ew = bt + 3 // the end border, seen face-on, is wider
  const topRows = 3 + bt
  const botRows = 3 + bb
  const fy0 = b.y + topRows
  const F = H - topRows - botRows
  const fx0 = bx0 + 3 + ew
  const fx1 = bx1 - 3 - ew
  /** The layer at row ry and, for the border, the row inside the band and the band's height. */
  const rowType = (ry: number): [L, number, number] => {
    if (ry < topRows) {
      if (ry < 1) return [L.Edge, 0, 0]
      if (ry < 2) return [L.Gold, 0, 0]
      if (ry < 2 + bt) return [L.Border, ry - 2, bt]
      return [L.Cream, 0, 0]
    }
    const r = H - 1 - ry
    if (r < botRows) {
      if (r < 1) return [L.Edge, 1, 0]
      if (r < 2) return [L.Gold, 1, 0]
      if (r < 2 + bb) return [L.Border, bb - 1 - (r - 2), bt] // the extra near row is plain
      return [L.Cream, 1, 0]
    }
    return [L.Field, 0, 0]
  }
  const colType = (d: number): [L, number] => {
    if (d < 1) return [L.Edge, 0]
    if (d < 2) return [L.Gold, 0]
    if (d < 2 + ew) return [L.Border, d - 2]
    if (d < 3 + ew) return [L.Cream, 0]
    return [L.Field, 0]
  }
  // Field motifs: a stepped medallion every P px, a small rosette halfway between.
  const R = (F - 1) / 2
  const P = Math.max(28, 2 * Math.round(4 * R + 3))
  const half = 2 * Math.ceil(R) + 5 // medallion half-width including its pendants
  const origin = centred ? Math.round((fx0 + fx1) / 2) : 0
  const fits = (cx: number, hw: number): boolean => cx - hw >= fx0 && cx + hw < fx1
  const r2 = Math.max(1.5, Math.round(R / 2))

  const field = (x: number, y: number): string => {
    const fy = y - fy0
    const dy = Math.abs(fy - R)
    const m = origin + P * Math.round((x - origin) / P)
    const dx = Math.abs(x - m)
    if (fits(m, half)) {
      const D = dx / 2 + dy
      if (D <= R + 0.5) {
        // concentric stepped rings: gold rim, indigo body, a red and a cream ring, a bright heart
        if (R + 0.5 - D < 1) return t.gold
        if (D < 0.75) return t.goldHi
        if (D < 1.75) return t.cream
        if (R >= 5 && D < 2.75) return t.red
        if (R >= 7 && D >= 3.75 && D < 4.25) return t.gold
        return t.indigo
      }
      // pendants: a spear off each side tip
      if (dy < 0.75 && dx > 2 * R + 1 && dx <= 2 * R + 4) return dx >= 2 * R + 3.5 ? t.cream : t.gold
      if (dy < 1.75 && dy > 0.75 && Math.abs(dx - (2 * R + 1)) < 0.75) return t.goldLo
      // a dark halo one step outside the rim
      if (D <= R + 1.5 && dy < R) return t.redLo
    }
    const s = m + (x >= m ? P / 2 : -P / 2)
    const sdx = Math.abs(x - s)
    if (fits(s, 2 * r2 + 3)) {
      const D2 = sdx / 2 + dy
      if (D2 < 0.75) return t.gold
      if (D2 <= r2 - 0.5) return t.indigo
      if (D2 <= r2 + 0.5) return t.cream
      // a leaf off each side
      if (dy < 0.75 && sdx >= 2 * r2 + 2 && sdx <= 2 * r2 + 3) return t.teal
    }
    // small sprigs near the field's edges, a quarter of the way between the motifs
    if (F >= 9 && (fy === 1 || fy === F - 2)) {
      const q = mod(x - origin - Math.round(P / 4), Math.round(P / 2))
      if (q === 0) return t.cream
      if (q === 1 || q === Math.round(P / 2) - 1) return t.goldLo
    }
    return t.red
  }

  const hBand = (x: number, j: number, n: number): string => {
    // the long border band: small rosettes and red lozenges on indigo, every 8 px
    const u = mod(x, 8)
    const c0 = Math.floor((n - 1) / 2)
    const c1 = Math.ceil((n - 1) / 2)
    const mid = j === c0 || j === c1
    if (j >= n) return t.indigo
    if (n <= 1) return u === 3 ? t.gold : t.indigo
    if (mid) {
      if (u === 3) return t.goldHi
      if (u === 2 || u === 4) return t.cream
      if (u === 7) return t.red
      if ((u === 6 || u === 0) && c0 !== c1) return t.redLo
    }
    if (c0 === c1 && u === 3 && Math.abs(j - c0) === 1) return t.cream
    if (n >= 5 && u === 7 && Math.abs(j - c0) === 1) return t.redLo
    return t.indigo
  }
  const vBand = (y: number, i: number): string => {
    // the end border band, seen face-on: the same rosettes, stacked
    const v = mod(y - b.y - 1, 5)
    const c = Math.floor((ew - 1) / 2)
    const mid = i === c || i === c + 1
    if (v === 2) {
      if (mid) return t.goldHi
      if (i === c - 1 || i === c + 2) return t.cream
    }
    if ((v === 1 || v === 3) && mid) return t.cream
    if (v === 0 && mid) return t.red
    return t.indigo
  }

  const colour = (x: number, y: number): string | null => {
    const ry = y - b.y
    if (x < bx0 || x >= bx1) {
      // fringe: cream threads on alternate rows
      const e = x < bx0 ? bx0 - 1 - x : x - bx1
      if (ry < 1 || ry > H - 2 || ry % 2 === 0) return null
      const len = 2 + (hash(ry, x < bx0 ? 1 : 2) < 0.5 ? 1 : 0)
      if (e >= len) return null
      return e === len - 1 ? t.creamLo : t.cream
    }
    const d = Math.min(x - bx0, bx1 - 1 - x)
    const [rt, rj, rn] = rowType(ry)
    const [ct, ci] = colType(d)
    const type = Math.min(rt, ct) as L
    switch (type) {
      case L.Edge:
        return t.redDeep
      case L.Gold:
        if (rt === L.Gold && ct > L.Gold) return rj === 1 ? t.goldLo : t.gold
        return t.gold
      case L.Cream:
        if (rt === L.Cream && ct > L.Cream) return mod(x, 8) === 7 ? t.red : t.cream
        if (ct === L.Cream && rt > L.Cream) return mod(y - b.y, 3) === 1 ? t.red : t.cream
        return t.cream
      case L.Border:
        if (rt === L.Border && ct === L.Border) {
          // the corner square: a gold rosette on dark indigo
          const cx = (ew - 1) / 2
          const cy = (rn - 1) / 2
          const ddx = Math.abs(ci - cx)
          const ddy = Math.abs(rj - cy)
          if (ddx < 1 && ddy < 1) return t.goldHi
          if (ddx / 2 + ddy <= 1.5) return t.gold
          return t.indigoLo
        }
        if (rt === L.Border) return hBand(x, rj, rn)
        return vBand(y, ci)
      default:
        return field(x, y)
    }
  }
  runs(p, b.x, b.y, b.w, H, colour)
}

/** The ornate red runner down the main aisle, lying in the floor band, tiling horizontally. Fringe at the ends
 *  marked as capped (the hall's first and last pixel); uncapped ends continue seamlessly. The pattern is aligned
 *  to absolute x, so calls for adjacent spans with the same y and h join without a seam. Fringe is drawn inside
 *  the box (3 px at each capped end). Looks best 18–32 px tall. */
export function rug(paint: Paint, pal: PixelPalette, b: PropBox, caps: { left: boolean; right: boolean }): void {
  drawRug(paint, pal, b, caps, false)
}

/** A plaque hanging on two chains from above (row signs: "Projects", "Reading"). */
export function hangingSign(paint: Paint, pal: PixelPalette, b0: PropBox): void {
  const b = ib(b0)
  const t = tones(pal)
  const p = clip(paint, b)
  const py = b.y + 6
  const ph = b.h - 6
  const x0 = b.x
  const x1 = b.x + b.w
  // chains, each from a hook above
  for (const cx of [x0 + 8, x1 - 9]) {
    p(cx - 1, b.y, 3, 1, t.brassLo)
    chain(p, pal, cx, b.y + 1, py - 1)
  }
  // the board: notched corners, a dark outline, a wooden frame lit from above, a gilt fillet, a cream face
  p(x0 + 1, py, b.w - 2, ph, t.woodDeep)
  p(x0, py + 1, b.w, ph - 2, t.woodDeep)
  p(x0 + 1, py + 1, b.w - 2, ph - 2, t.wood)
  p(x0 + 1, py + 1, b.w - 2, 1, t.woodHi)
  p(x0 + 1, py + 1, 1, ph - 2, t.woodTop)
  p(x0 + 1, py + ph - 2, b.w - 2, 1, t.woodDark)
  p(x1 - 2, py + 2, 1, ph - 3, t.woodDark)
  p(x0 + 2, py + 2, b.w - 4, ph - 4, t.goldLo)
  p(x0 + 2, py + 2, b.w - 4, 1, t.gold)
  p(x0 + 2, py + 2, 1, ph - 4, t.gold)
  p(x0 + 3, py + 3, b.w - 6, ph - 6, t.card)
  p(x0 + 3, py + 3, b.w - 6, 1, t.cardLo)
  // the eyes the chains hang from
  for (const cx of [x0 + 8, x1 - 9]) {
    p(cx - 1, py - 1, 3, 1, t.brass)
    p(cx, py - 1, 1, 1, t.brassHi)
  }
  // brass corner studs
  for (const [sx, sy] of [[x0 + 2, py + 2], [x1 - 3, py + 2], [x0 + 2, py + ph - 3], [x1 - 3, py + ph - 3]]) p(sx, sy, 1, 1, t.brassHi)
}
/** Where the hanging sign's words go: plain cream, for dark text. */
export function hangingSignFace(b: PropBox): PropBox {
  return { x: Math.round(b.x) + 4, y: Math.round(b.y) + 10, w: Math.round(b.w) - 8, h: Math.round(b.h) - 13 }
}

// ---------- A collection's room ----------

/** A room's back wall, any width: warm wallpaper above a wainscot. */
export function roomWall(paint: Paint, pal: PixelPalette, b0: PropBox, night: boolean): void {
  const b = ib(b0)
  const p = clip(paint, b)
  const t = tones(pal, night)
  const H = b.h
  const wh = Math.max(20, Math.min(40, Math.round(H * 0.26)))
  const rail = b.y + H - wh
  p(b.x, b.y, b.w, rail - b.y, t.wp)
  // the wallpaper: fine stripes with a small fleuron between, on a half-drop
  const top = b.y + 6
  runs(p, b.x, top, b.w, rail - top, (x, y) => {
    const u = mod(x, 12)
    if (u === 0) return t.wpLo
    if (u === 1 && mod(y, 2) === 0) return t.wpLo
    const row = Math.floor(mod(y - b.y, 16) / 8)
    if (mod(Math.floor(x / 12) + row, 2) === 1) return null
    const v = mod(y - b.y, 8)
    const dx = Math.abs(u - 6)
    if (v === 1 && dx === 0) return t.wpHi
    if (v === 2 && dx <= 1) return dx === 0 ? t.wpHi : t.wpLo
    if (v === 3 && dx === 2) return t.wpLo
    if (v === 3 && dx === 0) return t.wpDeep
    if (v === 4 && dx <= 1) return t.wpLo
    if (v === 5 && dx === 0) return t.wpLo
    return null
  })
  // picture rail at the top
  p(b.x, b.y, b.w, 1, t.woodDeep)
  p(b.x, b.y + 1, b.w, 1, t.wood)
  p(b.x, b.y + 2, b.w, 1, t.woodHi)
  p(b.x, b.y + 3, b.w, 1, t.woodDark)
  p(b.x, b.y + 4, b.w, 1, t.wpDeep)
  for (let x = b.x; x < b.x + b.w; x++) if (x % 2 === 0) p(x, b.y + 5, 1, 1, t.wpLo)
  // a soft shadow along the chair rail
  for (let x = b.x; x < b.x + b.w; x++) if (x % 2 === 0) p(x, rail - 1, 1, 1, t.wpLo)
  wainscot(p, t, b.x, b.w, rail, b.y + H)
}

/** A room's floor band. */
export function roomFloor(paint: Paint, pal: PixelPalette, b0: PropBox): void {
  const b = ib(b0)
  boards(clip(paint, b), tones(pal), b, 11)
}

/** A smaller ornate red rug for the room's floor band, matching the hall runner (fringe at both ends). */
export function roomRug(paint: Paint, pal: PixelPalette, b: PropBox): void {
  drawRug(paint, pal, b, { left: true, right: true }, true)
}

/** A window in the wall; sky by day, stars by night. Red curtains on a brass rod, a wooden sill. */
export function windowProp(paint: Paint, pal: PixelPalette, b0: PropBox, night: boolean): void {
  const b = ib(b0)
  const t = tones(pal, night)
  const p = clip(paint, b)
  const fx = b.x + 5
  const fw = b.w - 10
  const fy = b.y + 4
  const fh = b.h - 9
  // frame and glass
  p(fx - 1, fy - 1, fw + 2, fh + 2, t.wallDeep)
  p(fx, fy, fw, fh, t.woodDark)
  p(fx + 1, fy + 1, fw - 2, fh - 2, t.wood)
  p(fx + 1, fy + 1, fw - 2, 1, t.woodTop)
  const gx = fx + 3
  const gy = fy + 3
  const gw = fw - 6
  const gh = fh - 6
  skyView(p, t, gx, gy, gw, gh, () => true, Math.round(b.x * 3 + b.y), true)
  // sash bars: a centre bar, a meeting rail, a bar in each sash
  const mid = gx + Math.floor(gw / 2) - 1
  p(mid, gy, 2, gh, t.wood)
  p(mid, gy, 1, gh, t.woodTop)
  const meet = gy + Math.floor(gh / 2) - 1
  p(gx, meet, gw, 2, t.wood)
  p(gx, meet, gw, 1, t.woodTop)
  p(gx, gy + Math.floor(gh / 4), gw, 1, t.wood)
  p(gx, gy + Math.floor((gh * 3) / 4), gw, 1, t.wood)
  if (!t.night && !t.dusk) {
    // glints on the glass
    p(gx + 2, gy + 2, 1, 3, t.skyHi)
    p(mid + 4, meet + 3, 1, 2, t.skyHi)
  }
  // sill
  const sy = b.y + b.h - 5
  p(b.x + 2, sy, b.w - 4, 1, t.woodHi)
  p(b.x + 2, sy + 1, b.w - 4, 2, t.wood)
  p(b.x + 2, sy + 3, b.w - 4, 1, t.woodDark)
  p(b.x + 3, sy + 4, b.w - 6, 1, t.wallDeep)
  // curtains on a rod, gathered by gold tie-backs
  p(b.x + 1, b.y + 1, b.w - 2, 1, t.brass)
  p(b.x + 1, b.y + 2, b.w - 2, 1, t.brassLo)
  p(b.x, b.y, 2, 4, t.brassHi)
  p(b.x + b.w - 2, b.y, 2, 4, t.brassHi)
  const tie = b.y + Math.round(b.h * 0.58)
  const cw = (y: number): number => {
    if (y < tie) return 8 - Math.round((3 * (y - b.y)) / (tie - b.y))
    return 5 + Math.min(3, Math.round((3 * (y - tie)) / Math.max(1, sy - tie)))
  }
  for (let y = b.y + 3; y < sy + 2; y++) {
    const w = cw(y)
    for (let i = 0; i < w; i++) {
      const fold = i % 3 === 1 ? t.redHi : i % 3 === 2 ? t.redLo : t.red
      p(b.x + 1 + i, y, 1, 1, i === w - 1 ? t.redLo : fold)
      p(b.x + b.w - 2 - i, y, 1, 1, i === w - 1 ? t.redLo : i % 3 === 1 ? t.redLo : i % 3 === 2 ? t.red : t.redHi)
    }
  }
  p(b.x + 1, tie, 5, 1, t.gold)
  p(b.x + b.w - 6, tie, 5, 1, t.gold)
  p(b.x + 5, tie, 1, 2, t.goldLo)
  p(b.x + b.w - 6, tie, 1, 2, t.goldLo)
  // the valance
  p(b.x + 1, b.y + 3, b.w - 2, 2, t.red)
  for (let x = b.x + 1; x < b.x + b.w - 1; x++) if (mod(x - b.x, 4) === 1) p(x, b.y + 5, 2, 1, t.redLo)
  p(b.x + 1, b.y + 4, b.w - 2, 1, t.gold)
}

/** A floor lamp with a warm pool of light (stronger at night). The light spills LAMP_SPILL beyond the box. */
export function lamp(paint: Paint, pal: PixelPalette, b0: PropBox, night: boolean): void {
  const b = ib(b0)
  const t = tones(pal, night)
  const p = paint
  const cx = b.x + Math.floor(b.w / 2)
  const shadeTop = b.y + 3
  const shadeH = 13
  const foot = b.y + b.h
  // light first, so it falls on what's behind; the lamp draws over it
  const lc = shadeTop + shadeH + 2
  if (t.lit) {
    glow(p, cx, lc - 2, LAMP_SPILL.side, 32, 1, t.light)
    glow(p, cx, lc, 15, 16, 1, t.lightCore)
    glow(p, cx, foot, 24, LAMP_SPILL.below, 1, t.light)
    glow(p, cx, foot, 12, 3, 1, t.lightCore)
  } else {
    glow(p, cx, lc, 16, 18, 1, t.light)
    glow(p, cx, foot, 14, 4, 1, t.light)
  }
  // finial
  p(cx - 1, b.y, 2, 1, t.brassHi)
  p(cx, b.y + 1, 1, 2, t.brass)
  // shade: a pleated drum, wider at the bottom
  for (let i = 0; i < shadeH; i++) {
    const hw = 5 + Math.round((i * 4) / (shadeH - 1))
    const y = shadeTop + i
    for (let x = cx - hw; x < cx + hw; x++) {
      let c = t.shade
      const k = x - (cx - hw)
      if (k === 0 || x === cx + hw - 1 || mod(x - cx, 3) === 0) c = t.shadeLo
      else if (k <= 2) c = t.shadeHi
      p(x, y, 1, 1, c)
    }
  }
  p(cx - 5, shadeTop, 10, 1, t.brassLo)
  p(cx - 9, shadeTop + shadeH - 1, 18, 1, t.gold)
  // the lit underside and tassel fringe
  if (t.lit) {
    p(cx - 7, shadeTop + shadeH, 14, 1, t.flameCore)
    p(cx - 3, shadeTop + shadeH + 1, 6, 1, t.flame)
  } else p(cx - 7, shadeTop + shadeH, 14, 1, t.shadeLo)
  for (let x = cx - 9; x < cx + 9; x += 2) p(x, shadeTop + shadeH, 1, 1, t.goldLo)
  // pole, with a knuckle
  const pt = shadeTop + shadeH + (t.lit ? 2 : 1)
  p(cx - 1, pt, 1, foot - 4 - pt, t.brass)
  p(cx, pt, 1, foot - 4 - pt, t.brassLo)
  p(cx - 1, pt, 1, 2, t.brassHi)
  const kn = pt + Math.round((foot - pt) * 0.55)
  p(cx - 2, kn, 4, 2, t.brass)
  p(cx - 2, kn, 2, 1, t.brassHi)
  p(cx - 2, kn + 2, 4, 1, t.brassLo)
  // base
  p(cx - 3, foot - 4, 6, 1, t.brass)
  p(cx - 5, foot - 3, 10, 1, t.brassHi)
  p(cx - 6, foot - 2, 12, 1, t.brass)
  p(cx - 6, foot - 1, 12, 1, t.brassLo)
}

/** A green velvet armchair, front-on: tufted back, rolled arms with brass studs, short turned feet. */
export function armchair(paint: Paint, pal: PixelPalette, b0: PropBox): void {
  const b = ib(b0)
  const t = tones(pal)
  const p = clip(paint, b)
  const { x, y, w, h } = b
  const cw = (n: number): number => Math.round((n * w) / 40)
  const ch = (n: number): number => Math.round((n * h) / 36)
  // back: rounded top
  const bx0 = x + cw(5)
  const bx1 = x + w - cw(5)
  const by0 = y
  const by1 = y + ch(22)
  p(bx0 + 2, by0, bx1 - bx0 - 4, 1, t.chairDeep)
  p(bx0 + 1, by0 + 1, bx1 - bx0 - 2, 1, t.chairDeep)
  p(bx0, by0 + 2, bx1 - bx0, by1 - by0 - 2, t.chairDeep)
  p(bx0 + 2, by0 + 1, bx1 - bx0 - 4, 1, t.chairHi)
  p(bx0 + 1, by0 + 2, bx1 - bx0 - 2, by1 - by0 - 2, t.chair)
  p(bx0 + 1, by0 + 2, 1, by1 - by0 - 2, t.chairHi)
  p(bx0 + 2, by0 + 2, bx1 - bx0 - 4, 1, t.chairHi)
  // tufting: buttons on a diamond grid with creases between
  for (let r = 0; r < 3; r++) {
    const ty = by0 + 5 + r * 5
    if (ty > by1 - 3) break
    for (let bx = bx0 + 4 + (r % 2) * 3; bx < bx1 - 3; bx += 6) {
      p(bx, ty, 1, 1, t.chairDeep)
      p(bx + 1, ty, 1, 1, t.chairLo)
      p(bx, ty - 1, 1, 1, t.chairHi)
      if (ty + 3 < by1) {
        p(bx + 1, ty + 1, 1, 1, t.chairLo)
        p(bx - 1, ty + 1, 1, 1, t.chairLo)
        p(bx + 2, ty + 2, 1, 1, t.chairLo)
        p(bx - 2, ty + 2, 1, 1, t.chairLo)
      }
    }
  }
  // seat cushion
  const sy = y + ch(20)
  const sx0 = x + cw(8)
  const sx1 = x + w - cw(8)
  p(sx0, sy, sx1 - sx0, ch(8), t.chairDeep)
  p(sx0, sy + 1, sx1 - sx0, ch(8) - 2, t.chair)
  p(sx0 + 1, sy + 1, sx1 - sx0 - 2, 2, t.chairHi)
  p(sx0, sy + ch(8) - 2, sx1 - sx0, 1, t.chairLo)
  p(Math.round((sx0 + sx1) / 2), sy + 1, 1, ch(8) - 2, t.chairLo)
  // skirt
  const ky = sy + ch(8)
  const ky1 = y + h - 3
  p(x + cw(2), ky, w - cw(4), ky1 - ky, t.chairDeep)
  p(x + cw(2) + 1, ky, w - cw(4) - 2, ky1 - ky - 1, t.chairLo)
  p(x + cw(2) + 1, ky, w - cw(4) - 2, 1, t.chair)
  // arms: rolled tops with a scroll face, studded front edge
  for (const side of [0, 1]) {
    const aw = cw(9)
    const ax = side ? x + w - aw : x
    const ay = y + ch(12)
    p(ax + 1, ay, aw - 2, 1, t.chairDeep)
    p(ax, ay + 1, aw, ky1 - ay - 1, t.chairDeep)
    p(ax + 1, ay + 1, aw - 2, ky1 - ay - 2, t.chair)
    p(ax + 1, ay + 1, aw - 2, 2, t.chairHi)
    p(side ? ax + aw - 2 : ax + 1, ay + 3, 1, ky1 - ay - 5, side ? t.chairLo : t.chairHi)
    const sx = ax + Math.floor(aw / 2)
    const sc = ay + 5
    p(sx - 2, sc - 1, 4, 1, t.chairLo)
    p(sx - 2, sc, 1, 2, t.chairLo)
    p(sx + 1, sc, 1, 2, t.chairLo)
    p(sx - 1, sc + 2, 2, 1, t.chairLo)
    p(sx, sc, 1, 1, t.chairDeep)
    for (let yy = ay + 9; yy < ky1 - 1; yy += 2) p(side ? ax + 1 : ax + aw - 2, yy, 1, 1, t.brass)
  }
  // feet
  for (const fx of [x + cw(3), x + cw(12), x + w - cw(12) - 2, x + w - cw(3) - 2]) {
    p(fx, ky1, 2, 2, t.woodDark)
    p(fx, ky1, 1, 1, t.woodTop)
    p(fx, ky1 + 2, 2, 1, t.woodDeep)
  }
}

/** A potted plant: broad glossy leaves over a terracotta pot. At its natural size (SIZE.plant) it is a floor
 *  plant, a fiddle-leaf fig on a slim trunk; drawn under 40 px tall it becomes a small bushy pot plant. */
export function plant(paint: Paint, pal: PixelPalette, b0: PropBox): void {
  const b = ib(b0)
  const t = tones(pal)
  const p = clip(paint, b)
  const cx = b.x + Math.floor(b.w / 2)
  const tall = b.h >= 40
  const potH = tall ? Math.round(b.h * 0.27) : 10
  const potTop = b.y + b.h - potH
  // leaves, back to front: [base dx, base dy (from the soil), angle (deg, 0 = right, -90 = up), length, half-width]
  type Leaf = [number, number, number, number, number]
  let leaves: Leaf[]
  let sx: number
  let sy: number
  if (tall) {
    sx = b.w / 28
    sy = (b.h - potH) / 35
    leaves = [
      [0, -32, -90, 10, 3.8],
      [-1, -29, -128, 11, 3.8],
      [1, -28, -52, 11, 3.8],
      [-1, -24, -162, 11, 3.9],
      [1, -22, -18, 12, 4],
      [0, -19, -100, 8, 3.2],
      [-1, -16, -146, 12, 4],
      [1, -13, -34, 12, 4],
      [-1, -9, 174, 10, 3.6],
      [1, -7, 6, 10, 3.6],
      [0, -11, -80, 7, 3],
    ]
    // the trunk, slightly bowed
    for (let i = 0; i <= 31 * sy; i++) {
      const y = potTop - i
      const x = cx + Math.round(Math.sin(i / (9 * sy)) * 0.8)
      p(x - 1, y, 1, 1, t.woodDark)
      p(x, y, 1, 1, i % 5 === 2 ? t.woodDeep : t.wood)
    }
  } else {
    sx = b.w / 18
    sy = (b.h - potH) / 20
    leaves = [
      [0, -11, -96, 9, 2.6],
      [-2, -9, -128, 8, 2.4],
      [2, -9, -58, 8, 2.4],
      [-4, -5, -160, 7, 2.3],
      [4, -6, -22, 7, 2.3],
      [-1, -5, -108, 6, 2.1],
      [1, -4, -72, 6, 2.1],
      [-5, -1, 168, 6, 2],
      [5, -1, 14, 6, 2],
    ]
  }
  for (const [bx, by, ang, len0, wid0] of leaves) {
    const x0 = cx + bx * sx
    const y0 = potTop + by * sy
    if (!tall) {
      // a stem from the soil
      const n = Math.max(1, Math.abs(x0 - cx), Math.abs(y0 - potTop))
      for (let i = 0; i <= n; i++) p(Math.round(cx + ((x0 - cx) * i) / n), Math.round(potTop + ((y0 - potTop) * i) / n), 1, 1, t.leafDeep)
    }
    const a = (ang * Math.PI) / 180
    const dx = Math.cos(a)
    const dy = Math.sin(a)
    const len = len0 * Math.max(sx, sy)
    const wid = wid0 * Math.min(sx, sy) ** 0.5
    const up = dx >= 0 ? -1 : 1 // which side of the midrib faces up
    const r = Math.ceil(len + wid)
    runs(p, Math.floor(x0 - r), Math.floor(y0 - r), 2 * r + 2, 2 * r + 2, (x, y) => {
      const px = x + 0.5 - x0
      const py = y + 0.5 - y0
      const u = px * dx + py * dy
      const v = -px * dy + py * dx
      if (u < 0 || u > len) return null
      // fig leaves are broadest near the tip; the bush's are an even oval
      const sh = tall ? Math.sin(Math.PI * Math.pow(u / len, 0.75)) : Math.sin((Math.PI * u) / len)
      const w = wid * Math.pow(sh, 0.7)
      if (Math.abs(v) > w) return null
      const side = v * up // > 0: the upper half
      if (Math.abs(v) < 0.5 && u > 1 && u < len - 1) return t.leafLo
      if (side > 0) return Math.abs(v) > w - 1 ? t.leafHi : t.leaf
      return Math.abs(v) > w - 1 ? t.leafDeep : t.leafLo
    })
  }
  // pot: a rim, a tapering body, a shadow under the rim
  const rw = tall ? Math.round(b.w * 0.36) : 7 // half-widths
  const bw = rw - 1
  const rimH = tall ? 3 : 2
  p(cx - rw, potTop, rw * 2, 1, t.potHi)
  p(cx - rw, potTop + 1, rw * 2, rimH, t.pot)
  p(cx - rw, potTop + 1, 1, rimH, t.potHi)
  p(cx + rw - 1, potTop + 1, 1, rimH, t.potLo)
  p(cx - rw + 2, potTop, rw * 2 - 4, 1, t.soil)
  const body = potH - rimH - 1
  for (let i = 0; i < body; i++) {
    const hw = bw - Math.round((i * (tall ? 3 : 2)) / Math.max(1, body - 1))
    const y = potTop + rimH + 1 + i
    p(cx - hw, y, hw * 2, 1, t.pot)
    p(cx - hw, y, 2, 1, t.potHi)
    p(cx + hw - 2, y, 2, 1, t.potLo)
  }
  p(cx - bw, potTop + rimH + 1, bw * 2, 1, t.potLo)
  if (tall) {
    // a pressed band round the pot's belly
    const by = potTop + rimH + 1 + Math.round(body * 0.45)
    const hw = bw - Math.round((Math.round(body * 0.45) * 3) / Math.max(1, body - 1))
    p(cx - hw, by, hw * 2, 1, t.potHi)
    p(cx - hw, by + 1, hw * 2, 1, t.potLo)
  }
  p(cx - bw + 3, b.y + b.h - 1, bw * 2 - 6, 1, t.potLo)
}

/** The door back to the hall: a tall six-panel door under a cornice and a lit half-round fanlight. `hover` lights
 *  it up: it stands ajar and the hall's lamplight shows through the gap. Drawn at any size; reads best at
 *  SIZE.door, as tall as a person beside the room's bookcases. */
export function door(paint: Paint, pal: PixelPalette, b0: PropBox, hover: boolean): void {
  const b = ib(b0)
  const t = tones(pal)
  const p = clip(paint, b)
  const { x, y, w, h } = b
  const big = w >= 38
  const side = big ? 4 : 3 // architrave width
  const capH = big ? 6 : 4
  // cornice cap over the architrave
  p(x, y, w, capH, t.woodDark)
  p(x, y, w, 1, t.woodDeep)
  p(x, y + 1, w, 1, t.woodHi)
  p(x, y + 2, w, capH - 3, t.wood)
  if (big) for (let i = x + 2; i < x + w - 2; i += 4) p(i, y + 3, 2, 1, t.woodTop)
  p(x, y + capH - 1, w, 1, t.woodDeep)
  // architrave
  p(x, y + capH, side, h - capH, t.wood)
  p(x + w - side, y + capH, side, h - capH, t.wood)
  p(x, y + capH, 1, h - capH, t.woodDeep)
  p(x + w - 1, y + capH, 1, h - capH, t.woodDeep)
  p(x + 1, y + capH, 1, h - capH, t.woodHi)
  p(x + side - 1, y + capH, 1, h - capH, t.woodDark)
  p(x + w - side, y + capH, 1, h - capH, t.woodTop)
  p(x + w - 2, y + capH, 1, h - capH, t.woodDark)
  // plinth blocks at the foot of the architrave
  p(x, y + h - 6, side, 6, t.woodMid)
  p(x + w - side, y + h - 6, side, 6, t.woodMid)
  p(x, y + h - 6, side, 1, t.woodHi)
  p(x + w - side, y + h - 6, side, 1, t.woodHi)
  // fanlight: a half-round of lit glass with radiating bars
  const lx = x + side
  const lw = w - side * 2
  const ly = y + capH
  const lh = Math.round(lw / 2)
  p(lx, ly, lw, lh + 2, t.wood)
  const lit = hover ? t.flameCore : t.shadeHi
  const lit2 = hover ? t.flame : t.shade
  fillArch(p, lx + 1, ly + 1, lw - 2, lh, t.woodDeep)
  fillArch(p, lx + 2, ly + 2, lw - 4, lh - 1, lit2)
  fillArch(p, lx + 5, ly + 5, lw - 10, lh - 4, lit)
  const fc = Math.floor(lx + lw / 2)
  const inGlass = (px: number, py: number): boolean => {
    const s = archSpan(lw - 4, py - ly - 2)
    return py >= ly + 2 && !!s && px >= lx + 2 + s[0] && px < lx + 2 + s[1]
  }
  const base = ly + lh
  for (const [kx, ky] of [[1, 1], [1, 0.45], [0.45, 1]] as [number, number][]) {
    for (let i = 1; i < lh; i++) {
      const ox = Math.round((i * kx) / Math.max(kx, ky))
      const oy = Math.round((i * ky) / Math.max(kx, ky))
      if (inGlass(fc - 1 - ox, base - oy)) p(fc - 1 - ox, base - oy, 1, 1, t.woodDark)
      if (inGlass(fc + ox, base - oy)) p(fc + ox, base - oy, 1, 1, t.woodDark)
    }
  }
  p(fc - 1, ly + 2, 2, lh, t.woodDark)
  // a small hub where the bars meet
  p(fc - 3, base - 1, 6, 2, t.woodDark)
  p(fc - 2, base - 2, 4, 1, t.woodDark)
  p(lx, base, lw, 2, t.woodDark)
  p(lx, base, lw, 1, t.woodTop)
  // the leaf
  const dx = x + side
  const dy = base + 2
  const dw = w - side * 2
  const dh = y + h - dy
  p(dx, dy, dw, dh, t.woodDeep)
  if (hover) {
    // ajar: the leaf swings away, narrower and in shadow; the gap glows
    const open = Math.max(6, Math.round(dw * 0.26))
    p(dx + dw - open, dy, open, dh, t.flameCore)
    for (let yy = dy; yy < dy + dh; yy++) for (let i = 0; i < 2; i++) if ((yy + i) % 2 === 0) p(dx + dw - open + Math.ceil(open / 2) + i, yy, 1, 1, t.flame)
    p(dx + dw - 1, dy, 1, dh, t.flame)
    glow(p, dx + dw - open / 2, dy + dh / 2, open + 6, dh / 2 + 2, 1, t.lightCore)
    leaf(p, t, dx, dy, dw - open, dh, true, big)
  } else leaf(p, t, dx, dy, dw, dh, false, big)
}

function leaf(p: Paint, t: Tones, x: number, y: number, w: number, h: number, ajar: boolean, big: boolean): void {
  const body = ajar ? t.woodDark : t.wood
  const hi = ajar ? t.wood : t.woodTop
  const lo = ajar ? t.woodDeep : t.woodDark
  const field = ajar ? t.woodDark : t.woodMid
  p(x, y, w, h, body)
  p(x, y, 1, h, hi)
  p(x + w - 1, y, 1, h, lo)
  p(x, y, w, 1, lo)
  // panels: six on a big door (short, tall, middling), four on a small one
  const m = big ? 4 : 3
  const pw = Math.floor((w - m * 3) / 2)
  const kick = big ? 5 : 0
  const avail = h - kick - m * (big ? 4 : 3)
  const rows = big ? [0.2, 0.47, 0.33] : [0.58, 0.42]
  let py = y + m
  for (let r = 0; r < rows.length; r++) {
    const ph = r === rows.length - 1 ? y + h - kick - m - py : Math.round(avail * rows[r])
    for (const px of [x + m, x + m * 2 + pw]) {
      p(px, py, pw, ph, lo)
      p(px + 1, py + 1, pw - 1, ph - 1, hi)
      p(px + 1, py + 1, pw - 2, ph - 2, field)
      if (big && pw > 8 && ph > 8) {
        // a raised field with bevels
        p(px + 3, py + 3, pw - 6, ph - 6, ajar ? t.woodDark : t.wood)
        p(px + 3, py + 3, pw - 6, 1, hi)
        p(px + 3, py + 3, 1, ph - 6, hi)
        p(px + 3, py + ph - 4, pw - 6, 1, lo)
        p(px + pw - 4, py + 3, 1, ph - 6, lo)
      } else p(px + 2, py + 2, pw - 4, 1, hi)
    }
    py += ph + m
  }
  if (kick) {
    // a brass kick plate
    p(x + 1, y + h - kick, w - 2, kick, t.brassLo)
    p(x + 1, y + h - kick, w - 2, 1, t.brassHi)
    p(x + 2, y + h - kick + 1, w - 4, kick - 2, ajar ? t.brassLo : t.brass)
  }
  // hinges on the left, knob and keyhole on the latch side
  if (big) for (const hy of [y + Math.round(h * 0.12), y + Math.round(h * 0.8)]) {
    p(x, hy, 2, 5, t.brassLo)
    p(x, hy, 1, 5, t.brass)
  }
  const kx = x + w - (big ? 5 : 4)
  const ky = y + Math.round(h * 0.5)
  p(kx, ky - 2, 2, big ? 8 : 5, t.brassLo)
  p(kx - 1, ky, 3, big ? 3 : 2, t.brass)
  p(kx - 1, ky, 1, 1, t.brassHi)
  p(kx, big ? ky + 5 : ky + 3, 1, 1, t.woodDeep)
}

// ---------- The triage room ----------

/** The table new arrivals are laid out on: a library table with drawers and turned legs. */
export function table(paint: Paint, pal: PixelPalette, b0: PropBox): void {
  const b = ib(b0)
  const t = tones(pal)
  const p = clip(paint, b)
  const { x, y, w, h } = b
  // legs (their tops hide behind the apron), turned below it
  const legW = 6
  const below = h - 12
  const prof: [number, number][] = [
    [0, 2],
    [1, 1],
    [2, Math.max(1, Math.round(below * 0.12))],
    [0, Math.max(2, Math.round(below * 0.22))],
    [1, 1],
    [2, Math.max(1, below - 8 - Math.round(below * 0.34))],
    [1, 1],
    [0, 2],
  ]
  for (const lx of [x + 5, x + w - 5 - legW]) {
    let yy = y + 12
    for (const [inset, rows] of prof) {
      for (let r = 0; r < rows && yy < y + h; r++, yy++) {
        const ww = legW - inset * 2
        p(lx + inset, yy, ww, 1, t.wood)
        p(lx + inset, yy, 1, 1, t.woodHi)
        p(lx + inset + ww - 1, yy, 1, 1, t.woodDark)
        if (inset === 0 && r === 0) p(lx, yy, legW, 1, t.woodTop)
      }
    }
    p(lx + 1, y + h - 1, legW - 2, 1, t.woodDeep)
  }
  // stretcher between the legs
  const sy = y + h - 8
  p(x + 11, sy, w - 22, 2, t.woodDark)
  p(x + 11, sy, w - 22, 1, t.wood)
  // apron with two drawers
  const ay = y + 4
  p(x + 3, ay, w - 6, 8, t.wood)
  p(x + 3, ay + 7, w - 6, 1, t.woodDark)
  p(x + 3, ay + 8, w - 6, 1, t.woodDeep)
  for (const c of [x + Math.round(w / 3), x + Math.round((2 * w) / 3)]) {
    const dw = Math.round(w / 4)
    const dx = c - Math.round(dw / 2)
    p(dx, ay + 1, dw, 5, t.woodDeep)
    p(dx + 1, ay + 2, dw - 2, 3, t.woodMid)
    p(dx + 1, ay + 2, dw - 2, 1, t.woodTop)
    p(c - 2, ay + 3, 4, 1, t.brass)
    p(c - 2, ay + 3, 1, 1, t.brassHi)
    p(c - 1, ay + 4, 2, 1, t.woodDark)
  }
  // top: the surface seen just above, a moulded front edge
  p(x, y, w, 1, t.woodHi)
  p(x, y + 1, w, 1, t.woodTop)
  p(x, y + 2, w, 1, t.wood)
  p(x, y + 3, w, 1, t.woodDark)
  p(x + 2, y + 4, w - 4, 1, t.woodDeep)
}
/** The table's top surface, where books lie (y is the surface). */
export function tableTop(b: PropBox): { x0: number; x1: number; y: number } {
  return { x0: Math.round(b.x) + 2, x1: Math.round(b.x + b.w) - 2, y: Math.round(b.y) + 1 }
}

/** A wooden crate standing for one collection. `highlight` while a book is dragged over it. */
export function crate(paint: Paint, pal: PixelPalette, b0: PropBox, highlight: boolean): void {
  const b = ib(b0)
  const t = tones(pal)
  const p = clip(paint, b)
  const { x, y, w, h } = b
  const wood = highlight ? t.pineHi : t.pine
  const hi = highlight ? t.cream : t.pineHi
  const lo = t.pineLo
  // the back rim and the dark inside, seen over the front
  p(x + 1, y, w - 2, 2, t.pineLo)
  p(x + 1, y, w - 2, 1, t.pine)
  p(x + 1, y + 2, w - 2, 2, highlight ? t.goldLo : t.pineDeep)
  if (highlight) for (let i = x + 2; i < x + w - 2; i += 2) p(i, y + 2, 1, 1, t.goldHi)
  // slats
  const sy0 = y + 4
  const sy1 = y + h - 3
  p(x, sy0, w, sy1 - sy0, t.pineDeep)
  const slat = Math.max(4, Math.round((sy1 - sy0 - 4) / 3))
  for (let s = 0; s < 3; s++) {
    const sy = sy0 + s * (slat + 2)
    const sh = s === 2 ? sy1 - sy : slat
    if (sh <= 0) break
    p(x, sy, w, sh, wood)
    p(x, sy, w, 1, hi)
    p(x, sy + sh - 1, w, 1, lo)
    const g = x + 6 + Math.floor(hash(x + s, y) * (w - 20))
    p(g, sy + 2, 6, 1, lo)
    if (sh > 4) p(g + 10, sy + 3, 4, 1, lo)
  }
  // bottom rail
  p(x, sy1, w, 3, wood)
  p(x, sy1, w, 1, hi)
  p(x, y + h - 1, w, 1, t.pineDeep)
  // corner posts with nails
  for (const px of [x, x + w - 4]) {
    p(px, y, 4, h, wood)
    p(px, y, 1, h, hi)
    p(px + 3, y, 1, h, lo)
    p(px, y + h - 1, 4, 1, t.pineDeep)
    for (let s = 0; s < 3; s++) p(px + (px === x ? 2 : 1), sy0 + s * (slat + 2) + 1, 1, 1, t.woodDeep)
  }
  if (highlight) {
    p(x, y, w, 1, t.accent)
    p(x, y + h - 1, w, 1, t.accent)
    p(x, y, 1, h, t.accent)
    p(x + w - 1, y, 1, h, t.accent)
  }
  // the label card, tacked on
  const l = crateLabel(b)
  p(l.x, l.y + l.h + 1, l.w + 1, 1, t.pineDeep)
  p(l.x + l.w + 1, l.y, 1, l.h + 2, t.pineDeep)
  p(l.x - 1, l.y - 1, l.w + 2, l.h + 2, t.cardLo)
  p(l.x, l.y, l.w, l.h, t.card)
  p(l.x + 1, l.y - 1, 1, 1, t.brassLo)
  p(l.x + l.w - 2, l.y - 1, 1, 1, t.brassLo)
}
/** Where a crate's label (the collection name) goes: plain cream, for dark text. One line, 11 px tall, across
 *  the middle slat, so the top and bottom slats show. */
export function crateLabel(b: PropBox): PropBox {
  return { x: Math.round(b.x) + 8, y: Math.round(b.y) + Math.round(b.h / 2) - 6, w: Math.round(b.w) - 16, h: 11 }
}

// ---------- The New arrivals book truck (the hall) ----------

/** The surfaces the New arrivals books stand or lie on, top tray first. A book of height bh goes at y - bh. */
export function cartShelves(b0: PropBox): { x0: number; x1: number; y: number }[] {
  const b = ib(b0)
  const ground = b.y + b.h
  return [
    { x0: b.x + 10, x1: b.x + b.w - 6, y: ground - 45 },
    { x0: b.x + 10, x1: b.x + b.w - 6, y: ground - 16 },
  ]
}

/** A library book truck: oak end panels, two trays, a brass push handle on the left, casters. The trays' front
 *  lips stand in front of the books: draw the truck, then the books, then call again with `{ front: true }` to
 *  draw just the lips over them. */
export function cart(paint: Paint, pal: PixelPalette, b0: PropBox, opts: { front?: boolean } = {}): void {
  const b = ib(b0)
  const t = tones(pal)
  const { x, w } = b
  const ground = b.y + b.h
  const trays = cartShelves(b).map((s) => s.y)
  // the hand-hole in the tall end board is a real cut-out: nothing is painted there, so the wall shows through
  const hx = x + 4
  const hy = trays[0] - 27
  const hole = (px: number, py: number): boolean => {
    const r = py - hy
    const c = px - hx
    if (r < 0 || r > 2 || c < 0 || c > 3) return false
    return r > 0 || c === 1 || c === 2
  }
  const p = except(clip(paint, b), hole, { x: hx, y: hy, w: 4, h: 3 })
  const tx0 = x + 10
  const tx1 = x + w - 6
  const lips = (): void => {
    for (const ty of trays) {
      p(x + 8, ty - 3, tx1 - x - 6, 1, t.woodHi)
      p(x + 8, ty - 2, tx1 - x - 6, 5, t.wood)
      p(x + 8, ty - 2, tx1 - x - 6, 1, t.woodTop)
      p(x + 8, ty + 3, tx1 - x - 6, 1, t.woodDark)
      p(x + 8, ty - 2, 1, 5, t.woodTop)
    }
    // a brass card holder on the top lip
    const mx = x + Math.floor((tx0 + tx1) / 2) - x
    p(mx - 5, trays[0] - 2, 10, 4, t.brassLo)
    p(mx - 4, trays[0] - 1, 8, 2, t.card)
    p(mx - 5, trays[0] - 2, 10, 1, t.brassHi)
  }
  if (opts.front) {
    lips()
    return
  }
  const top = trays[0]
  const low = trays[1]
  const panelTop = top - 9
  const base = ground - 9
  // the back boards behind each tray's books, and the apron under the low tray
  p(tx0, top + 3, tx1 - tx0, low - top - 3, t.woodDeep)
  p(tx0, top + 3, tx1 - tx0, 1, t.woodDark)
  for (let i = tx0 + 6; i < tx1; i += 12) p(i, top + 4, 1, low - top - 4, t.woodDark)
  p(tx0, low + 3, tx1 - tx0, base - low - 3, t.wood)
  p(tx0 + 2, low + 5, tx1 - tx0 - 4, base - low - 7, t.woodDark)
  p(tx0 + 3, low + 6, tx1 - tx0 - 6, base - low - 9, t.woodMid)
  p(tx0, base - 1, tx1 - tx0, 1, t.woodDeep)
  // the tray boards (their lips come in front of the books)
  for (const ty of trays) p(tx0, ty, tx1 - tx0, 1, t.woodDark)
  // end boards: the right one tray-high, the left one tall, with a hand-hole to push by
  for (const [px, pw, ptop] of [[x + w - 6, 6, panelTop], [x + 2, 8, top - 32]]) {
    p(px, ptop, pw, base - ptop, t.wood)
    p(px, ptop, 1, base - ptop, t.woodTop)
    p(px + pw - 1, ptop, 1, base - ptop, t.woodDark)
    p(px + 2, ptop + (pw > 6 ? 14 : 6), 2, base - ptop - (pw > 6 ? 20 : 12), t.woodDark)
    p(px + 2, ptop + (pw > 6 ? 14 : 6), 1, base - ptop - (pw > 6 ? 20 : 12), t.woodDeep)
    p(px + 1, ptop - 2, pw - 2, 1, t.woodHi)
    p(px, ptop - 1, pw, 1, t.woodTop)
    p(px, ptop, pw, 1, t.woodHi)
    p(px, base - 1, pw, 1, t.woodDeep)
  }
  // the hand-hole's edges: shadowed above, its lower lip worn bright; a brass cap on the tall board
  p(hx + 1, hy - 1, 2, 1, t.woodDeep)
  p(hx, hy, 1, 1, t.woodDeep)
  p(hx + 3, hy, 1, 1, t.woodDeep)
  p(hx - 1, hy + 1, 1, 2, t.woodDark)
  p(hx + 4, hy + 1, 1, 2, t.woodTop)
  p(hx, hy + 3, 4, 1, t.woodHi)
  p(x + 3, top - 34, 6, 1, t.brassHi)
  p(x + 2, top - 33, 8, 1, t.brass)
  // base rail and casters
  p(x + 3, base, w - 4, 2, t.woodDark)
  p(x + 3, base, w - 4, 1, t.woodTop)
  for (const cx of [x + 7, x + w - 6]) {
    // a swivel fork and a rubber wheel with a bright hub
    p(cx - 3, base + 2, 6, 1, t.brassLo)
    p(cx - 3, base + 3, 1, 2, t.brassLo)
    p(cx + 2, base + 3, 1, 2, t.brassLo)
    const wy = ground - 7
    p(cx - 2, wy, 4, 1, '#2f2d2c')
    p(cx - 3, wy + 1, 6, 5, '#2f2d2c')
    p(cx - 2, ground - 1, 4, 1, '#2f2d2c')
    p(cx - 2, wy + 1, 1, 1, '#4a4644')
    p(cx - 1, wy + 2, 2, 2, '#9aa1a8')
    p(cx - 1, wy + 2, 1, 1, '#d8dde2')
  }
  lips()
}

// ---------- Paintings and small decor for bare walls ----------

/** A framed pixel painting on a wire: a landscape, a ship at sunset, a silhouette portrait or a still life,
 *  chosen by variant % 4. The hook and wire take the box's top 4 px. */
export function painting(paint: Paint, pal: PixelPalette, b0: PropBox, variant: number): void {
  const b = ib(b0)
  const t = tones(pal)
  const p = clip(paint, b)
  const { x, w } = b
  const fy = b.y + 4
  const fh = b.h - 4
  const mx = x + Math.floor(w / 2)
  // hook and wire
  p(mx - 1, b.y, 2, 1, t.brassLo)
  for (let i = 0; i < 4; i++) {
    p(mx - 2 - i * 2, b.y + 1 + i, 2, 1, t.woodDeep)
    p(mx + i * 2, b.y + 1 + i, 2, 1, t.woodDeep)
  }
  // gilt frame: dark outline, a moulded band lit from the top left, a dark inner lip
  p(x, fy, w, fh, t.brassLo)
  p(x + 1, fy + 1, w - 2, fh - 2, t.gold)
  p(x + 1, fy + 1, w - 2, 1, t.goldHi)
  p(x + 1, fy + 1, 1, fh - 2, t.goldHi)
  p(x + 1, fy + fh - 2, w - 2, 1, t.goldLo)
  p(x + w - 2, fy + 2, 1, fh - 3, t.goldLo)
  p(x + 2, fy + 2, w - 4, 1, t.goldLo)
  for (let i = x + 3; i < x + w - 3; i += 3) {
    p(i, fy + 1, 1, 1, t.gold)
    p(i + 1, fy + fh - 2, 1, 1, t.goldLo)
  }
  p(x + 3, fy + 3, w - 6, fh - 6, t.woodDeep)
  for (const [cx, cy] of [[x + 1, fy + 1], [x + w - 3, fy + 1], [x + 1, fy + fh - 3], [x + w - 3, fy + fh - 3]]) {
    p(cx, cy, 2, 2, t.goldHi)
    p(cx + 1, cy + 1, 1, 1, t.goldLo)
  }
  const c = { x: x + 4, y: fy + 4, w: w - 8, h: fh - 8 }
  const scene = [landscape, ship, portrait, stillLife][mod(Math.round(variant), 4)]
  scene(clip(p, c), t, c)
  // the frame's shadow on the canvas
  p(c.x, c.y, c.w, 1, 'rgba(0,0,0,0.25)')
  p(c.x, c.y + 1, 1, c.h - 1, 'rgba(0,0,0,0.25)')
}

function bands(p: Paint, c: PropBox, y0: number, y1: number, cols: string[]): void {
  // horizontal bands from y0 to y1 with a dithered row between each
  const n = cols.length
  for (let i = 0; i < n; i++) {
    const a = y0 + Math.round(((y1 - y0) * i) / n)
    const z = y0 + Math.round(((y1 - y0) * (i + 1)) / n)
    p(c.x, a, c.w, z - a, cols[i])
    if (i > 0) for (let xx = c.x + (a & 1); xx < c.x + c.w; xx += 2) p(xx, a, 1, 1, cols[i - 1])
  }
}

function disc(p: Paint, cx: number, cy: number, r: number, col: string, hi?: string): void {
  for (let yy = Math.floor(cy - r); yy <= Math.ceil(cy + r); yy++)
    for (let xx = Math.floor(cx - r); xx <= Math.ceil(cx + r); xx++) {
      const dx = xx + 0.5 - cx
      const dy = yy + 0.5 - cy
      if (dx * dx + dy * dy <= r * r) p(xx, yy, 1, 1, hi && dx < -r * 0.2 && dy < -r * 0.2 ? hi : col)
    }
}

function landscape(p: Paint, t: Tones, c: PropBox): void {
  const k = t.k
  const hz = c.y + Math.round(c.h * 0.55)
  bands(p, c, c.y, hz, [k([112, 160, 204]), k([156, 194, 222]), k([222, 216, 190])])
  // a cloud
  p(c.x + 5, c.y + 4, 6, 1, k([244, 242, 236]))
  p(c.x + 4, c.y + 5, 9, 1, k([244, 242, 236]))
  // mountains with snow
  const mtn = (i: number): number => Math.max(0, 9 - Math.abs(i - c.w * 0.62) * 0.8, 6 - Math.abs(i - c.w * 0.3) * 0.7)
  for (let i = 0; i < c.w; i++) {
    const m = Math.round(mtn(i))
    if (m <= 0) continue
    p(c.x + i, hz - m, 1, m, k([118, 134, 162]))
    if (m >= 6) p(c.x + i, hz - m, 1, Math.min(2, m - 5), k([238, 238, 242]))
  }
  // far hills, near meadow, a path
  for (let i = 0; i < c.w; i++) {
    const far = Math.round(3 + Math.sin(i / 4) * 1.5 + Math.cos(i / 7))
    p(c.x + i, hz - far + 2, 1, c.y + c.h - hz + far, k([132, 164, 98]))
    const near = Math.round(c.h * 0.22 + Math.sin(i / 5 + 1) * 1.5)
    p(c.x + i, c.y + c.h - near, 1, near, k([90, 128, 72]))
  }
  for (let r = 0; r < c.h - (hz - c.y) - 1; r++) {
    const yy = c.y + c.h - 1 - r
    const px = c.x + Math.round(c.w * 0.55 + Math.sin(r / 3) * 3 - r * 0.4)
    const pw = Math.max(1, 4 - Math.floor(r / 3))
    p(px, yy, pw, 1, k([218, 200, 152]))
  }
  // a tree
  const tx = c.x + 6
  p(tx, c.y + c.h - 9, 2, 6, k([92, 62, 40]))
  disc(p, tx + 1, c.y + c.h - 12, 4, k([60, 102, 58]), k([96, 140, 80]))
}

function ship(p: Paint, t: Tones, c: PropBox): void {
  const k = t.k
  const hz = c.y + Math.round(c.h * 0.6)
  bands(p, c, c.y, hz, [k([84, 100, 148]), k([168, 136, 160]), k([238, 184, 128])])
  // the sun on the horizon
  disc(p, c.x + c.w * 0.74, hz, 4, k([255, 224, 150]))
  // the sea
  p(c.x, hz, c.w, c.y + c.h - hz, k([38, 70, 110]))
  for (let yy = hz + 1; yy < c.y + c.h; yy++)
    for (let xx = c.x + mod(yy * 5, 7); xx < c.x + c.w; xx += 7) p(xx, yy, 2, 1, k([88, 128, 170]))
  for (let yy = hz + 1; yy < c.y + c.h; yy += 2) p(c.x + Math.round(c.w * 0.74) - 2 + mod(yy, 3), yy, 3, 1, k([255, 210, 140]))
  // the ship: a dark hull with a gilt stripe, three masts under sail
  const sx = c.x + Math.round(c.w * 0.36)
  for (let r = 0; r < 4; r++) p(sx - 8 + r, hz - 1 + r, 17 - r * 2, 1, k([72, 42, 30]))
  p(sx - 8, hz - 1, 17, 1, k([206, 156, 72]))
  p(sx - 9, hz - 2, 2, 1, k([72, 42, 30]))
  p(sx + 7, hz - 3, 2, 2, k([72, 42, 30]))
  for (const [ox, mh] of [[-5, 10], [0, 13], [5, 9]]) {
    p(sx + ox, hz - 1 - mh, 1, mh, k([50, 32, 26]))
    const sw = mh > 10 ? 6 : 5
    for (const [sy, sh] of [[hz - mh, 4], [hz - mh + 5, 4]]) {
      p(sx + ox - Math.floor(sw / 2), sy, sw, sh, k([240, 230, 204]))
      p(sx + ox + Math.ceil(sw / 2) - 1, sy, 1, sh, k([206, 192, 160]))
    }
  }
  p(sx, hz - 15, 2, 1, k([196, 52, 48]))
  p(sx + 8, hz - 4, 4, 1, k([50, 32, 26]))
}

// A head-and-shoulders silhouette facing left, as [left, right] columns per row (15 wide, 20 tall): a bun at
// the back, a clear brow, nose, lips and chin, a slim neck.
const PROFILE: [number, number][] = [
  [5, 9], [3, 11], [2, 12], [2, 13], [1, 14], [1, 14], [1, 13], [1, 11], [2, 10], [0, 10],
  [2, 10], [1, 10], [2, 10], [1, 10], [3, 9], [5, 9], [5, 9], [3, 11], [1, 13], [0, 14],
]

function portrait(p: Paint, t: Tones, c: PropBox): void {
  const k = t.k
  p(c.x, c.y, c.w, c.h, k([46, 72, 60]))
  for (let yy = c.y; yy < c.y + c.h; yy++)
    for (let xx = c.x; xx < c.x + c.w; xx++) if ((xx + yy) % 2 === 0 && (xx - c.x < 2 || c.x + c.w - xx <= 2)) p(xx, yy, 1, 1, k([32, 52, 44]))
  const cx = c.x + c.w / 2
  const cy = c.y + c.h / 2
  const rx = Math.min(c.w * 0.38, 14)
  const ry = c.h / 2 - 1
  runs(p, c.x, c.y, c.w, c.h, (xx, yy) => {
    const d = ((xx + 0.5 - cx) / rx) ** 2 + ((yy + 0.5 - cy) / ry) ** 2
    if (d <= 0.8) return k([234, 222, 194])
    if (d <= 1) return k([198, 158, 80])
    return null
  })
  const px = Math.round(cx - 7)
  const py = Math.round(cy - 10)
  PROFILE.forEach(([l, r], i) => {
    for (let j = l; j <= r; j++) {
      const xx = px + j
      const yy = py + i
      const d = ((xx + 0.5 - cx) / rx) ** 2 + ((yy + 0.5 - cy) / ry) ** 2
      if (d <= 0.8) p(xx, yy, 1, 1, k([30, 26, 32]))
    }
  })
}

function stillLife(p: Paint, t: Tones, c: PropBox): void {
  const k = t.k
  p(c.x, c.y, c.w, c.h, k([56, 40, 34]))
  // a red drape hanging in folds at the right
  for (let xx = c.x + Math.round(c.w * 0.8); xx < c.x + c.w; xx++) p(xx, c.y, 1, c.h, k(mod(xx, 3) === 0 ? [96, 26, 32] : mod(xx, 3) === 1 ? [150, 40, 44] : [124, 32, 38]))
  const ty = c.y + c.h - 7
  p(c.x, ty, c.w, 7, k([104, 72, 48]))
  p(c.x, ty, c.w, 1, k([150, 108, 70]))
  p(c.x, ty + 4, c.w, 3, k([78, 52, 36]))
  // a blue vase of flowers
  const vx = c.x + Math.round(c.w * 0.3)
  disc(p, vx, ty - 4, 3.5, k([58, 88, 140]), k([112, 144, 192]))
  p(vx - 1, ty - 10, 2, 4, k([58, 88, 140]))
  p(vx - 2, ty - 10, 4, 1, k([112, 144, 192]))
  const flowers: [number, number, RGB][] = [
    [-4, -14, [196, 58, 58]], [0, -17, [236, 196, 90]], [3, -14, [240, 232, 210]], [-2, -12, [236, 196, 90]],
    [2, -11, [196, 58, 58]], [-5, -11, [240, 232, 210]], [5, -16, [196, 58, 58]], [-3, -17, [240, 232, 210]],
  ]
  for (const [dx, dy] of [[-3, -12], [3, -12], [-1, -14], [1, -15], [-4, -15], [4, -13]]) p(vx + dx, ty + dy, 1, 1, k([70, 118, 70]))
  for (const [dx, dy, col] of flowers) {
    p(vx + dx, ty + dy, 2, 2, k(col))
    p(vx + dx, ty + dy, 1, 1, k(mix(col, [255, 255, 255], 0.35)))
  }
  // a bowl of fruit
  const bx = c.x + Math.round(c.w * 0.68)
  disc(p, bx - 3, ty - 4, 2.5, k([184, 62, 52]), k([236, 122, 100]))
  disc(p, bx + 2, ty - 5, 2.5, k([206, 182, 80]), k([236, 220, 130]))
  for (const [dx, dy] of [[4, -3], [5, -2], [6, -3], [5, -4], [6, -1]]) p(bx + dx, ty + dy, 1, 1, k([96, 60, 110]))
  p(bx - 1, ty - 8, 1, 2, k([90, 62, 40]))
  for (let r = 0; r < 3; r++) p(bx - 6 + r, ty - 2 + r, 13 - r * 2, 1, k(r === 0 ? [226, 210, 176] : [196, 176, 140]))
}

/** Small decor for empty wall in small rooms: a round wall clock, or a side table with a teacup and two books. */
export type DecorKind = 'clock' | 'sideTable'
export const DECOR_SIZE: Record<DecorKind, { w: number; h: number }> = {
  clock: { w: 20, h: 20 },
  sideTable: { w: 31, h: 36 },
}

/** Draw a decor prop (sizes in DECOR_SIZE; the side table stands on the box's bottom edge). `night` puts steam
 *  on the tea. */
export function decor(paint: Paint, pal: PixelPalette, b0: PropBox, kind: DecorKind, night = false): void {
  const b = ib(b0)
  const t = tones(pal, night)
  const p = clip(paint, b)
  if (kind === 'clock') {
    const cx = b.x + b.w / 2
    const cy = b.y + b.h / 2
    const r = Math.min(b.w, b.h) / 2
    runs(p, b.x, b.y, b.w, b.h, (xx, yy) => {
      const dx = xx + 0.5 - cx
      const dy = yy + 0.5 - cy
      const d = Math.sqrt(dx * dx + dy * dy)
      if (d > r) return null
      if (d > r - 1) return t.woodDeep
      if (d > r - 2.5) return dx + dy < -2 ? t.woodTop : dx + dy > 3 ? t.woodDark : t.wood
      if (d > r - 3.5) return dx + dy < 0 ? t.brassHi : t.brass
      return t.card
    })
    const ink = pal.ink
    const R = r - 4.6
    for (let h = 0; h < 12; h++) {
      const a = (h / 12) * Math.PI * 2
      const xx = Math.round(cx + Math.sin(a) * R - 0.5)
      const yy = Math.round(cy - Math.cos(a) * R - 0.5)
      p(xx, yy, 1, 1, h % 3 === 0 ? ink : t.cardLo)
    }
    // ten past ten
    const hand = (a: number, len: number): void => {
      for (let i = 1; i <= len; i++) p(Math.round(cx - 0.5 + Math.sin(a) * i), Math.round(cy - 0.5 - Math.cos(a) * i), 1, 1, ink)
    }
    hand((-60 * Math.PI) / 180, R - 2)
    hand((60 * Math.PI) / 180, R - 0.6)
    p(Math.round(cx - 1), Math.round(cy - 1), 2, 2, t.brassLo)
    return
  }
  // side table: a round top seen edge-on, a turned pedestal, splayed feet
  const { x, w } = b
  const floor = b.y + b.h
  const topY = b.y + 13
  p(x, topY, w, 1, t.woodHi)
  p(x, topY + 1, w, 1, t.woodTop)
  p(x, topY + 2, w, 1, t.wood)
  p(x + 1, topY + 3, w - 2, 1, t.woodDark)
  p(x + 3, topY + 4, w - 6, 1, t.woodDeep)
  const cx = x + Math.floor(w / 2)
  const colTop = topY + 5
  const colBot = floor - 4
  for (let yy = colTop; yy < colBot; yy++) {
    const f = (yy - colTop) / Math.max(1, colBot - colTop)
    const hw = f > 0.3 && f < 0.6 ? 4 : f > 0.2 && f < 0.7 ? 3 : 2
    p(cx - hw, yy, hw * 2, 1, t.wood)
    p(cx - hw, yy, 1, 1, t.woodTop)
    p(cx + hw - 1, yy, 1, 1, t.woodDark)
  }
  for (let i = 0; i < 4; i++) {
    p(cx - 3 - i * 3, colBot + i, 4, 1, t.wood)
    p(cx - 1 + i * 3, colBot + i, 4, 1, t.woodDark)
  }
  p(cx - 14, floor - 1, 4, 1, t.woodDeep)
  p(cx + 10, floor - 1, 4, 1, t.woodDeep)
  // two books lying on the right
  const bkx = x + w - 15
  p(bkx, topY - 3, 13, 3, t.k([48, 68, 108]))
  p(bkx, topY - 3, 13, 1, t.k([80, 100, 140]))
  p(bkx + 12, topY - 2, 1, 2, t.k([236, 226, 200]))
  p(bkx + 1, topY - 6, 11, 3, t.k([124, 54, 50]))
  p(bkx + 1, topY - 6, 11, 1, t.k([160, 84, 76]))
  p(bkx + 11, topY - 5, 1, 2, t.k([236, 226, 200]))
  p(bkx + 3, topY - 5, 5, 1, t.gold)
  p(bkx + 2, topY - 8, 9, 2, t.k([70, 104, 76]))
  p(bkx + 2, topY - 8, 9, 1, t.k([100, 136, 104]))
  // a teacup on its saucer
  const ux = x + 4
  p(ux - 1, topY - 1, 10, 1, t.card)
  p(ux, topY - 1, 8, 1, t.cardLo)
  p(ux + 1, topY - 6, 6, 5, t.card)
  p(ux + 1, topY - 6, 6, 1, t.k([96, 60, 40]))
  p(ux + 1, topY - 4, 6, 1, t.k([70, 100, 160]))
  p(ux + 6, topY - 6, 1, 5, t.cardLo)
  p(ux + 7, topY - 5, 2, 1, t.card)
  p(ux + 8, topY - 4, 1, 2, t.card)
  p(ux + 2, topY - 2, 4, 1, t.cardLo)
  // steam
  const steam = night ? 'rgba(255,240,220,0.55)' : 'rgba(255,255,255,0.6)'
  for (const [dx, dy] of [[3, -8], [4, -9], [3, -10], [5, -8], [6, -10], [5, -11]]) p(ux + dx, topY + dy, 1, 1, steam)
}

// ---------- The upper wall: mouldings, a frieze, ceiling and wall lights, charts ----------

/** Natural heights of the stretchable bands for the top of a room's wall (any width; patterns follow absolute x). */
export const BAND = { crownMoulding: 16, frieze: 18, pictureRail: 5 } as const

/** How far the pendant lamp's and the wall sconce's light spills outside their boxes (translucent dithered light
 *  over whatever is drawn first, like LAMP_SPILL). The pendant's pool falls below it. */
export const PENDANT_SPILL = { side: 24, above: 0, below: 50 } as const
export const SCONCE_SPILL = { side: 14, above: 8, below: 4 } as const

/** A brass chain hanging at x from y0 to y1: oval links seen face-on, alternating with links seen edge-on. */
export function chain(paint: Paint, pal: PixelPalette, x: number, y0: number, y1: number): void {
  const t = tones(pal)
  const cx = Math.round(x)
  const a = Math.round(y0)
  for (let y = a; y < Math.round(y1); y++) {
    const r = mod(y - a, 6)
    if (r === 0 || r === 3) paint(cx, y, 1, 1, t.brass)
    else if (r === 1 || r === 2) {
      paint(cx - 1, y, 1, 1, t.brassHi)
      paint(cx + 1, y, 1, 1, t.brassLo)
    } else paint(cx, y, 1, 1, r === 4 ? t.brassLo : t.brassHi)
  }
}

/** A deep crown moulding where the wall meets the ceiling: a flat fascia (it takes up extra height), a cove, a
 *  row of dentils, egg-and-dart, a bead, and a soft translucent shadow on the wall in its last two rows. */
export function crownMoulding(paint: Paint, pal: PixelPalette, b0: PropBox): void {
  const b = ib(b0)
  const p = clip(paint, b)
  const t = tones(pal)
  const { x, w } = b
  let y = b.y
  const row = (c: string, n = 1): void => {
    p(x, y, w, n, c)
    y += n
  }
  row(t.woodDeep)
  const fascia = Math.max(1, b.h - 15)
  p(x, y, w, fascia, t.wood)
  p(x, y + fascia - 1, w, 1, t.woodDark)
  y += fascia
  row(t.woodHi)
  row(t.woodTop)
  row(t.wood)
  row(t.woodDark)
  // dentils
  p(x, y, w, 3, t.woodDeep)
  for (let k = Math.floor(x / 5) - 1; k * 5 < x + w; k++) {
    p(k * 5, y, 3, 3, t.woodMid)
    p(k * 5, y, 3, 1, t.woodTop)
    p(k * 5 + 2, y + 1, 1, 2, t.woodDark)
  }
  y += 3
  // egg and dart
  p(x, y, w, 2, t.woodDeep)
  for (let k = Math.floor(x / 4) - 1; k * 4 < x + w; k++) {
    p(k * 4, y, 2, 1, t.woodTop)
    p(k * 4, y + 1, 2, 1, t.wood)
    p(k * 4 + 3, y, 1, 2, t.woodDark)
  }
  y += 2
  row(t.woodHi)
  row(t.woodDeep)
  // the shadow it casts on the wall
  p(x, y, w, 1, 'rgba(0,0,0,0.22)')
  for (let i = x; i < x + w; i++) if (mod(i, 2) === 0) p(i, y + 1, 1, 1, 'rgba(0,0,0,0.18)')
}

/** A stencilled frieze below the crown moulding: a gold vine with palmettes on a deep band between gilt lines.
 *  Its colours follow the room's wallpaper. */
export function frieze(paint: Paint, pal: PixelPalette, b0: PropBox, night: boolean): void {
  const b = ib(b0)
  const p = clip(paint, b)
  const t = tones(pal, night)
  const { x, y, w, h } = b
  // a deep oxblood band, a shade off the wallpaper
  const band = mix(parse(t.wp), t.dark ? [40, 16, 20] : [112, 40, 38], t.dark ? 0.45 : 0.62)
  p(x, y, w, h, hex(band))
  p(x, y, w, 1, t.goldLo)
  p(x, y + 1, w, 1, hex(mix(band, BLACK, 0.25)))
  p(x, y + h - 1, w, 1, t.goldLo)
  p(x, y + h - 2, w, 1, hex(mix(band, BLACK, 0.25)))
  const mid = y + Math.floor(h / 2)
  const amp = Math.max(1, Math.floor((h - 10) / 2))
  const vine = (xx: number): number => mid + Math.round(amp * Math.sin((2 * Math.PI * xx) / 24))
  runs(p, x, y + 2, w, h - 4, (xx, yy) => {
    const v = vine(xx)
    if (yy === v) return t.goldLo
    // little leaves off the vine
    const u = mod(xx, 6)
    if (u === 3 && (yy === v - 1 || yy === v + 1) && mod(Math.floor(xx / 6), 2) === (yy < v ? 0 : 1)) return t.gold
    return null
  })
  // palmettes: upright over each trough, hanging under each crest
  const PALM = ['..X..', 'X.X.X', '.XXX.', '..X..']
  for (let k = Math.floor(x / 24) - 1; k * 24 < x + w + 24; k++) {
    for (const [ox, up] of [[18, true], [6, false]] as [number, boolean][]) {
      const cxp = k * 24 + ox
      const vy = vine(cxp)
      PALM.forEach((r, i) => {
        for (let j = 0; j < 5; j++) {
          if (r[j] !== 'X') continue
          const yy = up ? vy - 4 + i : vy + 4 - i
          p(cxp - 2 + j, yy, 1, 1, i === 0 ? t.goldHi : t.gold)
        }
      })
    }
  }
}

/** A plain wooden picture rail, any width; paintings and charts hang from it. */
export function pictureRail(paint: Paint, pal: PixelPalette, b0: PropBox): void {
  const b = ib(b0)
  const p = clip(paint, b)
  const t = tones(pal)
  p(b.x, b.y, b.w, 1, t.woodHi)
  p(b.x, b.y + 1, b.w, 1, t.woodTop)
  p(b.x, b.y + 2, b.w, Math.max(1, b.h - 4), t.wood)
  p(b.x, b.y + b.h - 2, b.w, 1, t.woodDark)
  p(b.x, b.y + b.h - 1, b.w, 1, 'rgba(0,0,0,0.2)')
}

/** A library pendant: a brass ceiling rose, a chain from the box's top (the ceiling) and a green enamel dome
 *  shade at the bottom, lit from inside. Its warm pool falls PENDANT_SPILL beyond the box; strong at night and in a
 *  dark theme. The box's height sets the chain's length. */
export function pendantLamp(paint: Paint, pal: PixelPalette, b0: PropBox, night: boolean): void {
  const b = ib(b0)
  const t = tones(pal, night)
  const p = paint
  const cx = b.x + Math.floor(b.w / 2)
  const shadeH = 11
  const sy = b.y + b.h - shadeH - 1
  const foot = b.y + b.h
  if (t.lit) {
    glow(p, cx, foot + 16, PENDANT_SPILL.side + b.w / 2, 34, 1, t.light)
    glow(p, cx, foot + 4, 16, 14, 1, t.lightCore)
  } else glow(p, cx, foot + 6, 18, 14, 1, t.light)
  // ceiling rose and chain
  p(cx - 4, b.y, 8, 1, t.brassLo)
  p(cx - 3, b.y + 1, 6, 1, t.brass)
  p(cx - 3, b.y + 1, 2, 1, t.brassHi)
  p(cx - 1, b.y + 2, 2, 1, t.brassLo)
  chain(paint, pal, cx, b.y + 3, sy - 3)
  p(cx - 1, sy - 3, 2, 1, t.brassLo)
  p(cx - 2, sy - 2, 4, 2, t.brass)
  p(cx - 2, sy - 2, 1, 2, t.brassHi)
  // the dome
  const half = Math.floor(b.w / 2)
  const green = t.k([44, 104, 76])
  const greenHi = t.k([80, 150, 108])
  const greenLo = t.k([28, 70, 52])
  for (let i = 0; i < shadeH; i++) {
    const f = i / (shadeH - 1)
    const hw = Math.round(3 + (half - 3) * (1 - (1 - f) * (1 - f)))
    const yy = sy + i
    p(cx - hw, yy, hw * 2, 1, green)
    p(cx - hw, yy, Math.max(1, Math.round(hw * 0.5)), 1, greenHi)
    p(cx + hw - Math.max(1, Math.round(hw * 0.4)), yy, Math.max(1, Math.round(hw * 0.4)), 1, greenLo)
    if (i > 1 && i < shadeH - 2) p(cx - hw + Math.max(1, Math.round(hw * 0.3)), yy, 1, 1, t.k([170, 220, 186]))
  }
  p(cx - half, foot - 2, half * 2, 1, t.brass)
  p(cx - half, foot - 2, 3, 1, t.brassHi)
  // the lit opening underneath
  p(cx - half + 2, foot - 1, half * 2 - 4, 1, t.lit ? t.flameCore : t.shadeHi)
  p(cx - 2, foot - 1, 4, 1, t.lit ? '#ffffff' : t.flameCore)
}

/** A room-scale wall sconce: a brass oval backplate, a curling arm, a small pleated shade lit from below. Its light
 *  spills SCONCE_SPILL beyond the box; strong at night and in a dark theme. */
export function wallSconce(paint: Paint, pal: PixelPalette, b0: PropBox, night: boolean): void {
  const b = ib(b0)
  const t = tones(pal, night)
  const p = paint
  const cx = b.x + Math.floor(b.w / 2)
  const sh = 9
  const shadeTop = b.y + 1
  const lc = shadeTop + sh + 1
  if (t.lit) {
    glow(p, cx, lc, SCONCE_SPILL.side + b.w / 2, 20, 1, t.light)
    glow(p, cx, lc, 10, 9, 1, t.lightCore)
  } else glow(p, cx, lc, 10, 9, 1, t.light)
  // shade
  const top = Math.max(2, Math.floor(b.w / 2) - 5)
  const bot = Math.floor(b.w / 2)
  for (let i = 0; i < sh; i++) {
    const hw = top + Math.round(((bot - top) * i) / (sh - 1))
    for (let xx = cx - hw; xx < cx + hw; xx++) {
      const k = xx - (cx - hw)
      const c = k === 0 || xx === cx + hw - 1 || mod(xx - cx, 3) === 0 ? t.shadeLo : k <= 1 ? t.shadeHi : t.shade
      p(xx, shadeTop + i, 1, 1, c)
    }
  }
  p(cx - top, shadeTop - 1, top * 2, 1, t.brassLo)
  p(cx - bot, shadeTop + sh - 1, bot * 2, 1, t.gold)
  p(cx - bot + 2, shadeTop + sh, bot * 2 - 4, 1, t.lit ? t.flameCore : t.shadeLo)
  // a short arm down to an oval brass backplate on the wall
  const ay = shadeTop + sh + 1
  p(cx - 1, ay, 2, 1, t.brassLo)
  for (let i = 1; i < 4; i++) {
    p(cx - 1, ay + i, 1, 1, t.brassHi)
    p(cx, ay + i, 1, 1, t.brassLo)
  }
  const py = ay + 4
  const widths = [2, 4, 6, 6, 6, 6, 6, 4, 2]
  widths.forEach((ww, i) => {
    if (py + i >= b.y + b.h) return
    const l = cx - ww / 2
    p(l, py + i, ww, 1, t.brass)
    p(l, py + i, 1, 1, t.brassHi)
    p(l + ww - 1, py + i, 1, 1, t.brassLo)
  })
  p(cx - 1, py + 4, 2, 1, t.brassLo)
  p(cx - 1, py + 3, 1, 1, t.brassHi)
}

/** A framed scientific chart under a hook and wire: 0, a periodic table; 1, a star chart (variant % 2). */
export function chart(paint: Paint, pal: PixelPalette, b0: PropBox, variant: number): void {
  const b = ib(b0)
  const t = tones(pal)
  const p = clip(paint, b)
  const { x, w } = b
  const fy = b.y + 4
  const fh = b.h - 4
  const mx = x + Math.floor(w / 2)
  p(mx - 1, b.y, 2, 1, t.brassLo)
  for (let i = 0; i < 4; i++) {
    p(mx - 2 - i * 3, b.y + 1 + i, 3, 1, t.woodDeep)
    p(mx + i * 3, b.y + 1 + i, 3, 1, t.woodDeep)
  }
  // a slim dark frame and a cream mat
  p(x, fy, w, fh, t.woodDeep)
  p(x + 1, fy + 1, w - 2, fh - 2, t.woodDark)
  p(x + 1, fy + 1, w - 2, 1, t.woodTop)
  p(x + 2, fy + 2, w - 4, fh - 4, t.card)
  const c = { x: x + 4, y: fy + 4, w: w - 8, h: fh - 8 }
  if (mod(Math.round(variant), 2) === 0) periodicTable(clip(p, c), t, c, pal.ink)
  else starChart(clip(p, c), t, c)
  p(x + 2, fy + 2, w - 4, 1, 'rgba(0,0,0,0.12)')
}

function periodicTable(p: Paint, t: Tones, c: PropBox, ink: string): void {
  const k = t.k
  p(c.x, c.y, c.w, c.h, t.card)
  // a title: a row of short dark strokes
  const tw = 22
  for (let i = 0; i < tw; i += 3) p(c.x + Math.floor((c.w - tw) / 2) + i, c.y + 1, 2, 1, ink)
  const pitch = 3
  const gx = c.x + Math.floor((c.w - 18 * pitch) / 2)
  const gy = c.y + 4
  const colour = (col: number, row: number): RGB => {
    if (row === 1 && col === 1) return [196, 196, 196]
    if (col === 1) return [214, 108, 96]
    if (col === 2) return [228, 162, 96]
    if (col <= 12) return [226, 202, 126]
    if (col === 17) return [104, 176, 186]
    if (col === 18) return [148, 138, 200]
    return col - 12 > row - 1 ? [128, 186, 214] : [148, 196, 128]
  }
  for (let row = 1; row <= 7; row++)
    for (let col = 1; col <= 18; col++) {
      const there = row === 1 ? col === 1 || col === 18 : row <= 3 ? col <= 2 || col >= 13 : true
      if (!there) continue
      p(gx + (col - 1) * pitch, gy + (row - 1) * pitch, 2, 2, k(colour(col, row)))
    }
  // lanthanides and actinides
  for (let r = 0; r < 2; r++)
    for (let i = 0; i < 15; i++) p(gx + (i + 3) * pitch - 1, gy + 7 * pitch + 1 + r * pitch, 2, 2, k(r ? [204, 130, 160] : [228, 158, 186]))
}

function starChart(p: Paint, t: Tones, c: PropBox): void {
  const k = t.k
  p(c.x, c.y, c.w, c.h, k([24, 30, 62]))
  const cx = c.x + c.w / 2
  const cy = c.y + c.h / 2
  const R = Math.min(c.w, c.h) / 2 - 1
  // the planisphere: rings, hour lines, the ecliptic
  runs(p, c.x, c.y, c.w, c.h, (xx, yy) => {
    const dx = xx + 0.5 - cx
    const dy = yy + 0.5 - cy
    const d = Math.sqrt(dx * dx + dy * dy)
    if (Math.abs(d - R) < 0.6) return k([200, 160, 80])
    if (Math.abs(d - R * 0.55) < 0.5 && mod(xx + yy, 2) === 0) return k([70, 84, 140])
    if (d < R && (Math.abs(dx) < 0.5 || Math.abs(dy) < 0.5) && mod(xx + yy, 2) === 0) return k([58, 70, 122])
    return null
  })
  const star = (sx: number, sy: number, big = false): void => {
    p(c.x + sx, c.y + sy, 1, 1, k([246, 236, 200]))
    if (big) {
      p(c.x + sx - 1, c.y + sy, 3, 1, k([246, 236, 200]))
      p(c.x + sx, c.y + sy - 1, 1, 3, k([246, 236, 200]))
    }
  }
  const line = (a: [number, number], z: [number, number]): void => {
    const n = Math.max(Math.abs(z[0] - a[0]), Math.abs(z[1] - a[1]))
    for (let i = 1; i < n; i++) if (i % 2 === 0) p(c.x + Math.round(a[0] + ((z[0] - a[0]) * i) / n), c.y + Math.round(a[1] + ((z[1] - a[1]) * i) / n), 1, 1, k([150, 130, 90]))
  }
  // a dipper and a hunter
  const dip: [number, number][] = [[6, 8], [10, 7], [14, 8], [17, 10], [18, 14], [23, 14], [23, 10]]
  for (let i = 0; i + 1 < dip.length; i++) line(dip[i], dip[i + 1])
  line(dip[6], dip[3])
  dip.forEach(([sx, sy], i) => star(sx, sy, i === 3))
  const ori: [number, number][] = [[36, 20], [44, 19], [38, 25], [40, 25], [42, 25], [35, 31], [45, 30]]
  line(ori[0], ori[2])
  line(ori[1], ori[4])
  line(ori[2], ori[5])
  line(ori[4], ori[6])
  ori.forEach(([sx, sy], i) => star(sx, sy, i === 0 || i === 6))
  for (let i = 0; i < 26; i++) {
    const sx = Math.floor(hash(i, 5) * c.w)
    const sy = Math.floor(hash(i, 9) * c.h)
    p(c.x + sx, c.y + sy, 1, 1, k([150, 156, 196]))
  }
}
