// The raccoon's timeline: a script is a list of timed steps, run one after another by the brain.
// Each step can set the raccoon's pose, move it, and add props and marks to the scene. Nothing here
// touches the DOM or the clock, so the whole thing runs (and is tested) in plain Node.
import type { Plank, StageGeometry } from '../contracts'

/** Something in the raccoon's paws. `at` is the paw ('1' back, '2' front) or both ('chest'). */
export interface Held {
  k: 'book' | 'card' | 'stamp' | 'hammer' | 'duster' | 'flashlight' | 'broom'
  at: '1' | '2' | 'chest'
  color?: string
  open?: boolean
  flip?: boolean // upside down
  stamped?: boolean
  /** a shelf book's own size (spine width, height), for one pulled off a shelf */
  w?: number
  h?: number
}

/** Something the raccoon puts in the scene for a while. */
export interface Prop {
  k: 'ladder' | 'gap' | 'flatBook' | 'basin' | 'tower' | 'lamp' | 'robot' | 'card' | 'keys' | 'tumble' | 'door' | 'hump' | 'crate' | 'pile' | 'spine'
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
  /** rows at or below this y are hidden (a book dropping into a crate) */
  clip?: number
}

/** Marks drawn over everything: Zzz, sparkles, dust, speech dots, words. */
export interface Fx {
  k: 'glyph' | 'sparkle' | 'dust' | 'drops' | 'bubble' | 'text' | 'glow' | 'lines' | 'wind' | 'stars' | 'beam'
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
  clipX: [number, number] | null // only columns x0..x1 show (peeking round a door)
  hang: boolean // asleep with the tail over a ledge
  rugLift: boolean
  jingle: boolean // the keys swing
  off: boolean // may stand past the scene's edges (coming in from the side)
}

export interface Ctx {
  s: State
  g: StageGeometry
  rng: () => number
  now: number
  night: boolean
  /** The raccoon's reading spot: clear floor, an aisle's mouth in the hall. */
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
  let ceiling = g.floorY - 2000
  if (tops.length) {
    let lo = tops[0].y
    for (const t of tops) {
      if (lo - t.y > 190) break
      lo = Math.min(lo, t.y)
    }
    ceiling = lo - 80
  }
  const keep = (y: number): boolean => y <= g.floorY && y >= ceiling
  return {
    ...g,
    planks: g.planks.filter((p) => keep(p.y)),
    bookcaseTops: g.bookcaseTops.filter((t) => keep(t.y)),
    signs: g.signs.filter((s) => s.y + s.h <= g.floorY + 2 && s.y + s.h >= ceiling),
    cart: g.cart && g.cart.y + g.cart.h <= g.floorY + 8 && g.cart.y >= ceiling ? g.cart : null,
    door: g.door && g.door.y + g.door.h <= g.floorY + 8 && g.door.w >= 8 ? g.door : null,
    bookNear: g.bookNear
  }
}


/** The rig's scale against the first, smaller drawing: offsets written for that are z()'d. */
export const z = (n: number): number => Math.round((n * 4) / 3)
export const HALF = 19 // half the figure's width
export const TALL = 64 // ears to toes: as tall as a book
export const REACH_UP = 60 // a raised front paw is this far above the feet
export const PAW_X = 17 // and this far in front
export const FWD = 28 // a paw held straight out is this far in front, and this far up
export const WALK = 38 // an amble, px/s
export const HURRY = 76

export function clampX(g: StageGeometry, x: number): number {
  if (g.width < HALF * 2) return Math.round(g.width / 2)
  return Math.round(Math.max(HALF, Math.min(g.width - HALF, x)))
}

/** The surface (floor, plank or bookcase top) at height y that contains x, as an x range. */
export function surfaceAt(g: StageGeometry, x: number, y: number): [number, number] {
  if (y === g.floorY) return [HALF, Math.max(HALF, g.width - HALF)]
  for (const p of [...g.planks, ...g.bookcaseTops]) {
    if (p.y === y && x >= p.x0 - 1 && x <= p.x1 + 1) return [Math.min(p.x1, p.x0 + 13), Math.max(p.x0, p.x1 - 13)]
  }
  return [x, x]
}

