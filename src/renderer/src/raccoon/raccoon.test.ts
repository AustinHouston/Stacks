import { describe, expect, it } from 'vitest'
import type { PixelPalette, RaccoonEvent, RaccoonHost, StageGeometry } from '../contracts'
import { BIT_LIST, REACTION_LIST, createRaccoon } from './index'
import { EMPTY, fakeLibrary } from './fake'

const PALETTE: PixelPalette = { bg: '#000', floor: '#111', wood: '#222', woodTop: '#333', woodDark: '#444', shadow: '#555', ink: '#666', paper: '#eee', accent: '#f00' }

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
  it('does a bit every 60–120 s or so, never the same twice in a row, pottering in between', () => {
    const lib = fakeLibrary()
    for (const seed of [1, 2, 3]) {
      const r = make(() => lib.geometry, { seed })
      run(r, 0, 3 * 3600 * 1000)
      const bits = r.log.filter((e) => e.kind === 'bit')
      expect(bits.length).toBeGreaterThan(60)
      for (let i = 1; i < bits.length; i++) {
        expect(bits[i].name).not.toBe(bits[i - 1].name)
        const gap = bits[i].at - bits[i - 1].at
        expect(gap).toBeGreaterThanOrEqual(60000)
        expect(gap).toBeLessThanOrEqual(160000)
      }
      const names = new Set(bits.map((b) => b.name))
      for (const n of BIT_LIST.filter((n) => n !== 'night')) expect(names).toContain(n)
      expect(names).not.toContain('night') // daytime
      expect(r.log.some((e) => e.kind === 'potter')).toBe(true)
    }
  })

  it('brings out the flashlight only at night', () => {
    const lib = fakeLibrary()
    const r = make(() => lib.geometry, { night: true, seed: 5 })
    run(r, 0, 3 * 3600 * 1000)
    expect(r.night).toBe(true)
    expect(r.log.some((e) => e.name === 'night')).toBe(true)
  })

  it('plays every bit and reaction to the end and comes back down to the floor', () => {
    const lib = fakeLibrary()
    for (const name of [...BIT_LIST, ...REACTION_LIST]) {
      const r = make(() => lib.geometry, { night: true })
      r.tick(0)
      r.debugPlay(name)
      r.tick(STEP)
      expect(r.doing).toBe(name)
      let t = run(r, 2 * STEP, 90000)
      expect(r.doing, name).not.toBe(name)
      // and settles back on the floor before long
      t = run(r, t, 60000, () => undefined)
      const L = r.look()!
      expect(L.x).toBeGreaterThanOrEqual(8)
      expect(L.x).toBeLessThanOrEqual(lib.geometry.width - 8)
    }
  })
})

describe('raccoon reactions', () => {
  it('preempt whatever it is doing', () => {
    const lib = fakeLibrary()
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
    // wait until it's lying down
    while (r.look()!.body !== 'sleep' && t < 60000) t = run(r, t, STEP)
    expect(r.look()!.body).toBe('sleep')
    let changes = 0
    run(r, t, 10000, (_t, ch) => ch && changes++)
    expect(changes).toBeLessThanOrEqual(16) // Zzz frames, not 80 ticks
  })

  it('stays in bounds with empty geometry, tiny geometry and geometry that keeps changing', () => {
    const lib = fakeLibrary()
    const small = fakeLibrary({ width: 120, height: 90, cases: 1 })
    const geos = [EMPTY, small.geometry, lib.geometry, { ...EMPTY, width: 200, height: 60, floorY: 50 }]
    let gi = 0
    const r = make(() => geos[gi], { night: true, seed: 9 })
    let t = 0
    for (let round = 0; round < 60; round++) {
      gi = round % geos.length
      if (round % 5 === 0) r.react(REACTION_LIST[round % REACTION_LIST.length] as RaccoonEvent)
      if (round % 7 === 0) r.debugPlay(BIT_LIST[round % BIT_LIST.length])
      t = run(r, t, 20000, () => {
        const g = geos[gi]
        const L = r.look()!
        expect(Number.isFinite(L.x) && Number.isFinite(L.y)).toBe(true)
        if (g.width >= 16) {
          expect(L.x).toBeGreaterThanOrEqual(8)
          expect(L.x).toBeLessThanOrEqual(g.width - 8)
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
    avoid = { x: L.x - 2, y: L.y - 20, w: 4, h: 20 }
    t = run(r, t, 3000)
    const M = r.look()!
    const a = avoid
    expect(M.x - 6 >= a.x + a.w || M.x + 6 <= a.x).toBe(true)
    run(r, t, 60000, () => {
      const N = r.look()!
      // never lingers over it
      if (r.doing !== 'aside') expect(N.x - 6 >= a.x + a.w || N.x + 6 <= a.x || N.y - 17 >= a.y + a.h || N.y <= a.y).toBe(true)
    })
  })

  it('is hit on its opaque pixels and drops its keys when clicked', () => {
    const lib = fakeLibrary()
    const r = make(() => lib.geometry)
    r.tick(0)
    const L = r.look()!
    expect(r.hit(L.x, L.y - 6)).toBe(true) // its cardigan
    expect(r.hit(L.x - 8, L.y - 17)).toBe(false) // the box's empty corner
    expect(r.hit(L.x + 40, L.y - 6)).toBe(false)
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
