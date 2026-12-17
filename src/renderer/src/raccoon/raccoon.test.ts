import { describe, expect, it } from 'vitest'
import type { PixelPalette, RaccoonEvent, RaccoonHost, StageGeometry } from '../contracts'
import { BIT_LIST, REACTION_LIST, createRaccoon } from './index'
import { BIT_SCENES, BitName } from './bits'
import { EMPTY, fakeLibrary } from './fake'
import { BOX_H, BOX_W, HEADS, POSES, TAILS, raccoonFigure } from './sprites'

const PALETTE: PixelPalette = { bg: '#000', floor: '#111', wood: '#222', woodTop: '#333', woodDark: '#444', shadow: '#555', ink: '#666', paper: '#eee', accent: '#f00' }
const SCENES = ['hall', 'room', 'triage'] as const

function host(geo: () => StageGeometry, avoid: () => { x: number; y: number; w: number; h: number } | null = () => null): RaccoonHost {
  return { geometry: geo, palette: () => PALETTE, requestRedraw: () => undefined, avoid }
}

const DAY = (): Date => new Date(2026, 11, 16, 14, 0)
const NIGHT = (): Date => new Date(2026, 11, 16, 23, 0)
const STEP = 125

function make(geo: () => StageGeometry, opts: { seed?: number; night?: boolean; reduced?: boolean; avoid?: () => { x: number; y: number; w: number; h: number } | null } = {}) {
  return createRaccoon(host(geo, opts.avoid), { seed: opts.seed ?? 1, clock: opts.night ? NIGHT : DAY, reducedMotion: () => !!opts.reduced })
}

function run(r: ReturnType<typeof make>, from: number, ms: number, each?: (t: number, changed: boolean) => void): number {
  let t = from
  for (const end = from + ms; t < end; t += STEP) {
    const ch = r.tick(t)
    each?.(t, ch)
  }
  return t
}

describe('raccoon idle shenanigans', () => {
  for (const scene of SCENES) {
    it(`in the ${scene}: a bit every 60–120 s or so, never the same twice in a row, only bits that belong there`, () => {
      const lib = fakeLibrary({ scene })
      const allowed = BIT_LIST.filter((n) => BIT_SCENES[n as BitName].includes(scene))
      for (const seed of [1, 2]) {
        const r = make(() => lib.geometry, { seed })
        run(r, 0, 3 * 3600 * 1000)
        const bits = r.log.filter((e) => e.kind === 'bit')
        expect(bits.length).toBeGreaterThan(50)
        for (let i = 1; i < bits.length; i++) {
          expect(bits[i].name).not.toBe(bits[i - 1].name)
          const gap = bits[i].at - bits[i - 1].at
          expect(gap).toBeGreaterThanOrEqual(60000)
          expect(gap).toBeLessThanOrEqual(170000)
        }
        const names = new Set(bits.map((b) => b.name))
        for (const n of names) expect(allowed, `${n} in the ${scene}`).toContain(n)
        // every bit that can play here turns up (some decline for want of something, like nap in a room with nothing high)
        const playable = allowed.filter((n) => {
          if (n === 'night') return false
          const p = make(() => lib.geometry)
          p.tick(0)
          p.debugPlay(n)
          p.tick(STEP)
          return p.doing === n
        })
        expect(playable.length).toBeGreaterThanOrEqual(4)
        for (const n of playable) expect(names, `${n} in the ${scene}`).toContain(n)
        expect(names).not.toContain('night') // daytime
        expect(r.log.some((e) => e.kind === 'potter')).toBe(true)
      }
    })
  }

  it('brings out the flashlight only at night', () => {
    const lib = fakeLibrary({ scene: 'room' })
    const r = make(() => lib.geometry, { night: true, seed: 5 })
    run(r, 0, 3 * 3600 * 1000)
    expect(r.night).toBe(true)
    expect(r.log.some((e) => e.name === 'night')).toBe(true)
  })

  it('plays every bit and reaction to the end in every scene, or declines when the scene lacks what it needs', () => {
    for (const scene of SCENES) {
      const lib = fakeLibrary({ scene })
      for (const name of [...BIT_LIST, ...REACTION_LIST]) {
        const r = make(() => lib.geometry, { night: true })
        r.tick(0)
        r.debugPlay(name)
        r.tick(STEP)
        if (r.doing !== name) {
          // declined: only bits may decline, and only for want of something (no planks in the hall...)
          expect(BIT_LIST, `${name} in the ${scene}`).toContain(name)
          continue
        }
        let t = run(r, 2 * STEP, 120000)
        expect(r.doing, `${name} in the ${scene}`).not.toBe(name)
        t = run(r, t, 30000)
        const L = r.look()!
        expect(L.x).toBeGreaterThanOrEqual(14)
        expect(L.x).toBeLessThanOrEqual(lib.geometry.width - 14)
        expect(L.clipX).toBe(null)
      }
    }
  })

  it('degrades gracefully: the hall has no planks, so no ladder, book-swap, dust or nap there', () => {
    const lib = fakeLibrary({ scene: 'hall' })
    expect(lib.geometry.planks.length).toBe(0)
    for (const name of ['ladder', 'book-swap', 'dust', 'lamp', 'sort']) {
      const r = make(() => lib.geometry)
      r.tick(0)
      r.debugPlay(name)
      r.tick(STEP)
      if (name === 'lamp') continue // reading under a lamp it brings works anywhere
      expect(r.doing, name).not.toBe(name)
    }
    // and with nothing at all to work with, reactions still play
    for (const e of REACTION_LIST as RaccoonEvent[]) {
      const g = { ...EMPTY, width: 300, height: 120, floorY: 100 }
      const r = make(() => g)
      r.tick(0)
      r.react(e)
      r.tick(STEP)
      expect(r.doing).toBe(e)
      run(r, 2 * STEP, 60000)
      expect(r.doing).not.toBe(e)
    }
  })
})

