// The library's interior behind a stack seen side-on: the far side of a gothic nave. Clustered piers rise to
// capitals, and from each one the vault's ribs fan up overhead to gilded bosses along the ridge; between the
// piers, pointed wall ribs frame tall clerestory windows of stained glass, over a triforium and the arcade into
// the side aisle. The stack stands well in front of it, so the stonework is hazed a little by the distance.
import { Bitmap } from './bitmap'
import { BLACK, gradient, pool } from './light'
import { hex, mix, RGB, rgb, ShelfPalette } from './palette'

export const NAVE_BAY = 88 // pier to pier
const PIER = 12

export interface NaveFrame {
  W: number
  H: number
  /** The top of the stack in front: the windows' sills sit just above it. */
  caseTop: number
  /** Where the far wall meets the floor (hidden behind the stack, seen past its ends). */
  base: number
  night: boolean
}

interface Stone {
  stone: string
  hi: string
  lo: string
  deep: string
  joint: string
  web: RGB
  aisle: string
  lead: string
  glass: string[] // blue, light blue, ruby, gold, green, violet
  glassHi: string
}

function stoneTones(C: ShelfPalette, night: boolean): Stone {
  const dark = !!C.dark
  const wall = rgb(C.bg)
  let stone = dark ? mix(wall, [86, 80, 84], 0.5) : mix(wall, [192, 182, 166], 0.55)
  if (night) stone = stone.map((v, i) => Math.round(v * (dark ? [0.9, 0.84, 0.8] : [0.7, 0.58, 0.48])[i])) as RGB
  const W: RGB = [255, 255, 255]
  // Glass glows by day; at dusk (a dark theme) and at night only its colour is left, deep and low.
  const lit = !night && !dark
  const g = (c: RGB): string => hex(lit ? c : mix(c, [14, 16, 34], night ? 0.62 : 0.45))
  return {
    stone: hex(stone),
    hi: hex(mix(stone, W, dark ? 0.08 : 0.2)),
    lo: hex(mix(stone, BLACK, dark ? 0.16 : 0.1)),
    deep: hex(mix(stone, BLACK, dark ? 0.36 : 0.26)),
    joint: hex(mix(stone, BLACK, dark ? 0.08 : 0.05)),
    web: mix(stone, W, dark ? 0.04 : 0.12),
    aisle: hex(mix(stone, BLACK, dark ? 0.66 : 0.6)),
    lead: hex(mix(stone, [20, 16, 22], 0.8)),
    glass: [g([38, 74, 164]), g([96, 150, 214]), g([168, 38, 52]), g([222, 172, 64]), g([46, 128, 84]), g([104, 58, 138])],
    glassHi: g([236, 232, 214])
  }
}

/** Left and right (exclusive) of a pointed arch's row `ly` (0 at the apex), `w` wide and springing `rise` below
 *  the apex: two arcs, each centred on the far springing line. Below the springing it is the full width. */
function pointed(w: number, rise: number, ly: number): [number, number] | null {
  if (ly < 0) return null
  if (ly >= rise) return [0, w]
  const r = (rise * rise + (w * w) / 4) / w // radius that springs at the sides and meets at the apex
  const dy = rise - ly - 0.5
  const dx = Math.sqrt(Math.max(0, r * r - dy * dy))
  const left = Math.round(r - dx) // the left arc is centred on the springing line at x = r; the right mirrors it
  const right = Math.round(w - (r - dx))
  const a = Math.max(0, left)
  const b = Math.min(w, right)
  return b > a ? [a, b] : null
}

/** Pier centres across the scene: one bay is centred on the middle of the scene. */
export function piers(W: number): number[] {
  const off = ((Math.round(W / 2 - NAVE_BAY / 2) % NAVE_BAY) + NAVE_BAY) % NAVE_BAY
  const out: number[] = []
  for (let x = off - NAVE_BAY; x <= W + NAVE_BAY; x += NAVE_BAY) out.push(x)
  return out
}

/** The heights the nave is drawn to, from the top of the stack in front. */
export function naveLevels(caseTop: number): { spring: number; apex: number; winTop: number; sill: number } {
  const spring = Math.round(caseTop * 0.6)
  const apex = Math.max(16, Math.round(caseTop * 0.3))
  const sill = caseTop - 10
  return { spring, apex, winTop: apex + 5, sill }
}