export const ease = (u: number): number => (u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u))
export const lerp = (a: number, b: number, u: number): number => a + (b - a) * u
export const between = (rng: () => number, a: number, b: number): number => a + rng() * (b - a)
export const pickOf = <T>(rng: () => number, xs: readonly T[]): T => xs[Math.floor(rng() * xs.length) % xs.length]

// ---------- Step builders ----------

type PoseSet = Partial<Pick<State, 'body' | 'head' | 'tail' | 'headDy' | 'dx' | 'dy' | 'face' | 'held' | 'hang' | 'clip' | 'clipX' | 'rugLift' | 'jingle'>>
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

/** Walk along the surface it's on to x (clamped to that surface), about `speed` px/s. `free` walks
 *  past the scene's edges (coming in from the side) and, with `y`, along a slope (out of a doorway). */
export function walk(target: Num, speed = WALK, opts: { carry?: boolean; keepFace?: boolean; free?: boolean; y?: Num; with?: (c: Ctx, x: number) => void } = {}): Step {
  let x0 = 0
  let x1 = 0
  let y0 = 0
  let y1 = 0
  return {
    enter: (c) => {
      x0 = c.s.x
      y0 = c.s.y
      y1 = opts.y === undefined ? y0 : Math.round(val(opts.y, c))
      if (opts.free) x1 = Math.round(val(target, c))
      else {
        const [a, b] = surfaceAt(c.g, c.s.x, c.s.y)
        x1 = Math.round(Math.max(a, Math.min(b, clampX(c.g, val(target, c)))))
      }
      if (x1 !== x0 && !opts.keepFace) c.s.face = x1 > x0 ? 1 : -1
      c.s.head = 'auto'
      c.s.tail = speed > WALK + 5 ? 'out' : 'auto'
      c.s.headDy = 0
      c.s.dx = 0
      c.s.dy = 0
    },
    ms: () => (Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) / speed) * 1000,
    at: (c, t, u) => {
      c.s.x = Math.round(lerp(x0, x1, u))
      c.s.y = Math.round(lerp(y0, y1, u))
      // legs keep pace with the distance covered, a frame every few pixels
      const moved = Math.max(Math.abs(c.s.x - x0), Math.abs(c.s.y - y0))
      const f = Math.floor(moved / 7) % 4
      const moving = x0 !== x1 || y0 !== y1
      if (opts.carry) c.s.body = 'carry'
      else c.s.body = moving ? ['walk1', 'walk2', 'walk3', 'walk2'][f] : 'stand'
      c.s.dy = moving && f % 2 === 1 ? -1 : 0
      c.s.jingle = moving && f >= 2
      if (u >= 1) {
        c.s.body = opts.carry ? 'carry' : 'stand'
        c.s.dy = 0
        c.s.jingle = false
      }
      opts.with?.(c, c.s.x)
    }
  }
}

/** A hop in an arc to (x, y). */
export function hop(tx: Num, ty: Num, h = 16): Step {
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
    ms: () => 380 + Math.abs(y1 - y0) * 6 + Math.abs(x1 - x0) * 4,
    at: (c, _t, u) => {
      c.s.x = Math.round(lerp(x0, x1, u))
      c.s.y = Math.round(lerp(y0, y1, u) - 4 * (h + Math.max(0, y0 - y1) * 0.25) * u * (1 - u))
      c.s.body = u < 0.15 || u > 0.85 ? 'crouch' : u < 0.5 ? 'armsUp' : 'walk1'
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
export function climb(ty: Num, speed = 50): Step {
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
      c.s.body = Math.floor(t / 260) % 2 ? 'climb2' : 'climb1'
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
      if (x + side * 29 < HALF || x + side * 29 > c.g.width - HALF) side = side === 1 ? -1 : 1
      from = clampX(c.g, x - side * 58)
      const lad = ladderOf(c)
      if (lad && Math.abs(lad.x - x) <= 1) return []
      return [walk(x + side * 29)]
    }),
    {
      ms: 800,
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
    walk(() => x, 32, { keepFace: true })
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
      if (x0 + dir * 58 > c.g.width - HALF || x0 + dir * 58 < HALF) dir = -dir
      c.s.body = 'stand'
    },
    at: (c, _t, u) => {
      const lad = ladderOf(c)
      if (!lad) return
      lad.x = Math.round(x0 + dir * 58 * ease(u))
      lad.alpha = 1 - u
      if (u >= 1) c.s.props = c.s.props.filter((p) => p.k !== 'ladder')
    }
  }
}