describe('raccoon scenes', () => {
  it('comes in through the door after you, opening it and closing it behind', () => {
    const hall = fakeLibrary({ scene: 'hall' })
    const room = fakeLibrary({ scene: 'room' })
    let g = hall.geometry
    const r = make(() => g)
    let t = run(r, 0, 20000)
    r.debugPlay('tower')
    t = run(r, t, 8000)
    expect(r.look()!.props.length).toBeGreaterThan(0)
    // into the room
    g = room.geometry
    r.react('scene')
    r.tick(t)
    expect(r.doing).toBe('scene')
    const d = room.geometry.door!
    const L = r.look()!
    expect(L.x).toBeGreaterThanOrEqual(d.x)
    expect(L.x).toBeLessThanOrEqual(d.x + d.w)
    expect(L.props.map((p) => p.k)).toEqual(['door']) // the tower is gone; the door is opening
    expect(L.clipX).not.toBe(null) // peeking round it
    let sawOpen = false
    t = run(r, t + STEP, 20000, () => {
      const door = r.look()!.props.find((p) => p.k === 'door')
      if (door && (door.n ?? 0) > 0.9) sawOpen = true
    })
    expect(sawOpen).toBe(true)
    expect(r.doing).not.toBe('scene')
    const M = r.look()!
    expect(M.props.some((p) => p.k === 'door')).toBe(false)
    expect(M.y).toBe(room.geometry.floorY)
    expect(M.x).toBeGreaterThan(d.x + d.w)
  })

  it('comes into the hall from the left, by the cart, and notices a scene change even without the event', () => {
    const hall = fakeLibrary({ scene: 'hall' })
    const room = fakeLibrary({ scene: 'room' })
    let g = room.geometry
    const r = make(() => g)
    let t = run(r, 0, 10000)
    g = hall.geometry // no react('scene'): the geometry says it all
    r.tick(t)
    expect(r.doing).toBe('scene')
    expect(r.look()!.x).toBeLessThan(0) // off the left edge
    let xs: number[] = []
    t = run(r, t + STEP, 20000, () => r.doing === 'scene' && xs.push(r.look()!.x))
    expect(Math.max(...xs)).toBeGreaterThan(hall.geometry.cart!.x + hall.geometry.cart!.w)
    xs = xs.filter((x, i) => i === 0 || x !== xs[i - 1])
    for (let i = 1; i < xs.length; i++) expect(xs[i]).toBeGreaterThanOrEqual(xs[i - 1]) // walking in, rightward
    expect(r.doing).not.toBe('scene')
    // the same event again, with nothing changed, doesn't restart a scene already playing
    r.react('scene')
    r.tick(t)
    const at = r.log.length
    r.react('scene')
    r.tick(t + STEP)
    expect(r.log.length).toBe(at)
  })

  it('with reduced motion, a scene change just moves it to its reading spot', () => {
    const hall = fakeLibrary({ scene: 'hall' })
    const room = fakeLibrary({ scene: 'room' })
    let g = hall.geometry
    const r = make(() => g, { reduced: true })
    run(r, 0, 5000)
    g = room.geometry
    r.react('scene')
    let changes = 0
    run(r, 5000, 30000, (_t, ch) => ch && changes++)
    expect(changes).toBe(1)
    expect(r.look()!.body).toBe('sitHold')
    expect(r.doing).toBe(null)
  })
})

