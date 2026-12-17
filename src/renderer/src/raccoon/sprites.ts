// The raccoon librarian, about one shelf tall (48 art px from ear tips to toes, the tail extra).
//
// It is built from layered parts rather than one grid per pose, so a new pose is a line of numbers:
//   - hand-drawn grids, as left halves that are mirrored: the face, the back of the head, the
//     cardigan front and back; the ears as small grids with a few positions (up, flick, droop)
//   - drawn parts posed by points: arms (shoulder, elbow, paw), legs (hip, foot), the banded tail (a
//     curve), the glasses, eyes and mouth (an expression is a set of eyes, gaze, mouth, ears, blush)
// Each part is outlined on its own and laid over the ones behind. Poses face right, with the feet's
// centre at (0, 0) and y up negative; facing left mirrors the finished figure.
import { Grid, OUT, Raster, curve, sym } from './rig'

export type { Grid }

/** Fixed pixel-art tones (the raccoon doesn't follow the theme; the shelf's palette is for props). */
export const K = {
  o: OUT,
  m: '#2c2335', // mask
  n: '#120c14', // nose
  G: '#4f4858', // dark fur
  g: '#8f8898', // fur
  s: '#c9c4cf', // light fur
  w: '#f6f0e8', // white fur
  p: '#e48aa2', // inner ear
  r: '#f0909c', // blush
  f: '#f2b43a', // glasses frames
  F: '#b47a1e', // frame shade
  e: '#e8f4ff', // lens
  E: '#bcd4ea', // lens shade
  h: '#ffffff', // shine
  c: '#cc4a3c', // cardigan
  C: '#e3705f', // cardigan light
  d: '#93303a', // cardigan shade
  D: '#6a1f2a', // cardigan deep
  b: '#f7d46c', // buttons
  y: '#f6c63c', // keys
  Y: '#a5781c', // key shade
  k: '#2e2834', // paws and soles
  P: '#c98290' // paw pads
} as const

// ---------- Head: 26 x 24, ears on top ----------

export const HEAD_W = 26
export const HEAD_H = 24

/** The face, left half (13 wide); mirrored to 26. Drawn at head row 5, under the ears' tips. */
const FACE = sym([
  '........ggggG',
  '......ggggggG',
  '....ggggggggG',
  '...gwwwwwgggG',
  '..ggwwwwwwggG',
  '.gmmmmmmmmmgG',
  '.mmmmmmmmmmmg',
  'gmmmmmmmmmmmg',
  'gmmmmmmmmmmmg',
  'gmmmmmmmmmmmg',
  'smmmmmmmmmwww',
  'ssmmmmmmmwwww',
  'wsmmmmmwwwwnn',
  'wwsmmmwwwwwnn',
  'wwwsswwwwwwwn',
  '.wwwwwwwwwwww',
  '..swwwwwwwwww',
  '....sswwwwwww',
  '.......wwwwww'
])

/** The back of the head, for looking down an aisle. */
const NAPE = sym([
  '........ggggG',
  '......ggggggG',
  '....ggggggggG',
  '...gggggggggG',
  '..ggggggggggG',
  '.gggggggggggG',
  '.ggggggggggGG',
  'gggggggggggGG',
  'FffgggggggGGG',
  'gggggggggggGG',
  'sgggggggggggG',
  'wsggggggggggG',
  'wwsgggggggggg',
  'wwwsggggggggg',
  '.wwssgggggggg',
  '..wwssggggggg',
  '...wwsssggggg',
  '.....wsssgggg',
  '.......ssssss'
])

/** Ears (7 x 8), left ear; the right is the mirror. */
const EARS: Record<string, Grid> = {
  up: ['.ss....', '.sGs...', 'sGpGs..', 'sGppGs.', 'sGppGgs', 'sGpppGg', 'gGppGgg', '.gGGggg'],
  flick: ['.......', 'ss.....', 'sGss...', 'sGppGs.', '.sGppGs', '.sGppGg', '.gGppgg', '..gGggg'],
  droop: ['.......', '.......', 'sss....', 'sGGss..', 'sGppGss', '.sGppGg', '.gGpGgg', '..gGggg'],
  rear: ['.ss....', '.sGs...', 'sGGGs..', 'sGGGGs.', 'sGGGGgs', 'sGGGGGg', 'gGGGGgg', '.gGGggg']
}

