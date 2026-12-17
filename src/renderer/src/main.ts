// The shell: theme, the toolbar, the three columns, view switching, and wiring the modules together.
// The modules themselves live in table/, shelf/, raccoon/ and reader/ (see contracts.ts).
import './styles.css'
import { confirmAction } from './ui/confirm'
import { couldnt, plainError } from './ui/errors'
import { showShortcuts } from './shortcuts'
import { StacksApi } from '../../shared/types'
import { AppHost } from './contracts'
import { mockApi } from './mock-api'
import { Store, View } from './store'
import { applyTheme, SYSTEM, THEMES, themeChoice } from './theme'
import { inspector, quickAdd, sidebar, table } from './table'
import { openCollection } from './table/quick-add'
import { shelf } from './shelf'
import { peek, reader } from './reader'

const api: StacksApi = (window as unknown as { stacks?: StacksApi }).stacks ?? mockApi()
const store = new Store(api)
const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

// Before the picker existed, the first run saved the system's theme as if chosen; start those over on System.
if (!localStorage.getItem('stacks.themePicked')) localStorage.removeItem('stacks.theme')
applyTheme(localStorage.getItem('stacks.theme') ?? undefined)
// Theme picker in the status bar: System follows the system's light or dark setting.
{
  const pick = document.getElementById('theme-pick') as HTMLSelectElement
  for (const name of [SYSTEM, ...THEMES.map((t) => t.name)]) pick.add(new Option(name === SYSTEM ? 'System theme' : name, name))
  pick.value = themeChoice()
  pick.onchange = () => {
    localStorage.setItem('stacks.themePicked', '1')
    applyTheme(pick.value)
  }
}

