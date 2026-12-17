import { describe, expect, it } from 'vitest'
import type { PixelPalette, RaccoonEvent, RaccoonHost, StageGeometry } from '../contracts'
import { BIT_LIST, REACTION_LIST, createRaccoon } from './index'
import { BIT_SCENES, BitName } from './bits'
import { EMPTY, fakeLibrary } from './fake'
import { BOX_H, BOX_W, HEADS, POSES, TAILS, raccoonFigure } from './sprites'
import { clearSpot, coversBooks, HALF } from './steps'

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
        expect(bits.length).toBeGreaterThan(44)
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
    // and with nothing at all to work with, reactions still play ('scene' only after a real change: below)
    for (const e of (REACTION_LIST as RaccoonEvent[]).filter((e) => e !== 'scene')) {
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
    let M: ReturnType<typeof r.look> = null
    t = run(r, t + STEP, 20000, () => {
      const door = r.look()!.props.find((p) => p.k === 'door')
      if (door && (door.n ?? 0) > 0.9) sawOpen = true
      if (!M && r.doing !== 'scene') M = r.look() // the moment it has come in
    })
    expect(sawOpen).toBe(true)
    expect(r.doing).not.toBe('scene')
    M = M!
    expect(M.props.some((p) => p.k === 'door')).toBe(false)
    expect(M.y).toBe(room.geometry.floorY)
    expect(M.x).toBeGreaterThan(d.x + d.w)
  })

  it("doesn't make an entrance when it's simply there from the start, even on the shelf's own 'scene'", () => {
    const hall = fakeLibrary({ scene: 'hall' })
    // the shelf may hand over a placeholder before its first layout
    let g: StageGeometry = EMPTY
    const r = make(() => g)
    r.react('scene')
    r.tick(0)
    g = hall.geometry
    r.react('scene')
    r.tick(STEP)
    run(r, 2 * STEP, 3000, () => {
      expect(r.doing).not.toBe('scene')
      const L = r.look()!
      expect(L.x).toBeGreaterThanOrEqual(19)
      expect(L.x).toBeGreaterThan(hall.geometry.cart!.x + hall.geometry.cart!.w)
    })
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
    // and once in, it stays wholly inside the scene
    run(r, t, 60000, () => {
      if (r.doing !== 'scene') expect(r.look()!.x).toBeGreaterThanOrEqual(19)
    })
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
    for (const e of (REACTION_LIST as RaccoonEvent[]).filter((e) => e !== 'scene')) {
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
      // the card is high on the stack end: it taps the stack end itself, beside the card, from the floor
      const end = lib.geometry.bookcaseTops.find((e) => e.x0 <= sign.x && e.x1 >= sign.x + sign.w)!
      if (L.body === 'front' && L.y === lib.geometry.floorY && (Math.abs(L.x - (end.x0 - 1)) <= 28 + 2 || Math.abs(L.x - end.x1) <= 28 + 2)) near = true
      expect(L.props.some((p) => p.k === 'ladder')).toBe(false)
    })
    expect(near).toBe(true)
  })
})

describe('raccoon scene bits', () => {
  it('sorts into the open crates: the books land in them, one goes in wrong and is fished back out', () => {
    const lib = fakeLibrary({ scene: 'triage' })
    const crates = lib.geometry.crates!
    const openTop = crates.filter((k) => !crates.some((j) => j !== k && j.y < k.y && j.x < k.x + k.w - 4 && j.x + j.w > k.x + 4))
    const r = make(() => lib.geometry, { seed: 3 })
    let t = run(r, 0, 2000)
    r.debugPlay('sort')
    r.tick(t)
    expect(r.doing).toBe('sort')
    const restsIn = new Map<number, number>() // book -> the crate it last rested in
    let fished = false
    t = run(r, t + STEP, 90000, () => {
      const L = r.look()!
      for (const p of L.props) {
        if (p.n === undefined || p.n < 100 || p.clip === undefined) continue
        const k = crates.findIndex((c) => p.x >= c.x && p.x <= c.x + c.w && p.clip === c.y + 1)
        expect(k, 'a book only ever drops into a crate').toBeGreaterThanOrEqual(0)
        expect(openTop).toContain(crates[k])
        expect(p.y).toBeLessThan(p.clip!) // its top shows over the rim
        if (restsIn.has(p.n) && restsIn.get(p.n) !== k) fished = true
        restsIn.set(p.n, k)
      }
    })
    expect(r.doing).not.toBe('sort')
    expect(restsIn.size).toBe(3)
    expect(fished).toBe(true)
    expect(r.look()!.props.length).toBe(0)
  })

  it('hides in the cart: in the low tray, never above the top tray, and out again on the floor', () => {
    const lib = fakeLibrary({ scene: 'hall' })
    const cart = lib.geometry.cart!
    const r = make(() => lib.geometry)
    let t = run(r, 0, 2000)
    r.debugPlay('hide')
    r.tick(t)
    expect(r.doing).toBe('hide')
    let hidden = false
    t = run(r, t + STEP, 60000, () => {
      const L = r.look()!
      if (L.clip !== null) {
        hidden = true
        expect(L.x).toBeGreaterThanOrEqual(cart.x)
        expect(L.x).toBeLessThanOrEqual(cart.x + cart.w)
        if (r.doing === 'hide' && L.body !== 'crouch') expect(L.y - 64 + (L.dy ?? 0)).toBeGreaterThanOrEqual(cart.y + cart.h - 42 - 1)
      }
    })
    expect(hidden).toBe(true)
    expect(r.doing).not.toBe('hide')
    expect(r.look()!.clip).toBe(null)
    expect(r.look()!.y).toBe(lib.geometry.floorY)
  })
})

