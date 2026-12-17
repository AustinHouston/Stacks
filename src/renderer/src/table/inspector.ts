// The inspector: the current item's metadata, notes, highlights and file; or bulk actions for a
// multi-selection. Edits are debounced into api.updateItem; a field being typed in is never
// overwritten by an incoming snapshot.
import { Highlight, Item, ItemType, Person, ReadState } from '../../../shared/types'
import { AppHost, Mountable } from '../contracts'
import { copyText, debounce, fmtDate, fmtSize, h, icon, plural } from './dom'
import './inspector.css'

const TYPES: [ItemType, string][] = [
  ['article', 'Journal article'],
  ['inproceedings', 'Conference paper'],
  ['preprint', 'Preprint'],
  ['book', 'Book'],
  ['incollection', 'Book chapter'],
  ['thesis', 'Thesis'],
  ['report', 'Report'],
  ['misc', 'Other']
]

const personLine = (p: Person): string => (p.given ? `${p.family}, ${p.given}` : p.family)
function parseAuthors(text: string): Person[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      if (l.includes(',')) {
        const [family, ...rest] = l.split(',')
        const given = rest.join(',').trim()
        return given ? { family: family.trim(), given } : { family: family.trim() }
      }
      const words = l.split(/\s+/)
      if (words.length === 1) return { family: l }
      return { family: words.pop()!, given: words.join(' ') }
    })
}

function autosize(ta: HTMLTextAreaElement): void {
  ta.style.height = 'auto'
  ta.style.height = `${ta.scrollHeight}px`
}

