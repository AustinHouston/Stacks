import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { API_METHODS, LibraryEvent, StacksApi } from '../shared/types'

// The only bridge between the page and the system: each StacksApi method is an IPC call
// `stacks:<method>`, handled in src/main/library/ipc.ts.
const api: Record<string, unknown> = {}
for (const m of API_METHODS) api[m] = (...args: unknown[]) => ipcRenderer.invoke(`stacks:${m}`, ...args)
api.pathForFile = (file: File) => webUtils.getPathForFile(file)
api.onEvent = (cb: (e: LibraryEvent) => void) => {
  const fn = (_e: unknown, ev: LibraryEvent): void => cb(ev)
  ipcRenderer.on('stacks:event', fn)
  return () => ipcRenderer.removeListener('stacks:event', fn)
}

contextBridge.exposeInMainWorld('stacks', api as unknown as StacksApi)
