// The raccoon's brain: runs scripts, schedules the idle shenanigans (one every 60–120 s, never the
// same twice running, pottering in between), lets reactions preempt them, steps aside from the
// book under the pointer, and keeps everything inside whatever geometry it's given. Deterministic
// for a given seed, clock and host, so it can be tested without a DOM.
import type { Plank, RaccoonEvent, RaccoonHost, StageGeometry } from '../contracts'
import { BITS, BIT_NAMES, BIT_SCENES, BitName, POTTER, REACTIONS, Script, aside, dropKeys, hello, potter } from './bits'
import { Ctx, Fx, HALF, Held, Prop, State, Step, TALL, aisles, clampX, clearSpot, coversBooks, duration, extrasOf, ownFloor } from './steps'

type Box = { x: number; y: number; w: number; h: number }

/** The contract's host, plus (optionally) every rectangle to keep clear rather than just one. */
export interface RaccoonHostMore extends RaccoonHost {
  /** Click targets it must not cover right now: what's under the pointer, the book card and its book, the
   *  keyboard's focus. When given, it is used instead of avoid(). */
  avoidAll?(): Box[]
}

export interface BrainOptions {
  seed?: number
  /** Is reduced motion on? Read on every tick. */
  reducedMotion?: () => boolean
  /** Local time, for night (21:00–06:00). */
  clock?: () => Date
}

/** Everything draw() needs; compared between ticks to tell whether anything changed. */
export interface Look {
  x: number
  y: number
  face: 1 | -1
  body: string
  head: string
  tail: string
  headDy: number
  dx: number
  dy: number
  held: Held[]
  props: Prop[]
  fx: Fx[]
  clip: number | null
  clipX: [number, number] | null
  hang: boolean
  rugLift: boolean
  jingle: boolean
  rugX: number
  floorY: number
  height: number
  night: boolean
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const BIT_MIN = 60000
const DOUBLE_CLICK = 500 // ms between two clicks that make a hello
const BIT_MAX = 120000
const JUMP = 30000 // a gap between ticks longer than this (asleep, hidden) restarts the schedule

interface Running {
  name: string
  kind: Script['kind']
  steps: Step[]
  i: number
  t0: number
  dur: number
  entered: boolean
}

export class Brain {
  readonly s: State
  rng: () => number
  night = false
  reduced = false
  nightOverride: boolean | null = null
  reducedOverride: boolean | null = null
  /** Names of every script started, oldest first (for the lab and the tests). */
  log: { name: string; kind: Script['kind']; at: number }[] = []
  lastBit: BitName | null = null
  nextBitAt = 0
  private script: Running | null = null
  private pending: RaccoonEvent | null = null
  private pendingDebug: string | null = null
  private clicked = 0
  private lastClick = -Infinity
  private heldAtClick: Held | null = null
  private last = -1
  private sig = ''
  private planksBefore: Plank[] = []
  private newPlank: { p: Plank; at: number } | null = null
  private g: StageGeometry
  private scene: StageGeometry['scene'] | null = null
  /** Scene changes since it first appeared: the shelf's own 'scene' on mount needs no entrance. */
  private changes = 0
  private seenReal = false
  private rugX = 0
  private flash: { fx: Fx[]; until: number } | null = null

  constructor(
    private host: RaccoonHostMore,
    private opts: BrainOptions = {}
  ) {
    this.rng = mulberry32(opts.seed ?? (Date.now() ^ 0x5eed) >>> 0)
    this.g = ownFloor(host.geometry())
    this.s = {
      x: 0,
      y: 0,
      face: 1,
      body: 'stand',
      head: 'auto',
      tail: 'auto',
      headDy: 0,
      dx: 0,
      dy: 0,
      held: [],
      props: [],
      fx: [],
      clip: null,
      clipX: null,
      hang: false,
      rugLift: false,
      jingle: false,
      off: false
    }
  }

