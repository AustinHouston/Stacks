// Marking up: highlights, underlines, strike-throughs, margin notes and boxes, kept in the item's
// sidecar (highlights.json) through api.getHighlights/setHighlights and never written into the PDF.
// Rects are fractions of the page, so marks sit right at every zoom.
//
// - A text tool (highlight, underline, strike) is a sticky mode: while it's on, every selection
//   becomes a mark in the last colour used.
// - With no tool on, a selection gets a small bubble: Highlight, or Copy as quote.
// - Click a mark for its popover: colour, kind, note, Copy as quote, Delete; for an agent's
//   proposed mark, Keep or Dismiss.
// - A selection that becomes a mark or a quote snaps to whole words (hold ⌥ to keep it exact); a plain
//   selection for ⌘C stays character-exact, as in Preview.
import type { AppHost } from '../contracts'
import type { Highlight, Item, Rect } from '../../../shared/types'
import { cleanText, quote, rangeText, snapRangeToWords } from './copy'
import { clamp, esc, h } from './dom'
import { icon } from './icons'
import type { PageView } from './pages'

export type Tool = 'highlight' | 'underline' | 'strike' | 'note' | 'box'
export const TEXT_TOOLS: Tool[] = ['highlight', 'underline', 'strike']
export const COLOR_NAMES = ['Yellow', 'Green', 'Blue', 'Pink', 'Purple']
const KIND_LABEL: Record<Highlight['kind'], string> = { highlight: 'Highlight', underline: 'Underline', strike: 'Strike-through', note: 'Note', box: 'Box' }

