// The inspector: the current item's metadata, notes, highlights and file; or bulk actions for a
// multi-selection. Edits are debounced into api.updateItem; a field being typed in is never
// overwritten by an incoming snapshot. Every metadata change made here goes on a small per-item
// undo stack (⌘Z with focus outside a text field); Escape in a field puts back its saved value.
import { Highlight, Item, ItemType, Person } from '../../../shared/types'
import { Mountable } from '../contracts'
import { couldnt } from '../ui/errors'
import { readState } from '../ui/read-state'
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

/** A patch value that deletes the field (the library drops null and undefined). */
const DEL = null as unknown as undefined

/** How a field is named in "Undid the change to …". */
const FIELD_NAME: Partial<Record<keyof Item, string>> = {
  title: 'the title',
  authors: 'the authors',
  year: 'the year',
  journal: 'the journal',
  volume: 'the volume',
  issue: 'the issue',
  pages: 'the pages',
  type: 'the type',
  starred: 'the star',
  read: 'the read state',
  rating: 'the rating',
  tags: 'the tags',
  collections: 'the collections',
  unverified: 'the details check'
}

const MAX_YEAR = new Date().getFullYear() + 1
/** An error for a year the user typed, or null when it's fine (or empty). */
function yearError(v: string): string | null {
  if (!v) return null
  if (!/^\d{4}$/.test(v)) return 'Year should be 4 digits, like 2019'
  const y = Number(v)
  if (y < 1600 || y > MAX_YEAR) return `Year should be between 1600 and ${MAX_YEAR}`
  return null
}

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

const typingIn = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))

