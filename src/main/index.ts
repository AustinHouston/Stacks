import { app, BrowserWindow, nativeImage, shell } from 'electron'
import { join } from 'path'
import { registerIpc } from './library/ipc'

// The app icon (scripts/make-icon.mjs draws it). out/main/index.js → ../../build/icon.png. A copy of the app
// without build/ (the e2e run) just keeps Electron's icon.
const icon = nativeImage.createFromPath(join(__dirname, '../../build/icon.png'))
const ICON = icon.isEmpty() ? undefined : icon

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 800,
    minHeight: 480,
    title: 'Stacks',
    icon: ICON,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  win.once('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  if (process.env['ELECTRON_RENDERER_URL']) win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else win.loadFile(join(__dirname, '../renderer/index.html'))
  return win
}

app.whenReady().then(() => {
  registerIpc()
  // Unpackaged, macOS shows Electron's own icon in the Dock unless told otherwise.
  if (process.platform === 'darwin' && ICON) app.dock?.setIcon(ICON)
  createWindow()
  app.on('activate', () => {
    if (!BrowserWindow.getAllWindows().length) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