  get current(): string | null {
    return this.script?.name ?? null
  }

  react(e: RaccoonEvent): void {
    // the same news twice doesn't restart it, and a nag about unpushed work comes at most every few minutes
    if (this.script?.name === e) return
    // coming in after you outranks other news for a moment
    if (this.pending === 'scene' || (this.script?.name === 'scene' && e !== 'scene')) return
    if (e === 'unpushed') {
      const last = [...this.log].reverse().find((l) => l.name === 'unpushed')
      if (last && this.last >= 0 && this.last - last.at < 180000) return
    }
    this.pending = e
  }

  play(name: string): void {
    this.pendingDebug = name
  }

  click(): void {
    this.clicked++
  }

  /** Every rectangle to keep clear just now. */
  private avoids(): Box[] {
    if (this.host.avoidAll) return this.host.avoidAll().filter((r) => r.w > 0 && r.h > 0)
    const a = this.host.avoid()
    return a ? [a] : []
  }

  /** The rectangles it is covering, joined with any others close enough that stepping aside from one would land
   *  it on the next: one box to step out of. Null when it covers none. */
  private dodge(): Box | null {
    const all = this.avoids()
    const hit = all.filter((r) => this.overlaps(r))
    if (!hit.length) return null
    const join = (a: Box, b: Box): Box => {
      const x = Math.min(a.x, b.x)
      const y = Math.min(a.y, b.y)
      return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
    }
    let u = hit.reduce(join)
    const lo = this.s.y - TALL
    for (let grew = true; grew; ) {
      grew = false
      for (const r of all) {
        const inside = r.x >= u.x && r.x + r.w <= u.x + u.w && r.y >= u.y && r.y + r.h <= u.y + u.h
        const near = r.x < u.x + u.w + HALF * 2 + 6 && r.x + r.w > u.x - HALF * 2 - 6 && r.y < this.s.y && r.y + r.h > lo
        if (!inside && near) (u = join(u, r)), (grew = true)
      }
    }
    return u
  }

  private ctx(now: number): Ctx {
    const g = this.g
    const avoid = this.avoids()
    return {
      s: this.s,
      g,
      rng: this.rng,
      now,
      night: this.night,
      rugX: this.rugX,
      newPlank: this.newPlank && now - this.newPlank.at < 15000 ? this.newPlank.p : null,
      clear: (x0, x1, y) => !avoid.some((a) => x0 < a.x + a.w && x1 > a.x && y - TALL < a.y + a.h && y > a.y)
    }
  }