/** An expression: the eyes behind the glasses, where they look, the mouth, the ears. */
export interface Face {
  eyes: 'open' | 'blink' | 'shut' | 'sleep' | 'squint' | 'wide' | 'dizzy' | 'half'
  gaze?: [number, number]
  mouth?: 'rest' | 'open' | 'smile' | 'o' | 'flat' | 'none'
  ears?: 'up' | 'flick' | 'droop' | 'flickBoth'
  blush?: boolean
  lit?: boolean // lit from below by a flashlight
  rear?: boolean // the back of the head
}

export const HEADS: Record<string, Face> = {
  front: { eyes: 'open' },
  blink: { eyes: 'blink' },
  side: { eyes: 'open', gaze: [1, 0] }, // toward the way it faces
  back: { eyes: 'open', gaze: [-1, 0] }, // over its shoulder
  up: { eyes: 'open', gaze: [0, -1] },
  read: { eyes: 'half', gaze: [0, 1] },
  shut: { eyes: 'shut', mouth: 'smile', blush: true }, // content
  happy: { eyes: 'shut', mouth: 'open', blush: true },
  sleep: { eyes: 'sleep', ears: 'droop' },
  squint: { eyes: 'squint', mouth: 'flat', ears: 'flick' },
  ahh: { eyes: 'squint', mouth: 'open', ears: 'flickBoth' }, // about to sneeze
  sniff: { eyes: 'half', gaze: [0, -1], mouth: 'o' },
  twitch: { eyes: 'open', ears: 'flick' },
  wide: { eyes: 'wide', mouth: 'o' },
  dizzy: { eyes: 'dizzy', mouth: 'flat', ears: 'droop' },
  spooky: { eyes: 'open', mouth: 'open', lit: true },
  rear: { eyes: 'open', rear: true }
}

// Eye shapes (4 x 3), painted in the lens around its centre; '<' is mirrored for the other eye.
const EYE: Record<string, Grid> = {
  blink: ['....', 'oooo', '....'],
  shut: ['.oo.', 'o..o', '....'],
  sleep: ['....', 'o..o', '.oo.'],
  squint: ['oo..', '..oo', 'oo..'],
  dizzy: ['ooo.', 'o.oo', '.oo.'],
  half: ['oooo', '.oo.', '.oo.']
}

const MOUTH: Record<string, Grid> = {
  rest: ['..oo..', '.o..o.'],
  smile: ['.o..o.', '..oo..'],
  open: ['..oo..', '.oppo.', '..oo..'],
  o: ['..oo..', '..pp..'],
  flat: ['......', '.oooo.']
}

/** The head with its features, as its own outlined raster (26 x 24). */
export function headRaster(name: string): Raster {
  const F = HEADS[name] ?? HEADS.front
  const r = new Raster(HEAD_W, HEAD_H)
  if (F.rear) {
    const ears = new Raster(HEAD_W, HEAD_H)
    ears.grid(EARS.rear, 1, 0, K)
    ears.grid(EARS.rear, HEAD_W - 8, 0, K, true)
    r.over(ears.outlined())
    const face = new Raster(HEAD_W, HEAD_H)
    face.grid(NAPE, 0, 5, K)
    r.over(face.outlined())
    return r
  }
  const ears = new Raster(HEAD_W, HEAD_H)
  const back = F.ears === 'flick' || F.ears === 'flickBoth' ? EARS.flick : F.ears === 'droop' ? EARS.droop : EARS.up
  const front = F.ears === 'flickBoth' ? EARS.flick : F.ears === 'droop' ? EARS.droop : EARS.up
  ears.grid(back, 1, 0, K)
  ears.grid(front, HEAD_W - 8, 0, K, true)
  r.over(ears.outlined())
  const face = new Raster(HEAD_W, HEAD_H)
  face.grid(FACE, 0, 5, K)
  r.over(face.outlined())

  // the glasses: gold rings, a bridge, pale lenses with a glint
  const [gx, gy] = F.gaze ?? [0, 0]
  for (const cx of [7, 18]) {
    const cy = 13
    r.disc(cx, cy, 4.2, K.f)
    r.disc(cx, cy, 3.1, K.e)
    r.set(cx + 2, cy + 2, K.E)
    r.set(cx + 1, cy + 3, K.E)
    r.set(cx + 3, cy + 1, K.E)
    r.set(cx - 1, cy + 4, K.F)
    r.set(cx, cy + 4, K.F)
    r.set(cx + 1, cy + 4, K.F)
    const flip = cx > 13
    if (F.eyes === 'open' || F.eyes === 'wide') {
      const big = F.eyes === 'open'
      const px = cx - 1 + gx
      const py = cy - (big ? 1 : 0) + gy
      r.rect(px, py, 2, big ? 3 : 2, OUT)
      if (big) r.set(px, py, K.h)
    } else {
      const g = EYE[F.eyes]
      const rows = F.eyes === 'squint' && flip ? g.map((s) => [...s].reverse().join('')) : g
      const oy = F.eyes === 'half' ? cy - 1 + Math.max(0, gy) : cy - 1
      rows.forEach((row, j) => {
        for (let i = 0; i < 4; i++) if (row[i] === 'o') r.set(cx - 2 + i, oy + j, OUT)
      })
    }
    r.set(cx - 2, cy - 2, K.h)
  }
  r.set(12, 13, K.f)
  r.set(13, 13, K.f)
  r.set(12, 12, K.F)
  r.set(13, 12, K.F)
  // the nose's shine
  r.set(12, 17, K.G)
  const m = MOUTH[F.mouth ?? 'rest']
  if (m) r.grid(m, 10, 20, { o: OUT, p: K.p })
  if (F.blush) {
    r.rect(2, 19, 2, 1, K.r)
    r.rect(22, 19, 2, 1, K.r)
  }
  if (F.lit) {
    // lit from below: the muzzle glows, the brow falls into shadow
    r.recolor({ [K.w]: '#ffe9a6', [K.s]: '#e0b860', [K.g]: '#8f7c5c' }, 12)
    r.recolor({ [K.w]: '#8f8898', [K.g]: '#5b5463', [K.s]: '#6f6878', [K.p]: '#7a4a5a' }, 0, 11)
  }
  return r
}

