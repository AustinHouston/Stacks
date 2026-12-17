// The page's window.stacks calls, handled here: one ipcMain.handle('stacks:<method>') per
// API_METHODS entry (src/shared/types.ts), and LibraryEvents sent to every window on 'stacks:event'.
// This is the only library module that imports Electron.
import { app, BrowserWindow, dialog, ipcMain, net, shell } from 'electron'
import { join } from 'path'
import { API_METHODS, type AddOptions, type ApiMethod, type LibraryEvent, type StacksApi } from '../../shared/types'
import type { Fetch } from './lookup'
import { Session } from './session'
import type { Library } from './store'

let session: Session | null = null
/** How long quitting waits for changes under way to be written. */
const QUIT_WAIT_MS = 10_000

function broadcast(e: LibraryEvent): void {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('stacks:event', e)
}

function getSession(): Session {
  session ??= new Session({
    settingsPath: join(app.getPath('userData'), 'stacks-settings.json'),
    home: app.getPath('home'),
    deps: { emit: broadcast, trash: (p) => shell.trashItem(p), fetch: net.fetch as unknown as Fetch }
  })
  return session
}

/** The open library, opening the last one first if the page hasn't yet. */
async function ready(): Promise<Library> {
  const s = getSession()
  if (!s.lib) await s.open()
  return s.current()
}

const str = (v: unknown): string => String(v ?? '')
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : [])
const addOpts = (v: unknown): AddOptions => (v && typeof v === 'object' && typeof (v as AddOptions).collection === 'string' ? { collection: (v as AddOptions).collection } : {})
const obj = <T>(v: T): T => (v && typeof v === 'object' ? v : ({} as T))

type Handlers = { [M in ApiMethod]: (...args: Parameters<StacksApi[M]>) => ReturnType<StacksApi[M]> }

const handlers: Handlers = {
  openLibrary: (root) => getSession().open(root ? str(root) : undefined),
  chooseLibrary: async () => {
    const win = BrowserWindow.getFocusedWindow()
    const opts: Electron.OpenDialogOptions = {
      title: 'Open or create a library',
      buttonLabel: 'Use as library',
      message: 'Choose a folder. If it isn’t a library yet, Stacks makes it one.',
      properties: ['openDirectory', 'createDirectory']
    }
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (r.canceled || !r.filePaths[0]) return null
    return getSession().open(r.filePaths[0])
  },
  snapshot: () => getSession().snapshot(),
  updateItem: async (key, patch) => (await ready()).updateItem(str(key), obj(patch)),
  updateItems: async (keys, patch) => (await ready()).updateItems(strs(keys), obj(patch)),
  setOrder: async (id, keys) => (await ready()).setOrder(str(id), Array.isArray(keys) ? keys.filter((k): k is string => typeof k === 'string') : []),
  addFiles: async (paths, opts) => (await ready()).addFiles(strs(paths), addOpts(opts)),
  addText: async (text, opts) => (await ready()).addText(str(text).slice(0, 2_000_000), addOpts(opts)),
  removeItems: async (keys) => (await ready()).removeItems(strs(keys)),
  createCollection: async (name, parent, row) => (await ready()).createCollection(str(name), parent ? str(parent) : undefined, row ? str(row) : undefined),
  updateCollection: async (id, patch) => (await ready()).updateCollection(str(id), obj(patch)),
  deleteCollection: async (id) => (await ready()).deleteCollection(str(id)),
  readPdf: async (key) => (await ready()).readPdf(str(key)),
  getNotes: async (key) => (await ready()).getNotes(str(key)),
  setNotes: async (key, md) => (await ready()).setNotes(str(key), str(md)),
  getHighlights: async (key) => (await ready()).getHighlights(str(key)),
  setHighlights: async (key, hs) => (await ready()).setHighlights(str(key), Array.isArray(hs) ? hs : []),
  acceptProposal: async (keys) => (await ready()).acceptProposal(strs(keys)),
  rejectProposal: async (keys) => (await ready()).rejectProposal(strs(keys)),
  exportBibtex: async (keys) => (await ready()).exportBibtex(strs(keys)),
  chooseFiles: async (kind) => {
    const bib = kind === 'bib'
    const win = BrowserWindow.getFocusedWindow()
    const opts: Electron.OpenDialogOptions = {
      title: bib ? 'Import references' : 'Add PDFs',
      buttonLabel: bib ? 'Import' : 'Add',
      properties: ['openFile', 'multiSelections'],
      filters: bib
        ? [{ name: 'References (BibTeX, RIS, EndNote XML, CSL JSON)', extensions: ['bib', 'bibtex', 'ris', 'nbib', 'xml', 'json'] }]
        : [{ name: 'PDFs', extensions: ['pdf'] }]
    }
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    return r.canceled ? [] : r.filePaths
  },
  reveal: async (key) => {
    const l = await ready()
    if (key) shell.showItemInFolder(join(l.root, 'items', str(key)))
    else await shell.openPath(l.root)
  }
}

export function registerIpc(): void {
  for (const m of API_METHODS) {
    const fn = handlers[m] as (...a: unknown[]) => Promise<unknown>
    ipcMain.handle(`stacks:${m}`, (_e, ...args: unknown[]) => fn(...args))
  }
  // On quit, let changes already under way finish (a big add, a reorder), write the index cache and stop
  // watching, then quit for real. Without the wait, quitting mid-add left part of it on disk. The second quit waits a
  // turn: called while Electron is still unwinding the quit just prevented (when there was nothing to wait for), it's ignored.
  let closing = false
  app.on('will-quit', (e) => {
    if (closing || !session?.lib) return
    closing = true
    e.preventDefault()
    const limit = new Promise((r) => setTimeout(r, QUIT_WAIT_MS))
    void Promise.race([session.close().catch((err) => console.warn('[stacks] closing the library:', err)), limit]).finally(() => setTimeout(() => app.quit(), 0))
  })
}
