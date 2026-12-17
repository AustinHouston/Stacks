// The reader's sidebar, as in Preview: Thumbnails, Contents (the PDF's outline, when it has one),
// Highlights (this item's marks), and Search (find in the PDF, with a list of results).
import type { Highlight } from '../../../shared/types'
import { unligature } from './copy'
import { clamp, esc, h } from './dom'
import { icon } from './icons'
import type { Marks } from './marks'
import type { PageView } from './pages'
import type { PDFDocumentProxy } from './pdf'

export type Tab = 'thumbs' | 'toc' | 'marks' | 'search'
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'thumbs', label: 'Thumbnails', icon: 'thumbs' },
  { id: 'toc', label: 'Contents', icon: 'toc' },
  { id: 'marks', label: 'Highlights', icon: 'pen' },
  { id: 'search', label: 'Search', icon: 'search' }
]

interface Hit {
  page: number
  index: number // which match on its page
  y: number // fraction of the page, once known
  snippet: string
}

export class Sidebar {
  readonly el: HTMLElement
  tab: Tab = (localStorage.getItem('stacks.reader.tab') as Tab) || 'thumbs'
  private body: HTMLElement
  private tabsEl: HTMLElement
  private doc: PDFDocumentProxy | null = null
  private gen = 0
  private thumbObserver: IntersectionObserver | null = null
  private thumbQueue: Promise<void> = Promise.resolve()
  private hasOutline = false
  // Search
  private pageText: Promise<string[]> | null = null
  private query = ''
  private hits: Hit[] = []
  private current = -1
  private searchTimer = 0
  private searchInput: HTMLInputElement | null = null