let lastList: Exclude<View, 'reader'> = (localStorage.getItem('stacks.view') as 'table' | 'shelves') === 'shelves' ? 'shelves' : 'table'
let statusTimer = 0
const host: AppHost = {
  api,
  store,
  openReader: (key, page) => {
    store.select([key])
    store.setView('reader', key)
    reader.open(key, page)
  },
  closeReader: () => {
    reader.close()
    store.setView(lastList)
  },
  peek: (key) => peek.toggle(key, host),
  addFiles: async (paths, collection) => {
    if (!paths.length) return
    const name = collection ? store.snap?.collections.find((c) => c.id === collection)?.name : undefined
    host.status(`Adding ${plural(paths.length, 'file')}…`)
    let r
    try {
      r = await api.addFiles(paths, collection ? { collection } : undefined)
    } catch (err) {
      return host.status(`Couldn't add ${paths.length === 1 ? 'it' : 'them'}: ${plainError(err)}.`, { error: true })
    }
    if (!r.ok) return host.status(r.error, { error: true })
    const where = name ? `“${name}”` : 'New arrivals'
    const parts: string[] = []
    if (r.keys.length) parts.push(`Added ${plural(r.keys.length, 'paper')} to ${where}`)
    if (r.duplicates.length) parts.push(`${plural(r.duplicates.length, 'paper')} already in the library${name ? `, now also in ${where}` : ''}`)
    if (r.errors?.length) parts.push(`${r.errors.length} couldn't be read: ${tidyError(r.errors[0]).replace(/\.$/, '')}`)
    // A partly failed add stays up until dismissed, so the failure can be read.
    host.status(parts.join('. ') + '.', { error: !!r.errors?.length })
    // Show what came in, so the filled-in citation is right there in the inspector to check.
    const show = r.keys.length ? r.keys : r.duplicates
    if (show.length) {
      store.setSnapshot(await api.snapshot())
      store.select(show)
    }
  },
  dropHint: (name) => setDropHint(name),
  showInspector: (key) => {
    store.select([key])
    if (store.view === 'shelves') document.body.classList.add('inspector-over')
  },
  trashItems: async (keys) => {
    const items = keys.map((k) => store.snap?.items.find((i) => i.key === k)).filter((i): i is NonNullable<typeof i> => !!i)
    if (!items.length) return false
    const one = items.length === 1
    const ok = await confirmAction({
      title: one ? `Move “${items[0].title || items[0].key}” to the Trash?` : `Move ${items.length} papers to the Trash?`,
      body: `${one ? 'Its' : 'Their'} PDF, notes and highlights go to the system Trash, where you can restore them from Finder.`,
      action: 'Move to Trash',
      danger: true
    })
    if (!ok) return false
    try {
      await api.removeItems(keys)
    } catch (err) {
      host.status(`Couldn't move to the Trash: ${plainError(err)}.`, { error: true })
      return false
    }
    host.status(one ? 'Moved 1 paper to the Trash.' : `Moved ${items.length} papers to the Trash.`)
    return true
  },
  discardProposals: (items) => {
    if (!items.length) return
    const keys = items.map((i) => i.key)
    store.withhold(keys, true)
    const timer = window.setTimeout(() => {
      api.rejectProposal(keys).then(
        () => store.withhold(keys, false),
        (err) => {
          store.withhold(keys, false)
          host.status(couldnt('discard the proposal', err), { error: true })
        }
      )
    }, 10500)
    const one = items.length === 1
    const who = items[0].proposedBy ?? 'the agent'
    host.status(one ? `Discarded ${who}’s proposal “${items[0].title}”.` : `Discarded ${items.length} proposals.`, {
      undo: () => {
        window.clearTimeout(timer)
        store.withhold(keys, false)
        host.status(one ? `Kept “${items[0].title}” as ${who}’s proposal.` : `Kept ${items.length} proposals.`)
      }
    })
  },
  status: (text, opts = {}) => {
    const el = $('status')
    el.textContent = text
    el.classList.toggle('is-error', !!opts.error)
    clearTimeout(statusTimer)
    const clear = (): void => {
      el.textContent = ''
      el.classList.remove('is-error')
    }
    if (opts.undo) {
      const run = opts.undo
      const b = document.createElement('button')
      b.className = 'status-undo'
      b.textContent = 'Undo'
      b.onclick = async () => {
        clear()
        try {
          await run()
        } catch (err) {
          host.status(`Couldn't undo: ${plainError(err)}.`, { error: true })
        }
      }
      el.append(' ', b)
    }
    if (opts.error) {
      const x = document.createElement('button')
      x.className = 'status-dismiss'
      x.setAttribute('aria-label', 'Dismiss')
      x.textContent = '×'
      x.onclick = clear
      el.append(' ', x)
    } else statusTimer = window.setTimeout(clear, opts.undo ? 10000 : 6000)
  }
}

/** A per-file error from the library ("x.pdf: EACCES: permission denied, open …") with its cause in plain words. */
function tidyError(e: string): string {
  const i = e.indexOf(': ')
  return i > 0 ? `${e.slice(0, i)}: ${plainError(new Error(e.slice(i + 2)))}` : e
}

// While a sheet (<dialog>) is open, its keys are its own: Esc closes the sheet, not the reader behind it. Added before
// the modules mount, so it runs ahead of their window listeners.
for (const type of ['keydown', 'keyup'] as const)
  window.addEventListener(
    type,
    (e) => {
      if (document.querySelector('dialog:modal')) e.stopImmediatePropagation()
    },
    true
  )

sidebar.mount($('sidebar'), host)
table.mount($('view-table'), host)
shelf.mount($('view-shelves'), host)
reader.mount($('view-reader'), host)
inspector.mount($('inspector'), host)
quickAdd.mount($('quick-add'), host)

// ---------- Views ----------

function showView(): void {
  const v = store.view
  for (const name of ['table', 'shelves', 'reader'] as const) $(`view-${name}`).hidden = v !== name
  shelf.setVisible?.(v === 'shelves')
  reader.setVisible?.(v === 'reader')
  $('view-btn-table').setAttribute('aria-selected', String(v === 'table'))
  $('view-btn-shelves').setAttribute('aria-selected', String(v === 'shelves'))
  document.body.dataset.view = v
  document.body.classList.remove('inspector-over')
  $('middle-title').textContent = v === 'table' ? 'Papers' : v === 'shelves' ? 'Shelves' : 'Reader'
  if (v !== 'reader') {
    lastList = v
    localStorage.setItem('stacks.view', v)
  }
}
store.on('view', showView)
$('view-btn-table').onclick = () => store.setView('table')
$('view-btn-shelves').onclick = () => store.setView('shelves')
store.setView(lastList)

