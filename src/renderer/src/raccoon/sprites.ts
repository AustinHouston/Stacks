// The raccoon librarian's sprites, as small string grids with a colour key, so they're easy to edit.
// Each figure is composed from layers (tail, body, head) into a 16 x 17 box whose feet sit at
// box (8, 17). Grids face right; facing left mirrors the composite.
//
// Grid legend (see COLORS): '.' is transparent. Digits are anchors: '1' marks the back paw and
// '2' the front paw (painted as fur), used to place whatever the raccoon is holding.

export type Grid = readonly string[]

export const COLORS: Record<string, string> = {
  o: '#1e1622', // outline
  m: '#2c2335', // mask
  n: '#0e0a10', // nose
  G: '#5b5463', // dark fur
  g: '#8f8898', // fur
  s: '#c9c4cf', // light fur
  w: '#f6f0e8', // white fur, shirt
  p: '#e48aa2', // inner ear
  f: '#f2b43a', // glasses frames (gold)
  h: '#ffffff', // glasses highlight
  e: '#dff1ff', // eye shine behind the lenses
  c: '#cc4a3c', // cardigan
  d: '#8c2b33', // cardigan shade
  b: '#f7d46c', // buttons
  y: '#f6c63c', // keys
  Y: '#a5781c', // key shade
  L: '#ffe9a6', // lit by a flashlight
  l: '#e0b860', // lit, shade
  '1': '#8f8898',
  '2': '#8f8898'
}

// ---------- Heads (13 x 9) ----------

const HEAD: Grid = [
  '.oo.......oo.',
  'opgooooooogpo',
  'ogwwwgGgwwwgo',
  'ogmhfmmmhfmgo',
  'omfmefffmefmo',
  'omfmefmfmefmo',
  'owwffmmmffwwo',
  'owwwwwwnwwwwo',
  '.ooooooooooo.'
]

const rows = (g: Grid, at: number, repl: string[]): Grid => g.map((r, i) => (i >= at && i < at + repl.length ? repl[i - at] : r))

export const HEADS: Record<string, Grid> = {
  front: HEAD,
  blink: rows(HEAD, 4, ['omfmmfffmmfmo', 'omfeefmfeefmo']),
  // eyes turned toward the way it faces
  side: rows(HEAD, 4, ['omfmefffmefmo', 'omfmefmfmefmo']),
  // eyes turned away
  back: rows(HEAD, 4, ['omfemfffemfmo', 'omfemfmfemfmo']),
  // looking down at a book
  read: rows(HEAD, 4, ['omfmmfffmmfmo', 'omfeefmfeefmo']),
  // eyes shut (asleep, content)
  shut: rows(HEAD, 4, ['omfmmfffmmfmo', 'omfoofmfoofmo']),
  // squinting, brows down
  squint: rows(HEAD, 2, ['ogggggGgggggo', 'owwwfmmmwwwmo', 'omfoofffoofmo', 'omfmmfmfmmfmo']),
  // about to sneeze: eyes screwed shut, mouth open
  ahh: rows(HEAD, 4, ['omfoofffoofmo', 'omfmmfmfmmfmo', 'owmffmmmffmwo', 'owwwwwonwwwwo']),
  // ear twitch: the back ear flicks
  twitch: rows(HEAD, 0, ['.oo........o', 'opgoooooooogo']),
  // lit from below by a flashlight
  spooky: [
    '.oo.......oo.',
    'oGGoooooooGGo',
    'oGmmmGmGmmmGo',
    'ommhfmmmhfmmo',
    'omfmefffmefmo',
    'omfmefmfmefmo',
    'oLlffllLffllo',
    'oLLLLLLnLLLLo',
    '.ooooooooooo.'
  ]
}

// ---------- Tails (5 x 8), rising behind the back ----------

export const TAILS: Record<string, Grid> = {
  up: ['.oo..', 'osmo.', 'omso.', 'osmo.', '.omso', '.osmo', '..omo', '...oo'],
  sway: ['..oo.', '.osmo', '.omso', 'osmo.', 'omso.', '.osmo', '..omo', '...oo'],
  low: ['.....', '.....', 'oo...', 'osoo.', 'omsmo', '.osmo', '..omo', '...oo'],
  // straight out behind, for walking briskly and riding the ladder
  out: ['.....', '.....', '.....', 'oooo.', 'smsmo', 'oomso', '...oo', '.....']
}

