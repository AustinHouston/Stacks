// The raccoon librarian, about one shelf tall (64 art px from ear tips to toes, as tall as a book; the tail extra).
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

// ---------- Head: 34 x 32, ears on top ----------

export const HEAD_W = 34
export const HEAD_H = 32

/** The face, left half (17 wide); mirrored to 34. Drawn at head row 7, under the ears' tips. */
const FACE = sym([
  '..........ggggggG',
  '........ggggggggG',
  '......gggggggggGG',
  '....gggggggggggGG',
  '...gggwwwwwggggGG',
  '..ggwwwwwwwwgggGG',
  '.gmmmmmmmmmmmmggG',
  '.mmmmmmmmmmmmmmgg',
  'gmmmmmmmmmmmmmmmg',
  'gmmmmmmmmmmmmmmmg',
  'gmmmmmmmmmmmmmmmg',
  'gmmmmmmmmmmmmmmmg',
  'smmmmmmmmmmmmwwww',
  'ssmmmmmmmmmmwwwww',
  'wsmmmmmmmmwwwwwnn',
  'wwsmmmmmmwwwwwnnn',
  'wwwsmmmmwwwwwwwnn',
  'wwwwssswwwwwwwwwn',
  '.wwwwwwwwwwwwwwww',
  '.swwwwwwwwwwwwwww',
  '..swwwwwwwwwwwwww',
  '...sswwwwwwwwwwww',
  '.....sswwwwwwwwww',
  '.......sswwwwwwww',
  '..........wwwwwww'
])

/** The back of the head, for looking down an aisle. */
const NAPE = sym([
  '..........ggggggG',
  '........ggggggggG',
  '......gggggggggGG',
  '....gggggggggggGG',
  '...ggggggggggggGG',
  '..gggggggggggggGG',
  '.ggggggggggggggGG',
  '.gggggggggggggGGG',
  'ggggggggggggggGGG',
  'ggggggggggggggGGG',
  'FfffgggggggggGGGG',
  'ggggggggggggggGGG',
  'gggggggggggggggGG',
  'sggggggggggggggGG',
  'wsgggggggggggggGG',
  'wwsggggggggggggGG',
  'wwwsggggggggggggG',
  'wwwwsgggggggggggg',
  '.wwwssggggggggggg',
  '.wwwwssgggggggggg',
  '..wwwwssggggggggg',
  '...wwwwsssggggggg',
  '.....wwssssgggggg',
  '.......wsssssgggg',
  '..........sssssss'
])

