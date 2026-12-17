// What the raccoon gets up to: pottering, the idle shenanigans, and its reactions to the library.
// Each returns a script (a list of steps), or null when the scene doesn't allow it (no planks to
// climb, no cart to hide in, the wrong room). Books it handles are only drawn: nothing here changes
// any data.
import type { Plank, RaccoonEvent, StageGeometry } from '../contracts'
import type { Item } from '../../../shared/types'
import {
  Box,
  Ctx,
  FWD,
  Fx,
  HALF,
  HURRY,
  Held,
  Prop,
  REACH_UP,
  Step,
  TALL,
  WALK,
  aisles,
  between,
  clampX,
  clearSpot,
  climb,
  coversBooks,
  cycle,
  extrasOf,
  getDown,
  goTo,
  hop,
  ladderIn,
  ladderOf,
  ladderOut,
  later,
  lerp,
  now,
  pickOf,
  pose,
  reachSpot,
  surfaceAt,
  walk,
  z
} from './steps'

export type Script = { name: string; kind: 'potter' | 'bit' | 'reaction' | 'aside'; steps: Step[] }
export type Plan = (c: Ctx) => Step[] | null
type Scene = StageGeometry['scene']

// Spine colours for books it brings itself.
export const SPINES = ['#7c3632', '#36604a', '#30446c', '#b28c3e', '#326e70', '#64426a', '#a25836', '#72703e', '#566480', '#aa6c6a', '#4a5836', '#845e3a', '#788e72', '#702a44', '#d6c6a4', '#8c9eb0']

/** A shelf book's cloth colour: the same muted bookcloth and key hash the shelf uses (shelf/palette.ts). */
export function spineOf(item: { key: string }): string {
  let h = 2166136261
  for (let i = 0; i < item.key.length; i++) h = Math.imul(h ^ item.key.charCodeAt(i), 16777619)
  return SPINES[(h >>> 0) % SPINES.length]
}

const RED = '#e0303a'
const YELLOW = '#ffec27'
const CREAM = '#fff1e8'

// ---------- helpers ----------

/** A mark over its head ('!', '?', a note). */
const mark = (c: Ctx, s: string, color = CREAM, dy = 0): Fx => ({ k: 'glyph', s, x: c.s.x + c.s.face * z(8) - 3, y: c.s.y - TALL - 14 + dy, color })
const headTop = (c: Ctx): number => c.s.y - TALL

function book(color: string, at: Held['at'] = 'chest', extra: Partial<Held> = {}): Held {
  return { k: 'book', at, color, ...extra }
}

type Found = { x: number; y: number; w: number; h: number; item: Item; plank: Plank }

/** A book on some plank, for pulling out or dusting. Prefers low, reachable planks. */
function findBook(c: Ctx, want?: (it: Item) => boolean): Found | null {
  const g = c.g
  const planks = g.planks.filter((p) => p.x1 - p.x0 >= 24 && p.y <= g.floorY)
  if (!planks.length) return null
  planks.sort((a, b) => b.y - a.y)
  const found: Found[] = []
  for (const p of planks.slice(0, 6)) {
    for (let k = 0; k < 6; k++) {
      const x = Math.round(between(c.rng, p.x0 + 6, p.x1 - 6))
      const b = g.bookNear(x, p.y)
      if (!b || b.h <= 0 || b.w <= 0) continue
      if (want && !want(b.item)) continue
      if (b.x + b.w / 2 < HALF + 24 || b.x + b.w / 2 > g.width - HALF - 24) continue
      if (!c.clear(b.x - 4, b.x + b.w + 4, p.y)) continue
      found.push({ ...b, plank: p })
    }
    if (found.length >= 3) break
  }
  if (!found.length) return null
  return pickOf(c.rng, found)
}

/** Rows of planks at the same height, merged across bookcases. */
function rows(g: StageGeometry): Plank[] {
  const by = new Map<number, Plank>()
  for (const p of g.planks) {
    const r = by.get(p.y)
    if (!r) by.set(p.y, { ...p })
    else {
      r.x0 = Math.min(r.x0, p.x0)
      r.x1 = Math.max(r.x1, p.x1)
    }
  }
  return [...by.values()]
}

/** A free spot on the floor near x with room for something `w` wide on the side it faces. */
function floorSpot(c: Ctx, x: number, w: number): { x: number; face: 1 | -1 } {
  const g = c.g
  let face: 1 | -1 = x < g.width / 2 ? 1 : -1
  let px = clearSpot(g, x) ?? clampX(g, x)
  const need = HALF + w
  if (face === 1 && px + need > g.width - 2) px = clampX(g, g.width - 2 - need)
  if (face === -1 && px - need < 2) px = clampX(g, 2 + need)
  if (px + face * need < 1 || px + face * need > g.width - 1) face = face === 1 ? -1 : 1
  return { x: px, face }
}

const face = (f: 1 | -1 | ((c: Ctx) => 1 | -1)): Step => now((c) => (c.s.face = typeof f === 'function' ? f(c) : f))
const turn = (): Step => face((c) => (c.s.face === 1 ? -1 : 1))
const wipe = (c: Ctx): void => {
  c.s.held = []
}
const drop = (k: Prop['k']) => (c: Ctx) => (c.s.props = c.s.props.filter((p) => p.k !== k))
const sparkleAt = (x: number, y: number, t: number, every = 180): Fx => ({ k: 'sparkle', x, y, n: Math.floor(t / every) })

/** It noticed: a little start, with a '!' over its head. */
const notice = (): Step =>
  pose(600, { body: 'stand', head: 'wide', tail: 'up' }, (c, t) => {
    c.s.dy = t < 180 ? -4 : t < 280 ? -2 : 0
    c.s.fx = [mark(c, '!', YELLOW)]
  })

/** A happy little nod. */
const nod = (ms = 900): Step => pose(ms, { body: 'stand', head: 'shut' }, (c, t) => (c.s.headDy = Math.floor(t / 250) % 2))

// ---------- pottering ----------

export function potter(c: Ctx): Script {
  const r = c.rng()
  const g = c.g
  const steps: Step[] = []
  if (c.s.y !== g.floorY || c.s.clip !== null) steps.push(getDown())
  if (r < 0.34) {
    // wander somewhere, avoiding the book under the pointer, and not to stand in front of the books
    let x = c.s.x
    let best = -1
    for (let k = 0; k < 10; k++) {
      const t = clampX(g, c.s.x + (c.rng() < 0.5 ? -1 : 1) * between(c.rng, 30, 160))
      if (!c.clear(Math.min(t, c.s.x) - HALF, Math.max(t, c.s.x) + HALF, g.floorY)) continue
      const score = coversBooks(g, t) ? 0 : 1
      if (score > best) (best = score), (x = t)
      if (score === 1) break
    }
    if (best === 0) x = clearSpot(g, x) ?? x
    steps.push(walk(x, z(24)), pose(between(c.rng, 1500, 4000), { body: 'stand', head: 'auto', tail: 'auto' }))
    return { name: 'wander', kind: 'potter', steps }
  }
  // anything done standing still, done where it hides no books
  const spot = coversBooks(g, c.s.x) ? clearSpot(g, c.s.x) : null
  if (spot !== null && Math.abs(spot - c.s.x) <= 220) steps.push(walk(spot, z(24)))
  if (r < 0.5) {
    steps.push(
      pose(1000, { body: 'stand', head: 'side', tail: 'auto' }),
      pose(900, { body: 'stand', head: 'back', tail: 'auto' }),
      turn(),
      pose(900, { body: 'stand', head: 'side', tail: 'auto' }),
      pose(800, { body: 'stand', head: 'auto', tail: 'auto' })
    )
    return { name: 'look-around', kind: 'potter', steps }
  }
  if (r < 0.68) {
    steps.push(
      pose(between(c.rng, 5000, 11000), { body: 'sit', head: 'auto', tail: 'auto' }, (c2, t) => {
        // the odd scratch behind the ear
        const k = Math.floor(t / 2600) % 4
        c2.s.body = k === 2 && t % 2600 < 900 ? 'sitWave' : 'sit'
        if (c2.s.body === 'sitWave') c2.s.head = 'shut'
      })
    )
    return { name: 'sit', kind: 'potter', steps }
  }
  return { name: 'read', kind: 'potter', steps: [...steps, ...readSteps(c, between(c.rng, 10000, 22000))] }
}

/** Sit at its reading spot and read its own book; at night, by a desk lamp it brings. Now and then
 *  the book is upside down until it notices. */
function readSteps(c: Ctx, ms: number): Step[] {
  const color = pickOf(c.rng, SPINES)
  const upside = c.rng() < 0.35
  let side: 1 | -1 = 1
  return [
    walk((c2) => c2.rugX, z(24)),
    later((c2) => {
      side = c2.s.x + z(30) < c2.g.width ? 1 : -1
      if (!c2.night) return []
      return [
        now((c3) => {
          c3.s.face = side
          c3.s.props.push({ k: 'lamp', x: clampX(c3.g, c3.s.x + side * z(24)), y: c3.g.floorY, on: false })
        }),
        pose(500, { body: 'front', head: 'auto' }),
        now((c3) => {
          const l = c3.s.props.find((p) => p.k === 'lamp')
          if (l) l.on = true
        })
      ]
    }),
    face(() => (side === 1 ? -1 : 1)),
    pose(ms, { body: 'sitHold', head: 'autoRead', tail: 'curl', held: [book(color, 'chest', { open: true, flip: upside })] }, (c2, t) => {
      const h = c2.s.held[0]
      if (!h) return
      if (upside && t > 3500 && t < 5200) {
        // ...wait
        c2.s.head = t < 4300 ? 'squint' : 'wide'
        c2.s.fx = t > 4300 ? [mark(c2, '!', YELLOW)] : []
        return
      }
      if (upside && t >= 5200 && t < 5700) {
        h.flip = false
        c2.s.head = 'shut'
        c2.s.fx = []
        return
      }
      c2.s.head = 'autoRead'
      c2.s.fx = []
      // turning a page every so often
      h.open = t % 4200 < 3900
    }),
    now((c2) => {
      wipe(c2)
      drop('lamp')(c2)
    })
  ]
}

