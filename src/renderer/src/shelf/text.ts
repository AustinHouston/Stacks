// Crisp lettering over the pixel art. Books, shelves and scenery are pixel art; names, years, counts and
// signs are drawn afterwards with canvas fillText in device pixels, in the system UI font, so they stay
// sharp at any scale. Scenes list their words as TextItems in art-pixel boxes; the view draws the visible ones.

export const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'

export interface TextItem {
  text: string
  /** The box the words must fit in, in art pixels. */
  x: number
  y: number
  w: number
  h: number
  /** Font size in CSS pixels at the usual scale (2 CSS px per art px); scales with it, never below `min`. */
  size: number
  min?: number
  weight?: number
  color: string
  /** Rotated to read bottom-to-top (a book's spine). */
  rot?: boolean
  /** Upright letters one under another, from the top of the box (a book's spine, lettered the other way). */
  stack?: boolean
  align?: 'left' | 'center' | 'right'
  /** Up to this many lines, wrapped at spaces; the last is cut with "…". Default 1. */
  lines?: number
  alpha?: number
  tabular?: boolean
  /** Line height as a multiple of the font size (default 1.18). */
  leading?: number
  /** Shrink a one-line text down to this many CSS px (at the usual scale) before cutting it with "…". */
  shrink?: number
}

/** Where the scene sits on the screen canvas. */
export interface ViewXform {
  dev: number // device pixels per art pixel
  dpr: number
  sx: number // device pixels scrolled
  oy: number // device pixels from the canvas top to the scene's top
}

const fits = new Map<string, string[]>()
const scratch = document.createElement('canvas').getContext('2d')!

export function fontFor(t: Pick<TextItem, 'size' | 'min' | 'weight' | 'tabular'>, cssPerArt: number, dpr: number): { font: string; px: number } {
  const css = Math.max(t.min ?? 11, t.size * (cssPerArt / 2))
  const px = Math.round(css * dpr * 2) / 2
  return { font: `${t.weight ?? 500} ${px}px ${FONT}`, px }
}

function cut(ctx: CanvasRenderingContext2D, s: string, max: number): string {
  if (ctx.measureText(s).width <= max) return s
  let lo = 0
  let hi = s.length
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (ctx.measureText(s.slice(0, mid).trimEnd() + '…').width <= max) lo = mid
    else hi = mid - 1
  }
  return lo ? s.slice(0, lo).trimEnd() + '…' : ''
}

/** Lines of `s` that fit `max` wide, at most `n` of them, the last cut with "…". */
function wrap(ctx: CanvasRenderingContext2D, s: string, max: number, n: number): string[] {
  if (n <= 1 || ctx.measureText(s).width <= max) return [cut(ctx, s, max)]
  const words = s.split(/\s+/).filter(Boolean)
  const out: string[] = []
  let line = ''
  let i = 0
  for (; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i]
    if (ctx.measureText(next).width <= max || !line) {
      line = next
      continue
    }
    out.push(line)
    line = words[i]
    if (out.length === n - 1) break
  }
  const rest = [line, ...words.slice(i + 1)].join(' ')
  out.push(rest)
  return out.map((l, k) => (k === out.length - 1 ? cut(ctx, l, max) : ctx.measureText(l).width > max ? cut(ctx, l, max) : l))
}

function fitted(ctx: CanvasRenderingContext2D, t: TextItem, font: string, max: number): string[] {
  const k = `${font}|${max}|${t.lines ?? 1}|${t.text}`
  let v = fits.get(k)
  if (!v) {
    if (fits.size > 6000) fits.clear()
    v = wrap(ctx, t.text, max, t.lines ?? 1)
    fits.set(k, v)
  }
  return v
}

/** The width in art pixels `s` takes at the usual scale (for laying out signs and labels). */
export function artWidth(s: string, size: number, weight = 500): number {
  scratch.font = `${weight} ${size}px ${FONT}`
  return Math.ceil(scratch.measureText(s).width / 2)
}

/** Draw the items that fall inside the canvas. */
export function drawTexts(ctx: CanvasRenderingContext2D, items: readonly TextItem[], v: ViewXform): void {
  const W = ctx.canvas.width
  const cssPerArt = v.dev / v.dpr
  ctx.save()
  ctx.textBaseline = 'middle'
  for (const t of items) {
    if (!t.text) continue
    const X = t.x * v.dev - v.sx
    const Y = t.y * v.dev + v.oy
    const bw = t.w * v.dev
    const bh = t.h * v.dev
    if (X > W || X + bw < 0) continue
    let { font, px } = fontFor(t, cssPerArt, v.dpr)
    ctx.font = font
    if (t.shrink && (t.lines ?? 1) === 1) {
      const room = t.rot ? bh : bw
      const wide = ctx.measureText(t.text).width
      if (wide > room) {
        const floor = Math.round(t.shrink * (cssPerArt / 2) * v.dpr * 2) / 2
        px = Math.max(floor, Math.floor(((px * room) / wide) * 2) / 2)
        font = `${t.weight ?? 500} ${px}px ${FONT}`
        ctx.font = font
      }
    }
    ctx.fillStyle = t.color
    ctx.globalAlpha = t.alpha ?? 1
    const lh = Math.round(px * (t.leading ?? 1.18))
    if (t.stack) {
      const chars = [...t.text]
      let lh = Math.round(px * 1.04)
      const widest = Math.max(...chars.map((c) => ctx.measureText(c).width))
      // Smaller letters before cutting: never wider than the box, never below the shrink floor.
      const floor = Math.round((t.shrink ?? t.min ?? 9) * (cssPerArt / 2) * v.dpr * 2) / 2
      const fitPx = Math.min(px, (px * bw * 0.92) / Math.max(1, widest), bh / Math.max(1, chars.length) / 1.04)
      if (fitPx < px) {
        px = Math.max(floor, Math.floor(fitPx * 2) / 2)
        font = `${t.weight ?? 500} ${px}px ${FONT}`
        ctx.font = font
        lh = Math.round(px * 1.04)
      }
      const room = Math.max(1, Math.floor(bh / lh))
      const shown = chars.length > room ? [...chars.slice(0, Math.max(1, room - 1)), '…'] : chars
      ctx.textAlign = 'center'
      shown.forEach((c, i) => ctx.fillText(c, Math.round(X + bw / 2), Math.round(Y + lh * (i + 0.5))))
    } else if (t.rot) {
      const lines = fitted(ctx, t, font, bh)
      ctx.save()
      ctx.translate(Math.round(X + bw / 2), Math.round(Y + bh))
      ctx.rotate(-Math.PI / 2)
      ctx.textAlign = t.align === 'left' ? 'left' : t.align === 'right' ? 'right' : 'center'
      const ax = t.align === 'left' ? 0 : t.align === 'right' ? bh : bh / 2
      lines.forEach((l, i) => ctx.fillText(l, Math.round(ax), Math.round((i - (lines.length - 1) / 2) * lh) + 0.5))
      ctx.restore()
    } else {
      const lines = fitted(ctx, t, font, bw)
      ctx.textAlign = t.align ?? 'center'
      const ax = t.align === 'left' ? X : t.align === 'right' ? X + bw : X + bw / 2
      const cy = Y + bh / 2
      lines.forEach((l, i) => ctx.fillText(l, Math.round(ax), Math.round(cy + (i - (lines.length - 1) / 2) * lh)))
    }
  }
  ctx.restore()
}