// ---------- The cardigan: 22 x 16, front and back ----------

const CARDIGAN = sym([
  '...dwwwCcCw',
  '..ddcwwCcCw',
  '.ddcccwCcCb',
  '.dcccccCcCC',
  '.dccccccccC',
  '.dccccccccb',
  'dcccccccccC',
  'dcccccccccC',
  'dcccccccccC',
  'dcCCCCcccCb',
  'dcddddccccC',
  'dcccccccccC',
  'dcccccccccC',
  'dDDDDDDDDDD',
  'dDdDdDdDdDd',
  '.DDDDDDDDDD'
])

const CARDIGAN_BACK = sym([
  '...dwwwwwww',
  '..ddccccccc',
  '.ddcccccccc',
  '.dcccccccCC',
  '.dccccccccd',
  '.dccccccccd',
  'dcccccccccd',
  'dcccccccccd',
  'dcccccccccd',
  'dcccccccccd',
  'dcccccccccd',
  'dcccccccccd',
  'dcccccccccd',
  'dDDDDDDDDDD',
  'dDdDdDdDdDd',
  '.DDDDDDDDDD'
])

// ---------- Tails: a banded curve from the hip ----------

/** Control and tip points relative to the tail's base, facing right (so the tail goes left). */
export const TAILS: Record<string, { c: [number, number]; t: [number, number] }> = {
  up: { c: [-16, 2], t: [-14, -20] },
  sway: { c: [-17, 0], t: [-19, -18] },
  sway2: { c: [-14, 2], t: [-10, -21] },
  low: { c: [-12, 8], t: [-26, 9] },
  out: { c: [-14, -1], t: [-27, -5] },
  curl: { c: [-17, 6], t: [-4, 6] }, // round its feet when sitting
  wag: { c: [-15, -4], t: [-8, -22] },
  rear: { c: [10, -2], t: [15, -19] }, // seen from behind: out and up beside it
  rear2: { c: [11, 0], t: [18, -15] }
}

const RING = '#3a3142'

function tailRaster(name: string, base: [number, number], R: Raster, box: (x: number, y: number) => [number, number]): Raster {
  const T = TAILS[name] ?? TAILS.up
  const t = new Raster(R.w, R.h)
  const [bx, by] = box(base[0], base[1])
  const pts = curve([bx, by], [bx + T.c[0], by + T.c[1]], [bx + T.t[0], by + T.t[1]])
  const n = pts.length
  let len = 0
  for (let i = 0; i < n; i++) {
    if (i) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
    const u = i / (n - 1)
    // bushy in the middle, a round tip
    const rad = u < 0.15 ? 3.2 + u * 6 : u > 0.85 ? 4 - (u - 0.85) * 12 : 4.1
    // rings: wide grey, narrow dark, a dark tip
    const band = (len + 2) % 8 > 5
    const tip = u > 0.88
    t.disc(pts[i][0], pts[i][1], rad, tip || band ? RING : K.g)
  }
  // a little light along the top edge
  for (let i = 0; i < n; i += 1) {
    const [x, y] = pts[i]
    const c = t.get(Math.round(x), Math.round(y - 3))
    if (c === K.g) t.set(x, y - 3, K.s)
  }
  return t.outlined()
}