const newId = (): string => `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

export class Marks {
  list: Highlight[] = []
  key: string | null = null
  tool: Tool | null = null
  color = clamp(Number(localStorage.getItem('stacks.reader.color') ?? 0) || 0, 0, 4)
  /** The marks changed (the sidebar's list redraws). */
  onChange: (() => void) | null = null
  /** The tool or colour changed (the markup bar redraws). */
  onTool: (() => void) | null = null
  private saving: Promise<void> = Promise.resolve()
  private undoStack: Highlight[][] = []
  private pop: { el: HTMLElement; id: string } | null = null
  private bubble: HTMLElement | null = null
  /** ⌥ was held when the last selection was made: marks keep it character-exact instead of snapping to words. */
  private exact = false

  constructor(private view: PageView, private host: AppHost, private item: () => Item | undefined) {
    view.scroller.style.setProperty('--hl-cur', `var(--hl${this.color})`)
    const pages = view.pagesEl
    pages.addEventListener('mouseup', (e) => {
      if (e.button !== 0) return
      setTimeout(() => this.afterSelect(e), 0)
    })
    pages.addEventListener('click', (e) => this.onClick(e))
    pages.addEventListener('pointerdown', (e) => this.onPointerDown(e))
    pages.addEventListener('mousemove', (e) => this.onHover(e))
    // Close a popover or bubble when clicking elsewhere.
    document.addEventListener('pointerdown', (e) => {
      const t = e.target as HTMLElement
      if (this.pop && !this.pop.el.contains(t) && !t.closest('[data-mark]')) this.closePopover()
      if (this.bubble && !this.bubble.contains(t)) this.hideBubble()
    })
  }

  // ---------- Loading and saving ----------

  async load(key: string): Promise<void> {
    this.key = key
    this.closePopover()
    this.hideBubble()
    this.undoStack = []
    this.list = []
    try {
      const got = await this.host.api.getHighlights(key)
      if (this.key !== key) return
      this.list = got
    } catch (e) {
      this.host.status(`Couldn't read the highlights: ${(e as Error).message}`)
    }
    this.renderAll()
    this.onChange?.()
  }

  unload(): void {
    this.closePopover()
    this.hideBubble()
    this.key = null
    this.list = []
  }

  /** Every change goes through here: remember the old state for ⌘Z, redraw, save. */
  private commit(change: () => void, pages: number[]): void {
    this.undoStack.push(structuredClone(this.list))
    if (this.undoStack.length > 50) this.undoStack.shift()
    change()
    for (const p of new Set(pages)) this.renderPage(p)
    this.onChange?.()
    this.save()
  }

  private save(): void {
    const key = this.key
    if (!key) return
    const snapshot = structuredClone(this.list)
    this.saving = this.saving
      .then(() => this.host.api.setHighlights(key, snapshot))
      .catch((e) => this.host.status(`Couldn't save the highlights: ${(e as Error).message}`))
  }

  /** Wait for pending saves (before the reader closes). */
  flush(): Promise<void> {
    return this.saving
  }

  undo(): boolean {
    const prev = this.undoStack.pop()
    if (!prev) return false
    this.closePopover()
    this.list = prev
    this.renderAll()
    this.onChange?.()
    this.save()
    this.host.status('Undone.')
    return true
  }

  // ---------- Tools ----------

  setTool(t: Tool | null): void {
    this.tool = this.tool === t ? null : t
    this.hideBubble()
    const root = this.view.scroller
    for (const name of ['highlight', 'underline', 'strike', 'note', 'box']) root.classList.toggle(`rd-tool-${name}`, this.tool === name)
    // Turning a text tool on with text already selected marks it straight away, as in Preview.
    if (this.tool && TEXT_TOOLS.includes(this.tool)) this.markSelection(this.tool)
    this.onTool?.()
  }

  setColor(c: number): void {
    this.color = clamp(c, 0, 4)
    localStorage.setItem('stacks.reader.color', String(this.color))
    this.view.scroller.style.setProperty('--hl-cur', `var(--hl${this.color})`)
    this.onTool?.()
  }

  // ---------- Drawing ----------

  renderAll(): void {
    for (let p = 1; p <= this.view.pageCount; p++) this.renderPage(p)
  }

  renderPage(page: number): void {
    const layer = this.view.layer(page, 'marks')
    if (!layer) return
    const keepPop = this.pop && layer.contains(this.pop.el) ? this.pop.el : null
    const keepBubble = this.bubble && layer.contains(this.bubble) ? this.bubble : null
    layer.replaceChildren()
    for (const m of this.list) {
      if (m.page !== page) continue
      const cls = `rd-mk rd-mk-${m.kind}${m.proposed ? ' proposed' : ''}`
      const style = `--c: var(--hl${m.color})`
      if (m.kind === 'note') {
        const r = m.rects[0] ?? { x: 0.05, y: 0.05, w: 0, h: 0 }
        const pin = h('button', { class: cls, 'data-mark': m.id, title: m.note ? m.note.slice(0, 200) : 'Note', 'aria-label': 'Note', style: `${style}; left: ${r.x * 100}%; top: ${r.y * 100}%` }, icon('note'))
        layer.appendChild(pin)
        continue
      }
      if (m.kind === 'box') {
        const r = m.rects[0]
        if (!r) continue
        layer.appendChild(h('div', { class: cls, 'data-mark': m.id, title: m.note ?? (m.by ? `Box by ${m.by}` : 'Box'), style: `${style}; ${pos(r)}` }))
        continue
      }
      for (const r of m.rects) layer.appendChild(h('div', { class: cls, 'data-mark-rect': m.id, style: `${style}; ${pos(r)}` }))
      if (m.note) {
        // A small tab at the end of the first line says this highlight has a note.
        const r = m.rects[0]
        layer.appendChild(h('button', { class: 'rd-mk-notetab', 'data-mark': m.id, title: m.note.slice(0, 200), 'aria-label': 'Note', style: `${style}; left: ${(r.x + r.w) * 100}%; top: ${r.y * 100}%` }))
      }
    }
    if (keepPop) layer.appendChild(keepPop)
    if (keepBubble) layer.appendChild(keepBubble)
  }

  /** Scroll to a mark and pulse it. */
  reveal(id: string, open = false): void {
    const m = this.list.find((x) => x.id === id)
    if (!m) return
    const r = m.rects[0]
    this.view.goTo(m.page, r ? r.y : 0, true)
    setTimeout(() => {
      const layer = this.view.layer(m.page, 'marks')
      layer?.querySelectorAll<HTMLElement>(`[data-mark-rect="${id}"], [data-mark="${id}"]`).forEach((el) => {
        el.classList.remove('pulse')
        void el.offsetWidth
        el.classList.add('pulse')
      })
      if (open) this.openPopover(id)
    }, 350)
  }

  // ---------- Making marks from a selection ----------

  private selectionInPages(): Range | null {
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null
    const range = sel.getRangeAt(0)
    if (!this.view.pagesEl.contains(range.commonAncestorContainer)) return null
    return range
  }

  private afterSelect(e: MouseEvent): void {
    if ((e.target as HTMLElement).closest('.rd-pop, .rd-bubble')) return
    const range = this.selectionInPages()
    if (!range || !rangeText(range).trim()) return
    this.exact = e.altKey
    if (this.tool && TEXT_TOOLS.includes(this.tool)) this.markSelection(this.tool)
    else if (!this.tool) this.showBubble(range)
  }

  /** The range a mark or quote is made from: the selection snapped to whole words, unless ⌥ was held.
   * The visible selection is left alone, so a plain selection for ⌘C stays character-exact. */
  private markRange(range: Range, exact = this.exact): Range {
    if (exact) return range
    const snapped = range.cloneRange()
    snapRangeToWords(snapped, this.view.pagesEl)
    return snapped
  }

  /** Turn the current selection into marks of a kind, one per page it spans. Returns the first mark's id. */
  markSelection(kind: Highlight['kind'], color = this.color, exact = this.exact): string | null {
    const sel = this.selectionInPages()
    if (!sel) return null
    const range = this.markRange(sel, exact)
    const made: Highlight[] = []
    for (let p = 1; p <= this.view.pageCount; p++) {
      const slot = this.view.slot(p)
      const layer = slot?.querySelector('.textLayer')
      if (!slot || !layer || !range.intersectsNode(layer)) continue
      const sub = document.createRange()
      sub.selectNodeContents(layer)
      if (range.compareBoundaryPoints(Range.START_TO_START, sub) > 0) sub.setStart(range.startContainer, range.startOffset)
      if (range.compareBoundaryPoints(Range.END_TO_END, sub) < 0) sub.setEnd(range.endContainer, range.endOffset)
      const text = cleanText(rangeText(sub))
      const rects = rectsOf(sub, slot)
      if (!text || !rects.length) continue
      made.push({ id: newId(), page: p, color, kind, rects, text, created: new Date().toISOString() })
    }
    window.getSelection()?.removeAllRanges()
    this.hideBubble()
    if (!made.length) return null
    this.commit(() => this.list.push(...made), made.map((m) => m.page))
    return made[0].id
  }

  private showBubble(range: Range): void {
    this.hideBubble()
    const first = range.getClientRects()[0]
    if (!first) return
    const slot = (document.elementFromPoint(first.left + 1, first.top + first.height / 2) as HTMLElement | null)?.closest<HTMLElement>('.rd-page')
    if (!slot || !this.view.pagesEl.contains(slot)) return
    const page = Number(slot.dataset.page)
    const sr = slot.getBoundingClientRect()
    const b = h('div', { class: 'rd-bubble', role: 'toolbar', 'aria-label': 'Selection' })
    b.innerHTML = `
      <button data-act="hl" title="Highlight (${COLOR_NAMES[this.color]})"><span class="rd-swatch" style="--c: var(--hl${this.color})"></span>Highlight</button>
      <button data-act="quote" title="Copy as a quotation with its citation">${icon('quote')}Copy as quote</button>`
    b.addEventListener('pointerdown', (e) => e.preventDefault()) // keep the selection
    b.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest('button')?.dataset.act
      const exact = this.exact || (e as MouseEvent).altKey
      if (act === 'hl') this.markSelection('highlight', this.color, exact)
      if (act === 'quote') {
        void this.copyQuote(rangeText(this.markRange(range, exact)), page)
        this.hideBubble()
      }
    })
    const layer = this.view.layer(page, 'marks')!
    layer.appendChild(b)
    const left = clamp(first.left - sr.left, 4, Math.max(4, sr.width - b.offsetWidth - 4))
    let top = first.top - sr.top - b.offsetHeight - 6
    if (top < 4) top = first.bottom - sr.top + 6
    b.style.left = `${left}px`
    b.style.top = `${top}px`
    this.bubble = b
  }

  private hideBubble(): void {
    this.bubble?.remove()
    this.bubble = null
  }

  async copyQuote(text: string, page: number): Promise<void> {
    try {
      await navigator.clipboard.writeText(quote(text, this.item(), page))
      this.host.status('Copied as a quote.')
    } catch {
      this.host.status("Couldn't copy to the clipboard.")
    }
  }

  // ---------- Pointer: notes, boxes, clicking marks ----------

  private pagePoint(e: MouseEvent): { page: number; slot: HTMLElement; x: number; y: number } | null {
    const slot = (e.target as HTMLElement).closest<HTMLElement>('.rd-page')
    if (!slot) return null
    const r = slot.getBoundingClientRect()
    return { page: Number(slot.dataset.page), slot, x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
  }

  private hitTest(page: number, x: number, y: number, slot: HTMLElement): Highlight | null {
    const padX = 2 / slot.offsetWidth
    const padY = 3 / slot.offsetHeight
    for (let i = this.list.length - 1; i >= 0; i--) {
      const m = this.list[i]
      if (m.page !== page || m.kind === 'note' || m.kind === 'box') continue
      if (m.rects.some((r) => x >= r.x - padX && x <= r.x + r.w + padX && y >= r.y - padY && y <= r.y + r.h + padY)) return m
    }
    return null
  }

  private onHover(e: MouseEvent): void {
    if (e.buttons || this.tool === 'box' || this.tool === 'note') return
    const pt = this.pagePoint(e)
    const over = !!pt && !!this.hitTest(pt.page, pt.x, pt.y, pt.slot)
    this.view.scroller.classList.toggle('rd-over-mark', over)
  }

  private onClick(e: MouseEvent): void {
    const t = e.target as HTMLElement
    if (t.closest('.rd-pop, .rd-bubble')) return
    const direct = t.closest<HTMLElement>('[data-mark]')
    if (direct) return this.openPopover(direct.dataset.mark!)
    const sel = window.getSelection()
    if (sel && !sel.isCollapsed) return
    const pt = this.pagePoint(e)
    if (!pt) return
    if (this.tool === 'note') {
      const m: Highlight = { id: newId(), page: pt.page, color: this.color, kind: 'note', rects: [{ x: pt.x, y: pt.y, w: 0, h: 0 }], note: '', created: new Date().toISOString() }
      this.commit(() => this.list.push(m), [m.page])
      this.openPopover(m.id, true)
      return
    }
    if (this.tool === 'box') return
    const hit = this.hitTest(pt.page, pt.x, pt.y, pt.slot)
    if (hit) this.openPopover(hit.id)
    else this.closePopover()
  }

  private onPointerDown(e: PointerEvent): void {
    if (this.tool !== 'box' || e.button !== 0) return
    const start = this.pagePoint(e)
    if (!start || (e.target as HTMLElement).closest('.rd-pop, [data-mark]')) return
    e.preventDefault()
    const layer = this.view.layer(start.page, 'marks')!
    const ghost = h('div', { class: 'rd-mk rd-mk-box drawing', style: `--c: var(--hl${this.color})` })
    layer.appendChild(ghost)
    const sr = start.slot.getBoundingClientRect()
    let box: Rect = { x: start.x, y: start.y, w: 0, h: 0 }
    const move = (ev: PointerEvent): void => {
      const x = clamp((ev.clientX - sr.left) / sr.width, 0, 1)
      const y = clamp((ev.clientY - sr.top) / sr.height, 0, 1)
      box = { x: Math.min(x, start.x), y: Math.min(y, start.y), w: Math.abs(x - start.x), h: Math.abs(y - start.y) }
      ghost.setAttribute('style', `--c: var(--hl${this.color}); ${pos(box)}`)
    }
    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      ghost.remove()
      if (box.w * sr.width < 8 || box.h * sr.height < 8) return
      const m: Highlight = { id: newId(), page: start.page, color: this.color, kind: 'box', rects: [box], created: new Date().toISOString() }
      this.commit(() => this.list.push(m), [m.page])
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  // ---------- The popover ----------

  openPopover(id: string, focusNote = false): void {
    this.closePopover()
    this.hideBubble()
    const m = this.list.find((x) => x.id === id)
    if (!m) return
    const slot = this.view.slot(m.page)
    const layer = this.view.layer(m.page, 'marks')
    if (!slot || !layer) return
    const isText = TEXT_TOOLS.includes(m.kind)
    const el = h('div', { class: 'rd-pop', role: 'dialog', 'aria-label': KIND_LABEL[m.kind] })
    el.innerHTML = `
      ${m.proposed ? `<div class="rd-pop-proposed"><span>Suggested by ${esc(m.by ?? 'an agent')}</span><button data-act="keep" class="primary">${icon('check')}Keep</button><button data-act="dismiss">Dismiss</button></div>` : ''}
      <div class="rd-pop-row">
        <div class="rd-swatches" role="radiogroup" aria-label="Colour">
          ${COLOR_NAMES.map((n, i) => `<button role="radio" aria-checked="${m.color === i}" aria-label="${n}" title="${n}" data-color="${i}" class="rd-swatch" style="--c: var(--hl${i})"></button>`).join('')}
        </div>
        ${isText ? `<span class="rd-pop-sep"></span><div class="rd-kinds" role="radiogroup" aria-label="Kind">${TEXT_TOOLS.map((k) => `<button role="radio" aria-checked="${m.kind === k}" title="${KIND_LABEL[k as Highlight['kind']]}" aria-label="${KIND_LABEL[k as Highlight['kind']]}" data-kind="${k}">${icon(k)}</button>`).join('')}</div>` : ''}
      </div>
      <textarea rows="2" placeholder="${m.kind === 'note' ? 'Write a note' : 'Add a note'}" aria-label="Note">${esc(m.note ?? '')}</textarea>
      <div class="rd-pop-row rd-pop-actions">
        ${m.text ? `<button data-act="quote">${icon('quote')}Copy as quote</button>` : ''}
        <span class="rd-grow"></span>
        <button data-act="delete" title="Delete (⌫)">${icon('trash')}Delete</button>
      </div>`
    const ta = el.querySelector('textarea')!
    let noteTimer = 0
    ta.addEventListener('input', () => {
      clearTimeout(noteTimer)
      noteTimer = window.setTimeout(() => this.setNote(id, ta.value), 400)
    })
    ta.addEventListener('blur', () => (clearTimeout(noteTimer), this.setNote(id, ta.value)))
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) (e.preventDefault(), this.closePopover())
    })
    el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button')
      if (!b) return
      if (b.dataset.color) this.update(id, { color: Number(b.dataset.color) }, true)
      else if (b.dataset.kind) this.update(id, { kind: b.dataset.kind as Highlight['kind'] }, true)
      else if (b.dataset.act === 'quote') void this.copyQuote(m.text ?? '', m.page)
      else if (b.dataset.act === 'delete') this.remove(id)
      else if (b.dataset.act === 'keep') this.update(id, { proposed: false })
      else if (b.dataset.act === 'dismiss') this.remove(id)
    })
    layer.appendChild(el)
    this.pop = { el, id }
    this.placePopover(m, slot, el)
    layer.querySelectorAll(`[data-mark-rect="${id}"], [data-mark="${id}"]`).forEach((x) => x.classList.add('active'))
    if (focusNote || m.kind === 'note') ta.focus()
  }

  private placePopover(m: Highlight, slot: HTMLElement, el: HTMLElement): void {
    const W = slot.offsetWidth
    const H = slot.offsetHeight
    const r = m.rects[0] ?? { x: 0, y: 0, w: 0, h: 0 }
    const last = m.rects[m.rects.length - 1] ?? r
    const left = clamp(r.x * W, 6, Math.max(6, W - el.offsetWidth - 6))
    let top = (last.y + last.h) * H + (m.kind === 'note' ? 14 : 6)
    if (top + el.offsetHeight > H - 6 && r.y * H - el.offsetHeight - 8 > 0) top = r.y * H - el.offsetHeight - 8
    el.style.left = `${left}px`
    el.style.top = `${top}px`
  }

  closePopover(): void {
    if (!this.pop) return
    const { el, id } = this.pop
    const ta = el.querySelector('textarea')
    this.pop = null
    if (ta) this.setNote(id, ta.value)
    el.remove()
    const m = this.list.find((x) => x.id === id)
    if (m?.kind === 'note' && !m.note?.trim()) this.remove(id, true) // an empty note is no note
    else if (m) this.view.layer(m.page, 'marks')?.querySelectorAll('.active').forEach((x) => x.classList.remove('active'))
  }

  get popoverOpen(): boolean {
    return !!this.pop
  }

  get popoverId(): string | null {
    return this.pop?.id ?? null
  }

  private setNote(id: string, text: string): void {
    const m = this.list.find((x) => x.id === id)
    if (!m || (m.note ?? '') === text) return
    this.update(id, { note: text || undefined })
  }

  update(id: string, patch: Partial<Highlight>, reopen = false): void {
    const m = this.list.find((x) => x.id === id)
    if (!m) return
    const hadPop = this.pop?.id === id
    const ta = hadPop ? this.pop!.el.querySelector('textarea') : null
    const caret = ta && document.activeElement === ta ? ta.selectionStart : null
    this.commit(() => {
      Object.assign(m, patch)
      if (patch.note === undefined && 'note' in patch) delete m.note
      if (patch.proposed === false) delete m.proposed
    }, [m.page])
    if (hadPop && reopen) {
      this.pop = null
      this.openPopover(id)
    }
    if (caret !== null && this.pop) {
      const t = this.pop.el.querySelector('textarea')!
      t.focus()
      t.setSelectionRange(caret, caret)
    }
  }

  remove(id: string, quiet = false): void {
    const m = this.list.find((x) => x.id === id)
    if (!m) return
    if (this.pop?.id === id) {
      this.pop.el.remove()
      this.pop = null
    }
    this.commit(() => (this.list = this.list.filter((x) => x.id !== id)), [m.page])
    if (!quiet) this.host.status(`Deleted the ${KIND_LABEL[m.kind].toLowerCase()}. ⌘Z brings it back.`)
  }
}