  /** Advance to time `now`. */
  update(now: number): void {
    // the first look at a real scene (the shelf hands over a 1 px placeholder before each layout)
    const first = !this.seenReal
    const jumped = !first && (now < this.last || now - this.last > JUMP)
    this.last = now
    const hour = (this.opts.clock?.() ?? new Date()).getHours()
    this.night = this.nightOverride ?? (hour >= 21 || hour < 6)
    this.reduced = this.reducedOverride ?? this.opts.reducedMotion?.() ?? false

    this.g = { ...ownFloor(this.host.geometry()), keepClear: this.avoids() } as StageGeometry
    const g = this.g
    // nothing to stand on yet: wait for the real scene, keeping everything as it is
    if (g.width < HALF * 2) return
    this.seenReal = true
    const sig = signature(g)
    if (first) {
      if (this.script) this.abort(true)
      this.changes = 0
      this.sig = sig
      this.scene = g.scene
      this.planksBefore = g.planks.slice()
      this.rugX = rugSpot(g)
      this.s.x = clampX(g, this.rugX + 30)
      this.s.y = g.floorY
      this.nextBitAt = now + this.between(BIT_MIN, BIT_MAX)
    } else if (g.scene !== this.scene) {
      // a new scene: drop everything and come in after you
      this.scene = g.scene
      this.changes++
      this.sig = sig
      this.planksBefore = g.planks.slice()
      this.newPlank = null
      this.rugX = rugSpot(g)
      this.abort(true)
      this.s.x = clampX(g, this.s.x)
      if (this.pending !== 'scene' && !this.reduced) this.pending = 'scene'
    } else if (sig !== this.sig) {
      const added = g.planks.filter((p) => !this.planksBefore.some((q) => q.x0 === p.x0 && q.x1 === p.x1 && q.y === p.y))
      if (added.length && this.planksBefore.length) this.newPlank = { p: added[added.length - 1], at: now }
      this.sig = sig
      this.planksBefore = g.planks.slice()
      this.rugX = rugSpot(g)
      this.abort(true)
    }
    if (jumped) {
      this.abort(false)
      this.nextBitAt = now + this.between(BIT_MIN, BIT_MAX)
    }

    if (this.reduced) {
      this.still(now)
      return
    }

    if (this.clicked) {
      // two clicks close together say hello; one drops its keys
      const twice = this.clicked >= 2 || now - this.lastClick <= DOUBLE_CLICK
      if (!twice) this.heldAtClick = this.s.held.find((h) => h.k === 'book') ?? null
      this.clicked = 0
      this.lastClick = twice ? -Infinity : now
      const free = this.s.y === g.floorY && this.s.clip === null && this.s.clipX === null && !this.s.off
      if (twice && !this.s.off && this.s.clipX === null && this.script?.name !== 'scene') {
        const held = this.heldAtClick ?? this.s.held.find((h) => h.k === 'book') ?? null
        this.heldAtClick = null
        if (this.script) this.abort(false)
        this.start({ name: 'hello', kind: 'reaction', steps: hello(this.ctx(now), held) }, now)
      } else if (!twice && free && this.script?.kind !== 'reaction') this.start({ name: 'keys', kind: 'reaction', steps: dropKeys() }, now)
      else if (!twice) this.flash = { fx: [{ k: 'sparkle', x: this.s.x + this.s.face * 13, y: this.s.y - 19, n: 0 }], until: now + 900 }
    }
    if (this.pendingDebug) {
      const name = this.pendingDebug
      this.pendingDebug = null
      const plan = (BITS as Record<string, (c: Ctx) => Step[] | null>)[name] ?? (REACTIONS as Record<string, (c: Ctx) => Step[] | null>)[name] ?? POTTER[name]
      const steps = plan?.(this.ctx(now))
      if (steps) {
        if (name in BITS) this.lastBit = name as BitName
        this.start({ name, kind: name in BITS ? 'bit' : name in POTTER ? 'potter' : 'reaction', steps }, now)
      }
    }
    if (this.pending === 'scene' && this.changes === 0) this.pending = null // it was here all along
    if (this.pending) {
      const e = this.pending
      this.pending = null
      const steps = REACTIONS[e](this.ctx(now))
      if (steps) this.start({ name: e, kind: 'reaction', steps }, now)
    }
    if (!this.script) this.next(now, now)
    this.run(now)

    // never cover what's under the pointer, the book card or its book
    const av = this.script?.kind !== 'aside' ? this.dodge() : null
    if (av) {
      this.start(aside(this.ctx(now), av), now)
      this.run(now)
    }
    this.keepInside()
  }

  /** Reduced motion: sits on the rug and reads, not moving at all. */
  private still(now: number): void {
    if (this.script) this.abort(false)
    const g = this.g
    const s = this.s
    s.y = g.floorY
    s.x = clampX(g, this.rugX)
    const av = this.dodge()
    if (av) {
      const l = av.x - HALF - 1
      const r = av.x + av.w + HALF + 1
      s.x = clampX(g, l >= HALF ? l : r)
    }
    Object.assign(s, { face: 1, body: 'sitHold', head: 'read', tail: 'curl', headDy: 0, dx: 0, dy: 0, clip: null, clipX: null, hang: false, rugLift: false, jingle: false, off: false, props: [], fx: [] })
    s.held = [{ k: 'book', at: 'chest', color: '#36604a', open: true }]
    this.pending = null
    if (this.clicked) {
      this.clicked = 0
      this.flash = { fx: [{ k: 'sparkle', x: s.x + 13, y: s.y - 19, n: 0 }], until: now + 900 }
    }
  }