export function drawNave(bm: Bitmap, C: ShelfPalette, f: NaveFrame): void {
  const p = bm.paint
  const t = stoneTones(C, f.night)
  const { spring, apex, winTop, sill } = naveLevels(f.caseTop)
  const base = f.base
  const W = f.W

  // ---------- Ashlar: coursed stone, every joint a shade darker ----------
  p(0, 0, W, base, t.stone)
  for (let y = spring + 6; y < base; y += 8) {
    p(0, y, W, 1, t.joint)
    const odd = ((y - spring) >> 3) & 1
    for (let x = odd ? 9 : 0; x < W; x += 18) p(x, y + 1, 1, 7, t.joint)
  }

  const ps = piers(W)
  const half = PIER / 2

  // ---------- Each bay: the arcade, the triforium, the window, the vault over it ----------
  for (let k = 0; k < ps.length - 1; k++) {
    const x0 = ps[k] + half
    const x1 = ps[k + 1] - half
    const bw = x1 - x0
    const mid = (ps[k] + ps[k + 1]) / 2

    // The vault's cells above the wall rib: the one over the window catches its light; the ones beside the
    // transverse ribs turn away into shade. All of it darkens with height.
    const rise = spring - apex
    const pl = ps[k]
    const pr = ps[k + 1]
    for (let y = 0; y < spring; y++) {
      const s = pointed(bw, rise, y - apex)
      const u = 1 - y / spring
      const dx = Math.round((NAVE_BAY / 2) * Math.pow(u, 1.7))
      const xl = pl + dx
      const xr = pr - dx
      const lit = hex(mix(t.web, BLACK, 0.02 + 0.2 * u * u))
      const shade = hex(mix(t.web, BLACK, (C.dark ? 0.2 : 0.16) + 0.26 * u))
      const seg = (a: number, b: number, c: string): void => {
        // Leave the wall inside the wall rib alone.
        const wa = s ? x0 + s[0] : Infinity
        const wb = s ? x0 + s[1] : -Infinity
        if (b <= wa || a >= wb) return p(a, y, b - a, 1, c)
        if (a < wa) p(a, y, wa - a, 1, c)
        if (b > wb) p(wb, y, b - wb, 1, c)
      }
      seg(pl, xl, shade)
      seg(xl, xr, lit)
      seg(xr, pr, shade)
    }
    // Faint courses in the web, following the vault's curve.
    for (let y = 4; y < spring - 4; y += 6) {
      const s = pointed(bw, rise, y - apex)
      const a = s ? s[0] : bw / 2
      for (let x = 2; x < a - 2; x += 2) p(x0 + x, y + Math.round((x / bw) * 3), 1, 1, t.joint)
      if (s) for (let x = s[1] + 2; x < bw - 2; x += 2) p(x0 + x, y + Math.round(((bw - x) / bw) * 3), 1, 1, t.joint)
    }
    // The wall rib: a moulded pointed arch.
    for (let y = apex; y < spring; y++) {
      const s = pointed(bw, rise, y - apex)
      if (!s) continue
      p(x0 + s[0] - 1, y, 2, 1, t.hi)
      p(x0 + s[1] - 1, y, 2, 1, t.lo)
    }
    p(Math.round(mid) - 1, apex - 1, 2, 2, t.hi)

    // The clerestory window: two lancets and a rose in a pointed frame, with a deep stone reveal.
    const gw = Math.max(24, Math.round(bw * 0.56)) & ~1
    const gx = Math.round(mid - gw / 2)
    const gTop = winTop
    const gRise = Math.round(gw * 0.78)
    const gH = sill - gTop
    if (gH > 24) window(p, t, gx, gTop, gw, gRise, gH, k)

    // The triforium below the sill: a little arcade of dark openings.
    const ty = sill + 4
    p(x0, sill + 1, bw, 1, t.hi)
    p(x0, sill + 2, bw, 1, t.deep)
    const n = Math.max(3, Math.floor((bw - 6) / 10))
    const step = (bw - 6) / n
    for (let i = 0; i < n; i++) {
      const ox = Math.round(x0 + 3 + i * step + 2)
      const ow = Math.round(step) - 4
      for (let y = 0; y < 14; y++) {
        const s = pointed(ow, 4, y)
        if (s) p(ox + s[0], ty + y, s[1] - s[0], 1, t.aisle)
      }
    }
    p(x0, ty + 15, bw, 1, t.hi)
    p(x0, ty + 16, bw, 1, t.deep)

    // The arcade into the side aisle, its far wall in gloom with a small lit window.
    const ay = ty + 22
    const aw = bw - 8
    const aRise = Math.round(aw * 0.62)
    for (let y = ay; y < base; y++) {
      const s = pointed(aw, aRise, y - ay)
      if (!s) continue
      p(x0 + 4 + s[0] - 2, y, 2, 1, t.hi)
      p(x0 + 4 + s[0], y, s[1] - s[0], 1, t.aisle)
      p(x0 + 4 + s[1], y, 2, 1, t.deep)
    }
    const lw = 8
    const ly = ay + aRise - 4
    for (let y = 0; y < 22 && ly + y < base - 6; y++) {
      const s = pointed(lw, 4, y)
      if (s) p(Math.round(mid - lw / 2) + s[0], ly + y, s[1] - s[0], 1, t.glass[(y >> 2) & 1 ? 1 : 0])
    }
  }

  // ---------- Piers and the ribs that spring from them ----------
  for (const pc of ps) {
    const x = pc - half
    // Clustered shafts: a half-shaft each side of the main one.
    const cols = [t.lo, t.hi, t.stone, t.deep, t.hi, t.hi, t.stone, t.stone, t.lo, t.deep, t.stone, t.lo]
    cols.forEach((c, i) => p(x + i, spring, 1, base - spring, c))
    for (let y = spring + 44; y < base - 10; y += 44) {
      p(x - 1, y, PIER + 2, 1, t.hi)
      p(x - 1, y + 1, PIER + 2, 1, t.deep)
    }
    // Base.
    p(x - 2, base - 6, PIER + 4, 1, t.hi)
    p(x - 2, base - 5, PIER + 4, 5, t.lo)
    // Capital: a band of stiff-leaf foliage.
    p(x - 2, spring - 1, PIER + 4, 1, t.hi)
    for (let i = 0; i < PIER + 2; i++) p(x - 1 + i, spring, 1, 3, i % 3 === 0 ? t.deep : i % 3 === 1 ? t.hi : t.stone)
    p(x - 2, spring + 3, PIER + 4, 1, t.deep)

    // Ribs: the transverse rib straight up overhead, and the diagonals curving in to the bosses either side.
    for (let y = 0; y < spring - 1; y++) {
      const wgt = 4 + Math.round((1 - y / spring) * 3)
      const rx = Math.round(pc - wgt / 2)
      p(rx - 1, y, 1, 1, t.deep)
      p(rx, y, 1, 1, t.hi)
      p(rx + 1, y, wgt - 2, 1, t.stone)
      p(rx + wgt - 1, y, 1, 1, t.lo)
      p(rx + wgt, y, 1, 1, t.deep)
    }
    for (const dir of [-1, 1]) {
      let prev = pc
      for (let y = spring - 2; y >= 0; y--) {
        const u = 1 - y / spring
        const xr = Math.round(pc + dir * (NAVE_BAY / 2) * Math.pow(u, 1.7))
        const a = Math.min(prev, xr)
        const b = Math.max(prev, xr)
        p(a - 1, y, b - a + 3, 1, t.stone)
        p(a - 1, y, 1, 1, dir < 0 ? t.lo : t.hi)
        p(b + 1, y, 1, 1, dir < 0 ? t.hi : t.lo)
        p(dir < 0 ? a - 2 : b + 2, y + 1, 1, 1, t.deep)
        prev = xr
      }
    }
  }
  // The ridge rib along the crown, and a gilded boss where the ribs meet over each bay.
  p(0, 0, W, 2, t.stone)
  p(0, 2, W, 1, t.lo)
  for (let k = 0; k < ps.length - 1; k++) boss(p, C, Math.round((ps[k] + ps[k + 1]) / 2), 2)
  for (const pc of ps) boss(p, C, pc, 1, true)

  // ---------- Depth: the vault in gloom high up, the far wall hazed ----------
  gradient(bm, 0, W, 0, Math.round(spring * 0.8), BLACK, C.dark ? 0.3 : 0.18, 4)
  bm.blend(0, spring, W, base - spring, C.dark ? [18, 16, 28] : [238, 230, 216], C.dark ? 0.12 : 0.14)
  // Daylight from the clerestory: a glow round each window and soft beams slanting down into the nave.
  if (!f.night && !C.dark) {
    for (let k = 0; k < ps.length - 1; k++) {
      const mid = (ps[k] + ps[k + 1]) / 2
      pool(bm, mid, (winTop + sill) / 2, NAVE_BAY * 0.5, (sill - winTop) * 0.7, [255, 246, 222], 0.12, 3)
      beam(bm, mid, sill, base, f.H)
    }
  }
}