// ---------- Poses ----------

type Pt = [number, number]
export interface Arm {
  p: Pt // the paw
  e?: Pt // the elbow (straight from the shoulder if left out)
  paw?: 'open' | 'thumb'
}
export interface Legs {
  kind?: 'feet' | 'sit' | 'crouch' | 'none'
  /** Each foot's x and how far it's lifted. */
  feet?: [Pt, Pt]
}
export interface Pose {
  view?: 'front' | 'rear' | 'loaf' | 'ball' | 'sprawl'
  dy?: number // torso and head drop (sitting, crouching)
  dx?: number // lean
  head?: Pt // extra head offset
  legs?: Legs
  b?: Arm | null // the back arm (left, facing right)
  f?: Arm | null // the front arm
  angle?: number // ball: how far it has rolled (quarter turns)
}

const SB: Pt = [-8, -24] // shoulders
const SF: Pt = [8, -24]
const REST_B: Arm = { p: [-12, -13] }
const REST_F: Arm = { p: [12, -13] }
const STAND: Legs = { feet: [[-5, 0], [5, 0]] }

export const POSES: Record<string, Pose> = {
  stand: { legs: STAND, b: REST_B, f: REST_F },
  walk1: { legs: { feet: [[-8, 0], [7, 2]] }, b: { p: [-9, -12] }, f: { p: [13, -15] } },
  walk2: { legs: { feet: [[-4, 1], [4, 0]] }, b: REST_B, f: REST_F },
  walk3: { legs: { feet: [[-7, 2], [8, 0]] }, b: { p: [-13, -15] }, f: { p: [9, -12] } },
  carry: { legs: STAND, b: { e: [-13, -15], p: [-9, -18] }, f: { e: [13, -15], p: [9, -18] } },
  sit: { dy: 7, legs: { kind: 'sit' }, b: { p: [-14, -12] }, f: { p: [14, -12] } },
  sitHold: { dy: 7, legs: { kind: 'sit' }, b: { e: [-13, -9], p: [-11, -13] }, f: { e: [13, -9], p: [11, -13] } },
  sitWave: { dy: 7, legs: { kind: 'sit' }, b: { p: [-14, -12] }, f: { e: [14, -22], p: [14, -34], paw: 'open' } },
  climb1: { legs: { feet: [[-5, 0], [5, 7]] }, b: { e: [-13, -33], p: [-7, -44] }, f: { e: [13, -29], p: [8, -37] } },
  climb2: { legs: { feet: [[-5, 7], [5, 0]] }, b: { e: [-13, -29], p: [-8, -37] }, f: { e: [13, -33], p: [7, -44] } },
  armsUp: { legs: STAND, b: { e: [-14, -36], p: [-8, -49] }, f: { e: [14, -36], p: [8, -49] } },
  reach: { legs: STAND, b: REST_B, f: { e: [16, -33], p: [13, -45] } },
  thumbs: { legs: STAND, b: REST_B, f: { e: [17, -18], p: [15, -29], paw: 'thumb' } },
  front: { legs: STAND, b: REST_B, f: { e: [15, -21], p: [21, -21] } },
  push: { dx: 2, legs: { feet: [[-11, 0], [4, 0]] }, b: { e: [6, -17], p: [17, -18] }, f: { e: [15, -21], p: [21, -22] } },
  shrug: { head: [-1, 1], legs: STAND, b: { e: [-15, -16], p: [-19, -24], paw: 'open' }, f: { e: [15, -16], p: [19, -24], paw: 'open' } },
  wrist1: { legs: STAND, b: { e: [-10, -15], p: [5, -17] }, f: { e: [14, -17], p: [8, -22] } },
  wrist2: { legs: STAND, b: { e: [-10, -15], p: [5, -17] }, f: { e: [14, -16], p: [7, -19] } },
  crouch: { dy: 10, legs: { kind: 'crouch' }, b: { e: [-12, -12], p: [-7, -6] }, f: { e: [14, -10], p: [15, -4] } },
  ride: { legs: { feet: [[-2, 0], [3, 0]] }, b: { e: [-12, -32], p: [-6, -41] }, f: { e: [15, -28], p: [22, -35], paw: 'open' } },
  wave1: { legs: STAND, b: REST_B, f: { e: [16, -28], p: [15, -42], paw: 'open' } },
  wave2: { legs: STAND, b: REST_B, f: { e: [16, -28], p: [20, -40], paw: 'open' } },
  sweep1: { legs: STAND, b: { e: [-9, -16], p: [1, -21] }, f: { e: [12, -12], p: [8, -13] } },
  sweep2: { dx: 1, legs: { feet: [[-6, 0], [6, 0]] }, b: { e: [-10, -15], p: [-3, -20] }, f: { e: [10, -11], p: [4, -12] } },
  point: { legs: STAND, b: REST_B, f: { e: [15, -26], p: [21, -31] } },
  toss: { legs: { feet: [[-6, 0], [6, 1]] }, b: REST_B, f: { e: [15, -33], p: [19, -43], paw: 'open' } },
  hold2: { legs: STAND, b: { e: [-15, -30], p: [-13, -42] }, f: { e: [15, -30], p: [13, -42] } }, // a book up in each paw
  rear: { view: 'rear', legs: STAND, b: REST_B, f: REST_F },
  rearPeer: { view: 'rear', legs: STAND, b: REST_B, f: { e: [13, -31], p: [5, -40] } },
  rearLean: { view: 'rear', dx: 2, head: [2, 1], legs: { feet: [[-4, 0], [6, 0]] }, b: REST_B, f: { e: [13, -31], p: [5, -40] } },
  sleep: { view: 'loaf' },
  sprawl1: { view: 'sprawl' },
  sprawl2: { view: 'sprawl', dx: 1 },
  roll1: { view: 'ball', angle: 0 },
  roll2: { view: 'ball', angle: 1 },
  roll3: { view: 'ball', angle: 2 },
  roll4: { view: 'ball', angle: 3 }
}

