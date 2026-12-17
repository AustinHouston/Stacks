// The reader: an item's PDF in the middle column, as calm as macOS Preview. A thin bar (back to the
// library, sidebar, title, page field, zoom, view options, markup), an optional sidebar, and the pages.
import './reader.css'
import type { AppHost, Mountable } from '../contracts'
import { authorShort, type Item } from '../../../shared/types'
import { onTheme, theme } from '../theme'
import { cleanText, rangeText } from './copy'
import { clamp, esc, h, isMod, typing } from './dom'
import { icon } from './icons'
import { COLOR_NAMES, Marks, TEXT_TOOLS, type Tool } from './marks'
import { PageView } from './pages'
import { loadDocument, useDocument } from './pdf'
import { Sidebar, type Tab } from './sidebar'

const TOOL_INFO: { id: Tool; label: string; hint: string }[] = [
  { id: 'highlight', label: 'Highlight', hint: 'Select text to highlight it.' },
  { id: 'underline', label: 'Underline', hint: 'Select text to underline it.' },
  { id: 'strike', label: 'Strike through', hint: 'Select text to strike it through.' },
  { id: 'note', label: 'Note', hint: 'Click the page where the note should go.' },
  { id: 'box', label: 'Box', hint: 'Drag a box around a figure or a passage.' }
]

class Reader implements Mountable {
  private host!: AppHost
  private root!: HTMLElement
  private view!: PageView
  private marks!: Marks
  private side!: Sidebar
  private scroller!: HTMLElement
  private key: string | null = null
  private gen = 0
  private visible = false
  private saveTimer = 0
  private saved: { key: string; page: number; stamped?: boolean } | null = null
  private sideOpen = localStorage.getItem('stacks.reader.sidebar') !== '0'
  private markupOpen = false
  // Dark pages invert the canvas, which also flips colour maps and micrographs, so they are off
  // until the user turns them on (and then remembered).
  private invert = localStorage.getItem('stacks.reader.invert') === '1'
  private els!: Record<'title' | 'meta' | 'page' | 'pages' | 'zoom' | 'markup' | 'markupBtn' | 'sideBtn' | 'invertBtn' | 'viewBtn' | 'empty' | 'main', HTMLElement>

