// The shell: theme, the toolbar, the three columns, view switching, and wiring the modules together.
// The modules themselves live in table/, shelf/, raccoon/ and reader/ (see contracts.ts).
import './styles.css'
import { StacksApi } from '../../shared/types'
import { AppHost } from './contracts'
import { mockApi } from './mock-api'
import { Store, View } from './store'
import { applyTheme } from './theme'
import { inspector, quickAdd, sidebar, table } from './table'
import { shelf } from './shelf'
import { peek, reader } from './reader'

const api: StacksApi = (window as unknown as { stacks?: StacksApi }).stacks ?? mockApi()
const store = new Store(api)
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

applyTheme(localStorage.getItem('stacks.theme') ?? undefined)

let statusTimer = 0
const host: AppHost = {
  api,
  store,
  openReader: (key) => {
    store.select([key])
    store.setView('reader', key)
    reader.open(key)
  },
  peek: (key) => peek.toggle(key, host),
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
let lastList: Exclude<View, 'reader'> = (localStorage.getItem('stacks.view') as 'table' | 'shelves') === 'shelves' ? 'shelves' : 'table'

function showView(): void {
  const v = store.view
  for (const name of ['table', 'shelves', 'reader'] as const) $(`view-${name}`).hidden = v !== name
  shelf.setVisible?.(v === 'shelves')
  reader.setVisible?.(v === 'reader')
  $('view-btn-table').setAttribute('aria-selected', String(v === 'table'))
  $('view-btn-shelves').setAttribute('aria-selected', String(v === 'shelves'))
  document.body.dataset.view = v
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
    reader.close()
    store.setView(lastList)
  }
})

// Dropping files anywhere adds them.
window.addEventListener('dragover', (e) => e.preventDefault())
window.addEventListener('drop', async (e) => {
  e.preventDefault()
  const paths = [...(e.dataTransfer?.files ?? [])].map((f) => api.pathForFile(f)).filter(Boolean)
  if (!paths.length) return
  const r = await api.addFiles(paths)
  host.status(r.ok ? `Added ${r.keys.length} to New arrivals${r.duplicates.length ? `, ${r.duplicates.length} already in the library` : ''}.` : r.error)
})

api.openLibrary().then((s) => store.setSnapshot(s), (err) => host.status(`Couldn't open the library: ${(err as Error).message}`))
