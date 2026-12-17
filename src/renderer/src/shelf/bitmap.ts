// An art-resolution pixel buffer. The scene is painted here with whole-pixel rectangles (fast even
// for thousands of books), then copied to an offscreen canvas once and scaled up on screen.
import { Paint } from '../contracts'
import { mix, rgb, RGB } from './palette'

export class Bitmap {
  readonly data: Uint32Array
  private readonly image: ImageData
  private colors = new Map<string, number>()
  private dimColors = new Map<string, number>()
  private dimTo: RGB = [0, 0, 0]
  private dimT = 0.6

  constructor(readonly w: number, readonly h: number) {
    this.image = new ImageData(w, h)
    this.data = new Uint32Array(this.image.data.buffer)
  }

  /** Dimmed paint mixes every colour this far toward `to` (used for books that miss the search). */
  setDim(to: string, t: number): void {
    this.dimTo = rgb(to)
    this.dimT = t
    this.dimColors.clear()
    this.lastC = ''
  }

  private pack(c: RGB): number {
    return ((255 << 24) | (c[2] << 16) | (c[1] << 8) | c[0]) >>> 0
  }

  private lastC = ''
  private lastDim = false
  private lastV = 0

  private color(c: string, dim: boolean): number {
    // Runs of the same colour (lettering, outlines) skip the lookup.
    if (c === this.lastC && dim === this.lastDim) return this.lastV
    this.lastC = c
    this.lastDim = dim
    this.lastV = this.lookup(c, dim)
    return this.lastV
  }

  private lookup(c: string, dim: boolean): number {
    const map = dim ? this.dimColors : this.colors
    let v = map.get(c)
    if (v === undefined) {
      const base = rgb(c)
      v = this.pack(dim ? mix(base, this.dimTo, this.dimT) : base)
      map.set(c, v)
    }
    return v
  }

  private fill(x: number, y: number, w: number, h: number, v: number): void {
    let x0 = x | 0
    let y0 = y | 0
    let x1 = (x + w) | 0
    let y1 = (y + h) | 0
    if (x0 < 0) x0 = 0
    if (y0 < 0) y0 = 0
    if (x1 > this.w) x1 = this.w
    if (y1 > this.h) y1 = this.h
    if (x0 >= x1 || y0 >= y1) return
    const d = this.data
    for (let yy = y0; yy < y1; yy++) d.fill(v, yy * this.w + x0, yy * this.w + x1)
  }

  private alphas = new Map<string, { a: number; c: RGB }>()
  /** A translucent colour (rgba(), or #rrggbbaa) mixes into what's there instead of covering it. */
  private translucent(c: string): { a: number; c: RGB } | null {
    if (c[0] === '#' ? c.length !== 9 : !c.startsWith('rgba')) return null
    let t = this.alphas.get(c)
    if (!t) {
      const a = c[0] === '#' ? parseInt(c.slice(7, 9), 16) / 255 : Number(c.match(/[\d.]+/g)?.[3] ?? 1)
      t = { a, c: rgb(c) }
      this.alphas.set(c, t)
    }
    return t.a < 1 ? t : null
  }

  readonly paint: Paint = (x, y, w, h, c) => {
    const t = this.translucent(c)
    if (t) this.blend(x, y, w, h, t.c, t.a)
    else this.fill(x, y, w, h, this.color(c, false))
  }
  readonly paintDim: Paint = (x, y, w, h, c) => {
    const t = this.translucent(c)
    if (t) this.blend(x, y, w, h, mix(t.c, this.dimTo, this.dimT), t.a)
    else this.fill(x, y, w, h, this.color(c, true))
  }

  /** Mix every pixel of a rectangle `t` of the way toward a colour (light, shadow, haze). */
  blend(x: number, y: number, w: number, h: number, to: RGB, t: number): void {
    let x0 = x | 0
    let y0 = y | 0
    let x1 = (x + w) | 0
    let y1 = (y + h) | 0
    if (x0 < 0) x0 = 0
    if (y0 < 0) y0 = 0
    if (x1 > this.w) x1 = this.w
    if (y1 > this.h) y1 = this.h
    if (x0 >= x1 || y0 >= y1 || t <= 0) return
    const d = this.data
    const [tr, tg, tb] = to
    for (let yy = y0; yy < y1; yy++) {
      for (let i = yy * this.w + x0, e = yy * this.w + x1; i < e; i++) {
        const v = d[i]
        const r = v & 255
        const g = (v >>> 8) & 255
        const b = (v >>> 16) & 255
        d[i] = ((255 << 24) | (Math.round(b + (tb - b) * t) << 16) | (Math.round(g + (tg - g) * t) << 8) | Math.round(r + (tr - r) * t)) >>> 0
      }
    }
  }

  /** The colour of one pixel. */
  at(x: number, y: number): RGB {
    const v = this.data[(y | 0) * this.w + (x | 0)] ?? 0
    return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255]
  }

  copyTo(ctx: CanvasRenderingContext2D): void {
    ctx.putImageData(this.image, 0, 0)
  }
}