/** Two lancets and a rose window, set in a pointed frame. */
function window(p: Bitmap['paint'], t: Stone, gx: number, gy: number, gw: number, rise: number, gh: number, k: number): void {
  // The reveal and frame.
  for (let y = -2; y < gh + 1; y++) {
    const s = pointed(gw + 4, rise + 2, y + 2)
    if (s) p(gx - 2 + s[0], gy + y, s[1] - s[0], 1, t.deep)
  }
  for (let y = 0; y < gh; y++) {
    const s = pointed(gw, rise, y)
    if (s) p(gx + s[0], gy + y, s[1] - s[0], 1, t.hi)
  }
  // The lights: each lancet half the width (less the mullion), springing lower than the frame.
  const lw = (gw - 6) / 2
  const lTop = Math.round(rise * 0.62)
  const lRise = Math.round(lw * 0.9)
  const rc = Math.max(3, Math.round(gw * 0.2)) // the rose's radius
  const rx = gx + gw / 2
  const ry = gy + Math.round(rise * 0.42)
  const inLancet = (x: number, y: number): number => {
    const ly = y - gy - lTop
    for (let i = 0; i < 2; i++) {
      const lx = x - (gx + 2 + i * (lw + 2))
      const s = pointed(Math.round(lw), lRise, ly)
      if (s && lx >= s[0] && lx < s[1] && y < gy + gh - 2) return i + 1
    }
    return 0
  }
  const inRose = (x: number, y: number): boolean => (x + 0.5 - rx) ** 2 + (y + 0.5 - ry) ** 2 <= rc * rc
  for (let y = gy; y < gy + gh; y++) {
    for (let x = gx; x < gx + gw; x++) {
      const lan = inLancet(x, y)
      const rose = !lan && inRose(x, y)
      if (!lan && !rose) continue
      let c: string
      if (rose) {
        const d = Math.sqrt((x + 0.5 - rx) ** 2 + (y + 0.5 - ry) ** 2)
        const ang = Math.atan2(y + 0.5 - ry, x + 0.5 - rx)
        const petal = Math.floor(((ang + Math.PI) / (2 * Math.PI)) * 8)
        if (d < 1.6) c = t.glass[3]
        else if (Math.abs(d - rc * 0.55) < 0.6 || Math.abs(((ang + Math.PI) / (2 * Math.PI)) * 8 - petal) < 0.12) c = t.lead
        else c = d < rc * 0.55 ? t.glass[petal & 1 ? 3 : 2] : t.glass[petal & 1 ? 0 : 1]
        if (d > rc - 1) c = t.lead
      } else {
        // Quarries in lead cames, a band of figured roundels every few rows.
        const lx = x - gx
        const ly = y - gy
        const col = Math.floor(lx / 3)
        const row = Math.floor(ly / 4)
        if (lx % 3 === 0 || ly % 4 === 0) c = t.lead
        else {
          const band = (row + k) % 7
          const h = ((col * 7 + row * 13 + k * 5 + lan * 3) >>> 0) % 11
          if (band === 2 || band === 3) c = h < 5 ? t.glass[2] : h < 8 ? t.glass[3] : t.glass[4]
          else if (band === 5) c = h < 6 ? t.glass[5] : t.glass[1]
          else c = h < 7 ? t.glass[0] : h < 9 ? t.glass[1] : t.glass[3]
          if (h === 10 && band !== 2) c = t.glassHi
        }
      }
      p(x, y, 1, 1, c)
    }
  }
  // The sill.
  p(gx - 3, gy + gh, gw + 6, 1, t.hi)
  p(gx - 3, gy + gh + 1, gw + 6, 1, t.deep)
}

