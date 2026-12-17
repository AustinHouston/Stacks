// Quick peek (spacebar on a row or a book): a Quick Look–style panel over the middle column with the
// paper's first pages at fit width. Space or Esc closes it, Enter or Open opens the reader. Moving the
// selection while it's open shows the newly selected item, as Quick Look does in Finder.
import './peek.css'
import type { AppHost } from '../contracts'
import { authorShort, type Item } from '../../../shared/types'
import { onTheme, theme } from '../theme'
import { esc, h, typing } from './dom'
import { icon } from './icons'
import { PageView } from './pages'
import { loadDocument, useDocument } from './pdf'

class Peek {
  private host: AppHost | null = null
  private el: HTMLElement | null = null
  private view: PageView | null = null
  private key: string | null = null
  private gen = 0
  private unsubs: (() => void)[] = []

  isOpen(): boolean {
    return !!this.el
  }

  toggle(key: string, host: AppHost): void {
    this.host = host
    if (this.el && this.key === key) return this.close()
    if (!this.el) this.build(host)
    void this.show(key)
  }

  private build(host: AppHost): void {
    const parent = document.getElementById('middle') ?? document.body
    const el = h('div', { class: 'pk-scrim' })
    el.innerHTML = `
      <div class="pk" role="dialog" aria-modal="false">
        <header class="pk-head">
          <div class="pk-title"><span class="pk-title-t"></span><span class="pk-title-m"></span></div>
          <button class="pk-open" title="Open in the reader (Enter)">Open</button>
          <button class="pk-close" title="Close (Space)" aria-label="Close">${icon('close')}</button>
        </header>
        <div class="pk-body"><div class="pk-scroll rd-scroll"></div><div class="pk-empty" hidden></div></div>
      </div>`
    parent.appendChild(el)
    this.el = el
    this.view = new PageView(el.querySelector('.pk-scroll')!, { textLayer: true, zoomable: false })
    this.view.fit = 'width'
    el.addEventListener('pointerdown', (e) => {
      if (e.target === el) this.close() // a click beside the panel
    })
    el.querySelector<HTMLButtonElement>('.pk-open')!.onclick = () => this.openReader()
    el.querySelector<HTMLButtonElement>('.pk-close')!.onclick = () => this.close()
    const onKey = (e: KeyboardEvent): void => {
      if (!this.el || (typing(e.target) && !this.el.contains(e.target as Node))) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        this.close()
      } else if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault()
        e.stopPropagation()
        this.openReader()
      }
    }
    window.addEventListener('keydown', onKey, true)
    this.unsubs.push(() => window.removeEventListener('keydown', onKey, true))
    this.unsubs.push(
      host.store.on('selection', () => {
        const cur = host.store.current
        if (cur && cur.key !== this.key) void this.show(cur.key)
      }),
      host.store.on('view', () => this.close()),
      onTheme(() => this.applyTheme())
    )
    this.applyTheme()
    requestAnimationFrame(() => el.classList.add('in'))
  }

  private applyTheme(): void {
    const dark = theme().dark && localStorage.getItem('stacks.reader.invert') === '1'
    this.el?.classList.toggle('rd-invert', dark)
  }

  private async show(key: string): Promise<void> {
    const el = this.el
    const view = this.view
    const host = this.host
    if (!el || !view || !host) return
    const gen = ++this.gen
    this.key = key
    useDocument('peek', key)
    const item = host.store.item(key)
    this.renderTitle(item, null)
    const empty = el.querySelector<HTMLElement>('.pk-empty')!
    const scroll = el.querySelector<HTMLElement>('.pk-scroll')!
    view.clear()
    let doc = null
    let error = ''
    try {
      doc = await loadDocument(host.api, key)
    } catch (e) {
      error = (e as Error).message || String(e)
    }
    if (gen !== this.gen || !this.el) return
    empty.hidden = !!doc
    scroll.hidden = !doc
    if (!doc) {
      empty.innerHTML = noPdf(item, error)
      return
    }
    this.renderTitle(item, doc.numPages)
    await view.setDocument(doc, 1)
  }

  private renderTitle(item: Item | undefined, pages: number | null): void {
    if (!this.el) return
    const meta = item ? [authorShort(item.authors), item.year, pages ? `${pages} page${pages === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ') : ''
    this.el.querySelector('.pk-title-t')!.textContent = item?.title ?? ''
    this.el.querySelector('.pk-title-m')!.textContent = meta
    this.el.querySelector('.pk')!.setAttribute('aria-label', `Quick look: ${item?.title ?? ''}`)
  }

  private openReader(): void {
    const key = this.key
    const host = this.host
    this.close()
    if (key && host) host.openReader(key)
  }

  close(): void {
    if (!this.el) return
    this.gen++
    for (const u of this.unsubs) u()
    this.unsubs = []
    this.view?.clear()
    this.view = null
    const el = this.el
    this.el = null
    this.key = null
    useDocument('peek', null)
    el.classList.remove('in')
    el.classList.add('out')
    const done = (): void => el.remove()
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) done()
    else setTimeout(done, 140)
  }
}

function noPdf(item: Item | undefined, error: string): string {
  if (error) return `${icon('page')}<p>This PDF won't open.</p><p class="pk-muted">${esc(error)}</p>`
  const links: string[] = []
  if (item?.doi) links.push(`<a href="https://doi.org/${encodeURI(item.doi)}" target="_blank" rel="noopener">doi.org/${esc(item.doi)}</a>`)
  if (item?.arxiv) links.push(`<a href="https://arxiv.org/abs/${encodeURI(item.arxiv)}" target="_blank" rel="noopener">arXiv ${esc(item.arxiv)}</a>`)
  return `${icon('page')}<p>No PDF for this paper.</p>${links.length ? `<p class="pk-muted">${links.join(' · ')}</p>` : ''}${item?.abstract ? `<p class="pk-abstract">${esc(item.abstract)}</p>` : ''}`
}

export const peek = new Peek()
