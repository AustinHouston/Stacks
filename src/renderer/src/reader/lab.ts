// A bench for the reader and the peek on their own (reader-lab.html in npm run dev:web). Not shipped.
import type { AppHost } from '../contracts'
import { mockApi } from '../mock-api'
import { Store } from '../store'
import { applyTheme, THEMES } from '../theme'
import { peek, reader } from './index'

const api = mockApi()
const store = new Store(api)
applyTheme(new URLSearchParams(location.search).get('theme') ?? 'Light')
const host: AppHost = {
  api,
  store,
  openReader: (key, page) => {
    store.select([key])
    store.setView('reader', key)
    reader.open(key, page)
  },
  closeReader: () => (reader.close(), store.setView('table')),
  peek: (key) => peek.toggle(key, host),
  addFiles: async (paths) => void (await api.addFiles(paths)),
  dropHint: () => undefined,
  showInspector: (key) => store.select([key]),
  trashItems: async () => false,
  discardProposals: () => undefined,
  status: (t) => console.log('[status]', t)
}
reader.mount(document.getElementById('view-reader')!, host)
reader.setVisible?.(true)

// An agent's proposed highlight, to try Keep / Dismiss.
void api.setHighlights('lecun2015deep', [
  { id: 'agent1', page: 1, color: 2, kind: 'highlight', rects: [{ x: 0.12, y: 0.385, w: 0.36, h: 0.014 }], text: 'Sample proposed passage', created: new Date().toISOString(), by: 'Claude', proposed: true }
])

api.openLibrary().then((s) => {
  store.setSnapshot(s)
  const bar = document.getElementById('lab-bar')!
  for (const key of ['lecun2015deep', 'vaswani2017attention', 'ophus2019four']) {
    const b = document.createElement('button')
    b.textContent = key
    b.onclick = () => host.openReader(key)
    bar.appendChild(b)
  }
  const noPdf = s.items.find((i) => !i.pdf)
  if (noPdf) {
    const b = document.createElement('button')
    b.textContent = `${noPdf.key} (no PDF)`
    b.onclick = () => host.openReader(noPdf.key)
    bar.appendChild(b)
  }
  const pk = document.createElement('button')
  pk.textContent = 'Peek lecun2015deep'
  pk.onclick = () => (store.setView('table'), store.select(['lecun2015deep']), host.peek('lecun2015deep'))
  bar.appendChild(pk)
  const sel = document.createElement('select')
  sel.innerHTML = THEMES.map((t) => `<option>${t.name}</option>`).join('')
  sel.onchange = () => applyTheme(sel.value)
  bar.appendChild(sel)
  const key = new URLSearchParams(location.search).get('open')
  if (key) host.openReader(key)
})
