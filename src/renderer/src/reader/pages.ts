// The page column: every page of a PDF in one continuous vertical scroll, as in Preview.
//
// - Each page is a slot sized from the page's own dimensions times one CSS variable
//   (--total-scale-factor on the column), so zooming is a single style change: the drawn canvases
//   stretch at once, the text layer and the marks (positioned in percentages) follow, and only the
//   pages in view are redrawn sharp once the zoom settles.
// - Only pages near the viewport are drawn, nearest first; pages far away let go of their bitmaps.
// - Canvases are drawn at the device-pixel ratio and redrawn when it changes (moving windows between
//   a Retina and an external screen).
// Used by the reader and by the quick peek.
import './pages.css'
import { CSS_PER_PT, pdfjs, type PDFDocumentProxy } from './pdf'
import { clamp, h } from './dom'

export type Fit = 'width' | 'page' | 'none'

export interface PageViewOptions {
  textLayer: boolean
  /** Pinch (ctrl+wheel) zooms. */
  zoomable: boolean
}

interface Size {
  w: number // PDF points, rotation applied
  h: number
}

const GAP = 12 // between pages, px
const PAD = 14 // around the column, px
const MIN_SCALE = 0.25 * CSS_PER_PT
const MAX_SCALE = 6 * CSS_PER_PT
const MAX_PIXELS = 16_000_000 // a canvas bigger than this is drawn at a lower resolution

export class PageView {
  readonly pagesEl: HTMLDivElement
  doc: PDFDocumentProxy | null = null
  slots: HTMLDivElement[] = []
  private sizes: Size[] = []
  scale = CSS_PER_PT // CSS px per PDF point
  fit: Fit = 'width'
  spread: 1 | 2 = 1
  private gen = 0
  private raf = 0
  private drawing = new Set<number>()
  private tasks = new Map<number, { cancel(): void }>()
  private settleTimer = 0
  private settled = true // false while a zoom is still moving: keep stretched canvases until it stops
  private page = 1
  private textDone = new Set<number>()

  /** The page at the top of the view changed (1-based). */
  onPageChange: ((page: number) => void) | null = null
  /** A page's text layer is ready (search hits and highlights hook in here). */
  onTextLayer: ((page: number, layer: HTMLElement) => void) | null = null
  /** The scale or fit changed. */
  onScale: (() => void) | null = null

  constructor(readonly scroller: HTMLElement, private opts: PageViewOptions) {
    this.pagesEl = h('div', { class: 'rd-pages' })
    scroller.appendChild(this.pagesEl)
    scroller.addEventListener('scroll', () => this.schedule(), { passive: true })
    new ResizeObserver(() => {
      if (!this.doc) return
      if (this.fit !== 'none') this.anchored(() => this.applyScale(this.fitScale()))
      this.schedule()
    }).observe(scroller)
    if (opts.zoomable) {
      scroller.addEventListener(
        'wheel',
        (e) => {
          if (!e.ctrlKey || !this.doc) return // a trackpad pinch arrives as ctrl+wheel
          e.preventDefault()
          this.zoomTo(this.scale * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY)
        },
        { passive: false }
      )
    }
    installSelectionHelper()
    this.watchDpr()
  }