// ---------- Composition ----------

/** The figure's box: feet centre at (CX, BOX_H). */
export const BOX_W = 80
export const BOX_H = 80
export const CX = 40
/** Standing height, ears to toes. */
export const HEIGHT = 48

export interface Figure {
  w: number
  h: number
  /** colour per pixel, row-major; null is transparent */
  px: (string | null)[]
  /** the paws again, drawn over whatever they hold */
  over: (string | null)[]
  /** paw centres in figure pixels: '1' back paw, '2' front paw */
  anchors: Record<string, [number, number]>
}

const box = (x: number, y: number): [number, number] => [CX + x, BOX_H + y]

function pawRaster(R: Raster, at: Pt, kind: Arm['paw'], facing: 1 | -1): Raster {
  const p = new Raster(R.w, R.h)
  const [x, y] = box(at[0], at[1])
  p.disc(x, y, 2.6, K.k)
  p.set(x - 1, y - 1, K.G)
  if (kind === 'open') {
    // spread fingers
    p.set(x - 2, y - 3, K.k)
    p.set(x, y - 4, K.k)
    p.set(x + 2, y - 3, K.k)
  }
  if (kind === 'thumb') {
    p.rect(x - (facing === 1 ? 1 : 0), y - 6, 2, 4, K.k)
    p.set(x - (facing === 1 ? 1 : 0), y - 6, K.G)
  }
  return p.outlined()
}

function armRaster(R: Raster, sh: Pt, a: Arm, back: boolean): Raster {
  const r = new Raster(R.w, R.h)
  const [sx, sy] = box(sh[0], sh[1])
  const [px, py] = box(a.p[0], a.p[1])
  const [ex, ey] = a.e ? box(a.e[0], a.e[1]) : [(sx + px) / 2, (sy + py) / 2]
  const main = back ? K.d : K.c
  r.stroke(sx, sy, ex, ey, 2.2, main)
  r.stroke(ex, ey, px, py, 2.1, main)
  // a lighter cuff near the paw
  const u = 0.75
  r.disc(ex + (px - ex) * u, ey + (py - ey) * u, 2, back ? K.c : K.C)
  return r.outlined()
}