/** Ears (9 x 10), left ear; the right is the mirror. */
const EARS: Record<string, Grid> = {
  up: ['.ss......', '.sGs.....', '.sGGs....', 'sGppGs...', 'sGpppGs..', 'sGppppGs.', 'sGppppGgs', 'sGpppppGg', 'gGppppGgg', '.gGGGgggg'],
  flick: ['.........', 'ss.......', 'sGss.....', 'sGGpGs...', '.sGppGs..', '.sGpppGs.', '.sGppppGs', '.sGpppGgg', '.gGpppGgg', '..gGGgggg'],
  droop: ['.........', '.........', '.........', 'sss......', 'sGGss....', 'sGppGss..', '.sGpppGgs', '.sGppppGg', '.gGpppGgg', '..gGGgggg'],
  rear: ['.ss......', '.sGs.....', '.sGGs....', 'sGGGGs...', 'sGGGGGs..', 'sGGGGGGs.', 'sGGGGGGgs', 'sGGGGGGGg', 'gGGGGGGgg', '.gGGGgggg']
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

// Eye shapes (5 x 4), painted in the lens around its centre; squint is mirrored for the other eye.
const EYE: Record<string, Grid> = {
  blink: ['.....', 'ooooo', '.....', '.....'],
  shut: ['.ooo.', 'o...o', '.....', '.....'],
  sleep: ['.....', 'o...o', '.ooo.', '.....'],
  squint: ['oo...', '..ooo', 'oo...', '.....'],
  dizzy: ['.ooo.', 'o..oo', 'o.o.o', '.oo..'],
  half: ['ooooo', '.ooo.', '.ooo.', '.....']
}

const MOUTH: Record<string, Grid> = {
  rest: ['...oo...', '.oo..oo.'],
  smile: ['.o....o.', '..oooo..'],
  open: ['..oooo..', '.oppppo.', '..oppo..', '...oo...'],
  o: ['...oo...', '..oppo..', '...oo...'],
  flat: ['........', '.oooooo.']
}

/** The head with its features, as its own outlined raster (34 x 32). */
export function headRaster(name: string): Raster {
  const F = HEADS[name] ?? HEADS.front
  const r = new Raster(HEAD_W, HEAD_H)
  if (F.rear) {
    const ears = new Raster(HEAD_W, HEAD_H)
    ears.grid(EARS.rear, 1, 0, K)
    ears.grid(EARS.rear, HEAD_W - 10, 0, K, true)
    r.over(ears.outlined())
    const face = new Raster(HEAD_W, HEAD_H)
    face.grid(NAPE, 0, 7, K)
    r.over(face.outlined())
    return r
  }
  const ears = new Raster(HEAD_W, HEAD_H)
  const back = F.ears === 'flick' || F.ears === 'flickBoth' ? EARS.flick : F.ears === 'droop' ? EARS.droop : EARS.up
  const front = F.ears === 'flickBoth' ? EARS.flick : F.ears === 'droop' ? EARS.droop : EARS.up
  ears.grid(back, 1, 0, K)
  ears.grid(front, HEAD_W - 10, 0, K, true)
  r.over(ears.outlined())
  const face = new Raster(HEAD_W, HEAD_H)
  face.grid(FACE, 0, 7, K)
  r.over(face.outlined())

  // the glasses: gold rings, a bridge, pale lenses with a glint
  const [gx, gy] = F.gaze ?? [0, 0]
  for (const cx of [9, 24]) {
    const cy = 17
    r.disc(cx, cy, 5.6, K.f)
    r.disc(cx, cy, 4.3, K.e)
    for (const [ex, ey] of [[2, 3], [3, 2], [1, 4], [4, 1], [3, 3]]) r.set(cx + ex, cy + ey, K.E)
    for (let i = -2; i <= 2; i++) r.set(cx + i, cy + 6, K.F)
    r.set(cx - 3, cy + 5, K.F)
    r.set(cx + 3, cy + 5, K.F)
    const flip = cx > 17
    if (F.eyes === 'open' || F.eyes === 'wide') {
      const big = F.eyes === 'open'
      const px = cx - 1 + gx
      const py = cy - (big ? 2 : 1) + gy
      r.rect(px, py, big ? 3 : 2, big ? 4 : 2, OUT)
      if (big) {
        r.set(px, py, K.h)
        r.set(px + 1, py, K.h)
      }
    } else {
      const g = EYE[F.eyes]
      const rows = F.eyes === 'squint' && flip ? g.map((s) => [...s].reverse().join('')) : g
      const oy = F.eyes === 'half' ? cy - 1 + Math.max(0, gy) : cy - 1
      rows.forEach((row, j) => {
        for (let i = 0; i < 5; i++) if (row[i] === 'o') r.set(cx - 2 + i, oy + j, OUT)
      })
    }
    r.set(cx - 3, cy - 3, K.h)
    r.set(cx - 2, cy - 3, K.h)
    r.set(cx - 3, cy - 2, K.h)
  }
  r.rect(15, 17, 4, 1, K.f)
  r.rect(15, 16, 4, 1, K.F)
  // the nose's shine
  r.set(15, 22, K.G)
  r.set(16, 22, K.G)
  const m = MOUTH[F.mouth ?? 'rest']
  if (m) r.grid(m, 13, 26, { o: OUT, p: K.p })
  if (F.blush) {
    r.rect(2, 25, 3, 1, K.r)
    r.rect(29, 25, 3, 1, K.r)
  }
  if (F.lit) {
    // lit from below: the muzzle glows, the brow falls into shadow
    r.recolor({ [K.w]: '#ffe9a6', [K.s]: '#e0b860', [K.g]: '#8f7c5c' }, 16)
    r.recolor({ [K.w]: '#8f8898', [K.g]: '#5b5463', [K.s]: '#6f6878', [K.p]: '#7a4a5a' }, 0, 14)
  }
  return r
}

// ---------- The cardigan: 30 x 21, front and back ----------

const CARDIGAN = sym([
  '....ddwwwwCccCw',
  '...ddcwwwwCccCw',
  '..ddcccwwwCccCw',
  '.ddcccccwwCccCb',
  '.dcccccccwCccCC',
  '.dccccccccCcccC',
  '.dcccccccccCccb',
  'dccccccccccCccC',
  'dcccccccccccCcC',
  'dccccccccccccCb',
  'dcccccccccccccC',
  'dcCCCCCCcccccCC',
  'dcddddddccccccC',
  'dcccccccccccccb',
  'dcccccccccccccC',
  'dcccccccccccccC',
  'dcccccccccccccC',
  'dDDDDDDDDDDDDDD',
  'dDdDdDdDdDdDdDd',
  'dDdDdDdDdDdDdDd',
  '.DDDDDDDDDDDDDD'
])

const CARDIGAN_BACK = sym([
  '....ddwwwwwwwww',
  '...ddcccccccccc',
  '..ddccccccccccc',
  '.ddccccccccccCC',
  '.dccccccccccccd',
  '.dccccccccccccd',
  '.dccccccccccccd',
  'dcccccccccccccd',
  'dcccccccccccccd',
  'dcccccccccccccd',
  'dcccccccccccccd',
  'dcccccccccccccd',
  'dcccccccccccccd',
  'dcccccccccccccd',
  'dcccccccccccccd',
  'dcccccccccccccd',
  'dcccccccccccccd',
  'dDDDDDDDDDDDDDD',
  'dDdDdDdDdDdDdDd',
  'dDdDdDdDdDdDdDd',
  '.DDDDDDDDDDDDDD'
])

// ---------- Tails: a banded curve from the hip ----------

/** Control and tip points relative to the tail's base, facing right (so the tail goes left). */
export const TAILS: Record<string, { c: [number, number]; t: [number, number] }> = {
  up: { c: [-21, 3], t: [-19, -27] },
  sway: { c: [-23, 0], t: [-25, -24] },
  sway2: { c: [-19, 3], t: [-13, -28] },
  low: { c: [-16, 11], t: [-35, 12] },
  out: { c: [-19, -1], t: [-36, -7] },
  curl: { c: [-23, 8], t: [-5, 8] }, // round its feet when sitting
  wag: { c: [-20, -5], t: [-11, -29] },
  rear: { c: [13, -3], t: [20, -25] }, // seen from behind: out and up beside it
  rear2: { c: [15, 0], t: [24, -20] }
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
    const rad = u < 0.15 ? 4.2 + u * 8 : u > 0.85 ? 5.4 - (u - 0.85) * 16 : 5.5
    // rings: wide grey, narrow dark, a dark tip
    const band = (len + 3) % 10.5 > 7
    const tip = u > 0.88
    t.disc(pts[i][0], pts[i][1], rad, tip || band ? RING : K.g)
  }
  // a little light along the top edge
  for (let i = 0; i < n; i += 1) {
    const [x, y] = pts[i]
    const c = t.get(Math.round(x), Math.round(y - 4))
    if (c === K.g) t.set(x, y - 4, K.s)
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

const SB: Pt = [-11, -32] // shoulders
const SF: Pt = [11, -32]
const REST_B: Arm = { p: [-16, -17] }
const REST_F: Arm = { p: [16, -17] }
const STAND: Legs = { feet: [[-7, 0], [7, 0]] }

export const POSES: Record<string, Pose> = {
  stand: { legs: STAND, b: REST_B, f: REST_F },
  walk1: { legs: { feet: [[-11, 0], [9, 3]] }, b: { p: [-12, -16] }, f: { p: [17, -20] } },
  walk2: { legs: { feet: [[-5, 1], [5, 0]] }, b: REST_B, f: REST_F },
  walk3: { legs: { feet: [[-9, 3], [11, 0]] }, b: { p: [-17, -20] }, f: { p: [12, -16] } },
  carry: { legs: STAND, b: { e: [-17, -20], p: [-12, -24] }, f: { e: [17, -20], p: [12, -24] } },
  sit: { dy: 9, legs: { kind: 'sit' }, b: { p: [-19, -16] }, f: { p: [19, -16] } },
  sitHold: { dy: 9, legs: { kind: 'sit' }, b: { e: [-17, -12], p: [-15, -17] }, f: { e: [17, -12], p: [15, -17] } },
  sitWave: { dy: 9, legs: { kind: 'sit' }, b: { p: [-19, -16] }, f: { e: [19, -29], p: [19, -45], paw: 'open' } },
  climb1: { legs: { feet: [[-7, 0], [7, 9]] }, b: { e: [-17, -44], p: [-9, -59] }, f: { e: [17, -39], p: [11, -49] } },
  climb2: { legs: { feet: [[-7, 9], [7, 0]] }, b: { e: [-17, -39], p: [-11, -49] }, f: { e: [17, -44], p: [9, -59] } },
  armsUp: { legs: STAND, b: { e: [-19, -48], p: [-11, -65] }, f: { e: [19, -48], p: [11, -65] } },
  reach: { legs: STAND, b: REST_B, f: { e: [21, -44], p: [17, -60] } },
  thumbs: { legs: STAND, b: REST_B, f: { e: [23, -24], p: [20, -39], paw: 'thumb' } },
  front: { legs: STAND, b: REST_B, f: { e: [20, -28], p: [28, -28] } },
  push: { dx: 3, legs: { feet: [[-15, 0], [5, 0]] }, b: { e: [8, -23], p: [23, -24] }, f: { e: [20, -28], p: [28, -29] } },
  shrug: { head: [-1, 1], legs: STAND, b: { e: [-20, -21], p: [-25, -32], paw: 'open' }, f: { e: [20, -21], p: [25, -32], paw: 'open' } },
  wrist1: { legs: STAND, b: { e: [-13, -20], p: [7, -23] }, f: { e: [19, -23], p: [11, -29] } },
  wrist2: { legs: STAND, b: { e: [-13, -20], p: [7, -23] }, f: { e: [19, -21], p: [9, -25] } },
  crouch: { dy: 9, head: [2, 1], legs: { kind: 'crouch' }, b: { e: [-18, -29], p: [-20, -24] }, f: { e: [17, -21], p: [23, -12] } }, // a frog squat: a paw on its knee, the other to the floor (arm points are before the drop)
  tray: { dy: 30, legs: { kind: 'none' }, b: { p: [-12, -20] }, f: { p: [12, -20] } }, // hunkered down out of sight but for its head and paws
  ride: { legs: { feet: [[-3, 0], [4, 0]] }, b: { e: [-16, -43], p: [-8, -55] }, f: { e: [20, -37], p: [29, -47], paw: 'open' } },
  wave1: { legs: STAND, b: REST_B, f: { e: [21, -37], p: [20, -56], paw: 'open' } },
  wave2: { legs: STAND, b: REST_B, f: { e: [21, -37], p: [27, -53], paw: 'open' } },
  sweep1: { legs: STAND, b: { e: [-12, -21], p: [1, -28] }, f: { e: [16, -16], p: [11, -17] } },
  sweep2: { dx: 1, legs: { feet: [[-8, 0], [8, 0]] }, b: { e: [-13, -20], p: [-4, -27] }, f: { e: [13, -15], p: [5, -16] } },
  point: { legs: STAND, b: REST_B, f: { e: [20, -35], p: [28, -41] } },
  toss: { legs: { feet: [[-8, 0], [8, 1]] }, b: REST_B, f: { e: [20, -44], p: [25, -57], paw: 'open' } },
  hold2: { legs: STAND, b: { e: [-20, -40], p: [-17, -56] }, f: { e: [20, -40], p: [17, -56] } }, // a book up in each paw
  rear: { view: 'rear', legs: STAND, b: REST_B, f: REST_F },
  rearPeer: { view: 'rear', legs: STAND, b: REST_B, f: { e: [17, -41], p: [7, -53] } },
  rearLean: { view: 'rear', dx: 3, head: [3, 1], legs: { feet: [[-5, 0], [8, 0]] }, b: REST_B, f: { e: [17, -41], p: [7, -53] } },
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
export const BOX_W = 104
export const BOX_H = 104
export const CX = 52
/** Standing height, ears to toes. */
export const HEIGHT = 64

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
  p.disc(x, y, 3.4, K.k)
  p.set(x - 1, y - 1, K.G)
  p.set(x - 2, y - 1, K.G)
  p.set(x - 1, y - 2, K.G)
  if (kind === 'open') {
    // spread fingers
    p.rect(x - 3, y - 5, 1, 2, K.k)
    p.rect(x - 1, y - 6, 1, 3, K.k)
    p.rect(x + 1, y - 6, 1, 3, K.k)
    p.rect(x + 3, y - 5, 1, 2, K.k)
  }
  if (kind === 'thumb') {
    const tx = x - (facing === 1 ? 1 : 0)
    p.rect(tx, y - 8, 2, 5, K.k)
    p.set(tx, y - 8, K.G)
  }
  return p.outlined()
}

function armRaster(R: Raster, sh: Pt, a: Arm, back: boolean): Raster {
  const r = new Raster(R.w, R.h)
  const [sx, sy] = box(sh[0], sh[1])
  const [px, py] = box(a.p[0], a.p[1])
  const [ex, ey] = a.e ? box(a.e[0], a.e[1]) : [(sx + px) / 2, (sy + py) / 2]
  const main = back ? K.d : K.c
  r.stroke(sx, sy, ex, ey, 2.9, main)
  r.stroke(ex, ey, px, py, 2.8, main)
  // a lighter cuff near the paw
  const u = 0.74
  r.disc(ex + (px - ex) * u, ey + (py - ey) * u, 2.7, back ? K.c : K.C)
  return r.outlined()
}

function legsRaster(R: Raster, L: Legs, dy: number): { behind: Raster; front: Raster } {
  const behind = new Raster(R.w, R.h)
  const front = new Raster(R.w, R.h)
  const kind = L.kind ?? 'feet'
  if (kind === 'sit') {
    // sitting: haunches out at the sides, soles toward you under the cardigan
    for (const fx of [-16, 16]) {
      const [x, y] = box(fx, -13)
      behind.ellipse(x - 7, y, 14, 13, K.G)
      behind.ellipse(x - 4, y + 3, 7, 5, K.g)
    }
    for (const fx of [-8, 8]) {
      const [x, y] = box(fx, -8)
      front.ellipse(x - 5, y, 11, 8, K.k)
      for (const tx of [-3, 0, 3]) front.set(x + tx, y + 1, K.P)
      front.rect(x - 2, y + 4, 4, 3, K.P)
    }
    return { behind: behind.outlined(), front: front.outlined() }
  }
  if (kind === 'crouch') {
    // a frog squat: knees out past the cardigan, shins down to big flat feet
    for (const side of [-1, 1]) {
      const leg = new Raster(R.w, R.h)
      const [hx, hy] = box(side * 7, -8)
      const [kx, ky] = box(side * 20, -15)
      const [fx, fy] = box(side * 14, -2)
      leg.stroke(hx, hy, kx, ky, 3.6, K.G)
      leg.stroke(kx, ky, fx, fy, 3.2, K.G)
      leg.disc(kx, ky - 1, 2.2, K.g) // the knee catching the light
      leg.ellipse(fx - 5 + side * 2, fy - 2, 11, 5, K.k)
      leg.set(fx - 1 + side * 2, fy - 2, K.G)
      front.over(leg.outlined())
    }
    return { behind, front }
  }
  if (kind === 'none') return { behind, front }
  const feet = L.feet ?? STAND.feet!
  const hips: Pt[] = [[-7, -15 + dy], [5, -15 + dy]]
  feet.forEach(([fx, lift], i) => {
    const leg = new Raster(R.w, R.h)
    const [hx, hy] = box(hips[i][0], hips[i][1])
    const [x, y] = box(fx, -3 - lift)
    leg.stroke(hx, hy, x, y - 1, 3.1, K.G)
    leg.ellipse(x - 4, y - 2, 10, 5, K.k)
    leg.set(x - 2, y - 2, K.G)
    leg.set(x - 1, y - 2, K.G)
    behind.over(leg.outlined())
  })
  return { behind, front }
}

function keysRaster(R: Raster, x0: number, y0: number, jingle: boolean): Raster {
  const r = new Raster(R.w, R.h)
  const [x, y] = box(x0, y0)
  // a ring with three keys
  r.rect(x, y, 2, 1, K.y)
  r.set(x - 1, y + 1, K.y)
  r.set(x + 2, y + 1, K.y)
  r.set(x - 1, y + 2, K.y)
  r.set(x + 2, y + 2, K.Y)
  r.rect(x, y + 3, 2, 1, K.Y)
  const o = jingle ? 1 : 0
  // a long key, a short one, one with a round bow
  r.rect(x - 2 - o, y + 4, 1, 5, K.y)
  r.rect(x - 3 - o, y + 7, 1, 1, K.Y)
  r.rect(x - 3 - o, y + 8, 1, 1, K.Y)
  r.rect(x + 1, y + 4, 1, 6, K.y)
  r.set(x + 2, y + 8, K.Y)
  r.set(x + 2, y + 9, K.Y)
  r.rect(x + 3 + o, y + 3, 2, 2, K.y)
  r.rect(x + 4 + o, y + 5, 1, 3, K.Y)
  return r.outlined()
}

function torsoRaster(R: Raster, rear: boolean, dx: number, dy: number): Raster {
  const r = new Raster(R.w, R.h)
  const [x, y] = box(-15 + dx, -36 + dy)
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
  const [x, y] = box(-23, -20)
  body.ellipse(x, y, 40, 20, K.c)
  body.ellipse(x + 3, y + 12, 34, 8, K.d)
  body.rect(x + 5, y + 16, 30, 3, K.D)
  for (let i = 0; i < 30; i += 2) body.set(x + 5 + i, y + 17, K.d)
  body.ellipse(x + 4, y + 3, 13, 5, K.C)
  R.over(body.outlined())
  const feet = new Raster(R.w, R.h)
  const [fx, fy] = box(-23, -5)
  feet.ellipse(fx, fy, 9, 5, K.k)
  R.over(feet.outlined())
  headAt(R, head, -3, -33)
  for (const px of [4, 23]) R.over(pawRaster(R, [px - 5, -3], undefined, 1))
}

/** Lying on its back, paws in the air, on the rug. */
function sprawl(R: Raster, head: string, kick: number): void {
  const legs = new Raster(R.w, R.h)
  const hip = box(-13, -11)
  const hip2 = box(-4, -11)
  const f1 = box(-20 - kick, -27)
  const f2 = box(-5 + kick, -29)
  legs.stroke(hip[0], hip[1], f1[0], f1[1], 3.1, K.G)
  legs.stroke(hip2[0], hip2[1], f2[0], f2[1], 3.1, K.G)
  legs.ellipse(f1[0] - 4, f1[1] - 4, 9, 7, K.k)
  legs.ellipse(f2[0] - 4, f2[1] - 4, 9, 7, K.k)
  R.over(legs.outlined())
  const body = new Raster(R.w, R.h)
  const [x, y] = box(-23, -17)
  body.ellipse(x, y, 37, 17, K.c)
  body.ellipse(x + 3, y + 1, 32, 7, K.C)
  body.rect(x + 17, y, 3, 17, K.w)
  body.set(x + 18, y + 5, K.b)
  body.set(x + 18, y + 11, K.b)
  R.over(body.outlined())
  R.over(armRaster(R, [8, -12], { p: [12 + kick, -29] }, false))
  R.over(pawRaster(R, [12 + kick, -29], 'open', 1))
  headAt(R, head, 8, -32)
}

/** Curled into a ball for a roll: the tail and ears go round with it. */
function ball(R: Raster, angle: number): void {
  const b = new Raster(R.w, R.h)
  const [cx, cy] = box(0, -16)
  b.disc(cx, cy, 15.2, K.c)
  // shading: a lighter crown, a darker underside, turning with the ball
  const a0 = (angle * Math.PI) / 2
  for (let k = -3; k <= 3; k++) {
    const a = a0 + k * 0.18
    b.disc(cx + Math.cos(a) * 9.5, cy + Math.sin(a) * 9.5, 2.9, K.C)
    b.disc(cx + Math.cos(a + Math.PI) * 10.5, cy + Math.sin(a + Math.PI) * 10.5, 2.7, K.d)
  }
  R.over(b.outlined())
  // the tail wrapped round: banded discs along an arc
  const t = new Raster(R.w, R.h)
  for (let i = 0; i <= 26; i++) {
    const a = a0 + Math.PI * 0.55 + (i / 26) * Math.PI * 0.9
    t.disc(cx + Math.cos(a) * 14.5, cy + Math.sin(a) * 14.5, 4.8, Math.floor(i / 5) % 2 ? RING : K.g)
  }
  R.over(t.outlined())
  // an ear and a foot poking out
  const e = new Raster(R.w, R.h)
  const ae = a0 - Math.PI * 0.6
  e.disc(cx + Math.cos(ae) * 14.5, cy + Math.sin(ae) * 14.5, 4, K.g)
  e.disc(cx + Math.cos(ae) * 14.5, cy + Math.sin(ae) * 14.5, 1.9, K.p)
  const af = a0 + Math.PI * 0.15
  e.disc(cx + Math.cos(af) * 15, cy + Math.sin(af) * 15, 4, K.k)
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
    const tailBase: Pt = rear ? [0 + dx, -17 + dy] : [-12 + dx, -17 + dy]
    const legs = legsRaster(R, P.legs ?? STAND, dy)
    if (!rear && tail !== 'none') R.over(tailRaster(tail, tailBase, R, box))
    R.over(legs.behind)
    R.over(torsoRaster(R, rear, dx, dy))
    if (!rear) R.over(keysRaster(R, 8 + dx, -17 + dy, jingle))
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
    const high = (a: Arm | null | undefined): boolean => !!a && a.p[1] < -35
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
    headAt(R, rear ? 'rear' : head, -17 + dx + hx, -64 + dy + hy + headDy)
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
  const r = new Raster(16, 34)
  const pts = curve([8, 1], [8 + (sway ? 3 : 0), 16], [8 + (sway ? 4 : -1), 29])
  pts.forEach(([x, y], i) => {
    const u = i / (pts.length - 1)
    r.disc(x, y, u > 0.85 ? 4 : 4.5, u > 0.86 ? RING : Math.floor(y / 5.5) % 2 ? RING : K.g)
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