export const inspector: Mountable = {
  mount(root, host) {
    const { store, api } = host
    root.classList.add('stk-insp')

    // ---------- Pending edits, per item key, so switching items never drops typing.
    const pending = new Map<string, Partial<Item>>()
    const save = debounce(() => flushEdits(), 450)
    function edit(key: string, patch: Partial<Item>): void {
      pending.set(key, { ...pending.get(key), ...patch })
      save()
    }
    function flushEdits(): void {
      save.cancel()
      for (const [key, patch] of pending) {
        pending.delete(key)
        api.updateItem(key, patch).catch((err) => host.status(`Couldn't save: ${(err as Error).message}`))
      }
    }
    const isPending = (key: string, field: keyof Item): boolean => !!pending.get(key) && field in pending.get(key)!

    // Notes: one debounced writer, keyed by item.
    let notesDirty: { key: string; text: string } | null = null
    const saveNotes = debounce(() => flushNotes(), 700)
    function flushNotes(): void {
      saveNotes.cancel()
      const n = notesDirty
      if (!n) return
      notesDirty = null
      api.setNotes(n.key, n.text).then(
        () => (noteState.textContent = 'Saved'),
        (err) => host.status(`Couldn't save the notes: ${(err as Error).message}`)
      )
    }
    let noteState: HTMLElement = h('span')
    window.addEventListener('beforeunload', () => {
      flushEdits()
      flushNotes()
    })

    // ---------- Render
    let shownKey: string | null = null // the single item rendered, or null
    let shownMode: 'none' | 'one' | 'many' = 'none'
    let syncers: ((it: Item) => void)[] = []

    function render(): void {
      const sel = store.selection
      const mode = sel.length === 0 ? 'none' : sel.length === 1 ? 'one' : 'many'
      const cur = store.current
      if (mode === 'one' && cur && shownMode === 'one' && shownKey === cur.key) {
        for (const s of syncers) s(cur)
        return
      }
      flushEdits()
      flushNotes()
      syncers = []
      shownMode = mode
      shownKey = mode === 'one' && cur ? cur.key : null
      root.replaceChildren()
      root.scrollTop = 0
      if (mode === 'one' && cur) renderOne(cur)
      else if (mode === 'many') renderMany()
      else renderNone()
    }

    function renderNone(): void {
      const n = store.visibleItems().length
      root.append(
        h('div.stk-insp-none', null, h('p.stk-insp-none-title', null, 'No paper selected'), h('p.stk-insp-none-sub', null, n ? 'Select a paper to see its details, notes and highlights.' : 'Papers you add appear in the table.'))
      )
    }

    // ---------- One item
    function renderOne(first: Item): void {
      const key = first.key
      const live = (): Item => store.item(key) ?? first

      // Banner: proposal, or a new arrival waiting in the Inbox.
      const banner = h('div.stk-insp-bannerslot')
      root.append(banner)
      syncers.push((it) => {
        banner.replaceChildren()
        if (it.proposedBy) {
          const keep = h('button.stk-btn.primary', { type: 'button' }, 'Keep')
          const discard = h('button.stk-btn', { type: 'button' }, 'Discard')
          keep.onclick = async () => {
            await api.acceptProposal([key])
            host.status(`Kept “${it.title}”. It's in the Inbox until you file it.`)
          }
          discard.onclick = async () => {
            await api.rejectProposal([key])
            host.status(`Discarded ${it.proposedBy}'s proposal “${it.title}”.`)
          }
          banner.append(
            h('div.stk-banner', null, h('div.stk-banner-text', null, h('strong', null, `Proposed by ${it.proposedBy}`), h('span', null, 'Not in your library until you keep it.')), h('div.stk-banner-actions', null, keep, discard))
          )
        } else if (it.inbox) {
          const done = h('button.stk-btn.primary', { type: 'button' }, 'Done — move out of Inbox')
          done.onclick = async () => {
            await api.updateItem(key, { inbox: false })
            host.status('Moved out of the Inbox.')
          }
          banner.append(h('div.stk-banner.quiet', null, h('div.stk-banner-text', null, h('strong', null, 'New arrival'), h('span', null, 'Waiting in the Inbox.')), h('div.stk-banner-actions', null, done)))
        }
      })

      // Title and star
      const head = h('div.stk-insp-head')
      const title = h('textarea.stk-insp-title', { rows: 1, spellcheck: 'true', 'aria-label': 'Title', placeholder: 'Untitled' })
      title.value = first.title
      title.oninput = () => {
        autosize(title)
        edit(key, { title: title.value.replace(/\s*\n\s*/g, ' ') })
      }
      title.onkeydown = (e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          title.blur()
        }
      }
      title.onblur = flushEdits
      const star = h('button.stk-insp-star', { type: 'button' }, icon('star'))
      star.onclick = () => api.updateItem(key, { starred: !live().starred })
      head.append(title, star)
      root.append(head)
      requestAnimationFrame(() => autosize(title))
      syncers.push((it) => {
        if (document.activeElement !== title && !isPending(key, 'title') && title.value !== it.title) {
          title.value = it.title
          autosize(title)
        }
        star.classList.toggle('on', !!it.starred)
        star.setAttribute('aria-pressed', String(!!it.starred))
        star.title = it.starred ? 'Unstar' : 'Star'
        star.setAttribute('aria-label', 'Starred')
      })

      // Authors, one per line
      const authors = h('textarea.stk-insp-authors', { rows: 1, spellcheck: 'false', 'aria-label': 'Authors, one per line as Family, Given', placeholder: 'Authors (Family, Given), one per line' })
      authors.value = first.authors.map(personLine).join('\n')
      authors.oninput = () => {
        autosize(authors)
        edit(key, { authors: parseAuthors(authors.value) })
      }
      authors.onblur = () => {
        flushEdits()
        authors.classList.remove('open')
        autosize(authors)
      }
      authors.onfocus = () => {
        authors.classList.add('open')
        autosize(authors)
      }
      const authorsSummary = h('button.stk-insp-authsum', { type: 'button', title: 'Edit authors' })
      authorsSummary.onclick = () => {
        authorsSummary.hidden = true
        authors.hidden = false
        authors.focus()
      }
      authors.addEventListener('blur', () => {
        authorsSummary.hidden = false
        authors.hidden = true
      })
      authors.hidden = true
      root.append(h('div.stk-insp-authwrap', null, authorsSummary, authors))
      syncers.push((it) => {
        const names = it.authors.map((a) => (a.given ? `${a.given} ${a.family}` : a.family))
        authorsSummary.textContent = names.length ? (names.length > 6 ? `${names.slice(0, 5).join(', ')} and ${names.length - 5} more` : names.join(', ')) : 'Add authors'
        authorsSummary.classList.toggle('empty', !names.length)
        if (document.activeElement !== authors && !isPending(key, 'authors')) authors.value = it.authors.map(personLine).join('\n')
      })

      // Read state, rating
      const seg = h('div.stk-seg', { role: 'radiogroup', 'aria-label': 'Read state' })
      const segBtns = (['unread', 'reading', 'read'] as ReadState[]).map((r) => {
        const b = h('button', { type: 'button', role: 'radio' }, r[0].toUpperCase() + r.slice(1))
        b.onclick = () => api.updateItem(key, { read: r })
        seg.append(b)
        return [r, b] as const
      })
      const rating = h('div.stk-rating', { role: 'radiogroup', 'aria-label': 'Rating' })
      const rateBtns = [1, 2, 3, 4, 5].map((n) => {
        const b = h('button', { type: 'button', role: 'radio', title: plural(n, 'star'), 'aria-label': plural(n, 'star') }, icon('star'))
        b.onclick = () => api.updateItem(key, { rating: live().rating === n ? 0 : n })
        rating.append(b)
        return b
      })
      root.append(h('div.stk-insp-state', null, seg, rating))
      syncers.push((it) => {
        for (const [r, b] of segBtns) b.setAttribute('aria-checked', String(it.read === r))
        rateBtns.forEach((b, i) => {
          b.classList.toggle('on', (it.rating ?? 0) > i)
          b.setAttribute('aria-checked', String(it.rating === i + 1))
        })
      })

      // Details
      const det = section('Details')
      const grid = h('div.stk-fields')
      det.append(grid)
      const field = (label: string, control: HTMLElement): void => {
        const id = `stk-f-${label.toLowerCase().replace(/\W+/g, '-')}`
        control.id = id
        grid.append(h('label.stk-f-label', { for: id }, label), control)
      }
      const typeSel = h('select.stk-f-input')
      for (const [v, l] of TYPES) typeSel.append(h('option', { value: v }, l))
      typeSel.onchange = () => api.updateItem(key, { type: typeSel.value as ItemType })
      field('Type', typeSel)
      syncers.push((it) => (typeSel.value = it.type))

      const text = (label: string, f: 'year' | 'journal' | 'volume' | 'issue' | 'pages', placeholder = ''): void => {
        const input =
          f === 'journal'
            ? (h('textarea.stk-f-input.wrap', { rows: 1, spellcheck: 'false', placeholder }) as HTMLTextAreaElement)
            : h('input.stk-f-input', { type: 'text', spellcheck: 'false', placeholder, inputmode: f === 'year' ? 'numeric' : undefined })
        const fit = (): void => {
          if (input instanceof HTMLTextAreaElement) autosize(input)
        }
        const val = (it: Item): string => (it[f] === undefined ? '' : String(it[f]))
        input.value = val(first)
        requestAnimationFrame(fit)
        input.oninput = () => {
          fit()
          const v = input.value.replace(/\s*\n\s*/g, ' ').trim()
          if (f === 'year') {
            const y = parseInt(v, 10)
            edit(key, { year: v && !isNaN(y) ? y : undefined })
          } else edit(key, { [f]: v || undefined })
        }
        input.onblur = flushEdits
        input.onkeydown = (e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            input.blur()
          }
          if (e.key === 'Escape') {
            input.value = val(live())
            pending.get(key) && delete pending.get(key)![f]
            input.blur()
          }
        }
        field(label, input)
        syncers.push((it) => {
          if (document.activeElement !== input && !isPending(key, f) && input.value !== val(it)) {
            input.value = val(it)
            fit()
          }
        })
      }
      text('Year', 'year', '–')
      text(first.type === 'book' ? 'Publisher' : 'Journal', 'journal', '–')
      text('Volume', 'volume', '–')
      text('Issue', 'issue', '–')
      text('Pages', 'pages', '–')

      const linkRow = (label: string, get: (it: Item) => string | undefined, href: (v: string) => string): void => {
        const a = h('a.stk-f-link', { target: '_blank', rel: 'noopener noreferrer' })
        const lab = h('span.stk-f-label', null, label)
        grid.append(lab, a)
        syncers.push((it) => {
          const v = get(it)
          lab.hidden = a.hidden = !v
          if (v) {
            a.href = href(v)
            a.replaceChildren(h('span', null, v), icon('external'))
            a.title = `Open ${href(v)} in your browser`
          }
        })
      }
      linkRow('DOI', (it) => it.doi, (v) => `https://doi.org/${v}`)
      linkRow('arXiv', (it) => it.arxiv, (v) => `https://arxiv.org/abs/${v}`)
      linkRow('URL', (it) => (it.doi || it.arxiv ? undefined : it.url), (v) => v)
      linkRow('Published', (it) => it.publishedVersion, (v) => `https://doi.org/${v}`)

      const keyBtn = h('button.stk-citekey', { type: 'button', title: `Copy \\cite{${key}}` }, h('code', null, key), icon('copy'))
      keyBtn.onclick = async () => {
        if (await copyText(`\\cite{${key}}`)) host.status(`Copied \\cite{${key}}`)
      }
      grid.append(h('span.stk-f-label', null, 'Cite key'), keyBtn)

      const addedVal = h('span.stk-f-static')
      grid.append(h('span.stk-f-label', null, 'Added'), addedVal)
      syncers.push((it) => (addedVal.textContent = fmtDate(it.added)))

      // Retraction notice, when known
      const retract = h('div.stk-insp-retracted', { hidden: true }, icon('alert'), h('span', null, 'This paper has been retracted.'))
      det.prepend(retract)
      syncers.push((it) => (retract.hidden = !it.retracted))

      // Tags
      const tagsSec = section('Tags')
      const tagChips = h('div.stk-chips')
      const tagInput = h('input.stk-chip-input', { type: 'text', placeholder: 'Add tag', 'aria-label': 'Add a tag', list: 'stk-tag-list', spellcheck: 'false' })
      const tagList = h('datalist', { id: 'stk-tag-list' })
      tagInput.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ',') {
          e.preventDefault()
          const t = tagInput.value.trim().replace(/,$/, '')
          tagInput.value = ''
          const it = live()
          if (t && !it.tags.includes(t)) api.updateItem(key, { tags: [...it.tags, t] })
        } else if (e.key === 'Backspace' && !tagInput.value) {
          const it = live()
          if (it.tags.length) api.updateItem(key, { tags: it.tags.slice(0, -1) })
        } else if (e.key === 'Escape') {
          tagInput.value = ''
          tagInput.blur()
        }
      }
      tagsSec.append(tagChips, tagList)
      syncers.push((it) => {
        tagChips.replaceChildren(
          ...it.tags.map((t) =>
            chip(t, `Remove tag ${t}`, () => api.updateItem(key, { tags: live().tags.filter((x) => x !== t) }), () => store.setSource({ kind: 'tag', tag: t }))
          ),
          tagInput
        )
        const all = new Set<string>()
        for (const i of store.snap?.items ?? []) for (const t of i.tags) all.add(t)
        tagList.replaceChildren(...[...all].filter((t) => !it.tags.includes(t)).sort().map((t) => h('option', { value: t })))
      })

      // Collections
      const colSec = section('Collections')
      const colChips = h('div.stk-chips')
      colSec.append(colChips)
      syncers.push((it) => {
        const cols = store.snap?.collections ?? []
        const chips = it.collections
          .map((id) => cols.find((c) => c.id === id))
          .filter((c): c is NonNullable<typeof c> => !!c)
          .map((c) => chip(c.name, `Remove from ${c.name}`, () => api.updateItem(key, { collections: live().collections.filter((x) => x !== c.id) }), () => store.setSource({ kind: 'collection', id: c.id })))
        const rest = cols.filter((c) => !it.collections.includes(c.id))
        const add = collectionPicker(rest, (id) => api.updateItem(key, { collections: [...live().collections, id] }))
        colChips.replaceChildren(...chips, ...(add ? [add] : []))
      })

      // Notes
      const notesSec = section('Notes')
      noteState = h('span.stk-sec-aside')
      notesSec.previousElementSibling?.append(noteState)
      const notes = h('textarea.stk-notes', { 'aria-label': 'Notes (Markdown)', placeholder: 'Notes in Markdown. They are saved beside the paper as notes.md.', spellcheck: 'true' })
      notes.oninput = () => {
        notesDirty = { key, text: notes.value }
        noteState.textContent = 'Editing'
        saveNotes()
      }
      notes.onblur = flushNotes
      notesSec.append(notes)
      const loadNotes = (): void => {
        api.getNotes(key).then((md) => {
          if (shownKey !== key || document.activeElement === notes || notesDirty?.key === key) return
          if (notes.value !== md) notes.value = md
        })
      }
      loadNotes()

      // Highlights
      const hlSec = section('Highlights')
      const hlCount = h('span.stk-sec-aside')
      hlSec.previousElementSibling?.append(hlCount)
      const hlList = h('div.stk-hl-list')
      hlSec.append(hlList)
      const loadHighlights = (): void => {
        api.getHighlights(key).then((hs) => {
          if (shownKey !== key) return
          renderHighlights(hs, hlList, hlCount, key)
        })
      }
      loadHighlights()

      // File
      const fileSec = section('File')
      const fileBody = h('div.stk-file')
      fileSec.append(fileBody)
      syncers.push((it) => {
        fileBody.replaceChildren()
        if (it.pdf) {
          const open = h('button.stk-btn', { type: 'button' }, 'Open')
          open.onclick = () => host.openReader(key)
          const reveal = h('button.stk-btn.ghost', { type: 'button' }, 'Show in Finder')
          reveal.onclick = () => void api.reveal(key)
          const bits = [it.pdf.pages ? plural(it.pdf.pages, 'page') : '', fmtSize(it.pdf.size), it.lastPage && it.read !== 'read' ? `stopped on page ${it.lastPage}` : ''].filter(Boolean)
          fileBody.append(h('div.stk-file-line', null, icon('pdf'), h('span', null, 'PDF'), h('span.stk-muted', null, bits.join(' · '))), h('div.stk-file-actions', null, open, reveal))
        } else {
          fileBody.append(h('div.stk-file-line.none', null, icon('nopdf'), h('span.stk-muted', null, 'No PDF yet. Drop one on the window to attach it.')))
        }
      })

      // Abstract, when there is one
      const absSec = section('Abstract')
      const abs = h('p.stk-abstract')
      absSec.append(abs)
      syncers.push((it) => {
        abs.textContent = it.abstract ?? ''
        absSec.parentElement!.hidden = !it.abstract
      })

      for (const s of syncers) s(first)

      // Re-read notes and highlights when files change under us (agents, the reader).
      refreshSide = () => {
        loadHighlights()
        loadNotes()
      }
    }
    let refreshSide: (() => void) | null = null

    function section(title: string): HTMLElement {
      const body = h('div.stk-sec-body')
      root.append(h('section.stk-sec', null, h('h3.stk-sec-head', null, h('span', null, title)), body))
      return body
    }

    function chip(label: string, removeLabel: string, onRemove: () => void, onOpen?: () => void): HTMLElement {
      const c = h('span.stk-chip')
      const name = h('button.stk-chip-name', { type: 'button', title: onOpen ? `Show ${label}` : undefined }, label)
      if (onOpen) name.onclick = onOpen
      const x = h('button.stk-chip-x', { type: 'button', 'aria-label': removeLabel, title: removeLabel }, icon('x'))
      x.onclick = onRemove
      c.append(name, x)
      return c
    }

    function collectionPicker(options: { id: string; name: string }[], onPick: (id: string) => void, label = 'Add to collection…'): HTMLSelectElement | null {
      if (!options.length) return null
      const s = h('select.stk-chip-add', { 'aria-label': label })
      s.append(h('option', { value: '' }, label), ...options.map((c) => h('option', { value: c.id }, c.name)))
      s.onchange = () => {
        if (s.value) onPick(s.value)
        s.value = ''
      }
      return s
    }

    function renderHighlights(hs: Highlight[], list: HTMLElement, count: HTMLElement, key: string): void {
      const kept = hs.filter((x) => !x.proposed)
      count.textContent = hs.length ? String(hs.length) : ''
      list.replaceChildren()
      if (!hs.length) {
        list.append(h('p.stk-muted.stk-hl-none', null, 'No highlights yet. Select text in the reader to make one.'))
        return
      }
      const sorted = [...hs].sort((a, b) => a.page - b.page)
      for (const x of sorted.slice(0, 8)) {
        const b = h('button.stk-hl', { type: 'button', title: `Open at page ${x.page}` })
        b.append(h('span.stk-hl-text', null, x.text || x.note || `(${x.kind})`), h('span.stk-hl-page', null, `p. ${x.page}`))
        if (x.proposed) b.append(h('span.stk-mark', null, `proposed by ${x.by ?? 'an agent'}`))
        b.onclick = () => host.openReader(key)
        list.append(b)
      }
      if (sorted.length > 8) list.append(h('p.stk-muted.stk-hl-more', null, `and ${sorted.length - 8} more in the reader`))
      if (kept.length !== hs.length) count.textContent = `${hs.length} (${hs.length - kept.length} proposed)`
    }

    // ---------- Many items
    function renderMany(): void {
      const items = store.selection.map((k) => store.item(k)).filter((i): i is Item => !!i)
      const keys = items.map((i) => i.key)
      root.append(h('div.stk-insp-head.many', null, h('h2.stk-insp-count', null, plural(items.length, 'paper'))))
      const list = h('ul.stk-many-list')
      for (const it of items.slice(-6).reverse()) list.append(h('li', null, it.title))
      if (items.length > 6) list.append(h('li.stk-muted', null, `and ${items.length - 6} more`))
      root.append(list)

      const sec = section('Actions')
      const acts = h('div.stk-bulk')
      sec.append(acts)
      const btn = (label: string, run: () => Promise<unknown> | void, cls = 'stk-btn'): HTMLButtonElement => {
        const b = h(`button.${cls.split(' ').join('.')}` as 'button', { type: 'button' }, label)
        b.onclick = async () => {
          b.disabled = true
          try {
            await run()
          } finally {
            b.disabled = false
          }
        }
        acts.append(b)
        return b
      }
      const each = async (patch: (i: Item) => Partial<Item> | null, done: string): Promise<void> => {
        // Items that get the same patch go in one bulk call (one snapshot, not one per paper).
        const groups = new Map<string, { patch: Partial<Item>; keys: string[] }>()
        for (const i of items) {
          const p = patch(store.item(i.key) ?? i)
          if (!p) continue
          const sig = JSON.stringify(p)
          if (!groups.has(sig)) groups.set(sig, { patch: p, keys: [] })
          groups.get(sig)!.keys.push(i.key)
        }
        let n = 0
        for (const g of groups.values()) {
          await api.updateItems(g.keys, g.patch)
          n += g.keys.length
        }
        host.status(done.replace('{n}', plural(n, 'paper')))
      }

      const proposed = items.filter((i) => i.proposedBy)
      if (proposed.length) {
        btn(`Keep ${proposed.length === items.length ? 'all' : plural(proposed.length, 'proposal')}`, async () => {
          await api.acceptProposal(proposed.map((i) => i.key))
          host.status(`Kept ${plural(proposed.length, 'proposal')}.`)
        }, 'stk-btn primary')
        btn(`Discard ${proposed.length === items.length ? 'all' : plural(proposed.length, 'proposal')}`, async () => {
          await api.rejectProposal(proposed.map((i) => i.key))
          host.status(`Discarded ${plural(proposed.length, 'proposal')}.`)
        })
      }
      const inbox = items.filter((i) => i.inbox && !i.proposedBy)
      if (inbox.length) btn('Done — move out of Inbox', () => each((i) => (i.inbox && !i.proposedBy ? { inbox: false } : null), 'Moved {n} out of the Inbox.'), proposed.length ? 'stk-btn' : 'stk-btn primary')

      const allRead = items.every((i) => i.read === 'read')
      btn(allRead ? 'Mark as unread' : 'Mark as read', () => each((i) => (allRead ? { read: 'unread' } : i.read === 'read' ? null : { read: 'read' }), allRead ? 'Marked {n} unread.' : 'Marked {n} read.'))
      const allStar = items.every((i) => i.starred)
      btn(allStar ? 'Unstar' : 'Star', () => each((i) => (!!i.starred === !allStar ? null : { starred: !allStar }), allStar ? 'Unstarred {n}.' : 'Starred {n}.'))

      const pick = collectionPicker(store.snap?.collections ?? [], (id) => {
        const name = store.snap?.collections.find((c) => c.id === id)?.name ?? id
        void each((i) => (i.collections.includes(id) ? null : { collections: [...i.collections, id] }), `Added {n} to “${name}”.`)
      })
      if (pick) {
        pick.classList.add('stk-btn')
        acts.append(pick)
      }

      const cite = section('Cite')
      const citeActs = h('div.stk-bulk')
      cite.append(citeActs)
      const bib = h('button.stk-btn', { type: 'button' }, 'Copy BibTeX')
      bib.onclick = async () => {
        if (await copyText(await api.exportBibtex(keys))) host.status(`Copied BibTeX for ${plural(keys.length, 'paper')}.`)
      }
      const c = h('button.stk-btn', { type: 'button' }, 'Copy \\cite{…}')
      c.onclick = async () => {
        const t = `\\cite{${keys.join(',')}}`
        if (await copyText(t)) host.status(`Copied ${t}`)
      }
      citeActs.append(bib, c)
    }

    store.on('selection', render)
    store.on('snapshot', () => {
      const wasKey = shownKey
      render()
      if (wasKey && wasKey === shownKey) refreshSide?.()
    })
    render()
  }
}
