// The raccoon's timeline: a script is a list of timed steps, run one after another by the brain.
// Each step can set the raccoon's pose, move it, and add props and marks to the scene. Nothing here
// touches the DOM or the clock, so the whole thing runs (and is tested) in plain Node.
import type { Plank, StageGeometry } from '../contracts'

/** Something in the raccoon's paws. `at` is the paw ('1' back, '2' front) or both ('chest'). */
export interface Held {
  k: 'book' | 'card' | 'stamp' | 'hammer' | 'duster' | 'flashlight'
  at: '1' | '2' | 'chest'
  color?: string
  open?: boolean
  flip?: boolean // upside down
  stamped?: boolean
}

/** Something the raccoon puts in the scene for a while. */
export interface Prop {
  k: 'ladder' | 'gap' | 'flatBook' | 'basin' | 'tower' | 'lamp' | 'robot' | 'card' | 'keys' | 'tumble'
  x: number
  y: number
  w?: number
  h?: number
  color?: string
  colors?: string[]
  lean?: number
  on?: boolean
  face?: 1 | -1
  n?: number
  alpha?: number
}

/** Marks drawn over everything: Zzz, sparkles, dust, speech dots, words. */
export interface Fx {
  k: 'glyph' | 'sparkle' | 'dust' | 'drops' | 'bubble' | 'text' | 'glow' | 'lines' | 'wind'
  x: number
  y: number
  s?: string
  color?: string
  n?: number
}

export interface State {
  x: number // feet, centre column (art px)
  y: number // feet: the surface it stands on
  face: 1 | -1
  body: string
  head: string // a HEADS name, or 'auto' (front, with blinks) / 'autoRead'
  tail: string // a TAILS name, or 'auto' (with the odd sway)
  headDy: number
  dx: number // a shake, drawn only
  dy: number // a hop or bob, drawn only
  held: Held[]
  props: Prop[]
  fx: Fx[]
  clip: number | null // rows at or below this y are hidden (inside the cart)
  hang: boolean // asleep with the tail over a ledge
  rugLift: boolean
}

export interface Ctx {
  s: State
  g: StageGeometry
  rng: () => number
  now: number
  night: boolean
  /** The rug's centre: the raccoon's reading spot. */
  rugX: number
  /** A plank that appeared recently, for the new-plank reaction. */
  newPlank: Plank | null
  /** Is [x0, x1] at height y clear of the rectangle the raccoon must avoid? */
  clear(x0: number, x1: number, y: number): boolean
}

export type Num = number | ((c: Ctx) => number)
const val = (v: Num, c: Ctx): number => (typeof v === 'function' ? v(c) : v)

export interface Step {
  ms?: Num
  enter?(c: Ctx): void
  at?(c: Ctx, t: number, u: number): void
  exit?(c: Ctx): void
  /** Replaced, when reached, by the steps it returns (plans that depend on where the raccoon is by then). */
  expand?(c: Ctx): Step[]
}

export function duration(st: Step, c: Ctx): number {
  return Math.max(0, Math.round(val(st.ms ?? 0, c)))
}

// ---------- Geometry helpers ----------

/**
 * The part of the scene the raccoon lives in: the floor it walks on and the bookcases standing on
 * it. A shelf with several rows stacked down the page has planks above and below; those on other
 * floors are left out, so it never fetches a ladder up through someone else's floor.
 */
export function ownFloor(g: StageGeometry): StageGeometry {
  const tops = g.bookcaseTops.filter((t) => t.y < g.floorY).sort((a, b) => b.y - a.y)
  let ceiling = g.floorY - 220
  if (tops.length) {
    let lo = tops[0].y
    for (const t of tops) {
      if (lo - t.y > 40) break
      lo = Math.min(lo, t.y)
    }
    ceiling = lo - 24
  }
  const keep = (y: number): boolean => y <= g.floorY && y >= ceiling
  return {
    ...g,
    planks: g.planks.filter((p) => keep(p.y)),
    bookcaseTops: g.bookcaseTops.filter((t) => keep(t.y)),
    signs: g.signs.filter((s) => keep(s.y + s.h) && s.y >= ceiling - 10),
    cart: g.cart && g.cart.y + g.cart.h <= g.floorY + 2 && g.cart.y >= ceiling ? g.cart : null,
    bookNear: g.bookNear
  }
}