/** Hanging straight down over a ledge (3 x 9), for napping on a bookcase. */
export const TAIL_HANG: Grid = ['ooo', 'oso', 'omo', 'oso', 'omo', 'oso', 'omo', 'ooo', '.o.']
export const TAIL_HANG_SWAY: Grid = ['ooo', 'oso', 'omo', 'oso', 'omo', 'oso', 'omo', '.ooo', '..o']

// ---------- Bodies (11 wide; feet on the box's bottom row) ----------

export interface Body {
  grid: Grid
  /** Where the head goes, in box pixels (box is 16 x 17). */
  head: [number, number]
  /** Where the tail goes, or null for none. */
  tail: [number, number] | null
  /** Where the body goes; defaults to the bottom of the box. */
  at: [number, number]
  /** Arms and paws drawn over the head (raised arms). */
  over?: Layer[]
}

const B = (grid: Grid, headDy = 0, tail: [number, number] | null = [0, 8], over?: Layer[]): Body => ({
  grid,
  head: [2, headDy],
  tail: tail ? [tail[0], tail[1] + headDy] : null,
  at: [3, 17 - grid.length],
  over
})

// Raised arms, drawn over the head's sides: a paw on top of a sleeve.
const ARM_BACK: Grid = ['.o.', 'o1o', 'oco', 'oco', 'odo', 'odo']
const ARM_FRONT: Grid = ['.o.', 'o2o', 'oco', 'oco', 'odo', 'odo']
const THUMB: Grid = ['.o..', 'o2o.', 'o2go', 'oco.', 'oco.', 'odo.']
const armB = (y: number, x = 1): Layer => ({ grid: ARM_BACK, x, y })
const armF = (y: number, x = 12): Layer => ({ grid: ARM_FRONT, x, y })

// a torso with no arms of its own, for poses that add raised arms
const TORSO: Grid = [
  '..odcwcdo..',
  '.odccwccdo.',
  '.ooddbddoo.',
  '..occbcco..',
  '..occbcco..',
  '..occccco.y',
  '..oGo.oGo.Y',
  '..ooo.ooo..'
]
// a torso with only its back arm hanging
const TORSO_B: Grid = [
  '..odcwcdo..',
  '.odccwccdo.',
  'ocoddbddoo.',
  'ococcbcco..',
  'o1occbcco..',
  '.ooccccco.y',
  '..oGo.oGo.Y',
  '..ooo.ooo..'
]