/** A carved boss, gilded. */
function boss(p: Bitmap['paint'], C: ShelfPalette, cx: number, y: number, small = false): void {
  if (small) {
    p(cx - 2, y, 4, 3, C.goldDark)
    p(cx - 1, y, 2, 2, C.gold)
    return
  }
  p(cx - 3, y, 7, 5, C.goldDark)
  p(cx - 2, y - 1, 5, 7, C.goldDark)
  p(cx - 2, y, 5, 5, C.gold)
  p(cx - 1, y, 2, 2, C.goldLight)
  p(cx, y + 2, 1, 1, C.goldDark)
}

/** A shaft of daylight slanting down from a window to the floor, in dithered bands. */
function beam(bm: Bitmap, cx: number, y0: number, y1: number, H: number): void {
  const warm: RGB = [255, 248, 226]
  const bottom = Math.min(H, y1 + 30)
  for (let y = y0 + 2; y < bottom; y++) {
    const t = (y - y0) / (bottom - y0)
    const x = Math.round(cx - 10 + t * 46)
    const w = Math.round(18 + t * 14)
    const a = 0.1 * (1 - t * 0.6)
    for (let i = 0; i < w; i++) if (((x + i + y) & 3) !== 0 || i > 2) bm.blend(x + i, y, 1, 1, warm, i < 3 || i > w - 4 ? a * 0.5 : a)
  }
}