  mount(el: HTMLElement, host: AppHost): void {
    this.host = host
    this.root = h('div', { class: 'rd' })
    this.root.innerHTML = `
      <header class="rd-bar">
        <button class="rd-btn rd-back" data-act="library" title="Back to the library (Esc)" aria-keyshortcuts="Escape">${icon('chevronLeft')}<span>Library</span></button>
        <button class="rd-btn" data-act="sidebar" title="Sidebar (⌥⌘1)" aria-label="Show sidebar" aria-pressed="false">${icon('sidebar')}</button>
        <div class="rd-title"><span class="rd-title-t"></span><span class="rd-title-m"></span></div>
        <div class="rd-pagefield" title="Go to page">
          <input type="text" inputmode="numeric" aria-label="Page" value="1"><span class="rd-pagecount">/ 1</span>
        </div>
        <div class="rd-zoom" role="group" aria-label="Zoom">
          <button class="rd-btn" data-act="zoom-out" title="Zoom out (⌘−)" aria-label="Zoom out">${icon('minus')}</button>
          <span class="rd-zoom-v" aria-live="off">100%</span>
          <button class="rd-btn" data-act="zoom-in" title="Zoom in (⌘+)" aria-label="Zoom in">${icon('plus')}</button>
        </div>
        <button class="rd-btn" data-act="view" title="View options" aria-label="View options" aria-haspopup="menu">${icon('page')}${icon('chevronDown')}</button>
        <button class="rd-btn" data-act="invert" title="Dark pages" aria-label="Dark pages" aria-pressed="false" hidden>${icon('invert')}</button>
        <button class="rd-btn" data-act="markup" title="Markup (⇧⌘A)" aria-label="Markup" aria-pressed="false">${icon('pen')}</button>
      </header>
      <div class="rd-markup" role="toolbar" aria-label="Markup" hidden></div>
      <div class="rd-main">
        <div class="rd-scroll" tabindex="-1" aria-label="PDF pages"></div>
      </div>
      <div class="rd-empty" hidden></div>`
    el.replaceChildren(this.root)
    const q = <T extends HTMLElement>(s: string): T => this.root.querySelector(s) as T
    this.els = {
      title: q('.rd-title-t'),
      meta: q('.rd-title-m'),
      page: q('.rd-pagefield input'),
      pages: q('.rd-pagecount'),
      zoom: q('.rd-zoom-v'),
      markup: q('.rd-markup'),
      markupBtn: q('[data-act="markup"]'),
      sideBtn: q('[data-act="sidebar"]'),
      invertBtn: q('[data-act="invert"]'),
      viewBtn: q('[data-act="view"]'),
      empty: q('.rd-empty'),
      main: q('.rd-main')
    }
    this.scroller = q('.rd-scroll')
    this.view = new PageView(this.scroller, { textLayer: true, zoomable: true })
    // Papers open fitted (width, or page if that was chosen last); a custom zoom lasts while the paper is open.
    this.view.fit = localStorage.getItem('stacks.reader.fit') === 'page' ? 'page' : 'width'
    this.view.spread = localStorage.getItem('stacks.reader.spread') === '2' ? 2 : 1
    this.marks = new Marks(this.view, host, () => (this.key ? host.store.item(this.key) : undefined))
    this.side = new Sidebar(this.view, this.marks)
    this.els.main.prepend(this.side.el)

    this.view.onPageChange = (p) => this.pageChanged(p)
    this.view.onScale = () => this.scaleChanged()
    this.view.onTextLayer = (p) => this.side.onTextLayer(p)
    this.marks.onChange = () => this.side.refreshMarks()
    this.marks.onTool = () => this.renderMarkup()

    this.root.querySelector('.rd-bar')!.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act
      if (act) this.act(act)
    })
    const pageInput = this.els.page as HTMLInputElement
    pageInput.addEventListener('focus', () => pageInput.select())
    pageInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const n = parseInt(pageInput.value, 10)
        if (n) this.view.goTo(clamp(n, 1, this.view.pageCount))
        this.scroller.focus({ preventScroll: true })
      } else if (e.key === 'Escape') {
        e.stopPropagation()
        pageInput.value = String(this.view.currentPage)
        this.scroller.focus({ preventScroll: true })
      }
    })
    pageInput.addEventListener('blur', () => (pageInput.value = String(this.view.currentPage)))

    this.renderMarkup()
    this.applySidebar()
    this.applyInvert()
    onTheme(() => this.applyInvert())
    host.store.on('snapshot', () => this.renderTitle())
    window.addEventListener('keydown', (e) => this.onKey(e), true)
    installCleanCopy()
  }

  setVisible(on: boolean): void {
    this.visible = on
    if (!on) {
      this.saveNow()
      this.marks.closePopover()
    } else if (this.key) {
      this.view.schedule()
      requestAnimationFrame(() => this.scroller.focus({ preventScroll: true }))
    }
  }

  /** Open an item's PDF: at `page` (1-based) if given, else where reading stopped last time. */
  async open(key: string, page?: number): Promise<void> {
    if (this.key === key && this.view.doc) {
      if (page) this.view.goTo(clamp(Math.round(page), 1, this.view.pageCount))
      this.scroller.focus({ preventScroll: true })
      return
    }
    this.close()
    const gen = ++this.gen
    this.key = key
    this.visible = true
    this.renderTitle()
    this.root.classList.add('loading')
    this.els.empty.hidden = true
    this.els.main.hidden = false
    this.root.classList.remove('rd-nopdf')
    useDocument('reader', key)
    const item = this.host.store.item(key)
    let doc = null
    let error = ''
    try {
      doc = await loadDocument(this.host.api, key)
    } catch (e) {
      error = (e as Error).message || String(e)
    }
    if (gen !== this.gen) return
    this.root.classList.remove('loading')
    if (!doc) return this.showEmpty(item, error)
    this.els.pages.textContent = `/ ${doc.numPages}`
    const start = clamp(Math.round(page || item?.lastPage || 1), 1, doc.numPages)
    if (this.view.fit === 'none') this.view.fit = localStorage.getItem('stacks.reader.fit') === 'page' ? 'page' : 'width'
    await this.view.setDocument(doc, start)
    if (gen !== this.gen) return
    this.saved = { key, page: start }
    this.scheduleSave() // marks it opened and, if unread, as being read
    void this.side.setDocument(doc)
    await this.marks.load(key)
    if (gen === this.gen) this.scroller.focus({ preventScroll: true })
  }

  close(): void {
    if (!this.key) return
    this.saveNow()
    this.gen++
    void this.marks.flush()
    this.marks.unload()
    if (this.marks.tool) this.marks.setTool(null)
    this.side.clearSearchMarks()
    void this.side.setDocument(null)
    this.view.clear()
    useDocument('reader', null)
    this.key = null
    this.saved = null
  }

  // ---------- Bar ----------

  private renderTitle(): void {
    const item = this.key ? this.host.store.item(this.key) : undefined
    this.els.title.textContent = item?.title ?? ''
    const meta = item ? [authorShort(item.authors), item.year].filter(Boolean).join(' ') : ''
    this.els.meta.textContent = meta ? ` · ${meta}` : ''
    this.root.querySelector('.rd-title')!.setAttribute('title', item ? `${item.title}${meta ? ` · ${meta}` : ''}` : '')
  }

  private act(act: string): void {
    switch (act) {
      case 'sidebar':
        this.sideOpen = !this.sideOpen
        return this.applySidebar()
      case 'zoom-in':
        return this.view.zoomBy(1.1)
      case 'zoom-out':
        return this.view.zoomBy(0.9)
      case 'view':
        return this.viewMenu()
      case 'invert':
        this.invert = !this.invert
        localStorage.setItem('stacks.reader.invert', this.invert ? '1' : '0')
        return this.applyInvert()
      case 'markup':
        return this.toggleMarkup()
      case 'library':
        return this.leave()
    }
  }

  /** Close and go back to the list (the shell does the same on Esc). */
  private leave(): void {
    this.host.closeReader()
  }

  private applySidebar(): void {
    localStorage.setItem('stacks.reader.sidebar', this.sideOpen ? '1' : '0')
    this.side.el.hidden = !this.sideOpen
    this.els.sideBtn.setAttribute('aria-pressed', String(this.sideOpen))
    this.els.sideBtn.setAttribute('aria-label', this.sideOpen ? 'Hide sidebar' : 'Show sidebar')
  }

  private applyInvert(): void {
    const dark = theme().dark
    this.els.invertBtn.hidden = !dark
    this.els.invertBtn.setAttribute('aria-pressed', String(this.invert))
    this.els.invertBtn.title = this.invert ? 'Dark pages: on' : 'Dark pages: off'
    this.root.classList.toggle('rd-invert', dark && this.invert)
  }

  private scaleChanged(): void {
    this.els.zoom.textContent = `${Math.round(this.view.zoom * 100)}%`
    if (this.view.fit !== 'none') localStorage.setItem('stacks.reader.fit', this.view.fit)
  }

  private viewMenu(): void {
    const v = this.view
    const items: ([string, string, boolean, string?] | null)[] = [
      ['fit-width', 'Fit width', v.fit === 'width', '⌘0'],
      ['fit-page', 'Fit page', v.fit === 'page'],
      ['actual', 'Actual size', v.fit === 'none' && Math.abs(v.zoom - 1) < 0.005],
      null,
      ['single', 'Single page', v.spread === 1],
      ['two', 'Two pages', v.spread === 2]
    ]
    menu(this.els.viewBtn, items, (id) => {
      if (id === 'fit-width') v.setFit('width')
      else if (id === 'fit-page') v.setFit('page')
      else if (id === 'actual') v.zoomTo(96 / 72)
      else if (id === 'single' || id === 'two') {
        v.setSpread(id === 'two' ? 2 : 1)
        localStorage.setItem('stacks.reader.spread', String(v.spread))
      }
    })
  }

  // ---------- Markup bar ----------

  private toggleMarkup(on = !this.markupOpen): void {
    this.markupOpen = on
    this.els.markup.hidden = !on
    this.els.markupBtn.setAttribute('aria-pressed', String(on))
    // Showing the bar picks up the highlighter: that's what it's wanted for nine times in ten.
    if (on && !this.marks.tool) this.marks.setTool('highlight')
    if (!on && this.marks.tool) this.marks.setTool(null)
    this.renderMarkup()
  }

  private renderMarkup(): void {
    if (!this.els) return
    const m = this.marks
    const tool = m.tool
    const hint = TOOL_INFO.find((t) => t.id === tool)?.hint ?? 'Choose a tool, or select text and pick Highlight.'
    const btn = (t: (typeof TOOL_INFO)[number]): string =>
      `<button class="rd-btn" data-tool="${t.id}" aria-pressed="${tool === t.id}" title="${t.label}" aria-label="${t.label}">${icon(t.id)}</button>`
    this.els.markup.innerHTML = `
      <div class="rd-tools">${TOOL_INFO.filter((t) => TEXT_TOOLS.includes(t.id)).map(btn).join('')}<span class="rd-tools-sep"></span>${TOOL_INFO.filter((t) => !TEXT_TOOLS.includes(t.id)).map(btn).join('')}</div>
      <div class="rd-swatches" role="radiogroup" aria-label="Colour">
        ${COLOR_NAMES.map((n, i) => `<button role="radio" class="rd-swatch" data-color="${i}" aria-checked="${m.color === i}" title="${n}" aria-label="${n}" style="--c: var(--hl${i})"></button>`).join('')}
      </div>
      <span class="rd-markup-hint">${esc(hint)}</span>
      <span class="rd-grow"></span>
      <button class="rd-textbtn" data-done>Done</button>`
    this.els.markup.onclick = (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button')
      if (!b) return
      if (b.dataset.tool) m.setTool(b.dataset.tool as Tool)
      else if (b.dataset.color) m.setColor(Number(b.dataset.color))
      else if ('done' in b.dataset) this.toggleMarkup(false)
    }
  }

  // ---------- Progress ----------

  private pageChanged(p: number): void {
    const input = this.els.page as HTMLInputElement
    if (document.activeElement !== input) input.value = String(p)
    this.side.setPage(p)
    this.scheduleSave()
  }

  private scheduleSave(): void {
    clearTimeout(this.saveTimer)
    this.saveTimer = window.setTimeout(() => this.saveNow(), 900)
  }

  /** Remember where reading stopped, that the item was opened, and that it is being read. */
  private saveNow(): void {
    clearTimeout(this.saveTimer)
    const key = this.key
    if (!key || !this.view.doc) return
    const item = this.host.store.item(key)
    if (!item) return
    const page = this.view.currentPage
    const patch: Partial<Item> = {}
    if (item.lastPage !== page) patch.lastPage = page
    if (!item.opened) patch.opened = true
    if (item.read === 'unread') patch.read = 'reading'
    if (this.saved?.key === key && !this.saved.stamped) {
      patch.lastOpened = new Date().toISOString() // once per opening: "Recently read" sorts by it
      this.saved.stamped = true
    }
    if (!Object.keys(patch).length) return
    this.host.api.updateItem(key, { ...patch, lastPage: page, opened: true, read: item.read === 'unread' ? 'reading' : item.read }).catch(() => undefined)
  }

  // ---------- Empty state ----------

  private showEmpty(item: Item | undefined, error: string): void {
    this.els.main.hidden = true
    this.root.classList.add('rd-nopdf') // nothing to page through, zoom or mark
    this.els.pages.textContent = '/ 0'
    const links: string[] = []
    if (item?.doi) links.push(`<a href="https://doi.org/${encodeURI(item.doi)}" target="_blank" rel="noopener">doi.org/${esc(item.doi)}</a>`)
    if (item?.arxiv) links.push(`<a href="https://arxiv.org/abs/${encodeURI(item.arxiv)}" target="_blank" rel="noopener">arXiv ${esc(item.arxiv)}</a>`)
    if (!links.length && item?.url) links.push(`<a href="${esc(item.url)}" target="_blank" rel="noopener">${esc(item.url.replace(/^https?:\/\//, ''))}</a>`)
    this.els.empty.innerHTML = error
      ? `<div class="rd-empty-art">${icon('page')}</div><h2>This PDF won't open</h2><p>${esc(error)}</p>`
      : `<div class="rd-empty-art">${icon('page')}</div>
         <h2>No PDF for this paper</h2>
         <p>Stacks has its details but not the file.${links.length ? ' The publisher’s page may have it:' : ''}</p>
         ${links.length ? `<p class="rd-empty-links">${links.join('<span aria-hidden="true"> · </span>')}</p>` : ''}`
    this.els.empty.hidden = false
  }

  // ---------- Keys ----------

  private onKey(e: KeyboardEvent): void {
    if (!this.visible || !this.key || this.host.store.view !== 'reader') return
    const mod = isMod(e)
    const stop = (): void => {
      e.preventDefault()
      e.stopPropagation()
    }
    const k = e.key.toLowerCase()
    if (mod && e.shiftKey && k === 'a') return stop(), this.toggleMarkup()
    if (mod && e.altKey && /^Digit[1-4]$/.test(e.code)) {
      stop()
      const n = Number(e.code.slice(5))
      if (n === 1) {
        this.sideOpen = !this.sideOpen
        return this.applySidebar()
      }
      this.sideOpen = true
      this.applySidebar()
      return this.side.show((['thumbs', 'toc', 'marks'] as Tab[])[n - 2])
    }
    if (mod && !e.altKey && (k === '=' || k === '+' || e.code === 'Equal' || e.code === 'NumpadAdd')) return stop(), this.view.zoomBy(1.1)
    if (mod && !e.altKey && (k === '-' || e.code === 'Minus' || e.code === 'NumpadSubtract')) return stop(), this.view.zoomBy(0.9)
    if (mod && !e.altKey && (k === '0' || e.code === 'Digit0' || e.code === 'Numpad0')) return stop(), this.view.setFit('width')
    if (mod && k === 'f') {
      stop()
      this.sideOpen = true
      this.applySidebar()
      return this.side.focusSearch()
    }
    if (mod && k === 'g') return stop(), this.side.step(e.shiftKey ? -1 : 1)
    if (typing(e.target)) {
      if (e.key === 'Escape' && (e.target as HTMLElement).closest('.rd-pop')) return stop(), this.marks.closePopover()
      return
    }
    if (mod && !e.shiftKey && k === 'z') {
      if (this.marks.undo()) stop()
      return
    }
    if ((e.key === 'Backspace' || e.key === 'Delete') && this.marks.popoverId) return stop(), this.marks.remove(this.marks.popoverId)
    if (e.key === 'Escape') {
      // Esc steps back one thing at a time; the last one (handled by the shell) closes the reader.
      if (this.marks.popoverOpen) return stop(), this.marks.closePopover()
      if (this.marks.tool) return stop(), this.marks.setTool(null)
      if (this.markupOpen) return stop(), this.toggleMarkup(false)
      this.close()
      return
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      // With the page fitted, left and right turn pages, as in Preview.
      if (this.view.fit === 'none' && this.scroller.scrollWidth > this.scroller.clientWidth) return
      stop()
      const step = this.view.spread
      this.view.goTo(this.view.currentPage + (e.key === 'ArrowRight' ? step : -step))
    }
  }
}

