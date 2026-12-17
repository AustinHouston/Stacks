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
  /** The height the nave is drawn for: its windows' sills sit just above it. The stack in front may stand taller. */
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

    // The arcade into the side aisle: through each arch, a corner of the library in the aisle's shade.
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
    aisleScene(bm, t, C, { x: x0 + 4, y: ay, w: aw, rise: aRise, base, k: bayIndex(ps[k]), night: f.night })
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
  // The haze fades in below the springing (a hard edge there would cut across the windows); dark at night.
  const hazeC: [number, number, number] = C.dark || f.night ? [18, 16, 28] : [238, 230, 216]
  const hazeA = C.dark ? 0.12 : 0.14
  const fade = 18
  bm.blend(0, spring + fade, W, base - spring - fade, hazeC, hazeA)
  gradient(bm, 0, W, spring + fade - 1, fade, hazeC, hazeA, 4, false)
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

// ---------- The side aisle, seen through the arcade ----------

/** A stable number for the bay whose left pier is at `pc`, so a bay keeps its scene. */
function bayIndex(pc: number): number {
  return Math.round(pc / NAVE_BAY) + 1000
}

function rnd(a: number, b: number): number {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) >>> 0
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

interface Arch {
  x: number
  y: number
  w: number
  rise: number
  base: number
  k: number
  night: boolean
}

const AISLE_BOOKS: RGB[] = [[124, 54, 50], [54, 96, 74], [48, 68, 108], [178, 140, 62], [50, 110, 112], [100, 66, 106], [162, 88, 54], [114, 112, 62], [86, 100, 126], [132, 94, 58], [214, 198, 164]]

/** What is seen through one arch: the side aisle's far wall with its own tall window, its floor, and one of six
 *  corners of the library (tall stacks with a ladder, a reading table, a globe, a chained book on a lectern,
 *  a saint in a niche, a card catalogue). It is farther back and in shade, so it is hazed; its lamps and
 *  candles glow, more at night and in a dark theme. */