export const inspector: Mountable = {
  mount(root, host) {
    const { store, api } = host
    root.classList.add('stk-insp')
    const fail = (what: string) => (err: unknown) => host.status(couldnt(what, err), { error: true })

    // ---------- Undo: per item, the inverse of each metadata change made here.
    const undoStacks = new Map<string, Partial<Item>[]>()
    function remember(key: string, patch: Partial<Item>): void {
      const old = store.item(key)
      if (!old) return
      const inv: Record<string, unknown> = {}
      let differs = false
      for (const k of Object.keys(patch) as (keyof Item)[]) {
        if (k === 'key') continue
        const was = old[k]
        inv[k] = was === undefined ? null : structuredClone(was)
        if (JSON.stringify(was ?? null) !== JSON.stringify(patch[k] ?? null)) differs = true
      }
      if (!differs) return
      // Editing details clears the "guessed" flag; undoing the edit brings it back.
      if (old.unverified && !('unverified' in patch)) inv.unverified = true
      const st = undoStacks.get(key) ?? []
      const top = st[st.length - 1]
      if (top && JSON.stringify(top) === JSON.stringify(inv)) return // typing flushed twice before the snapshot came back
      st.push(inv as Partial<Item>)
      if (st.length > 50) st.shift()
      undoStacks.set(key, st)
    }
    /** Change an item's metadata, undoably. */
    function change(key: string, patch: Partial<Item>): Promise<void> {
      remember(key, patch)
      return api.updateItem(key, patch).then(() => undefined, fail('save'))
    }
    function undoLast(key: string): boolean {
      flushEdits()
      const st = undoStacks.get(key)
      const inv = st?.pop()
      if (!inv) return false
      const names = Object.keys(inv).filter((k) => k !== 'unverified' || Object.keys(inv).length === 1).map((k) => FIELD_NAME[k as keyof Item] ?? k)
      api.updateItem(key, inv).then(
        () => host.status(`Undid the change to ${names.join(', ')}.`),
        (err) => {
          st!.push(inv)
          fail('undo')(err)
        }
      )
      return true
    }
    window.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return
      if (store.view === 'reader' || typingIn(e.target) || document.querySelector('dialog[open]')) return
      if (store.selection.length !== 1) return
      if (undoLast(store.selection[0])) e.preventDefault()
    })

    // ---------- Pending edits, per item key, so switching items never drops typing.
    const pending = new Map<string, Partial<Item>>()
    const save = debounce(() => flushEdits(), 450)
    function edit(key: string, patch: Partial<Item>): void {
      pending.set(key, { ...pending.get(key), ...patch })
      save()
    }
    function dropPending(key: string, f: keyof Item): void {
      const p = pending.get(key)
      if (!p) return
      delete p[f]
      if (!Object.keys(p).length) pending.delete(key)
    }
    function flushEdits(): void {
      save.cancel()
      for (const [key, patch] of pending) {
        pending.delete(key)
        remember(key, patch)
        api.updateItem(key, patch).catch(fail('save'))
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
      api.setNotes(n.key, n.text).then(() => (noteState.textContent = 'Saved'), fail('save the notes'))
    }
    let noteState: HTMLElement = h('span')
    window.addEventListener('beforeunload', () => {
      flushEdits()
      flushNotes()
    })

    // ---------- Proposals: Keep, and Discard with Undo
    async function keepProposals(items: Item[]): Promise<void> {
      const keys = items.map((i) => i.key)
      try {
        await api.acceptProposal(keys)
      } catch (err) {
        return fail('keep the proposal')(err)
      }
      const by = new Map(items.map((i) => [i.key, i.proposedBy]))
      host.status(items.length === 1 ? `Kept “${items[0].title}”.` : `Kept ${plural(items.length, 'proposal')}.`, {
        undo: async () => {
          for (const k of keys) if (store.item(k)) await api.updateItem(k, { proposedBy: by.get(k), inbox: true })
          host.status(items.length === 1 ? 'It’s a proposal again.' : 'They’re proposals again.')
        }
      })
    }

    async function discardProposals(items: Item[]): Promise<void> {
      // Thrown out only once the status bar's Undo has passed, so Undo loses nothing (AppHost.discardProposals).
      host.discardProposals(items)
    }

    async function takeOutOfArrivals(items: Item[]): Promise<void> {
      const keys = items.map((i) => i.key)
      try {
        await api.updateItems(keys, { inbox: false })
      } catch (err) {
        return fail('save')(err)
      }
      host.status(`Took ${keys.length === 1 ? 'it' : plural(keys.length, 'paper')} out of New arrivals.`, {
        undo: () => api.updateItems(keys.filter((k) => store.item(k)), { inbox: true }).catch(fail('undo'))
      })
    }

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
      refreshSide = null
      shownMode = mode
      shownKey = mode === 'one' && cur ? cur.key : null
      root.replaceChildren()
      root.scrollTop = 0
      if (mode === 'one' && cur) renderOne(cur)
      else if (mode === 'many') renderMany()
      else renderNone()
    }

    function renderNone(): void {
      const any = (store.snap?.items.length ?? 0) > 0
      root.append(
        h('div.stk-insp-none', null, h('p.stk-insp-none-title', null, 'No paper selected'), h('p.stk-insp-none-sub', null, any ? 'Select a paper to see its details.' : 'Papers you add appear in the table.'))
      )
    }

    // ---------- One item
    function renderOne(first: Item): void {
      const key = first.key
      const live = (): Item => store.item(key) ?? first

      // Banners: guessed details; a proposal, or a new arrival.
      const banner = h('div.stk-insp-bannerslot')
      root.append(banner)
      syncers.push((it) => {
        const hadFocus = banner.contains(document.activeElement)
        banner.replaceChildren()
        if (it.unverified) {
          const ok = h('button.stk-btn', { type: 'button' }, 'Looks right')
          ok.onclick = () => {
            void change(key, { unverified: DEL })
            host.status('Marked the details as checked.')
          }
          banner.append(
            h(
              'div.stk-banner.warn',
              { role: 'note' },
              h('div.stk-banner-row', null, icon('alert', 'stk-banner-ico'), h('div.stk-banner-text', null, h('strong', null, 'Details guessed from the PDF.'), h('span', null, 'Check them before citing.'))),
              h('div.stk-banner-actions', null, ok)
            )
          )
        }
        if (it.proposedBy) {
          const keep = h('button.stk-btn.primary', { type: 'button' }, 'Keep')
          const discard = h('button.stk-btn', { type: 'button' }, 'Discard')
          keep.onclick = () => void keepProposals([live()])
          discard.onclick = () => void discardProposals([live()])
          const when = fmtDate(it.added)
          banner.append(
            h(
              'div.stk-banner',
              null,
              h('div.stk-banner-text', null, h('strong', null, `Proposed by ${it.proposedBy}${when ? ` on ${when}` : ''}`), h('span', null, 'Not in your library until you keep it.')),
              h('div.stk-banner-actions', null, keep, discard)
            )
          )
        } else if (it.inbox) {
          const done = h('button.stk-btn.primary', { type: 'button' }, 'Done, take out of New arrivals')
          done.onclick = () => void takeOutOfArrivals([live()])
          banner.append(h('div.stk-banner.quiet', null, h('div.stk-banner-text', null, h('strong', null, 'In New arrivals'), h('span', null, 'File it in a collection, or mark it done.')), h('div.stk-banner-actions', null, done)))
        }
        if (hadFocus && !banner.contains(document.activeElement)) (banner.querySelector('button') ?? star).focus()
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
          // Stop here: once the field blurs, the table would take Enter as "open the paper".
          e.preventDefault()
          e.stopPropagation()
          title.blur()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          dropPending(key, 'title')
          title.value = live().title
          autosize(title)
          title.blur()
        }
      }
      title.onblur = flushEdits
      const star = h('button.stk-insp-star', { type: 'button', 'aria-label': 'Starred' }, icon('star'))
      star.onclick = () => void change(key, { starred: !live().starred })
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
      })

      // Authors, one per line
      const authors = h('textarea.stk-insp-authors', { rows: 1, spellcheck: 'false', 'aria-label': 'Authors, one per line as Family, Given', placeholder: 'Authors (Family, Given), one per line' })
      authors.value = first.authors.map(personLine).join('\n')
      authors.oninput = () => {
        autosize(authors)
        edit(key, { authors: parseAuthors(authors.value) })
      }
      authors.onkeydown = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          dropPending(key, 'authors')
          authors.value = live().authors.map(personLine).join('\n')
          authors.blur()
          authorsSummary.focus()
        }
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
        authorsSummary.setAttribute('aria-label', names.length ? `Authors: ${names.join(', ')}. Edit` : 'Add authors')
        authorsSummary.classList.toggle('empty', !names.length)
        if (document.activeElement !== authors && !isPending(key, 'authors')) authors.value = it.authors.map(personLine).join('\n')
      })

      // Read state and rating (pips: the star means "starred", nothing else)
      const seg = readState(first.read, (v) => void change(key, { read: v }))
      const pips = h('div.stk-pips', { role: 'slider', tabindex: 0, 'aria-label': 'Rating', 'aria-valuemin': 0, 'aria-valuemax': 5 })
      const pipEls = [1, 2, 3, 4, 5].map((n) => {
        const p = h('span.stk-pip', { 'data-n': n, title: `Rate ${n} of 5` })
        p.onclick = () => setRating(live().rating === n ? 0 : n)
        pips.append(p)
        return p
      })
      const setRating = (n: number): void => {
        n = Math.max(0, Math.min(5, n))
        if ((live().rating ?? 0) === n) return
        showRating(n)
        void change(key, { rating: n || DEL })
      }
      const showRating = (n: number): void => {
        pipEls.forEach((p, i) => p.classList.toggle('on', n > i))
        pips.setAttribute('aria-valuenow', String(n))
        pips.setAttribute('aria-valuetext', n ? `${n} of 5` : 'Not rated')
        pips.title = n ? `Rated ${n} of 5. Click the same pip to clear.` : 'Not rated'
      }
      pips.onkeydown = (e) => {
        const r = live().rating ?? 0
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') setRating(r + 1)
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') setRating(r - 1)
        else if (e.key === 'Home') setRating(0)
        else if (e.key === 'End') setRating(5)
        else if (/^[0-5]$/.test(e.key)) setRating(Number(e.key))
        else return
        e.preventDefault()
        e.stopPropagation()
      }
      root.append(h('div.stk-insp-state', null, seg, h('div.stk-rating', null, h('span.stk-rating-label', { 'aria-hidden': 'true' }, 'Rating'), pips)))
      syncers.push((it) => {
        seg.update(it.read)
        showRating(it.rating ?? 0)
      })

      // Details
      const det = section('Details')
      const grid = h('div.stk-fields')
      det.append(grid)
      const field = (label: string, control: HTMLElement): HTMLLabelElement => {
        const id = `stk-f-${label.toLowerCase().replace(/\W+/g, '-')}`
        control.id = id
        const lab = h('label.stk-f-label', { for: id }, label)
        grid.append(lab, control)
        return lab
      }
      const typeSel = h('select.stk-f-input')
      for (const [v, l] of TYPES) typeSel.append(h('option', { value: v }, l))
      typeSel.onchange = () => void change(key, { type: typeSel.value as ItemType })
      field('Type', typeSel)
      syncers.push((it) => (typeSel.value = it.type))

      type TextField = 'year' | 'journal' | 'volume' | 'issue' | 'pages'
      const text = (label: string, f: TextField, placeholder = ''): { lab: HTMLLabelElement; input: HTMLInputElement | HTMLTextAreaElement; extra: HTMLElement[] } => {
        const input =
          f === 'journal'
            ? (h('textarea.stk-f-input.wrap', { rows: 1, spellcheck: 'false', placeholder }) as HTMLTextAreaElement)
            : h('input.stk-f-input', { type: 'text', spellcheck: 'false', placeholder, inputmode: f === 'year' ? 'numeric' : undefined, maxlength: f === 'year' ? 4 : undefined })
        const fit = (): void => {
          if (input instanceof HTMLTextAreaElement) autosize(input)
        }
        const val = (it: Item): string => (it[f] === undefined ? '' : String(it[f]))
        input.value = val(first)
        requestAnimationFrame(fit)
        const lab = field(label, input)
        const extra: HTMLElement[] = []

        // The year is checked: 4 digits from 1600 to next year, or nothing is saved.
        let err: HTMLElement | null = null
        let invalid = false
        if (f === 'year') {
          err = h('p.stk-f-error', { id: 'stk-f-year-err', hidden: true, 'aria-live': 'polite' })
          grid.append(err)
          extra.push(err)
          input.setAttribute('aria-describedby', 'stk-f-year-err')
        }
        const showErr = (msg: string | null): void => {
          if (!err) return
          invalid = !!msg
          err.hidden = !msg
          err.textContent = msg ?? ''
          input.classList.toggle('invalid', !!msg)
          if (msg) input.setAttribute('aria-invalid', 'true')
          else input.removeAttribute('aria-invalid')
        }

        input.oninput = () => {
          fit()
          const v = input.value.replace(/\s*\n\s*/g, ' ').trim()
          if (f === 'year') {
            if (yearError(v)) {
              dropPending(key, 'year') // nothing is saved until it's a real year
              if (invalid) showErr(yearError(v)) // keep the message current once shown
              return
            }
            showErr(null)
            edit(key, { year: v ? Number(v) : DEL })
          } else edit(key, { [f]: v || DEL })
        }
        input.onblur = () => {
          if (f === 'year') showErr(yearError(input.value.trim()))
          flushEdits()
        }
        input.onkeydown = (e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            e.stopPropagation()
            if (f === 'year' && yearError(input.value.trim())) return showErr(yearError(input.value.trim()))
            input.blur()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            dropPending(key, f)
            input.value = val(live())
            showErr(null)
            fit()
            input.blur()
          }
        }
        syncers.push((it) => {
          if (document.activeElement !== input && !isPending(key, f) && !invalid && input.value !== val(it)) {
            input.value = val(it)
            fit()
          }
        })
        return { lab, input, extra }
      }
      text('Year', 'year', '–')
      const journal = text(first.type === 'book' ? 'Publisher' : 'Journal', 'journal', '–')
      const vol = text('Volume', 'volume')
      const iss = text('Issue', 'issue')
      const pgs = text('Pages', 'pages')
      // Volume, issue and pages stay out of the way unless they matter (journal articles) or have values.
      let revealed = false
      const more = h('button.stk-f-more', { type: 'button' }, icon('plus'), 'Add volume, issue, pages')
      grid.append(more)
      more.onclick = () => {
        revealed = true
        syncExtras(live())
        vol.input.focus()
      }
      const syncExtras = (it: Item): void => {
        const show = revealed || it.type === 'article' || !!(it.volume || it.issue || it.pages) || [vol, iss, pgs].some((x) => x.input === document.activeElement || x.input.value)
        for (const x of [vol, iss, pgs]) x.lab.hidden = x.input.hidden = !show
        more.hidden = show
      }
      syncers.push((it) => {
        journal.lab.textContent = it.type === 'book' ? 'Publisher' : 'Journal'
        syncExtras(it)
      })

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

      // Tags. Backspace in the empty field marks the last tag; a second Backspace removes it.
      const tagsSec = section('Tags')
      const tagChips = h('div.stk-chips')
      const tagInput = h('input.stk-chip-input', { type: 'text', placeholder: 'Add tag', 'aria-label': 'Add a tag', list: 'stk-tag-list', spellcheck: 'false' })
      const tagList = h('datalist', { id: 'stk-tag-list' })
      let armed = false
      const arm = (on: boolean): void => {
        armed = on
        const chips = tagChips.querySelectorAll<HTMLElement>('.stk-chip')
        chips.forEach((c, i) => c.classList.toggle('armed', on && i === chips.length - 1))
      }
      tagInput.onkeydown = (e) => {
        if (e.key === 'Backspace' && !tagInput.value) {
          const it = live()
          if (!it.tags.length) return
          e.preventDefault()
          if (!armed) {
            arm(true)
            host.status(`Press Backspace again to remove the tag “${it.tags[it.tags.length - 1]}”.`)
          } else {
            arm(false)
            void change(key, { tags: it.tags.slice(0, -1) })
          }
          return
        }
        if (armed && !['Shift', 'Meta', 'Control', 'Alt'].includes(e.key)) arm(false)
        if (e.key === 'Enter' || e.key === ',') {
          e.preventDefault()
          const t = tagInput.value.trim().replace(/,$/, '')
          tagInput.value = ''
          const it = live()
          if (t && !it.tags.includes(t)) void change(key, { tags: [...it.tags, t] })
        } else if (e.key === 'Escape') {
          e.stopPropagation()
          tagInput.value = ''
          tagInput.blur()
        }
      }
      tagInput.onblur = () => arm(false)
      tagsSec.append(tagChips, tagList)
      syncers.push((it) => {
        const refocus = document.activeElement === tagInput
        tagChips.replaceChildren(
          ...it.tags.map((t) => chip(t, `Remove tag ${t}`, () => void change(key, { tags: live().tags.filter((x) => x !== t) }), () => store.setSource({ kind: 'tag', tag: t }))),
          tagInput
        )
        if (refocus) tagInput.focus()
        arm(armed)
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
          .map((c) => chip(c.name, `Remove from ${c.name}`, () => void change(key, { collections: live().collections.filter((x) => x !== c.id) }), () => store.setSource({ kind: 'collection', id: c.id })))
        const rest = cols.filter((c) => !it.collections.includes(c.id))
        const add = collectionPicker(rest, (id) => void change(key, { collections: [...live().collections, id] }))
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

      // Remove: proposals are discarded in the banner instead.
      const foot = h('div.stk-insp-foot')
      const trash = h('button.stk-btn.ghost.danger', { type: 'button' }, icon('trash'), 'Move to Trash…')
      trash.onclick = () => void host.trashItems([key])
      foot.append(trash)
      root.append(foot)
      syncers.push((it) => (foot.hidden = !!it.proposedBy))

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
        b.onclick = () => host.openReader(key, x.page)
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
      const btn = (label: string | (string | Node)[], run: () => Promise<unknown> | void, cls = 'stk-btn', into: HTMLElement = acts): HTMLButtonElement => {
        const b = h(`button.${cls.split(' ').join('.')}` as 'button', { type: 'button' }, ...(typeof label === 'string' ? [label] : label))
        b.onclick = async () => {
          b.disabled = true
          try {
            await run()
          } finally {
            if (b.isConnected) b.disabled = false
          }
        }
        into.append(b)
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
        try {
          for (const g of groups.values()) {
            await api.updateItems(g.keys, g.patch)
            n += g.keys.length
          }
        } catch (err) {
          return fail('save')(err)
        }
        host.status(done.replace('{n}', plural(n, 'paper')))
      }

      const proposed = items.filter((i) => i.proposedBy)
      if (proposed.length) {
        btn(`Keep ${proposed.length === items.length ? 'all' : plural(proposed.length, 'proposal')}`, () => keepProposals(proposed), 'stk-btn primary')
        btn(`Discard ${proposed.length === items.length ? 'all' : plural(proposed.length, 'proposal')}`, () => discardProposals(proposed))
      }
      const arrivals = items.filter((i) => i.inbox && !i.proposedBy)
      if (arrivals.length) btn('Done, take out of New arrivals', () => takeOutOfArrivals(arrivals), proposed.length ? 'stk-btn' : 'stk-btn primary')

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

      const kept = keys.filter((k) => !store.item(k)?.proposedBy)
      if (kept.length) {
        const foot = h('div.stk-insp-foot')
        btn([icon('trash'), kept.length === keys.length ? `Move ${plural(kept.length, 'paper')} to Trash…` : `Move ${plural(kept.length, 'kept paper')} to Trash…`], () => host.trashItems(kept), 'stk-btn ghost danger', foot)
        root.append(foot)
      }
    }

    store.on('selection', render)
    store.on('snapshot', () => {
      const wasKey = shownKey
      render()
      if (wasKey && wasKey === shownKey) refreshSide?.()
    })
    // The empty placeholder depends on the list; keep it current.
    store.on('filter', () => {
      if (shownMode === 'none') render()
    })
    // Highlights and notes made in the reader show as soon as you leave it.
    let lastView = store.view
    store.on('view', () => {
      const left = lastView === 'reader' && store.view !== 'reader'
      lastView = store.view
      if (left) refreshSide?.()
    })
    render()
  }
}

