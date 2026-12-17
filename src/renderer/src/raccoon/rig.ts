// A tiny raster for building the raccoon out of parts: hand-drawn grids (head, ears, cardigan) and
// drawn shapes (arms, legs, tail) that are posed by numbers. Every part is outlined on its own before
// it's laid over the parts beneath, so arms read against the body and the head against the collar.
// Pure: no DOM, so the figures can be built and tested in Node.

export type Grid = readonly string[]
export type Key = Readonly<Record<string, string>>

export const OUT = '#1e1622'

export class Raster {
  readonly px: (string | null)[]
  constructor(
    readonly w: number,
    readonly h: number
  ) {
    this.px = new Array(w * h).fill(null)
  }

  set(x: number, y: number, c: string | null): void {
    x = Math.round(x)
    y = Math.round(y)
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return
    this.px[y * this.w + x] = c
  }

  get(x: number, y: number): string | null {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return null
    return this.px[y * this.w + x]
  }

  rect(x: number, y: number, w: number, h: number, c: string): void {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c)
  }

  /** A filled disc; a centre on a half pixel gives an even-width disc. */
  disc(cx: number, cy: number, r: number, c: string): void {
    const r2 = r * r + 0.3
    for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y++)
      for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
        const dx = x + 0.5 - (cx + 0.5)
        const dy = y + 0.5 - (cy + 0.5)
        if (dx * dx + dy * dy <= r2) this.set(x, y, c)
      }
  }

  /** A filled ellipse inside the box (x, y, w, h). */
  ellipse(x: number, y: number, w: number, h: number, c: string): void {
    const cx = x + w / 2
    const cy = y + h / 2
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const dx = (x + i + 0.5 - cx) / (w / 2)
        const dy = (y + j + 0.5 - cy) / (h / 2)
        if (dx * dx + dy * dy <= 1.08) this.set(x + i, y + j, c)
      }
  }

  /** A thick stroke: discs of radius r along the segment. */
  stroke(x0: number, y0: number, x1: number, y1: number, r: number, c: string): void {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)))
    for (let k = 0; k <= n; k++) this.disc(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n, r, c)
  }

  /** Paint a grid with a colour key ('.' and ' ' are clear); `flip` mirrors it in place. */
  grid(g: Grid, x: number, y: number, key: Key, flip = false): void {
    const w = Math.max(...g.map((r) => r.length))
    g.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        const ch = row[i]
        if (ch === '.' || ch === ' ') continue
        this.set(x + (flip ? w - 1 - i : i), y + j, key[ch] ?? '#ff00ff')
      }
    })
  }

  /** A copy with a one-pixel outline round everything painted (4-neighbour, so corners stay round). */
  outlined(c = OUT): Raster {
    const r = new Raster(this.w, this.h)
    for (let i = 0; i < this.px.length; i++) r.px[i] = this.px[i]
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        if (this.px[y * this.w + x]) continue
        if (this.get(x - 1, y) || this.get(x + 1, y) || this.get(x, y - 1) || this.get(x, y + 1)) r.px[y * this.w + x] = c
      }
    return r
  }

  /** Lay another raster (same size) over this one. */
  over(o: Raster, dx = 0, dy = 0): this {
    for (let y = 0; y < o.h; y++)
      for (let x = 0; x < o.w; x++) {
        const c = o.px[y * o.w + x]
        if (c) this.set(x + dx, y + dy, c)
      }
    return this
  }

  /** Recolour: every pixel whose colour is a key of `map` gets the mapped colour (rows y0..y1). */
  recolor(map: Record<string, string>, y0 = 0, y1 = this.h): void {
    for (let y = Math.max(0, y0); y < Math.min(this.h, y1); y++)
      for (let x = 0; x < this.w; x++) {
        const c = this.px[y * this.w + x]
        if (c && map[c]) this.px[y * this.w + x] = map[c]
      }
  }

  mirrored(): Raster {
    const r = new Raster(this.w, this.h)
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) r.px[y * this.w + (this.w - 1 - x)] = this.px[y * this.w + x]
    return r
  }
}

/** A row grid from its left half, mirrored (the halves meet without a shared column). */
export const sym = (half: Grid): Grid => half.map((r) => r + [...r].reverse().join(''))

/** Points along a quadratic curve, one per pixel or so. */
export function curve(p0: [number, number], p1: [number, number], p2: [number, number]): [number, number][] {
  const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) + Math.hypot(p2[0] - p1[0], p2[1] - p1[1])
  const n = Math.max(2, Math.ceil(len * 1.4))
  const pts: [number, number][] = []
  for (let k = 0; k <= n; k++) {
    const t = k / n
    const a = (1 - t) * (1 - t)
    const b = 2 * (1 - t) * t
    const c = t * t
    pts.push([a * p0[0] + b * p1[0] + c * p2[0], a * p0[1] + b * p1[1] + c * p2[1]])
  }
  return pts
}
