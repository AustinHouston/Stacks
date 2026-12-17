// What a PDF says about itself: page count, Info title/author, and the paper's DOI or arXiv ID
// (from XMP/Info in the raw bytes, then the first page's text). Uses pdf.js's legacy build, which runs
// in Node; no Electron import.
import { idFromPageText, idFromPdfMetadata, type RefId } from './ids'

export interface PdfMeta {
  pages?: number
  title?: string
  author?: string
  id: RefId | null
  firstPage: string // text of page 1, for the cache and for a title guess
}

type PdfJs = typeof import('pdfjs-dist/legacy/build/pdf.mjs')
let pdfjs: Promise<PdfJs> | null = null

/** Load pdf.js once. Its worker runs on this thread: register the worker module so pdf.js finds it when bundled. */
function loadPdfJs(): Promise<PdfJs> {
  pdfjs ??= (async () => {
    const g = globalThis as { pdfjsWorker?: unknown }
    g.pdfjsWorker ??= await import('pdfjs-dist/legacy/build/pdf.worker.mjs')
    return import('pdfjs-dist/legacy/build/pdf.mjs')
  })()
  return pdfjs
}

/** The metadata parts of a PDF are near its start or its end; scanning those keeps huge files cheap. */
function rawText(bytes: Uint8Array): string {
  const n = bytes.length
  const LIMIT = 4 << 20
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return n <= 2 * LIMIT ? buf.toString('latin1') : buf.subarray(0, LIMIT).toString('latin1') + buf.subarray(n - LIMIT).toString('latin1')
}

export async function readPdfMeta(bytes: Uint8Array): Promise<PdfMeta> {
  const fromMeta = idFromPdfMetadata(rawText(bytes))
  const out: PdfMeta = { id: fromMeta, firstPage: '' }
  try {
    const { getDocument } = await loadPdfJs()
    // pdf.js takes ownership of the buffer it's given: hand it a copy.
    const task = getDocument({ data: bytes.slice(), disableFontFace: true, useSystemFonts: false, verbosity: 0 })
    const doc = await task.promise
    try {
      out.pages = doc.numPages
      const md = await doc.getMetadata().catch(() => null)
      const info = (md?.info ?? {}) as { Title?: string; Author?: string }
      if (typeof info.Title === 'string' && info.Title.trim()) out.title = info.Title.trim()
      if (typeof info.Author === 'string' && info.Author.trim()) out.author = info.Author.trim()
      const page = await doc.getPage(1)
      const tc = await page.getTextContent()
      out.firstPage = tc.items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : ' ') : '')).join('')
      out.id ??= idFromPageText(out.firstPage)
    } finally {
      await task.destroy()
    }
  } catch {
    // An unreadable PDF still gets added, named after its file.
  }
  return out
}

// The check for junk Info titles lives with the other guessing in identify.ts.
export { plausibleTitle } from './identify'