describe('raccoon rules', () => {
  it("doesn't idle in front of the books: standing still, it picks floor where it hides no spines", () => {
    for (const scene of ['room', 'triage'] as const) {
      const lib = fakeLibrary({ scene })
      const r = make(() => lib.geometry, { seed: 4 })
      let still = 0
      let covering = 0
      run(r, 0, 40 * 60 * 1000, () => {
        const L = r.look()!
        if (r.log.at(-1)?.kind !== 'potter' || L.y !== lib.geometry.floorY || L.body.startsWith('walk')) return
        still++
        if (coversBooks(lib.geometry, L.x)) covering++
      })
      expect(still).toBeGreaterThan(1000)
      expect(covering / still, scene).toBeLessThan(0.1)
    }
  })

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
      let held: string | null = null
      t = run(r, t, 20000, () => {
        const g = geos[gi]
        const L = r.look()!
        expect(Number.isFinite(L.x) && Number.isFinite(L.y)).toBe(true)
        // a placeholder scene (nothing laid out yet): it waits just as it was
        if (g.width < 38) {
          const k = `${L.x},${L.y}`
          if (held !== null) expect(k).toBe(held)
          held = k
          return
        }
        if (r.doing !== 'scene') {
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

  it('steps out of several click targets at once, never onto the next one', () => {
    const lib = fakeLibrary()
    let rects: { x: number; y: number; w: number; h: number }[] = []
    const r = createRaccoon({ ...host(() => lib.geometry), avoidAll: () => rects }, { seed: 3, clock: DAY, reducedMotion: () => false })
    let t = run(r, 0, 5000)
    const L = r.look()!
    // the card's book under it, and the card itself just beside, closer than a raccoon's width
    rects = [
      { x: L.x - 6, y: L.y - 40, w: 12, h: 40 },
      { x: L.x + 6 + HALF, y: L.y - 70, w: 60, h: 70 }
    ]
    t = run(r, t, 4000)
    const clear = (x: number): boolean => rects.every((a) => x - 12 >= a.x + a.w || x + 12 <= a.x)
    expect(clear(r.look()!.x)).toBe(true)
    run(r, t, 60000, () => {
      const N = r.look()!
      if (r.doing !== 'aside' && N.y === lib.geometry.floorY) expect(clear(N.x)).toBe(true)
    })
  })

  it('keeps its resting spots off the click targets', () => {
    const lib = fakeLibrary({ scene: 'hall' })
    const g = lib.geometry
    const x = clearSpot(g, 200)!
    const blocked = { ...g, keepClear: [{ x: x - 10, y: g.floorY - 30, w: 20, h: 30 }] } as typeof g
    const y = clearSpot(blocked, 200)!
    expect(y + HALF <= x - 10 || y - HALF >= x + 10).toBe(true)
  })

  it('is hit only on its own pixels and drops its keys when clicked', () => {
    const lib = fakeLibrary()
    const r = make(() => lib.geometry)
    r.tick(0)
    const L = r.look()!
    expect(r.hit(L.x, L.y - 21)).toBe(true) // its cardigan
    expect(r.hit(L.x, L.y - 46)).toBe(true) // its face
    expect(r.hit(L.x, L.y - 63)).toBe(false) // between its ears
    expect(r.hit(L.x + 28, L.y - 60)).toBe(false) // the box's empty corner
    expect(r.hit(L.x + 80, L.y - 8)).toBe(false)
    r.click()
    r.tick(STEP)
    expect(r.doing).toBe('keys')
  })

  it('says hello when clicked twice quickly: a wave, or it holds out the book it is reading', () => {
    const lib = fakeLibrary()
    const r = make(() => lib.geometry)
    let t = run(r, 0, 3000)
    r.click()
    r.tick(t)
    expect(r.doing).toBe('keys')
    r.click()
    r.tick(t + STEP) // within the double-click window
    expect(r.doing).toBe('hello')
    let waved = false
    t = run(r, t + 2 * STEP, 4000, () => (waved ||= r.look()!.body.startsWith('wave')))
    expect(waved).toBe(true)
    expect(r.look()!.props.some((p) => p.k === 'keys')).toBe(false)
    // slow clicks are two key drops, not a hello
    t = run(r, t, 5000)
    r.click()
    r.tick(t)
    t = run(r, t + STEP, 1500)
    r.click()
    r.tick(t)
    expect(r.doing).toBe('keys')
    // reading: two clicks between ticks, and it offers its book
    r.debugPlay('read')
    t = run(r, t + STEP, 8000)
    expect(r.look()!.held.some((h) => h.k === 'book')).toBe(true)
    r.click()
    r.click()
    r.tick(t)
    expect(r.doing).toBe('hello')
    let offered = false
    run(r, t + STEP, 3000, () => (offered ||= r.look()!.body === 'front' && r.look()!.held.some((h) => h.k === 'book' && h.at === '2')))
    expect(offered).toBe(true)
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

  it('stands about one shelf tall (64 px, ears to toes: a book under a 76 px plank gap) and faces both ways', () => {
    const f = raccoonFigure('stand', 'front', 'up', 1)
    let top = BOX_H
    for (let y = 0; y < BOX_H && top === BOX_H; y++) for (let x = 0; x < BOX_W; x++) if (f.px[y * BOX_W + x]) top = Math.min(top, y)
    let bottom = 0
    for (let y = 0; y < BOX_H; y++) for (let x = 0; x < BOX_W; x++) if (f.px[y * BOX_W + x]) bottom = Math.max(bottom, y)
    expect(bottom).toBe(BOX_H - 1)
    expect(bottom - top + 1).toBeGreaterThanOrEqual(62)
    expect(bottom - top + 1).toBeLessThanOrEqual(66)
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
