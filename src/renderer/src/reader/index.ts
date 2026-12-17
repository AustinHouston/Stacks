// The reader and the quick peek (see contracts.ts):
//   reader: Mountable & { open(key, page?): void; close(): void }
//   peek:   { toggle(key, host): void; isOpen(): boolean }
//
// Files: pdf.ts (pdf.js, worker, document cache) · pages.ts (the page column, shared by both) ·
// marks.ts (highlights and other marks) · sidebar.ts (thumbnails, contents, highlights, search) ·
// copy.ts (clean copy, quotes) · reader.ts · peek.ts
import type { AppHost, Mountable } from '../contracts'
import { reader as theReader } from './reader'
import { peek as thePeek } from './peek'

export const reader: Mountable & { open(key: string, page?: number): void; close(): void } = {
  mount: (el, host) => theReader.mount(el, host),
  setVisible: (on) => theReader.setVisible(on),
  open: (key, page) => void theReader.open(key, page),
  close: () => theReader.close()
}

export const peek: { toggle(key: string, host: AppHost): void; isOpen(): boolean } = {
  toggle: (key, host) => thePeek.toggle(key, host),
  isOpen: () => thePeek.isOpen()
}
