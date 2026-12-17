// The sidebar: library sources, collections by row, smart collections, tags, and libraries.
// Clicking a row sets store.source. Table rows can be dropped on a collection (or a tag) to file them.
import { Collection, Item, LibraryInfo } from '../../../shared/types'
import { AppHost, Mountable } from '../contracts'
import { Source } from '../store'
import { confirmAction } from '../ui/confirm'
import { couldnt } from '../ui/errors'
import { DRAG_TYPE, h, icon, plural } from './dom'
import { MenuItem, showMenu } from './menu'
import './sidebar.css'

const COLLAPSED_KEY = 'stacks.sidebar.collapsed'
const DEFAULT_ROW = 'Collections'

const sameSource = (a: Source, b: Source): boolean => JSON.stringify(a) === JSON.stringify(b)

export const sidebar: Mountable = {
  mount(root, host) {
    const { store, api } = host
    root.classList.add('stk-side')
    root.setAttribute('role', 'tree')
    root.setAttribute('aria-label', 'Library')
    const collapsed = new Set<string>(JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]'))
    const saveCollapsed = (): void => localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...collapsed]))
    let editing: { kind: 'new'; parent?: string; row?: string } | { kind: 'rename'; id: string } | null = null
    // The main library's project list, kept while a project library is open so the list stays put.
    let mainLib: { info: LibraryInfo; projects: LibraryInfo[] } | null = null

    function render(): void {
      const snap = store.snap
      const hadFocus = root.contains(document.activeElement)
      const focusKey = (document.activeElement as HTMLElement | null)?.dataset?.key
      root.replaceChildren()
      if (!snap) return
      const items = snap.items
      if (snap.library.kind === 'main') mainLib = { info: snap.library, projects: snap.projects }

      const count = (f: (i: Item) => boolean): number => {
        let n = 0
        for (const i of items) if (f(i)) n++
        return n
      }

      // ---- Library
      const lib = section(null)
      const inboxN = count((i) => !!i.inbox)
      lib.append(
        row({ kind: 'inbox' }, 'inbox', 'New arrivals', inboxN ? { n: inboxN, badge: true } : undefined),
        row({ kind: 'all' }, 'books', 'All papers', { n: count((i) => !i.proposedBy) }),
        row({ kind: 'unread' }, 'unread', 'Unread', { n: count((i) => i.read === 'unread' && !i.proposedBy) }),
        row({ kind: 'recent' }, 'clock', 'Recently read')
      )

      // ---- Collections, grouped by row, nested by parent
      const cols = section('Collections', 'cols', () => startNew())
      const byRow = new Map<string, Collection[]>()
      for (const c of snap.collections) {
        if (c.parent && snap.collections.some((p) => p.id === c.parent)) continue
        const r = c.row || DEFAULT_ROW
        if (!byRow.has(r)) byRow.set(r, [])
        byRow.get(r)!.push(c)
      }
      const colCount = new Map<string, number>()
      for (const i of items) for (const c of i.collections) colCount.set(c, (colCount.get(c) ?? 0) + 1)
      const kids = (id: string): Collection[] => snap.collections.filter((c) => c.parent === id)

      const addCollection = (c: Collection, depth: number, into: HTMLElement): void => {
        const children = kids(c.id)
        const open = !collapsed.has(`c:${c.id}`)
        if (editing?.kind === 'rename' && editing.id === c.id) {
          into.append(editRow(depth, c.name, (name) => api.updateCollection(c.id, { name }).then(() => host.status(`Renamed to “${name}”.`, { undo: () => api.updateCollection(c.id, { name: c.name }).then(() => undefined, fail('undo')) }))))
        } else {
          const r = row({ kind: 'collection', id: c.id }, 'folder', c.name, { n: colCount.get(c.id) ?? 0 }, depth)
          r.dataset.collection = c.id
          if (children.length) addDisclosure(r, `c:${c.id}`, open)
          r.oncontextmenu = (e) => {
            e.preventDefault()
            collectionMenu(c, e.clientX, e.clientY, r)
          }
          dropTarget(r, (keys) => fileInto(c, keys), (paths) => void host.addFiles(paths, c.id), c.name)
          into.append(r)
        }
        if (open) for (const k of children) addCollection(k, depth + 1, into)
        if (editing?.kind === 'new' && editing.parent === c.id) into.append(editRow(depth + 1, '', (name) => create(name, c.id, c.row)))
      }

      const rows = [...byRow.keys()]
      const showRowHeads = rows.length > 1 || (rows.length === 1 && rows[0] !== DEFAULT_ROW)
      for (const r of rows) {
        const id = `r:${r}`
        const open = !collapsed.has(id)
        if (showRowHeads) {
          const head = h('div.stk-side-rowhead', { role: 'treeitem', tabindex: -1, 'aria-expanded': String(open), 'aria-level': 1, 'aria-label': `${r}, row`, 'data-key': id })
          head.append(h('span.stk-side-rowname', null, r))
          addDisclosure(head, id, open)
          head.onclick = () => toggle(id)
          head.oncontextmenu = (e) => {
            e.preventDefault()
            showMenu(e.clientX, e.clientY, [{ label: `New collection in ${r}`, run: () => startNew(undefined, r) }], head)
          }
          cols.append(head)
        }
        if (open || !showRowHeads) for (const c of byRow.get(r)!) addCollection(c, showRowHeads ? 1 : 0, cols)
        if (editing?.kind === 'new' && !editing.parent && (editing.row ?? DEFAULT_ROW) === r) cols.append(editRow(showRowHeads ? 1 : 0, '', (name) => create(name, undefined, editing && editing.kind === 'new' ? editing.row : undefined)))
      }
      if (editing?.kind === 'new' && !editing.parent && !byRow.has(editing.row ?? DEFAULT_ROW)) cols.append(editRow(0, '', (name) => create(name, undefined, editing && editing.kind === 'new' ? editing.row : undefined)))
      if (!snap.collections.length && !editing) {
        const b = h('button.stk-side-empty', { type: 'button' }, 'New collection')
        b.onclick = () => startNew()
        cols.append(b)
      }

      // ---- Smart collections
      const smart = section('Smart', 'smart')
      smart.append(row({ kind: 'smart', id: 'starred' }, 'star', 'Starred', { n: count((i) => !!i.starred) }))
      const noPdf = count((i) => !i.pdf)
      if (noPdf) smart.append(row({ kind: 'smart', id: 'no-pdf' }, 'nopdf', 'No PDF', { n: noPdf }))
      const retracted = count((i) => !!i.retracted)
      if (retracted) smart.append(row({ kind: 'smart', id: 'retracted' }, 'alert', 'Retracted', { n: retracted, warn: true }))
      const agent = count((i) => !!i.proposedBy)
      if (agent) smart.append(row({ kind: 'smart', id: 'agent' }, 'agent', 'Added by an agent', { n: agent }))

      // ---- Tags
      const tagCount = new Map<string, number>()
      for (const i of items) for (const t of i.tags) tagCount.set(t, (tagCount.get(t) ?? 0) + 1)
      if (tagCount.size) {
        const tags = section('Tags')
        for (const t of [...tagCount.keys()].sort((a, b) => a.localeCompare(b))) {
          const r = row({ kind: 'tag', tag: t }, 'tag', t, { n: tagCount.get(t)! })
          dropTarget(r, (keys) => tagItems(t, keys))
          tags.append(r)
        }
      }

      // ---- Libraries
      const libs = section('Libraries', 'libs')
      const main = mainLib ?? { info: snap.library, projects: snap.projects }
      for (const info of [main.info, ...main.projects]) libs.append(libraryRow(info, info.root === snap.library.root))

      for (const b of root.querySelectorAll<HTMLElement>('.stk-side-body')) if (!b.childElementCount && !b.parentElement?.querySelector('.stk-side-add')) b.parentElement!.remove()

      // Roving tab stop: the current row.
      const rowsEls = treeRows()
      const cur = rowsEls.find((r) => r.getAttribute('aria-selected') === 'true') ?? rowsEls[0]
      if (cur) cur.tabIndex = 0
      const edit = root.querySelector<HTMLInputElement>('input.stk-side-edit')
      if (edit) edit.focus()
      else if (hadFocus) (rowsEls.find((r) => r.dataset.key === focusKey) ?? cur)?.focus()
    }

    // ---------- Building blocks
    function section(title: string | null, id?: string, onAdd?: () => void): HTMLElement {
      const wrap = h('div.stk-side-sec')
      if (id) wrap.dataset.sec = id
      const body = h('div.stk-side-body', { role: 'group', 'aria-label': title ?? 'Library' })
      if (title) {
        const head = h('div.stk-side-head', null, h('span', null, title))
        if (onAdd) {
          const add = h('button.stk-side-add', { type: 'button', title: 'New collection', 'aria-label': 'New collection' }, icon('plus'))
          add.onclick = (e) => {
            e.stopPropagation()
            onAdd()
          }
          head.append(add)
        }
        if (id) head.dataset.sec = id
        wrap.append(head)
      }
      wrap.append(body)
      root.append(wrap)
      return body
    }

    function row(source: Source, ico: string, label: string, count?: { n: number; badge?: boolean; warn?: boolean }, depth = 0): HTMLElement {
      const sel = sameSource(source, store.source)
      const shown = !!count && (count.n > 0 || !!count.badge)
      const r = h('div.stk-side-row', {
        role: 'treeitem',
        tabindex: -1,
        'aria-selected': String(sel),
        'aria-level': depth + 1,
        // An explicit name, so it reads "All papers, 27" rather than "All papers27".
        'aria-label': shown ? `${label}, ${count!.n}` : label,
        'data-key': JSON.stringify(source),
        style: `--depth:${depth}`
      })
      r.append(h('span.stk-side-disc'), icon(ico, count?.warn ? 'warn' : ''), h('span.stk-side-label', { title: label }, label))
      if (shown) r.append(h(count!.badge ? 'span.stk-side-badge' : 'span.stk-side-count', { 'aria-hidden': 'true' }, String(count!.n)))
      r.onclick = (e) => {
        if ((e.target as Element).closest('.stk-side-disc')) return
        store.setSource(source)
      }
      return r
    }

    function addDisclosure(r: HTMLElement, id: string, open: boolean): void {
      let d = r.querySelector<HTMLElement>('.stk-side-disc')
      if (!d) r.prepend((d = h('span.stk-side-disc')))
      d.classList.add('has')
      d.classList.toggle('open', open)
      d.append(icon('caret'))
      r.setAttribute('aria-expanded', String(open))
      r.dataset.toggle = id
      d.onclick = (e) => {
        e.stopPropagation()
        toggle(id)
      }
    }

    function toggle(id: string, force?: boolean): void {
      const open = force ?? collapsed.has(id)
      if (open) collapsed.delete(id)
      else collapsed.add(id)
      saveCollapsed()
      render()
    }

    function editRow(depth: number, value: string, commit: (name: string) => Promise<unknown>): HTMLElement {
      const r = h('div.stk-side-row.editing', { style: `--depth:${depth}` })
      const input = h('input.stk-side-edit', { type: 'text', 'aria-label': 'Collection name', placeholder: 'Collection name', spellcheck: 'false' })
      input.value = value
      let done = false
      const finish = (ok: boolean): void => {
        if (done) return
        done = true
        const name = input.value.trim()
        editing = null
        if (ok && name && name !== value) commit(name).catch(fail('save the collection'))
        render()
      }
      input.onkeydown = (e) => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(true)
        else if (e.key === 'Escape') finish(false)
      }
      input.onblur = () => finish(true)
      r.append(h('span.stk-side-disc'), icon('folder'), input)
      queueMicrotask(() => {
        input.focus()
        input.select()
      })
      return r
    }

    function libraryRow(info: LibraryInfo, current: boolean): HTMLElement {
      const r = h('div.stk-side-row.lib', { role: 'treeitem', tabindex: -1, 'aria-level': 1, 'aria-current': current ? 'true' : undefined, 'data-key': `lib:${info.root}` })
      const s = info.sign
      const kind = s.kind === 'cloud' ? 'cloud' : s.kind === 'local' ? 'local' : 'git'
      r.append(h('span.stk-side-disc'), icon(kind, 'sign'), h('span.stk-side-label', null, info.name))
      const marks = h('span.stk-side-marks')
      if (s.kind === 'git-remote') marks.append(h('span.synced', { 'aria-label': 'synced' }))
      if (s.dirty) marks.append(h('span.dirty', { title: 'Uncommitted changes' }, '✎'))
      if (s.ahead) marks.append(h('span', { title: `${plural(s.ahead, 'commit')} to push` }, `↑${s.ahead}`))
      if (s.behind) marks.append(h('span', { title: `${plural(s.behind, 'commit')} to pull` }, `↓${s.behind}`))
      if (s.ahead || s.behind || s.dirty) marks.querySelector('.synced')?.remove()
      r.append(marks)
      const where =
        s.kind === 'local' ? 'Local folder' : s.kind === 'git-local' ? 'Git, no remote' : s.kind === 'git-remote' ? `Git${s.remote ? `: ${s.remote}` : ''}` : `${s.cloud ?? 'Cloud'} folder`
      const extra = [s.dirty ? 'uncommitted changes' : '', s.ahead ? `${plural(s.ahead, 'commit')} to push` : '', s.behind ? `${plural(s.behind, 'commit')} to pull` : ''].filter(Boolean).join(', ')
      r.title = `${info.root}\n${where}${extra ? `\n${extra}` : ''}${info.count !== undefined ? `\n${plural(info.count, 'paper')}` : ''}${current ? '' : '\nClick to open'}`
      r.setAttribute('aria-label', [info.name, current ? 'open now' : '', where, extra].filter(Boolean).join(', '))
      r.onclick = async () => {
        if (current) return
        try {
          store.setSnapshot(await api.openLibrary(info.root))
          store.setSource({ kind: 'all' })
          host.status(`Opened ${info.name}.`)
        } catch (err) {
          host.status(couldnt(`open ${info.name}`, err), { error: true })
        }
      }
      return r
    }

    // ---------- Actions
    function startNew(parent?: string, rowName?: string): void {
      editing = { kind: 'new', parent, row: rowName }
      if (parent) collapsed.delete(`c:${parent}`)
      if (rowName) collapsed.delete(`r:${rowName}`)
      render()
    }

    async function create(name: string, parent?: string, rowName?: string): Promise<void> {
      const c = await api.createCollection(name, parent, rowName)
      host.status(`Made the collection “${c.name}”.`)
    }

    const fail = (what: string) => (err: unknown) => host.status(couldnt(what, err), { error: true })

    /** Ask, delete, then offer Undo, which rebuilds it: name, row, parent, papers, shelf order, sub-collections. */
    async function deleteCollection(c: Collection): Promise<void> {
      const snap = store.snap
      if (!snap) return
      const papers = snap.items.filter((i) => i.collections.includes(c.id)).map((i) => i.key)
      const children = snap.collections.filter((x) => x.parent === c.id).map((x) => x.id)
      const bits = [papers.length ? `${papers.length === 1 ? 'Its paper stays' : `Its ${papers.length} papers stay`} in the library.` : 'It has no papers.']
      if (c.order?.length) bits.push('Its shelf order goes.')
      if (children.length) bits.push(`${children.length === 1 ? 'Its sub-collection moves' : `Its ${children.length} sub-collections move`} up a level.`)
      const ok = await confirmAction({ title: `Delete “${c.name}”?`, body: bits.join(' '), action: 'Delete Collection', danger: true })
      if (!ok) return focusRow(`{"kind":"collection","id":${JSON.stringify(c.id)}}`)
      const saved = structuredClone(c)
      try {
        await api.deleteCollection(c.id)
      } catch (err) {
        return fail('delete the collection')(err)
      }
      if (store.source.kind === 'collection' && store.source.id === c.id) store.setSource({ kind: 'all' })
      host.status(`Deleted “${c.name}”. Its papers are still in the library.`, { undo: () => restoreCollection(saved, papers, children).catch(fail('bring the collection back')) })
    }

    async function restoreCollection(c: Collection, papers: string[], children: string[]): Promise<void> {
      const made = await api.createCollection(c.name, c.parent, c.row)
      for (const k of papers) {
        const it = store.item(k)
        if (it && !it.collections.includes(made.id)) await api.updateItem(k, { collections: [...it.collections, made.id] })
      }
      for (const id of children) if (store.snap?.collections.some((x) => x.id === id)) await api.updateCollection(id, { parent: made.id })
      if (c.order?.length) await api.setOrder(made.id, c.order)
      host.status(`Brought back “${made.name}”.`)
    }

    function focusRow(key: string): void {
      treeRows().find((r) => r.dataset.key === key)?.focus()
    }

    function collectionMenu(c: Collection, x: number, y: number, from: HTMLElement): void {
      const items: MenuItem[] = [
        { label: 'Rename', run: () => ((editing = { kind: 'rename', id: c.id }), render()) },
        { label: 'New collection inside', run: () => startNew(c.id, c.row) },
        'sep',
        { label: 'Delete collection…', danger: true, run: () => void deleteCollection(c) }
      ]
      showMenu(x, y, items, from)
    }

    async function fileInto(c: Collection, keys: string[]): Promise<void> {
      const done: string[] = []
      try {
        for (const k of keys) {
          const it = store.item(k)
          if (!it || it.collections.includes(c.id)) continue
          await api.updateItem(k, { collections: [...it.collections, c.id] })
          done.push(k)
        }
      } catch (err) {
        return fail('file the papers')(err)
      }
      if (!done.length) return host.status(`Already in “${c.name}”.`)
      host.status(`Added ${plural(done.length, 'paper')} to “${c.name}”.`, {
        undo: async () => {
          for (const k of done) {
            const it = store.item(k)
            if (it) await api.updateItem(k, { collections: it.collections.filter((x) => x !== c.id) })
          }
        }
      })
    }

    async function tagItems(tag: string, keys: string[]): Promise<void> {
      const done: string[] = []
      try {
        for (const k of keys) {
          const it = store.item(k)
          if (!it || it.tags.includes(tag)) continue
          await api.updateItem(k, { tags: [...it.tags, tag] })
          done.push(k)
        }
      } catch (err) {
        return fail('tag the papers')(err)
      }
      if (!done.length) return host.status(`Already tagged “${tag}”.`)
      host.status(`Tagged ${plural(done.length, 'paper')} “${tag}”.`, {
        undo: async () => {
          for (const k of done) {
            const it = store.item(k)
            if (it) await api.updateItem(k, { tags: it.tags.filter((x) => x !== tag) })
          }
        }
      })
    }

    /** Table rows dropped here call onDrop; with onFiles, PDFs dragged in from Finder are added here too. */
    function dropTarget(el: HTMLElement, onDrop: (keys: string[]) => void, onFiles?: (paths: string[]) => void, name?: string): void {
      const wants = (e: DragEvent): 'rows' | 'files' | null => {
        const t = e.dataTransfer?.types
        if (t?.includes(DRAG_TYPE)) return 'rows'
        if (onFiles && t?.includes('Files')) return 'files'
        return null
      }
      el.addEventListener('dragover', (e) => {
        const what = wants(e)
        if (!what) return
        e.preventDefault()
        e.stopPropagation()
        e.dataTransfer!.dropEffect = 'copy'
        if (!el.classList.contains('drop') && what === 'files') host.dropHint(name ?? null)
        el.classList.add('drop')
      })
      el.addEventListener('dragleave', (e) => {
        el.classList.remove('drop')
        if (wants(e) === 'files') host.dropHint(null)
      })
      el.addEventListener('drop', (e) => {
        el.classList.remove('drop')
        const what = wants(e)
        if (!what) return
        e.preventDefault()
        e.stopPropagation()
        if (what === 'files') {
          const paths = [...(e.dataTransfer?.files ?? [])].map((f) => api.pathForFile(f)).filter(Boolean)
          return onFiles!(paths)
        }
        const raw = e.dataTransfer?.getData(DRAG_TYPE)
        if (raw) onDrop(JSON.parse(raw) as string[])
      })
    }

    // ---------- Keyboard: up/down move, left/right fold, Enter/Space choose
    const treeRows = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('[role=treeitem]')]
    root.addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement
      if (t.tagName === 'INPUT') return
      const rows = treeRows()
      const i = rows.indexOf(t)
      if (i < 0) return
      const go = (j: number): void => {
        const r = rows[Math.max(0, Math.min(rows.length - 1, j))]
        rows.forEach((x) => (x.tabIndex = -1))
        r.tabIndex = 0
        r.focus()
      }
      if (e.key === 'ArrowDown') go(i + 1)
      else if (e.key === 'ArrowUp') go(i - 1)
      else if (e.key === 'Home') go(0)
      else if (e.key === 'End') go(rows.length - 1)
      else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && t.dataset.toggle) toggle(t.dataset.toggle, e.key === 'ArrowRight')
      else if (e.key === 'Enter' || e.key === ' ') t.click()
      else if (e.key === 'F2' && t.dataset.collection) ((editing = { kind: 'rename', id: t.dataset.collection }), render())
      else if ((e.key === 'Delete' || (e.key === 'Backspace' && (e.metaKey || e.ctrlKey))) && t.dataset.collection) {
        const c = store.snap?.collections.find((x) => x.id === t.dataset.collection)
        if (c) void deleteCollection(c)
      }
      else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
        const r = t.getBoundingClientRect()
        t.dispatchEvent(new MouseEvent('contextmenu', { clientX: r.left + 24, clientY: r.bottom, bubbles: true }))
      } else return
      e.preventDefault()
      e.stopPropagation()
    })

    store.on('snapshot', render)
    store.on('filter', render)
    render()
  }
}
