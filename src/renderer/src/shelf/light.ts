// Light and shade over the painted scene, in stepped, dithered bands as pixel art does it: pools of lamp
// light, the gloom under a ceiling, shadows on the floor.
import { Bitmap } from './bitmap'
import { RGB } from './palette'

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16)

/** An elliptical pool of light (or shade) centred on (cx, cy), strongest in the middle, in `levels` steps. */
export function pool(bm: Bitmap, cx: number, cy: number, rx: number, ry: number, to: RGB, strength: number, levels = 4, clip?: { y0: number; y1: number }): void {
  const x0 = Math.max(0, Math.floor(cx - rx))
  const x1 = Math.min(bm.w, Math.ceil(cx + rx))
  const y0 = Math.max(clip?.y0 ?? 0, Math.floor(cy - ry))
  const y1 = Math.min(bm.h, clip?.y1 ?? bm.h, Math.ceil(cy + ry))
  for (let y = y0; y < y1; y++) {
    const dy = (y + 0.5 - cy) / ry
    for (let x = x0; x < x1; x++) {
      const dx = (x + 0.5 - cx) / rx
      const d = Math.sqrt(dx * dx + dy * dy)
      if (d >= 1) continue
      const lv = Math.floor((1 - d) * levels + BAYER[(y & 3) * 4 + (x & 3)] - 0.5)
      if (lv <= 0) continue
      bm.blend(x, y, 1, 1, to, (Math.min(levels, lv) / levels) * strength)
    }
  }
}

/** Shade a band from y0 (strongest) fading over `h` rows, dithered at the steps. */
export function gradient(bm: Bitmap, x: number, w: number, y0: number, h: number, to: RGB, strength: number, levels = 4, down = true): void {
  for (let r = 0; r < h; r++) {
    const y = down ? y0 + r : y0 - r
    const f = 1 - r / h
    for (let xx = Math.max(0, x); xx < Math.min(bm.w, x + w); xx++) {
      const lv = Math.floor(f * levels + BAYER[(y & 3) * 4 + (xx & 3)] - 0.5)
      if (lv > 0) bm.blend(xx, y, 1, 1, to, (Math.min(levels, lv) / levels) * strength)
    }
  }
}

export const BLACK: RGB = [0, 0, 0]
export const NIGHT: RGB = [16, 20, 44]
