import { resolve } from 'path'
import { defineConfig } from 'vite'

// The renderer on its own in a browser, with the sample library from src/renderer/src/mock-api.ts
// standing in for the Electron main process. For quick UI work and screenshots: npm run dev:web
export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  server: { port: 5199, strictPort: true }
})
