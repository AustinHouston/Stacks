// The card that appears beside a book pulled out of a room's shelf (or picked up in the triage room): its
// details, read state and star, and what to do with it.
import { Item, ReadState } from '../../../shared/types'
import { AppHost } from '../contracts'

export interface CardActions {
  remove?: () => void // remove from this collection (rooms only)
  removeLabel?: string
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  e.className = cls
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

export class BookCard {
  readonly el: HTMLDivElement
  key: string | null = null
  private actions: CardActions = {}

  constructor(parent: HTMLElement, private host: AppHost) {
    this.el = document.createElement('div')
    this.el.className = 'shelf-card'
    this.el.setAttribute('role', 'dialog')
    this.el.setAttribute('aria-label', 'Book')
    this.el.hidden = true
    parent.appendChild(this.el)
    // Keep pointer presses on the card from reaching the canvas under it.
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation())
  }

  get open(): boolean {
    return !this.el.hidden
  }

  show(item: Item, actions: CardActions): void {
    this.key = item.key
    this.actions = actions
    this.render(item)
    this.el.hidden = false
  }

  /** Redraw with fresh details (after a change), or close if the book has gone. */
  refresh(): void {
    if (!this.key) return
    const it = this.host.store.item(this.key)
    if (!it) return this.hide()
    this.render(it)
  }

  hide(): void {
    this.el.hidden = true
    this.key = null
  }

  /** Beside a book's box (CSS px within the shelf view), right of it if there's room, else left. */
  place(box: { x: number; y: number; w: number; h: number }, bounds: { w: number; h: number }): void {
    const cw = this.el.offsetWidth
    const ch = this.el.offsetHeight
    let x = box.x + box.w + 12
    if (x + cw > bounds.w - 8) x = box.x - cw - 12
    x = Math.max(8, Math.min(bounds.w - cw - 8, x))
    let y = box.y + box.h / 2 - ch / 2
    y = Math.max(44, Math.min(bounds.h - ch - 8, y))
    this.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`
    this.el.classList.toggle('offscreen', box.x + box.w < 0 || box.x > bounds.w)
  }

  private render(it: Item): void {
    const host = this.host
    const api = host.api
    const c = this.el
    c.replaceChildren()
    const close = el('button', 'shelf-card-close', c, '×')
    close.setAttribute('aria-label', 'Close')
    close.onclick = () => this.hide()
    el('div', 'shelf-card-title', c, it.title)
    el('div', 'shelf-card-authors', c, names(it))
    const meta = [it.year ? String(it.year) : 'n.d.', it.journal ?? ''].filter(Boolean).join(' · ')
    el('div', 'shelf-card-meta', c, meta)

    const flags: string[] = []
    if (it.unverified) flags.push('Details guessed from the file: check them')
    if (it.retracted) flags.push('Retracted')
    if (it.proposedBy) flags.push(`Proposed by ${it.proposedBy}`)
    if (!it.pdf) flags.push('No PDF')
    else if (!it.opened) flags.push('Never opened')
    if (it.read === 'reading' && it.lastPage) flags.push(`Reading, stopped on page ${it.lastPage}`)
    if (flags.length) el('div', 'shelf-card-flags', c, flags.join(' · '))

    const row = el('div', 'shelf-card-row', c)
    const seg = el('div', 'shelf-card-seg', row)
    seg.setAttribute('role', 'group')
    seg.setAttribute('aria-label', 'Read state')
    for (const [v, label] of [['unread', 'Unread'], ['reading', 'Reading'], ['read', 'Read']] as [ReadState, string][]) {
      const b = el('button', '', seg, label)
      b.setAttribute('aria-pressed', String(it.read === v))
      b.onclick = () => void api.updateItem(it.key, { read: v })
    }
    const star = el('button', 'shelf-card-star', row, it.starred ? '★' : '☆')
    star.setAttribute('aria-pressed', String(!!it.starred))
    star.title = it.starred ? 'Unstar' : 'Star'
    star.setAttribute('aria-label', star.title)
    star.onclick = () => void api.updateItem(it.key, { starred: !it.starred })

    const acts = el('div', 'shelf-card-actions', c)
    const open = el('button', 'primary', acts, 'Open')
    open.disabled = !it.pdf
    open.onclick = () => host.openReader(it.key)
    const peek = el('button', '', acts, 'Peek')
    peek.disabled = !it.pdf
    peek.title = 'Quick look (Space)'
    peek.onclick = () => host.peek(it.key)
    const insp = el('button', '', acts, 'Inspector')
    insp.title = 'Open in the inspector'
    insp.onclick = () => host.showInspector(it.key)
    if (this.actions.remove) {
      const rm = el('button', 'shelf-card-remove', c, this.actions.removeLabel ?? 'Remove from collection')
      rm.onclick = () => this.actions.remove?.()
    }
  }
}