export const HALF = 8 // half the figure's width
export const REACH_UP = 13 // a raised front paw is this far above the feet
export const PAW_X = 5 // and this far in front

export function clampX(g: StageGeometry, x: number): number {
  if (g.width < HALF * 2) return Math.round(g.width / 2)
  return Math.round(Math.max(HALF, Math.min(g.width - HALF, x)))
}

/** The surface (floor, plank or bookcase top) at height y that contains x, as an x range. */
export function surfaceAt(g: StageGeometry, x: number, y: number): [number, number] {
  if (y === g.floorY) return [HALF, Math.max(HALF, g.width - HALF)]
  for (const p of [...g.planks, ...g.bookcaseTops]) {
    if (p.y === y && x >= p.x0 - 1 && x <= p.x1 + 1) return [Math.min(p.x1, p.x0 + 6), Math.max(p.x0, p.x1 - 6)]
  }
  return [x, x]
}

export const ease = (u: number): number => (u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u))
export const lerp = (a: number, b: number, u: number): number => a + (b - a) * u
export const between = (rng: () => number, a: number, b: number): number => a + rng() * (b - a)
export const pickOf = <T>(rng: () => number, xs: readonly T[]): T => xs[Math.floor(rng() * xs.length) % xs.length]

// ---------- Step builders ----------

type PoseSet = Partial<Pick<State, 'body' | 'head' | 'tail' | 'headDy' | 'dx' | 'dy' | 'face' | 'held' | 'hang' | 'clip' | 'rugLift'>>
type PoseFn = (c: Ctx, t: number, u: number) => void

/** Hold a pose for a while; `fn` may animate it. */
export function pose(ms: Num, set: PoseSet, fn?: PoseFn): Step {
  return {
    ms,
    enter: (c) => {
      c.s.dx = 0
      c.s.dy = 0
      c.s.headDy = 0
      Object.assign(c.s, set)
    },
    at: fn
  }
}

/** Do something at once. */
export function now(fn: (c: Ctx) => void): Step {
  return { ms: 0, enter: fn }
}

/** Plan the next steps when they're reached. */
export function later(fn: (c: Ctx) => Step[]): Step {
  return { expand: fn }
}

/** Cycle through poses, `every` ms each. */
export function cycle(ms: Num, every: number, frames: PoseSet[], base: PoseSet = {}, fn?: PoseFn): Step {
  return pose(ms, { ...base, ...frames[0] }, (c, t, u) => {
    Object.assign(c.s, frames[Math.floor(t / every) % frames.length])
    fn?.(c, t, u)
  })
}

/** Walk along the surface it's on to x (clamped to that surface), about `speed` px/s. */
export function walk(target: Num, speed = 13, opts: { carry?: boolean; keepFace?: boolean; with?: (c: Ctx, x: number) => void } = {}): Step {
  let x0 = 0
  let x1 = 0
  return {
    enter: (c) => {
      const [a, b] = surfaceAt(c.g, c.s.x, c.s.y)
      x0 = c.s.x
      x1 = Math.round(Math.max(a, Math.min(b, clampX(c.g, val(target, c)))))
      if (x1 !== x0 && !opts.keepFace) c.s.face = x1 > x0 ? 1 : -1
      c.s.head = 'auto'
      c.s.tail = speed > 14 ? 'out' : 'auto'
      c.s.headDy = 0
      c.s.dx = 0
      c.s.dy = 0
    },
    ms: () => (Math.abs(x1 - x0) / speed) * 1000,
    at: (c, t, u) => {
      c.s.x = Math.round(lerp(x0, x1, u))
      // legs keep pace with the distance covered, a frame every few pixels
      const f = Math.floor(Math.abs(c.s.x - x0) / Math.max(2, Math.round(speed / 5))) % 4
      if (opts.carry) c.s.body = 'carry'
      else c.s.body = x0 === x1 ? 'stand' : ['walk1', 'stand', 'walk2', 'stand'][f]
      c.s.dy = x0 !== x1 && f % 2 === 0 ? -1 : 0
      if (u >= 1) {
        c.s.body = opts.carry ? 'carry' : 'stand'
        c.s.dy = 0
      }
      opts.with?.(c, c.s.x)
    }
  }
}

