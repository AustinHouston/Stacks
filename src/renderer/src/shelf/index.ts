// The Shelf view: the library as a pixel-art room. Papers are books on shelves, shelves stand in rows,
// new arrivals wait on a cart, and the raccoon librarian (raccoon/) potters about.
//
// Drawing: the scene is painted at art resolution into a Bitmap, copied once to an offscreen canvas,
// and blitted to the on-screen canvas at a whole number of device pixels per art pixel. It is redrawn
// only when something changes (library, selection, search, theme, size, zoom); the raccoon and moving
// books are drawn over the cached scene each frame, so their frames are cheap. Nothing draws while hidden.
import './shelf.css'
import { Item, LibrarySnapshot } from '../../../shared/types'
import { AppHost, Mountable, Paint, Raccoon, RaccoonHost, StageGeometry } from '../contracts'
import { createRaccoon } from '../raccoon'
import { onTheme, reducedMotion } from '../theme'
import { Bitmap } from './bitmap'
import { drawFlatBook, drawScene, drawSpine, outline, SceneState } from './draw'
import { BookBox, Box, FlatBook, layout, Layout, ShelfBox, signText } from './layout'
import { clearToneCache, palette, resetPalette } from './palette'

const ZOOMS = [1, 2, 3, 4, 5, 6] // art pixel size in CSS pixels; 1 is the overview (bookcases as blocks with counts)
const ZOOM_KEY = 'stacks.shelfZoom'
const RACCOON_KEY = 'stacks.raccoon'
const ARRIVAL_MS = 480
const DRAG_START = 4

type Hit =
  | { kind: 'book'; book: BookBox }
  | { kind: 'flat'; book: FlatBook }
  | { kind: 'plaque'; shelf: ShelfBox }
  | { kind: 'cart' }
  | { kind: 'raccoon' }
  | null

interface Drag {
  item: Item
  fromCart: boolean
  ax: number
  ay: number
  target: ShelfBox | null
  w: number
  h: number
}

const typing = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
const onShelf = (b: BookBox | FlatBook): b is BookBox => 'plank' in b
const contains = (b: Box, x: number, y: number): boolean => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h
function make<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, parent?: HTMLElement): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  parent?.appendChild(e)
  return e
}

class ShelfView {
  private host!: AppHost
  private root!: HTMLDivElement
  private scroller!: HTMLDivElement
  private cv!: HTMLCanvasElement
  private ctx!: CanvasRenderingContext2D
  private spacer!: HTMLDivElement
  private tip!: HTMLDivElement
  private empty!: HTMLDivElement
  private zoomLabel!: HTMLSpanElement
  private zoomOut!: HTMLButtonElement
  private zoomIn!: HTMLButtonElement
  private raccoonBtn!: HTMLButtonElement

  private visible = false
  private zoom = ZOOMS.includes(Number(localStorage.getItem(ZOOM_KEY))) ? Number(localStorage.getItem(ZOOM_KEY)) : 2
  private dpr = 1
  private dev = 2 // device pixels per art pixel
  private offX = 0
  private cssH = 0
  private L: Layout | null = null
  private bm: Bitmap | null = null
  private scene = document.createElement('canvas')
  private sceneCtx = this.scene.getContext('2d')!
  private layoutDirty = true
  private sceneDirty = true
  private frameQueued = false
  private geo: StageGeometry | null = null

  private hovered: BookBox | FlatBook | null = null
  private focusShelf: ShelfBox | null = null
  private matchCache = new Map<string, boolean>()
  private wasEmptySearch = false

  private press: { hit: Hit; x: number; y: number; id: number } | null = null
  private drag: Drag | null = null
  /** The shelf that PDFs dragged in from Finder would be filed on (null: they'd go to New arrivals). */
  private fileTarget: ShelfBox | null = null

  private raccoon!: Raccoon
  private raccoonOn = localStorage.getItem(RACCOON_KEY) !== '0'
  private timer = 0

  private pendingArrivals = new Set<string>()
  private arrivals = new Map<string, number>() // key → start time
  private animating = false

  private prevSnap: LibrarySnapshot | null = null
  private prevShape: Map<string, { cases: number; planks: number }> | null = null
  private snapChanged = false
  private announcedUnpushed = false
  private wheelAcc = 0
  private wheelAt = 0