// ---------- Search, counts, library name ----------
const search = $<HTMLInputElement>('search')
search.oninput = () => store.setQuery(search.value)
// Keep the box in step when a module changes the query (e.g. "Clear search" in an empty state).
store.on('filter', () => {
  if (search.value !== store.query) search.value = store.query
})

// The placeholder says where a search looks: the whole library, or the collection or list the sidebar has open.
function refreshSearch(): void {
  const where = store.source.kind === 'all' ? 'papers' : store.sourceName()
  search.placeholder = `Search ${where} (⌘F)`
  search.setAttribute('aria-label', `Search ${store.source.kind === 'all' ? 'the library' : where}`)
}
store.on('filter', refreshSearch)
store.on('snapshot', refreshSearch)
refreshSearch()

// Counted as the sidebar counts All papers: agents' proposals waiting in New arrivals aren't papers yet.
function refreshCount(): void {
  const n = store.visibleItems().length
  const total = store.libraryItems().length
  $('count').textContent = n === total ? plural(total, 'paper') : `${n} of ${plural(total, 'paper')}`
}
store.on('snapshot', refreshCount)
store.on('filter', refreshCount)
store.on('snapshot', () => {
  const name = store.snap?.library.name ?? 'Stacks'
  $('lib-name').textContent = name
  $('lib-title').textContent = name
})
$('lib-name').onclick = async () => {
  const s = await api.chooseLibrary()
  if (s) store.setSnapshot(s)
}

// ---------- Keys ----------
const typing = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))

// The inspector over the Shelf view closes with its button or Esc (before the shelf sees Esc).
const inspectorClose = document.createElement('button')
inspectorClose.id = 'inspector-close'
inspectorClose.setAttribute('aria-label', 'Close details')
inspectorClose.textContent = '×'
inspectorClose.onclick = () => document.body.classList.remove('inspector-over')
document.querySelector('.columns')!.appendChild(inspectorClose)
window.addEventListener(
  'keydown',
  (e) => {
    if (e.key !== 'Escape' || !document.body.classList.contains('inspector-over') || typing(e.target)) return
    e.preventDefault()
    e.stopImmediatePropagation()
    document.body.classList.remove('inspector-over')
  },
  true
)

// ---------- Sidebar and details: shown or hidden in the table, remembered ----------
const PANELS = {
  sidebar: { cls: 'no-sidebar', btn: 'toggle-sidebar', name: 'sidebar', keys: '⌥⌘S' },
  inspector: { cls: 'no-inspector', btn: 'toggle-inspector', name: 'details', keys: '⌥⌘I' }
} as const
type Panel = keyof typeof PANELS
/** Below this window width the details panel starts hidden, so the table keeps room for authors and years. */
const NARROW = 1000
// Only a choice the user made (button or shortcut) is remembered; until then the window's width decides.
const picked = (p: Panel): string | null => localStorage.getItem(`stacks.panelPick.${p}`)
function setPanel(p: Panel, show: boolean, remember = true): void {
  const { cls, btn, name, keys } = PANELS[p]
  document.body.classList.toggle(cls, !show)
  const b = $(btn)
  b.setAttribute('aria-expanded', String(show))
  b.setAttribute('aria-label', `${show ? 'Hide' : 'Show'} ${name}`)
  b.title = `${show ? 'Hide' : 'Show'} ${name} (${keys})`
  if (remember) localStorage.setItem(`stacks.panelPick.${p}`, show ? '1' : '0')
}
const panelShown = (p: Panel): boolean => !document.body.classList.contains(PANELS[p].cls)
const panelDefault = (p: Panel): boolean => p === 'sidebar' || window.innerWidth >= NARROW
function applyPanels(): void {
  for (const p of Object.keys(PANELS) as Panel[]) {
    const pick = picked(p)
    setPanel(p, pick === null ? panelDefault(p) : pick === '1', false)
  }
}
applyPanels()
window.addEventListener('resize', () => {
  for (const p of Object.keys(PANELS) as Panel[]) if (picked(p) === null && panelShown(p) !== panelDefault(p)) setPanel(p, panelDefault(p), false)
})
for (const p of Object.keys(PANELS) as Panel[]) $(PANELS[p].btn).onclick = () => setPanel(p, !panelShown(p))
$('shortcuts-btn').onclick = () => showShortcuts()