export const BODIES: Record<string, Body> = {
  stand: B([
    '..odcwcdo..',
    '.odccwccdo.',
    'ocoddbddoco',
    'ococcbccoco',
    'o1occbcco2o',
    '.ooccccco.y',
    '..oGo.oGo.Y',
    '..ooo.ooo..'
  ]),
  walk1: B([
    '..odcwcdo..',
    '.odccwccdo.',
    'ocoddbddoco',
    'o1occbccoco',
    '.ooccbcco2o',
    '..occcccoy.',
    '.oGo...oGY.',
    '.oo.....oo.'
  ]),
  walk2: B([
    '..odcwcdo..',
    '.odccwccdo.',
    'ocoddbddoco',
    'ococcbcco2o',
    'o1occbccoo.',
    '.ooccccco.y',
    '...oGooGo.Y',
    '...oo..oo..'
  ]),
  // carrying something at its chest
  carry: B([
    '..odcwcdo..',
    '.odccwccdo.',
    'ocod1b2doco',
    'ococcbccoco',
    'oooccbccooo',
    '.ooccccco.y',
    '..oGo.oGo.Y',
    '..ooo.ooo..'
  ]),
  sit: B(['..odcwcdo..', '.odccwccdo.', 'ocoddbddoco', 'o1occbcco2o', 'oGGocccoGGy', 'oooooooooooY'], 2, [0, 9]),
  // sitting with paws up in front, holding something
  sitHold: B(['..odcwcdo..', '.odccwccdo.', 'ocod1b2doco', 'ococcbccoco', 'oGGocccoGGy', 'oooooooooooY'], 2, [0, 9]),
  climb1: B(TORSO, 0, [0, 8], [armB(5), armF(8)]),
  climb2: B(TORSO, 0, [0, 8], [armB(8), armF(5)]),
  // both paws up over its head
  armsUp: B(TORSO, 1, [0, 8], [armB(2), armF(2)]),
  // front paw up high (reaching, tapping a sign, hammer raised)
  reach: B(TORSO_B, 0, [0, 8], [armF(3)]),
  thumbs: B(TORSO_B, 0, [0, 8], [{ grid: THUMB, x: 12, y: 4 }]),
  // front paw straight out in front
  front: B([
    '..odcwcdo..',
    '.odccwccdo.',
    'ocoddbddooo',
    'ococcbccdc2',
    'o1occbccooo',
    '.ooccccco.y',
    '..oGo.oGo.Y',
    '..ooo.ooo..'
  ]),
  // leaning into something, both paws forward
  push: B(
    [
      '..odcwcdo..',
      '.odccwccdoo',
      'ocoddbddcc2',
      'ococcbccco1',
      '.ooccbccoo.',
      '.ooccccco.y',
      'oGo....oGY.',
      'oo......oo.'
    ],
    0,
    [0, 7]
  ),
  // arms out, palms up (13 wide, so it sits one pixel further left)
  shrug: {
    ...B([
      '...odcwcdo...',
      '1oodccwccdoo2',
      'oco.ddbdd.oco',
      '.oco.cbc.oco.',
      '..ooocbcooo..',
      '...occcccoy..',
      '....oGo.oGY..',
      '....ooo.ooo..'
    ]),
    at: [1, 9]
  },
  // one paw tapping the other wrist
  wrist1: B([
    '..odcwcdo.g',
    '.odccwccdoc',
    'ocoddbddooc',
    'ocddddddddg',
    'o.occbcco..',
    '.ooccccco.y',
    '..oGo.oGo.Y',
    '..ooo.ooo..'
  ]),
  wrist2: B([
    '..odcwcdo..',
    '.odccwccdo.',
    'ocoddbddoco',
    'ocddddddgcg',
    'o.occbccoo.',
    '.ooccccco.y',
    '..oGo.oGo.Y',
    '..ooo.ooo..'
  ]),
  // crouched low (peeking under a rug, dipping something in a basin)
  crouch: B(['.odccwccdo.', 'ocoddbddoco', 'o1occbcco2o', 'oGGocccoGGy', 'oooooooooooY'], 4, [0, 10]),
  // on a ladder rung, front arm flung out
  ride: B(
    [
      '..odcwcdo..',
      '.odccwccdoo',
      'ocoddbddcc2',
      'o1occbccoo.',
      'oooccbcco..',
      '.ooccccco.y',
      '...oGoGo..Y',
      '...ooooo...'
    ],
    0,
    [0, 7]
  )
}

/** Asleep: a cardigan loaf (12 x 7) with its head down in front, drawn 22 wide. */
export const SLEEP_BODY: Grid = [
  '...oooooo...',
  '.oodccccdoo.',
  'odccccccccdo',
  'odcccccccccd',
  'occccccccccd',
  'oGGooddddoGo',
  'oooooooooooo'
]
export const SLEEP_W = 22

// ---------- The little robot an agent sends (8 x 10) ----------

export const ROBOT: Grid = [
  '...a....',
  '...o....',
  '.oooooo.',
  'orrrrrro',
  'orqrrqro',
  'orrrrrro',
  '.oooooo.',
  'orRRRRro',
  '.oRRRRo.',
  '.oo..oo.'
]
export const ROBOT_COLORS: Record<string, string> = {
  o: '#1e1622',
  r: '#c2c3c7',
  R: '#83769c',
  q: '#29adff',
  a: '#ff004d'
}

// ---------- Desk lamp (9 x 11) and basin (12 x 5) ----------

export const LAMP: Grid = [
  '..ooooo..',
  '.ottttto.',
  'otttttto.',
  'ooooooooo',
  '...LLL...',
  '....k....',
  '....k....',
  '...k.....',
  '...k.....',
  '..kkkk...',
  '.okkkkko.'
]
export const LAMP_COLORS: Record<string, string> = { o: '#1e1622', t: '#008751', L: '#fff1a8', k: '#5f574f' }

export const BASIN: Grid = ['oooooooooooo', 'owwqqqqqqwwo', 'oskqqqqqqkso', '.osssssssso.', '..oooooooo..']
export const BASIN_COLORS: Record<string, string> = { o: '#1e1622', w: '#c2e6ff', q: '#29adff', s: '#c2c3c7', k: '#83769c' }

