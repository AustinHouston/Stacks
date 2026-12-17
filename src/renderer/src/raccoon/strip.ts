// Dev only: a contact sheet of a bit played over the real Shelf scene, for tuning against the app itself.
// In the dev app's console (Shelves showing):
//   const { strip } = await import('/src/raccoon/strip.ts'); await strip('nap', { every: 2500 })
// It runs its own raccoon on simulated time with the shelf's real geometry, over the shelf's scene canvas, and
// pins the sheet over the page (click it to close). Nothing in the app imports this.
import { createRaccoon } from './index'

interface ShelfDev {
  geometry(): import('../contracts').StageGeometry
  raccoonHost(): import('../contracts').RaccoonHost
  sceneCv: HTMLCanvasElement
}

export interface StripOptions {
  every?: number // ms between frames
  count?: number
  at?: number // ms after the bit starts for the first frame
  cols?: number
  cw?: number // crop size in art px, centred on the raccoon unless `crop` is given
  ch?: number
  crop?: [number, number, number, number]
  scale?: number
  seed?: number
  night?: boolean
  before?: number // ms of pottering before the bit starts
}

export async function strip(bit: string, o: StripOptions = {}): Promise<{ doing: string | null; log: string }> {
  const s = (window as unknown as { __shelf: ShelfDev }).__shelf
  // after a reload the shelf lays out a moment later
  for (let k = 0; k < 50 && s.geometry().width < 40; k++) await new Promise((r) => setTimeout(r, 100))
  const g = s.geometry()
  const host = s.raccoonHost()
  const r = createRaccoon(
    { geometry: () => g, palette: host.palette, requestRedraw: () => undefined, avoid: () => null },
    { seed: o.seed ?? 1, clock: () => new Date(2026, 11, 16, o.night ? 23 : 14), reducedMotion: () => false }
  )
  const S = o.scale ?? 2
  const cw = o.cw ?? 150
  const ch = o.ch ?? 120
  const count = o.count ?? 9
  const every = o.every ?? 1500
  const cols = o.cols ?? 3
  const lab = 22
  document.getElementById('raccoon-strip')?.remove()
  const cv = document.createElement('canvas')
  cv.id = 'raccoon-strip'
  cv.width = cols * (cw * S + 4)
  cv.height = Math.ceil(count / cols) * (ch * S + lab + 4)
  const w = Math.min(innerWidth, 1020)
  Object.assign(cv.style, { position: 'fixed', left: '0', top: '0', zIndex: '99999', width: `${w}px`, height: `${(cv.height * w) / cv.width}px`, imageRendering: 'pixelated', background: '#1b1720' })
  cv.onclick = () => cv.remove()
  document.body.append(cv)
  const c = cv.getContext('2d')!
  c.imageSmoothingEnabled = false
  let t = 0
  for (; t < (o.before ?? 1500); t += 125) r.tick(t)
  r.debugPlay(bit)
  r.tick(t)
  t += 125
  const t0 = t
  for (let i = 0; i < count; i++) {
    const end = t0 + (o.at ?? 0) + i * every
    for (; t <= end; t += 125) r.tick(t)
    const L = r.look()!
    const crop = o.crop ?? [Math.max(0, Math.min(g.width - cw, Math.round(L.x - cw / 2))), Math.max(0, Math.min(g.height - ch, Math.round(L.y - ch + 20))), cw, ch]
    const ox = (i % cols) * (cw * S + 4)
    const oy = Math.floor(i / cols) * (ch * S + lab + 4) + lab
    c.save()
    c.beginPath()
    c.rect(ox, oy, cw * S, ch * S)
    c.clip()
    c.drawImage(s.sceneCv, crop[0], crop[1], cw, ch, ox, oy, cw * S, ch * S)
    r.draw((x, y, pw, ph, col) => {
      c.fillStyle = col
      c.fillRect(ox + (x - crop[0]) * S, oy + (y - crop[1]) * S, pw * S, ph * S)
    })
    c.restore()
    c.fillStyle = '#f6c63c'
    c.font = '16px ui-monospace, monospace'
    c.fillText(`+${((end - t0) / 1000).toFixed(1)}s ${L.body}/${L.head} ${L.x},${L.y}`, ox + 2, oy - 5)
  }
  return { doing: r.doing, log: r.log.map((l) => l.name).join(',') }
}