describe('raccoon reactions', () => {
  it('preempt whatever it is doing', () => {
    const lib = fakeLibrary({ scene: 'room' })
    for (const e of REACTION_LIST as RaccoonEvent[]) {
      const r = make(() => lib.geometry)
      r.tick(0)
      r.debugPlay('nap')
      run(r, STEP, 20000)
      expect(r.doing).toBe('nap')
      r.react(e)
      r.tick(20000 + STEP)
      expect(r.doing).toBe(e)
    }
  })

  it('taps the unpushed stack end in the hall, within reach', () => {
    const lib = fakeLibrary({ scene: 'hall' })
    const sign = lib.geometry.signs.find((s) => s.unpushed)!
    const r = make(() => lib.geometry)
    r.tick(0)
    r.react('unpushed')
    let near = false
    run(r, STEP, 30000, () => {
      const L = r.look()!
      if (L.body === 'front' && Math.abs(L.x - (sign.x - 1)) <= 24 + 2) near = true
      if (L.body === 'front' && Math.abs(L.x - (sign.x + sign.w)) <= 24 + 2) near = true
      expect(L.props.some((p) => p.k === 'ladder')).toBe(false) // the stack end comes down to the floor
    })
    expect(near).toBe(true)
  })
})

describe('raccoon rules', () => {
  it('with reduced motion, sits and reads in one spot and costs nothing', () => {
    const lib = fakeLibrary()
    const r = make(() => lib.geometry, { reduced: true })
    let changes = 0
    const spots = new Set<string>()
    run(r, 0, 10 * 60 * 1000, (_t, ch) => {
      if (ch) changes++
      const L = r.look()!
      spots.add(`${L.x},${L.y},${L.body},${L.head}`)
    })
    expect(changes).toBe(1)
    expect(spots.size).toBe(1)
    expect(r.look()!.body).toBe('sitHold')
    // reactions don't move it either
    r.react('arrivals')
    expect(r.tick(10 * 60 * 1000 + 1)).toBe(false)
  })

  it('tick returns false when nothing changed, and a sleeping raccoon barely redraws', () => {
    const lib = fakeLibrary()
    const r = make(() => lib.geometry)
    r.tick(0)
    expect(r.tick(0)).toBe(false)
    r.debugPlay('nap')
    let t = run(r, STEP, 1)
    while (r.look()!.body !== 'sleep' && t < 60000) t = run(r, t, STEP)
    expect(r.look()!.body).toBe('sleep')
    let changes = 0
    run(r, t, 10000, (_t, ch) => ch && changes++)
    expect(changes).toBeLessThanOrEqual(16) // Zzz frames, not 80 ticks
  })

  it('stays in bounds with empty, tiny and changing geometry, across scenes', () => {
    const geos = [EMPTY, fakeLibrary({ scene: 'room', width: 160, height: 140, cases: 1 }).geometry, ...SCENES.map((s) => fakeLibrary({ scene: s }).geometry), { ...EMPTY, scene: 'room' as const, width: 200, height: 90, floorY: 80 }]
    let gi = 0
    const r = make(() => geos[gi], { night: true, seed: 9 })
    let t = 0
    for (let round = 0; round < 70; round++) {
      gi = round % geos.length
      if (round % 5 === 0) r.react(REACTION_LIST[round % REACTION_LIST.length] as RaccoonEvent)
      if (round % 7 === 0) r.debugPlay(BIT_LIST[round % BIT_LIST.length])
      t = run(r, t, 20000, () => {
        const g = geos[gi]
        const L = r.look()!
        expect(Number.isFinite(L.x) && Number.isFinite(L.y)).toBe(true)
        if (g.width >= 28 && r.doing !== 'scene') {
          expect(L.x).toBeGreaterThanOrEqual(14)
          expect(L.x).toBeLessThanOrEqual(g.width - 14)
        }
        if (L.clip === null) expect(L.y).toBeLessThanOrEqual(g.floorY)
        for (const p of L.props) expect(p.x >= 0 && p.x <= Math.max(0, g.width - 1)).toBe(true)
      })
    }
  })

  it('steps aside from the book under the pointer', () => {
    const lib = fakeLibrary()
    let avoid: { x: number; y: number; w: number; h: number } | null = null
    const r = make(() => lib.geometry, { avoid: () => avoid })
    let t = run(r, 0, 5000)
    const L = r.look()!
    avoid = { x: L.x - 8, y: L.y - 50, w: 16, h: 50 }
    t = run(r, t, 3000)
    const M = r.look()!
    const a = avoid
    expect(M.x - 12 >= a.x + a.w || M.x + 12 <= a.x).toBe(true)
    run(r, t, 60000, () => {
      const N = r.look()!
      if (r.doing !== 'aside') expect(N.x - 12 >= a.x + a.w || N.x + 12 <= a.x || N.y - 48 >= a.y + a.h || N.y <= a.y).toBe(true)
    })
  })

  it('is hit only on its own pixels and drops its keys when clicked', () => {
    const lib = fakeLibrary()
    const r = make(() => lib.geometry)
    r.tick(0)
    const L = r.look()!
    expect(r.hit(L.x, L.y - 16)).toBe(true) // its cardigan
    expect(r.hit(L.x, L.y - 36)).toBe(true) // its face
    expect(r.hit(L.x, L.y - 47)).toBe(false) // between its ears
    expect(r.hit(L.x + 20, L.y - 45)).toBe(false) // the box's empty corner
    expect(r.hit(L.x + 60, L.y - 6)).toBe(false)
    r.click()
    r.tick(STEP)
    expect(r.doing).toBe('keys')
  })

  it('is deterministic for a seed', () => {
    const lib = fakeLibrary()
    const a = make(() => lib.geometry, { seed: 42 })
    const b = make(() => lib.geometry, { seed: 42 })
    run(a, 0, 600000)
    run(b, 0, 600000)
    expect(JSON.stringify(a.look())).toBe(JSON.stringify(b.look()))
    expect(a.log.map((e) => e.name)).toEqual(b.log.map((e) => e.name))
  })
})