/** A hop in an arc to (x, y). */
export function hop(tx: Num, ty: Num, h = 5): Step {
  let x0 = 0
  let y0 = 0
  let x1 = 0
  let y1 = 0
  return {
    enter: (c) => {
      x0 = c.s.x
      y0 = c.s.y
      x1 = clampX(c.g, val(tx, c))
      y1 = Math.round(val(ty, c))
      if (x1 !== x0) c.s.face = x1 > x0 ? 1 : -1
      c.s.body = 'walk1'
      c.s.tail = 'out'
      c.s.dy = 0
    },
    ms: () => 300 + Math.abs(y1 - y0) * 14 + Math.abs(x1 - x0) * 8,
    at: (c, _t, u) => {
      c.s.x = Math.round(lerp(x0, x1, u))
      c.s.y = Math.round(lerp(y0, y1, u) - 4 * (h + Math.max(0, y0 - y1) * 0.25) * u * (1 - u))
      c.s.body = u < 0.15 || u > 0.85 ? 'stand' : 'walk1'
      if (u >= 1) {
        c.s.y = y1
        c.s.body = 'stand'
        c.s.tail = 'auto'
      }
    }
  }
}

export function ladderOf(c: Ctx): Prop | undefined {
  return c.s.props.find((p) => p.k === 'ladder')
}

/** Climb the ladder (which must be at the raccoon's x) to feet height y. */
export function climb(ty: Num, speed = 15): Step {
  let y0 = 0
  let y1 = 0
  return {
    enter: (c) => {
      y0 = c.s.y
      y1 = Math.round(Math.min(c.g.floorY, val(ty, c)))
      c.s.tail = 'low'
      c.s.head = 'auto'
      c.s.dy = 0
    },
    ms: () => (Math.abs(y1 - y0) / speed) * 1000,
    at: (c, t, u) => {
      c.s.y = Math.round(lerp(y0, y1, u))
      c.s.body = Math.floor(t / 220) % 2 ? 'climb2' : 'climb1'
      if (u >= 1) c.s.body = 'climb1'
    }
  }
}

/** Fetch the rolling ladder to x, reaching up to `top`; it slides in from the side. */
export function ladderIn(lx: Num, top: Num): Step[] {
  let x = 0
  let side: 1 | -1 = 1
  let from = 0
  return [
    later((c) => {
      x = clampX(c.g, val(lx, c))
      side = c.s.x <= x ? -1 : 1 // the side the raccoon stands on
      if (x + side * 8 < HALF || x + side * 8 > c.g.width - HALF) side = side === 1 ? -1 : 1
      from = clampX(c.g, x - side * 18)
      const lad = ladderOf(c)
      if (lad && Math.abs(lad.x - x) <= 1) return []
      return [walk(x + side * 8)]
    }),
    {
      ms: 650,
      enter: (c) => {
        const top0 = Math.max(0, Math.round(val(top, c)))
        c.s.props = c.s.props.filter((p) => p.k !== 'ladder')
        c.s.props.push({ k: 'ladder', x: from, y: top0, alpha: 0 })
        c.s.face = side === 1 ? -1 : 1
        c.s.body = 'push'
        c.s.head = 'auto'
      },
      at: (c, _t, u) => {
        const lad = ladderOf(c)
        if (!lad) return
        lad.x = Math.round(lerp(from, x, ease(u)))
        lad.alpha = Math.min(1, u * 2.5)
      }
    },
    walk(() => x, 10, { keepFace: true })
  ]
}

/** Roll the ladder away and fade it out. */
export function ladderOut(): Step {
  let x0 = 0
  let dir = 1
  return {
    ms: 600,
    enter: (c) => {
      const lad = ladderOf(c)
      x0 = lad?.x ?? 0
      dir = c.s.x <= x0 ? 1 : -1
      if (x0 + dir * 18 > c.g.width - HALF || x0 + dir * 18 < HALF) dir = -dir
      c.s.body = 'stand'
    },
    at: (c, _t, u) => {
      const lad = ladderOf(c)
      if (!lad) return
      lad.x = Math.round(x0 + dir * 18 * ease(u))
      lad.alpha = 1 - u
      if (u >= 1) c.s.props = c.s.props.filter((p) => p.k !== 'ladder')
    }
  }
}