/** Pottering, by name, for the lab. */
export const POTTER: Record<string, Plan> = { read: (c) => readSteps(c, 20000) }

// ---------- idle shenanigans ----------

export const BIT_NAMES = ['ladder', 'book-swap', 'nap', 'dust', 'lamp', 'wash', 'tower', 'peek', 'hide', 'stamp', 'night', 'sweep', 'ruck', 'roll', 'peer', 'sort'] as const
export type BitName = (typeof BIT_NAMES)[number]

const ALL: Scene[] = ['hall', 'room', 'triage']
/** Where each bit makes sense. */
export const BIT_SCENES: Record<BitName, readonly Scene[]> = {
  ladder: ['room'],
  'book-swap': ['room'],
  nap: ['room', 'triage'],
  dust: ['room'],
  lamp: ['room'],
  wash: ALL,
  tower: ALL,
  peek: ['hall'],
  hide: ['hall'],
  stamp: ALL,
  night: ALL,
  sweep: ['hall'],
  ruck: ['hall'],
  roll: ['hall'],
  peer: ['hall'],
  sort: ['triage']
}

export const BITS: Record<BitName, Plan> = {
  // push the rolling ladder along a row and ride it
  ladder: (c) => {
    const g = c.g
    const cand = rows(g).filter((r) => r.x1 - r.x0 >= 140 && g.floorY - r.y >= 40)
    if (!cand.length) return null
    const row = pickOf(c.rng, cand)
    const dir: 1 | -1 = Math.abs(c.s.x - row.x0) <= Math.abs(c.s.x - row.x1) ? 1 : -1
    const a = clampX(g, dir === 1 ? row.x0 + 18 : row.x1 - 18)
    const b = clampX(g, dir === 1 ? row.x1 - 18 : row.x0 + 18)
    if (Math.abs(b - a) < 90) return null
    const top = Math.max(4, row.y - z(34))
    const rung = Math.max(top + 40, g.floorY - z(22))
    let x0 = 0
    let x1 = 0
    return [
      getDown(),
      ...ladderIn(a, top),
      // push it along a little, then hop on
      now((c2) => (c2.s.x = clampX(g, a - dir * z(20)))),
      {
        enter: (c2) => {
          x0 = c2.s.x
          c2.s.face = dir
          c2.s.head = 'squint'
          c2.s.tail = 'out'
        },
        ms: 1600,
        at: (c2, t, u) => {
          c2.s.x = Math.round(x0 + dir * z(30) * u)
          c2.s.body = 'push'
          c2.s.dy = Math.floor(t / 200) % 2 ? -1 : 0
          const lad = ladderOf(c2)
          if (lad) lad.x = c2.s.x + dir * z(20)
        }
      },
      later((c2) => {
        const lad = ladderOf(c2)
        return lad ? [hop(lad.x, rung, 11)] : []
      }),
      {
        enter: (c2) => {
          x0 = c2.s.x
          x1 = b
          c2.s.face = dir
        },
        ms: () => (Math.abs(x1 - x0) / 80) * 1000 + 400,
        at: (c2, t, u) => {
          const k = 1 - (1 - u) * (1 - u)
          c2.s.x = Math.round(lerp(x0, x1, k))
          c2.s.body = 'ride'
          c2.s.tail = 'out'
          c2.s.head = u > 0.85 ? 'happy' : 'side'
          const lad = ladderOf(c2)
          if (lad) lad.x = c2.s.x
          c2.s.fx = u < 0.85 ? [{ k: 'wind', x: c2.s.x - dir * z(26), y: c2.s.y - z(34), n: Math.floor(t / 150) % 2, s: dir === 1 ? 'r' : 'l' }] : []
        }
      },
      pose(900, { body: 'climb1', head: 'happy', tail: 'auto' }, (c2, t) => (c2.s.fx = t < 600 ? [sparkleAt(c2.s.x + dir * z(16), c2.s.y - z(44), t, 200)] : [])),
      climb(() => g.floorY),
      ladderOut(),
      pose(1200, { body: 'stand', head: 'auto', tail: 'auto' })
    ]
  },

  // pull a book out, read it upside down, put it back in the wrong place, notice, swap it back
  'book-swap': (c) => {
    const b = findBook(c)
    if (!b) return null
    const color = spineOf(b.item)
    const by = b.y + Math.round(b.h / 2)
    const spot = reachSpot(c, b.x + b.w / 2, by, false)
    // the wrong place: lying across the tops of its neighbours a few books along
    const p = b.plank
    const along = Math.max(26, b.w + 8)
    let wx = b.x + b.w / 2 + (spot.face === 1 ? along : -along)
    if (wx < p.x0 + 12 || wx > p.x1 - 12) wx = b.x + b.w / 2 - (spot.face === 1 ? along : -along)
    // across the tops of its neighbours on the same plank, or flat on the plank if there are none there
    const nb = c.g.bookNear(Math.round(wx), p.y)
    const onPlank = nb && Math.abs(nb.y + nb.h - p.y) <= 2 && nb.x <= wx + 4 && nb.x + nb.w >= wx - 4 && nb.item.key !== b.item.key
    const thick = Math.max(6, Math.min(10, Math.round(b.w / 3)))
    const wy = onPlank ? nb.y - thick : p.y - thick
    const ww = Math.max(18, Math.min(b.h - 6, p.x1 - p.x0 - 8))
    const wrong: Prop = { k: 'flatBook', x: Math.round(Math.max(p.x0 + 2, Math.min(p.x1 - 2 - ww, wx - ww / 2))), y: wy, w: ww, h: thick, color }
    const gap: Prop = { k: 'gap', x: b.x, y: b.y, w: b.w, h: b.h }
    const theBook = (at: Held['at'], extra: Partial<Held> = {}): Held => book(color, at, { w: b.w, h: b.h, ...extra })
    return [
      goTo(spot.x, spot.y),
      face(spot.face),
      pose(700, { body: 'front', head: 'side', tail: 'auto' }),
      now((c2) => {
        c2.s.props.push(gap)
        c2.s.held = [theBook('2')]
      }),
      pose(500, { body: 'carry', head: 'auto', held: [theBook('chest')] }),
      // step back and read it, upside down
      later((c2) => (c2.s.y === c2.g.floorY ? [walk(spot.x - spot.face * z(34), z(24), { carry: true })] : [turn()])),
      pose(5200, { body: 'carry', head: 'autoRead', held: [book(color, 'chest', { open: true, flip: true })] }, (c2, t) => {
        c2.s.fx = t > 2600 && t < 3800 ? [mark(c2, '?')] : []
        c2.s.headDy = t > 2600 && t < 3800 ? 1 : 0
      }),
      later((c2) => (c2.s.x !== spot.x ? [walk(spot.x, z(24), { carry: true })] : [])),
      face(spot.face),
      // back on the shelf, in the wrong place
      pose(500, { body: 'front', head: 'auto', held: [theBook('2')] }),
      now((c2) => {
        c2.s.held = []
        c2.s.props.push(wrong)
      }),
      pose(900, { body: 'stand', head: 'shut' }),
      later((c2) => (c2.s.y === c2.g.floorY ? [walk(spot.x - spot.face * z(30), z(24))] : [turn()])),
      pose(700, { body: 'stand', head: 'auto' }),
      // ...notices
      face(spot.face),
      pose(1300, { body: 'stand', head: 'wide' }, (c2, t) => {
        c2.s.fx = [mark(c2, '!', YELLOW)]
        c2.s.dy = t < 150 ? -3 : 0
      }),
      later((c2) => (c2.s.x !== spot.x ? [walk(spot.x, z(40))] : [])),
      face(spot.face),
      pose(500, { body: 'front', head: 'auto' }),
      now((c2) => {
        c2.s.props = c2.s.props.filter((q) => q !== wrong)
        c2.s.held = [theBook('2')]
      }),
      pose(500, { body: 'carry', head: 'auto', held: [theBook('chest')] }),
      pose(500, { body: 'front', head: 'auto', held: [theBook('2')] }),
      now((c2) => {
        c2.s.held = []
        c2.s.props = c2.s.props.filter((q) => q !== gap)
      }),
      nod(),
      getDown()
    ]
  },

  // nap on top of a bookcase with the tail hanging over the edge
  nap: (c) => {
    const g = c.g
    const tops = g.bookcaseTops.filter((t) => t.x1 - t.x0 >= 64 && t.y < g.floorY - 10)
    if (!tops.length) return null
    const t = pickOf(c.rng, tops)
    // sleep at one end with the tail over the edge; the ladder goes at the other end
    const left = c.rng() < 0.5
    const sx = left ? Math.max(t.x0 + 28, HALF + 10) : Math.min(t.x1 - 28, g.width - HALF - 10)
    const lx = left ? Math.min(t.x1 - 18, sx + 52) : Math.max(t.x0 + 18, sx - 52)
    const ms = between(c.rng, 25000, 40000)
    return [
      goTo(lx, t.y),
      walk(sx, z(20)),
      face(left ? 1 : -1),
      pose(1200, { body: 'armsUp', head: 'ahh', tail: 'auto' }),
      pose(900, { body: 'sit', head: 'sleep', tail: 'auto' }),
      pose(ms, { body: 'sleep', head: 'sleep', tail: 'none', hang: true }, (c2, tt) => {
        const n = Math.floor(tt / 1100) % 4
        c2.s.tail = Math.floor(tt / 1100) % 7 === 5 ? 'hangSway' : 'none'
        const [hx, hy] = [c2.s.x + c2.s.face * z(16), c2.s.y - z(28)]
        const fx: Fx[] = []
        if (n >= 1) fx.push({ k: 'glyph', s: 'z', x: hx, y: hy, color: CREAM })
        if (n >= 2) fx.push({ k: 'glyph', s: 'z', x: hx + c2.s.face * z(7), y: hy - z(10), color: CREAM })
        if (n >= 3) fx.push({ k: 'glyph', s: 'Z', x: hx + c2.s.face * z(12), y: hy - z(22), color: CREAM })
        c2.s.fx = fx
      }),
      pose(1300, { body: 'armsUp', head: 'ahh', hang: false, tail: 'auto' }),
      pose(600, { body: 'stand', head: 'blink' }),
      getDown()
    ]
  },

  // dust a never-opened spine, and sneeze
  dust: (c) => {
    const b = findBook(c, (it) => !it.opened) ?? findBook(c)
    if (!b) return null
    const bx = b.x + Math.round(b.w / 2)
    const by = b.y + Math.round(b.h / 3)
    const spot = reachSpot(c, bx, by, false)
    return [
      goTo(spot.x, spot.y),
      face(spot.face),
      cycle(2800, 260, [{ body: 'front' }, { body: 'point' }], { head: 'squint', tail: 'auto', held: [{ k: 'duster', at: '2' }] }, (c2, t) => {
        c2.s.fx = [{ k: 'dust', x: bx, y: by, n: Math.floor(t / 260) }]
      }),
      pose(900, { body: 'stand', head: 'sniff', held: [{ k: 'duster', at: '2' }] }, (c2, t) => (c2.s.headDy = t > 450 ? -1 : 0)),
      pose(700, { body: 'stand', head: 'ahh', held: [{ k: 'duster', at: '2' }] }, (c2, t) => (c2.s.headDy = t > 350 ? -2 : -1)),
      pose(1000, { body: 'stand', head: 'squint', held: [{ k: 'duster', at: '2' }] }, (c2, t) => {
        c2.s.dy = t < 150 ? -3 : 0
        c2.s.dx = t < 300 ? -c2.s.face * z(2) : 0
        c2.s.headDy = t < 300 ? 2 : 0
        c2.s.fx = [
          { k: 'dust', x: c2.s.x + c2.s.face * z(20), y: c2.s.y - z(30), n: 10 + Math.floor(t / 200) },
          sparkleAt(c2.s.x + c2.s.face * z(14), c2.s.y - z(34), t, 150)
        ]
      }),
      pose(900, { body: 'front', head: 'blink', held: [] }),
      pose(600, { body: 'stand', head: 'auto' }),
      getDown()
    ]
  },

  // read under the lamp, nod off, drop the book, wake with a start, pretend nothing happened
  lamp: (c) => {
    const g = c.g
    const L = extrasOf(g).lamp
    const color = pickOf(c.rng, SPINES)
    const own = !L
    const lampX = L ? L.x + L.w / 2 : clampX(g, c.rugX + z(24))
    const side: 1 | -1 = lampX + z(30) + HALF < g.width ? 1 : -1 // it sits on this side of the lamp
    const sx = clampX(g, lampX + side * ((L ? L.w / 2 : 6) + HALF - 2))
    let bookAt = 0
    return [
      getDown(),
      walk(sx, z(24)),
      ...(own
        ? [
            now((c2: Ctx) => c2.s.props.push({ k: 'lamp', x: clampX(g, lampX), y: g.floorY, on: false })),
            face(side === 1 ? -1 : 1),
            pose(500, { body: 'front', head: 'auto' }),
            now((c2: Ctx) => {
              const l = c2.s.props.find((p) => p.k === 'lamp')
              if (l) l.on = true
            })
          ]
        : []),
      face(side),
      pose(6000, { body: 'sitHold', head: 'autoRead', tail: 'curl', held: [book(color, 'chest', { open: true })] }),
      // getting heavy...
      pose(3000, { body: 'sitHold', head: 'read', tail: 'curl', held: [book(color, 'chest', { open: true })] }, (c2, t) => {
        c2.s.head = Math.floor(t / 600) % 2 ? 'sleep' : 'read'
        c2.s.headDy = t > 1500 ? 1 : 0
      }),
      pose(3200, { body: 'sit', head: 'sleep', tail: 'curl', held: [] }, (c2, t) => {
        c2.s.headDy = 2
        if (t < 50) {
          bookAt = c2.s.x + c2.s.face * z(12)
          c2.s.props.push({ k: 'flatBook', x: bookAt - 12, y: c2.g.floorY - 7, w: 24, h: 7, color })
        }
        c2.s.fx = t > 800 ? [{ k: 'glyph', s: 'z', x: c2.s.x + c2.s.face * z(16), y: c2.s.y - z(44) - (Math.floor(t / 700) % 2) * 2 }] : []
      }),
      // !
      pose(700, { body: 'stand', head: 'wide', tail: 'up' }, (c2, t) => {
        c2.s.dy = t < 200 ? -5 : 0
        c2.s.fx = [mark(c2, '!', YELLOW)]
      }),
      pose(700, { body: 'stand', head: 'side' }),
      pose(700, { body: 'stand', head: 'back' }),
      pose(500, { body: 'crouch', head: 'read' }),
      now((c2) => (c2.s.props = c2.s.props.filter((p) => p.k !== 'flatBook'))),
      pose(4000, { body: 'sitHold', head: 'read', tail: 'curl', held: [book(color, 'chest', { open: true })] }, (c2, t) => {
        // reading very attentively
        c2.s.headDy = Math.floor(t / 900) % 2
      }),
      now((c2) => {
        wipe(c2)
        drop('lamp')(c2)
      }),
      pose(500, { body: 'stand', head: 'auto' })
    ]
  },

  // wash a book in a tiny basin and shake its pages dry
  wash: (c) => {
    const color = pickOf(c.rng, SPINES)
    const spot = floorSpot(c, c.s.x + between(c.rng, -60, 60), z(34))
    let bx = 0
    return [
      getDown(),
      walk(spot.x, z(24)),
      face(spot.face),
      now((c2) => {
        bx = c2.s.x + c2.s.face * z(24)
        c2.s.props.push({ k: 'basin', x: bx - 17, y: c2.g.floorY })
      }),
      pose(600, { body: 'crouch', head: 'auto', tail: 'auto', held: [book(color, '2')] }),
      cycle(3200, 300, [{ headDy: 0, dy: 0 }, { headDy: 1, dy: 1 }], { body: 'crouch', head: 'read', held: [book(color, '2')] }, (c2, t) => {
        const n = Math.floor(t / 300)
        c2.s.fx = [{ k: 'drops', x: bx, y: c2.g.floorY - z(12), n }]
        const h = c2.s.held[0]
        if (h) h.flip = n % 2 === 1
      }),
      pose(500, { body: 'stand', head: 'auto', held: [book(color, '2')] }),
      cycle(2800, 200, [{ body: 'front' }, { body: 'point' }], { head: 'squint', held: [book(color, '2', { open: true })] }, (c2, t) => {
        const n = Math.floor(t / 200)
        const h = c2.s.held[0]
        if (h) h.open = n % 2 === 0
        c2.s.dx = n % 2 ? 1 : -1
        c2.s.fx = [{ k: 'drops', x: c2.s.x + c2.s.face * z(22), y: c2.s.y - z(24), n: n + 20 }]
      }),
      pose(1100, { body: 'armsUp', head: 'happy', held: [book(color, 'chest')] }, (c2, t) => {
        c2.s.fx = [sparkleAt(c2.s.x + z(8), c2.s.y - z(58), t)]
      }),
      pose(500, { body: 'crouch', head: 'auto', held: [] }),
      now(drop('basin')),
      pose(500, { body: 'stand', head: 'auto' })
    ]
  },

  // stack books into a wobbly tower that slowly tips: it catches it, or it's a soft tumble
  tower: (c) => {
    const spot = floorSpot(c, c.s.x + between(c.rng, -60, 60), z(30))
    const colors = Array.from({ length: 7 }, () => pickOf(c.rng, SPINES))
    const caught = c.rng() < 0.5
    let tx = 0
    const tower = (c2: Ctx): Prop | undefined => c2.s.props.find((p) => p.k === 'tower')
    const add = (i: number): Step[] => [
      pose(500, { body: 'carry', head: 'auto', held: [book(colors[i], 'chest')] }),
      pose(450, { body: i > 3 ? 'reach' : 'front', head: i > 3 ? 'up' : 'side', held: [] }),
      now((c2) => {
        const tw = tower(c2)
        if (tw) tw.colors = colors.slice(0, i + 1)
      }),
      pose(350, { body: 'stand', head: 'auto' })
    ]
    return [
      getDown(),
      walk(spot.x, z(24)),
      face(spot.face),
      now((c2) => {
        tx = c2.s.x + c2.s.face * z(28)
        c2.s.props.push({ k: 'tower', x: tx, y: c2.g.floorY, colors: [], lean: 0 })
      }),
      ...[0, 1, 2, 3, 4, 5, 6].flatMap(add),
      pose(900, { body: 'stand', head: 'shut' }),
      // it wobbles...
      pose(2600, { body: 'stand', head: 'up' }, (c2, t) => {
        const tw = tower(c2)
        if (tw) tw.lean = Math.floor(t / 300) % 2 ? 2 : -2
        c2.s.head = t > 1300 ? 'wide' : 'up'
        c2.s.fx = t > 1300 ? [mark(c2, '!', YELLOW)] : []
      }),
      // ...and tips
      pose(700, { body: 'stand', head: 'squint' }, (c2, _t, u) => {
        const tw = tower(c2)
        if (tw) tw.lean = Math.round(c2.s.face * (2 + u * 6))
      }),
      ...(caught
        ? [
            pose(1800, { body: 'armsUp', head: 'squint' }, (c2, t) => {
              c2.s.x = clampX(c2.g, tx - c2.s.face * z(12))
              const tw = tower(c2)
              if (tw) tw.lean = t < 600 ? c2.s.face * z(4) : 0
              c2.s.head = t < 600 ? 'squint' : 'happy'
              c2.s.fx = t > 600 ? [sparkleAt(tx, c2.g.floorY - z(60), t)] : []
            }),
            pose(900, { body: 'stand', head: 'blink' }),
            ...[6, 5, 4, 3, 2, 1, 0].flatMap((i) => [
              now((c2: Ctx) => {
                const tw = tower(c2)
                if (tw) tw.colors = colors.slice(0, i)
              }),
              pose(350, { body: 'carry', head: 'auto', held: [book(colors[i], 'chest')] }),
              pose(150, { body: 'stand', held: [] })
            ])
          ]
        : [
            now((c2: Ctx) => {
              const tw = tower(c2)
              if (tw) {
                tw.k = 'tumble'
                tw.face = c2.s.face
              }
            }),
            pose(1600, { body: 'stand', head: 'squint' }, (c2, t) => {
              c2.s.fx = t < 500 ? [{ k: 'dust', x: tx + c2.s.face * z(12), y: c2.g.floorY - 4, n: 30 + Math.floor(t / 160) }] : []
              c2.s.dy = t > 200 && t < 350 ? -3 : 0
            }),
            pose(1100, { body: 'shrug', head: 'blink' }),
            ...[0, 1, 2, 3, 4, 5, 6].flatMap((i) => [
              pose(400, { body: 'crouch', head: 'read' }),
              now((c2: Ctx) => {
                const tw = c2.s.props.find((p) => p.k === 'tumble')
                if (tw) tw.n = i + 1
              }),
              pose(250, { body: 'stand', head: 'auto' })
            ])
          ]),
      now((c2) => (c2.s.props = c2.s.props.filter((p) => p.k !== 'tower' && p.k !== 'tumble'))),
      pose(700, { body: 'stand', head: 'auto' })
    ]
  },

  // peek out of the New arrivals cart, then pretend it wasn't there
  peek: (c) => {
    const cart = c.g.cart
    if (!cart || cart.w < 30 || cart.h < 20) return null
    const cx = clampX(c.g, cart.x + cart.w / 2)
    const rim = cart.y + 2
    const at = (above: number): number => rim + TALL - above // feet y so `above` rows show over the rim
    return [
      getDown(),
      walk(cx + (c.s.x < cx ? -z(40) : z(40)), z(30)),
      hop(cx, rim, z(14)),
      now((c2) => (c2.s.clip = rim)),
      pose(400, { body: 'stand', head: 'auto' }, (c2, _t, u) => (c2.s.y = Math.round(lerp(rim, at(0), u)))),
      pose(1800, { body: 'stand', head: 'blink' }, (c2) => (c2.s.y = at(0))),
      // ears first...
      pose(700, { body: 'stand', head: 'twitch' }, (c2, _t, u) => (c2.s.y = Math.round(lerp(at(0), at(10), u)))),
      pose(500, { body: 'stand', head: 'auto' }),
      // ...then the glasses
      pose(500, { body: 'stand', head: 'auto' }, (c2, _t, u) => (c2.s.y = Math.round(lerp(at(10), at(27), u)))),
      pose(1100, { body: 'stand', head: 'side' }),
      turn(),
      pose(1100, { body: 'stand', head: 'side' }),
      pose(400, { body: 'stand', head: 'blink' }),
      pose(300, { body: 'stand', head: 'auto' }, (c2, _t, u) => (c2.s.y = Math.round(lerp(at(27), at(0), u)))),
      pose(1300, { body: 'stand', head: 'auto' }),
      getDown(),
      // nothing to see here
      pose(2600, { body: 'rear', head: 'rear', tail: 'rear' }, (c2, t) => {
        c2.s.tail = Math.floor(t / 450) % 2 ? 'rear2' : 'rear'
        c2.s.fx = [{ k: 'glyph', s: '♪', x: c2.s.x + z(10), y: c2.s.y - TALL - 12 - (Math.floor(t / 400) % 2) * 2, color: CREAM }]
      }),
      pose(900, { body: 'stand', head: 'auto' })
    ]
  },

  // hide in the cart's bottom tray among the new arrivals: ears, then glasses, a look each way, then peekaboo
  hide: (c) => {
    const g = c.g
    const cart = g.cart
    if (!cart || cart.w < 40 || cart.h < 50) return null
    // the truck's low tray sits 16 px above the floor under its wheels, its lip 3 px higher; the top tray 45 px
    const ground = cart.y + cart.h
    const lip = ground - 19
    const roof = ground - 42 // the underside of the top tray: nothing of it shows above this
    const room = Math.max(8, lip - roof) // rows of raccoon that can show between the trays
    const cx = clampX(g, cart.x + cart.w / 2 + 4)
    const right = cart.x + cart.w + HALF + 6 <= g.width - HALF
    const side = right ? cart.x + cart.w + z(12) : cart.x - z(12)
    const at = (above: number): number => lip + TALL - Math.min(above, room) // feet y so `above` rows show over the lip
    const peek = (above: number): Step => now((c2) => (c2.s.y = at(above)))
    return [
      getDown(),
      walk(clampX(g, side + (right ? z(30) : -z(30))), WALK),
      face(right ? -1 : 1),
      // nobody looking?
      pose(700, { body: 'stand', head: 'side', tail: 'auto' }),
      pose(800, { body: 'stand', head: 'back', tail: 'auto' }),
      pose(600, { body: 'stand', head: 'side', tail: 'auto' }),
      walk(clampX(g, side), WALK),
      pose(400, { body: 'crouch', head: 'auto', tail: 'low' }),
      // in it goes, with a rustle
      now((c2) => {
        c2.s.clip = lip
        c2.s.x = cx
        c2.s.y = at(0)
        c2.s.tail = 'none'
        c2.s.fx = [{ k: 'dust', x: right ? cart.x + cart.w - 4 : cart.x + 4, y: lip, n: 2 }]
      }),
      pose(1600, { body: 'stand', head: 'auto' }, (c2, t) => (c2.s.fx = t < 500 ? [{ k: 'dust', x: right ? cart.x + cart.w - 4 : cart.x + 4, y: lip, n: 2 + Math.floor(t / 150) }] : [])),
      // ears first...
      pose(600, { body: 'stand', head: 'twitch' }, (c2, _t, u) => (c2.s.y = at(Math.round(u * 10)))),
      pose(700, { body: 'stand', head: 'twitch' }),
      // ...then the glasses, a look each way
      pose(500, { body: 'stand', head: 'auto' }, (c2, _t, u) => (c2.s.y = at(10 + Math.round(u * 14)))),
      face(-1),
      pose(1000, { body: 'stand', head: 'side' }),
      face(1),
      pose(1000, { body: 'stand', head: 'side' }),
      pose(300, { body: 'stand', head: 'blink' }),
      // duck!
      peek(0),
      pose(1400, { body: 'stand', head: 'auto' }),
      // peekaboo
      now((c2) => (c2.s.face = right ? 1 : -1)),
      pose(1300, { body: 'wave1', head: 'happy' }, (c2, t) => {
        c2.s.y = at(room)
        c2.s.body = Math.floor(t / 260) % 2 ? 'wave2' : 'wave1'
        c2.s.fx = [sparkleAt(c2.s.x + c2.s.face * z(14), roof - 4, t, 160)]
      }),
      pose(700, { body: 'stand', head: 'shut' }, (c2) => (c2.s.fx = [])),
      // and out, standing on the tray to hop down
      now((c2) => {
        c2.s.y = lip + 3
        c2.s.clip = lip
        c2.s.tail = 'auto'
      }),
      getDown(),
      pose(600, { body: 'stand', head: 'shut' }, (c2, t) => (c2.s.headDy = Math.floor(t / 200) % 2))
    ]
  },

  // stamp an index card with great ceremony
  stamp: (c) => {
    const spot = floorSpot(c, c.s.x + between(c.rng, -40, 40), z(22))
    let cx = 0
    const card = (c2: Ctx): Prop | undefined => c2.s.props.find((p) => p.k === 'card')
    return [
      getDown(),
      walk(spot.x, z(24)),
      face(spot.face),
      pose(600, { body: 'crouch', head: 'auto', tail: 'auto' }),
      now((c2) => {
        cx = c2.s.x + c2.s.face * z(18)
        c2.s.props.push({ k: 'card', x: cx - 9, y: c2.g.floorY, on: false })
      }),
      pose(500, { body: 'stand', head: 'auto', held: [{ k: 'stamp', at: '2' }] }),
      // raised high...
      pose(1600, { body: 'reach', head: 'shut', held: [{ k: 'stamp', at: '2' }] }, (c2, t) => {
        c2.s.fx = [sparkleAt(c2.s.x + c2.s.face * z(14), c2.s.y - z(60), t, 200)]
        c2.s.dy = t > 900 && Math.floor(t / 120) % 2 ? -1 : 0
      }),
      pose(500, { body: 'reach', head: 'squint', held: [{ k: 'stamp', at: '2' }] }),
      // ...THUNK
      pose(700, { body: 'crouch', head: 'squint', held: [{ k: 'stamp', at: '2' }] }, (c2, t) => {
        const cd = card(c2)
        if (cd) cd.on = true
        c2.s.fx = t < 350 ? [{ k: 'lines', x: cx, y: c2.g.floorY - 4 }] : []
        c2.s.dx = t < 120 ? 1 : 0
      }),
      pose(400, { body: 'stand', head: 'auto', held: [{ k: 'stamp', at: '2' }] }),
      now(drop('card')),
      pose(1700, { body: 'armsUp', head: 'happy', held: [{ k: 'card', at: 'chest', stamped: true }] }, (c2, t) => {
        c2.s.fx = [sparkleAt(c2.s.x, c2.s.y - z(64), t)]
      }),
      pose(800, { body: 'stand', head: 'shut', held: [] }, (c2, t) => (c2.s.headDy = Math.floor(t / 250) % 2))
    ]
  },

  // at night: a flashlight under the chin
  night: (c) => {
    if (!c.night) return null
    return [
      getDown(),
      walk((c2) => clampX(c2.g, c2.rugX + between(c2.rng, -50, 50)), z(24)),
      face(1),
      pose(700, { body: 'carry', head: 'auto', tail: 'auto', held: [{ k: 'flashlight', at: 'chest' }] }),
      pose(3200, { body: 'carry', head: 'spooky', held: [{ k: 'flashlight', at: 'chest', open: true }] }, (c2, t) => {
        c2.s.dx = Math.floor(t / 500) % 4 === 1 ? 1 : Math.floor(t / 500) % 4 === 3 ? -1 : 0
        c2.s.fx = [{ k: 'glow', x: c2.s.x, y: c2.s.y - z(26) }]
      }),
      pose(1400, { body: 'carry', head: 'happy', held: [{ k: 'flashlight', at: 'chest', open: true }] }, (c2, t) => {
        c2.s.dy = Math.floor(t / 150) % 2 ? -2 : 0
        c2.s.fx = [{ k: 'glow', x: c2.s.x, y: c2.s.y - z(26) }]
      }),
      // and a look round the dark with it
      pose(2400, { body: 'point', head: 'side', held: [{ k: 'flashlight', at: '2', open: true }] }, (c2, t) => {
        c2.s.fx = [{ k: 'beam', x: c2.s.x + c2.s.face * z(22), y: c2.s.y - z(34), s: c2.s.face === 1 ? 'r' : 'l' }]
        if (t > 1200 && c2.s.face === 1) c2.s.face = -1
      }),
      pose(600, { body: 'stand', head: 'auto', held: [] })
    ]
  },

  // sweep the runner, then sweep the dust under it
  sweep: (c) => {
    const g = c.g
    const rug = extrasOf(g).rug
    const x0 = clampX(g, rug ? Math.max(rug.x0 + 30, c.s.x - z(60)) : c.s.x - z(50))
    const dir: 1 | -1 = x0 + z(120) < g.width - HALF ? 1 : -1
    const x1 = clampX(g, x0 + dir * z(110))
    return [
      getDown(),
      walk(x0, z(30)),
      face(dir),
      {
        enter: (c2) => {
          c2.s.held = [{ k: 'broom', at: 'chest' }]
          c2.s.head = 'squint'
          c2.s.tail = 'auto'
        },
        ms: () => (Math.abs(x1 - x0) / z(18)) * 1000,
        at: (c2, t, u) => {
          c2.s.x = Math.round(lerp(x0, x1, u))
          const k = Math.floor(t / 260) % 2
          c2.s.body = k ? 'sweep2' : 'sweep1'
          c2.s.dy = k ? -1 : 0
          c2.s.fx = [{ k: 'dust', x: c2.s.x + dir * z(24), y: g.floorY - 2, n: Math.floor(t / 260) % 4 }]
        }
      },
      // a neat little pile
      pose(900, { body: 'stand', head: 'auto', held: [{ k: 'broom', at: 'chest' }] }, (c2) => {
        c2.s.fx = [{ k: 'dust', x: c2.s.x + dir * z(24), y: g.floorY - 2, n: 3 }]
      }),
      pose(900, { body: 'stand', head: 'side', held: [{ k: 'broom', at: 'chest' }] }),
      turn(),
      pose(700, { body: 'stand', head: 'side', held: [{ k: 'broom', at: 'chest' }] }),
      turn(),
      // under the rug it goes
      pose(700, { body: 'crouch', head: 'auto', held: [], rugLift: true }),
      cycle(1600, 200, [{ body: 'sweep1' }, { body: 'sweep2' }], { head: 'squint', held: [{ k: 'broom', at: 'chest' }], rugLift: true }, (c2, t) => {
        c2.s.fx = t < 1200 ? [{ k: 'dust', x: c2.s.x + dir * z(20), y: g.floorY - 2, n: Math.max(0, 3 - Math.floor(t / 400)) }] : []
      }),
      pose(500, { body: 'crouch', head: 'auto', held: [], rugLift: false }),
      // pat pat
      cycle(900, 220, [{ body: 'crouch', dy: 0 }, { body: 'crouch', dy: 1 }], { head: 'shut' }),
      pose(1100, { body: 'stand', head: 'back' }, (c2) => (c2.s.fx = [{ k: 'glyph', s: '♪', x: c2.s.x - c2.s.face * z(10), y: c2.s.y - TALL - 10, color: CREAM }])),
      pose(400, { body: 'stand', head: 'auto' })
    ]
  },

  // a ruck in the runner: stamp it flat, and it pops up further along, twice, until it sits on it
  ruck: (c) => {
    const g = c.g
    const start = clampX(g, c.s.x + (c.s.x < g.width / 2 ? z(50) : -z(50)))
    const dir: 1 | -1 = start > c.s.x ? 1 : -1
    const spots = [0, 1, 2].map((i) => clampX(g, start + dir * i * z(46)))
    const hump = (c2: Ctx): Prop | undefined => c2.s.props.find((p) => p.k === 'hump')
    const chase = (i: number): Step[] => [
      now((c2) => {
        c2.s.props = c2.s.props.filter((p) => p.k !== 'hump')
        c2.s.props.push({ k: 'hump', x: spots[i] - 16, y: g.floorY, w: 32, n: 0 })
      }),
      pose(500, { body: 'stand', head: i ? 'wide' : 'side' }, (c2, _t, u) => {
        const h = hump(c2)
        if (h) h.n = Math.round(u * 9)
        c2.s.fx = i ? [mark(c2, '!', YELLOW)] : []
      }),
      walk(spots[i] - dir * z(14), i ? HURRY : WALK),
      face(dir),
      // stamp stamp
      cycle(1200, 200, [{ body: 'walk1', dy: -3 }, { body: 'stand', dy: 0 }], { head: 'squint', tail: 'up' }, (c2, t) => {
        const h = hump(c2)
        if (h) h.n = Math.max(0, 9 - Math.floor(t / 130))
        c2.s.fx = Math.floor(t / 200) % 2 ? [{ k: 'lines', x: spots[i], y: g.floorY }] : []
      }),
      pose(600, { body: 'stand', head: 'shut' }, (c2) => {
        const h = hump(c2)
        if (h) h.n = 0
        c2.s.fx = []
      })
    ]
    return [
      getDown(),
      ...chase(0),
      ...chase(1),
      ...chase(2),
      // it'll stay down if you sit on it
      now((c2) => {
        const h = hump(c2)
        if (h) h.n = 8
      }),
      walk(spots[2], WALK),
      pose(4500, { body: 'sit', head: 'shut', tail: 'curl' }, (c2) => {
        const h = hump(c2)
        if (h) h.n = 0
      }),
      now(drop('hump')),
      pose(500, { body: 'stand', head: 'auto' })
    ]
  },

  // a little roll on the rug: curl up, roll along, sprawl and wriggle, get up dizzy
  roll: (c) => {
    const g = c.g
    const dir: 1 | -1 = c.s.x < g.width / 2 ? 1 : -1
    let x0 = 0
    let x1 = 0
    return [
      getDown(),
      pose(500, { body: 'crouch', head: 'shut', tail: 'auto' }),
      {
        enter: (c2) => {
          x0 = c2.s.x
          x1 = clampX(g, x0 + dir * z(64))
          c2.s.face = dir
        },
        ms: 1800,
        at: (c2, t, u) => {
          c2.s.x = Math.round(lerp(x0, x1, u))
          const q = Math.floor(Math.abs(c2.s.x - x0) / 12)
          const k = ((q % 4) + 4) % 4
          c2.s.body = ['roll1', 'roll2', 'roll3', 'roll4'][dir === 1 ? k : 3 - k]
          c2.s.fx = t > 1400 ? [{ k: 'dust', x: c2.s.x - dir * z(14), y: g.floorY - 2, n: Math.floor(t / 200) % 4 }] : []
        }
      },
      cycle(3200, 300, [{ body: 'sprawl1' }, { body: 'sprawl2' }], { head: 'happy', tail: 'none' }, (c2, t) => {
        c2.s.fx = t > 1500 && t < 2600 ? [{ k: 'glyph', s: '♥', x: c2.s.x + z(6), y: c2.s.y - z(40), color: '#ff77a8' }] : []
      }),
      pose(1600, { body: 'stand', head: 'dizzy', tail: 'auto' }, (c2, t) => {
        c2.s.dx = Math.floor(t / 300) % 2 ? 1 : -1
        c2.s.fx = [{ k: 'stars', x: c2.s.x, y: c2.s.y - TALL + 2, n: Math.floor(t / 150) }]
      }),
      // shake it off
      cycle(700, 100, [{ dx: -2 }, { dx: 2 }], { body: 'stand', head: 'squint', tail: 'sway' }),
      pose(600, { body: 'stand', head: 'shut' })
    ]
  },

  // peer down an aisle between the stacks, paw at its brow
  peer: (c) => {
    const g = c.g
    const xs = aisles(g).filter((x) => c.clear(x - HALF, x + HALF, g.floorY))
    if (!xs.length) return null
    const x = xs.reduce((a, b) => (Math.abs(a - c.s.x) <= Math.abs(b - c.s.x) ? a : b))
    const seen = c.rng() < 0.5
    return [
      getDown(),
      walk(x, WALK),
      pose(500, { body: 'rear', head: 'rear', tail: 'rear' }),
      pose(2200, { body: 'rearPeer', head: 'rear', tail: 'rear' }, (c2, t) => (c2.s.tail = Math.floor(t / 500) % 2 ? 'rear2' : 'rear')),
      pose(1600, { body: 'rearLean', head: 'rear', tail: 'rear2' }),
      pose(900, { body: 'rearPeer', head: 'rear', tail: 'rear' }),
      ...(seen
        ? [
            // something down there!
            pose(700, { body: 'stand', head: 'wide', tail: 'up' }, (c2: Ctx, t: number) => {
              c2.s.dy = t < 200 ? -4 : 0
              c2.s.fx = [mark(c2, '!', YELLOW)]
            }),
            pose(500, { body: 'rear', head: 'rear', tail: 'rear' }),
            pose(900, { body: 'stand', head: 'back' }),
            pose(800, { body: 'shrug', head: 'blink' })
          ]
        : [pose(900, { body: 'stand', head: 'blink' }), pose(1000, { body: 'shrug', head: 'shut' }, (c2: Ctx) => (c2.s.fx = [mark(c2, '?')]))]),
      pose(400, { body: 'stand', head: 'auto' })
    ]
  },

  // sort the new arrivals into crates: read one, toss it in; one goes in the wrong crate, so it hops up
  // and fishes it back out; now and then one bonks it on the head
  sort: (c) => {
    const g = c.g
    const ex = extrasOf(g)
    const table = ex.table ?? (g.planks.length ? g.planks.reduce((a, b) => (b.x1 - b.x0 > a.x1 - a.x0 ? b : a)) : null)
    const tableBox: Box | null = table ? ('w' in table ? table : { x: table.x0, y: table.y, w: table.x1 - table.x0, h: Math.max(1, g.floorY - table.y) }) : null
    if (!tableBox || g.floorY - tableBox.y > REACH_UP + 6) return null
    const all = (ex.crates ?? []).filter((k) => k.y + k.h <= g.floorY + 4 && k.w >= 16)
    // only crates with an open top: not under another crate, and within a hop of the floor
    const open = all.filter((k) => !all.some((j) => j !== k && j.y < k.y && j.y + j.h >= k.y - 3 && j.x < k.x + k.w - 4 && j.x + j.w > k.x + 4) && g.floorY - k.y <= REACH_UP + 24)
    const crateSide: 1 | -1 = open.length ? (open.reduce((a, k) => a + k.x + k.w / 2, 0) / open.length > tableBox.x + tableBox.w / 2 ? 1 : -1) : tableBox.x + tableBox.w + 80 < g.width - HALF ? 1 : -1
    const sx = clampX(g, crateSide === 1 ? tableBox.x + tableBox.w + HALF - 2 : tableBox.x - HALF + 2)
    const own = !open.length
    const targets: Box[] = own
      ? [0, 1, 2].map((i) => ({ x: clampX(g, sx + crateSide * (z(40) + i * z(44))) - 20, y: g.floorY - 26, w: 40, h: 26 }))
      : open.slice().sort((a, b) => Math.abs(a.x - sx) - Math.abs(b.x - sx))
    if (targets.length < 2) return null
    const colors = [0, 1, 2].map(() => pickOf(c.rng, SPINES))
    const bonk = c.rng() < 0.3
    // where to stand to toss into a crate: a little way off, so the book flies
    const tossFrom = (k: Box): number => clampX(g, k.x + k.w / 2 - crateSide * z(40))
    const landed = (i: number) => (c2: Ctx) => c2.s.props.find((p) => p.n === i + 100)
    /** The book flies from its paw, tumbling, into crate k: over the rim, a bounce, and down, its top sticking out. */
    const fly = (i: number, k: Box): Step => {
      let from: [number, number] = [0, 0]
      const rim = k.y + 1
      const cxk = Math.round(k.x + k.w / 2 + (i % 2 ? -6 : 6))
      return {
        ms: 1100,
        enter: (c2) => {
          from = [c2.s.x + c2.s.face * z(18), c2.s.y - z(44)]
          c2.s.held = []
          c2.s.props.push({ k: 'flatBook', x: from[0], y: from[1], w: 22, h: 6, color: colors[i], n: i + 100 })
        },
        at: (c2, t, u) => {
          const b = landed(i)(c2)
          if (!b) return
          if (u < 0.55) {
            // up and over, turning end over end
            const v = u / 0.55
            const peak = Math.min(from[1], rim) - 30
            const x = lerp(from[0], cxk, v)
            const y = (1 - v) * (1 - v) * from[1] + 2 * v * (1 - v) * peak + v * v * (rim - 22)
            const spin = Math.floor(t / 90) % 2
            Object.assign(b, spin ? { k: 'spine', w: 7, h: 22, x: Math.round(x - 3), y: Math.round(y) } : { k: 'flatBook', w: 22, h: 6, x: Math.round(x - 11), y: Math.round(y + 8) })
            b.clip = undefined
            return
          }
          // into the crate on its end: in, a bounce, and down to rest with its top showing
          b.k = 'spine'
          b.w = 7
          b.h = 22
          b.x = cxk - 3
          b.clip = rim
          const v = (u - 0.55) / 0.45
          const dip = v < 0.35 ? lerp(rim - 22, rim - 6, v / 0.35) : v < 0.6 ? lerp(rim - 6, rim - 13, (v - 0.35) / 0.25) : lerp(rim - 13, rim - 8, Math.min(1, (v - 0.6) / 0.25))
          b.y = Math.round(dip)
        }
      }
    }
    const take = (i: number): Step[] => [
      later((c2) => (Math.abs(c2.s.x - sx) > 1 ? [walk(sx, WALK)] : [])),
      face(crateSide === 1 ? -1 : 1),
      pose(500, { body: 'front', head: 'side', tail: 'auto' }),
      pose(500, { body: 'carry', head: 'auto', held: [book(colors[i], 'chest')] })
    ]
    const toss = (i: number, k: Box): Step[] => [
      walk(tossFrom(k), WALK, { carry: true }),
      face(k.x + k.w / 2 > tossFrom(k) ? 1 : -1),
      pose(400, { body: 'toss', head: 'shut', held: [book(colors[i], '2')] }),
      fly(i, k),
      pose(300, { body: 'stand', head: 'auto' })
    ]
    const [A, B, C] = [targets[0], targets[1], targets[2] ?? targets[0]]
    // the second book: in the wrong crate, then fished out and put right
    const oops: Step[] = [
      ...take(1),
      pose(900, { body: 'carry', head: 'autoRead', held: [book(colors[1], 'chest', { open: true })] }),
      ...toss(1, B),
      nod(700),
      // ...wait
      pose(1200, { body: 'stand', head: 'squint' }, (c2, t) => (c2.s.fx = t > 500 ? [mark(c2, '?')] : [])),
      notice(),
      walk(clampX(g, B.x + B.w / 2 - crateSide * z(10)), HURRY),
      face(crateSide),
      // a hop to reach in
      pose(300, { body: 'crouch', head: 'up' }),
      {
        ms: 500,
        at: (c2, _t, u) => {
          c2.s.body = 'armsUp'
          c2.s.head = 'up'
          c2.s.dy = -Math.round(Math.max(0, B.y - 6 - (g.floorY - TALL - 4)) * Math.sin(Math.PI * u) + 4 * Math.sin(Math.PI * u))
          if (u > 0.45) {
            c2.s.props = c2.s.props.filter((p) => p.n !== 101)
            c2.s.held = [book(colors[1], 'chest')]
          }
        }
      },
      pose(300, { body: 'crouch', head: 'squint', held: [book(colors[1], '2')] }, (c2) => (c2.s.dy = 0)),
      pose(900, { body: 'carry', head: 'squint', held: [book(colors[1], 'chest')] }, (c2, t) => (c2.s.headDy = Math.floor(t / 300) % 2)),
      ...toss(1, C),
      pose(800, { body: 'thumbs', head: 'happy' }, (c2, t) => (c2.s.fx = [sparkleAt(C.x + C.w / 2, C.y - 10, t)]))
    ]
    const last: Step[] = bonk
      ? [
          ...take(2),
          pose(700, { body: 'carry', head: 'squint', held: [book(colors[2], 'chest')] }),
          // straight up... and down on its head
          pose(400, { body: 'toss', head: 'up', held: [book(colors[2], '2')] }),
          {
            ms: 700,
            enter: (c2) => {
              c2.s.held = []
              c2.s.props.push({ k: 'flatBook', x: c2.s.x - 11, y: c2.s.y - TALL - 10, w: 22, h: 6, color: colors[2], n: 102 })
            },
            at: (c2, _t, u) => {
              const b = landed(2)(c2)
              if (b) b.y = Math.round(c2.s.y - TALL - 10 - 34 * Math.sin(Math.PI * u))
            }
          },
          pose(1400, { body: 'stand', head: 'dizzy' }, (c2: Ctx, t: number) => {
            c2.s.headDy = t < 200 ? 2 : 0
            c2.s.fx = [{ k: 'stars', x: c2.s.x, y: headTop(c2) - 4, n: Math.floor(t / 150) }]
            const b = landed(2)(c2)
            if (b && t > 250) c2.s.props = c2.s.props.filter((p) => p !== b)
            if (t > 250) c2.s.held = [book(colors[2], 'chest')]
          }),
          ...toss(2, A)
        ]
      : [...take(2), pose(600, { body: 'carry', head: 'shut', held: [book(colors[2], 'chest')] }), ...toss(2, A)]
    return [
      getDown(),
      ...(own
        ? [
            walk(clampX(g, targets[0].x + 20 + crateSide * z(30)), WALK),
            now((c2: Ctx) => targets.forEach((t) => c2.s.props.push({ k: 'crate', x: t.x, y: g.floorY, w: t.w, h: t.h }))),
            pose(500, { body: 'stand', head: 'shut' })
          ]
        : []),
      ...take(0),
      pose(1300, { body: 'carry', head: 'squint', held: [book(colors[0], 'chest')] }, (c2, t) => (c2.s.fx = t > 500 ? [mark(c2, '?')] : [])),
      pose(400, { body: 'carry', head: 'happy', held: [book(colors[0], 'chest')] }, (c2) => (c2.s.fx = [mark(c2, '!', YELLOW)])),
      ...toss(0, A),
      pose(600, { body: 'stand', head: 'happy' }, (c2, t) => (c2.s.fx = [sparkleAt(A.x + A.w / 2, A.y - 10, t)])),
      ...oops,
      ...last,
      nod(),
      // the books stay in their crates for a moment, then the shelf takes over
      pose(1500, { body: 'stand', head: 'auto' }),
      now((c2) => (c2.s.props = c2.s.props.filter((p) => !(p.n !== undefined && p.n >= 100) && p.k !== 'crate')))
    ]
  }
}