function legsRaster(R: Raster, L: Legs, dy: number): { behind: Raster; front: Raster } {
  const behind = new Raster(R.w, R.h)
  const front = new Raster(R.w, R.h)
  const kind = L.kind ?? 'feet'
  if (kind === 'sit') {
    // sitting: haunches out at the sides, soles toward you under the cardigan
    for (const fx of [-12, 12]) {
      const [x, y] = box(fx, -10)
      behind.ellipse(x - 5, y, 10, 10, K.G)
      behind.ellipse(x - 3, y + 2, 5, 4, K.g)
    }
    for (const fx of [-6, 6]) {
      const [x, y] = box(fx, -6)
      front.ellipse(x - 4, y, 8, 6, K.k)
      front.set(x - 2, y + 1, K.P)
      front.set(x, y + 1, K.P)
      front.set(x + 2, y + 1, K.P)
      front.rect(x - 1, y + 3, 3, 2, K.P)
    }
    return { behind: behind.outlined(), front: front.outlined() }
  }
  if (kind === 'crouch') {
    // knees out, feet planted wide
    for (const fx of [-11, 11]) {
      const [x, y] = box(fx, -5)
      behind.ellipse(x - 6, y - 6, 12, 9, K.G)
      behind.ellipse(x - 5 + Math.sign(fx) * 2, y + 1, 10, 4, K.k)
    }
    return { behind: behind.outlined(), front }
  }
  if (kind === 'none') return { behind, front }
  const feet = L.feet ?? STAND.feet!
  const hips: Pt[] = [[-5, -11 + dy], [4, -11 + dy]]
  feet.forEach(([fx, lift], i) => {
    const leg = new Raster(R.w, R.h)
    const [hx, hy] = box(hips[i][0], hips[i][1])
    const [x, y] = box(fx, -2 - lift)
    leg.stroke(hx, hy, x, y - 1, 2.3, K.G)
    leg.ellipse(x - 3, y - 2, 8, 4, K.k)
    leg.set(x - 1, y - 2, K.G)
    behind.over(leg.outlined())
  })
  return { behind, front }
}

function keysRaster(R: Raster, x0: number, y0: number, jingle: boolean): Raster {
  const r = new Raster(R.w, R.h)
  const [x, y] = box(x0, y0)
  // a ring with three keys
  r.set(x, y, K.y)
  r.set(x + 1, y, K.y)
  r.set(x - 1, y + 1, K.y)
  r.set(x + 2, y + 1, K.y)
  r.set(x, y + 2, K.Y)
  r.set(x + 1, y + 2, K.Y)
  const o = jingle ? 1 : 0
  r.rect(x - 1 - o, y + 3, 1, 4, K.y)
  r.set(x - 2 - o, y + 6, K.Y)
  r.rect(x + 1, y + 3, 1, 5, K.y)
  r.set(x + 2, y + 6, K.Y)
  r.set(x + 2, y + 7, K.Y)
  r.rect(x + 3 + o, y + 2, 1, 3, K.Y)
  return r.outlined()
}

function torsoRaster(R: Raster, rear: boolean, dx: number, dy: number): Raster {
  const r = new Raster(R.w, R.h)
  const [x, y] = box(-11 + dx, -27 + dy)
  r.grid(rear ? CARDIGAN_BACK : CARDIGAN, x, y, K)
  return r.outlined()
}

function headAt(R: Raster, name: string, x: number, y: number): void {
  const h = headRaster(name)
  const [bx, by] = box(x, y)
  R.over(h, bx, by)
}

/** Asleep on its front: a cardigan loaf, chin on its paws, tail left for the ledge. */
function loaf(R: Raster, head: string): void {
  const body = new Raster(R.w, R.h)
  const [x, y] = box(-17, -15)
  body.ellipse(x, y, 30, 15, K.c)
  body.ellipse(x + 2, y + 9, 26, 6, K.d)
  body.rect(x + 4, y + 12, 22, 2, K.D)
  for (let i = 0; i < 22; i += 2) body.set(x + 4 + i, y + 13, K.d)
  body.ellipse(x + 3, y + 2, 10, 4, K.C)
  R.over(body.outlined())
  const feet = new Raster(R.w, R.h)
  const [fx, fy] = box(-17, -4)
  feet.ellipse(fx, fy, 7, 4, K.k)
  R.over(feet.outlined())
  headAt(R, head, -2, -25)
  for (const px of [3, 17]) R.over(pawRaster(R, [px - 4, -2], undefined, 1))
}