  constructor(private view: PageView, private marks: Marks) {
    this.el = h('aside', { class: 'rd-side', 'aria-label': 'Reader sidebar' })
    this.tabsEl = h('div', { class: 'rd-side-tabs', role: 'tablist', 'aria-label': 'Sidebar' })
    this.body = h('div', { class: 'rd-side-body' })
    this.el.append(this.tabsEl, this.body)
    this.tabsEl.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-tab]')
      if (b) this.show(b.dataset.tab as Tab)
    })
    this.renderTabs()
  }

  private renderTabs(): void {
    this.tabsEl.innerHTML = TABS.filter((t) => t.id !== 'toc' || this.hasOutline)
      .map((t) => `<button role="tab" data-tab="${t.id}" aria-selected="${this.tab === t.id}" title="${t.label}" aria-label="${t.label}">${icon(t.icon)}</button>`)
      .join('')
  }

  async setDocument(doc: PDFDocumentProxy | null): Promise<void> {
    this.gen++
    this.doc = doc
    this.pageText = null
    this.hits = []
    this.current = -1
    this.hasOutline = false
    this.thumbObserver?.disconnect()
    if (doc) {
      const gen = this.gen
      const outline = await doc.getOutline().catch(() => null)
      if (gen !== this.gen) return
      this.hasOutline = !!outline?.length
      this.outline = outline ?? []
    }
    if (this.tab === 'toc' && !this.hasOutline) this.tab = 'thumbs'
    this.renderTabs()
    this.show(this.tab)
    if (this.query) this.runSearch(this.query)
  }

  private outline: OutlineNode[] = []

  show(tab: Tab): void {
    this.tab = tab
    localStorage.setItem('stacks.reader.tab', tab)
    this.tabsEl.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)))
    this.thumbObserver?.disconnect()
    this.body.replaceChildren()
    this.body.dataset.tab = tab
    if (tab === 'thumbs') this.renderThumbs()
    else if (tab === 'toc') this.renderToc()
    else if (tab === 'marks') this.renderMarks()
    else this.renderSearch()
  }

  /** The current page changed: keep the thumbnail list in step. */
  setPage(page: number): void {
    if (this.tab !== 'thumbs') return
    const prev = this.body.querySelector('[aria-current="page"]')
    prev?.removeAttribute('aria-current')
    const b = this.body.querySelector<HTMLElement>(`[data-page="${page}"]`)
    if (!b) return
    b.setAttribute('aria-current', 'page')
    const r = b.getBoundingClientRect()
    const br = this.body.getBoundingClientRect()
    if (r.top < br.top || r.bottom > br.bottom) b.scrollIntoView({ block: 'nearest' })
  }

  // ---------- Thumbnails ----------

  private renderThumbs(): void {
    const doc = this.doc
    if (!doc) return
    const gen = this.gen
    const list = h('div', { class: 'rd-thumbs' })
    const cur = this.view.currentPage
    for (let i = 1; i <= doc.numPages; i++) {
      const slot = this.view.slot(i)
      const ratio = slot ? parseFloat(slot.style.getPropertyValue('--ph')) / parseFloat(slot.style.getPropertyValue('--pw')) : 1.294
      const b = h('button', { class: 'rd-thumb', 'data-page': String(i), 'aria-label': `Page ${i}` }, `<span class="rd-thumb-img" style="aspect-ratio: 1 / ${ratio || 1.294}"></span><span class="rd-thumb-n">${i}</span>`)
      if (i === cur) b.setAttribute('aria-current', 'page')
      b.onclick = () => this.view.goTo(i)
      list.appendChild(b)
    }
    this.body.appendChild(list)
    this.thumbObserver = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue
          const b = e.target as HTMLElement
          this.thumbObserver?.unobserve(b)
          this.thumbQueue = this.thumbQueue.then(() => this.drawThumb(doc, Number(b.dataset.page), b, gen))
        }
      },
      { root: this.body, rootMargin: '300px 0px' }
    )
    list.querySelectorAll('.rd-thumb').forEach((b) => this.thumbObserver!.observe(b))
    requestAnimationFrame(() => this.setPage(cur))
  }

  private async drawThumb(doc: PDFDocumentProxy, n: number, b: HTMLElement, gen: number): Promise<void> {
    if (gen !== this.gen || !b.isConnected) return
    try {
      const page = await doc.getPage(n)
      const box = b.querySelector<HTMLElement>('.rd-thumb-img')!
      const base = page.getViewport({ scale: 1 })
      const width = box.clientWidth || 110
      const dpr = window.devicePixelRatio || 1
      const vp = page.getViewport({ scale: (width * dpr) / base.width })
      const canvas = document.createElement('canvas')
      canvas.width = Math.floor(vp.width)
      canvas.height = Math.floor(vp.height)
      await page.render({ canvas, viewport: vp }).promise
      if (gen !== this.gen) return
      box.replaceChildren(canvas)
    } catch {
      /* a thumbnail is optional */
    }
  }

  // ---------- Contents ----------

  private renderToc(): void {
    const doc = this.doc
    if (!doc) return
    const build = (nodes: OutlineNode[], depth: number): HTMLElement => {
      const ul = h('ul', { class: 'rd-toc', role: depth ? 'group' : 'tree' })
      for (const n of nodes) {
        const li = h('li', { role: 'treeitem' })
        const b = h('button', { class: 'rd-toc-item', style: `--depth: ${depth}` }, esc(n.title || 'Untitled'))
        b.onclick = async () => {
          const d = await resolveDest(doc, n.dest)
          if (d) this.view.goTo(d.page, d.y === undefined ? undefined : Math.max(0, d.y - 0.02), true)
        }
        li.appendChild(b)
        if (n.items?.length) li.appendChild(build(n.items, depth + 1))
        ul.appendChild(li)
      }
      return ul
    }
    this.body.appendChild(build(this.outline, 0))
  }

  // ---------- Highlights ----------

  /** The marks changed. */
  refreshMarks(): void {
    if (this.tab === 'marks') this.show('marks')
  }

  private renderMarks(): void {
    const list = [...this.marks.list].sort((a, b) => a.page - b.page || (a.rects[0]?.y ?? 0) - (b.rects[0]?.y ?? 0) || (a.rects[0]?.x ?? 0) - (b.rects[0]?.x ?? 0))
    if (!list.length) {
      this.body.innerHTML = `<p class="rd-side-empty">No highlights yet. Turn on the highlighter (⇧⌘A) and select text, or select text and choose Highlight.</p>`
      return
    }
    const ul = h('ul', { class: 'rd-marklist' })
    for (const m of list) {
      const li = h('li')
      const b = h('button', { class: `rd-markrow${m.proposed ? ' proposed' : ''}`, style: `--c: var(--hl${m.color})` })
      b.innerHTML = `
        <span class="rd-markrow-head"><span class="rd-markrow-kind">${icon(kindIcon(m))}</span><span class="rd-markrow-page">p. ${m.page}</span>${m.proposed ? `<span class="rd-markrow-by">Suggested by ${esc(m.by ?? 'an agent')}</span>` : ''}</span>
        ${m.text ? `<span class="rd-markrow-text">${esc(m.text)}</span>` : `<span class="rd-markrow-text muted">${m.kind === 'box' ? 'Box' : 'Note'}</span>`}
        ${m.note ? `<span class="rd-markrow-note">${esc(m.note)}</span>` : ''}`
      b.onclick = () => this.marks.reveal(m.id, true)
      li.appendChild(b)
      ul.appendChild(li)
    }
    this.body.appendChild(ul)
  }

  // ---------- Search ----------

  /** Show the search tab with the field focused (⌘F). */
  focusSearch(): void {
    if (this.tab !== 'search') this.show('search')
    this.searchInput?.focus()
    this.searchInput?.select()
  }

  private renderSearch(): void {
    const wrap = h('div', { class: 'rd-search' })
    wrap.innerHTML = `
      <div class="rd-search-field">${icon('search')}<input type="search" placeholder="Find in this PDF" aria-label="Find in this PDF" spellcheck="false"></div>
      <div class="rd-search-bar"><span class="rd-search-count" aria-live="polite"></span><span class="rd-grow"></span>
        <button data-dir="-1" title="Previous (⇧⌘G)" aria-label="Previous match">${icon('chevronUp')}</button>
        <button data-dir="1" title="Next (⌘G)" aria-label="Next match">${icon('chevronDown')}</button></div>
      <ul class="rd-results"></ul>`
    const input = wrap.querySelector('input')!
    input.value = this.query
    input.addEventListener('input', () => {
      clearTimeout(this.searchTimer)
      this.searchTimer = window.setTimeout(() => this.runSearch(input.value), 180)
    })
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        clearTimeout(this.searchTimer)
        if (input.value !== this.query) this.runSearch(input.value).then(() => this.step(1))
        else this.step(e.shiftKey ? -1 : 1)
      } else if (e.key === 'Escape' && input.value) {
        e.preventDefault()
        e.stopPropagation()
        input.value = ''
        this.runSearch('')
      }
    })
    wrap.querySelectorAll<HTMLButtonElement>('[data-dir]').forEach((b) => (b.onclick = () => this.step(Number(b.dataset.dir))))
    this.body.appendChild(wrap)
    this.searchInput = input
    this.renderResults()
  }

  private texts(): Promise<string[]> {
    const doc = this.doc
    if (!doc) return Promise.resolve([])
    this.pageText ??= (async () => {
      const out: string[] = []
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i)
        const tc = await page.getTextContent()
        out.push(tc.items.map((it) => ('str' in it ? it.str + (it.hasEOL ? '\n' : '') : '')).join(''))
      }
      return out
    })()
    return this.pageText
  }

  async runSearch(q: string): Promise<void> {
    const gen = this.gen
    this.query = q
    this.hits = []
    this.current = -1
    const needle = normalize(q).text.trim()
    if (needle.length >= 2) {
      const texts = await this.texts()
      if (gen !== this.gen || q !== this.query) return
      texts.forEach((t, i) => {
        const { text, map } = normalize(t)
        let at = text.indexOf(needle)
        let index = 0
        while (at >= 0 && this.hits.length < 2000) {
          const s = map[at]
          const e = map[at + needle.length - 1] + 1
          const before = t.slice(Math.max(0, s - 40), s).replace(/\s+/g, ' ')
          const after = t.slice(e, e + 60).replace(/\s+/g, ' ')
          this.hits.push({ page: i + 1, index: index++, y: 0, snippet: `${s > 40 ? '…' : ''}${esc(unligature(before))}<mark>${esc(unligature(t.slice(s, e).replace(/\s+/g, ' ')))}</mark>${esc(unligature(after))}…` })
          at = text.indexOf(needle, at + needle.length)
        }
      })
    }
    this.renderResults()
    this.paintAllHits()
  }

  private renderResults(): void {
    const ul = this.body.querySelector<HTMLElement>('.rd-results')
    const count = this.body.querySelector<HTMLElement>('.rd-search-count')
    if (!ul || !count) return
    const n = this.hits.length
    count.textContent = !this.query.trim() ? '' : n ? (this.current >= 0 ? `${this.current + 1} of ${n}` : `${n} match${n === 1 ? '' : 'es'}`) : 'Not found'
    ul.replaceChildren(
      ...this.hits.slice(0, 500).map((hit, i) => {
        const li = h('li')
        const b = h('button', { class: 'rd-result', 'aria-current': String(i === this.current) }, `<span class="rd-result-page">p. ${hit.page}</span><span class="rd-result-text">${hit.snippet}</span>`)
        b.onclick = () => this.goToHit(i)
        li.appendChild(b)
        return li
      })
    )
  }

  /** Next or previous match (⌘G / ⇧⌘G). */
  step(dir: number): void {
    if (!this.hits.length) return
    const n = this.hits.length
    // From nothing selected, start at the first match at or after the page in view.
    let i: number
    if (this.current < 0) {
      const p = this.view.currentPage
      i = dir > 0 ? Math.max(0, this.hits.findIndex((x) => x.page >= p)) : this.hits.length - 1
    } else i = (this.current + dir + n) % n
    this.goToHit(i)
  }

  private async goToHit(i: number): Promise<void> {
    const hit = this.hits[i]
    if (!hit) return
    this.current = i
    this.renderResults()
    this.body.querySelector('.rd-result[aria-current="true"]')?.scrollIntoView({ block: 'nearest' })
    this.view.goTo(hit.page, undefined)
    await this.paintHits(hit.page)
    this.view.goTo(hit.page, this.hits[i]?.y || 0)
  }

  /** The text layer of a page appeared: put its matches on it. */
  onTextLayer(page: number): void {
    if (this.hits.some((x) => x.page === page)) void this.paintHits(page)
  }

  private paintAllHits(): void {
    for (let p = 1; p <= this.view.pageCount; p++) {
      const layer = this.view.layer(p, 'hits')
      if (!this.hits.some((x) => x.page === p)) layer?.replaceChildren()
      else if (this.view.textLayer(p)) void this.paintHits(p)
    }
  }

  private async paintHits(page: number): Promise<void> {
    const text = await this.view.ensureText(page)
    const layer = this.view.layer(page, 'hits')
    const slot = this.view.slot(page)
    if (!text || !layer || !slot) return
    const needle = normalize(this.query).text.trim()
    layer.replaceChildren()
    if (needle.length < 2) return
    // The text layer's characters, with the node and offset each came from.
    const nodes: { node: Text; start: number }[] = []
    let full = ''
    const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.nodeType === Node.TEXT_NODE) {
        nodes.push({ node: n as Text, start: full.length })
        full += (n as Text).data
      } else if ((n as Element).tagName === 'BR') full += '\n'
    }
    const locate = (off: number): [Text, number] | null => {
      for (let k = nodes.length - 1; k >= 0; k--) if (nodes[k].start <= off) return [nodes[k].node, Math.min(off - nodes[k].start, nodes[k].node.data.length)]
      return null
    }
    const { text: norm, map } = normalize(full)
    const sr = slot.getBoundingClientRect()
    const pageHits = this.hits.filter((x) => x.page === page)
    let at = norm.indexOf(needle)
    let index = 0
    while (at >= 0) {
      const s = locate(map[at])
      const e = locate(map[at + needle.length - 1] + 1)
      if (s && e) {
        const range = document.createRange()
        try {
          range.setStart(s[0], s[1])
          range.setEnd(e[0], e[1])
        } catch {
          at = norm.indexOf(needle, at + needle.length)
          continue
        }
        const hit = pageHits.find((x) => x.index === index)
        const isCur = !!hit && this.hits[this.current] === hit
        let top = Infinity
        for (const r of range.getClientRects()) {
          if (r.width < 0.5) continue
          top = Math.min(top, r.top)
          layer.appendChild(
            h('div', {
              class: `rd-hit${isCur ? ' cur' : ''}`,
              style: `left: ${((r.left - sr.left) / sr.width) * 100}%; top: ${((r.top - sr.top) / sr.height) * 100}%; width: ${(r.width / sr.width) * 100}%; height: ${(r.height / sr.height) * 100}%`
            })
          )
        }
        if (hit && top !== Infinity) hit.y = clamp((top - sr.top) / sr.height, 0, 1)
      }
      index++
      at = norm.indexOf(needle, at + needle.length)
    }
  }

  clearSearchMarks(): void {
    this.query = ''
    this.hits = []
    this.current = -1
    this.paintAllHits()
    if (this.searchInput) this.searchInput.value = ''
    this.renderResults()
  }
}