/** Clicked twice: a wave, or, with a book in its paws, it holds the book out to you. */
export function hello(c: Ctx, held: Held | null): Step[] {
  void c
  if (held && held.k === 'book') {
    const b: Held = { ...held, open: false, flip: false, at: 'chest' }
    return [
      pose(500, { body: 'carry', head: 'side', tail: 'auto', held: [b] }),
      // for you?
      pose(1600, { body: 'thumbs', head: 'happy', tail: 'wag', held: [{ ...b, at: '2' }] }, (c2, t) => {
        c2.s.body = 'front'
        c2.s.tail = Math.floor(t / 300) % 2 ? 'wag' : 'up'
        c2.s.headDy = t > 300 && t < 700 ? 1 : 0
        c2.s.fx = [sparkleAt(c2.s.x + c2.s.face * z(28), c2.s.y - z(30), t, 200)]
      }),
      pose(700, { body: 'carry', head: 'shut', held: [b] }, (c2) => (c2.s.fx = [])),
      pose(400, { body: 'stand', head: 'auto', held: [] })
    ]
  }
  return [
    pose(1600, { body: 'wave1', head: 'happy', tail: 'wag' }, (c2, t) => {
      const k = Math.floor(t / 230) % 2
      c2.s.body = k ? 'wave2' : 'wave1'
      c2.s.tail = Math.floor(t / 300) % 2 ? 'wag' : 'up'
      c2.s.fx = t > 300 ? [{ k: 'glyph', s: '♥', x: c2.s.x + c2.s.face * z(14) - 3, y: c2.s.y - TALL - 14 - (Math.floor(t / 400) % 2) * 2, color: '#ff77a8' }] : []
    }),
    pose(500, { body: 'stand', head: 'shut' }, (c2) => (c2.s.fx = [])),
    pose(300, { body: 'stand', head: 'auto' })
  ]
}