/** Get from wherever it is to feet height y at x: walk, hop, or fetch the ladder and climb. */
export function goTo(tx: Num, ty: Num, speed = WALK): Step {
  return later((c) => {
    const x = clampX(c.g, val(tx, c))
    const y = Math.min(c.g.floorY, Math.round(val(ty, c)))
    const lad = ladderOf(c)
    if (lad && c.s.clip === null && Math.abs(lad.x - x) <= 1 && Math.abs(c.s.x - x) <= 1 && c.s.y !== c.g.floorY) {
      return [climb(y, speed > WALK ? 80 : 50)] // already on the ladder here
    }
    const [a, b] = surfaceAt(c.g, c.s.x, c.s.y)
    if (c.s.y === y && c.s.clip === null && x >= a && x <= b) return [walk(x, speed)]
    const steps: Step[] = [getDown()]
    const [ta, tb] = surfaceAt(c.g, x, y)
    const real = y === c.g.floorY || tb > ta || c.g.planks.concat(c.g.bookcaseTops).some((p) => p.y === y && x >= p.x0 && x <= p.x1)
    if (y === c.g.floorY) steps.push(walk(x, speed))
    else if (real && c.g.floorY - y <= 48) steps.push(walk(x - 32 * (c.s.x <= x ? 1 : -1), speed), hop(x, y, 13))
    else steps.push(...ladderIn(x, y - 37), climb(y, speed > WALK ? 80 : 50))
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
      const out = cart ? (cart.x + cart.w + HALF + 4 <= g.width - HALF ? cart.x + cart.w + HALF + 4 : cart.x - HALF - 4) : s.x
      return [now((c2) => (c2.s.clip = null)), hop(out, g.floorY, 18)]
    }
    if (s.y === g.floorY) return []
    const lad = ladderOf(c)
    if (lad) {
      const [a, b] = surfaceAt(g, s.x, s.y)
      if (lad.x >= a - 1 && lad.x <= b + 1) return [walk(lad.x, 32), climb(g.floorY), ladderOut()]
    }
    if (g.floorY - s.y <= 53) {
      const dir = s.face
      let x = s.x + dir * 29
      if (x < HALF || x > g.width - HALF) x = s.x - dir * 29
      return [hop(x, g.floorY, 11)]
    }
    return [...ladderIn(s.x, s.y - 37).slice(1), climb(g.floorY), ladderOut()]
  })
}

/** Where to stand so a raised (`up`) or forward front paw lands on (bx, by). */
export function reachSpot(c: Ctx, bx: number, by: number, up: boolean): { x: number; y: number; face: 1 | -1 } {
  const g = c.g
  let face: 1 | -1 = c.s.x <= bx ? 1 : -1
  const reach = up ? PAW_X : FWD
  let x = bx - face * reach
  if (x < HALF || x > g.width - HALF) {
    face = face === 1 ? -1 : 1
    x = bx - face * reach
  }
  // from the floor if it can reach: a raised paw goes REACH_UP up, a forward one FWD
  if (g.floorY - by <= REACH_UP + 3) return { x: clampX(g, x), y: g.floorY, face }
  const lift = up ? REACH_UP : FWD
  const y = Math.min(g.floorY, Math.round(by + lift))
  if (g.floorY - y <= 10) return { x: clampX(g, x), y: g.floorY, face }
  // stand on a bookcase top if there's one just under its feet; never on a plank, among the books: from a
  // plank's height it works off the ladder instead
  const cx = clampX(g, x)
  const under = g.bookcaseTops.filter((p) => cx >= p.x0 + 10 && cx <= p.x1 - 10 && p.y >= y - 8 && p.y <= y + 27)
  if (under.length) return { x: cx, y: under.reduce((a, b) => (Math.abs(a.y - y) <= Math.abs(b.y - y) ? a : b)).y, face }
  return { x: cx, y, face }
}