/** Lying on its back, paws in the air, on the rug. */
function sprawl(R: Raster, head: string, kick: number): void {
  const legs = new Raster(R.w, R.h)
  const hip = box(-10, -8)
  const hip2 = box(-3, -8)
  const f1 = box(-15 - kick, -20)
  const f2 = box(-4 + kick, -22)
  legs.stroke(hip[0], hip[1], f1[0], f1[1], 2.3, K.G)
  legs.stroke(hip2[0], hip2[1], f2[0], f2[1], 2.3, K.G)
  legs.ellipse(f1[0] - 3, f1[1] - 3, 7, 5, K.k)
  legs.ellipse(f2[0] - 3, f2[1] - 3, 7, 5, K.k)
  R.over(legs.outlined())
  const body = new Raster(R.w, R.h)
  const [x, y] = box(-17, -13)
  body.ellipse(x, y, 28, 13, K.c)
  body.ellipse(x + 2, y + 1, 24, 5, K.C)
  body.rect(x + 13, y, 2, 13, K.w)
  body.set(x + 13, y + 4, K.b)
  body.set(x + 13, y + 8, K.b)
  R.over(body.outlined())
  R.over(armRaster(R, [6, -9], { p: [9 + kick, -22] }, false))
  R.over(pawRaster(R, [9 + kick, -22], 'open', 1))
  headAt(R, head, 6, -24)
}

/** Curled into a ball for a roll: the tail and ears go round with it. */
function ball(R: Raster, angle: number): void {
  const b = new Raster(R.w, R.h)
  const [cx, cy] = box(0, -12)
  b.disc(cx, cy, 11.4, K.c)
  // shading: a lighter crown, a darker underside, turning with the ball
  const a0 = (angle * Math.PI) / 2
  for (let k = -3; k <= 3; k++) {
    const a = a0 + k * 0.18
    b.disc(cx + Math.cos(a) * 7, cy + Math.sin(a) * 7, 2.2, K.C)
    b.disc(cx + Math.cos(a + Math.PI) * 8, cy + Math.sin(a + Math.PI) * 8, 2, K.d)
  }
  R.over(b.outlined())
  // the tail wrapped round: banded discs along an arc
  const t = new Raster(R.w, R.h)
  for (let i = 0; i <= 20; i++) {
    const a = a0 + Math.PI * 0.55 + (i / 20) * Math.PI * 0.9
    t.disc(cx + Math.cos(a) * 11, cy + Math.sin(a) * 11, 3.6, Math.floor(i / 4) % 2 ? K.m : K.g)
  }
  R.over(t.outlined())
  // an ear and a foot poking out
  const e = new Raster(R.w, R.h)
  const ae = a0 - Math.PI * 0.6
  e.disc(cx + Math.cos(ae) * 11, cy + Math.sin(ae) * 11, 3, K.g)
  e.disc(cx + Math.cos(ae) * 11, cy + Math.sin(ae) * 11, 1.4, K.p)
  const af = a0 + Math.PI * 0.15
  e.disc(cx + Math.cos(af) * 11.5, cy + Math.sin(af) * 11.5, 3, K.k)
  R.over(e.outlined())
}

const cache = new Map<string, Figure>()

