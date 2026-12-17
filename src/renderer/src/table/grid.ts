// The table: a virtualised list of the current source's items. Fixed 26px rows, so 10,000 items
// cost the same as 30. Sorting and column widths are remembered in localStorage.
import { authorShort, Item } from '../../../shared/types'
import { AppHost, Mountable } from '../contracts'
import { DRAG_TYPE, copyText, fmtDate, h, icon, plural } from './dom'
import { showMenu } from './menu'
import { chooseAndAdd, quickAdd } from './quick-add'
import './grid.css'

const ROW = 26
const OVERSCAN = 8
const SORT_KEY = 'stacks.table.sort'
const WIDTH_KEY = 'stacks.table.widths'
/** The title column never gets narrower than this; the table scrolls sideways instead. */
const TITLE_MIN = 260
/** Below this much room for titles, the less important columns step out of the way, in this order. */
const TITLE_COMFORT = 300
/** The title gives way to this before the table scrolls sideways. */
const TITLE_FLOOR = 180
/** Below this title width the row chips shorten ("Check details" becomes a "?" slip, as on the shelf). */
const TITLE_ROOMY = 320
const AUTO_HIDE: ColId[] = ['added', 'journal']

type ColId = 'read' | 'star' | 'title' | 'authors' | 'year' | 'journal' | 'added' | 'pdf'
interface Col {
  id: ColId
  label: string
  width: number // px; for title, its minimum (it takes the rest)
  min?: number
  resizable?: boolean
  align?: 'end' | 'center'
  iconHead?: string
  sortVal: (i: Item) => string | number | undefined
}

const COLS: Col[] = [
  { id: 'read', label: 'Read state', width: 22, align: 'center', iconHead: 'dot', sortVal: (i) => (i.read === 'unread' ? 0 : i.read === 'reading' ? 1 : 2) },
  { id: 'star', label: 'Starred', width: 22, align: 'center', iconHead: 'star', sortVal: (i) => (i.starred ? 0 : 1) },
  { id: 'title', label: 'Title', width: TITLE_MIN, sortVal: (i) => i.title },
  { id: 'authors', label: 'Authors', width: 130, min: 60, resizable: true, sortVal: (i) => (i.authors[0] ? `${i.authors[0].family} ${i.authors[0].given ?? ''}` : undefined) },
  { id: 'year', label: 'Year', width: 50, min: 40, resizable: true, align: 'end', sortVal: (i) => i.year },
  { id: 'journal', label: 'Journal', width: 140, min: 60, resizable: true, sortVal: (i) => i.journal || undefined },
  { id: 'added', label: 'Added', width: 90, min: 60, resizable: true, align: 'end', sortVal: (i) => i.added },
  { id: 'pdf', label: 'PDF', width: 30, align: 'center', iconHead: 'pdf', sortVal: (i) => (i.pdf ? 0 : 1) }
]

/** 2026-05-24: compact, sortable at a glance, the same width in every row. */
const isoDay = (iso?: string): string => {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(+d)) return ''
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** A title short enough for the status bar. */
const short = (it: Item): string => {
  const t = it.title || it.key
  return t.length > 60 ? `${t.slice(0, 58).trimEnd()}…` : t
}

const rowId = (key: string): string => `stk-row-${key.replace(/[^\w-]/g, '_')}`

interface RowEl extends HTMLDivElement {
  _item?: Item
  _sel?: boolean
  _idx?: number
}