/**
 * Text for matching, with a map back to the original offsets: lower case, ligatures as letters,
 * words hyphenated across lines joined, and any run of white space as one space.
 */
export function normalize(s: string): { text: string; map: number[] } {
  let text = ''
  const map: number[] = []
  let space = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    // "detec-\ntor" → "detector"
    if ((c === '-' || c === '‐') && /\s/.test(s[i + 1] ?? '') && s.slice(i + 1, i + 4).includes('\n') && /\p{L}/u.test(s[i - 1] ?? '')) {
      let j = i + 1
      while (j < s.length && /\s/.test(s[j])) j++
      if (/\p{Ll}/u.test(s[j] ?? '')) {
        i = j - 1
        continue
      }
    }
    if (/\s/.test(c)) {
      if (!space && text) {
        text += ' '
        map.push(i)
      }
      space = true
      continue
    }
    space = false
    const out = unligature(c).toLowerCase()
    for (const ch of out) {
      text += ch
      map.push(i)
    }
  }
  map.push(s.length)
  return { text, map }
}

interface OutlineNode {
  title: string
  dest: string | unknown[] | null
  items?: OutlineNode[]
}

/** Where an outline entry points: a page, and how far down it (a fraction), when the PDF says. */
async function resolveDest(doc: PDFDocumentProxy, dest: string | unknown[] | null): Promise<{ page: number; y?: number } | null> {
  try {
    const d = typeof dest === 'string' ? await doc.getDestination(dest) : dest
    if (!Array.isArray(d) || !d.length) return null
    const ref = d[0]
    const index = typeof ref === 'number' ? ref : ref && typeof ref === 'object' ? await doc.getPageIndex(ref as never) : -1
    if (index < 0) return null
    const page = await doc.getPage(index + 1)
    const vp = page.getViewport({ scale: 1 })
    const kind = (d[1] as { name?: string } | undefined)?.name
    const top = kind === 'XYZ' ? d[3] : kind === 'FitH' || kind === 'FitBH' ? d[2] : null
    if (typeof top !== 'number') return { page: index + 1 }
    const [, y] = vp.convertToViewportPoint(0, top)
    return { page: index + 1, y: clamp(y / vp.height, 0, 1) }
  } catch {
    return null
  }
}

function kindIcon(m: Highlight): string {
  return m.kind === 'highlight' ? 'highlight' : m.kind
}