// ---------- reactions ----------

export const REACTIONS: Record<RaccoonEvent, Plan> = {
  // rush to the cart and hop in with the books
  arrivals: (c) => {
    const cart = c.g.cart
    const color = pickOf(c.rng, SPINES)
    const color2 = pickOf(c.rng, SPINES)
    if (!cart || cart.w < 30 || cart.h < 20) {
      return [getDown(), notice(), pose(1800, { body: 'armsUp', head: 'happy', held: [book(color, 'chest')] }, (c2, t) => (c2.s.fx = [sparkleAt(c2.s.x, c2.s.y - z(64), t)]))]
    }
    const cx = clampX(c.g, cart.x + cart.w / 2)
    const right = cart.x + cart.w + HALF + 4 <= c.g.width - HALF
    const px = right ? cart.x + cart.w + z(16) : cart.x - z(16)
    const rim = cart.y + 2
    return [
      getDown(),
      notice(),
      walk(px, HURRY),
      face(right ? -1 : 1),
      hop(cx, rim, z(16)),
      now((c2) => {
        c2.s.clip = rim
        c2.s.y = rim + z(14)
      }),
      pose(1300, { body: 'armsUp', head: 'happy', held: [book(color, 'chest')] }, (c2, t) => {
        c2.s.dy = t < 200 ? -4 : 0
        c2.s.fx = [sparkleAt(c2.s.x, c2.s.y - z(64), t)]
      }),
      pose(500, { body: 'stand', head: 'auto', held: [] }, (c2) => (c2.s.y = rim + z(30))),
      pose(1300, { body: 'hold2', head: 'side', held: [book(color2, '1'), book(color, '2')] }, (c2, t) => {
        c2.s.y = rim + z(14)
        c2.s.dy = t < 200 ? -4 : 0
        c2.s.fx = [sparkleAt(c2.s.x + z(10), c2.s.y - z(62), t, 180)]
      }),
      pose(900, { body: 'stand', head: 'shut', held: [] }, (c2) => (c2.s.y = rim + z(16))),
      getDown()
    ]
  },

  // nod approvingly
  shelved: () => [nod(1700), pose(400, { body: 'stand', head: 'auto' })],

  // thumbs-up
  'shelf-full': () => [
    pose(1900, { body: 'thumbs', head: 'happy', tail: 'wag' }, (c, t) => {
      c.s.dy = t < 150 ? -2 : 0
      c.s.tail = Math.floor(t / 300) % 2 ? 'wag' : 'up'
      c.s.fx = [sparkleAt(c.s.x + c.s.face * z(18), c.s.y - z(40), t)]
    }),
    pose(400, { body: 'stand', head: 'auto' })
  ],

  // hammer the new plank in
  'new-plank': (c) => {
    const g = c.g
    const p = c.newPlank ?? (g.planks.length ? g.planks[g.planks.length - 1] : null)
    if (!p) return REACTIONS.shelved(c)
    const nearLeft = Math.abs(c.s.x - p.x0) < Math.abs(c.s.x - p.x1)
    let ex = nearLeft ? p.x0 + 2 : p.x1 - 2
    if (ex < HALF + FWD || ex > g.width - HALF - FWD) ex = nearLeft ? p.x1 - 2 : p.x0 + 2
    const spot = reachSpot(c, ex, p.y, false)
    return [
      notice(),
      goTo(spot.x, spot.y, HURRY),
      face(spot.face),
      cycle(2600, 320, [{ body: 'reach' }, { body: 'front' }], { head: 'squint', tail: 'auto', held: [{ k: 'hammer', at: '2' }] }, (c2, t) => {
        const down = Math.floor(t / 320) % 2 === 1
        c2.s.fx = down ? [{ k: 'lines', x: ex, y: p.y }] : []
      }),
      pose(900, { body: 'front', head: 'happy', held: [] }, (c2, t) => (c2.s.fx = [sparkleAt(ex, p.y - 4, t)])),
      getDown()
    ]
  },

  // hold up two books and squint from one to the other
  duplicate: (c) => {
    const color = pickOf(c.rng, SPINES)
    const two = (): Held[] => [book(color, '1'), book(color, '2')]
    return [
      getDown(),
      pose(1100, { body: 'hold2', head: 'squint', tail: 'auto', held: two() }),
      pose(700, { body: 'hold2', head: 'side', held: two() }),
      pose(700, { body: 'hold2', head: 'back', held: two() }),
      pose(700, { body: 'hold2', head: 'side', held: two() }),
      pose(1300, { body: 'shrug', head: 'squint', held: [] }, (c2) => (c2.s.fx = [mark(c2, '?', CREAM, -2)])),
      pose(400, { body: 'stand', head: 'auto', held: [] })
    ]
  },

  // stamp WITHDRAWN and shake its head
  retracted: (c) => {
    const color = pickOf(c.rng, SPINES)
    return [
      getDown(),
      pose(500, { body: 'carry', head: 'auto', tail: 'auto', held: [book(color, 'chest')] }),
      pose(700, { body: 'wrist1', head: 'squint', held: [book(color, '1'), { k: 'stamp', at: '2' }] }),
      pose(2400, { body: 'wrist2', head: 'shut', held: [book(color, '1', { stamped: true }), { k: 'stamp', at: '2' }] }, (c2, t) => {
        c2.s.dx = t < 100 ? c2.s.face : 0
        c2.s.fx = [{ k: 'text', s: 'WITHDRAWN', x: Math.round(Math.max(46, Math.min(c2.g.width - 46, c2.s.x))), y: c2.s.y - TALL - 24, color: RED }]
        if (t < 300) c2.s.fx.push({ k: 'lines', x: c2.s.x + c2.s.face * z(6), y: c2.s.y - z(16) })
      }),
      cycle(1400, 220, [{ head: 'side' }, { head: 'back' }], { body: 'stand', held: [] }),
      pose(400, { body: 'stand', head: 'auto' })
    ]
  },

  // chat with a little robot (two speech bubbles with dots, no words)
  'agent-proposal': (c) => {
    const g = c.g
    const cart = g.cart
    let rx = 0
    return [
      getDown(),
      notice(),
      later((c2) => {
        // the robot waits by the cart (or right here); the raccoon stands a little way off
        rx = cart ? cart.x + cart.w + z(14) : c2.s.x + c2.s.face * z(40)
        rx = Math.max(12, Math.min(g.width - 12, rx))
        const side = c2.s.x <= rx ? -1 : 1
        let x = rx + side * z(40)
        if (x < HALF || x > g.width - HALF) x = rx - side * z(40)
        if (!cart && Math.abs(x - c2.s.x) < 6) return []
        return [walk(clampX(g, x), HURRY)]
      }),
      now((c2) => {
        rx = Math.max(10, Math.min(g.width - 10, rx))
        c2.s.face = rx > c2.s.x ? 1 : -1
        c2.s.props.push({ k: 'robot', x: rx, y: g.floorY, face: rx > c2.s.x ? -1 : 1, on: true })
      }),
      pose(500, { body: 'stand', head: 'side', tail: 'auto' }, (c2, t) => (c2.s.fx = [sparkleAt(rx, g.floorY - 14, t, 120)])),
      ...[0, 1, 2].flatMap((i) => [
        pose(1100, { body: i === 1 ? 'point' : 'stand', head: 'side' }, (c2, t) => {
          c2.s.fx = [{ k: 'bubble', x: c2.s.x + c2.s.face * z(6), y: c2.s.y - TALL - 22, n: Math.floor(t / 300) }]
        }),
        pose(1100, { body: 'stand', head: i === 2 ? 'shut' : 'auto' }, (c2, t) => {
          const r = c2.s.props.find((p) => p.k === 'robot')
          if (r) r.n = Math.floor(t / 300)
          c2.s.fx = [{ k: 'bubble', x: rx, y: g.floorY - 48, n: Math.floor(t / 300) }]
        })
      ]),
      nod(),
      pose(400, { body: 'wave1', head: 'happy' }, (c2, t) => (c2.s.fx = [sparkleAt(rx, g.floorY - 14, t, 120)])),
      now(drop('robot')),
      pose(500, { body: 'stand', head: 'auto' })
    ]
  },

  // walk to the sign (a project's stack end) that needs pushing, tap it, then tap its wrist
  unpushed: (c) => {
    const g = c.g
    const signs = g.signs.filter((s) => s.unpushed)
    const wrist = [cycle(1800, 220, [{ body: 'wrist1' }, { body: 'wrist2' }], { head: 'side', tail: 'auto' }), pose(500, { body: 'stand', head: 'auto' })]
    if (!signs.length) return [getDown(), ...wrist]
    const sg = signs.reduce((a, b) => (Math.abs(a.x + a.w / 2 - c.s.x) <= Math.abs(b.x + b.w / 2 - c.s.x) ? a : b))
    // a sign out of reach is a card high on a stack end: tap the stack end at paw height, under it
    const high = g.floorY - (sg.y + sg.h) > REACH_UP + 8
    const end = high ? g.bookcaseTops.find((t) => t.x0 <= sg.x + sg.w / 2 && t.x1 >= sg.x + sg.w / 2) : undefined
    const [ex0, ex1] = end ? [end.x0, end.x1] : [sg.x, sg.x + sg.w]
    // stand beside it and tap its edge, as low on it as it can
    const leftEdge = Math.abs(c.s.x - ex0) <= Math.abs(c.s.x - ex1) && ex0 - FWD - HALF >= 0
    const tx = leftEdge ? ex0 - 1 : ex1
    const ty = high ? g.floorY - FWD : Math.max(sg.y + 2, Math.min(sg.y + sg.h - 2, g.floorY - FWD))
    const spot = reachSpot(c, tx, ty, false)
    return [
      notice(),
      goTo(spot.x, spot.y, HURRY),
      face(spot.face),
      cycle(1500, 250, [{ body: 'front' }, { body: 'stand' }], { head: high ? 'up' : 'side', tail: 'auto' }, (c2, t) => {
        const on = Math.floor(t / 250) % 2 === 0
        c2.s.fx = on ? [sparkleAt(Math.round(tx), Math.round(ty), t, 250)] : []
        // and the card up there twinkles back
        if (high) c2.s.fx.push(sparkleAt(Math.round(sg.x + sg.w / 2), Math.round(sg.y + sg.h + 4), t + 125, 250))
      }),
      turn(),
      ...wrist,
      getDown()
    ]
  },

  // shrug, and check under the rug
  'search-empty': () => [
    getDown(),
    notice(),
    pose(1300, { body: 'shrug', head: 'blink', tail: 'auto' }, (c2) => (c2.s.fx = [mark(c2, '?')])),
    walk((c2) => clampX(c2.g, c2.rugX - 1), HURRY),
    face(1),
    pose(400, { body: 'crouch', head: 'auto' }),
    pose(1700, { body: 'crouch', head: 'side', rugLift: true }),
    pose(400, { body: 'crouch', head: 'auto', rugLift: false }),
    pose(1100, { body: 'shrug', head: 'shut' }),
    pose(300, { body: 'stand', head: 'auto' })
  ],

  // the scene changed: come in after you, through the door or from the left
  scene: (c) => enter(c)
}