// ---------- Optional scene details ----------

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/**
 * Details the raccoon can use when the shelf provides them; StageGeometry doesn't carry them (yet),
 * so they're read if present and every bit works without them.
 */
export interface StageExtras {
  rug?: { x0: number; x1: number } // where the rug lies along the floor
  lamp?: Box // a room's floor lamp
  table?: Box // the triage room's table (its top is y)
  crates?: Box[] // the triage room's crates
  /** Click targets to keep clear just now: what's under the pointer, the book card and its book. The brain
   *  fills this in from the host each tick; resting spots keep off them. */
  keepClear?: Box[]
}

export function extrasOf(g: StageGeometry): StageExtras {
  const e = g as StageGeometry & StageExtras
  const okBox = (b: unknown): b is Box => !!b && typeof (b as Box).x === 'number' && typeof (b as Box).y === 'number' && (b as Box).w > 0 && (b as Box).h > 0
  return {
    rug: e.rug && typeof e.rug.x0 === 'number' && e.rug.x1 > e.rug.x0 ? e.rug : undefined,
    lamp: okBox(e.lamp) ? e.lamp : undefined,
    table: okBox(e.table) ? e.table : undefined,
    crates: Array.isArray(e.crates) ? e.crates.filter(okBox) : undefined,
    keepClear: Array.isArray(e.keepClear) ? e.keepClear.filter(okBox) : undefined
  }
}

/** The gaps between bookcases (stack ends in the hall) wide enough to stand in: their centres. */
export function aisles(g: StageGeometry): number[] {
  const tops = [...g.bookcaseTops].sort((a, b) => a.x0 - b.x0)
  const out: number[] = []
  for (let i = 0; i + 1 < tops.length; i++) {
    const a = tops[i].x1
    const b = tops[i + 1].x0
    if (b - a >= HALF * 2 + 4) out.push(Math.round((a + b) / 2))
  }
  return out.filter((x) => x >= HALF && x <= g.width - HALF)
}

/** Would it hide book spines (a low plank's books) or a crate's label, standing on the floor at x? */
export function coversBooks(g: StageGeometry, x: number): boolean {
  const lo = g.floorY - TALL
  const over = (x0: number, x1: number): boolean => x + HALF - 4 > x0 && x - HALF + 4 < x1
  if (g.planks.some((p) => p.y > lo + 8 && p.y <= g.floorY + 2 && over(p.x0, p.x1))) return true
  return (extrasOf(g).crates ?? []).some((k) => k.y + k.h > lo + 8 && k.y < g.floorY && over(k.x, k.x + k.w))
}

/** Would it, standing on the floor at x, cover one of the click targets to keep clear? */
export function coversTargets(g: StageGeometry, x: number): boolean {
  const lo = g.floorY - TALL
  return (extrasOf(g).keepClear ?? []).some((k) => x + HALF > k.x && x - HALF < k.x + k.w && k.y < g.floorY && k.y + k.h > lo)
}

/** The nearest floor spot to x where it hides no books or click targets, keeps off the door and the cart; null
 *  if there is none. */
export function clearSpot(g: StageGeometry, x: number): number | null {
  const blocked = (v: number): boolean =>
    coversBooks(g, v) ||
    coversTargets(g, v) ||
    (!!g.door && v + HALF > g.door.x && v - HALF < g.door.x + g.door.w) ||
    (!!g.cart && v + HALF > g.cart.x && v - HALF < g.cart.x + g.cart.w)
  const x0 = clampX(g, x)
  for (let d = 0; d <= g.width; d += 3) {
    for (const v of [x0 - d, x0 + d]) if (v >= HALF && v <= g.width - HALF && !blocked(v)) return v
  }
  return null
}

