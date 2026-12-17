// The card that appears beside a book pulled out of a room's shelf (or picked up in the triage room or off the
// cart): an index card in the plaques' cream, with the book's details, read state and star, and what to do with
// it. The lettering is crisp system text; only the frame is pixel-stepped.
import { Item } from '../../../shared/types'
import { AppHost } from '../contracts'
import { readState } from '../ui/read-state'
import { palette } from './palette'

export interface CardActions {
  remove?: () => void // remove from this collection (rooms only)
  removeLabel?: string
  /** Choose a collection to file the book in (books waiting on the cart). Gets the button, to anchor a menu. */
  file?: (anchor: HTMLElement) => void
  /** An agent's proposal: keep it, or discard it. */
  keep?: () => void
  discard?: () => void
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  parent.appendChild(e)
  return e
}

const names = (it: Item): string => {
  const a = it.authors
  if (!a.length) return 'No authors'
  const list = a.slice(0, 4).map((p) => (p.given ? `${p.given} ${p.family}` : p.family))
  return a.length > 4 ? `${list.join(', ')} et al.` : list.join(', ')
}

// A pixel star, drawn as squares so it matches the art.
const STAR_ROWS = ['....#....', '....#....', '...###...', '#########', '.#######.', '..#####..', '..##.##..', '.##...##.', '.#.....#.']
const STAR = (() => {
  let r = ''
  STAR_ROWS.forEach((row, y) => [...row].forEach((ch, x) => ch === '#' && (r += `<rect x="${x}" y="${y}" width="1" height="1"/>`)))
  return `<svg viewBox="0 0 9 9" width="14" height="14" shape-rendering="crispEdges" aria-hidden="true">${r}</svg>`
})()

export class BookCard {
  readonly el: HTMLDivElement
  key: string | null = null
  private actions: CardActions = {}

