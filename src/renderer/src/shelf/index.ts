// The Shelf view: the library as a place. The hall (hall.ts) shows a stack per collection and the New arrivals
// cart; a stack's end opens its room (room.ts), with the books on bookcases in hand order; the cart opens the
// triage room (triage.ts), where new books are filed into crates. The raccoon librarian (raccoon/) follows you.
//
// Drawing: a scene is painted at art resolution into a Bitmap and copied to an offscreen canvas. The visible
// part is scaled up by a whole number of device pixels per art pixel into a viewport-sized canvas, and the
// crisp lettering (text.ts) is drawn over it in device pixels. That view is redrawn only when the scene or the
// scroll changes; each frame then copies it and draws what moves (the raccoon, a dragged book) on top.
// Nothing draws while hidden.
import './shelf.css'
import { Item, LibrarySnapshot } from '../../../shared/types'
import { AppHost, Mountable, Paint, Raccoon, RaccoonEvent, RaccoonHost, StageGeometry } from '../contracts'
import { showMenu, MenuItem } from '../table/menu'
import { onTheme, reducedMotion } from '../theme'
import { Bitmap } from './bitmap'
import { BookBox, drawFlatBook, drawSpine, flatTexts, spineTexts } from './books'
import { BookCard } from './card'
import { drawHall, Hall, layoutHall, onCartAt, stackAt, StackBox } from './hall'
import { moveKeys, onCart, plural, signText, stackGroups, StackSpec, UNSHELVED } from './order'
import { clearToneCache, palette, resetPalette } from './palette'
import { bookAt, dropSpot, drawRoom, layoutRoom, LIFT, Room, RoomBook } from './room'
import { Box, contains, DrawState, outline, SCENE_MIN_H } from './scene'
import { drawTexts, TextItem } from './text'
import { crateAt, CrateBox, drawTriage, flatBookAt, layoutTriage, Triage } from './triage'

type Where = { scene: 'hall' } | { scene: 'room'; id: string } | { scene: 'triage' }
type Scene = Hall | Room | Triage

type Hit =
  | { kind: 'stack'; stack: StackBox }
  | { kind: 'cart' }
  | { kind: 'cartBook'; book: BookBox }
  | { kind: 'book'; book: RoomBook }
  | { kind: 'flat'; book: BookBox }
  | { kind: 'crate'; crate: CrateBox }
  | { kind: 'door' }
  | { kind: 'plaque' }
  | { kind: 'raccoon' }
  | null

type Spot = { index: number; x: number; plank: { x0: number; x1: number; y: number } }

interface Drag {
  item: Item
  from: 'cart' | 'room' | 'table'
  box: BookBox // where it was
  ax: number // pointer, art px
  ay: number
  gx: number // grab offset within the book
  gy: number
  target: string | null // 's3', 'c:<id>', or 'spot'
  spot: Spot | null
}

interface FileTarget {
  id: string
  name: string
  hover: string | null
  spot: Spot | null
}

/** Stands in until the raccoon's module has loaded (or if it fails to). */
const NO_RACCOON: Raccoon = { tick: () => false, draw: () => undefined, react: () => undefined, hit: () => false, click: () => undefined, night: false }

const RACCOON_KEY = 'stacks.raccoon'
const WHERE_KEY = 'stacks.shelfScene'
const DRAG_START = 4
const ARRIVAL_MS = 480

const typing = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
const isFiles = (e: DragEvent): boolean => !!e.dataTransfer?.types.includes('Files')
const whereKey = (w: Where): string => (w.scene === 'room' ? `room:${w.id}` : w.scene)

function make<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, parent?: HTMLElement): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  parent?.appendChild(e)
  return e
}

function loadWhere(): Where {
  try {
    const w = JSON.parse(sessionStorage.getItem(WHERE_KEY) ?? '') as Where
    if (w.scene === 'hall' || w.scene === 'triage' || (w.scene === 'room' && typeof w.id === 'string')) return w
  } catch {
    // first visit this session
  }
  return { scene: 'hall' }
}

class ShelfView {
  private host!: AppHost
  private root!: HTMLDivElement
  private crumbs!: HTMLElement
  private scroller!: HTMLDivElement
  private stage!: HTMLDivElement
  private cv!: HTMLCanvasElement
  private ctx!: CanvasRenderingContext2D
  private tip!: HTMLDivElement
  private empty!: HTMLDivElement
  private raccoonBtn!: HTMLButtonElement
  private card!: BookCard

  private visible = false
  private dpr = 1
  private dev = 2 // device pixels per art pixel
  private oy = 0 // device pixels above the scene (it sits on the bottom edge)
  private cssW = 0
  private cssH = 0
  private L: Scene | null = null
  private bm: Bitmap | null = null
  private sceneCv = document.createElement('canvas')
  private sceneCtx = this.sceneCv.getContext('2d')!
  private viewCv = document.createElement('canvas')
  private viewCtx = this.viewCv.getContext('2d')!
  private texts: TextItem[] = []
  private layoutDirty = true
  private sceneDirty = true
  private viewDirty = true
  private frameQueued = false
  private geo: StageGeometry | null = null

  private where: Where = loadWhere()
  private sceneChanged = true
  private scrollMemory = new Map<string, number>()
  private hover: string | null = null
  private hoverBook: BookBox | null = null
  private focusStack = -1
  private focusVisible = false // the keyboard moved last: show a focus ring
  private matchCache = new Map<string, boolean>()
  private wasEmptySearch = false

  private press: { hit: Hit; x: number; y: number; id: number } | null = null
  private drag: Drag | null = null
  private fileTarget: FileTarget | null = null
  private override: { id: string; keys: string[]; saved: boolean } | null = null

  private raccoon: Raccoon = NO_RACCOON
  private raccoonOn = localStorage.getItem(RACCOON_KEY) !== '0'
  private timer = 0
  private night = false

  private pendingArrivals = new Set<string>()
  private arrivals = new Map<string, number>()
  private animating = false
  private prevSnap: LibrarySnapshot | null = null
  private pendingAfter = false
  private prevRoomShape: { id: string; cases: number; planks: number } | null = null
  private announcedUnpushed = false