const pct = (v: number): string => `${(v * 100).toFixed(3)}%`
const pos = (r: Rect): string => `left: ${pct(r.x)}; top: ${pct(r.y)}; width: ${pct(r.w)}; height: ${pct(r.h)}`

/** A range's rectangles as fractions of a page, merged into one rectangle per line. */
function rectsOf(range: Range, slot: HTMLElement): Rect[] {
  const pr = slot.getBoundingClientRect()
  const boxes = [...range.getClientRects()]
    .filter((r) => r.width > 0.5 && r.height > 0.5)
    .filter((r) => {
      const cx = r.left + r.width / 2
      const cy = r.top + r.height / 2
      return cx >= pr.left && cx <= pr.right && cy >= pr.top && cy <= pr.bottom
    })
    .map((r) => ({ l: r.left - pr.left, t: r.top - pr.top, r: r.right - pr.left, b: r.bottom - pr.top }))
    .sort((a, b) => a.t - b.t || a.l - b.l)
  const lines: { l: number; t: number; r: number; b: number }[] = []
  for (const b of boxes) {
    const line = lines.find((x) => {
      const overlap = Math.min(x.b, b.b) - Math.max(x.t, b.t)
      return overlap > 0.5 * Math.min(x.b - x.t, b.b - b.t) && b.l - x.r < (b.b - b.t) * 1.2 && x.l - b.r < (b.b - b.t) * 1.2
    })
    if (line) {
      line.l = Math.min(line.l, b.l)
      line.r = Math.max(line.r, b.r)
      line.t = Math.min(line.t, b.t)
      line.b = Math.max(line.b, b.b)
    } else lines.push({ ...b })
  }
  return lines.map((x) => ({ x: x.l / pr.width, y: x.t / pr.height, w: (x.r - x.l) / pr.width, h: (x.b - x.t) / pr.height }))
}
