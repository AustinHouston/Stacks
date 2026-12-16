// STUB, owned by the library-core agent: registers an ipcMain.handle('stacks:<method>') for every
// method in API_METHODS (src/shared/types.ts) and sends LibraryEvents to windows on 'stacks:event'.
import { ipcMain } from 'electron'
import { API_METHODS } from '../../shared/types'

export function registerIpc(): void {
  for (const m of API_METHODS) ipcMain.handle(`stacks:${m}`, () => Promise.reject(new Error(`${m} is not built yet`)))
}