  /** `onHide` runs when the card closes while it had the focus, to hand the focus back (to the shelf). */
  constructor(parent: HTMLElement, private host: AppHost, private onHide: () => void = () => undefined) {
    this.el = document.createElement('div')
    this.el.className = 'shelf-card'
    this.el.setAttribute('role', 'dialog')
    this.el.hidden = true
    parent.appendChild(this.el)
    // Keep pointer presses on the card from reaching the canvas under it.
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation())
  }

  get open(): boolean {
    return !this.el.hidden
  }

  /** Show the card for a book. With `focus` (it was asked for from the keyboard), its first action takes the focus. */
  show(item: Item, actions: CardActions, focus = false): void {
    this.key = item.key
    this.actions = actions
    this.render(item)
    this.el.hidden = false
    if (focus) this.focusFirst()
  }

  /** Focus Open, or the first action that works when there's no PDF. */
  focusFirst(): void {
    this.el.querySelector<HTMLButtonElement>('.shelf-card-actions button:not(:disabled)')?.focus()
  }

  /** Redraw with fresh details (after a change or a theme change), or close if the book has gone. */
  refresh(): void {
    if (!this.key) return
    const it = this.host.store.item(this.key)
    if (!it) return this.hide()
    const a = document.activeElement
    const focused = a instanceof HTMLElement && this.el.contains(a) ? (a.closest<HTMLElement>('[data-k]')?.dataset.k ?? null) : null
    this.render(it)
    if (focused === 'read') this.el.querySelector<HTMLElement>('[data-k="read"] [aria-checked="true"]')?.focus()
    else if (focused) this.el.querySelector<HTMLElement>(`[data-k="${focused}"]`)?.focus()
    // The button that had the focus may have gone (Keep, once kept): keep the focus on the card.
    if (focused && !this.el.contains(document.activeElement)) this.focusFirst()
  }

  hide(): void {
    if (this.el.hidden) return
    const had = this.el.contains(document.activeElement)
    this.el.hidden = true
    this.key = null
    if (had) this.onHide()
  }

  /** Beside a book's box (CSS px within the shelf view), right of it if there's room, else left. */
  place(box: { x: number; y: number; w: number; h: number }, bounds: { w: number; h: number }): void {
    const cw = this.el.offsetWidth
    const ch = this.el.offsetHeight
    let x = box.x + box.w + 14
    if (x + cw > bounds.w - 10) x = box.x - cw - 14
    x = Math.max(10, Math.min(bounds.w - cw - 10, x))
    let y = box.y + box.h / 2 - ch / 2
    y = Math.max(46, Math.min(bounds.h - ch - 10, y))
    this.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`
    this.el.classList.toggle('offscreen', box.x + box.w < 0 || box.x > bounds.w)
  }

  /** The card's box in CSS px within the shelf view, while it shows. */
  box(): DOMRect | null {
    if (this.el.hidden || this.el.classList.contains('offscreen')) return null
    const r = this.el.getBoundingClientRect()
    const p = (this.el.offsetParent ?? this.el.parentElement)?.getBoundingClientRect()
    return p ? new DOMRect(r.left - p.left, r.top - p.top, r.width, r.height) : null
  }

  /** The card's paper and frame come from the shelf's palette: the same cream as the plaques, in every theme. */
  private paint(): void {
    const C = palette()
    const s = this.el.style
    s.setProperty('--card-paper', C.card)
    s.setProperty('--card-edge', C.cardEdge)
    s.setProperty('--card-frame', C.brassDark)
  }

  private render(it: Item): void {
    const host = this.host
    const api = host.api
    const a = this.actions
    const c = this.el
    this.paint()
    c.replaceChildren()
    c.setAttribute('aria-label', it.title)
    const close = el('button', 'shelf-card-close', c, '×')
    close.setAttribute('aria-label', 'Close card')
    close.title = 'Close (Esc)'
    close.dataset.k = 'close'
    close.onclick = () => this.hide()
    el('div', 'shelf-card-title', c, it.title)
    el('div', 'shelf-card-rule', c).setAttribute('aria-hidden', 'true')
    el('div', 'shelf-card-authors', c, names(it))
    const meta = [it.year ? String(it.year) : 'n.d.', it.journal ?? ''].filter(Boolean).join(' · ')
    el('div', 'shelf-card-meta', c, meta)

    // Warnings (something to check) stand out in amber; plain facts stay quiet.
    const warn: string[] = []
    if (it.retracted) warn.push('Retracted')
    if (it.unverified) warn.push('Details guessed from the file: check them')
    const facts: string[] = []
    if (!it.pdf) facts.push('No PDF')
    else if (!it.opened) facts.push('Never opened')
    if (it.read === 'reading' && it.lastPage) facts.push(`Stopped on p. ${it.lastPage}`)
    if (warn.length) el('div', 'shelf-card-warn', c, warn.join(' · '))
    if (facts.length) el('div', 'shelf-card-facts', c, facts.join(' · '))

    const deciding = !!it.proposedBy && !!(a.keep || a.discard)
    if (deciding) {
      const box = el('div', 'shelf-card-proposal', c)
      el('div', 'shelf-card-proposal-text', box, `Proposed by ${it.proposedBy}. Not in your library until you keep it.`)
      const row = el('div', 'shelf-card-proposal-acts', box)
      if (a.keep) {
        const keep = el('button', 'primary', row, 'Keep')
        keep.dataset.k = 'keep'
        keep.onclick = () => a.keep?.()
      }
      if (a.discard) {
        const discard = el('button', '', row, 'Discard')
        discard.dataset.k = 'discard'
        discard.onclick = () => a.discard?.()
      }
    }

    const row = el('div', 'shelf-card-row', c)
    const rs = readState(it.read, (v) => void api.updateItem(it.key, { read: v }), { size: 'sm' })
    rs.dataset.k = 'read'
    row.append(rs)
    const star = el('button', 'shelf-card-star', row)
    star.innerHTML = STAR
    star.setAttribute('aria-pressed', String(!!it.starred))
    star.title = it.starred ? 'Unstar' : 'Star'
    star.setAttribute('aria-label', 'Starred')
    star.dataset.k = 'star'
    star.onclick = () => void api.updateItem(it.key, { starred: !it.starred })

    const acts = el('div', 'shelf-card-actions', c)
    // While a proposal waits for a decision, Keep is the card's one filled button.
    const open = el('button', deciding ? '' : 'primary', acts, 'Open')
    open.disabled = !it.pdf
    open.title = it.pdf ? 'Open in the reader' : 'No PDF to open'
    open.dataset.k = 'open'
    open.onclick = () => host.openReader(it.key)
    const peek = el('button', '', acts, 'Peek')
    peek.disabled = !it.pdf
    peek.title = 'Quick look (Space)'
    peek.dataset.k = 'peek'
    peek.onclick = () => host.peek(it.key)
    const insp = el('button', '', acts, 'Inspector')
    insp.title = 'Open in the inspector'
    insp.dataset.k = 'insp'
    insp.onclick = () => host.showInspector(it.key)
    if (a.file) {
      const file = el('button', 'shelf-card-file', c, 'File in…')
      file.title = 'Choose a collection for it (F)'
      file.setAttribute('aria-haspopup', 'menu')
      file.dataset.k = 'file'
      file.onclick = () => a.file?.(file)
    }
    if (a.remove) {
      const rm = el('button', 'shelf-card-remove', c, a.removeLabel ?? 'Remove from collection')
      rm.dataset.k = 'remove'
      rm.onclick = () => a.remove?.()
    }
  }
}