describe('raccoon sprites', () => {
  const opaque = (px: (string | null)[]): number => px.filter((c) => c).length
  it('every pose, expression and tail composes with known colours only', () => {
    for (const body of Object.keys(POSES))
      for (const face of [1, -1] as const) {
        const f = raccoonFigure(body, 'front', 'up', face)
        expect(f.px.length).toBe(BOX_W * BOX_H)
        expect(f.px.includes('#ff00ff'), body).toBe(false)
        expect(opaque(f.px), body).toBeGreaterThan(300)
      }
    for (const head of Object.keys(HEADS)) expect(raccoonFigure('stand', head, 'up', 1).px.includes('#ff00ff'), head).toBe(false)
    for (const tail of Object.keys(TAILS)) expect(raccoonFigure('stand', 'front', tail, 1).px.includes('#ff00ff'), tail).toBe(false)
  })

  it('stands about one shelf tall (48 px, ears to toes) and faces both ways', () => {
    const f = raccoonFigure('stand', 'front', 'up', 1)
    let top = BOX_H
    for (let y = 0; y < BOX_H && top === BOX_H; y++) for (let x = 0; x < BOX_W; x++) if (f.px[y * BOX_W + x]) top = Math.min(top, y)
    let bottom = 0
    for (let y = 0; y < BOX_H; y++) for (let x = 0; x < BOX_W; x++) if (f.px[y * BOX_W + x]) bottom = Math.max(bottom, y)
    expect(bottom).toBe(BOX_H - 1)
    expect(bottom - top + 1).toBeGreaterThanOrEqual(46)
    expect(bottom - top + 1).toBeLessThanOrEqual(50)
    // facing left is the mirror image, paws included
    const m = raccoonFigure('stand', 'front', 'up', -1)
    for (let y = 0; y < BOX_H; y += 7) for (let x = 0; x < BOX_W; x++) expect(m.px[y * BOX_W + x]).toBe(f.px[y * BOX_W + (BOX_W - 1 - x)])
    expect(m.anchors['2'][0]).toBe(BOX_W - 1 - f.anchors['2'][0])
  })

  it('has paws to hold things with in every upright pose', () => {
    for (const [name, p] of Object.entries(POSES)) {
      if (p.view && p.view !== 'front' && p.view !== 'rear') continue
      const f = raccoonFigure(name, 'front', 'up', 1)
      expect(f.anchors['1'], name).toBeDefined()
      expect(f.anchors['2'], name).toBeDefined()
    }
  })
})
