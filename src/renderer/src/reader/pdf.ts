// pdf.js under Vite (as in OpenTex's pdfview.ts): one worker for the whole page, and a small cache
// of open documents so a quick peek that turns into "Open" doesn't load the file twice.
import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { StacksApi } from '../../../shared/types'

if (!pdfjs.GlobalWorkerOptions.workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

export { pdfjs }
export type { PDFDocumentProxy }

/** CSS pixels per PDF point at 100% (pdf.js's PDF_TO_CSS_UNITS): 100% is the paper's real size. */
export const CSS_PER_PT = 96 / 72

let worker: pdfjs.PDFWorker | null = null
const cache = new Map<string, Promise<PDFDocumentProxy | null>>() // most recently used last
const KEEP = 4
const tasks = new Map<string, pdfjs.PDFDocumentLoadingTask>() // to close a document (pdf.js 6 closes through its loading task)
function destroy(key: string): void {
  tasks.get(key)?.destroy()
  tasks.delete(key)
}
const inUse = new Map<string, string>() // owner (reader, peek) → key it shows; never evicted

/** Say which document a viewer is showing, so the cache doesn't close it underneath. */
export function useDocument(owner: string, key: string | null): void {
  if (key) inUse.set(owner, key)
  else inUse.delete(owner)
}

/** The item's PDF as a pdf.js document, or null when it has none. Shared by the reader and the peek. */
export function loadDocument(api: StacksApi, key: string): Promise<PDFDocumentProxy | null> {
  const hit = cache.get(key)
  if (hit) {
    cache.delete(key)
    cache.set(key, hit)
    return hit
  }
  const p = (async () => {
    const bytes = await api.readPdf(key)
    if (!bytes) return null
    worker ??= new pdfjs.PDFWorker()
    // pdf.js takes ownership of the buffer it's given; hand it a copy so the caller's bytes stay usable.
    const task = pdfjs.getDocument({ data: bytes.slice(), worker })
    tasks.set(key, task)
    return task.promise
  })()
  p.then((d) => d || cache.delete(key), () => (cache.delete(key), destroy(key))) // nothing cached for a missing PDF or a failure
  cache.set(key, p)
  const busy = new Set(inUse.values())
  for (const oldKey of [...cache.keys()]) {
    if (cache.size <= KEEP) break
    if (busy.has(oldKey) || oldKey === key) continue
    cache.delete(oldKey)
    destroy(oldKey)
  }
  return p
}

/** Forget a cached document (its file changed). */
export function forgetDocument(key: string): void {
  const p = cache.get(key)
  if (!p) return
  cache.delete(key)
  destroy(key)
}