/** Get from wherever it is to feet height y at x: walk, hop, or fetch the ladder and climb. */
export function goTo(tx: Num, ty: Num, speed = 13): Step {
  return later((c) => {
    const x = clampX(c.g, val(tx, c))
    const y = Math.min(c.g.floorY, Math.round(val(ty, c)))
    const lad = ladderOf(c)
    if (lad && c.s.clip === null && Math.abs(lad.x - x) <= 1 && Math.abs(c.s.x - x) <= 1 && c.s.y !== c.g.floorY) {
      return [climb(y, speed > 13 ? 24 : 15)] // already on the ladder here
    }
    const [a, b] = surfaceAt(c.g, c.s.x, c.s.y)
    if (c.s.y === y && c.s.clip === null && x >= a && x <= b) return [walk(x, speed)]
    const steps: Step[] = [getDown()]
    const [ta, tb] = surfaceAt(c.g, x, y)
    const real = y === c.g.floorY || tb > ta || c.g.planks.concat(c.g.bookcaseTops).some((p) => p.y === y && x >= p.x0 && x <= p.x1)
    if (y === c.g.floorY) steps.push(walk(x, speed))
    else if (real && c.g.floorY - y <= 12) steps.push(walk(x - 9 * (c.s.x <= x ? 1 : -1), speed), hop(x, y, 4))
    else steps.push(...ladderIn(x, y - 10), climb(y, speed > 13 ? 24 : 15))
    return steps
  })
}

/** Back down to the floor, by the ladder if one's here, by a hop if it's low, else fetch the ladder. */
export function getDown(): Step {
  return later((c) => {
    const s = c.s
    const g = c.g
    if (s.clip !== null) {
      const cart = g.cart
      const out = cart ? (cart.x - HALF - 2 >= HALF ? cart.x - HALF - 2 : cart.x + cart.w + HALF + 2) : s.x
      return [now((c2) => (c2.s.clip = null)), hop(out, g.floorY, 6)]
    }
    if (s.y === g.floorY) return []
    const lad = ladderOf(c)
    if (lad) {
      const [a, b] = surfaceAt(g, s.x, s.y)
      if (lad.x >= a - 1 && lad.x <= b + 1) return [walk(lad.x, 10), climb(g.floorY), ladderOut()]
    }
    if (g.floorY - s.y <= 14) {
      const dir = s.face
      let x = s.x + dir * 8
      if (x < HALF || x > g.width - HALF) x = s.x - dir * 8
      return [hop(x, g.floorY, 4)]
    }
    return [...ladderIn(s.x, s.y - 10).slice(1), climb(g.floorY), ladderOut()]
  })
}

/** Where to stand so a raised (`up`) or forward front paw lands on (bx, by). */
export function reachSpot(c: Ctx, bx: number, by: number, up: boolean): { x: number; y: number; face: 1 | -1 } {
  const g = c.g
  let face: 1 | -1 = c.s.x <= bx ? 1 : -1
  let x = bx - face * PAW_X
  if (x < HALF || x > g.width - HALF) {
    face = face === 1 ? -1 : 1
    x = bx - face * PAW_X
  }
  // from the floor if it can reach: a raised paw goes 13 px up, a forward one about 5
  if (g.floorY - by <= REACH_UP + 3) return { x: clampX(g, x), y: g.floorY, face }
  const lift = up ? REACH_UP : 5
  const y = Math.min(g.floorY, Math.round(by + lift))
  if (g.floorY - y <= 4) return { x: clampX(g, x), y: g.floorY, face }
  // stand on a plank or bookcase top if there's one just under its feet
  const cx = clampX(g, x)
  const under = [...g.planks, ...g.bookcaseTops].filter((p) => cx >= p.x0 + 4 && cx <= p.x1 - 4 && p.y >= y - 3 && p.y <= y + 8)
  if (under.length) return { x: cx, y: under.reduce((a, b) => (Math.abs(a.y - y) <= Math.abs(b.y - y) ? a : b)).y, face }
  return { x: cx, y, face }
}