window.addEventListener('keydown', (e) => {
  const mod = e.metaKey || e.ctrlKey
  if (mod && e.key === '1') return e.preventDefault(), store.setView('table')
  if (mod && e.key === '2') return e.preventDefault(), store.setView('shelves')
  if (mod && e.key.toLowerCase() === 'f') return e.preventDefault(), search.focus(), search.select()
  // ⌥ changes e.key on a Mac (⌥S is ß), so these go by the physical key. preventDefault keeps ⌥⌘I from Electron's DevTools.
  if (mod && e.altKey && !e.shiftKey && (e.code === 'KeyS' || e.code === 'KeyI') && store.view === 'table') {
    e.preventDefault()
    const p: Panel = e.code === 'KeyS' ? 'sidebar' : 'inspector'
    return setPanel(p, !panelShown(p))
  }
  if (typing(e.target)) return
  if (e.key === '?' && !mod && !e.altKey) return e.preventDefault(), showShortcuts()
  if (e.key === ' ' && store.current && store.view !== 'reader') {
    e.preventDefault()
    host.peek(store.current.key)
  } else if (e.key === 'Escape' && store.view === 'reader') {
    host.closeReader()
  }
})

// ---------- Dropping files in from Finder ----------
// Anywhere in the window adds them to New arrivals, or, in the table while a collection is open, to that
// collection. A collection in the sidebar or a shelf in the Shelf view files them there (those handle their own drop).
const isFiles = (e: DragEvent): boolean => !!e.dataTransfer?.types.includes('Files')
let dragDepth = 0

/** The collection a drop on the table would go to: the open one, if the sidebar points at a collection. */
const tableCollection = (): { id: string; name: string } | null => openCollection(store)

function setDropHint(target: string | null | undefined): void {
  const hint = $('drop-hint')
  const name = target === undefined ? (tableCollection()?.name ?? null) : target
  hint.querySelector('strong')!.textContent = name ? `Drop to add to “${name}”` : 'Drop to add to New arrivals'
  hint.querySelector('span')!.textContent = name ? 'Stacks copies the PDF in and fills in its details' : 'or drop on a collection or shelf to file it there'
}

function endFileDrag(): void {
  dragDepth = 0
  document.body.classList.remove('file-drag')
}

window.addEventListener('dragenter', (e) => {
  if (!isFiles(e)) return
  if (dragDepth++ === 0) {
    setDropHint(undefined)
    document.body.classList.add('file-drag')
  }
})
window.addEventListener('dragleave', (e) => {
  if (isFiles(e) && --dragDepth <= 0) endFileDrag()
})
window.addEventListener('dragover', (e) => {
  e.preventDefault()
  if (isFiles(e) && e.dataTransfer) e.dataTransfer.dropEffect = store.view === 'reader' ? 'none' : 'copy'
})
// Capture phase: the overlay goes away even when a sidebar row or shelf handles the drop itself.
window.addEventListener('drop', () => endFileDrag(), true)
window.addEventListener('drop', (e) => {
  e.preventDefault()
  if (store.view === 'reader') return
  const paths = [...(e.dataTransfer?.files ?? [])].map((f) => api.pathForFile(f)).filter(Boolean)
  void host.addFiles(paths, tableCollection()?.id)
})

api.openLibrary().then(
  (s) => store.setSnapshot(s),
  (err) => host.status(`Couldn't open the library: ${plainError(err)}.`, { error: true })
)