  private watchDpr(): void {
    const mq = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`)
    mq.addEventListener('change', () => (this.watchDpr(), this.schedule()), { once: true })
  }

  get pageCount(): number {
    return this.doc?.numPages ?? 0
  }

  get currentPage(): number {
    return this.page
  }

  /** Zoom as the user sees it: 1 is the paper's real size. */
  get zoom(): number {
    return this.scale / CSS_PER_PT
  }

  /** Show a document, opening at a page. Resolves once the first pages in view are drawn. */
  async setDocument(doc: PDFDocumentProxy, startPage = 1): Promise<void> {
    this.clear()
    const gen = this.gen
    this.doc = doc
    const first = await doc.getPage(clamp(startPage, 1, doc.numPages))
    if (gen !== this.gen) return
    const vp = first.getViewport({ scale: 1 })
    // Until each page is looked at, assume it's the size of the first one asked for (papers almost always are).
    this.sizes = Array.from({ length: doc.numPages }, () => ({ w: vp.width, h: vp.height }))
    this.slots = this.sizes.map((s, i) => {
      const slot = h('div', { class: 'rd-page', 'data-page': String(i + 1), 'aria-label': `Page ${i + 1}` })
      slot.style.setProperty('--pw', `${s.w}px`)
      slot.style.setProperty('--ph', `${s.h}px`)
      return slot
    })
    this.buildRows()
    this.applyScale(this.fit === 'none' ? this.scale : this.fitScale())
    this.page = startPage
    this.goTo(startPage)
    this.onPageChange?.(this.page)
    await this.drawVisible(gen)
    this.measureAll(gen)
  }

  clear(): void {
    this.gen++
    for (const t of this.tasks.values()) t.cancel()
    this.tasks.clear()
    this.drawing.clear()
    this.textDone.clear()
    for (const c of this.pagesEl.querySelectorAll('canvas')) c.width = c.height = 0
    this.pagesEl.replaceChildren()
    this.slots = []
    this.sizes = []
    this.doc = null
    this.page = 1
  }

  /** Pages arranged one or two to a row. */
  private buildRows(): void {
    const rows: HTMLElement[] = []
    for (let i = 0; i < this.slots.length; i += this.spread) {
      const row = h('div', { class: 'rd-row' })
      row.append(...this.slots.slice(i, i + this.spread))
      rows.push(row)
    }
    this.pagesEl.replaceChildren(...rows)
  }

  setSpread(n: 1 | 2): void {
    if (n === this.spread) return
    const page = this.page
    this.spread = n
    this.buildRows()
    if (this.fit !== 'none') this.applyScale(this.fitScale())
    this.goTo(page)
    this.schedule()
  }

  setFit(fit: Fit): void {
    this.fit = fit
    if (!this.doc) return this.onScale?.()
    if (fit === 'none') return this.onScale?.()
    const page = this.page
    this.applyScale(this.fitScale())
    this.goTo(page)
    this.schedule()
  }

  /** Set the zoom (1 = real size), keeping the point under (clientX, clientY), or the middle of the view, still. */
  zoomTo(scale: number, clientX?: number, clientY?: number): void {
    this.fit = 'none'
    this.anchored(() => this.applyScale(scale), clientX, clientY)
    this.schedule()
  }

  zoomBy(f: number): void {
    // Steps land on round percentages (110%, 125%, 150% ...) like Preview's.
    const steps = [0.25, 0.33, 0.5, 0.67, 0.75, 0.85, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5, 6]
    const z = this.zoom
    const next = f > 1 ? steps.find((s) => s > z * 1.01) ?? 6 : [...steps].reverse().find((s) => s < z * 0.99) ?? 0.25
    this.zoomTo(next * CSS_PER_PT)
  }

  private fitScale(): number {
    const ref = this.sizes[this.page - 1] ?? this.sizes[0]
    if (!ref) return this.scale
    const availW = this.scroller.clientWidth - 2 * PAD - (this.spread - 1) * GAP
    const byWidth = availW / (ref.w * this.spread)
    if (this.fit === 'page') return Math.min(byWidth, (this.scroller.clientHeight - 2 * PAD) / ref.h)
    return byWidth
  }

  private applyScale(s: number): void {
    s = clamp(s, MIN_SCALE, MAX_SCALE)
    if (Math.abs(s - this.scale) < 1e-4 && this.pagesEl.style.getPropertyValue('--total-scale-factor')) return
    this.scale = s
    this.pagesEl.style.setProperty('--total-scale-factor', String(s))
    // While the zoom moves, keep the stretched canvases; redraw once it has been still for a moment.
    this.settled = false
    clearTimeout(this.settleTimer)
    this.settleTimer = window.setTimeout(() => ((this.settled = true), this.schedule()), 160)
    this.onScale?.()
  }

  /** Run a layout change while keeping a point of the page under the pointer (or the view's centre) in place. */
  private anchored(change: () => void, clientX?: number, clientY?: number): void {
    const view = this.scroller.getBoundingClientRect()
    const ax = clientX ?? view.left + view.width / 2
    const ay = clientY ?? view.top + view.height / 2
    const hit = document.elementFromPoint(ax, ay)?.closest<HTMLElement>('.rd-page')
    const slot = hit && this.pagesEl.contains(hit) ? hit : this.slots[this.page - 1]
    if (!slot) return change()
    const r0 = slot.getBoundingClientRect()
    const fx = (ax - r0.left) / r0.width
    const fy = (ay - r0.top) / r0.height
    change()
    const r1 = slot.getBoundingClientRect()
    this.scroller.scrollLeft += r1.left + fx * r1.width - ax
    this.scroller.scrollTop += r1.top + fy * r1.height - ay
  }

  /** Scroll so a page (and a point on it, as a fraction of its height) is in view. */
  goTo(page: number, yFrac?: number, smooth = false): void {
    const slot = this.slots[clamp(page, 1, this.slots.length) - 1]
    if (!slot) return
    const top = this.offsetTop(slot)
    const target = yFrac === undefined ? top - PAD + 2 : top + yFrac * slot.offsetHeight - this.scroller.clientHeight / 3
    this.scroller.scrollTo({ top: Math.max(0, target), behavior: smooth ? 'smooth' : 'auto' })
    this.schedule()
  }

  private offsetTop(slot: HTMLElement): number {
    return this.pagesEl.offsetTop + slot.offsetTop
  }

  slot(page: number): HTMLDivElement | undefined {
    return this.slots[page - 1]
  }

  /** A layer of the page that survives redraws (marks, search hits). Created on first use. */
  layer(page: number, name: string): HTMLDivElement | null {
    const slot = this.slots[page - 1]
    if (!slot) return null
    let el = slot.querySelector<HTMLDivElement>(`:scope > .rd-layer-${name}`)
    if (!el) slot.appendChild((el = h('div', { class: `rd-layer rd-layer-${name}` })))
    return el
  }

  /** The page's text layer, once it is drawn. */
  textLayer(page: number): HTMLElement | null {
    return this.textDone.has(page) ? this.slots[page - 1]?.querySelector('.textLayer') ?? null : null
  }

  /** Make sure a page's text layer exists (search needs it to place hits). */
  async ensureText(page: number): Promise<HTMLElement | null> {
    if (this.textDone.has(page)) return this.textLayer(page)
    await this.buildText(page, this.gen)
    return this.textLayer(page)
  }

  // ---------- Drawing ----------

  schedule(): void {
    if (this.raf || !this.doc) return
    // A frame, or a short timer when frames are paused (a window in the background still opens fast).
    const run = (): void => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      this.raf = 0
      this.pump()
    }
    const frame = requestAnimationFrame(run)
    const timer = window.setTimeout(run, 120)
    this.raf = frame || 1
  }

  private visibleRange(margin: number): { near: number[]; far: number[] } {
    const top = this.scroller.scrollTop - margin
    const bottom = this.scroller.scrollTop + this.scroller.clientHeight + margin
    const mid = this.scroller.scrollTop + this.scroller.clientHeight / 2
    const near: { n: number; d: number }[] = []
    const far: number[] = []
    let current = 0
    const probe = this.scroller.scrollTop + Math.min(this.scroller.clientHeight * 0.35, 200)
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]
      const y0 = this.offsetTop(s)
      const y1 = y0 + s.offsetHeight
      if (!current && y1 + GAP > probe) current = i + 1
      if (y1 >= top && y0 <= bottom) near.push({ n: i + 1, d: Math.abs((y0 + y1) / 2 - mid) })
      else far.push(i + 1)
    }
    if (current && current !== this.page) {
      this.page = current
      this.onPageChange?.(current)
    }
    return { near: near.sort((a, b) => a.d - b.d).map((x) => x.n), far }
  }

  private drawKey(): string {
    return `${this.scale.toFixed(4)}@${window.devicePixelRatio}`
  }

  private pump(): void {
    const doc = this.doc
    if (!doc) return
    const { near } = this.visibleRange(this.scroller.clientHeight * 0.75)
    const key = this.drawKey()
    for (const n of near) {
      if (this.drawing.size >= 2) break
      if (this.drawing.has(n)) continue
      const c = this.slots[n - 1].querySelector('canvas')
      if (c && (c.dataset.key === key || !this.settled)) continue
      void this.draw(n, this.gen)
    }
    this.release()
  }

  /** Draw the pages in view now (the first paint when opening). */
  private async drawVisible(gen: number): Promise<void> {
    let { near } = this.visibleRange(0)
    if (!near.length) near = [this.page] // laid out at no height yet: at least the opening page
    await Promise.all(near.slice(0, 3).map((n) => this.draw(n, gen)))
    this.schedule()
  }

  private async draw(n: number, gen: number): Promise<void> {
    const doc = this.doc
    if (!doc || this.drawing.has(n)) return
    this.drawing.add(n)
    try {
      const page = await doc.getPage(n)
      if (gen !== this.gen) return
      this.fixSize(n, page.getViewport({ scale: 1 }))
      const scale = this.scale
      const key = this.drawKey()
      const vp = page.getViewport({ scale })
      let dpr = window.devicePixelRatio || 1
      if (vp.width * vp.height * dpr * dpr > MAX_PIXELS) dpr = Math.sqrt(MAX_PIXELS / (vp.width * vp.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.floor(vp.width * dpr)
      canvas.height = Math.floor(vp.height * dpr)
      const task = page.render({ canvas, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined })
      this.tasks.set(n, task)
      try {
        await task.promise
      } catch {
        return // cancelled, or a newer document arrived
      } finally {
        this.tasks.delete(n)
      }
      if (gen !== this.gen) return
      canvas.dataset.key = key
      const slot = this.slots[n - 1]
      const old = slot.querySelector('canvas')
      if (old) {
        old.replaceWith(canvas)
        old.width = old.height = 0
      } else slot.prepend(canvas)
      slot.classList.add('drawn')
      if (this.opts.textLayer && !this.textDone.has(n)) void this.buildText(n, gen)
    } catch (e) {
      if (gen === this.gen) console.warn('Stacks reader: page draw failed', n, e)
    } finally {
      this.drawing.delete(n)
      if (gen === this.gen) this.schedule()
    }
  }

  private textBuilding = new Map<number, Promise<void>>()
  private buildText(n: number, gen: number): Promise<void> {
    const running = this.textBuilding.get(n)
    if (running) return running
    const p = (async () => {
      const doc = this.doc
      if (!doc) return
      const page = await doc.getPage(n)
      if (gen !== this.gen) return
      const slot = this.slots[n - 1]
      const layer = h('div', { class: 'textLayer' })
      // Marks and other layers stay above the text.
      const firstLayer = slot.querySelector(':scope > .rd-layer')
      slot.insertBefore(layer, firstLayer)
      await new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport: page.getViewport({ scale: this.scale }) })
        .render()
        .catch(() => undefined)
      if (gen !== this.gen) return
      const end = h('div', { class: 'endOfContent' })
      layer.appendChild(end)
      textLayers.set(layer, end)
      this.textDone.add(n)
      this.onTextLayer?.(n, layer)
    })()
    this.textBuilding.set(n, p)
    p.finally(() => this.textBuilding.delete(n))
    return p
  }

  /** Correct a page's size once it's known (a landscape page among portrait ones). */
  private fixSize(n: number, vp: { width: number; height: number }): void {
    const s = this.sizes[n - 1]
    if (Math.abs(s.w - vp.width) < 0.5 && Math.abs(s.h - vp.height) < 0.5) return
    const slot = this.slots[n - 1]
    const above = this.offsetTop(slot) + slot.offsetHeight < this.scroller.scrollTop
    const before = slot.offsetHeight
    s.w = vp.width
    s.h = vp.height
    slot.style.setProperty('--pw', `${s.w}px`)
    slot.style.setProperty('--ph', `${s.h}px`)
    if (above) this.scroller.scrollTop += slot.offsetHeight - before
  }

  /** Look at every page's size in the background, so the scroll bar is right for mixed-size documents. */
  private async measureAll(gen: number): Promise<void> {
    const doc = this.doc
    if (!doc) return
    for (let n = 1; n <= doc.numPages; n++) {
      if (gen !== this.gen) return
      const page = await doc.getPage(n).catch(() => null)
      if (!page || gen !== this.gen) return
      this.fixSize(n, page.getViewport({ scale: 1 }))
      if (n % 20 === 0) await new Promise((r) => setTimeout(r, 0))
    }
  }

  /** Let go of the bitmaps of pages far from view (a drawn page holds several MB). */
  private release(): void {
    const drawn = this.pagesEl.querySelectorAll<HTMLCanvasElement>('.rd-page > canvas')
    if (drawn.length <= 10) return
    const { far } = this.visibleRange(this.scroller.clientHeight * 3)
    for (const n of far) {
      const slot = this.slots[n - 1]
      const c = slot.querySelector('canvas')
      if (!c) continue
      c.width = c.height = 0
      c.remove()
      slot.classList.remove('drawn')
    }
  }
}

// ---------- Text selection that doesn't jump ----------
// Chromium extends a selection to the end of the page when the pointer leaves the text it started
// in. pdf.js's own viewer (web/text_layer_builder.js) avoids it by moving an invisible
// "endOfContent" block right after the end of the selection as it changes; this is that, trimmed.
const textLayers = new Map<HTMLElement, HTMLElement>() // text layer → its endOfContent block
let selectionHelper = false
let pointerDown = false
let prevRange: Range | null = null

function resetLayer(layer: HTMLElement, end: HTMLElement): void {
  layer.appendChild(end)
  end.style.width = ''
  end.style.height = ''
  end.style.userSelect = ''
  layer.classList.remove('selecting')
}

function installSelectionHelper(): void {
  if (selectionHelper) return
  selectionHelper = true
  document.addEventListener('pointerdown', () => (pointerDown = true))
  document.addEventListener('pointerup', () => {
    pointerDown = false
    for (const [layer, end] of textLayers) if (layer.isConnected) resetLayer(layer, end)
  })
  window.addEventListener('blur', () => {
    pointerDown = false
    for (const [layer, end] of textLayers) if (layer.isConnected) resetLayer(layer, end)
  })
  document.addEventListener('selectionchange', () => {
    for (const layer of textLayers.keys()) if (!layer.isConnected) textLayers.delete(layer)
    const sel = document.getSelection()
    if (!sel || sel.rangeCount === 0) {
      for (const [layer, end] of textLayers) resetLayer(layer, end)
      return
    }
    const range = sel.getRangeAt(0)
    const active = new Set<HTMLElement>()
    for (const layer of textLayers.keys()) if (range.intersectsNode(layer)) active.add(layer)
    for (const [layer, end] of textLayers) {
      if (active.has(layer)) layer.classList.add('selecting')
      else resetLayer(layer, end)
    }
    if (!pointerDown || !active.size) return (prevRange = range.cloneRange()), undefined
    const modifyStart = !!prevRange && (range.compareBoundaryPoints(Range.END_TO_END, prevRange) === 0 || range.compareBoundaryPoints(Range.START_TO_END, prevRange) === 0)
    let anchor: Node | null = modifyStart ? range.startContainer : range.endContainer
    if (anchor.nodeType === Node.TEXT_NODE) anchor = anchor.parentNode
    if (!modifyStart && range.endOffset === 0 && anchor) {
      do {
        while (anchor && !anchor.previousSibling) anchor = anchor.parentNode
        anchor = anchor?.previousSibling ?? null
      } while (anchor && !anchor.childNodes.length)
    }
    const el = anchor as HTMLElement | null
    const layer = el?.parentElement?.closest<HTMLElement>('.textLayer')
    const end = layer ? textLayers.get(layer) : undefined
    if (el && layer && end && el.parentElement) {
      end.style.width = layer.style.width
      end.style.height = layer.style.height
      end.style.userSelect = 'text'
      el.parentElement.insertBefore(end, modifyStart ? el : el.nextSibling)
    }
    prevRange = range.cloneRange()
  })
}