// ---------- A 3 x 5 pixel font for the few words and marks it uses ----------

export const FONT: Record<string, Grid> = {
  W: ['x...x', 'x...x', 'x.x.x', 'xx.xx', 'x...x'],
  I: ['xxx', '.x.', '.x.', '.x.', 'xxx'],
  T: ['xxx', '.x.', '.x.', '.x.', '.x.'],
  H: ['x.x', 'x.x', 'xxx', 'x.x', 'x.x'],
  D: ['xx.', 'x.x', 'x.x', 'x.x', 'xx.'],
  R: ['xx.', 'x.x', 'xx.', 'x.x', 'x.x'],
  A: ['.x.', 'x.x', 'xxx', 'x.x', 'x.x'],
  N: ['x..x', 'xx.x', 'x.xx', 'x..x', 'x..x'],
  Z: ['xxx', '..x', '.x.', 'x..', 'xxx'],
  z: ['xxx', '..x', '.x.', 'xxx'],
  '!': ['x', 'x', 'x', '.', 'x'],
  '?': ['xx.', '..x', '.x.', '...', '.x.'],
  '♪': ['.xx', '.x.', '.x.', 'xx.', 'xx.']
}

// ---------- Composition ----------

export const BOX_W = 16
export const BOX_H = 17

export interface Figure {
  w: number
  h: number
  /** colour per pixel, row-major; null is transparent */
  px: (string | null)[]
  /** anchor points in figure pixels: '1' back paw, '2' front paw */
  anchors: Record<string, [number, number]>
}

export interface Layer {
  grid: Grid
  x: number
  y: number
  colors?: Record<string, string>
}

export function compose(layers: Layer[], w = BOX_W, h = BOX_H): Figure {
  const px: (string | null)[] = new Array(w * h).fill(null)
  const anchors: Record<string, [number, number]> = {}
  for (const L of layers) {
    const key = L.colors ?? COLORS
    L.grid.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        const ch = row[i]
        if (ch === '.' || ch === ' ') continue
        const x = L.x + i
        const y = L.y + j
        if (x < 0 || y < 0 || x >= w || y >= h) continue
        if (ch === '1' || ch === '2') anchors[ch] = [x, y]
        px[y * w + x] = key[ch] ?? COLORS[ch] ?? '#ff00ff'
      }
    })
  }
  return { w, h, px, anchors }
}

export function mirror(f: Figure): Figure {
  const px: (string | null)[] = new Array(f.w * f.h).fill(null)
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) px[y * f.w + (f.w - 1 - x)] = f.px[y * f.w + x]
  const anchors: Record<string, [number, number]> = {}
  for (const k in f.anchors) anchors[k] = [f.w - 1 - f.anchors[k][0], f.anchors[k][1]]
  return { w: f.w, h: f.h, px, anchors }
}

/** A grid as a figure on its own, with its own colours. */
export function figureOf(grid: Grid, colors: Record<string, string> = COLORS): Figure {
  const w = Math.max(...grid.map((r) => r.length))
  return compose([{ grid, x: 0, y: 0, colors }], w, grid.length)
}

const cache = new Map<string, Figure>()

/** The raccoon in a pose, composed and cached. */
export function raccoonFigure(body: string, head: string, tail: string, face: 1 | -1, headDy = 0): Figure {
  const k = `${body}|${head}|${tail}|${face}|${headDy}`
  let f = cache.get(k)
  if (f) return f
  if (body === 'sleep') {
    f = compose(
      [
        { grid: SLEEP_BODY, x: 0, y: BOX_H - SLEEP_BODY.length },
        { grid: HEADS[head] ?? HEADS.shut, x: 9, y: BOX_H - 9 }
      ],
      SLEEP_W
    )
  } else {
    const B = BODIES[body] ?? BODIES.stand
    const layers: Layer[] = []
    if (B.tail && tail !== 'none') layers.push({ grid: TAILS[tail] ?? TAILS.up, x: B.tail[0], y: B.tail[1] })
    layers.push({ grid: B.grid, x: B.at[0], y: B.at[1] })
    layers.push({ grid: HEADS[head] ?? HEADS.front, x: B.head[0], y: B.head[1] + headDy })
    if (B.over) layers.push(...B.over)
    f = compose(layers)
  }
  if (face === -1) f = mirror(f)
  cache.set(k, f)
  return f
}
