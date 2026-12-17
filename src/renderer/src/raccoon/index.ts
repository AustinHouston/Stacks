// The raccoon librarian: a pixel raccoon about one shelf tall, in round glasses, a cardigan and a
// ring of keys, who potters about the Shelf view (the hall, the rooms, the triage room) getting into
// harmless shenanigans, and follows you in when the scene changes. The shelf calls tick(now) on a
// slow timer and redraws when it returns true, then draw(paint) after the scene.
//
//   brain.ts   what it's doing (scripts, schedule, reactions, scenes, staying out of the way)
//   bits.ts    the shenanigans and reactions themselves, and which scenes each belongs in
//   steps.ts   timed steps: walking, hopping, the ladder; scene helpers
//   sprites.ts the pixel art: hand-drawn part grids and posed parts (see its header)
//   rig.ts     the little raster the parts are built on
//   draw.ts    painting it all, with its props and marks
import type { Paint, Raccoon, RaccoonEvent } from '../contracts'
import { BITS, REACTIONS } from './bits'
import { Brain, BrainOptions, Look, RaccoonHostMore } from './brain'
import { drawLook, figureFor } from './draw'

export type { BrainOptions, Look, RaccoonHostMore }

/** The contract, plus lab-only handles for testing in isolation. */
export interface RaccoonDebug extends Raccoon {
  /** Play a specific idle bit or reaction now. */
  debugPlay(name: string): void
  /** Force night on or off (null: by the clock). */
  setNight(on: boolean | null): void
  /** Force reduced motion on or off (null: the system setting). */
  setReducedMotion(on: boolean | null): void
  /** What it's doing now, and what it has done. */
  readonly doing: string | null
  readonly log: readonly { name: string; kind: string; at: number }[]
  look(): Look | null
}

export const BIT_LIST = Object.keys(BITS)
export const REACTION_LIST = Object.keys(REACTIONS)

function safeReducedMotion(): boolean {
  try {
    // the system setting, read here rather than through theme.ts so the raccoon also runs outside a browser
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

export function createRaccoon(host: RaccoonHostMore, opts: BrainOptions = {}): RaccoonDebug {
  const brain = new Brain(host, { reducedMotion: safeReducedMotion, ...opts })
  let look: Look | null = null
  let key = ''
  let lastNow = 0

  return {
    tick(now: number): boolean {
      lastNow = now
      brain.update(now)
      look = brain.look(now)
      const k = JSON.stringify(look)
      if (k === key) return false
      key = k
      return true
    },
    draw(paint: Paint): void {
      if (!look) return
      drawLook(paint, host.palette(), look, lastNow)
    },
    react(e: RaccoonEvent): void {
      brain.react(e)
      host.requestRedraw()
    },
    hit(x: number, y: number): boolean {
      if (!look) return false
      const { f, x: fx, y: fy } = figureFor(look)
      if (look.clip !== null && y >= look.clip) return false
      if (look.clipX && (x < look.clipX[0] || x > look.clipX[1])) return false
      const i = Math.floor(x) - fx
      const j = Math.floor(y) - fy
      if (i < 0 || j < 0 || i >= f.w || j >= f.h) return false
      return f.px[j * f.w + i] !== null || f.over[j * f.w + i] !== null
    },
    click(): void {
      brain.click()
      host.requestRedraw()
    },
    get night(): boolean {
      return brain.night
    },
    debugPlay(name: string): void {
      brain.play(name)
      host.requestRedraw()
    },
    setNight(on: boolean | null): void {
      brain.nightOverride = on
    },
    setReducedMotion(on: boolean | null): void {
      brain.reducedOverride = on
    },
    get doing(): string | null {
      return brain.current
    },
    get log() {
      return brain.log
    },
    look: () => look
  }
}