/** Coming into a scene: through the door in a room (open it a crack, peek, come through, close it
 *  behind), from the left edge by the cart in the hall or a room without a door. */
function enter(c: Ctx): Step[] {
  const g = c.g
  const d = g.door
  const settle = (x: number): Step[] => [walk(clearSpot(g, x) ?? clampX(g, x), WALK), pose(700, { body: 'stand', head: 'side' }), pose(500, { body: 'stand', head: 'auto' })]
  if (!d) {
    const target = clearSpot(g, Math.max(c.rugX, (g.cart ? g.cart.x + g.cart.w : 0) + 40)) ?? clampX(g, c.rugX)
    return [
      now((c2) => {
        Object.assign(c2.s, { x: -HALF - 4, y: g.floorY, face: 1, off: true, clip: null, clipX: null, props: [], held: [] })
      }),
      // briskly in past the edge, then an amble
      walk(HALF + 2, HURRY, { free: true }),
      now((c2) => (c2.s.off = false)),
      walk(target, WALK),
      now((c2) => (c2.s.off = false)),
      pose(600, { body: 'stand', head: 'side' }),
      turn(),
      pose(600, { body: 'stand', head: 'side' }),
      turn(),
      pose(500, { body: 'wave1', head: 'happy' }),
      pose(400, { body: 'stand', head: 'auto' })
    ]
  }
  // the door: hinge on the side away from the room
  const intoRoom: 1 | -1 = d.x + d.w / 2 < g.width / 2 ? 1 : -1
  const hingeFace: 1 | -1 = intoRoom === 1 ? 1 : -1 // prop face: 1 hinge left, -1 hinge right
  const inner: [number, number] = [d.x + 3, d.x + d.w - 4]
  const sill = Math.min(g.floorY, d.y + d.h)
  const cx = Math.round(d.x + d.w / 2)
  const out = clampX(g, intoRoom === 1 ? d.x + d.w + z(30) : d.x - z(30))
  const door = (c2: Ctx): Prop | undefined => c2.s.props.find((p) => p.k === 'door')
  const opening = (n: number): [number, number] => {
    const lw = Math.max(3, Math.round((d.w - 6) * (1 - n)))
    return hingeFace === 1 ? [d.x + 3 + lw, inner[1]] : [inner[0], d.x + d.w - 4 - lw]
  }
  return [
    now((c2) => {
      Object.assign(c2.s, { x: cx, y: sill, face: intoRoom, off: false, clip: null, held: [], fx: [] })
      c2.s.props = [{ k: 'door', x: d.x, y: d.y, w: d.w, h: d.h, n: 0, face: hingeFace }]
      c2.s.clipX = opening(0)
      c2.s.body = 'stand'
      c2.s.head = 'side'
    }),
    // a crack...
    pose(500, { body: 'stand', head: 'side' }, (c2, _t, u) => {
      const dp = door(c2)
      if (dp) dp.n = 0.5 * u
      c2.s.clipX = opening(0.5 * u)
      c2.s.x = cx + intoRoom * 6
    }),
    // ...a peek
    pose(1300, { body: 'stand', head: 'side' }, (c2, t) => {
      c2.s.head = t > 700 && t < 860 ? 'blink' : 'side'
      c2.s.x = cx + intoRoom * 6
    }),
    pose(500, { body: 'stand', head: 'twitch' }),
    // ...and in
    pose(500, { body: 'push', head: 'auto', tail: 'auto' }, (c2, _t, u) => {
      const dp = door(c2)
      if (dp) dp.n = 0.5 + 0.5 * u
      c2.s.clipX = u < 0.6 ? opening(0.5 + 0.5 * u) : null
    }),
    // in the doorway, then out into the room
    pose(500, { body: 'stand', head: 'auto', clipX: null }),
    walk(out, WALK, { free: true, y: g.floorY }),
    // shut it behind
    face(intoRoom === 1 ? -1 : 1),
    pose(600, { body: 'front', head: 'auto' }, (c2, _t, u) => {
      const dp = door(c2)
      if (dp) dp.n = 1 - u
    }),
    now(drop('door')),
    face(intoRoom),
    ...settle(Math.max(out, c.rugX))
  ]
}