  private between(a: number, b: number): number {
    return a + this.rng() * (b - a)
  }

  /** Pick what to do next, starting at time t. */
  private next(t: number, now: number): void {
    const c = this.ctx(now)
    if (t >= this.nextBitAt) {
      const names = BIT_NAMES.filter((n) => n !== this.lastBit && BIT_SCENES[n].includes(c.g.scene))
      // shuffle, then take the first that the scene allows
      for (let i = names.length - 1; i > 0; i--) {
        const j = Math.floor(this.rng() * (i + 1))
        ;[names[i], names[j]] = [names[j], names[i]]
      }
      for (const name of names) {
        const steps = BITS[name](c)
        if (steps) {
          this.lastBit = name
          this.nextBitAt = t + this.between(BIT_MIN, BIT_MAX)
          this.start({ name, kind: 'bit', steps }, t)
          return
        }
      }
      this.nextBitAt = t + this.between(BIT_MIN, BIT_MAX)
    }
    this.start(potter(c), t)
  }

  private start(sc: Script, t: number): void {
    if (this.script) this.abort(false)
    this.script = { ...sc, steps: sc.steps.slice(), i: 0, t0: t, dur: 0, entered: false }
    this.log.push({ name: sc.name, kind: sc.kind, at: t })
    if (this.log.length > 500) this.log.splice(0, this.log.length - 500)
  }

  /** Stop the current script and tidy up; the raccoon stays where it is (on the floor if `reset`). */
  private abort(reset: boolean): void {
    const s = this.s
    this.script = null
    s.held = []
    s.fx = []
    s.hang = false
    s.rugLift = false
    s.jingle = false
    s.clipX = null
    s.off = false
    s.headDy = 0
    s.dx = 0
    s.dy = 0
    const onLadder = s.y !== this.g.floorY && !reset
    s.props = onLadder ? s.props.filter((p) => p.k === 'ladder') : []
    if (reset || s.clip !== null) {
      s.clip = null
      s.y = this.g.floorY
    }
    if (s.body === 'sleep') s.body = 'stand'
    s.x = clampX(this.g, s.x)
  }

  private run(now: number): void {
    let guard = 0
    while (guard++ < 400) {
      const sc = this.script
      if (!sc) {
        this.next(now, now)
        continue
      }
      if (sc.i >= sc.steps.length) {
        const end = sc.t0
        this.finish()
        this.next(Math.min(end, now), now)
        continue
      }
      const st = sc.steps[sc.i]
      const c = this.ctx(now)
      if (st.expand) {
        sc.steps.splice(sc.i, 1, ...st.expand(c))
        continue
      }
      if (!sc.entered) {
        this.s.fx = []
        st.enter?.(c)
        sc.dur = duration(st, c)
        sc.entered = true
      }
      const el = now - sc.t0
      if (el >= sc.dur) {
        st.at?.(c, sc.dur, 1)
        st.exit?.(c)
        sc.t0 += sc.dur
        sc.i++
        sc.entered = false
        continue
      }
      st.at?.(c, el, sc.dur ? el / sc.dur : 1)
      break
    }
  }

  private finish(): void {
    const s = this.s
    s.held = []
    s.fx = []
    s.hang = false
    s.rugLift = false
    s.jingle = false
    s.clipX = null
    s.off = false
    s.headDy = 0
    s.dx = 0
    s.dy = 0
    if (s.y === this.g.floorY && s.clip === null) s.props = []
    if (s.body === 'sleep') s.body = 'stand'
    this.script = null
  }