  mount(host: HTMLElement, app: AppHost): void {
    this.host = app
    this.root = make('div', 'shelf-root', host)
    this.scroller = make('div', 'shelf-scroller', this.root)
    this.cv = make('canvas', 'shelf-canvas', this.scroller)
    this.cv.setAttribute('role', 'img')
    this.ctx = this.cv.getContext('2d')!
    this.spacer = make('div', 'shelf-spacer', this.scroller)
    this.tip = make('div', 'shelf-tip', this.root)
    this.tip.hidden = true
    this.empty = make('div', 'shelf-empty', this.root)
    this.empty.textContent = 'No books yet. Drop PDFs anywhere to add them; they wait on the New arrivals cart.'
    this.empty.hidden = true
    this.buildControls()

    this.raccoon = createRaccoon(this.raccoonHost())

    const store = app.store
    store.on('snapshot', () => {
      this.snapChanged = true
      this.matchCache.clear()
      this.invalidate('layout')
    })
    store.on('selection', () => this.invalidate('scene'))
    store.on('filter', () => this.onFilter())
    store.on('library-event', () => this.onLibraryEvent())
    onTheme(() => {
      resetPalette()
      clearToneCache()
      this.invalidate('scene')
    })

    new ResizeObserver(() => this.invalidate('layout')).observe(this.scroller)
    window.addEventListener('resize', () => devicePixelRatio !== this.dpr && this.invalidate('layout'))
    this.scroller.addEventListener('scroll', () => {
      this.hideTip()
      this.queueFrame()
    })
    this.scroller.addEventListener('wheel', (e) => this.onWheel(e), { passive: false })
    this.cv.addEventListener('pointerdown', (e) => this.onDown(e))
    this.cv.addEventListener('pointermove', (e) => this.onMove(e))
    this.cv.addEventListener('pointerup', (e) => this.onUp(e))
    this.cv.addEventListener('pointercancel', () => this.cancelDrag())
    this.cv.addEventListener('pointerleave', () => {
      if (!this.drag) (this.hovered = null), this.hideTip()
    })
    // PDFs dragged in from Finder: a shelf lights up and the drop files them there; elsewhere they go to the cart.
    const isFiles = (e: DragEvent): boolean => !!e.dataTransfer?.types.includes('Files')
    this.cv.addEventListener('dragover', (e) => {
      if (!isFiles(e)) return
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer!.dropEffect = 'copy'
      const [x, y] = this.artAt(e)
      const s = this.shelfAt(x, y)
      const t = s?.id ? s : null
      if (t !== this.fileTarget) {
        this.fileTarget = t
        this.host.dropHint(t?.name ?? null)
        this.queueFrame()
      }
    })
    this.cv.addEventListener('dragleave', () => {
      if (!this.fileTarget) return
      this.fileTarget = null
      this.host.dropHint(null)
      this.queueFrame()
    })
    this.cv.addEventListener('drop', (e) => {
      if (!isFiles(e)) return
      e.preventDefault()
      e.stopPropagation()
      const t = this.fileTarget
      this.fileTarget = null
      this.queueFrame()
      const paths = [...(e.dataTransfer?.files ?? [])].map((f) => this.host.api.pathForFile(f)).filter(Boolean)
      void this.host.addFiles(paths, t?.id ?? undefined)
    })
    this.cv.addEventListener('dblclick', (e) => {
      const h = this.hitAt(e)
      if (h?.kind === 'book' || h?.kind === 'flat') this.host.openReader(h.book.item.key)
    })
    window.addEventListener('keydown', (e) => this.onKey(e))
    document.addEventListener('visibilitychange', () => this.updateTimer())
    matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => this.updateTimer())
  }

  setVisible(on: boolean): void {
    this.visible = on
    if (!on) {
      this.hideTip()
      this.cancelDrag()
    } else this.queueFrame()
    this.updateTimer()
  }

  // ---------- Controls ----------
  private buildControls(): void {
    const bar = make('div', 'shelf-controls', this.root)
    this.raccoonBtn = make('button', 'shelf-btn shelf-raccoon', bar)
    // A pixel raccoon face, drawn with rects so it stays crisp.
    const face = [
      '.#........#.', '###......###', '############', '#..##..##..#', '#.#.#..#.#.#',
      '#..##..##..#', '.####..####.', '..###..###..', '...######...', '....####....'
    ]
    let rects = ''
    face.forEach((r, y) => [...r].forEach((c, x) => c === '#' && (rects += `<rect x="${x}" y="${y}" width="1" height="1"/>`)))
    this.raccoonBtn.innerHTML = `<svg viewBox="0 0 12 10" width="15" height="12.5" shape-rendering="crispEdges" aria-hidden="true">${rects}</svg>`
    this.raccoonBtn.onclick = () => this.setRaccoon(!this.raccoonOn)
    make('span', 'shelf-sep', bar)
    this.zoomOut = make('button', 'shelf-btn', bar)
    this.zoomOut.innerHTML = '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 6h8"/></svg>'
    this.zoomOut.onclick = () => this.setZoom(this.zoom - 1)
    this.zoomLabel = make('span', 'shelf-zoom', bar)
    this.zoomIn = make('button', 'shelf-btn', bar)
    this.zoomIn.innerHTML = '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 6h8M6 2v8"/></svg>'
    this.zoomIn.onclick = () => this.setZoom(this.zoom + 1)
    this.syncControls()
  }

  private syncControls(): void {
    this.raccoonBtn.setAttribute('aria-pressed', String(this.raccoonOn))
    this.raccoonBtn.title = this.raccoonOn ? 'Hide the raccoon' : 'Show the raccoon'
    this.raccoonBtn.setAttribute('aria-label', this.raccoonBtn.title)
    this.zoomLabel.textContent = this.zoom === 1 ? 'All' : `${this.zoom}×`
    this.zoomOut.disabled = this.zoom <= ZOOMS[0]
    this.zoomIn.disabled = this.zoom >= ZOOMS[ZOOMS.length - 1]
    this.zoomOut.title = this.zoom === 2 ? 'Zoom out to every bookcase (⌘ scroll)' : 'Zoom out (⌘ scroll)'
    this.zoomIn.title = 'Zoom in (⌘ scroll)'
    this.zoomOut.setAttribute('aria-label', 'Zoom out')
    this.zoomIn.setAttribute('aria-label', 'Zoom in')
  }

  private setRaccoon(on: boolean): void {
    this.raccoonOn = on
    localStorage.setItem(RACCOON_KEY, on ? '1' : '0')
    this.syncControls()
    this.updateTimer()
    this.queueFrame()
  }

  private setZoom(z: number): void {
    z = Math.max(ZOOMS[0], Math.min(ZOOMS[ZOOMS.length - 1], z))
    if (z === this.zoom) return
    // Keep the book under the pointer (or the selected one) where it is on screen.
    const anchor = this.hovered ?? this.selectedBox()
    const key = anchor?.item.key
    const shelfName = anchor && onShelf(anchor) ? anchor.shelf.name : null
    const clientY = anchor ? anchor.y * (this.dev / this.dpr) - this.scroller.scrollTop : 0
    const ratio = this.scroller.scrollTop / Math.max(1, this.scroller.scrollHeight)
    this.zoom = z
    localStorage.setItem(ZOOM_KEY, String(z))
    this.syncControls()
    this.hideTip()
    this.hovered = null
    this.doLayout()
    if (!this.L) return
    const again = key ? this.findBox(key, shelfName) : null
    if (again) this.scroller.scrollTop = again.y * (this.dev / this.dpr) - clientY
    else this.scroller.scrollTop = ratio * this.scroller.scrollHeight
    this.invalidate('scene')
  }

  // ---------- Frames ----------
  private invalidate(what: 'layout' | 'scene'): void {
    if (what === 'layout') this.layoutDirty = true
    this.sceneDirty = true
    this.queueFrame()
  }

  private queueFrame(): void {
    if (this.frameQueued || !this.visible) return
    this.frameQueued = true
    requestAnimationFrame(() => {
      this.frameQueued = false
      this.frame()
    })
  }

  private frame(): void {
    if (!this.visible) return
    if (this.layoutDirty) this.doLayout()
    if (!this.L) return
    if (this.sceneDirty) this.renderScene()
    this.composite()
    if (this.animating) this.queueFrame()
  }

  private doLayout(): void {
    const cssW = this.scroller.clientWidth
    const cssH = this.scroller.clientHeight
    if (!cssW || !cssH) return
    this.layoutDirty = false
    this.cssH = cssH
    this.dpr = devicePixelRatio || 1
    this.dev = Math.max(1, Math.round(this.zoom * this.dpr))
    const pw = Math.round(cssW * this.dpr)
    const ph = Math.round(cssH * this.dpr)
    if (this.cv.width !== pw || this.cv.height !== ph) {
      this.cv.width = pw
      this.cv.height = ph
    }
    this.cv.style.width = `${cssW}px`
    this.cv.style.height = `${cssH}px`
    const snap = this.host.store.snap
    const prev = this.L
    // A project library knows no projects of its own: show the main library's signs.
    const main = this.host.store.main
    const shown = snap && !snap.projects.length && main && main !== snap ? { ...snap, projects: main.projects } : snap
    this.L = layout(shown, Math.floor(pw / this.dev), this.zoom === 1)
    this.offX = Math.max(0, Math.floor((pw - this.L.W * this.dev) / 2))
    this.spacer.style.height = `${Math.max(0, Math.ceil((this.L.H * this.dev) / this.dpr) - cssH)}px`
    if (!this.bm || this.bm.w !== this.L.W || this.bm.h !== this.L.H) {
      this.bm = new Bitmap(this.L.W, this.L.H)
      this.scene.width = this.L.W
      this.scene.height = this.L.H
    }
    this.geo = null
    this.sceneDirty = true
    this.hovered = null
    this.empty.hidden = !snap || snap.items.length > 0
    const n = snap?.items.length ?? 0
    this.cv.setAttribute('aria-label', `Shelf view: ${n} ${n === 1 ? 'book' : 'books'}. The Table view lists them.`)
    if (this.snapChanged && snap) {
      this.snapChanged = false
      this.afterSnapshot(prev)
    }
    // Without the timer (reduced motion), place the raccoon once for the new stage.
    if (!this.timer && this.raccoonOn) this.raccoon.tick(performance.now())
  }

  private renderScene(): void {
    if (!this.L || !this.bm) return
    this.sceneDirty = false
    const store = this.host.store
    const q = store.query.trim()
    const state: SceneState = {
      selected: new Set(store.selection),
      dimmed: q ? (it) => !this.matches(it) : () => false,
      hidden: new Set(this.arrivals.keys())
    }
    // A book lifted off the cart leaves a gap in the pile (one taken from a shelf is copied, so it stays).
    if (this.drag?.fromCart) state.hidden.add(this.drag.item.key)
    drawScene(this.bm, this.L, palette(), state)
    this.bm.copyTo(this.sceneCtx)
  }

  /** The cached scene, scaled up, then whatever moves: arriving books, a dragged book, the raccoon. */
  private composite(): void {
    const L = this.L
    if (!L) return
    const ctx = this.ctx
    const C = palette()
    const dev = this.dev
    const sd = Math.round(this.scroller.scrollTop * this.dpr)
    ctx.imageSmoothingEnabled = false
    ctx.fillStyle = C.bg
    ctx.fillRect(0, 0, this.cv.width, this.cv.height)
    const sy0 = Math.max(0, Math.floor(sd / dev))
    const rows = Math.min(L.H - sy0, Math.ceil(this.cv.height / dev) + 1)
    if (rows > 0) ctx.drawImage(this.scene, 0, sy0, L.W, rows, this.offX, sy0 * dev - sd, L.W * dev, rows * dev)
    const paint: Paint = (x, y, w, h, c) => {
      ctx.fillStyle = c
      ctx.fillRect(this.offX + x * dev, y * dev - sd, w * dev, h * dev)
    }

    // Books sliding onto the cart.
    if (this.arrivals.size) {
      const now = performance.now()
      let done = false
      for (const b of L.cart.books) {
        const t0 = this.arrivals.get(b.item.key)
        if (t0 === undefined) continue
        const p = Math.min(1, Math.max(0, (now - t0) / ARRIVAL_MS))
        // Stepped, a few frames like a sprite: slides in from the left and settles onto the pile.
        const e = 1 - (1 - Math.floor(p * 6) / 6) ** 2
        drawFlatBook(paint, b, C, L.compact, Math.round((1 - e) * -18), Math.round((1 - e) * -6))
        if (p >= 1) {
          this.arrivals.delete(b.item.key)
          done = true
        }
      }
      // Keys that never reached the cart (it was full) are dropped.
      for (const k of this.arrivals.keys()) if (!L.cart.books.some((b) => b.item.key === k)) this.arrivals.delete(k)
      if (done) this.sceneDirty = true
      this.animating = this.arrivals.size > 0 || done
    } else this.animating = false

    // The shelf that PDFs being dragged in from Finder would be filed on.
    const ft = this.fileTarget
    if (ft) {
      for (const c of ft.cases) outline(paint, c.x - 1, c.y, c.w + 2, c.h, C.accent)
      if (ft.plaque.w) outline(paint, ft.plaque.x, ft.plaque.y, ft.plaque.w, ft.plaque.h, C.accent)
    }

    // A book being dragged, and the shelf it would land on.
    const d = this.drag
    if (d) {
      if (d.target) {
        for (const c of d.target.cases) outline(paint, c.x - 1, c.y, c.w + 2, c.h, C.accent)
        const p = d.target.plaque
        if (p.w) outline(paint, p.x, p.y, p.w, p.h, C.accent)
      }
      const box = { item: d.item, x: d.ax - (d.w >> 1), y: d.ay - (d.h >> 1), w: d.w, h: d.h }
      if (d.fromCart) drawFlatBook(paint, box, C, L.compact)
      else drawSpine(paint, box, C, { labels: !L.compact, compact: L.compact, lift: 0 })
    }

    if (this.raccoonOn) this.raccoon.draw(paint)
  }

  // ---------- Snapshot changes: arrivals and the raccoon's cues ----------
  private afterSnapshot(prev: Layout | null): void {
    const L = this.L!
    const snap = this.host.store.snap!
    // Shelves that grew a plank or another bookcase.
    const shape = new Map<string, { cases: number; planks: number }>()
    for (const s of L.shelves) shape.set(s.id ?? s.name, { cases: s.cases.length, planks: s.cases.reduce((n, c) => n + c.planks.length, 0) })
    if (this.prevShape && prev && prev.compact === L.compact) {
      let full = false
      let plank = false
      for (const [k, v] of shape) {
        const was = this.prevShape.get(k)
        if (!was) continue
        if (v.cases > was.cases) full = true
        else if (v.planks > was.planks) plank = true
      }
      if (full) this.raccoon.react('shelf-full')
      else if (plank) this.raccoon.react('new-plank')
    }
    this.prevShape = shape
    if (this.prevSnap) {
      const was = new Set(this.prevSnap.items.filter((i) => i.retracted).map((i) => i.key))
      if (snap.items.some((i) => i.retracted && !was.has(i.key))) this.raccoon.react('retracted')
    }
    if (!this.announcedUnpushed) {
      this.announcedUnpushed = true
      if (snap.projects.some((p) => (p.sign.ahead ?? 0) > 0)) this.raccoon.react('unpushed')
    }
    this.prevSnap = snap
    // New books slide onto the cart.
    if (this.pendingArrivals.size) {
      const now = performance.now()
      if (!reducedMotion() && this.visible)
        for (const b of L.cart.books) if (this.pendingArrivals.has(b.item.key)) this.arrivals.set(b.item.key, now)
      this.pendingArrivals.clear()
      if (this.arrivals.size) this.animating = true
    }
  }

  private onLibraryEvent(): void {
    const e = this.host.store.lastEvent
    if (!e) return
    if (e.type === 'added') {
      for (const k of e.keys) this.pendingArrivals.add(k)
      this.raccoon.react('arrivals')
    } else if (e.type === 'proposed') {
      for (const k of e.keys) this.pendingArrivals.add(k)
      this.raccoon.react('agent-proposal')
    } else if (e.type === 'duplicate') this.raccoon.react('duplicate')
  }

  // ---------- Search and the sidebar ----------
  private matches(it: Item): boolean {
    let m = this.matchCache.get(it.key)
    if (m === undefined) this.matchCache.set(it.key, (m = this.host.store.matches(it)))
    return m
  }

  private onFilter(): void {
    const store = this.host.store
    this.matchCache.clear()
    this.invalidate('scene')
    const q = store.query.trim()
    const items = store.snap?.items ?? []
    const empty = !!q && items.length > 0 && !items.some((i) => this.matches(i))
    if (empty && !this.wasEmptySearch) this.raccoon.react('search-empty')
    this.wasEmptySearch = empty
    // Pointing the sidebar at a collection or the Inbox walks to that shelf.
    if (!this.visible || !this.L) return
    const s = store.source
    if (s.kind === 'collection') {
      const shelf = this.L.shelves.find((x) => x.id === s.id)
      if (shelf?.cases[0]) this.scrollTo({ y: shelf.plaque.y - 16, h: 0 }, true)
    } else if (s.kind === 'inbox') this.scrollTo({ y: this.L.cart.plaque.y - 16, h: 0 }, true)
  }

  // ---------- Hit testing ----------
  private artAt(e: { clientX: number; clientY: number }): [number, number] {
    const r = this.cv.getBoundingClientRect()
    const x = Math.floor(((e.clientX - r.left) * this.dpr - this.offX) / this.dev)
    const y = Math.floor(((e.clientY - r.top) * this.dpr + Math.round(this.scroller.scrollTop * this.dpr)) / this.dev)
    return [x, y]
  }

  private hitAt(e: { clientX: number; clientY: number }): Hit {
    const L = this.L
    if (!L) return null
    const [x, y] = this.artAt(e)
    if (this.raccoonOn && this.raccoon.hit(x, y)) return { kind: 'raccoon' }
    const lift = L.compact ? 1 : 2
    for (const p of L.planks) {
      if (x < p.x0 || x >= p.x1 || y >= p.y || y < p.y - L.dims.inner) continue
      for (const b of p.books) if (x >= b.x && x < b.x + b.w && y >= b.y - lift) return { kind: 'book', book: b }
      return null
    }
    for (const b of L.cart.books) if (contains(b, x, y)) return { kind: 'flat', book: b }
    for (const s of L.shelves) if (contains(s.plaque, x, y)) return { kind: 'plaque', shelf: s }
    if (contains(L.cart, x, y) || contains(L.cart.plaque, x, y)) return { kind: 'cart' }
    return null
  }

  private shelfAt(x: number, y: number): ShelfBox | null {
    const L = this.L
    if (!L) return null
    for (const s of L.shelves) {
      if (contains(s.plaque, x, y)) return s
      for (const c of s.cases) if (contains({ x: c.x, y: c.y - 4, w: c.w, h: c.h + 4 }, x, y)) return s
    }
    return null
  }

  // ---------- Pointer ----------
  private onDown(e: PointerEvent): void {
    if (e.button !== 0) return
    this.press = { hit: this.hitAt(e), x: e.clientX, y: e.clientY, id: e.pointerId }
  }

  private onMove(e: PointerEvent): void {
    const p = this.press
    if (p && !this.drag && (p.hit?.kind === 'book' || p.hit?.kind === 'flat') && Math.hypot(e.clientX - p.x, e.clientY - p.y) > DRAG_START) {
      const b = p.hit.book
      this.drag = { item: b.item, fromCart: p.hit.kind === 'flat', ax: 0, ay: 0, target: null, w: b.w, h: b.h }
      this.cv.setPointerCapture(p.id)
      this.cv.classList.add('dragging')
      this.hideTip()
      if (this.drag.fromCart) this.sceneDirty = true
    }
    if (this.drag) {
      const [x, y] = this.artAt(e)
      const d = this.drag
      d.ax = x
      d.ay = y
      const s = this.shelfAt(x, y)
      d.target = s && this.canDrop(d, s) ? s : null
      this.queueFrame()
      return
    }
    const h = this.hitAt(e)
    this.hovered = h?.kind === 'book' || h?.kind === 'flat' ? h.book : null
    this.cv.style.cursor = h && h.kind !== 'plaque' ? 'pointer' : ''
    this.showTip(h, e)
  }

  private canDrop(d: Drag, s: ShelfBox): boolean {
    if (s.kind === 'unshelved') return d.fromCart
    if (!s.id) return false
    return d.fromCart || !d.item.collections.includes(s.id)
  }

  private onUp(e: PointerEvent): void {
    const p = this.press
    this.press = null
    if (this.drag) {
      const d = this.drag
      this.cancelDrag()
      if (d.target) void this.shelve(d.item, d.target, d.fromCart)
      return
    }
    if (!p || Math.hypot(e.clientX - p.x, e.clientY - p.y) > DRAG_START) return
    const h = p.hit
    const store = this.host.store
    if (h?.kind === 'raccoon') this.raccoon.click()
    else if (h?.kind === 'book' || h?.kind === 'flat') {
      const key = h.book.item.key
      this.focusShelf = h.kind === 'book' ? h.book.shelf : null
      if (e.metaKey || e.ctrlKey) store.select(store.selection.includes(key) ? store.selection.filter((k) => k !== key) : [...store.selection, key])
      else if (e.shiftKey) store.select([...store.selection.filter((k) => k !== key), key])
      else store.select([key])
    } else if (!h) store.select([])
  }

  private cancelDrag(): void {
    if (!this.drag) return
    if (this.drag.fromCart) this.sceneDirty = true
    this.drag = null
    this.cv.classList.remove('dragging')
    this.queueFrame()
  }

  private async shelve(item: Item, s: ShelfBox, fromCart: boolean): Promise<void> {
    const api = this.host.api
    try {
      // Shelving a proposed book from the cart accepts the proposal.
      if (fromCart && item.proposedBy) await api.acceptProposal([item.key])
      const patch: Partial<Item> = {}
      if (s.id && !item.collections.includes(s.id)) patch.collections = [...item.collections, s.id]
      if (fromCart && item.inbox) patch.inbox = false
      if (Object.keys(patch).length) await api.updateItem(item.key, patch)
      this.host.status(s.id ? `Shelved “${item.title}” in ${s.name}.` : `Took “${item.title}” off the cart.`)
      this.raccoon.react('shelved')
    } catch (err) {
      this.host.status(`Couldn't shelve it: ${(err as Error).message}`)
    }
  }

  // ---------- Tooltip ----------
  private showTip(h: Hit, e: PointerEvent): void {
    const tip = this.tip
    if (!h || h.kind === 'raccoon') return this.hideTip()
    tip.replaceChildren()
    const line = (text: string, cls?: string): void => void (make('div', cls, tip).textContent = text)
    if (h.kind === 'book' || h.kind === 'flat') {
      const it = h.book.item
      line(it.title, 'shelf-tip-title')
      const a = it.authors
      const names = a.slice(0, 3).map((p) => (p.given ? `${p.given} ${p.family}` : p.family)).join(', ')
      if (a.length) line(a.length > 3 ? `${names} et al.` : names)
      const meta = [it.year ? String(it.year) : '', it.journal ?? ''].filter(Boolean).join(' · ')
      if (meta) line(meta, 'shelf-tip-muted')
      const marks: string[] = []
      if (it.proposedBy) marks.push(`Proposed by ${it.proposedBy}`)
      if (it.retracted) marks.push('Retracted')
      if (it.read === 'reading') marks.push(it.lastPage ? `Reading, page ${it.lastPage}` : 'Reading')
      if (it.starred) marks.push('Starred')
      if (!it.pdf) marks.push('No PDF')
      else if (!it.opened) marks.push('Never opened')
      if (it.type === 'preprint' && it.publishedVersion) marks.push('Published version known')
      if (marks.length) line(marks.join(' · '), 'shelf-tip-muted')
    } else if (h.kind === 'plaque') {
      const s = h.shelf
      line(s.name, 'shelf-tip-title')
      line(`${s.books.length} ${s.books.length === 1 ? 'book' : 'books'}`, 'shelf-tip-muted')
      if (s.project) {
        line(signText(s.project))
        line(s.project.root, 'shelf-tip-path')
        if (s.project.sign.remote) line(s.project.sign.remote, 'shelf-tip-path')
      }
    } else {
      const n = this.L?.cart.count ?? 0
      line('New arrivals', 'shelf-tip-title')
      line(n ? `${n} waiting. Drag a book onto a shelf to shelve it.` : 'Empty. New books wait here until you shelve them.', 'shelf-tip-muted')
    }
    tip.hidden = false
    const r = this.root.getBoundingClientRect()
    let x = e.clientX - r.left + 14
    let y = e.clientY - r.top + 18
    const tw = tip.offsetWidth
    const th = tip.offsetHeight
    if (x + tw > r.width - 8) x = Math.max(8, e.clientX - r.left - tw - 10)
    if (y + th > r.height - 8) y = Math.max(8, e.clientY - r.top - th - 12)
    tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`
  }

  private hideTip(): void {
    this.tip.hidden = true
  }

  // ---------- Zoom with ⌘ scroll (and pinch) ----------
  private onWheel(e: WheelEvent): void {
    if (!(e.metaKey || e.ctrlKey)) return
    e.preventDefault()
    this.wheelAcc += e.deltaY
    const now = performance.now()
    if (Math.abs(this.wheelAcc) < (e.ctrlKey && !e.metaKey ? 12 : 40) || now - this.wheelAt < 140) return
    this.wheelAt = now
    const h = this.hitAt(e)
    if (h?.kind === 'book' || h?.kind === 'flat') this.hovered = h.book
    this.setZoom(this.zoom + (this.wheelAcc < 0 ? 1 : -1))
    this.wheelAcc = 0
  }

  // ---------- Keyboard: arrows move along a shelf, Enter opens ----------
  private onKey(e: KeyboardEvent): void {
    if (!this.visible || !this.L || typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return
    if (e.target instanceof HTMLElement && e.target.closest('[role="dialog"]')) return
    const store = this.host.store
    const cur = store.current
    if (e.key === 'Enter') {
      if (cur) e.preventDefault(), this.host.openReader(cur.key)
      return
    }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
    e.preventDefault()
    const L = this.L
    const here = cur ? this.findBox(cur.key, this.focusShelf?.name ?? null) : null
    let next: BookBox | FlatBook | null = null
    if (!here) next = L.books[0] ?? L.cart.books[0] ?? null
    else if (!(onShelf(here))) {
      const list = L.cart.books
      const i = list.indexOf(here)
      next = (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? list[i - 1] : list[i + 1]) ?? here
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      next = here.shelf.books[here.index + (e.key === 'ArrowLeft' ? -1 : 1)] ?? here
    } else {
      const up = e.key === 'ArrowUp'
      const cx = here.x + here.w / 2
      let best = Infinity
      for (const b of L.books) {
        const dy = up ? here.plank.y - b.plank.y : b.plank.y - here.plank.y
        if (dy <= 0) continue
        const score = dy + 2 * Math.abs(b.x + b.w / 2 - cx)
        if (score < best) (best = score), (next = b)
      }
      next ??= here
    }
    if (!next) return
    if (onShelf(next)) this.focusShelf = next.shelf
    store.select([next.item.key])
    this.scrollTo(next)
  }

  // ---------- Helpers ----------
  private findBox(key: string, shelfName: string | null): BookBox | FlatBook | null {
    const L = this.L
    if (!L) return null
    let first: BookBox | null = null
    for (const b of L.books) {
      if (b.item.key !== key) continue
      if (!shelfName || b.shelf.name === shelfName) return b
      first ??= b
    }
    return first ?? L.cart.books.find((b) => b.item.key === key) ?? null
  }

  private selectedBox(): BookBox | FlatBook | null {
    const cur = this.host.store.current
    return cur ? this.findBox(cur.key, this.focusShelf?.name ?? null) : null
  }

  /** Scroll so an art-pixel box is in view (to the top of the view with `top`). */
  private scrollTo(b: { y: number; h: number }, top = false): void {
    const k = this.dev / this.dpr
    const y0 = b.y * k
    const y1 = (b.y + b.h) * k
    const st = this.scroller.scrollTop
    if (top) this.scroller.scrollTo({ top: y0, behavior: reducedMotion() ? 'auto' : 'smooth' })
    else if (y0 - 24 < st) this.scroller.scrollTop = y0 - 24
    else if (y1 + 24 > st + this.cssH) this.scroller.scrollTop = y1 + 24 - this.cssH
  }

  // ---------- The raccoon ----------
  private raccoonHost(): RaccoonHost {
    return {
      geometry: () => this.geometry(),
      palette: () => palette(),
      requestRedraw: () => this.queueFrame(),
      avoid: () => {
        const b = this.hovered
        if (!b) return null
        const lift = this.L?.compact ? 1 : 2
        return onShelf(b) ? { x: b.x, y: b.y - lift, w: b.w, h: b.h + lift } : { x: b.x, y: b.y, w: b.w, h: b.h }
      }
    }
  }

  private geometry(): StageGeometry {
    if (this.geo) return this.geo
    const L = this.L
    if (!L) return { width: 1, height: 1, floorY: 0, planks: [], bookcaseTops: [], cart: null, signs: [], bookNear: () => null }
    this.geo = {
      width: L.W,
      height: L.H,
      floorY: L.firstFloor,
      planks: L.planks.map((p) => ({ x0: p.x0, x1: p.x1, y: p.y })),
      bookcaseTops: L.cases.map((c) => ({ x0: c.x - 1, x1: c.x + c.w + 1, y: c.y })),
      cart: { x: L.cart.x, y: L.cart.y, w: L.cart.w, h: L.cart.h },
      signs: L.shelves.filter((s) => s.project && s.plaque.w).map((s) => ({ ...s.plaque, unpushed: (s.project!.sign.ahead ?? 0) > 0 })),
      bookNear: (x, y) => {
        let plank: Layout['planks'][number] | null = null
        let best = Infinity
        for (const p of L.planks) {
          const dx = x < p.x0 ? p.x0 - x : x >= p.x1 ? x - p.x1 + 1 : 0
          const score = Math.abs(p.y - y) + dx * 2
          if (p.books.length && score < best) (best = score), (plank = p)
        }
        if (!plank) return null
        let book = plank.books[0]
        for (const b of plank.books) if (Math.abs(b.x + b.w / 2 - x) < Math.abs(book.x + book.w / 2 - x)) book = b
        return { x: book.x, y: book.y, w: book.w, h: book.h, item: book.item }
      }
    }
    return this.geo
  }

  private updateTimer(): void {
    const run = this.visible && this.raccoonOn && !document.hidden && !reducedMotion()
    if (run && !this.timer) {
      this.timer = window.setInterval(() => {
        if (this.L && this.raccoon.tick(performance.now())) this.queueFrame()
      }, 125)
    } else if (!run && this.timer) {
      clearInterval(this.timer)
      this.timer = 0
    }
    // Still draw it once, standing still, when it can't move.
    if (!run && this.visible && this.raccoonOn && this.L) this.raccoon.tick(performance.now())
    this.queueFrame()
  }
}

const view = new ShelfView()

export const shelf: Mountable = {
  mount: (el, host) => view.mount(el, host),
  setVisible: (on) => view.setVisible(on)
}
