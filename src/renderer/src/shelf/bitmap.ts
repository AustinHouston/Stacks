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

  readonly paint: Paint = (x, y, w, h, c) => this.fill(x, y, w, h, this.color(c, false))
  readonly paintDim: Paint = (x, y, w, h, c) => this.fill(x, y, w, h, this.color(c, true))

  copyTo(ctx: CanvasRenderingContext2D): void {
    ctx.putImageData(this.image, 0, 0)
  }
}
