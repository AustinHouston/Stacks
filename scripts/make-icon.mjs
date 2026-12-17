// Draws the Stacks app icon: a pixel-art stack of three books on a plank floor against the library's
// burgundy wallpaper, inside a macOS-style rounded square with a soft shadow.
// Writes build/icon.png (1024 px), build/icon.icns (via iconutil) and src/renderer/public/favicon.png.
//   node scripts/make-icon.mjs
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

// ---------- the art: a 34 × 34 grid of colours ----------
const N = 34
const art = Array.from({ length: N }, () => Array(N).fill(null))
const px = (x, y, c) => {
  if (x >= 0 && y >= 0 && x < N && y < N && c) art[y][x] = c
}
const rect = (x0, y0, x1, y1, c) => {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) px(x, y, c)
}

// Wall: burgundy damask, a touch lighter towards the top middle where the lamp would be.
const FLOOR = 26
for (let y = 0; y < FLOOR; y++)
  for (let x = 0; x < N; x++) {
    const glow = Math.hypot((x - 16.5) / 17, (y - 4) / 22) < 0.75
    let c = glow ? '#6a3238' : '#5c2a30'
    // a small diamond every 6 px, offset on alternate rows
    const ox = (Math.floor(y / 6) % 2) * 3
    const dx = Math.abs(((x + ox) % 6) - 3)
    const dy = Math.abs((y % 6) - 3)
    if (dx + dy === 2) c = glow ? '#76393f' : '#682f35'
    px(x, y, c)
  }
// Skirting board and floor planks.
rect(0, FLOOR - 2, N - 1, FLOOR - 2, '#3e1c20')
rect(0, FLOOR - 1, N - 1, FLOOR - 1, '#5a3a26')
for (let y = FLOOR; y < N; y++)
  for (let x = 0; x < N; x++) {
    const row = Math.floor((y - FLOOR) / 3)
    const seam = (x + row * 7) % 13 === 0
    let c = y === FLOOR ? '#9a6e4a' : (y - FLOOR) % 3 === 2 ? '#6a4630' : '#83593a'
    if (seam && (y - FLOOR) % 3 !== 2) c = '#6a4630'
    px(x, y, c)
  }

// One book lying flat, spine towards us: a rounded spine on the left, striped page ends on the right.
function book(x0, x1, y0, y1, k, opts = {}) {
  const { base, light, dark, line } = k
  rect(x0, y0, x1, y1, line) // outline
  rect(x0 + 1, y0 + 1, x1 - 1, y1 - 1, base)
  rect(x0 + 1, y0 + 1, x1 - 4, y0 + 1, light) // highlight along the top of the spine
  rect(x0 + 1, y1 - 1, x1 - 4, y1 - 1, dark) // shade along the bottom
  // page block at the right end, between the boards
  for (let y = y0 + 2; y <= y1 - 2; y++) for (let x = x1 - 3; x <= x1 - 1; x++) px(x, y, (y - y0) % 2 ? '#f3e8cc' : '#d8c8a2')
  rect(x1 - 3, y0 + 1, x1 - 1, y0 + 1, dark) // the boards over the pages
  rect(x1 - 3, y1 - 1, x1 - 1, y1 - 1, dark)
  // rounded spine: clip the left corners
  px(x0, y0, null)
  px(x0, y1, null)
  art[y0][x0] = undefined
  art[y1][x0] = undefined
  px(x0 + 1, y0 + 1, line)
  px(x0 + 1, y1 - 1, line)
  // brass bands near each end of the spine
  for (const bx of [x0 + 3, x1 - 7]) {
    for (let y = y0 + 1; y <= y1 - 1; y++) {
      px(bx, y, '#e8c45e')
      px(bx + 1, y, '#a9822c')
    }
  }
  // a cream title label in the middle
  if (opts.label) {
    const lw = opts.label
    const lx = Math.round((x0 + 5 + x1 - 8) / 2 - lw / 2)
    const ly0 = y0 + 2
    const ly1 = y1 - 2
    rect(lx, ly0, lx + lw - 1, ly1, '#efe2bf')
    rect(lx, ly1, lx + lw - 1, ly1, '#cdbb92')
    if (ly1 - ly0 >= 2) rect(lx + 1, Math.floor((ly0 + ly1) / 2), lx + lw - 2, Math.floor((ly0 + ly1) / 2), '#7a6a4a')
  }
}

const NAVY = { base: '#2f4f86', light: '#4b6fae', dark: '#20365e', line: '#121d36' }
const GREEN = { base: '#3f7249', light: '#5a9264', dark: '#2b5033', line: '#16301c' }
const OCHRE = { base: '#c99434', light: '#e4b556', dark: '#986c1f', line: '#55390f' }