export const table: Mountable & { focus(): void } = {
  focus: () => undefined,
  mount(root, host) {
    const { store, api } = host
    let sort: { col: ColId; dir: 1 | -1 } = { col: 'added', dir: -1 }
    try {
      const s = JSON.parse(localStorage.getItem(SORT_KEY) ?? 'null')
      if (s && COLS.some((c) => c.id === s.col) && (s.dir === 1 || s.dir === -1)) sort = s
    } catch {
      /* keep the default */
    }
    const widths: Partial<Record<ColId, number>> = JSON.parse(localStorage.getItem(WIDTH_KEY) ?? '{}')

    let rows: Item[] = [] // visible, sorted
    let index = new Map<string, number>() // key -> position in rows
    let sel = new Set<string>()
    let anchor: string | null = null
    let hiddenCols = new Set<ColId>() // auto-hidden while the table is narrow
    let titleMin = TITLE_MIN // shrinks towards TITLE_FLOOR in a narrow table

    // ---------- DOM
    const scroller = h('div.stk-grid', { tabindex: 0, role: 'grid', 'aria-label': 'Papers', 'aria-multiselectable': 'true' })
    const sheet = h('div.stk-grid-sheet')
    const head = h('div.stk-grid-head.stk-grid-cols', { role: 'row' })
    const canvas = h('div.stk-grid-canvas', { role: 'rowgroup' })
    const empty = h('div.stk-grid-empty', { hidden: true })
    sheet.append(head, canvas)
    scroller.append(sheet, empty)
    root.append(scroller)
    table.focus = () => scroller.focus()

    function applyWidths(): void {
      const shown = COLS.filter((c) => !hiddenCols.has(c.id))
      const tpl = shown.map((c) => (c.id === 'title' ? `minmax(${titleMin}px, 1fr)` : `${widths[c.id] ?? c.width}px`)).join(' ')
      const minw = shown.reduce((s, c) => s + (c.id === 'title' ? titleMin : widths[c.id] ?? c.width), 0) + 16
      scroller.style.setProperty('--cols', tpl)
      scroller.style.setProperty('--minw', `${minw}px`)
      scroller.dataset.hide = [...hiddenCols].join(' ')
    }

    /** Hide Added, then Journal, while the titles would get less than TITLE_COMFORT px; bring them back when there's room.
     *  If that isn't enough, the title's minimum gives way down to TITLE_FLOOR before the table scrolls sideways. */
    function fit(): void {
      const avail = scroller.clientWidth - 16
      if (avail <= 0) return
      const hide = new Set<ColId>()
      const fixed = (): number => COLS.reduce((s, c) => (c.id === 'title' || hide.has(c.id) ? s : s + (widths[c.id] ?? c.width)), 0)
      for (const id of AUTO_HIDE) {
        if (avail - fixed() >= TITLE_COMFORT) break
        hide.add(id)
      }
      const room = avail - fixed()
      const min = Math.max(TITLE_FLOOR, Math.min(TITLE_MIN, room))
      scroller.toggleAttribute('data-narrow', room < TITLE_ROOMY)
      if (min === titleMin && hide.size === hiddenCols.size && [...hide].every((id) => hiddenCols.has(id))) return
      hiddenCols = hide
      titleMin = min
      applyWidths()
    }

    function buildHead(): void {
      head.replaceChildren()
      for (const c of COLS) {
        // A column header holding a real button. The buttons stay out of the Tab order (the table is one stop); they're
        // for the pointer, and screen readers still reach them in the header row.
        const th = h('div.stk-grid-th', { role: 'columnheader', 'data-col': c.id })
        const b = h('button.stk-grid-thb', { type: 'button', tabindex: -1, title: `Sort by ${c.label.toLowerCase()}`, 'aria-label': c.iconHead ? c.label : undefined })
        th.append(b)
        if (c.align) th.classList.add(`al-${c.align}`)
        if (c.iconHead) b.append(icon(c.iconHead, `hd-${c.id}`))
        else b.append(h('span.stk-grid-thl', null, c.label))
        if (sort.col === c.id) {
          th.setAttribute('aria-sort', sort.dir === 1 ? 'ascending' : 'descending')
          if (!c.iconHead) b.append(icon(sort.dir === 1 ? 'sortUp' : 'sortDown', 'sort'))
          th.classList.add('sorted')
        }
        b.onclick = () => {
          if (sort.col === c.id) sort.dir = sort.dir === 1 ? -1 : 1
          else sort = { col: c.id, dir: c.id === 'added' || c.id === 'year' ? -1 : 1 }
          localStorage.setItem(SORT_KEY, JSON.stringify(sort))
          buildHead()
          refresh(true)
        }
        if (c.resizable) {
          const grip = h('span.stk-grid-grip', { 'aria-hidden': 'true' })
          grip.onclick = (e) => e.stopPropagation()
          grip.ondblclick = (e) => {
            e.stopPropagation()
            delete widths[c.id]
            localStorage.setItem(WIDTH_KEY, JSON.stringify(widths))
            applyWidths()
            fit()
          }
          grip.onpointerdown = (e) => {
            e.preventDefault()
            e.stopPropagation()
            grip.setPointerCapture(e.pointerId)
            const x0 = e.clientX
            const w0 = widths[c.id] ?? c.width
            document.body.classList.add('stk-resizing')
            grip.onpointermove = (m) => {
              widths[c.id] = Math.max(c.min ?? 40, Math.round(w0 + m.clientX - x0))
              applyWidths()
            }
            grip.onpointerup = () => {
              grip.onpointermove = null
              document.body.classList.remove('stk-resizing')
              localStorage.setItem(WIDTH_KEY, JSON.stringify(widths))
              fit()
            }
          }
          th.append(grip)
        }
        head.append(th)
      }
    }

    // ---------- Data
    function sortRows(list: Item[]): Item[] {
      const col = COLS.find((c) => c.id === sort.col)!
      const dir = sort.dir
      const keyed = list.map((it, i) => ({ it, v: col.sortVal(it), i }))
      keyed.sort((a, b) => {
        const av = a.v
        const bv = b.v
        if (av === undefined || av === '') return bv === undefined || bv === '' ? a.i - b.i : 1
        if (bv === undefined || bv === '') return -1
        const c = typeof av === 'number' && typeof bv === 'number' ? av - bv : collator.compare(String(av), String(bv))
        return c ? c * dir : collator.compare(a.it.title, b.it.title) || a.i - b.i
      })
      return keyed.map((k) => k.it)
    }

    function refresh(keepScroll = true): void {
      rows = sortRows(store.visibleItems())
      index = new Map(rows.map((it, i) => [it.key, i]))
      canvas.style.height = `${rows.length * ROW}px`
      scroller.setAttribute('aria-rowcount', String(rows.length))
      if (!keepScroll) scroller.scrollTop = 0
      for (const r of pool) r._item = undefined
      showEmpty()
      draw()
    }

    function showEmpty(): void {
      const snap = store.snap
      empty.replaceChildren()
      scroller.classList.toggle('no-items', !!snap && !snap.items.length)
      if (!snap || rows.length) {
        empty.hidden = true
        head.hidden = false
        return
      }
      empty.hidden = false
      const s = store.source
      const msg = (title: string, sub?: string | Node, action?: HTMLElement): void => {
        empty.append(h('p.stk-empty-title', null, title))
        if (sub) empty.append(h('p.stk-empty-sub', null, sub))
        if (action) empty.append(action)
      }
      if (!snap.items.length) {
        head.hidden = true
        const btn = (label: string, run: () => void, primary = false): HTMLButtonElement => {
          const b = h(`button.stk-empty-btn${primary ? '.primary' : ''}`, { type: 'button' }, label)
          b.onclick = run
          return b
        }
        const actions = h(
          'div.stk-empty-actions',
          null,
          btn('Add PDFs…', () => void chooseAndAdd(host, 'pdf'), true),
          btn('Import BibTeX…', () => void chooseAndAdd(host, 'bib')),
          btn('Add by DOI (⌘K)', () => quickAdd.open())
        )
        msg('Your library is empty', 'Add PDFs or a BibTeX file, look a paper up by its DOI, or drop PDFs anywhere in this window.', actions)
        return
      }
      head.hidden = false
      const q = store.query.trim()
      // A search inside a collection or another list: say where it looked, and offer the matches elsewhere.
      const elsewhere = q && s.kind !== 'all' ? store.libraryItems().filter((i) => store.matches(i)).length : 0
      if (elsewhere) {
        const name = store.sourceName()
        const show = h('button.stk-link', { type: 'button' }, 'Show in All papers')
        show.onclick = () => {
          store.setSource({ kind: 'all' }) // the query stays
          scroller.focus()
        }
        msg(`No matches for “${q}” in ${name}`, `${plural(elsewhere, 'paper')} in All papers ${elsewhere === 1 ? 'matches' : 'match'}.`, show)
      } else if (q && store.sourceItems().length) {
        const clear = h('button.stk-link', { type: 'button' }, 'Clear search')
        clear.onclick = () => {
          const box = document.getElementById('search') as HTMLInputElement | null
          if (box) box.value = ''
          store.setQuery('')
          scroller.focus()
        }
        msg(`No papers match “${q}”`, 'Search looks in titles, authors, journals, years, tags and DOIs.', clear)
      } else if (s.kind === 'inbox') msg('Nothing in New arrivals', 'New papers and anything an agent proposes wait here until you file them.')
      else if (s.kind === 'collection') msg('Nothing in this collection yet', 'Drag papers from the table onto it in the sidebar, or drop PDFs here (or press ⌘O) to add them straight into it.')
      else if (s.kind === 'unread') msg('Nothing unread', 'Every paper here has been opened.')
      else if (s.kind === 'recent') msg('Nothing read yet', 'Papers you open in the reader show up here.')
      else if (s.kind === 'smart' && s.id === 'starred') msg('No starred papers', 'Click the star beside a paper to keep it here.')
      else if (s.kind === 'smart' && s.id === 'no-pdf') msg('Every paper has its PDF')
      else msg('Nothing here')
    }

    // ---------- Rows (a pool of elements, reused as you scroll)
    const pool: RowEl[] = []

    function makeRow(): RowEl {
      const r = h('div.stk-grid-row.stk-grid-cols', { role: 'row', draggable: 'true' }) as RowEl
      for (const c of COLS) {
        const cell = h('div.stk-grid-td', { role: 'gridcell', 'data-col': c.id })
        if (c.align) cell.classList.add(`al-${c.align}`)
        r.append(cell)
      }
      canvas.append(r)
      return r
    }

    function fill(r: RowEl, it: Item, selected: boolean, i: number): void {
      r._idx = i
      r.style.transform = `translateY(${i * ROW}px)`
      r.setAttribute('aria-rowindex', String(i + 1))
      r.classList.toggle('odd', i % 2 === 1)
      if (r._item === it && r._sel === selected) return
      r._sel = selected
      r.setAttribute('aria-selected', String(selected))
      r.classList.toggle('sel', selected)
      if (r._item === it) return
      r._item = it
      r.dataset.key = it.key
      r.id = rowId(it.key)
      // What a screen reader says as the cursor lands on it: "Title, Authors, Year".
      r.setAttribute('aria-label', [it.title || it.key, it.authors.length ? authorShort(it.authors) : '', it.year ? String(it.year) : ''].filter(Boolean).join(', '))
      r.classList.toggle('proposed', !!it.proposedBy)
      const [read, star, title, authors, year, journal, added, pdf] = r.children as unknown as HTMLElement[]

      read.replaceChildren()
      if (it.read !== 'read') read.append(h(`span.stk-dot.${it.read}`, { title: it.read === 'unread' ? 'Unread. Click to mark read (R)' : 'Reading. Click to mark read (R)' }))
      else read.append(h('span.stk-dot.read', { title: 'Read. Click to mark unread (R)' }))

      star.replaceChildren(icon('star', it.starred ? 'stk-star on' : 'stk-star'))
      star.title = it.starred ? 'Starred. Click to unstar (S)' : 'Click to star (S)'

      title.replaceChildren(h('span.stk-title-text', null, it.title || it.key))
      if (it.retracted) title.append(h('span.stk-mark.retracted', null, 'Retracted'))
      if (it.unverified)
        title.append(
          h(
            'span.stk-mark.unverified',
            { title: 'These details were guessed from the PDF (its file name and document info), not confirmed online. Check them in the details panel.' },
            h('span.stk-mark-long', null, 'Check details'),
            h('span.stk-mark-short', { 'aria-hidden': 'true' }, '?')
          )
        )
      if (it.proposedBy) title.append(h('span.stk-mark', null, `proposed by ${it.proposedBy}`))
      title.title = it.title

      authors.textContent = authorShort(it.authors)
      authors.title = it.authors.map((a) => (a.given ? `${a.given} ${a.family}` : a.family)).join(', ')
      year.textContent = it.year ? String(it.year) : ''
      journal.textContent = it.journal ?? ''
      journal.title = it.journal ?? ''
      added.textContent = isoDay(it.added)
      added.title = fmtDate(it.added)
      pdf.replaceChildren()
      if (it.pdf) {
        pdf.append(icon('pdf', 'stk-pdf'))
        pdf.title = `PDF${it.pdf.pages ? `, ${plural(it.pdf.pages, 'page')}` : ''}`
      } else pdf.title = 'No PDF'
    }

    let raf = 0
    function draw(): void {
      cancelAnimationFrame(raf)
      raf = 0
      const top = Math.max(0, scroller.scrollTop - head.offsetHeight)
      const first = Math.max(0, Math.floor(top / ROW) - OVERSCAN)
      const last = Math.min(rows.length, Math.ceil((top + scroller.clientHeight) / ROW) + OVERSCAN)
      const need = last - first
      while (pool.length < need) pool.push(makeRow())
      for (let j = 0; j < pool.length; j++) {
        const r = pool[j]
        const i = first + j
        if (i < last) {
          r.hidden = false
          fill(r, rows[i], sel.has(rows[i].key), i)
        } else if (!r.hidden) {
          r.hidden = true
          r._item = undefined
        }
      }
      markActive()
    }

    /** Point the grid's aria-activedescendant at the current row, so screen readers follow the cursor. */
    function markActive(): void {
      const cur = store.selection[store.selection.length - 1]
      const r = cur ? pool.find((p) => !p.hidden && p._item?.key === cur) : undefined
      if (r) scroller.setAttribute('aria-activedescendant', r.id)
      else scroller.removeAttribute('aria-activedescendant')
    }
    scroller.addEventListener('scroll', () => {
      if (!raf) raf = requestAnimationFrame(draw)
    })
    new ResizeObserver(() => {
      fit()
      draw()
    }).observe(scroller)

    function scrollIntoView(key: string): void {
      const i = index.get(key)
      if (i === undefined) return
      const headH = head.offsetHeight
      const y = i * ROW + headH
      if (y - headH < scroller.scrollTop) scroller.scrollTop = y - headH
      else if (y + ROW > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = y + ROW - scroller.clientHeight
    }

    // ---------- Selection
    function select(keys: string[], focusKey?: string): void {
      store.select(keys)
      if (focusKey) scrollIntoView(focusKey)
    }

    function rangeTo(key: string): string[] {
      const a = index.get(anchor ?? key) ?? 0
      const b = index.get(key) ?? 0
      const [lo, hi] = a <= b ? [a, b] : [b, a]
      const keys = rows.slice(lo, hi + 1).map((r) => r.key)
      // The clicked (or moved-to) row is the current one, so it goes last.
      return [...keys.filter((k) => k !== key), key]
    }

    const rowOf = (t: EventTarget | null): RowEl | null => (t instanceof Element ? (t.closest('.stk-grid-row') as RowEl | null) : null)
    let pendingSingle: string | null = null

    /** The read dot or star under the pointer, if it's close enough to mean it (within 8px of its centre). A click
     *  elsewhere in those narrow cells just selects the row. */
    function toggleAt(e: MouseEvent): { it: Item; col: 'read' | 'star' } | null {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return null
      const r = rowOf(e.target)
      const cell = (e.target as Element).closest<HTMLElement>('.stk-grid-td')
      const col = cell?.dataset.col
      if (!r?._item || (col !== 'read' && col !== 'star')) return null
      const mark = cell!.firstElementChild
      if (!mark) return null
      const b = mark.getBoundingClientRect()
      if (Math.hypot(e.clientX - (b.left + b.width / 2), e.clientY - (b.top + b.height / 2)) > 8) return null
      return { it: r._item, col }
    }
    let pendingToggle: { key: string; col: 'read' | 'star' } | null = null

    canvas.addEventListener('mousedown', (e) => {
      const r = rowOf(e.target)
      if (!r?._item || e.button !== 0) return
      const it = r._item
      const mod = e.metaKey || e.ctrlKey
      // The dot and star toggle on click (below), so pressing and sliding off cancels, like a button.
      const t = toggleAt(e)
      pendingToggle = t ? { key: t.it.key, col: t.col } : null
      if (t) {
        e.preventDefault()
        return
      }
      scroller.focus({ preventScroll: true })
      pendingSingle = null
      if (e.shiftKey && anchor) select(rangeTo(it.key))
      else if (mod) {
        anchor = it.key
        select(sel.has(it.key) ? store.selection.filter((k) => k !== it.key) : [...store.selection.filter((k) => k !== it.key), it.key])
      } else if (sel.has(it.key) && sel.size > 1) {
        pendingSingle = it.key // may be the start of a drag of the whole selection
      } else {
        anchor = it.key
        select([it.key])
      }
    })
    canvas.addEventListener('click', (e) => {
      const t = toggleAt(e)
      const was = pendingToggle
      pendingToggle = null
      if (t && was && was.key === t.it.key && was.col === t.col) {
        if (t.col === 'read') void toggleRead([t.it])
        else void toggleStar([t.it])
        return
      }
      if (pendingSingle) {
        anchor = pendingSingle
        select([pendingSingle])
        pendingSingle = null
      }
    })
    canvas.addEventListener('dblclick', (e) => {
      const r = rowOf(e.target)
      const cell = (e.target as Element).closest<HTMLElement>('.stk-grid-td')
      if (r?._item && !toggleAt(e)) host.openReader(r._item.key)
    })
    canvas.addEventListener('contextmenu', (e) => {
      const r = rowOf(e.target)
      if (!r?._item) return
      e.preventDefault()
      if (!sel.has(r._item.key)) {
        anchor = r._item.key
        select([r._item.key])
      }
      rowMenu(e.clientX, e.clientY)
    })

    // Drag rows out (onto sidebar collections and tags).
    const ghost = h('div.stk-drag-ghost')
    document.body.append(ghost)
    canvas.addEventListener('dragstart', (e) => {
      const r = rowOf(e.target)
      if (!r?._item || !e.dataTransfer) return
      pendingSingle = null
      let keys = store.selection
      if (!sel.has(r._item.key)) {
        anchor = r._item.key
        select([r._item.key])
        keys = [r._item.key]
      }
      e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(keys))
      e.dataTransfer.setData('text/plain', keys.map((k) => `\\cite{${k}}`).join(''))
      e.dataTransfer.effectAllowed = 'copy'
      ghost.textContent = keys.length === 1 ? store.item(keys[0])?.title ?? keys[0] : plural(keys.length, 'paper')
      e.dataTransfer.setDragImage(ghost, 12, 12)
    })

    function rowMenu(x: number, y: number): void {
      const keys = [...store.selection]
      const items = keys.map((k) => store.item(k)).filter((i): i is Item => !!i)
      if (!items.length) return
      const one = items.length === 1 ? items[0] : null
      const allRead = items.every((i) => i.read === 'read')
      const allStar = items.every((i) => i.starred)
      showMenu(
        x,
        y,
        [
          ...(one ? [{ label: 'Open', run: () => host.openReader(one.key), disabled: !one.pdf, shortcut: '↩' }] : []),
          ...(one ? [{ label: 'Show in Finder', run: () => void api.reveal(one.key) }] : []),
          ...(one ? (['sep'] as const) : []),
          { label: allRead ? 'Mark as unread' : 'Mark as read', run: () => void toggleRead(items), shortcut: 'R' },
          { label: allStar ? 'Unstar' : 'Star', run: () => void toggleStar(items), shortcut: 'S' },
          ...(items.some((i) => i.inbox && !i.proposedBy) ? [{ label: 'Move out of New arrivals', run: () => bulk(items.filter((i) => !i.proposedBy), { inbox: false }) }] : []),
          'sep',
          { label: one ? `Copy \\cite{${one.key}}` : `Copy \\cite{…} for ${items.length}`, run: () => void copyCite(keys), shortcut: '⌘C' },
          { label: 'Copy BibTeX', run: () => void copyBibtex(keys), shortcut: '⇧⌘C' },
          'sep',
          { label: 'Move to Trash…', run: () => void host.trashItems(keys), danger: true, shortcut: '⌘⌫' }
        ],
        scroller
      )
    }

    async function bulk(items: Item[], patch: Partial<Item>): Promise<void> {
      if (items.length) await api.updateItems(items.map((i) => i.key), patch)
    }

    /** Put each item's field back as it was (grouped, so it's one call per old value). */
    async function restore<K extends 'read' | 'starred'>(before: [string, Item[K]][], field: K): Promise<void> {
      const groups = new Map<Item[K], string[]>()
      for (const [k, v] of before) groups.set(v, [...(groups.get(v) ?? []), k])
      for (const [v, keys] of groups) await api.updateItems(keys, { [field]: v ?? (field === 'starred' ? false : 'unread') } as Partial<Item>)
    }

    const named = (items: Item[]): string => (items.length === 1 ? `“${short(items[0])}”` : plural(items.length, 'paper'))

    async function toggleRead(items: Item[]): Promise<void> {
      if (!items.length) return
      const to = items.every((i) => i.read === 'read') ? 'unread' : 'read'
      const before = items.map((i): [string, Item['read']] => [i.key, i.read])
      await bulk(items, { read: to })
      host.status(`Marked ${named(items)} as ${to}.`, { undo: () => restore(before, 'read') })
    }

    async function toggleStar(items: Item[]): Promise<void> {
      if (!items.length) return
      const on = !items.every((i) => i.starred)
      const before = items.map((i): [string, Item['starred']] => [i.key, !!i.starred])
      await bulk(items, { starred: on })
      host.status(`${on ? 'Starred' : 'Unstarred'} ${named(items)}.`, { undo: () => restore(before, 'starred') })
    }

    async function copyCite(keys: string[]): Promise<void> {
      if (!keys.length) return
      const t = `\\cite{${keys.join(',')}}`
      if (await copyText(t)) host.status(`Copied ${t}`)
    }

    async function copyBibtex(keys: string[]): Promise<void> {
      if (!keys.length) return
      if (await copyText(await api.exportBibtex(keys))) host.status(`Copied BibTeX for ${plural(keys.length, 'paper')}.`)
    }

    const selectedItems = (): Item[] => store.selection.map((k) => store.item(k)).filter((i): i is Item => !!i)

    // ---------- Keyboard
    function onKey(e: KeyboardEvent): boolean {
      const mod = e.metaKey || e.ctrlKey
      const cur = store.selection[store.selection.length - 1]
      const ci = cur !== undefined ? index.get(cur) ?? -1 : -1
      const page = Math.max(1, Math.floor(scroller.clientHeight / ROW) - 1)
      const move = (to: number): void => {
        if (!rows.length) return
        const k = rows[Math.max(0, Math.min(rows.length - 1, to))].key
        if (e.shiftKey) {
          if (!anchor) anchor = cur ?? k
          select(rangeTo(k), k)
        } else {
          anchor = k
          select([k], k)
        }
      }
      if (e.key === 'ArrowDown') move(mod ? rows.length - 1 : ci < 0 ? 0 : ci + 1)
      else if (e.key === 'ArrowUp') move(mod ? 0 : ci < 0 ? rows.length - 1 : ci - 1)
      else if (e.key === 'Home') move(0)
      else if (e.key === 'End') move(rows.length - 1)
      else if (e.key === 'PageDown') move(ci + page)
      else if (e.key === 'PageUp') move(ci - page)
      else if (mod && e.key.toLowerCase() === 'a') select(rows.map((r) => r.key))
      else if (mod && (e.key === 'Backspace' || e.key === 'Delete') && store.selection.length) void host.trashItems([...store.selection])
      else if (mod && !e.altKey && e.key.toLowerCase() === 'c' && store.selection.length && !textSelected()) {
        if (e.shiftKey) void copyBibtex([...store.selection])
        else void copyCite([...store.selection])
      } else if (!mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's' && store.selection.length) void toggleStar(selectedItems())
      else if (!mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'r' && store.selection.length) void toggleRead(selectedItems())
      else if (e.key === 'Enter' && cur) host.openReader(cur)
      else if (e.key === 'Escape' && store.selection.length) select([])
      else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
        const r = cur && pool.find((p) => p._item?.key === cur && !p.hidden)
        const box = (r || scroller).getBoundingClientRect()
        rowMenu(box.left + 40, box.top + ROW)
      } else return false
      e.preventDefault()
      return true
    }
    const textSelected = (): boolean => !!window.getSelection()?.toString()
    scroller.addEventListener('keydown', (e) => {
      if (onKey(e)) e.stopPropagation()
    })
    // With nothing focused, the arrow keys still drive the table, like Finder.
    window.addEventListener('keydown', (e) => {
      if (store.view !== 'table' || root.hidden) return
      if (document.activeElement && document.activeElement !== document.body) return
      const mod = e.metaKey || e.ctrlKey
      if (/^(Arrow(Up|Down)|Home|End|PageUp|PageDown|Enter)$/.test(e.key) || (mod && /^(a|c|Backspace|Delete)$/i.test(e.key)) || (!mod && /^[sr]$/i.test(e.key))) {
        if (onKey(e)) scroller.focus({ preventScroll: true })
      }
    })

    // ---------- Wiring
    let lastSource = JSON.stringify(store.source)
    store.on('snapshot', () => refresh(true))
    store.on('filter', () => {
      const s = JSON.stringify(store.source)
      const changed = s !== lastSource
      lastSource = s
      refresh(!changed)
      // A new list or a new search: keep only the selected papers it still shows, so actions never touch hidden ones.
      const keep = store.selection.filter((k) => index.has(k))
      if (keep.length !== store.selection.length) store.select(keep)
    })
    store.on('selection', () => {
      sel = new Set(store.selection)
      if (!store.selection.length) anchor = null
      else if (!anchor || !sel.has(anchor)) anchor = store.selection[0]
      const cur = store.selection[store.selection.length - 1]
      if (cur && !root.hidden && document.activeElement !== scroller) scrollIntoView(cur)
      draw()
    })
    store.on('view', () => {
      if (store.view === 'table') requestAnimationFrame(draw)
    })

    applyWidths()
    fit()
    buildHead()
    refresh(false)
    // For trying the table with a big library in the browser build: __stacksStore.setSnapshot(...)
    if (import.meta.env.DEV) (window as unknown as { __stacksStore: unknown }).__stacksStore = store
  }
}