/** ⌘C in any PDF view (reader or peek) copies clean text: no line-end hyphens, joined lines, real letters. */
let copyInstalled = false
function installCleanCopy(): void {
  if (copyInstalled) return
  copyInstalled = true
  document.addEventListener('copy', (e) => {
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed || !sel.rangeCount) return
    const node = sel.getRangeAt(0).commonAncestorContainer
    const el = node instanceof Element ? node : node.parentElement
    if (!el?.closest('.rd-pages')) return
    e.preventDefault()
    e.clipboardData?.setData('text/plain', cleanText(rangeText(sel.getRangeAt(0))))
  })
}

/** A small popup menu under a button. */
function menu(anchor: HTMLElement, items: ([string, string, boolean, string?] | null)[], pick: (id: string) => void): void {
  document.querySelector('.rd-menu')?.remove()
  const m = h('div', { class: 'rd-menu', role: 'menu' })
  m.innerHTML = items
    .map((it) =>
      it
        ? `<button role="menuitemcheckbox" aria-checked="${it[2]}" data-id="${it[0]}"><span class="rd-menu-check">${it[2] ? icon('check') : ''}</span>${esc(it[1])}${it[3] ? `<kbd>${it[3]}</kbd>` : ''}</button>`
        : '<hr>'
    )
    .join('')
  document.body.appendChild(m)
  const r = anchor.getBoundingClientRect()
  m.style.top = `${r.bottom + 4}px`
  m.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - m.offsetWidth - 8))}px`
  const close = (): void => {
    m.remove()
    document.removeEventListener('pointerdown', outside, true)
    document.removeEventListener('keydown', key, true)
  }
  const outside = (e: Event): void => {
    if (!m.contains(e.target as Node)) close()
  }
  const key = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
      anchor.focus()
    }
  }
  m.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-id]')
    if (!b) return
    close()
    pick(b.dataset.id!)
  })
  setTimeout(() => {
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', key, true)
  })
  ;(m.querySelector('button') as HTMLElement | null)?.focus()
}

export const reader = new Reader()