/** The raccoon in a pose, composed and cached. */
export function raccoonFigure(body: string, head: string, tail: string, face: 1 | -1, headDy = 0, jingle = false): Figure {
  const k = `${body}|${head}|${tail}|${face}|${headDy}|${jingle}`
  const hit = cache.get(k)
  if (hit) return hit
  const P = POSES[body] ?? POSES.stand
  const R = new Raster(BOX_W, BOX_H)
  const over = new Raster(BOX_W, BOX_H)
  const anchors: Record<string, [number, number]> = {}
  const view = P.view ?? 'front'
  if (view === 'loaf') loaf(R, head)
  else if (view === 'sprawl') sprawl(R, head, P.dx ?? 0)
  else if (view === 'ball') ball(R, P.angle ?? 0)
  else {
    const rear = view === 'rear'
    const dy = P.dy ?? 0
    const dx = P.dx ?? 0
    const tailBase: Pt = rear ? [0 + dx, -13 + dy] : [-9 + dx, -13 + dy]
    const legs = legsRaster(R, P.legs ?? STAND, dy)
    if (!rear && tail !== 'none') R.over(tailRaster(tail, tailBase, R, box))
    R.over(legs.behind)
    R.over(torsoRaster(R, rear, dx, dy))
    if (!rear) R.over(keysRaster(R, 6 + dx, -13 + dy, jingle))
    if (rear && tail !== 'none') R.over(tailRaster(tail.startsWith('rear') ? tail : 'rear', tailBase, R, box))
    R.over(legs.front)
    const sb: Pt = [SB[0] + dx, SB[1] + dy]
    const sf: Pt = [SF[0] + dx, SF[1] + dy]
    const arms: [Pt, Arm | null | undefined, boolean, '1' | '2'][] = [
      [sb, P.b, true, '1'],
      [sf, P.f, false, '2']
    ]
    const shift = (a: Arm): Arm => ({ ...a, p: [a.p[0] + dx, a.p[1] + dy], e: a.e ? [a.e[0] + dx, a.e[1] + dy] : undefined })
    // an arm raised above the shoulder goes over the head; one hanging goes under the chin
    const high = (a: Arm | null | undefined): boolean => !!a && a.p[1] < -26
    for (const [sh, a, back, id] of arms) {
      if (!a || high(a)) continue
      const A = shift(a)
      R.over(armRaster(R, sh, A, back))
      const pr = pawRaster(R, A.p, A.paw, 1)
      R.over(pr)
      over.over(pr)
      anchors[id] = box(A.p[0], A.p[1])
    }
    const [hx, hy] = P.head ?? [0, 0]
    headAt(R, rear ? 'rear' : head, -13 + dx + hx, -48 + dy + hy + headDy)
    for (const [sh, a, back, id] of arms) {
      if (!a || !high(a)) continue
      const A = shift(a)
      R.over(armRaster(R, sh, A, back))
      const pr = pawRaster(R, A.p, A.paw, 1)
      R.over(pr)
      over.over(pr)
      anchors[id] = box(A.p[0], A.p[1])
    }
  }
  let f: Figure = { w: BOX_W, h: BOX_H, px: R.px, over: over.px, anchors }
  if (face === -1) {
    const m = R.mirrored()
    const mo = over.mirrored()
    const an: Record<string, [number, number]> = {}
    for (const a in anchors) an[a] = [BOX_W - 1 - anchors[a][0], anchors[a][1]]
    f = { w: BOX_W, h: BOX_H, px: m.px, over: mo.px, anchors: an }
  }
  cache.set(k, f)
  return f
}

/** The tail hanging over a ledge while it naps: a banded column, swaying a little. */
export function hangingTail(sway: boolean): Raster {
  const r = new Raster(12, 26)
  const pts = curve([6, 1], [6 + (sway ? 2 : 0), 12], [6 + (sway ? 3 : -1), 22])
  pts.forEach(([x, y], i) => {
    const u = i / (pts.length - 1)
    r.disc(x, y, u > 0.85 ? 3 : 3.4, u > 0.86 ? K.m : Math.floor(y / 4.2) % 2 ? K.m : K.g)
  })
  return r.outlined()
}

// ---------- A 3 x 5 pixel font for the few words and marks it uses (drawn at 2x) ----------

export const FONT: Record<string, Grid> = {
  W: ['x...x', 'x...x', 'x.x.x', 'xx.xx', 'x...x'],
  I: ['xxx', '.x.', '.x.', '.x.', 'xxx'],
  T: ['xxx', '.x.', '.x.', '.x.', '.x.'],
  H: ['x.x', 'x.x', 'xxx', 'x.x', 'x.x'],
  D: ['xx.', 'x.x', 'x.x', 'x.x', 'xx.'],
  R: ['xx.', 'x.x', 'xx.', 'x.x', 'x.x'],
  A: ['.x.', 'x.x', 'xxx', 'x.x', 'x.x'],
  N: ['x..x', 'xx.x', 'x.xx', 'x..x', 'x..x'],
  E: ['xxx', 'x..', 'xx.', 'x..', 'xxx'],
  O: ['.x.', 'x.x', 'x.x', 'x.x', '.x.'],
  Z: ['xxx', '..x', '.x.', 'x..', 'xxx'],
  z: ['xxx', '..x', '.x.', 'xxx'],
  '!': ['x', 'x', 'x', '.', 'x'],
  '?': ['xx.', '..x', '.x.', '...', '.x.'],
  '♪': ['.xx', '.x.', '.x.', 'xx.', 'xx.'],
  '♥': ['x.x', 'xxx', 'xxx', '.x.'],
  '*': ['x.x', '.x.', 'x.x']
}