// The wall shows through the clipped spine corners, so draw books after the wall but restore the wall there.
const wallAt = (x, y) => art[y][x]
const B = { x0: 4, x1: 30, y0: 19, y1: 25 } // bottom: navy, the longest
const M = { x0: 7, x1: 29, y0: 13, y1: 18 } // middle: green
const T = { x0: 5, x1: 25, y0: 8, y1: 12 } // top: ochre
for (const [b, k, label] of [[B, NAVY, 6], [M, GREEN, 5], [T, OCHRE, 4]]) {
  const keep = [
    [b.x0, b.y0, wallAt(b.x0, b.y0)],
    [b.x0, b.y1, wallAt(b.x0, b.y1)]
  ]
  book(b.x0, b.x1, b.y0, b.y1, k, { label })
  for (const [x, y, c] of keep) art[y][x] = c
}
// Shadows: each book darkens the top board of the one below, and the stack shades the floor.
for (let x = M.x0 + 1; x <= M.x1 - 1; x++) if (x < B.x1 - 3) art[B.y0 + 1][x] = NAVY.dark
for (let x = T.x0 + 1; x <= T.x1 - 1; x++) if (x < M.x1 - 3 && x > M.x0) art[M.y0 + 1][x] = GREEN.dark
for (let x = B.x0 - 1; x <= B.x1 + 2; x++) px(x, FLOOR, '#6a4630')
for (let x = B.x0 + 1; x <= B.x1 + 1; x++) px(x, FLOOR + 1, '#74503a')
// A ribbon bookmark hanging out of the top book.
for (let y = T.y1; y <= T.y1 + 3; y++) px(T.x1 - 2, y, y === T.y1 + 3 ? '#8e2028' : '#c03a40')

// ---------- render: 1024 × 1024 RGBA ----------
const S = 1024
const buf = new Float64Array(S * S * 4) // straight RGBA, 0..1
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
const BOX = 824 // macOS icon grid: the rounded square is 824 px inside a 1024 canvas
const OFF = (S - BOX) / 2
const RAD = 185
const SCALE = 24 // 34 art px × 24 = 816, centred in the square
const AOFF = OFF + (BOX - N * SCALE) / 2

// signed distance to the rounded square (negative inside)
function sd(x, y, inset = 0) {
  const cx = S / 2
  const h = BOX / 2 - inset
  const r = RAD - inset
  const qx = Math.abs(x - cx) - (h - r)
  const qy = Math.abs(y - cx) - (h - r)
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
}
const clamp = (v) => Math.max(0, Math.min(1, v))
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}

for (let y = 0; y < S; y++)
  for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4
    // soft drop shadow under the square
    const sh = (1 - smooth(-20, 28, sd(x + 0.5, y + 0.5 - 12))) * 0.32
    let r = 0, g = 0, b = 0, a = sh
    // the square itself, antialiased at its edge
    const cov = clamp(0.5 - sd(x + 0.5, y + 0.5))
    if (cov > 0) {
      const ax = Math.floor((x - AOFF) / SCALE)
      const ay = Math.floor((y - AOFF) / SCALE)
      const c = art[Math.max(0, Math.min(N - 1, ay))][Math.max(0, Math.min(N - 1, ax))] ?? '#5c2a30'
      let [cr, cg, cb] = hex(c)
      // a faint inner rim so the square reads against dark Docks
      const rim = 1 - smooth(0, 6, -sd(x + 0.5, y + 0.5))
      cr = cr + (1 - cr) * rim * 0.12
      cg = cg + (1 - cg) * rim * 0.12
      cb = cb + (1 - cb) * rim * 0.12
      // composite the square over the shadow
      const na = cov + a * (1 - cov)
      r = (cr * cov) / na
      g = (cg * cov) / na
      b = (cb * cov) / na
      a = na
    }
    buf[i] = r
    buf[i + 1] = g
    buf[i + 2] = b
    buf[i + 3] = a
  }

// ---------- PNG encoding ----------
const CRC = new Int32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})
const crc = (b) => {
  let c = -1
  for (const v of b) c = CRC[(c ^ v) & 255] ^ (c >>> 8)
  return (c ^ -1) >>> 0
}
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4)
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type), data])
    const c = Buffer.alloc(4)
    c.writeUInt32BE(crc(td))
    return Buffer.concat([len, td, c])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr.set([8, 6, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}
const bytes = Buffer.alloc(S * S * 4)
for (let i = 0; i < buf.length; i++) bytes[i] = Math.round(clamp(buf[i]) * 255)

mkdirSync(join(root, 'build'), { recursive: true })
const iconPng = join(root, 'build', 'icon.png')
writeFileSync(iconPng, png(S, S, bytes))

// ---------- .icns and favicon (macOS tools) ----------
const tmp = mkdtempSync(join(tmpdir(), 'stacks-icon-'))
const set = join(tmp, 'icon.iconset')
mkdirSync(set)
for (const s of [16, 32, 128, 256, 512]) {
  for (const [scale, suffix] of [[1, ''], [2, '@2x']]) {
    const out = join(set, `icon_${s}x${s}${suffix}.png`)
    execFileSync('sips', ['-z', String(s * scale), String(s * scale), iconPng, '--out', out], { stdio: 'ignore' })
  }
}
execFileSync('iconutil', ['-c', 'icns', set, '-o', join(root, 'build', 'icon.icns')])
mkdirSync(join(root, 'src', 'renderer', 'public'), { recursive: true })
execFileSync('sips', ['-z', '64', '64', iconPng, '--out', join(root, 'src', 'renderer', 'public', 'favicon.png')], { stdio: 'ignore' })
rmSync(tmp, { recursive: true, force: true })
console.log('Wrote build/icon.png, build/icon.icns and src/renderer/public/favicon.png')
