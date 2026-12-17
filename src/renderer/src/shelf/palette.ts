// Colours for the Shelf view: the room and the wood come from the current theme (as in OpenTex's
// Writing Garden), the bookcloth and the small marks are fixed pixel-art tones.
import { Item } from '../../../shared/types'
import { PixelPalette } from '../contracts'
import { theme } from '../theme'

export type RGB = [number, number, number]

const probe = document.createElement('canvas').getContext('2d')!
export function rgb(c: string): RGB {
  probe.fillStyle = '#000'
  probe.fillStyle = (c || '').trim() || '#000'
  const s = String(probe.fillStyle)
  if (s[0] === '#') return [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) as RGB
  const m = s.match(/[\d.]+/g)
  return m ? (m.slice(0, 3).map(Number) as RGB) : [0, 0, 0]
}
export const mix = (a: RGB, b: RGB, t: number): RGB => a.map((v, i) => Math.round(v + (b[i] - v) * t)) as RGB
export const hex = (c: RGB): string => '#' + c.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')
export const lum = (c: RGB): number => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255
const WHITE: RGB = [255, 255, 255]
const BLACK: RGB = [0, 0, 0]

export interface ShelfPalette extends PixelPalette {
  dark: string // 'true' | '' (PixelPalette's values are strings)
  wainscot: string
  rail: string
  floorTop: string
  floorDark: string
  back: string // the inside of a bookcase, behind the books
  backLight: string
  paperDark: string
  muted: string // row names on the wall
  gold: string
  goldLight: string
  goldDark: string
  red: string
  ribbon: string
  ribbonDark: string
  metal: string
  metalDark: string
  robot: string
  robotEye: string
  green: string
  amber: string
  sky: string
  tag: string
  aisle: string // down an aisle between stacks, in the shade
  aisleDeep: string
  brass: string
  brassLight: string
  brassDark: string
  card: string // the cream card in a stack end's brass holder
  cardEdge: string
  warm: string // lamplight
}

let cached: ShelfPalette | null = null
let tones: RGB[] = []

/** The palette for the current theme (re-derived after resetPalette, which the view calls on a theme change). */
export function palette(): ShelfPalette {
  if (cached) return cached
  const t = theme()
  const c = t.colors
  const dark = t.dark
  const panel = rgb(c.panel)
  const bg = rgb(c.bg)
  const text = rgb(c.text)
  const accent = rgb(c.accent)
  const wall = dark ? mix(mix(bg, panel, 0.6), [58, 46, 38], 0.35) : mix(panel, [232, 216, 190], 0.4)
  const wood = mix(dark ? [104, 72, 50] : [150, 98, 62], panel, dark ? 0.08 : 0.06)
  const floor = mix(dark ? [70, 52, 40] : [150, 106, 70], panel, 0.12)
  const paper = dark ? mix([206, 192, 164], panel, 0.25) : mix([246, 236, 210], panel, 0.2)
  const back = mix(wood, BLACK, dark ? 0.55 : 0.5)
  cached = {
    dark: dark ? 'true' : '',
    bg: hex(wall),
    wainscot: hex(mix(wall, wood, dark ? 0.22 : 0.18)),
    rail: hex(mix(wall, wood, dark ? 0.5 : 0.45)),
    floor: hex(floor),
    floorTop: hex(mix(floor, WHITE, dark ? 0.08 : 0.16)),
    floorDark: hex(mix(floor, BLACK, 0.25)),
    wood: hex(wood),
    woodTop: hex(mix(wood, WHITE, dark ? 0.12 : 0.22)),
    woodDark: hex(mix(wood, BLACK, 0.25)),
    shadow: hex(mix(wall, BLACK, dark ? 0.3 : 0.16)),
    back: hex(back),
    backLight: hex(mix(back, wood, 0.25)),
    ink: hex(dark ? [44, 34, 26] : mix([52, 40, 30], text, 0.2)),
    paper: hex(paper),
    paperDark: hex(mix(paper, wood, 0.45)),
    muted: hex(mix(wall, text, dark ? 0.5 : 0.55)),
    accent: hex(accent),
    gold: '#d6a93a',
    goldLight: '#f2d27a',
    goldDark: '#9a7222',
    red: '#c0392f',
    ribbon: '#c23b3b',
    ribbonDark: '#8e2630',
    metal: '#9aa1a8',
    metalDark: '#6a7178',
    robot: '#b9c6d2',
    robotEye: '#26323d',
    green: '#4fae5a',
    amber: '#e1a13a',
    sky: '#7fb8e0',
    tag: '#f4efe2',
    aisle: hex(mix(mix(wall, wood, 0.35), BLACK, dark ? 0.55 : 0.42)),
    aisleDeep: hex(mix(mix(wall, wood, 0.35), BLACK, dark ? 0.75 : 0.62)),
    brass: '#c49a45',
    brassLight: '#ecd08a',
    brassDark: '#86652a',
    card: hex(dark ? mix([236, 226, 204], panel, 0.12) : [248, 242, 226]),
    cardEdge: hex(dark ? [176, 162, 136] : [204, 190, 160]),
    warm: '#ffd98a'
  }
  // Bookcloth, nudged toward the theme so the books sit in the room.
  tones = CLOTH.map((k) => (dark ? mix(k, [30, 28, 26], 0.12) : mix(k, panel, 0.06)))
  return cached
}