// ---------- step aside, and the keys ----------

/** Out of the way of the rectangle it must avoid. */
export function aside(c: Ctx, avoid: { x: number; y: number; w: number; h: number }): Script {
  const g = c.g
  const l = avoid.x - HALF - 3
  const r = avoid.x + avoid.w + HALF + 3
  const cands = [l, r].filter((x) => x >= HALF && x <= g.width - HALF)
  const steps: Step[] = []
  if (c.s.y !== g.floorY || c.s.clip !== null) {
    const [a, b] = surfaceAt(g, c.s.x, c.s.y)
    const along = cands.filter((x) => x >= a && x <= b && c.s.clip === null && !ladderOf(c))
    if (along.length) {
      const x = along.reduce((p, q) => (Math.abs(p - c.s.x) <= Math.abs(q - c.s.x) ? p : q))
      return { name: 'aside', kind: 'aside', steps: [walk(x, HURRY), pose(800, { body: 'stand', head: 'auto' })] }
    }
    steps.push(getDown())
  }
  steps.push(
    later((c2) => {
      if (!cands.length) return []
      const x = cands.reduce((p, q) => (Math.abs(p - c2.s.x) <= Math.abs(q - c2.s.x) ? p : q))
      return [walk(x, HURRY)]
    }),
    pose(900, { body: 'stand', head: 'side' })
  )
  return { name: 'aside', kind: 'aside', steps }
}

/** Clicked: drops its keys with a jingle, and picks them up. */
export function dropKeys(): Step[] {
  let kx = 0
  return [
    now((c) => {
      kx = Math.max(8, Math.min(c.g.width - 8, c.s.x + c.s.face * z(14)))
      c.s.props.push({ k: 'keys', x: kx, y: c.g.floorY })
    }),
    pose(900, { body: 'stand', head: 'wide', tail: 'up', jingle: true }, (c, t) => {
      c.s.fx = [sparkleAt(kx, c.g.floorY - 6, t, 130)]
      if (t > 300) c.s.fx.push(mark(c, '!', YELLOW))
      c.s.dy = t < 120 ? -3 : 0
    }),
    pose(700, { body: 'crouch', head: 'read', jingle: false }),
    now((c) => (c.s.props = c.s.props.filter((p) => p.k !== 'keys'))),
    pose(700, { body: 'stand', head: 'shut', jingle: true }, (c, t) => (c.s.fx = [sparkleAt(c.s.x + c.s.face * z(8), c.s.y - z(12), t, 150)])),
    pose(300, { body: 'stand', head: 'auto', jingle: false })
  ]
}
