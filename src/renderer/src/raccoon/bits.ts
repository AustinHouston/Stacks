// What the raccoon gets up to: pottering, the idle shenanigans, and its reactions to the library.
// Each returns a script (a list of steps), or null when the scene doesn't allow it (no planks to
// climb, no cart to hide in). Books it handles are only drawn: nothing here changes any data.
import type { Plank, RaccoonEvent, StageGeometry } from '../contracts'
import type { Item } from '../../../shared/types'
import {
  Ctx,
  Fx,
  HALF,
  Held,
  Prop,
  Step,
  between,
  clampX,
  climb,
  cycle,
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
  walk
} from './steps'

export type Script = { name: string; kind: 'potter' | 'bit' | 'reaction' | 'aside'; steps: Step[] }
export type Plan = (c: Ctx) => Step[] | null

// Spine colours for books it brings itself.
export const SPINES = ['#7c3632', '#36604a', '#30446c', '#b28c3e', '#326e70', '#64426a', '#a25836', '#72703e', '#566480', '#aa6c6a', '#4a5836', '#845e3a', '#788e72', '#702a44', '#d6c6a4', '#8c9eb0']

/** A shelf book's cloth colour: the same muted bookcloth and key hash the shelf uses (shelf/palette.ts). */
export function spineOf(item: { key: string }): string {
  let h = 2166136261
  for (let i = 0; i < item.key.length; i++) h = Math.imul(h ^ item.key.charCodeAt(i), 16777619)
  return SPINES[(h >>> 0) % SPINES.length]
}

const PAW = 5 // a forward paw's reach
const RED = '#e0303a'

// ---------- helpers ----------

const mark = (c: Ctx, s: string, color = '#fff1e8', dy = 0): Fx => ({ k: 'glyph', s, x: c.s.x + c.s.face * 3, y: c.s.y - 23 + dy, color })

function book(color: string, at: Held['at'] = 'chest', extra: Partial<Held> = {}): Held {
  return { k: 'book', at, color, ...extra }
}

