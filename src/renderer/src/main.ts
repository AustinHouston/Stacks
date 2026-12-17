// The shell: theme, the toolbar, the three columns, view switching, and wiring the modules together.
// The modules themselves live in table/, shelf/, raccoon/ and reader/ (see contracts.ts).
import './styles.css'
import { StacksApi } from '../../shared/types'
import { AppHost } from './contracts'
import { mockApi } from './mock-api'
import { Store, View } from './store'
import { applyTheme, SYSTEM, THEMES, themeChoice } from './theme'
import { inspector, quickAdd, sidebar, table } from './table'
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
  openReader: (key) => {
    store.select([key])
    store.setView('reader', key)
    reader.open(key)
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
      return host.status(`Couldn't add: ${(err as Error).message}`)
    }
    if (!r.ok) return host.status(r.error)
    const where = name ? `“${name}”` : 'New arrivals'
    const parts: string[] = []
    if (r.keys.length) parts.push(`Added ${plural(r.keys.length, 'paper')} to ${where}`)
    if (r.duplicates.length) parts.push(`${plural(r.duplicates.length, 'paper')} already in the library${name ? `, now also in ${where}` : ''}`)
    if (r.errors?.length) parts.push(`${r.errors.length} couldn't be read: ${r.errors[0]}`)
    host.status(parts.join('. ') + '.')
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
  status: (text) => {
    $('status').textContent = text
    clearTimeout(statusTimer)
    statusTimer = window.setTimeout(() => ($('status').textContent = ''), 6000)
  }
}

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

function refreshCount(): void {
  const n = store.visibleItems().length
  const total = store.snap?.items.length ?? 0
  $('count').textContent = n === total ? `${total} items` : `${n} of ${total} items`
}
store.on('snapshot', refreshCount)
store.on('filter', refreshCount)
store.on('snapshot', () => ($('lib-name').textContent = store.snap?.library.name ?? 'Stacks'))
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

window.addEventListener('keydown', (e) => {
  const mod = e.metaKey || e.ctrlKey
  if (mod && e.key === '1') return e.preventDefault(), store.setView('table')
  if (mod && e.key === '2') return e.preventDefault(), store.setView('shelves')
  if (mod && e.key.toLowerCase() === 'f') return e.preventDefault(), search.focus(), search.select()
  if (typing(e.target)) return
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
function tableCollection(): { id: string; name: string } | null {
  const s = store.source
  if (store.view !== 'table' || s.kind !== 'collection') return null
  const c = store.snap?.collections.find((x) => x.id === s.id)
  return c ? { id: c.id, name: c.name } : null
}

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

api.openLibrary().then((s) => store.setSnapshot(s), (err) => host.status(`Couldn't open the library: ${(err as Error).message}`))