  private overlaps(r: { x: number; y: number; w: number; h: number }): boolean {
    const s = this.s
    const top = s.y - TALL
    const bottom = s.clip !== null ? Math.min(s.y, s.clip) : s.y
    return s.x - 12 < r.x + r.w && s.x + 12 > r.x && top < r.y + r.h && bottom > r.y
  }

  private keepInside(): void {
    const g = this.g
    const s = this.s
    if (s.off) s.x = Math.round(Math.max(-HALF * 3, Math.min(g.width + HALF * 3, s.x)))
    else s.x = clampX(g, s.x)
    if (s.y > g.floorY && s.clip === null) s.y = g.floorY
    for (const p of s.props) p.x = Math.max(0, Math.min(Math.max(0, g.width - 1), p.x))
  }

  look(now: number): Look {
    const s = this.s
    let head = s.head
    let tail = s.tail
    if (!this.reduced) {
      const blink = (now + 1300) % 4300 < 160
      const twitch = (now + 700) % 11300 < 320
      if (head === 'auto') head = blink ? 'blink' : twitch ? 'twitch' : 'front'
      else if (head === 'autoRead') head = blink ? 'shut' : 'read'
      if (tail === 'auto') {
        // a slow swish now and then
        const ph = now % 7000
        tail = ph < 1800 ? ['sway', 'up', 'sway2', 'up'][Math.floor(ph / 450) % 4] : 'up'
      }
    } else {
      if (head === 'auto') head = 'front'
      if (head === 'autoRead') head = 'read'
      if (tail === 'auto') tail = 'up'
    }
    const flash = this.flash && now < this.flash.until ? this.flash.fx : []
    if (this.flash && now >= this.flash.until) this.flash = null
    return {
      x: s.x,
      y: s.y,
      face: s.face,
      body: s.body,
      head,
      tail,
      headDy: s.headDy,
      dx: s.dx,
      dy: s.dy,
      held: s.held.map((h) => ({ ...h })),
      props: s.props.map((p) => ({ ...p, colors: p.colors?.slice() })),
      fx: [...s.fx, ...flash].map((f) => ({ ...f })),
      clip: s.clip,
      clipX: s.clipX ? [s.clipX[0], s.clipX[1]] : null,
      hang: s.hang,
      rugLift: s.rugLift,
      jingle: s.jingle,
      rugX: this.rugX,
      floorY: this.g.floorY,
      height: this.g.height,
      night: this.night
    }
  }
}

function signature(g: StageGeometry): string {
  const pl = (p: Plank): string => `${p.x0},${p.x1},${p.y}`
  return [g.scene, g.width, g.height, g.floorY, g.planks.map(pl).join(';'), g.bookcaseTops.map(pl).join(';')].join('|')
}

/**
 * The raccoon's reading spot: clear floor where it covers nothing you'd want to click. In the hall,
 * the mouth of the first aisle past the cart; in a room, a gap between bookcases past the door;
 * otherwise a little way in from the left, clear of the cart and the door.
 */
export function rugSpot(g: StageGeometry): number {
  const w = g.width
  if (w < 60) return Math.round(w / 2)
  const blocked = (x: number): boolean =>
    (!!g.cart && x + HALF > g.cart.x && x - HALF < g.cart.x + g.cart.w) || (!!g.door && x + HALF > g.door.x && x - HALF < g.door.x + g.door.w) || coversBooks(g, x)
  const gaps = aisles(g).filter((x) => !blocked(x))
  if (gaps.length) return clampX(g, gaps[0])
  // on the rug if it has one, else a little way in, wherever it hides no books
  const rug = extrasOf(g).rug
  const start = rug && rug.x1 - rug.x0 > HALF * 2 ? Math.round((rug.x0 + rug.x1) / 2) : Math.round(w * 0.12) + 24
  return clearSpot(g, start) ?? clampX(g, start)
}