/** A book on some plank, for pulling out or dusting. Prefers low, reachable planks. */
function findBook(c: Ctx, want?: (it: Item) => boolean): { x: number; y: number; w: number; h: number; item: Item; plank: Plank } | null {
  const g = c.g
  const planks = [...g.planks].filter((p) => p.x1 - p.x0 >= 10 && p.y <= g.floorY)
  if (!planks.length) return null
  planks.sort((a, b) => b.y - a.y)
  const found: { x: number; y: number; w: number; h: number; item: Item; plank: Plank }[] = []
  for (const p of planks.slice(0, 6)) {
    for (let k = 0; k < 6; k++) {
      const x = Math.round(between(c.rng, p.x0 + 3, p.x1 - 3))
      const b = g.bookNear(x, p.y)
      if (!b || b.h <= 0 || b.w <= 0) continue
      if (want && !want(b.item)) continue
      if (b.x + b.w / 2 < HALF + 6 || b.x + b.w / 2 > g.width - HALF - 6) continue
      if (!c.clear(b.x - 2, b.x + b.w + 2, p.y)) continue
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
  let px = clampX(g, x)
  if (face === 1 && px + 4 + w > g.width - 1) px = clampX(g, g.width - 5 - w)
  if (face === -1 && px - 4 - w < 1) px = clampX(g, 5 + w)
  if (px + face * (4 + w) < 1 || px + face * (4 + w) > g.width - 1) face = face === 1 ? -1 : 1
  return { x: px, face }
}

const face = (f: 1 | -1 | ((c: Ctx) => 1 | -1)): Step => now((c) => (c.s.face = typeof f === 'function' ? f(c) : f))
const wipe = (c: Ctx): void => {
  c.s.held = []
}

// ---------- pottering ----------

export function potter(c: Ctx): Script {
  const r = c.rng()
  const g = c.g
  const steps: Step[] = []
  if (c.s.y !== g.floorY || c.s.clip !== null) steps.push(getDown())
  if (r < 0.34) {
    // wander somewhere, avoiding the book under the pointer
    let x = c.s.x
    for (let k = 0; k < 8; k++) {
      const t = clampX(g, c.s.x + (c.rng() < 0.5 ? -1 : 1) * between(c.rng, 12, 70))
      if (c.clear(Math.min(t, c.s.x) - HALF, Math.max(t, c.s.x) + HALF, g.floorY)) {
        x = t
        break
      }
    }
    steps.push(walk(x, 9), pose(between(c.rng, 1500, 4000), { body: 'stand', head: 'auto', tail: 'auto' }))
    return { name: 'wander', kind: 'potter', steps }
  }
  if (r < 0.5) {
    steps.push(
      pose(1000, { body: 'stand', head: 'side', tail: 'auto' }),
      pose(900, { body: 'stand', head: 'back', tail: 'auto' }),
      face((c2) => (c2.s.face === 1 ? -1 : 1)),
      pose(900, { body: 'stand', head: 'side', tail: 'auto' }),
      pose(800, { body: 'stand', head: 'auto', tail: 'auto' })
    )
    return { name: 'look-around', kind: 'potter', steps }
  }
  if (r < 0.68) {
    steps.push(pose(between(c.rng, 5000, 11000), { body: 'sit', head: 'auto', tail: 'auto' }))
    return { name: 'sit', kind: 'potter', steps }
  }
  return { name: 'read', kind: 'potter', steps: [...steps, ...readSteps(c, between(c.rng, 10000, 22000))] }
}

/** Sit on the rug and read its own book; at night, by a desk lamp. */
function readSteps(c: Ctx, ms: number): Step[] {
  const color = pickOf(c.rng, SPINES)
  let side: 1 | -1 = 1
  return [
    walk((c2) => c2.rugX, 9),
    later((c2) => {
      side = c2.s.x + 13 < c2.g.width ? 1 : -1
      if (!c2.night) return []
      return [
        now((c3) => {
          c3.s.face = side === 1 ? -1 : 1
          c3.s.props.push({ k: 'lamp', x: c3.s.x + side * 9, y: c3.g.floorY, on: false })
        }),
        pose(500, { body: 'front', head: 'auto' }),
        now((c3) => {
          const l = c3.s.props.find((p) => p.k === 'lamp')
          if (l) l.on = true
        })
      ]
    }),
    face(() => (c.night ? (side === 1 ? 1 : -1) : side)),
    pose(ms, { body: 'sitHold', head: 'autoRead', tail: 'auto', held: [book(color, 'chest', { open: true })] }, (c2, t) => {
      const turning = t % 3600 > 3400
      const h = c2.s.held[0]
      if (h) h.flip = false
      c2.s.headDy = turning ? 0 : 0
      if (h) h.open = !turning
    }),
    now((c2) => {
      wipe(c2)
      c2.s.props = c2.s.props.filter((p) => p.k !== 'lamp')
    })
  ]
}

/** Pottering, by name, for the lab. */
export const POTTER: Record<string, Plan> = { read: (c) => readSteps(c, 20000) }

// ---------- idle shenanigans ----------

export const BIT_NAMES = ['ladder', 'book-swap', 'nap', 'dust', 'wash', 'tower', 'peek', 'stamp', 'night'] as const
export type BitName = (typeof BIT_NAMES)[number]

export const BITS: Record<BitName, Plan> = {
  // push the rolling ladder along a row and ride it
  ladder: (c) => {
    const g = c.g
    const cand = rows(g).filter((r) => r.x1 - r.x0 >= 40 && g.floorY - r.y >= 10)
    if (!cand.length) return null
    const row = pickOf(c.rng, cand)
    const dir: 1 | -1 = Math.abs(c.s.x - row.x0) <= Math.abs(c.s.x - row.x1) ? 1 : -1
    const a = clampX(g, dir === 1 ? row.x0 + 6 : row.x1 - 6)
    const b = clampX(g, dir === 1 ? row.x1 - 6 : row.x0 + 6)
    if (Math.abs(b - a) < 24) return null
    const top = Math.max(2, row.y - 14)
    const rung = Math.max(top + 12, g.floorY - 11)
    let x0 = 0
    let x1 = 0
    return [
      getDown(),
      ...ladderIn(a, top),
      // push it along a little, then hop on
      now((c2) => (c2.s.x = clampX(g, a - dir * 7))),
      {
        enter: (c2) => {
          x0 = c2.s.x
          c2.s.face = dir
          c2.s.head = 'auto'
          c2.s.tail = 'auto'
        },
        ms: 1600,
        at: (c2, t, u) => {
          c2.s.x = Math.round(x0 + dir * 12 * u)
          c2.s.body = 'push'
          c2.s.dy = Math.floor(t / 200) % 2 ? -1 : 0
          const lad = ladderOf(c2)
          if (lad) lad.x = c2.s.x + dir * 7
        }
      },
      later((c2) => {
        const lad = ladderOf(c2)
        return lad ? [hop(lad.x, rung, 3)] : []
      }),
      {
        enter: (c2) => {
          x0 = c2.s.x
          x1 = b
          c2.s.face = dir
        },
        ms: () => (Math.abs(x1 - x0) / 22) * 1000 + 400,
        at: (c2, t, u) => {
          const k = 1 - (1 - u) * (1 - u)
          c2.s.x = Math.round(lerp(x0, x1, k))
          c2.s.body = 'ride'
          c2.s.tail = 'out'
          c2.s.head = u > 0.85 ? 'shut' : 'side'
          const lad = ladderOf(c2)
          if (lad) lad.x = c2.s.x
          c2.s.fx = u < 0.85 ? [{ k: 'wind', x: c2.s.x - dir * 10, y: c2.s.y - 10, n: Math.floor(t / 150) % 2, s: dir === 1 ? 'r' : 'l' }] : []
        }
      },
      pose(900, { body: 'climb1', head: 'shut', tail: 'auto' }, (c2, t) => (c2.s.fx = t < 600 ? [{ k: 'sparkle', x: c2.s.x + dir * 6, y: c2.s.y - 18, n: Math.floor(t / 200) }] : [])),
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
    // the wrong place: lying on top of a neighbour a few books along
    const p = b.plank
    let wx = b.x + b.w / 2 + (spot.face === 1 ? 9 : -9)
    if (wx < p.x0 + 4 || wx > p.x1 - 4) wx = b.x + b.w / 2 - (spot.face === 1 ? 9 : -9)
    const nb = c.g.bookNear(Math.round(wx), p.y)
    const wy = nb ? nb.y - 2 : p.y - 2
    const ww = Math.max(5, Math.min(8, b.h - 2))
    const wrong: Prop = { k: 'flatBook', x: Math.round(wx - ww / 2), y: wy, w: ww, h: 2, color }
    const gap: Prop = { k: 'gap', x: b.x, y: b.y, w: b.w, h: b.h }
    return [
      goTo(spot.x, spot.y),
      face(spot.face),
      pose(600, { body: 'front', head: 'side', tail: 'auto' }),
      now((c2) => {
        c2.s.props.push(gap)
        c2.s.held = [book(color, '2')]
      }),
      pose(500, { body: 'carry', head: 'auto', held: [book(color, 'chest')] }),
      // step back and read it, upside down
      later((c2) => (c2.s.y === c2.g.floorY ? [walk(spot.x - spot.face * 13, 9, { carry: true })] : [now((c3) => (c3.s.face = c3.s.face === 1 ? -1 : 1))])),
      pose(5200, { body: 'carry', head: 'autoRead', held: [book(color, 'chest', { open: true, flip: true })] }, (c2, t) => {
        c2.s.fx = t > 2600 && t < 3800 ? [{ k: 'glyph', s: '?', x: c2.s.x + c2.s.face * 3, y: c2.s.y - 23, color: '#fff1e8' }] : []
        c2.s.headDy = t > 2600 && t < 3800 ? 1 : 0
      }),
      later((c2) => (c2.s.x !== spot.x ? [walk(spot.x, 9, { carry: true })] : [])),
      face(spot.face),
      // back on the shelf, in the wrong place
      pose(500, { body: 'front', head: 'auto', held: [book(color, '2')] }),
      now((c2) => {
        c2.s.held = []
        c2.s.props.push(wrong)
      }),
      pose(900, { body: 'stand', head: 'shut' }),
      later((c2) => (c2.s.y === c2.g.floorY ? [walk(spot.x - spot.face * 12, 9)] : [now((c3) => (c3.s.face = c3.s.face === 1 ? -1 : 1))])),
      pose(700, { body: 'stand', head: 'auto' }),
      // ...notices
      face(spot.face),
      pose(1300, { body: 'stand', head: 'side' }, (c2, t) => {
        c2.s.fx = [mark(c2, '!', '#ffec27')]
        c2.s.dy = t < 150 ? -1 : 0
      }),
      later((c2) => (c2.s.x !== spot.x ? [walk(spot.x, 12)] : [])),
      face(spot.face),
      pose(500, { body: 'front', head: 'auto' }),
      now((c2) => {
        c2.s.props = c2.s.props.filter((q) => q !== wrong)
        c2.s.held = [book(color, '2')]
      }),
      pose(500, { body: 'carry', head: 'auto', held: [book(color, 'chest')] }),
      pose(500, { body: 'front', head: 'auto', held: [book(color, '2')] }),
      now((c2) => {
        c2.s.held = []
        c2.s.props = c2.s.props.filter((q) => q !== gap)
      }),
      pose(900, { body: 'stand', head: 'shut' }, (c2, t) => (c2.s.headDy = Math.floor(t / 250) % 2)),
      getDown()
    ]
  },

  // nap on top of a bookcase with the tail hanging over the edge
  nap: (c) => {
    const g = c.g
    const tops = g.bookcaseTops.filter((t) => t.x1 - t.x0 >= 22 && t.y < g.floorY - 4)
    if (!tops.length) return null
    const t = pickOf(c.rng, tops)
    // sleep at one end with the tail over the edge; the ladder goes at the other end
    const left = c.rng() < 0.5
    const sx = left ? Math.max(t.x0 + 10, 11) : Math.min(t.x1 - 10, g.width - 11)
    const lx = left ? Math.min(t.x1 - 5, sx + 14) : Math.max(t.x0 + 5, sx - 14)
    const ms = between(c.rng, 25000, 40000)
    return [
      goTo(lx, t.y),
      walk(sx, 8),
      face(left ? 1 : -1),
      pose(1200, { body: 'armsUp', head: 'ahh', tail: 'auto' }),
      pose(900, { body: 'sit', head: 'shut', tail: 'auto' }),
      pose(ms, { body: 'sleep', head: 'shut', tail: 'none', hang: true }, (c2, tt) => {
        const n = Math.floor(tt / 1100) % 4
        c2.s.tail = Math.floor(tt / 1100) % 7 === 5 ? 'hangSway' : 'none'
        const [hx, hy] = [c2.s.x + c2.s.face * 9, c2.s.y - 10]
        const fx: Fx[] = []
        if (n >= 1) fx.push({ k: 'glyph', s: 'z', x: hx, y: hy - 3, color: '#fff1e8' })
        if (n >= 2) fx.push({ k: 'glyph', s: 'z', x: hx + c2.s.face * 3, y: hy - 7, color: '#fff1e8' })
        if (n >= 3) fx.push({ k: 'glyph', s: 'Z', x: hx + c2.s.face * 5, y: hy - 13, color: '#fff1e8' })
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
      cycle(2800, 260, [{ body: 'front' }, { body: 'reach' }], { head: 'auto', tail: 'auto', held: [{ k: 'duster', at: '2' }] }, (c2, t) => {
        c2.s.fx = [{ k: 'dust', x: bx, y: by, n: Math.floor(t / 260) }]
      }),
      pose(700, { body: 'stand', head: 'ahh', held: [{ k: 'duster', at: '2' }] }, (c2, t) => (c2.s.headDy = t > 350 ? -1 : 0)),
      pose(900, { body: 'stand', head: 'shut', held: [{ k: 'duster', at: '2' }] }, (c2, t) => {
        c2.s.dy = t < 150 ? -1 : 0
        c2.s.dx = t < 300 ? -c2.s.face : 0
        c2.s.fx = [
          { k: 'dust', x: c2.s.x + c2.s.face * 9, y: c2.s.y - 10, n: 10 + Math.floor(t / 200) },
          { k: 'sparkle', x: c2.s.x + c2.s.face * 6, y: c2.s.y - 5, n: Math.floor(t / 150) }
        ]
      }),
      pose(900, { body: 'front', head: 'blink', held: [] }),
      pose(600, { body: 'stand', head: 'auto' }),
      getDown()
    ]
  },

  // wash a book in a tiny basin and fan its pages dry
  wash: (c) => {
    const color = pickOf(c.rng, SPINES)
    const spot = floorSpot(c, c.s.x + between(c.rng, -30, 30), 14)
    let bx = 0
    return [
      getDown(),
      walk(spot.x, 9),
      face(spot.face),
      now((c2) => {
        bx = c2.s.x + c2.s.face * 9
        c2.s.props.push({ k: 'basin', x: bx - 6, y: c2.g.floorY })
      }),
      pose(600, { body: 'crouch', head: 'auto', tail: 'auto', held: [book(color, '2')] }),
      cycle(3200, 300, [{ headDy: 0 }, { headDy: 1 }], { body: 'crouch', head: 'read', held: [book(color, '2')] }, (c2, t) => {
        const n = Math.floor(t / 300)
        c2.s.fx = [{ k: 'drops', x: bx, y: c2.g.floorY - 6, n }]
        const h = c2.s.held[0]
        if (h) h.flip = n % 2 === 1
      }),
      pose(500, { body: 'stand', head: 'auto', held: [book(color, '2')] }),
      cycle(2800, 200, [{ body: 'front' }, { body: 'reach' }], { head: 'shut', held: [book(color, '2', { open: true })] }, (c2, t) => {
        const n = Math.floor(t / 200)
        const h = c2.s.held[0]
        if (h) h.open = n % 2 === 0
        c2.s.fx = [{ k: 'drops', x: c2.s.x + c2.s.face * 7, y: c2.s.y - 14, n: n + 20 }]
      }),
      pose(1100, { body: 'carry', head: 'shut', held: [book(color, 'chest')] }, (c2, t) => {
        c2.s.fx = [{ k: 'sparkle', x: c2.s.x + 3, y: c2.s.y - 12, n: Math.floor(t / 180) }]
      }),
      pose(500, { body: 'crouch', head: 'auto', held: [] }),
      now((c2) => (c2.s.props = c2.s.props.filter((p) => p.k !== 'basin'))),
      pose(500, { body: 'stand', head: 'auto' })
    ]
  },

  // stack books into a wobbly tower that slowly tips: it catches it, or it's a soft tumble
  tower: (c) => {
    const spot = floorSpot(c, c.s.x + between(c.rng, -30, 30), 12)
    const colors = Array.from({ length: 7 }, () => pickOf(c.rng, SPINES))
    const caught = c.rng() < 0.5
    let tx = 0
    const tower = (c2: Ctx): Prop | undefined => c2.s.props.find((p) => p.k === 'tower')
    const add = (i: number): Step[] => [
      pose(500, { body: 'carry', head: 'auto', held: [book(colors[i], 'chest')] }),
      pose(450, { body: i > 3 ? 'reach' : 'front', head: 'side', held: [] }),
      now((c2) => {
        const tw = tower(c2)
        if (tw) tw.colors = colors.slice(0, i + 1)
      }),
      pose(350, { body: 'stand', head: 'auto' })
    ]
    return [
      getDown(),
      walk(spot.x, 9),
      face(spot.face),
      now((c2) => {
        tx = c2.s.x + c2.s.face * 12
        c2.s.props.push({ k: 'tower', x: tx, y: c2.g.floorY, colors: [], lean: 0 })
      }),
      ...[0, 1, 2, 3, 4, 5, 6].flatMap(add),
      pose(900, { body: 'stand', head: 'shut' }),
      // it wobbles...
      pose(2600, { body: 'stand', head: 'side' }, (c2, t) => {
        const tw = tower(c2)
        if (tw) tw.lean = Math.floor(t / 300) % 2 ? 1 : -1
        c2.s.head = t > 1300 ? 'squint' : 'side'
        c2.s.fx = t > 1300 ? [mark(c2, '!', '#ffec27')] : []
      }),
      // ...and tips
      pose(700, { body: 'stand', head: 'squint' }, (c2, _t, u) => {
        const tw = tower(c2)
        if (tw) tw.lean = Math.round(c2.s.face * (1 + u * 3))
      }),
      ...(caught
        ? [
            pose(1800, { body: 'armsUp', head: 'squint' }, (c2, t) => {
              c2.s.x = clampX(c2.g, tx - c2.s.face * 6)
              const tw = tower(c2)
              if (tw) tw.lean = t < 600 ? c2.s.face * 2 : 0
              c2.s.head = t < 600 ? 'squint' : 'shut'
              c2.s.fx = t > 600 ? [{ k: 'sparkle', x: tx, y: c2.g.floorY - 14, n: Math.floor(t / 180) }] : []
            }),
            pose(900, { body: 'front', head: 'blink' }),
            ...[6, 5, 4, 3, 2, 1, 0].flatMap((i) => [
              now((c2) => {
                const tw = tower(c2)
                if (tw) tw.colors = colors.slice(0, i)
              }),
              pose(350, { body: 'carry', head: 'auto', held: [book(colors[i], 'chest')] }),
              pose(150, { body: 'stand', held: [] })
            ])
          ]
        : [
            now((c2) => {
              const tw = tower(c2)
              if (tw) {
                tw.k = 'tumble'
                tw.face = c2.s.face
              }
            }),
            pose(1600, { body: 'stand', head: 'shut' }, (c2, t) => {
              c2.s.fx = t < 500 ? [{ k: 'dust', x: tx + c2.s.face * 4, y: c2.g.floorY - 3, n: 30 + Math.floor(t / 160) }] : []
              c2.s.dy = t > 200 && t < 350 ? -1 : 0
            }),
            pose(900, { body: 'shrug', head: 'blink' }),
            ...[0, 1, 2, 3, 4, 5, 6].flatMap((i) => [
              pose(400, { body: 'crouch', head: 'read' }),
              now((c2) => {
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
    if (!cart || cart.w < 8) return null
    const cx = clampX(c.g, cart.x + cart.w / 2)
    const rim = cart.y + 1
    const at = (above: number): number => rim + 17 - above // feet y so `above` rows show over the rim
    return [
      getDown(),
      walk(cx + (c.s.x < cx ? -14 : 14), 10),
      hop(cx, rim, 6),
      now((c2) => (c2.s.clip = rim)),
      pose(400, { body: 'stand', head: 'auto' }, (c2, _t, u) => (c2.s.y = Math.round(lerp(rim, at(0), u)))),
      pose(1800, { body: 'stand', head: 'blink' }, (c2) => (c2.s.y = at(0))),
      pose(700, { body: 'stand', head: 'auto' }, (c2, _t, u) => (c2.s.y = Math.round(lerp(at(0), at(3), u)))),
      pose(500, { body: 'stand', head: 'twitch' }),
      pose(500, { body: 'stand', head: 'auto' }, (c2, _t, u) => (c2.s.y = Math.round(lerp(at(3), at(7), u)))),
      pose(1100, { body: 'stand', head: 'side' }),
      face((c2) => (c2.s.face === 1 ? -1 : 1)),
      pose(1100, { body: 'stand', head: 'side' }),
      pose(400, { body: 'stand', head: 'blink' }),
      pose(300, { body: 'stand', head: 'auto' }, (c2, _t, u) => (c2.s.y = Math.round(lerp(at(7), at(0), u)))),
      pose(1300, { body: 'stand', head: 'auto' }),
      getDown(),
      // nothing to see here
      pose(2600, { body: 'stand', head: 'back', tail: 'auto' }, (c2, t) => {
        c2.s.fx = [{ k: 'glyph', s: '♪', x: c2.s.x - c2.s.face * 6, y: c2.s.y - 22 - (Math.floor(t / 400) % 2), color: '#fff1e8' }]
      }),
      pose(900, { body: 'stand', head: 'auto' })
    ]
  },

  // stamp an index card with great ceremony
  stamp: (c) => {
    const spot = floorSpot(c, c.s.x + between(c.rng, -20, 20), 8)
    let cx = 0
    const card = (c2: Ctx): Prop | undefined => c2.s.props.find((p) => p.k === 'card')
    return [
      getDown(),
      walk(spot.x, 9),
      face(spot.face),
      pose(600, { body: 'crouch', head: 'auto', tail: 'auto' }),
      now((c2) => {
        cx = c2.s.x + c2.s.face * 7
        c2.s.props.push({ k: 'card', x: cx - 3, y: c2.g.floorY - 1, on: false })
      }),
      pose(500, { body: 'stand', head: 'auto', held: [{ k: 'stamp', at: '2' }] }),
      // raised high...
      pose(1600, { body: 'reach', head: 'shut', held: [{ k: 'stamp', at: '2' }] }, (c2, t) => {
        c2.s.fx = [{ k: 'sparkle', x: c2.s.x + c2.s.face * 5, y: c2.s.y - 18, n: Math.floor(t / 200) }]
        c2.s.dy = t > 900 && Math.floor(t / 120) % 2 ? -1 : 0
      }),
      pose(500, { body: 'reach', head: 'squint', held: [{ k: 'stamp', at: '2' }] }),
      // ...THUNK
      pose(700, { body: 'crouch', head: 'shut', held: [{ k: 'stamp', at: '2' }] }, (c2, t) => {
        const cd = card(c2)
        if (cd) cd.on = true
        c2.s.fx = t < 350 ? [{ k: 'lines', x: cx, y: c2.g.floorY - 2 }] : []
        c2.s.dx = t < 120 ? 1 : 0
      }),
      pose(400, { body: 'stand', head: 'auto', held: [{ k: 'stamp', at: '2' }] }),
      now((c2) => (c2.s.props = c2.s.props.filter((p) => p.k !== 'card'))),
      pose(1700, { body: 'armsUp', head: 'shut', held: [{ k: 'card', at: 'chest', stamped: true }] }, (c2, t) => {
        c2.s.fx = [{ k: 'sparkle', x: c2.s.x, y: c2.s.y - 23, n: Math.floor(t / 180) }]
      }),
      pose(800, { body: 'stand', head: 'auto', held: [] }, (c2, t) => (c2.s.headDy = Math.floor(t / 250) % 2))
    ]
  },

  // at night: a flashlight under the chin
  night: (c) => {
    if (!c.night) return null
    return [
      getDown(),
      walk((c2) => clampX(c2.g, c2.rugX + between(c2.rng, -20, 20)), 9),
      face(1),
      pose(700, { body: 'carry', head: 'auto', tail: 'auto', held: [{ k: 'flashlight', at: 'chest' }] }),
      pose(3200, { body: 'carry', head: 'spooky', held: [{ k: 'flashlight', at: 'chest', open: true }] }, (c2, t) => {
        c2.s.dx = Math.floor(t / 500) % 4 === 1 ? 1 : Math.floor(t / 500) % 4 === 3 ? -1 : 0
        c2.s.fx = [{ k: 'glow', x: c2.s.x, y: c2.s.y - 9 }]
      }),
      pose(1400, { body: 'carry', head: 'shut', held: [{ k: 'flashlight', at: 'chest', open: true }] }, (c2, t) => {
        c2.s.dy = Math.floor(t / 150) % 2 ? -1 : 0
        c2.s.fx = [{ k: 'glow', x: c2.s.x, y: c2.s.y - 9 }]
      }),
      pose(600, { body: 'stand', head: 'auto', held: [] })
    ]
  }
}

// ---------- reactions ----------

/** It noticed: a little start, with a '!' over its head. */
const notice = (): Step =>
  pose(550, { body: 'stand', head: 'side', tail: 'auto' }, (c, t) => {
    c.s.dy = t < 180 ? -2 : t < 260 ? -1 : 0
    c.s.fx = [mark(c, '!', '#ffec27')]
  })

export const REACTIONS: Record<RaccoonEvent, Plan> = {
  // wheel the cart in and hop in with the books
  arrivals: (c) => {
    const cart = c.g.cart
    const color = pickOf(c.rng, SPINES)
    const color2 = pickOf(c.rng, SPINES)
    if (!cart || cart.w < 8) {
      return [getDown(), notice(), pose(1800, { body: 'armsUp', head: 'shut', held: [book(color, 'chest')] }, (c2, t) => (c2.s.fx = [{ k: 'sparkle', x: c2.s.x, y: c2.s.y - 23, n: Math.floor(t / 180) }]))]
    }
    const cx = clampX(c.g, cart.x + cart.w / 2)
    const left = cart.x - HALF - 1 >= HALF
    const px = left ? cart.x - 6 : cart.x + cart.w + 6
    const rim = cart.y + 1
    return [
      getDown(),
      notice(),
      walk(px, 24),
      face(left ? 1 : -1),
      pose(1800, { body: 'push', head: 'squint', tail: 'auto' }, (c2, t) => {
        c2.s.dy = Math.floor(t / 180) % 2 ? -1 : 0
        c2.s.fx = [{ k: 'dust', x: left ? cart.x + cart.w + 1 : cart.x - 1, y: c2.g.floorY - 2, n: 40 + Math.floor(t / 180) }]
      }),
      hop(cx, rim, 7),
      now((c2) => {
        c2.s.clip = rim
        c2.s.y = rim + 5
      }),
      pose(1300, { body: 'armsUp', head: 'shut', held: [book(color, 'chest')] }, (c2, t) => {
        c2.s.dy = t < 200 ? -2 : 0
        c2.s.fx = [{ k: 'sparkle', x: c2.s.x, y: c2.s.y - 21, n: Math.floor(t / 180) }]
      }),
      pose(500, { body: 'stand', head: 'auto', held: [] }, (c2) => (c2.s.y = rim + 17)),
      pose(1300, { body: 'armsUp', head: 'side', held: [book(color2, 'chest')] }, (c2, t) => {
        c2.s.y = rim + 5
        c2.s.dy = t < 200 ? -2 : 0
        c2.s.fx = [{ k: 'sparkle', x: c2.s.x + 4, y: c2.s.y - 21, n: Math.floor(t / 180) + 2 }]
      }),
      pose(900, { body: 'stand', head: 'auto', held: [] }, (c2) => (c2.s.y = rim + 6)),
      getDown()
    ]
  },

  // nod approvingly
  shelved: () => [
    pose(1700, { body: 'stand', head: 'shut', tail: 'auto' }, (c, t) => {
      c.s.headDy = Math.floor(t / 260) % 2
    }),
    pose(400, { body: 'stand', head: 'auto' })
  ],

  // thumbs-up
  'shelf-full': () => [
    pose(1900, { body: 'thumbs', head: 'shut', tail: 'auto' }, (c, t) => {
      c.s.dy = t < 150 ? -1 : 0
      c.s.fx = [{ k: 'sparkle', x: c.s.x + c.s.face * 7, y: c.s.y - 17, n: Math.floor(t / 180) }]
    }),
    pose(400, { body: 'stand', head: 'auto' })
  ],

  // hammer the new plank in
  'new-plank': (c) => {
    const g = c.g
    const p = c.newPlank ?? (g.planks.length ? g.planks[g.planks.length - 1] : null)
    if (!p) return REACTIONS.shelved(c)
    const nearLeft = Math.abs(c.s.x - p.x0) < Math.abs(c.s.x - p.x1)
    let ex = nearLeft ? p.x0 + 1 : p.x1 - 1
    if (ex < HALF + PAW || ex > g.width - HALF - PAW) ex = nearLeft ? p.x1 - 1 : p.x0 + 1
    const spot = reachSpot(c, ex, p.y, false)
    return [
      notice(),
      goTo(spot.x, spot.y, 22),
      face(spot.face),
      cycle(2600, 320, [{ body: 'reach' }, { body: 'front' }], { head: 'squint', tail: 'auto', held: [{ k: 'hammer', at: '2' }] }, (c2, t) => {
        const down = Math.floor(t / 320) % 2 === 1
        c2.s.fx = down ? [{ k: 'lines', x: ex, y: p.y }] : []
      }),
      pose(900, { body: 'front', head: 'shut', held: [] }, (c2, t) => (c2.s.fx = [{ k: 'sparkle', x: ex, y: p.y - 2, n: Math.floor(t / 180) }])),
      getDown()
    ]
  },

  // hold up two books and squint
  duplicate: (c) => {
    const color = pickOf(c.rng, SPINES)
    const two = (): Held[] => [book(color, '1'), book(color, '2')]
    return [
      getDown(),
      pose(1100, { body: 'shrug', head: 'squint', tail: 'auto', held: two() }),
      pose(700, { body: 'shrug', head: 'side', held: two() }),
      pose(700, { body: 'shrug', head: 'back', held: two() }),
      pose(1300, { body: 'shrug', head: 'squint', held: two() }, (c2) => (c2.s.fx = [mark(c2, '?', '#fff1e8', -2)])),
      pose(400, { body: 'stand', head: 'auto', held: [] })
    ]
  },

  // stamp WITHDRAWN and shake its head
  retracted: (c) => {
    const color = pickOf(c.rng, SPINES)
    return [
      getDown(),
      pose(500, { body: 'carry', head: 'auto', tail: 'auto', held: [book(color, 'chest')] }),
      pose(700, { body: 'reach', head: 'squint', held: [book(color, '1'), { k: 'stamp', at: '2' }] }),
      pose(2400, { body: 'front', head: 'shut', held: [book(color, '1', { stamped: true }), { k: 'stamp', at: '2' }] }, (c2, t) => {
        c2.s.dx = t < 100 ? c2.s.face : 0
        const ok = c2.s.x - 18 >= 0 && c2.s.x + 18 <= c2.g.width
        c2.s.fx = [{ k: 'text', s: 'WITHDRAWN', x: ok ? c2.s.x : clampX(c2.g, c2.s.x), y: c2.s.y - 26, color: RED }]
        if (t < 300) c2.s.fx.push({ k: 'lines', x: c2.s.x + c2.s.face * 5, y: c2.s.y - 6 })
      }),
      cycle(1400, 220, [{ head: 'side' }, { head: 'back' }], { body: 'stand', held: [] }),
      pose(400, { body: 'stand', head: 'auto' })
    ]
  },

  // chat with a little robot at the cart (two speech-bubble dots, no words)
  'agent-proposal': (c) => {
    const g = c.g
    const cart = g.cart
    let rx = 0
    return [
      getDown(), notice(),
      later((c2) => {
        // the robot waits at the cart (or right here); the raccoon stands a little way off
        rx = cart ? cart.x + Math.round(cart.w / 2) + 4 : c2.s.x + c2.s.face * 16
        rx = Math.max(5, Math.min(g.width - 5, rx))
        const side = c2.s.x <= rx ? -1 : 1
        let x = rx + side * 16
        if (x < HALF || x > g.width - HALF) x = rx - side * 16
        if (!cart && Math.abs(x - c2.s.x) < 3) return []
        return [walk(clampX(g, x), 22)]
      }),
      now((c2) => {
        rx = Math.max(4, Math.min(g.width - 4, rx))
        c2.s.face = rx > c2.s.x ? 1 : -1
        c2.s.props.push({ k: 'robot', x: rx, y: g.floorY, face: rx > c2.s.x ? -1 : 1, on: true })
      }),
      pose(500, { body: 'stand', head: 'side', tail: 'auto' }, (c2, t) => (c2.s.fx = [{ k: 'sparkle', x: rx, y: g.floorY - 6, n: Math.floor(t / 120) }])),
      ...[0, 1, 2].flatMap((i) => [
        pose(1100, { body: i === 1 ? 'front' : 'stand', head: 'side' }, (c2, t) => {
          c2.s.fx = [{ k: 'bubble', x: c2.s.x + c2.s.face * 2, y: c2.s.y - 25, n: Math.floor(t / 300) }]
        }),
        pose(1100, { body: 'stand', head: i === 2 ? 'shut' : 'auto' }, (c2, t) => {
          const r = c2.s.props.find((p) => p.k === 'robot')
          if (r) r.n = Math.floor(t / 300)
          c2.s.fx = [{ k: 'bubble', x: rx, y: g.floorY - 16, n: Math.floor(t / 300) }]
        })
      ]),
      pose(900, { body: 'stand', head: 'shut' }, (c2, t) => (c2.s.headDy = Math.floor(t / 250) % 2)),
      pose(400, { body: 'stand', head: 'auto' }, (c2, t) => (c2.s.fx = [{ k: 'sparkle', x: rx, y: g.floorY - 6, n: Math.floor(t / 120) }])),
      now((c2) => (c2.s.props = c2.s.props.filter((p) => p.k !== 'robot'))),
      pose(500, { body: 'stand', head: 'auto' })
    ]
  },

  // walk to the sign that needs pushing, tap it, then tap its wrist
  unpushed: (c) => {
    const g = c.g
    const signs = g.signs.filter((s) => s.unpushed)
    const wrist = [
      later((c2) => [face(c2.s.face)]),
      cycle(1800, 220, [{ body: 'wrist1' }, { body: 'wrist2' }], { head: 'side', tail: 'auto' }),
      pose(500, { body: 'stand', head: 'auto' })
    ]
    if (!signs.length) return [getDown(), ...wrist]
    const sg = signs.reduce((a, b) => (Math.abs(a.x - c.s.x) <= Math.abs(b.x - c.s.x) ? a : b))
    // stand beside the sign and tap its edge
    const leftEdge = Math.abs(c.s.x - sg.x) <= Math.abs(c.s.x - (sg.x + sg.w)) && sg.x - 8 >= HALF
    const tx = leftEdge ? sg.x - 1 : sg.x + sg.w
    const ty = sg.y + sg.h / 2
    const spot = reachSpot(c, tx, ty, false)
    return [
      notice(),
      goTo(spot.x, spot.y, 22),
      face(spot.face),
      cycle(1500, 250, [{ body: 'front' }, { body: 'stand' }], { head: 'side', tail: 'auto' }, (c2, t) => {
        c2.s.fx = Math.floor(t / 250) % 2 === 0 ? [{ k: 'sparkle', x: Math.round(tx), y: Math.round(ty), n: Math.floor(t / 250) }] : []
      }),
      ...wrist,
      getDown()
    ]
  },

  // shrug, and check under the rug
  'search-empty': (c) => [
    getDown(), notice(),
    pose(1300, { body: 'shrug', head: 'blink', tail: 'auto' }, (c2) => (c2.s.fx = [mark(c2, '?')])),
    walk((c2) => clampX(c2.g, c2.rugX - 1), 22),
    face(1),
    pose(400, { body: 'crouch', head: 'auto' }),
    pose(1700, { body: 'crouch', head: 'side', rugLift: true }),
    pose(400, { body: 'crouch', head: 'auto', rugLift: false }),
    pose(1100, { body: 'shrug', head: 'shut' }),
    pose(300, { body: 'stand', head: 'auto' })
  ]
}


// ---------- step aside, and the keys ----------

/** Out of the way of the rectangle it must avoid. */
export function aside(c: Ctx, avoid: { x: number; y: number; w: number; h: number }): Script {
  const g = c.g
  const l = avoid.x - HALF - 2
  const r = avoid.x + avoid.w + HALF + 2
  const cands = [l, r].filter((x) => x >= HALF && x <= g.width - HALF)
  const steps: Step[] = []
  if (c.s.y !== g.floorY || c.s.clip !== null) {
    const [a, b] = surfaceAt(g, c.s.x, c.s.y)
    const along = cands.filter((x) => x >= a && x <= b && c.s.clip === null && !ladderOf(c))
    if (along.length) {
      const x = along.reduce((p, q) => (Math.abs(p - c.s.x) <= Math.abs(q - c.s.x) ? p : q))
      return { name: 'aside', kind: 'aside', steps: [walk(x, 18), pose(800, { body: 'stand', head: 'auto' })] }
    }
    steps.push(getDown())
  }
  steps.push(
    later((c2) => {
      if (!cands.length) return []
      const x = cands.reduce((p, q) => (Math.abs(p - c2.s.x) <= Math.abs(q - c2.s.x) ? p : q))
      return [walk(x, 18)]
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
      kx = Math.max(2, Math.min(c.g.width - 3, c.s.x + c.s.face * 6))
      c.s.props.push({ k: 'keys', x: kx, y: c.g.floorY })
    }),
    pose(900, { body: 'stand', head: 'auto', tail: 'auto' }, (c, t) => {
      c.s.fx = [{ k: 'sparkle', x: kx, y: c.g.floorY - 3, n: Math.floor(t / 130) }]
      if (t > 300) c.s.fx.push(mark(c, '!', '#ffec27'))
      c.s.dy = t < 120 ? -1 : 0
    }),
    pose(700, { body: 'crouch', head: 'read' }),
    now((c) => (c.s.props = c.s.props.filter((p) => p.k !== 'keys'))),
    pose(700, { body: 'stand', head: 'shut' }, (c, t) => (c.s.fx = [{ k: 'sparkle', x: c.s.x + c.s.face * 6, y: c.s.y - 5, n: Math.floor(t / 150) }])),
    pose(300, { body: 'stand', head: 'auto' })
  ]
}