export function resetPalette(): void {
  cached = null
}

// Muted bookcloth: oxblood, bottle green, navy, mustard, teal, plum, rust, olive, slate, dusty rose,
// moss, walnut, sage, burgundy, linen, and a grey-blue.
const CLOTH: RGB[] = [
  [124, 54, 50], [54, 96, 74], [48, 68, 108], [178, 140, 62], [50, 110, 112], [100, 66, 106], [162, 88, 54], [114, 112, 62],
  [86, 100, 126], [170, 108, 106], [74, 88, 54], [132, 94, 58], [120, 142, 114], [112, 42, 68], [214, 198, 164], [140, 158, 176]
]

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

/** The spine's cloth colour. The product owner hasn't chosen a scheme yet: for now, a muted
 *  bookcloth tone picked by a hash of the key, so a book keeps its colour. Change it here. */
export function spineColor(item: Item): RGB {
  palette()
  return tones[hash(item.key) % tones.length]
}

export interface SpineTones {
  cloth: string
  light: string
  dark: string
  ink: string // lettering: foil-like cream on dark cloth, dark ink on light cloth
  band: string
}

const toneCache = new Map<string, SpineTones>()

/** Every shade a spine needs, from its cloth; `dusty` fades it (a book never opened). */
export function spineTones(item: Item, dusty: boolean): SpineTones {
  const base = spineColor(item)
  const k = `${base.join(',')}${dusty ? 'd' : ''}`
  let t = toneCache.get(k)
  if (!t) {
    const cloth = dusty ? mix(base, [168, 160, 148], 0.38) : base
    const light = lum(cloth) > 0.52
    t = {
      cloth: hex(cloth),
      light: hex(mix(cloth, WHITE, 0.2)),
      dark: hex(mix(cloth, BLACK, 0.3)),
      ink: light ? hex(mix(cloth, [40, 30, 22], 0.78)) : hex(mix([240, 226, 190], cloth, dusty ? 0.3 : 0.12)),
      band: hex(mix(cloth, light ? BLACK : WHITE, 0.14))
    }
    toneCache.set(k, t)
  }
  return t
}

export function clearToneCache(): void {
  toneCache.clear()
  inkCache.clear()
}

/** Contrast ratio between two colours (WCAG). */
export function contrast(a: RGB, b: RGB): number {
  const L = (c: RGB): number => {
    const f = (v: number): number => {
      const s = v / 255
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2])
  }
  const [hi, lo] = [L(a), L(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const CREAM: RGB = [250, 242, 222]
const SOOT: RGB = [30, 22, 14]
const inkCache = new Map<string, string>()
/** Crisp lettering on a background: cream or near-black, whichever reads better. */
export function inkOn(bg: RGB): string {
  const k = bg.join(',')
  let v = inkCache.get(k)
  if (!v) inkCache.set(k, (v = hex(contrast(bg, CREAM) >= contrast(bg, SOOT) ? CREAM : SOOT)))
  return v
}