function aisleScene(bm: Bitmap, t: Stone, C: ShelfPalette, a: Arch): void {
  const dark = !!C.dark
  const span = (y: number): [number, number] | null => {
    const s = pointed(a.w, a.rise, y - a.y)
    return s ? [a.x + s[0], a.x + s[1]] : null
  }
  // Paint, clipped to the opening.
  const p = (x: number, y: number, w: number, h: number, c: string): void => {
    for (let yy = Math.max(y, a.y); yy < Math.min(y + h, a.base); yy++) {
      const s = span(yy)
      if (!s) continue
      const x0 = Math.max(x, s[0])
      const x1 = Math.min(x + w, s[1])
      if (x1 > x0) bm.paint(x0, yy, x1 - x0, 1, c)
    }
  }
  const dot = (x: number, y: number, c: string): void => p(x, y, 1, 1, c)
  const glow = (cx: number, cy: number, r: number, c: RGB, strength: number): void => {
    for (let yy = Math.floor(cy - r); yy < cy + r; yy++) {
      const s = span(yy)
      if (!s || yy >= a.base) continue
      for (let xx = Math.max(s[0], Math.floor(cx - r)); xx < Math.min(s[1], cx + r); xx++) {
        const d = Math.hypot(xx + 0.5 - cx, (yy + 0.5 - cy) * 1.2) / r
        if (d >= 1) continue
        const lv = Math.floor((1 - d) * 4 + ((xx ^ yy) & 1 ? 0.25 : -0.25))
        if (lv > 0) bm.blend(xx, yy, 1, 1, c, (Math.min(4, lv) / 4) * strength)
      }
    }
  }

  const aisle = rgb(t.aisle)
  const shade = (c: RGB, f: number): string => hex(mix(c, aisle, f))
  const stone = rgb(t.stone)
  const wood = shade(rgb(C.wood), 0.42)
  const woodLo = shade(rgb(C.woodDark), 0.42)
  const woodHi = shade(rgb(C.woodTop), 0.42)
  const back = hex(mix(aisle, BLACK, 0.35))
  const brass = shade(rgb(C.brass), 0.3)
  const brassHi = shade(rgb(C.brassLight), 0.3)
  const iron = hex(mix(aisle, BLACK, 0.5))
  const cream = shade([236, 226, 200], 0.28)
  const creamHi = shade([250, 244, 226], 0.2)
  const gutter = shade([150, 130, 100], 0.3)
  const gold = shade(rgb(C.gold), 0.35)
  const warm = rgb(C.warm)
  const lit = a.night || dark
  const flame = '#ffd27a'
  const flameCore = '#fff4c8'

  const H = a.base - a.y
  const left = a.x + 3
  const right = a.x + a.w - 3
  const room = right - left
  const mid = Math.round(a.x + a.w / 2)
  const floorTop = a.base - 12 // where the aisle's far wall meets its floor
  const g = a.base - 5 // where things stand
  const sill = Math.round(a.y + H * 0.5) // the aisle window's sill
  const tall = g - sill - 4 // what fits under the window
  const vy = a.y + Math.round(a.rise * 0.5)

  // ---------- The far wall: coursed stone in shade, the aisle's vault over it, a floor of flags ----------
  const wallC = shade(stone, 0.72)
  const wallJ = shade(stone, 0.8)
  p(a.x, a.y, a.w, floorTop - a.y, wallC)
  for (let y = floorTop - 7, r = 0; y > vy + 2; y -= 7, r++) {
    p(a.x, y, a.w, 1, wallJ)
    for (let x = a.x + (r & 1 ? 6 : 0); x < a.x + a.w; x += 12) p(x, y + 1, 1, 6, wallJ)
  }
  // The aisle's vault: two cells meeting at a rib, darker toward the top.
  for (let y = a.y; y < vy; y++) {
    const u = (vy - y) / (vy - a.y)
    p(a.x, y, a.w, 1, shade(stone, 0.8 + 0.12 * u))
    const dx = Math.round((a.w / 2) * Math.pow(1 - u, 1.6))
    dot(mid - dx - 1, y, shade(stone, 0.6))
    dot(mid + dx, y, shade(stone, 0.6))
  }
  p(a.x, vy, a.w, 1, shade(stone, 0.6))
  p(a.x, vy + 1, a.w, 1, shade(stone, 0.86))
  p(a.x, floorTop, a.w, a.base - floorTop, shade(stone, 0.55))
  p(a.x, floorTop, a.w, 1, shade(stone, 0.85))
  for (let y = floorTop + 4, r = 0; y < a.base; y += 4, r++) {
    p(a.x, y, a.w, 1, shade(stone, 0.64))
    for (let x = a.x + (r & 1 ? 5 : 0); x < a.x + a.w; x += 13) dot(x, y + 1, shade(stone, 0.64))
  }

  // ---------- Pieces ----------
  /** The aisle's window: two lancets under a small quatrefoil, high in the far wall. */
  const aisleWindow = (cx: number, top: number, w: number, bottom: number): void => {
    const h = bottom - top
    const rise = Math.round(w * 0.62)
    for (let yy = -1; yy < h + 1; yy++) {
      const s = pointed(w + 4, rise + 1, yy + 1)
      if (s) p(cx - (w + 4) / 2 + s[0], top + yy, s[1] - s[0], 1, shade(stone, 0.9))
    }
    for (let yy = 0; yy < h; yy++) {
      const s = pointed(w, rise, yy)
      if (s) p(cx - w / 2 + s[0], top + yy, s[1] - s[0], 1, shade(stone, 0.55))
    }
    const lw = Math.max(3, Math.floor((w - 5) / 2))
    const lTop = top + Math.round(rise * 0.6)
    for (let i = 0; i < 2; i++) {
      const lx = Math.round(cx - w / 2 + 2 + i * (lw + 1))
      for (let yy = 0; yy < bottom - 2 - lTop; yy++) {
        const s = pointed(lw, Math.round(lw * 0.8), yy)
        if (!s) continue
        for (let xx = s[0]; xx < s[1]; xx++) {
          const q = (xx + yy) % 4 === 0 || (xx - yy + 64) % 4 === 0
          const band = Math.floor(yy / 5) % 4
          dot(lx + xx, lTop + yy, q ? t.lead : band === 1 ? t.glass[2] : band === 3 ? t.glass[3] : t.glass[(xx + i) % 2])
        }
      }
    }
    // The quatrefoil.
    const qy = top + Math.round(rise * 0.38)
    for (const [dx, dy] of [[0, -2], [2, 0], [0, 2], [-2, 0]]) p(cx - 1 + dx, qy + dy, 2, 2, t.glass[1])
    p(cx - 1, qy, 2, 1, t.glass[3])
    p(cx - w / 2 - 2, bottom, w + 4, 1, shade(stone, 0.45))
    p(cx - w / 2 - 2, bottom + 1, w + 4, 1, shade(stone, 0.92))
  }
  const bookcase = (x: number, w: number, h: number, seed: number): void => {
    const y0 = g - h
    p(x, y0, w, h, woodLo)
    p(x + 2, y0 + 4, w - 4, h - 7, back)
    // Crown and plinth.
    p(x - 1, y0, w + 2, 3, wood)
    p(x - 1, y0, w + 2, 1, woodHi)
    p(x, y0 + 3, w, 1, woodLo)
    p(x, g - 3, w, 3, wood)
    p(x, g - 3, w, 1, woodHi)
    p(x, y0, 1, h, wood)
    p(x + w - 1, y0, 1, h, woodLo)
    for (let sy = y0 + 4, row = 0; sy + 10 <= g - 3; sy += 12, row++) {
      // Spines: a row of small books, now and then a gap or one lying flat.
      let bx = x + 2
      let i = 0
      while (bx < x + w - 2) {
        const r = rnd(seed * 31 + row, i)
        if (r < 0.06 && bx + 6 < x + w - 2) {
          const col = AISLE_BOOKS[Math.floor(rnd(seed + 5, row * 40 + i) * AISLE_BOOKS.length)]
          p(bx, sy + 8, 6, 2, shade(col, 0.38))
          bx += 7
          i++
          continue
        }
        if (r < 0.1) {
          bx += 2
          i++
          continue
        }
        const bw = r < 0.7 ? 2 : 3
        const bh = 7 + Math.floor(rnd(seed + row * 7, i * 3) * 4)
        const col = AISLE_BOOKS[Math.floor(rnd(seed, row * 40 + i) * AISLE_BOOKS.length)]
        const bx1 = Math.min(bx + bw, x + w - 2)
        p(bx, sy + 10 - bh, bx1 - bx, bh, shade(col, 0.38))
        p(bx, sy + 10 - bh, bx1 - bx, 1, shade(col, 0.2))
        if (bh > 8 && bx1 - bx > 2) p(bx + 1, sy + 12 - bh, 1, 1, gold)
        bx = bx1
        i++
      }
      p(x + 1, sy + 10, w - 2, 1, woodHi)
      p(x + 1, sy + 11, w - 2, 1, woodLo)
    }
  }
  const ladder = (x: number, top: number): void => {
    p(x - 3, top - 1, 14, 1, brassHi) // the rail it hangs from
    p(x - 3, top, 14, 1, brass)
    for (let y = top; y < g; y++) {
      const dx = Math.round((y - top) * 0.2)
      dot(x + dx, y, woodHi)
      dot(x + dx + 7, y, wood)
      if ((y - top) % 6 === 3) p(x + dx + 1, y, 6, 1, wood)
    }
    dot(x, top, brassHi)
    dot(x + 7, top, brassHi)
  }
  const table = (cx: number, w: number, ty: number): void => {
    p(cx - w / 2, ty, w, 3, wood)
    p(cx - w / 2, ty, w, 1, woodHi)
    p(cx - w / 2 + 1, ty + 3, w - 2, 1, woodLo)
    for (const lx of [cx - w / 2 + 2, cx + w / 2 - 4]) {
      p(lx, ty + 3, 2, g - ty - 3, woodLo)
      dot(lx, ty + 3, wood)
    }
    p(cx - w / 2 + 3, ty + Math.round((g - ty) * 0.6), w - 6, 1, woodLo)
  }
  const bankersLamp = (cx: number, ty: number): [number, number] => {
    p(cx - 3, ty - 1, 7, 1, brass)
    p(cx - 2, ty - 2, 5, 1, brassHi)
    p(cx, ty - 7, 1, 5, brass)
    p(cx - 5, ty - 10, 11, 3, '#2b6040')
    p(cx - 4, ty - 11, 9, 1, '#3f8a5c')
    p(cx - 3, ty - 12, 7, 1, '#4f9c6c')
    p(cx - 5, ty - 7, 11, 1, lit ? '#f6dc90' : '#d8c58c')
    return [cx, ty - 5]
  }
  const openBook = (cx: number, ty: number): void => {
    p(cx - 6, ty - 2, 12, 2, cream)
    p(cx - 6, ty - 3, 5, 1, creamHi)
    p(cx + 1, ty - 3, 5, 1, creamHi)
    p(cx, ty - 3, 1, 3, gutter)
    for (let i = 0; i < 2; i++) {
      p(cx - 5, ty - 2 + i, 4, 1, gutter)
      p(cx + 2, ty - 2 + i, 3, 1, gutter)
    }
  }
  const bookPile = (x: number, ty: number, n: number, seed: number): void => {
    for (let i = 0; i < n; i++) {
      const col = AISLE_BOOKS[Math.floor(rnd(seed, i) * AISLE_BOOKS.length)]
      const w = 8 + Math.floor(rnd(seed + 3, i) * 3)
      const off = Math.floor(rnd(seed + 9, i) * 3) - 1
      p(x + off, ty - 2 * (i + 1), w, 2, shade(col, 0.35))
      p(x + off, ty - 2 * (i + 1), w, 1, shade(col, 0.18))
      dot(x + off + w - 1, ty - 2 * (i + 1) + 1, cream)
    }
  }
  const chair = (x: number, facingLeft: boolean): void => {
    const sy = g - 10
    p(x, sy, 10, 2, wood)
    p(x, sy, 10, 1, woodHi)
    const bx = facingLeft ? x + 8 : x
    p(bx, sy - 13, 2, 13, wood)
    dot(bx, sy - 13, woodHi)
    p(facingLeft ? bx - 2 : bx + 2, sy - 11, 2, 1, woodLo)
    p(facingLeft ? bx - 2 : bx + 2, sy - 6, 2, 1, woodLo)
    p(x, sy + 2, 2, g - sy - 2, woodLo)
    p(x + 8, sy + 2, 2, g - sy - 2, woodLo)
  }
  const globe = (cx: number, r: number): void => {
    const cy = g - r - 14
    for (let yy = -r; yy <= r; yy++)
      for (let xx = -r; xx <= r; xx++) {
        if (xx * xx + yy * yy > r * r) continue
        const n = Math.sin(xx * 0.7 + a.k) + Math.cos(yy * 0.9 - xx * 0.3) + Math.sin((xx + yy) * 0.45)
        const land = n > 0.7 && Math.abs(yy) < r - 1
        let c = land ? shade([110, 136, 74], 0.3) : shade([64, 104, 148], 0.3)
        if (xx * xx + yy * yy > (r - 1) * (r - 1) && xx + yy > 0) c = land ? shade([80, 100, 56], 0.4) : shade([44, 74, 112], 0.4)
        else if ((xx + r * 0.35) ** 2 + (yy + r * 0.35) ** 2 < 4) c = shade([190, 214, 228], 0.3)
        dot(cx + xx, cy + yy, c)
      }
    // The brass meridian, tilted, and the horizon ring.
    for (let th = 0; th < 96; th++) {
      const an = (th / 96) * Math.PI * 2
      dot(Math.round(cx + Math.cos(an) * (r + 2) * 0.35 + Math.sin(an) * 0.9), Math.round(cy + Math.sin(an) * (r + 2)), brassHi)
    }
    p(cx - r - 3, cy + 1, 2 * r + 7, 1, brass)
    p(cx - r - 2, cy + 2, 2 * r + 5, 1, woodLo)
    // The stand: a turned column on three feet.
    p(cx - 1, cy + r + 1, 3, g - cy - r - 4, wood)
    dot(cx - 1, cy + r + 1, woodHi)
    p(cx - 2, cy + r + 5, 5, 2, woodHi)
    p(cx - 7, g - 3, 15, 1, wood)
    p(cx - 7, g - 2, 2, 2, woodLo)
    p(cx + 6, g - 2, 2, 2, woodLo)
    p(cx, g - 2, 1, 2, woodLo)
  }
  const lectern = (cx: number): void => {
    const top = g - 30
    for (let i = 0; i < 18; i++) p(cx - 9 + i, top + Math.round(i * 0.3), 1, 3, i === 0 ? woodHi : wood)
    // The book, open on the slope, with its chain.
    p(cx - 8, top - 3, 16, 3, cream)
    p(cx - 8, top - 3, 7, 1, creamHi)
    p(cx + 1, top - 2, 7, 1, creamHi)
    p(cx, top - 3, 1, 3, gutter)
    p(cx - 8, top, 16, 1, shade([120, 36, 44], 0.35))
    for (let i = 0; i < 8; i++) dot(cx + 8 + (i & 1), top + 3 + i * 2, iron)
    // Post and foot.
    p(cx - 2, top + 5, 4, g - top - 8, woodLo)
    p(cx - 1, top + 5, 1, g - top - 8, woodHi)
    p(cx - 4, top + 7, 8, 1, wood)
    p(cx - 7, g - 3, 14, 3, wood)
    p(cx - 7, g - 3, 14, 1, woodHi)
  }
  const candleStand = (cx: number, h: number): [number, number] => {
    const top = g - h
    p(cx, top, 1, h, iron)
    p(cx - 4, g - 1, 9, 1, iron)
    p(cx - 3, g - 2, 1, 1, iron)
    p(cx + 3, g - 2, 1, 1, iron)
    p(cx - 4, top, 9, 1, iron)
    dot(cx - 4, top - 1, iron)
    dot(cx + 4, top - 1, iron)
    for (const dx of [-3, 0, 3]) {
      const ch = dx === 0 ? 6 : 4
      p(cx + dx, top - ch, 1, ch, cream)
      dot(cx + dx, top - ch - 1, flame)
      dot(cx + dx, top - ch - 2, flameCore)
    }
    return [cx, top - 7]
  }
  const niche = (cx: number, w: number, top: number, bottom: number): void => {
    for (let yy = -2; yy < bottom - top; yy++) {
      const s = pointed(w + 4, Math.round(w * 0.6) + 2, yy + 2)
      if (s) p(cx - Math.floor((w + 4) / 2) + s[0], top + yy, s[1] - s[0], 1, shade(stone, 0.62))
    }
    for (let yy = 0; yy < bottom - top; yy++) {
      const s = pointed(w, Math.round(w * 0.6), yy)
      if (s) p(cx - Math.floor(w / 2) + s[0], top + yy, s[1] - s[0], 1, back)
    }
  }
  const saint = (cx: number, h: number): void => {
    // The plinth.
    const py = g - 11
    p(cx - 9, py, 18, 11, shade(stone, 0.4))
    p(cx - 10, py, 20, 2, shade(stone, 0.25))
    p(cx - 8, py + 4, 16, 1, shade(stone, 0.55))
    p(cx - 8, py + 8, 16, 1, shade(stone, 0.55))
    // A robed figure holding a book to its chest, a gilt halo: lit from the left, the folds of its robe falling.
    const fh = h
    const fy = py - fh
    const lite = shade(stone, 0.3)
    const mid1 = shade(stone, 0.42)
    const dk = shade(stone, 0.58)
    const head = Math.max(4, Math.round(fh * 0.12))
    const sh = Math.max(4, Math.round(fh * 0.17)) // half the shoulders
    for (let i = 0; i < fh; i++) {
      const y = fy + i
      let hw: number
      if (i < head) hw = Math.round(head / 2) // the head, in its hood
      else if (i < head + 2) hw = Math.round(head / 2) + 1 + (i - head) * 2 // the hood falls to the shoulders
      else hw = sh + Math.round((i - head - 2) * 0.1) // the robe, widening a little to the hem
      p(cx - hw, y, hw * 2 + 1, 1, mid1)
      p(cx - hw, y, Math.max(1, Math.round(hw * 0.7)), 1, lite)
      p(cx + hw - 1, y, 2, 1, dk)
      if (i > head + 10 && i < fh - 1) {
        // Folds: long lines down the robe.
        dot(cx - Math.round(hw * 0.35), y, dk)
        if (i > head + 16) dot(cx + Math.round(hw * 0.3), y, dk)
      }
    }
    p(cx - Math.round(head / 2) + 1, fy + 1, head - 1, head - 2, dk) // the face in the hood's shadow
    dot(cx - Math.round(head / 2) + 1, fy + 1, mid1)
    // Arms bent, hands holding a book at the chest.
    const ay = fy + head + 3
    for (let i = 0; i < 6; i++) {
      dot(cx - sh + 1 + i, ay + i, dk)
      dot(cx + sh - 1 - Math.round(i * 0.6), ay + i, dk)
    }
    p(cx - 3, ay + 4, 6, 4, shade([120, 36, 44], 0.35)) // the book's cover
    p(cx - 3, ay + 4, 6, 1, shade([160, 56, 58], 0.35))
    p(cx - 4, ay + 6, 2, 2, lite) // hands
    p(cx + 2, ay + 6, 2, 2, lite)
    p(cx - sh - 1, fy + fh - 1, sh * 2 + 3, 1, dk) // the hem on the plinth
    for (let th = 0; th < 40; th++) {
      const an = (th / 40) * Math.PI * 2
      dot(Math.round(cx + Math.cos(an) * (head + 1)), Math.round(fy + head / 2 + Math.sin(an) * (head + 1)), gold)
    }
  }
  const catalogue = (cx: number, w: number, h: number): void => {
    const x = Math.round(cx - w / 2)
    const y = g - 5 - h
    p(x - 1, y - 2, w + 2, 2, woodHi)
    p(x, y, w, h, wood)
    p(x, y, 1, h, woodHi)
    p(x + w - 1, y, 1, h, woodLo)
    const cols = Math.floor((w - 2) / 6)
    const rows = Math.floor((h - 2) / 5)
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const dx = x + 1 + c * 6 + Math.floor((w - 2 - cols * 6) / 2)
        const dy = y + 2 + r * 5
        p(dx, dy, 5, 4, woodLo)
        p(dx, dy, 5, 1, woodHi)
        p(dx + 1, dy + 1, 3, 1, cream) // the label
        dot(dx + 2, dy + 2, brassHi) // the pull
        if (rnd(a.k + r, c) < 0.08) p(dx, dy + 4, 5, 1, cream) // a drawer left open
      }
    p(x + 1, g - 5, 2, 5, woodLo)
    p(x + w - 3, g - 5, 2, 5, woodLo)
  }
  const lantern = (cx: number, drop: number): [number, number] => {
    const top = a.y + Math.round(a.rise * 0.3)
    const ly = top + drop
    p(cx, top, 1, ly - top, iron)
    p(cx - 2, ly - 1, 5, 1, iron)
    p(cx - 4, ly, 9, 1, iron)
    p(cx - 3, ly + 1, 7, 8, lit ? '#f4cf78' : '#cdb582')
    p(cx - 1, ly + 3, 3, 4, lit ? flameCore : '#e4d2a0')
    p(cx - 4, ly + 1, 1, 8, iron)
    p(cx + 4, ly + 1, 1, 8, iron)
    p(cx, ly + 1, 1, 8, iron)
    p(cx - 4, ly + 9, 9, 1, iron)
    dot(cx, ly + 10, iron)
    return [cx, ly + 5]
  }
  const tapestry = (cx: number, w: number, top: number, h: number): void => {
    const x = cx - Math.floor(w / 2)
    p(x - 2, top - 2, w + 4, 2, brass)
    dot(x - 3, top - 2, brassHi)
    dot(x + w + 2, top - 2, brassHi)
    const red = shade([128, 34, 44], 0.32)
    const redHi = shade([160, 56, 58], 0.32)
    const blue = shade([40, 52, 98], 0.32)
    p(x, top, w, h, red)
    p(x + 2, top + 2, w - 4, h - 4, blue)
    p(x + 3, top + 3, w - 6, h - 6, red)
    for (let xx = x + 3; xx < x + w - 3; xx += 3) {
      dot(xx, top + 1, gold)
      dot(xx + 1, top + h - 2, gold)
    }
    // A tree of life in gold thread, under a pointed arch.
    for (let yy = 0; yy < h - 10; yy++) {
      const s = pointed(w - 10, Math.round((w - 10) * 0.6), yy)
      if (s) {
        dot(x + 5 + s[0], top + 5 + yy, gold)
        dot(x + 4 + s[1], top + 5 + yy, gold)
      }
    }
    const trunkTop = top + Math.round(h * 0.3)
    p(cx, trunkTop, 1, top + h - 6 - trunkTop, gold)
    for (let i = 0; i < 4; i++) {
      const yy = trunkTop + 2 + i * Math.max(3, Math.floor((h * 0.5) / 4))
      const bw = 7 - i
      p(cx - bw, yy, bw * 2 + 1, 1, redHi)
      dot(cx - bw, yy - 1, gold)
      dot(cx + bw, yy - 1, gold)
    }
    p(cx - 4, top + h - 6, 9, 1, gold)
    for (let xx = x; xx < x + w; xx += 2) p(xx, top + h, 1, 2, gold) // fringe
  }

  // ---------- The corner for this bay ----------
  const glows: [number, number, number, number][] = []
  const v = (((a.k % 6) + 6) % 6 * 5 + 2) % 6 // a different corner in each bay from its neighbours
  const winW = Math.max(12, Math.round(a.w * 0.3)) & ~1
  const winTop = Math.round(a.y + a.rise * 0.42)
  const lampGlow = lit ? 0.55 : 0.3
  if (v === 0) {
    // Tall stacks along the wall, a ladder on its rail.
    const w = Math.floor((room - 1) / 2)
    const h = Math.round(H * 0.68)
    bookcase(left, w, h, a.k)
    bookcase(left + w + 1, w, h, a.k + 5)
    ladder(left + Math.round(room * (0.18 + rnd(a.k, 3) * 0.45)), g - h + 6)
  } else if (v === 1) {
    // A reading table with a green banker's lamp, an open book and a pile, a chair pulled up.
    aisleWindow(mid, winTop, winW, sill)
    const lh = Math.min(tall, Math.round(H * 0.34))
    bookcase(left, 15, lh, a.k)
    bookcase(right - 15, 15, lh, a.k + 3)
    const ty = g - 16
    table(mid - 2, 34, ty)
    const lamp = bankersLamp(mid - 12, ty)
    openBook(mid + 1, ty)
    bookPile(mid + 7, ty, 3, a.k)
    chair(mid + 11, true)
    glows.push([lamp[0], lamp[1] + 2, 20, lampGlow])
  } else if (v === 2) {
    // A globe before the shelves, a lantern overhead.
    const h = Math.min(Math.round(H * 0.5), tall + 20)
    bookcase(left, room, h, a.k)
    globe(mid - 6, Math.max(8, Math.round(a.w * 0.13)))
    const l = lantern(right - 10, Math.round(H * 0.22))
    glows.push([l[0], l[1], 16, lampGlow])
  } else if (v === 3) {
    // A chained book on its lectern, before a tapestry, between candle stands.
    const tw = Math.min(Math.round(room * 0.55), 40)
    const th = Math.round(H * 0.4)
    tapestry(mid, tw, g - 36 - th, th)
    lectern(mid)
    const sh = Math.round(H * 0.24)
    const c1 = candleStand(left + 6, sh)
    const c2 = candleStand(right - 7, sh)
    glows.push([c1[0], c1[1], 12, lampGlow], [c2[0], c2[1], 12, lampGlow])
  } else if (v === 4) {
    // A saint in a niche under the window, candles at its feet.
    aisleWindow(mid, winTop, winW, sill)
    const fh = Math.round(H * 0.3)
    niche(mid, 26, g - 11 - fh - 8, g - 11)
    saint(mid, fh)
    const c = candleStand(right - 9, Math.round(H * 0.1))
    const c2 = candleStand(left + 9, Math.round(H * 0.1))
    glows.push([c[0], c[1], 11, lampGlow], [c2[0], c2[1], 11, lampGlow])
  } else {
    // The card catalogue between shelves, a lamp on top.
    aisleWindow(mid, winTop, winW, sill)
    const lh = Math.min(tall, Math.round(H * 0.42))
    bookcase(left, 13, lh, a.k)
    bookcase(right - 13, 13, lh, a.k + 9)
    const cw = Math.min(room - 30, 38)
    const ch = Math.round(H * 0.17)
    catalogue(mid, cw, ch)
    const lamp = bankersLamp(mid + 8, g - 7 - ch)
    bookPile(mid - 12, g - 7 - ch, 2, a.k + 1)
    glows.push([lamp[0], lamp[1] + 2, 18, lampGlow])
  }

  // ---------- Shade: the aisle is farther and darker than the nave; the vault darkest ----------
  for (let y = a.y; y < a.base; y++) {
    const s = span(y)
    if (!s) continue
    const up = 1 - (y - a.y) / H
    bm.blend(s[0], y, s[1] - s[0], 1, aisle, (dark ? 0.12 : 0.18) + 0.32 * up * up)
  }
  for (const [cx, cy, r, st] of glows) glow(cx, cy, r, warm, st)
}