  mount(el: HTMLElement, app: AppHost): void {
    this.host = app
    this.root = make('div', 'shelf-root', el)
    this.scroller = make('div', 'shelf-scroller', this.root)
    this.stage = make('div', 'shelf-stage', this.scroller)
    this.cv = make('canvas', 'shelf-canvas', this.stage)
    this.cv.setAttribute('role', 'img')
    this.ctx = this.cv.getContext('2d')!
    this.crumbs = make('nav', 'shelf-crumbs', this.root)
    this.crumbs.setAttribute('aria-label', 'Where you are')
    this.tip = make('div', 'shelf-tip', this.root)
    this.tip.hidden = true
    this.empty = make('div', 'shelf-empty', this.root)
    this.empty.textContent = 'No books yet. Drop PDFs anywhere to add them; they wait on the New arrivals cart.'
    this.empty.hidden = true
    this.card = new BookCard(this.root, app)
    this.buildControls()

    // The raccoon loads on its own, so the shelf works even if it can't.
    import('../raccoon')
      .then((m) => {
        this.raccoon = m.createRaccoon(this.raccoonHost())
        this.night = this.raccoon.night
        this.geo = null
        this.cue('scene')
        this.invalidate('scene')
        this.updateTimer()
      })
      .catch((err) => console.warn('The raccoon could not load:', err))

    const store = app.store
    store.on('snapshot', () => this.onSnapshot())
    store.on('selection', () => {
      if (this.card.key && !store.selection.includes(this.card.key)) this.card.hide()
      this.invalidate('scene')
    })
    store.on('filter', () => this.onFilter())
    store.on('library-event', () => this.onLibraryEvent())
    onTheme(() => {
      resetPalette()
      clearToneCache()
      this.invalidate('scene')
    })

    new ResizeObserver(() => this.invalidate('layout')).observe(this.scroller)
    window.addEventListener('resize', () => devicePixelRatio !== this.dpr && this.invalidate('layout'))
    // Moving the window to a screen with another pixel ratio needn't resize it: watch the ratio itself, and
    // re-arm for the new ratio after each change.
    const watchRatio = (): void => {
      matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener(
        'change',
        () => {
          this.invalidate('layout')
          watchRatio()
    // Not every way the ratio changes fires that event (DevTools device emulation doesn't), so also check
    // once a second while the shelves are shown: one comparison, nothing else.
    setInterval(() => this.visible && devicePixelRatio !== this.dpr && this.invalidate('layout'), 1000)
        },
        { once: true }
      )
    }
    watchRatio()
    this.scroller.addEventListener('scroll', () => {
      this.hideTip()
      this.viewDirty = true
      this.queueFrame()
    })
    this.scroller.addEventListener('wheel', (e) => this.onWheel(e), { passive: false })
    this.cv.addEventListener('pointerdown', (e) => this.onDown(e))
    this.cv.addEventListener('pointermove', (e) => this.onMove(e))
    this.cv.addEventListener('pointerup', (e) => this.onUp(e))
    this.cv.addEventListener('pointercancel', () => this.cancelDrag())
    this.cv.addEventListener('pointerleave', () => {
      if (this.drag) return
      this.hideTip()
      this.setHover(null, null)
    })
    this.cv.addEventListener('dblclick', (e) => {
      const h = this.hitAt(e)
      if ((h?.kind === 'book' || h?.kind === 'flat' || h?.kind === 'cartBook') && h.book.item.pdf) this.host.openReader(h.book.item.key)
    })
    this.cv.addEventListener('contextmenu', (e) => this.onContextMenu(e))
    this.cv.addEventListener('dragover', (e) => this.onFileOver(e))
    this.cv.addEventListener('dragleave', () => this.setFileTarget(null))
    this.cv.addEventListener('drop', (e) => this.onFileDrop(e))
    window.addEventListener('keydown', (e) => this.onKey(e))
    document.addEventListener('visibilitychange', () => this.updateTimer())
    matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => this.updateTimer())
  }

  setVisible(on: boolean): void {
    this.visible = on
    if (!on) {
      this.hideTip()
      this.cancelDrag()
      this.card.hide()
    } else {
      this.viewDirty = true
      this.queueFrame()
    }
    this.updateTimer()
  }

  // ---------- Controls and the breadcrumb ----------
  private buildControls(): void {
    const bar = make('div', 'shelf-controls', this.root)
    this.raccoonBtn = make('button', 'shelf-btn shelf-raccoon', bar)
    const face = [
      '.#........#.', '###......###', '############', '#..##..##..#', '#.#.#..#.#.#',
      '#..##..##..#', '.####..####.', '..###..###..', '...######...', '....####....'
    ]
    let rects = ''
    face.forEach((r, y) => [...r].forEach((c, x) => c === '#' && (rects += `<rect x="${x}" y="${y}" width="1" height="1"/>`)))
    this.raccoonBtn.innerHTML = `<svg viewBox="0 0 12 10" width="15" height="12.5" shape-rendering="crispEdges" aria-hidden="true">${rects}</svg>`
    this.raccoonBtn.onclick = () => this.setRaccoon(!this.raccoonOn)
    this.syncControls()
  }

  private syncControls(): void {
    this.raccoonBtn.setAttribute('aria-pressed', String(this.raccoonOn))
    this.raccoonBtn.title = this.raccoonOn ? 'Hide the raccoon' : 'Show the raccoon'
    this.raccoonBtn.setAttribute('aria-label', this.raccoonBtn.title)
  }

  private setRaccoon(on: boolean): void {
    this.raccoonOn = on
    localStorage.setItem(RACCOON_KEY, on ? '1' : '0')
    this.syncControls()
    this.updateTimer()
    this.queueFrame()
  }

  private syncCrumbs(): void {
    const c = this.crumbs
    c.replaceChildren()
    const L = this.L
    if (!L || L.kind === 'hall') {
      c.hidden = true
      return
    }
    c.hidden = false
    const home = make('button', 'shelf-crumb-home', c)
    home.textContent = 'Shelves'
    home.title = 'Back to the hall (Esc)'
    home.onclick = () => this.go({ scene: 'hall' })
    make('span', 'shelf-crumb-sep', c).textContent = '›'
    const here = make('span', 'shelf-crumb-here', c)
    const n = L.kind === 'room' ? L.spec.items.length : L.books.length
    here.textContent = L.kind === 'room' ? L.spec.name : 'New arrivals'
    make('span', 'shelf-crumb-count', c).textContent = L.kind === 'room' ? plural(n, 'paper') : n ? `${n} waiting` : 'none waiting'
  }

  // ---------- Moving between scenes ----------
  private go(w: Where): void {
    if (whereKey(w) === whereKey(this.where)) return
    this.scrollMemory.set(whereKey(this.where), this.scroller.scrollLeft)
    this.where = w
    sessionStorage.setItem(WHERE_KEY, JSON.stringify(w))
    this.card.hide()
    this.hideTip()
    this.cancelDrag()
    this.hover = null
    this.hoverBook = null
    this.focusStack = -1
    this.sceneChanged = true
    this.invalidate('layout')
    if (!reducedMotion()) {
      this.root.classList.remove('shelf-enter')
      void this.root.offsetWidth
      this.root.classList.add('shelf-enter')
    }
  }

  private enter(s: StackBox): void {
    if (!s.spec.id) {
      this.host.status(`“${s.spec.name}” is a library of its own: open it with the library button to see its books.`)
      return
    }
    this.go({ scene: 'room', id: s.spec.id })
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
    if (this.viewDirty) this.renderView()
    this.composite()
    if (this.card.open) this.placeCard()
    if (this.animating) this.queueFrame()
  }

  private spec(id: string): StackSpec | null {
    for (const g of stackGroups(this.host.store.snap, this.override)) for (const s of g.stacks) if (s.id === id) return s
    return null
  }

  private doLayout(): void {
    const cssW = this.scroller.clientWidth
    const cssH = this.scroller.clientHeight
    if (!cssW || !cssH) return
    this.layoutDirty = false
    this.cssW = cssW
    this.cssH = cssH
    this.dpr = devicePixelRatio || 1
    const devW = Math.round(cssW * this.dpr)
    const devH = Math.round(cssH * this.dpr)
    // Fit the scene to the height, a whole number of device pixels per art pixel (at least 1.5 CSS px).
    this.dev = Math.max(Math.max(1, Math.round(1.5 * this.dpr)), Math.floor(devH / SCENE_MIN_H))
    const H = Math.floor(devH / this.dev)
    this.oy = devH - H * this.dev
    const vw = Math.ceil(devW / this.dev)
    for (const c of [this.cv, this.viewCv])
      if (c.width !== devW || c.height !== devH) {
        c.width = devW
        c.height = devH
      }
    this.cv.style.width = `${cssW}px`
    this.cv.style.height = `${cssH}px`

    const snap = this.host.store.snap
    // A project library knows no projects of its own: show the main library's signs.
    const main = this.host.store.main
    const shown = snap && !snap.projects.length && main && main !== snap ? { ...snap, projects: main.projects } : snap
    let L: Scene | null = null
    const w = this.where
    if (w.scene === 'room') {
      const spec = snap ? this.spec(w.id) : null
      if (spec) L = layoutRoom(spec, vw, H)
      else if (snap) {
        this.where = { scene: 'hall' }
        this.sceneChanged = true
      }
    } else if (w.scene === 'triage') L = layoutTriage(shown, vw, H)
    L ??= layoutHall(shown, vw, H, this.override)
    this.L = L
    this.stage.style.width = `${Math.ceil((L.W * this.dev) / this.dpr)}px`
    if (!this.bm || this.bm.w !== L.W || this.bm.h !== L.H) {
      this.bm = new Bitmap(L.W, L.H)
      this.sceneCv.width = L.W
      this.sceneCv.height = L.H
    }
    this.geo = null
    this.sceneDirty = true
    this.viewDirty = true
    this.empty.hidden = !snap || snap.items.length > 0 || L.kind !== 'hall'
    this.cv.setAttribute('aria-label', this.describe())
    this.syncCrumbs()
    if (this.sceneChanged && snap) {
      this.sceneChanged = false
      this.scroller.scrollLeft = this.scrollMemory.get(whereKey(this.where)) ?? 0
      this.cue('scene')
    }
    this.afterLayout()
    if (!this.timer && this.raccoonOn) this.raccoon.tick(performance.now())
  }

  private describe(): string {
    const L = this.L!
    if (L.kind === 'hall') return `The library hall: ${plural(L.stacks.length, 'stack')} and the New arrivals cart with ${L.cart.count} waiting. The Table view lists every book.`
    if (L.kind === 'room') return `${L.spec.name}: ${plural(L.spec.items.length, 'book')} on ${plural(L.cases.length, 'bookcase')}. Arrow keys move between books, Enter opens one, Esc goes back.`
    return `New arrivals: ${plural(L.books.length, 'book')} on the table and ${plural(L.crates.length, 'crate')}. Drag a book onto a crate to file it.`
  }

  private drawState(): DrawState {
    const store = this.host.store
    const searching = !!store.query.trim()
    const hidden = new Set(this.arrivals.keys())
    if (this.drag) hidden.add(this.drag.item.key)
    const hits = new Map<string, number>()
    let cartHits = 0
    if (searching && this.L?.kind === 'hall') {
      for (const s of this.L.stacks) hits.set(String(s.spec.id), s.spec.items.filter((i) => this.matches(i)).length)
      cartHits = (store.snap?.items ?? []).filter((i) => onCart(i) && this.matches(i)).length
    }
    return {
      selected: new Set(store.selection),
      dim: (it) => !this.matches(it),
      searching,
      hidden,
      night: this.night,
      hover: this.hover,
      target: this.drag?.target && this.drag.target !== 'spot' ? this.drag.target : (this.fileTarget?.hover ?? null),
      hits,
      cartHits
    }
  }

  private renderScene(): void {
    const L = this.L
    const bm = this.bm
    if (!L || !bm) return
    this.sceneDirty = false
    const C = palette()
    const s = this.drawState()
    this.texts = L.kind === 'hall' ? drawHall(bm, L, C, s) : L.kind === 'room' ? drawRoom(bm, L, C, s) : drawTriage(bm, L, C, s)
    bm.copyTo(this.sceneCtx)
    this.viewDirty = true
  }

  /** The visible part of the scene, scaled up, with its lettering. */
  private renderView(): void {
    const L = this.L
    if (!L) return
    this.viewDirty = false
    const ctx = this.viewCtx
    const dev = this.dev
    const sx = Math.round(this.scroller.scrollLeft * this.dpr)
    ctx.imageSmoothingEnabled = false
    ctx.fillStyle = palette().bg
    ctx.fillRect(0, 0, this.viewCv.width, this.viewCv.height)
    const x0 = Math.max(0, Math.floor(sx / dev))
    const cols = Math.min(L.W - x0, Math.ceil(this.viewCv.width / dev) + 1)
    if (cols > 0) {
      ctx.drawImage(this.sceneCv, x0, 0, cols, L.H, x0 * dev - sx, this.oy, cols * dev, L.H * dev)
      // Stretch the top row of the wall into the few device pixels above the scene.
      if (this.oy > 0) ctx.drawImage(this.sceneCv, x0, 0, cols, 1, x0 * dev - sx, 0, cols * dev, this.oy)
    }
    drawTexts(ctx, this.texts, { dev, dpr: this.dpr, sx, oy: this.oy })
  }

  /** The cached view, then whatever moves: arriving books, a dragged book, markers, the raccoon. */
  private composite(): void {
    const L = this.L!
    const ctx = this.ctx
    const C = palette()
    const dev = this.dev
    const sx = Math.round(this.scroller.scrollLeft * this.dpr)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(this.viewCv, 0, 0)
    const paint: Paint = (x, y, w, h, c) => {
      ctx.fillStyle = c
      ctx.fillRect(x * dev - sx, y * dev + this.oy, w * dev, h * dev)
    }
    const words: TextItem[] = []

    // Books sliding onto the cart.
    if (this.arrivals.size && L.kind === 'hall') {
      const now = performance.now()
      let done = false
      for (const b of L.cart.books) {
        const t0 = this.arrivals.get(b.item.key)
        if (t0 === undefined) continue
        const p = Math.min(1, Math.max(0, (now - t0) / ARRIVAL_MS))
        const e = 1 - (1 - Math.floor(p * 6) / 6) ** 2
        const dx = Math.round((1 - e) * -24)
        const dy = Math.round((1 - e) * -8)
        drawFlatBook(paint, b, C, dx, dy)
        words.push(...flatTexts(b, false, 1, dx, dy))
        if (p >= 1) {
          this.arrivals.delete(b.item.key)
          done = true
        }
      }
      for (const k of this.arrivals.keys()) if (!L.cart.books.some((b) => b.item.key === k)) this.arrivals.delete(k)
      this.animating = this.arrivals.size > 0
      if (done) {
        this.sceneDirty = true
        this.queueFrame()
      }
    } else this.animating = false

    // Where a book (or dropped PDFs) would go in a room.
    const spot = this.drag?.spot ?? this.fileTarget?.spot
    if (spot && L.kind === 'room') {
      const x = Math.max(spot.plank.x0, spot.x - 1)
      paint(x, spot.plank.y - 62, 2, 62, C.accent)
      paint(x - 2, spot.plank.y - 62, 6, 2, C.accent)
      paint(x - 2, spot.plank.y - 2, 6, 2, C.accent)
    }

    // A book being dragged.
    const d = this.drag
    if (d) {
      const b: BookBox = { item: d.item, x: d.ax - d.gx, y: d.ay - d.gy, w: d.box.w, h: d.box.h }
      if (d.from === 'room') {
        drawSpine(paint, b, C)
        words.push(...spineTexts(b, C))
      } else {
        drawFlatBook(paint, b, C)
        words.push(...flatTexts(b, d.from === 'table'))
      }
    }
    // A keyboard focus ring: two pixels of accent with a pale edge, around the focused stack end or book.
    if (this.focusVisible && !d) {
      let f: Box | null = null
      if (L.kind === 'hall' && L.stacks[this.focusStack]) {
        const st = L.stacks[this.focusStack]
        f = { x: st.x - 3, y: st.y - 2, w: st.w + 6, h: st.h + 2 }
      } else if (L.kind !== 'hall') {
        const cur = this.host.store.current
        const b = cur ? (L.books as BookBox[]).find((k) => k.item.key === cur.key) : null
        if (b) f = L.kind === 'room' ? { x: b.x, y: b.y - LIFT, w: b.w, h: b.h } : b
      }
      if (f) {
        const ring = (o: number, c: string): void => {
          paint(f!.x - o, f!.y - o, f!.w + 2 * o, 1, c)
          paint(f!.x - o, f!.y + f!.h + o - 1, f!.w + 2 * o, 1, c)
          paint(f!.x - o, f!.y - o, 1, f!.h + 2 * o, c)
          paint(f!.x + f!.w + o - 1, f!.y - o, 1, f!.h + 2 * o, c)
        }
        ring(2, C.accent)
        ring(3, C.accent)
        ring(4, '#fff8e8')
      }
    }
    if (words.length) drawTexts(ctx, words, { dev, dpr: this.dpr, sx, oy: this.oy })
    if (this.raccoonOn)
      try {
        this.raccoon.draw(paint)
      } catch (err) {
        console.warn('The raccoon tripped:', err)
      }
  }

  /** Tell the raccoon something happened; it never gets to break the shelf. */
  private cue(e: RaccoonEvent): void {
    try {
      this.raccoon.react(e)
    } catch (err) {
      console.warn('The raccoon tripped:', err)
    }
  }

  // ---------- Library changes ----------
  private onSnapshot(): void {
    this.matchCache.clear()
    if (this.override?.saved) this.override = null
    this.invalidate('layout')
    this.card.refresh()
    const snap = this.host.store.snap
    if (!snap) return
    if (this.prevSnap) {
      const was = new Set(this.prevSnap.items.filter((i) => i.retracted).map((i) => i.key))
      if (snap.items.some((i) => i.retracted && !was.has(i.key))) this.cue('retracted')
    }
    if (!this.announcedUnpushed && snap.library.kind === 'main') {
      this.announcedUnpushed = true
      if (snap.projects.some((p) => (p.sign.ahead ?? 0) > 0)) this.cue('unpushed')
    }
    this.prevSnap = snap
    this.pendingAfter = true
  }

  /** After a layout from a new snapshot: the raccoon's cues and new books sliding onto the cart. */
  private afterLayout(): void {
    if (!this.pendingAfter) return
    this.pendingAfter = false
    const L = this.L!
    if (L.kind === 'room') {
      const shape = { id: String(L.spec.id), cases: L.cases.length, planks: L.planks.filter((p) => p.books.length).length }
      const was = this.prevRoomShape
      if (was && was.id === shape.id) {
        if (shape.cases > was.cases) this.cue('shelf-full')
        else if (shape.planks > was.planks) this.cue('new-plank')
      }
      this.prevRoomShape = shape
    }
    if (this.pendingArrivals.size) {
      if (L.kind === 'hall' && !reducedMotion() && this.visible) {
        const now = performance.now()
        for (const b of L.cart.books) if (this.pendingArrivals.has(b.item.key)) this.arrivals.set(b.item.key, now)
        if (this.arrivals.size) this.animating = true
      }
      this.pendingArrivals.clear()
    }
  }

  private onLibraryEvent(): void {
    const e = this.host.store.lastEvent
    if (!e) return
    if (e.type === 'added') {
      for (const k of e.keys) this.pendingArrivals.add(k)
      this.cue('arrivals')
    } else if (e.type === 'proposed') {
      for (const k of e.keys) this.pendingArrivals.add(k)
      this.cue('agent-proposal')
    } else if (e.type === 'duplicate') this.cue('duplicate')
  }

  // ---------- Search ----------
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
    if (empty && !this.wasEmptySearch) this.cue('search-empty')
    this.wasEmptySearch = empty
  }

  // ---------- Hit testing ----------
  private artAt(e: { clientX: number; clientY: number }): [number, number] {
    const r = this.cv.getBoundingClientRect()
    const sx = Math.round(this.scroller.scrollLeft * this.dpr)
    const x = Math.floor(((e.clientX - r.left) * this.dpr + sx) / this.dev)
    const y = Math.floor(((e.clientY - r.top) * this.dpr - this.oy) / this.dev)
    return [x, y]
  }

  private hitAt(e: { clientX: number; clientY: number }): Hit {
    const L = this.L
    if (!L) return null
    const [x, y] = this.artAt(e)
    if (this.raccoonOn && this.raccoon.hit(x, y)) return { kind: 'raccoon' }
    if (L.kind === 'hall') {
      for (const sg of L.signs) if (sg.target === 'cart' && contains(sg.box, x, y)) return { kind: 'cart' }
      for (let i = L.cart.books.length - 1; i >= 0; i--) if (contains(L.cart.books[i], x, y)) return { kind: 'cartBook', book: L.cart.books[i] }
      if (onCartAt(L, x, y)) return { kind: 'cart' }
      const s = stackAt(L, x, y)
      return s && x >= s.x - 3 && x < s.x + s.w + 3 ? { kind: 'stack', stack: s } : null
    }
    if (contains(L.door, x, y)) return { kind: 'door' }
    if (L.kind === 'room') {
      const b = bookAt(L, x, y, new Set(this.host.store.selection))
      if (b) return { kind: 'book', book: b }
      if (contains(L.plaque, x, y)) return { kind: 'plaque' }
      return null
    }
    const b = flatBookAt(L, x, y)
    if (b) return { kind: 'flat', book: b }
    const c = crateAt(L, x, y)
    return c ? { kind: 'crate', crate: c } : null
  }

  private hoverId(h: Hit): string | null {
    if (!h) return null
    if (h.kind === 'door') return 'door'
    if (h.kind === 'cart') return 'cart'
    if (h.kind === 'stack') return `s${h.stack.index}`
    if (h.kind === 'crate') return `c:${h.crate.spec.id}`
    return null
  }

  private setHover(id: string | null, book: BookBox | null): void {
    this.hoverBook = book
    if (id === this.hover) return
    this.hover = id
    this.invalidate('scene')
  }

  // ---------- Pointer ----------
  private onDown(e: PointerEvent): void {
    if (this.focusVisible) (this.focusVisible = false), this.queueFrame()
    if (e.button !== 0) return
    this.press = { hit: this.hitAt(e), x: e.clientX, y: e.clientY, id: e.pointerId }
  }

  private draggable(h: Hit): BookBox | null {
    if (!h) return null
    if (h.kind === 'cartBook' || h.kind === 'flat') return h.book
    if (h.kind === 'book' && this.L?.kind === 'room' && this.L.spec.id !== UNSHELVED) return h.book
    return null
  }

  private onMove(e: PointerEvent): void {
    const p = this.press
    const L = this.L
    if (!L) return
    if (p && !this.drag && Math.hypot(e.clientX - p.x, e.clientY - p.y) > DRAG_START) {
      const b = this.draggable(p.hit)
      if (b) {
        const [x0, y0] = this.artAt({ clientX: p.x, clientY: p.y })
        const lift = p.hit?.kind === 'book' && this.host.store.selection.includes(b.item.key) ? LIFT : 0
        const from = p.hit!.kind === 'book' ? 'room' : p.hit!.kind === 'flat' ? 'table' : 'cart'
        this.drag = { item: b.item, from, box: b, ax: x0, ay: y0, gx: x0 - b.x, gy: y0 - (b.y - lift), target: null, spot: null }
        try {
          this.cv.setPointerCapture(p.id)
        } catch {
          // synthetic pointer
        }
        this.cv.classList.add('dragging')
        this.hideTip()
        this.card.hide()
        this.sceneDirty = true
      }
    }
    const d = this.drag
    if (d) {
      const [x, y] = this.artAt(e)
      d.ax = x
      d.ay = y
      const was = d.target
      d.target = null
      d.spot = null
      if (L.kind === 'hall' && d.from === 'cart') {
        const s = stackAt(L, x, y)
        if (s?.spec.id && s.spec.id !== UNSHELVED) d.target = `s${s.index}`
      } else if (L.kind === 'room' && d.from === 'room') {
        d.spot = dropSpot(L, x, y - d.gy + d.box.h / 2)
        if (d.spot) d.target = 'spot'
      } else if (L.kind === 'triage') {
        const c = crateAt(L, x, y)
        if (c) d.target = `c:${c.spec.id}`
      }
      if (d.target !== was && (d.target !== 'spot' || was !== 'spot')) this.sceneDirty = true
      this.queueFrame()
      return
    }
    const h = this.hitAt(e)
    const book = h?.kind === 'book' || h?.kind === 'flat' || h?.kind === 'cartBook' ? h.book : null
    this.setHover(this.hoverId(h), book)
    this.cv.style.cursor = h && h.kind !== 'plaque' ? 'pointer' : ''
    this.showTip(h, e)
  }

  private onUp(e: PointerEvent): void {
    const p = this.press
    this.press = null
    if (this.drag) {
      const d = this.drag
      this.cancelDrag()
      void this.finishDrag(d)
      return
    }
    if (!p || Math.hypot(e.clientX - p.x, e.clientY - p.y) > DRAG_START) return
    const h = p.hit
    const store = this.host.store
    if (!h) {
      this.card.hide()
      store.select([])
      return
    }
    switch (h.kind) {
      case 'raccoon':
        return this.raccoon.click()
      case 'stack':
        return this.enter(h.stack)
      case 'cart':
        return this.go({ scene: 'triage' })
      case 'door':
        return this.go({ scene: 'hall' })
      case 'book':
      case 'flat':
      case 'cartBook': {
        const key = h.book.item.key
        if (this.card.key === key) {
          this.card.hide()
          return
        }
        store.select([key])
        this.openCard(h.book)
        return
      }
      case 'plaque':
        return
    }
  }

  private cancelDrag(): void {
    if (!this.drag) return
    this.drag = null
    this.cv.classList.remove('dragging')
    this.sceneDirty = true
    this.queueFrame()
  }

  private async finishDrag(d: Drag): Promise<void> {
    const L = this.L
    if (!L || !d.target) return
    if (L.kind === 'room' && d.spot && L.spec.id && L.spec.id !== UNSHELVED) {
      const keys = L.spec.items.map((i) => i.key)
      const next = moveKeys(keys, [d.item.key], d.spot.index)
      if (next.every((k, i) => k === keys[i])) return
      await this.saveOrder(L.spec.id, next)
      return
    }
    const id = d.target.startsWith('s') && L.kind === 'hall' ? L.stacks[Number(d.target.slice(1))]?.spec.id : d.target.startsWith('c:') ? d.target.slice(2) : null
    if (id) await this.file(d.item, id)
  }

  private async saveOrder(id: string, keys: string[]): Promise<void> {
    const o = { id, keys, saved: false }
    this.override = o
    this.invalidate('layout')
    try {
      await this.host.api.setOrder(id, keys)
      o.saved = true
    } catch (err) {
      if (this.override === o) this.override = null
      this.invalidate('layout')
      this.host.status(`Couldn't save the order: ${(err as Error).message}`)
    }
  }

  /** File a book into a collection (off the cart, if it was there). */
  private async file(item: Item, id: string): Promise<void> {
    const api = this.host.api
    const name = this.host.store.snap?.collections.find((c) => c.id === id)?.name ?? 'the collection'
    try {
      if (item.proposedBy) await api.acceptProposal([item.key])
      const patch: Partial<Item> = {}
      if (!item.collections.includes(id)) patch.collections = [...item.collections, id]
      if (item.inbox) patch.inbox = false
      if (Object.keys(patch).length) await api.updateItem(item.key, patch)
      this.host.status(`Filed “${item.title}” in ${name}.`)
      this.cue('shelved')
    } catch (err) {
      this.host.status(`Couldn't file it: ${(err as Error).message}`)
    }
  }

  private async removeFrom(item: Item, id: string): Promise<void> {
    const name = this.host.store.snap?.collections.find((c) => c.id === id)?.name ?? 'the collection'
    this.card.hide()
    try {
      await this.host.api.updateItem(item.key, { collections: item.collections.filter((c) => c !== id) })
      this.host.status(`Took “${item.title}” out of ${name}.`)
    } catch (err) {
      this.host.status(`Couldn't remove it: ${(err as Error).message}`)
    }
  }

  // ---------- The card ----------
  private openCard(b: BookBox): void {
    const L = this.L
    const id = L?.kind === 'room' ? L.spec.id : null
    const it = this.host.store.item(b.item.key) ?? b.item
    this.card.show(it, id && id !== UNSHELVED ? { remove: () => void this.removeFrom(it, id) } : {})
    this.hideTip()
    this.placeCard()
  }

  private bookBox(key: string): { box: BookBox; lift: number } | null {
    const L = this.L
    if (!L) return null
    if (L.kind === 'room') {
      const b = L.books.find((x) => x.item.key === key)
      return b ? { box: b, lift: this.host.store.selection.includes(key) ? LIFT : 0 } : null
    }
    const list = L.kind === 'hall' ? L.cart.books : L.books
    const b = list.find((x) => x.item.key === key)
    return b ? { box: b, lift: 0 } : null
  }

  private placeCard(): void {
    const key = this.card.key
    const f = key ? this.bookBox(key) : null
    if (!f) return this.card.hide()
    const k = this.dev / this.dpr
    const sx = this.scroller.scrollLeft
    const oy = this.oy / this.dpr
    const b = f.box
    this.card.place({ x: b.x * k - sx, y: (b.y - f.lift) * k + oy, w: b.w * k, h: b.h * k }, { w: this.cssW, h: this.cssH })
  }

  // ---------- Right-click ----------
  private onContextMenu(e: MouseEvent): void {
    const h = this.hitAt(e)
    if (h?.kind !== 'book' && h?.kind !== 'flat' && h?.kind !== 'cartBook') return
    e.preventDefault()
    const it = this.host.store.item(h.book.item.key) ?? h.book.item
    const host = this.host
    const api = host.api
    host.store.select([it.key])
    const L = this.L
    const id = L?.kind === 'room' && L.spec.id !== UNSHELVED ? L.spec.id : null
    const copy = async (t: string, msg: string): Promise<void> => {
      try {
        await navigator.clipboard.writeText(t)
        host.status(msg)
      } catch {
        host.status("Couldn't copy to the clipboard.")
      }
    }
    const items: MenuItem[] = [
      { label: 'Open', run: () => host.openReader(it.key), disabled: !it.pdf },
      { label: 'Peek', run: () => host.peek(it.key), disabled: !it.pdf },
      { label: 'Open in inspector', run: () => host.showInspector(it.key) },
      { label: 'Show in Finder', run: () => void api.reveal(it.key) },
      'sep',
      { label: it.read === 'read' ? 'Mark as unread' : 'Mark as read', run: () => void api.updateItem(it.key, { read: it.read === 'read' ? 'unread' : 'read' }) },
      { label: it.starred ? 'Unstar' : 'Star', run: () => void api.updateItem(it.key, { starred: !it.starred }) },
      'sep',
      { label: `Copy \\cite{${it.key}}`, run: () => void copy(`\\cite{${it.key}}`, `Copied \\cite{${it.key}}`) },
      { label: 'Copy BibTeX', run: () => void api.exportBibtex([it.key]).then((t) => copy(t, 'Copied BibTeX.')) }
    ]
    if (id) items.push('sep', { label: 'Remove from collection', danger: true, run: () => void this.removeFrom(it, id) })
    showMenu(e.clientX, e.clientY, items, null)
  }

  // ---------- PDFs dragged in from Finder ----------
  private fileTargetAt(e: DragEvent): FileTarget | null {
    const L = this.L
    if (!L) return null
    const [x, y] = this.artAt(e)
    if (L.kind === 'hall') {
      const s = stackAt(L, x, y)
      return s?.spec.id && s.spec.id !== UNSHELVED ? { id: s.spec.id, name: s.spec.name, hover: `s${s.index}`, spot: null } : null
    }
    if (L.kind === 'room') {
      const id = L.spec.id
      if (!id || id === UNSHELVED) return null
      return { id, name: L.spec.name, hover: null, spot: dropSpot(L, x, y) }
    }
    const c = crateAt(L, x, y)
    return c?.spec.id ? { id: c.spec.id, name: c.spec.name, hover: `c:${c.spec.id}`, spot: null } : null
  }

  private setFileTarget(t: FileTarget | null): void {
    const was = this.fileTarget
    const same = was?.id === t?.id && was?.hover === t?.hover && was?.spot?.index === t?.spot?.index && was?.spot?.plank === t?.spot?.plank
    if (same) return
    this.fileTarget = t
    if (was?.id !== t?.id) this.host.dropHint(t?.name ?? null)
    if (was?.hover !== t?.hover) this.sceneDirty = true
    this.queueFrame()
  }

  private onFileOver(e: DragEvent): void {
    if (!isFiles(e)) return
    const t = this.fileTargetAt(e)
    this.setFileTarget(t)
    if (!t) return // New arrivals: the window handles it
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer!.dropEffect = 'copy'
  }

  private onFileDrop(e: DragEvent): void {
    if (!isFiles(e)) return
    const t = this.fileTargetAt(e)
    this.setFileTarget(null)
    if (!t) return
    e.preventDefault()
    e.stopPropagation()
    const paths = [...(e.dataTransfer?.files ?? [])].map((f) => this.host.api.pathForFile(f)).filter(Boolean)
    if (paths.length) void this.addInto(paths, t)
  }

  private async addInto(paths: string[], t: FileTarget): Promise<void> {
    const host = this.host
    const store = host.store
    const L = this.L
    const room = L?.kind === 'room' && L.spec.id === t.id ? L : null
    const order = room ? room.spec.items.map((i) => i.key) : null
    const at = t.spot?.index ?? order?.length ?? 0
    const before = store.selection
    await host.addFiles(paths, t.id)
    if (!order || store.selection === before) return
    const fresh = store.selection.filter((k) => store.item(k)?.collections.includes(t.id))
    if (fresh.length) await this.saveOrder(t.id, moveKeys(order, fresh, at))
  }

  // ---------- Tooltip ----------
  private showTip(h: Hit, e: PointerEvent): void {
    const tip = this.tip
    if (!h || h.kind === 'raccoon' || ((h.kind === 'book' || h.kind === 'flat' || h.kind === 'cartBook') && this.card.key === h.book.item.key)) return this.hideTip()
    tip.replaceChildren()
    const line = (text: string, cls?: string): void => void (make('div', cls, tip).textContent = text)
    if (h.kind === 'book' || h.kind === 'flat' || h.kind === 'cartBook') {
      const it = h.book.item
      line(it.title, 'shelf-tip-title')
      const a = it.authors
      const names = a.slice(0, 3).map((p) => (p.given ? `${p.given} ${p.family}` : p.family)).join(', ')
      if (a.length) line(a.length > 3 ? `${names} et al.` : names)
      line([it.year ? String(it.year) : 'n.d.', it.journal ?? ''].filter(Boolean).join(' · '), 'shelf-tip-muted')
    } else if (h.kind === 'stack') {
      const s = h.stack.spec
      line(s.name, 'shelf-tip-title')
      line(`${plural(s.count, 'paper')}. ${s.id ? 'Click to go in; drop a PDF here to add it.' : 'A library of its own.'}`, 'shelf-tip-muted')
      if (s.project) {
        line(signText(s.project))
        line(s.project.root, 'shelf-tip-path')
      }
    } else if (h.kind === 'cart') {
      const n = this.L?.kind === 'hall' ? this.L.cart.count : 0
      line('New arrivals', 'shelf-tip-title')
      line(n ? `${n} waiting. Click to sort them, or drag one onto a stack.` : 'Empty. New papers wait here until you file them.', 'shelf-tip-muted')
    } else if (h.kind === 'crate') {
      line(h.crate.spec.name, 'shelf-tip-title')
      line(`${plural(h.crate.spec.items.length, 'paper')}. Drop a book here to file it.`, 'shelf-tip-muted')
    } else if (h.kind === 'door') {
      line('Back to the hall', 'shelf-tip-title')
      line('Esc', 'shelf-tip-muted')
    } else if (h.kind === 'plaque' && this.L?.kind === 'room') {
      const s = this.L.spec
      line(s.name, 'shelf-tip-title')
      if (s.project) {
        line(signText(s.project))
        line(s.project.root, 'shelf-tip-path')
      } else line(plural(s.items.length, 'paper'), 'shelf-tip-muted')
    } else return this.hideTip()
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

  // ---------- Scrolling sideways with a vertical wheel ----------
  private onWheel(e: WheelEvent): void {
    if (e.ctrlKey || e.metaKey) return
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      e.preventDefault()
      this.scroller.scrollLeft += e.deltaY
    }
  }

  // ---------- Keyboard ----------
  private onKey(e: KeyboardEvent): void {
    if (!this.visible || !this.L || e.metaKey || e.ctrlKey || e.altKey) return
    if (typing(e.target)) return
    const L = this.L
    const store = this.host.store
    if (e.key === 'Escape') {
      if (this.drag) return e.preventDefault(), this.cancelDrag()
      if (this.card.open) return e.preventDefault(), this.card.hide()
      if (L.kind !== 'hall') return e.preventDefault(), this.go({ scene: 'hall' })
      return
    }
    if (e.target instanceof HTMLElement && e.target.closest('.shelf-card, [role="menu"], [role="dialog"]')) return
    if (e.key === 'Enter') {
      if (L.kind === 'hall' && this.focusStack >= 0 && L.stacks[this.focusStack]) return e.preventDefault(), this.enter(L.stacks[this.focusStack])
      const cur = store.current
      if (cur?.pdf) e.preventDefault(), this.host.openReader(cur.key)
      return
    }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
    e.preventDefault()
    this.focusVisible = true
    this.queueFrame()
    const back = e.key === 'ArrowLeft' || e.key === 'ArrowUp'
    if (L.kind === 'hall') {
      const n = L.stacks.length
      if (!n) return
      this.focusStack = this.focusStack < 0 ? 0 : Math.max(0, Math.min(n - 1, this.focusStack + (back ? -1 : 1)))
      const s = L.stacks[this.focusStack]
      this.setHover(`s${s.index}`, null)
      this.scrollIntoView(s.x - 50, s.x + s.w + 50)
      return
    }
    const list: BookBox[] = L.books
    if (!list.length) return
    const cur = store.current
    let i = cur ? list.findIndex((b) => b.item.key === cur.key) : -1
    if (L.kind === 'room' && i >= 0 && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      const here = L.books[i]
      const cx = here.x + here.w / 2
      let best = Infinity
      let next = i
      for (const b of L.books) {
        const dy = e.key === 'ArrowUp' ? here.plank.y - b.plank.y : b.plank.y - here.plank.y
        if (dy <= 0) continue
        const score = dy + 3 * Math.abs(b.x + b.w / 2 - cx)
        if (score < best) (best = score), (next = b.index)
      }
      i = next
    } else i = i < 0 ? 0 : Math.max(0, Math.min(list.length - 1, i + (back ? -1 : 1)))
    const b = list[i]
    store.select([b.item.key])
    this.scrollIntoView(b.x - 30, b.x + b.w + 30)
    if (this.card.open) this.openCard(b)
  }

  private scrollIntoView(x0: number, x1: number): void {
    const k = this.dev / this.dpr
    const sl = this.scroller.scrollLeft
    if (x0 * k < sl) this.scroller.scrollLeft = x0 * k
    else if (x1 * k > sl + this.cssW) this.scroller.scrollLeft = x1 * k - this.cssW
  }

  // ---------- The raccoon ----------
  private raccoonHost(): RaccoonHost {
    return {
      geometry: () => this.geometry(),
      palette: () => palette(),
      requestRedraw: () => this.queueFrame(),
      avoid: () => {
        const b = this.hoverBook
        return b ? { x: b.x, y: b.y - LIFT, w: b.w, h: b.h + LIFT } : null
      }
    }
  }

  private geometry(): StageGeometry {
    if (this.geo) return this.geo
    const L = this.L
    if (!L) return { scene: 'hall', width: 1, height: 1, floorY: 0, planks: [], bookcaseTops: [], cart: null, signs: [], door: null, bookNear: () => null }
    const nearest = (list: BookBox[], x: number, y: number): ReturnType<StageGeometry['bookNear']> => {
      let best: BookBox | null = null
      let score = Infinity
      for (const b of list) {
        const s = Math.abs(b.x + b.w / 2 - x) * 2 + Math.abs(b.y + b.h - y)
        if (s < score) (score = s), (best = b)
      }
      return best ? { x: best.x, y: best.y, w: best.w, h: best.h, item: best.item } : null
    }
    if (L.kind === 'hall') {
      const k = L.cart
      this.geo = {
        scene: 'hall',
        width: L.W,
        height: L.H,
        floorY: L.floorY,
        planks: [],
        bookcaseTops: L.stacks.map((s) => ({ x0: s.x - 3, x1: s.x + s.w + 3, y: s.y })),
        cart: { ...k.body },
        signs: L.stacks.filter((s) => s.spec.project).map((s) => ({ ...s.card, unpushed: (s.spec.project!.sign.ahead ?? 0) > 0 })),
        door: null,
        rug: { x0: L.rug.x, x1: L.rug.x + L.rug.w },
        bookNear: (x, y) => nearest(k.books, x, y)
      }
    } else if (L.kind === 'room') {
      this.geo = {
        scene: 'room',
        width: L.W,
        height: L.H,
        floorY: L.floorY,
        planks: L.planks.map((p) => ({ x0: p.x0, x1: p.x1, y: p.y })),
        bookcaseTops: L.cases.map((c) => ({ x0: c.x - 3, x1: c.x + c.w + 3, y: c.y })),
        cart: null,
        signs: L.spec.project ? [{ ...L.plaque, unpushed: (L.spec.project.sign.ahead ?? 0) > 0 }] : [],
        door: { ...L.door },
        rug: { x0: L.rug.x, x1: L.rug.x + L.rug.w },
        lamp: { ...L.lamp },
        bookNear: (x, y) => {
          let plank: Room['planks'][number] | null = null
          let best = Infinity
          for (const p of L.planks) {
            if (!p.books.length) continue
            const dx = x < p.x0 ? p.x0 - x : x >= p.x1 ? x - p.x1 + 1 : 0
            const s = Math.abs(p.y - y) + dx * 2
            if (s < best) (best = s), (plank = p)
          }
          return plank ? nearest(plank.books, x, plank.y) : null
        }
      }
    } else {
      this.geo = {
        scene: 'triage',
        width: L.W,
        height: L.H,
        floorY: L.floorY,
        planks: [{ x0: L.surface.x0, x1: L.surface.x1, y: L.surface.y }],
        bookcaseTops: L.crates.filter((c) => c.top).map((c) => ({ x0: c.x, x1: c.x + c.w, y: c.y })),
        cart: null,
        signs: [],
        door: { ...L.door },
        rug: { x0: L.rug.x, x1: L.rug.x + L.rug.w },
        lamp: { ...L.lamp },
        table: { ...L.table },
        crates: L.crates.map((c) => ({ x: c.x, y: c.y, w: c.w, h: c.h })),
        bookNear: (x, y) => nearest(L.books, x, y)
      }
    }
    return this.geo
  }

  private updateTimer(): void {
    const run = this.visible && this.raccoonOn && !document.hidden && !reducedMotion()
    if (run && !this.timer) {
      this.timer = window.setInterval(() => {
        if (!this.L) return
        if (this.raccoon.night !== this.night) {
          this.night = this.raccoon.night
          this.invalidate('scene')
        }
        if (this.raccoon.tick(performance.now())) this.queueFrame()
      }, 125)
    } else if (!run && this.timer) {
      clearInterval(this.timer)
      this.timer = 0
    }
    if (!run && this.visible && this.raccoonOn && this.L) this.raccoon.tick(performance.now())
    this.queueFrame()
  }
}

const view = new ShelfView()
// For scripted checks in the browser preview only.
if (import.meta.env.DEV) (window as unknown as { __shelf?: ShelfView }).__shelf = view

export const shelf: Mountable = {
  mount: (el, host) => view.mount(el, host),
  setVisible: (on) => view.setVisible(on)
}
