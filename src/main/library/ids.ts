// Recognizing DOIs and arXiv IDs in pasted text, URLs and PDF text. Ported from OpenTex's
// src/renderer/src/doi.ts (parseId/parseIds). Pure.

export interface RefId {
  kind: 'doi' | 'arxiv'
  id: string
}

const DOI_RE = /10\.\d{4,9}\/\S+/
const ARXIV_NEW = /^\d{4}\.\d{4,5}(v\d+)?$/
const ARXIV_OLD = /^[a-z-]+(\.[A-Z]{2})?\/\d{7}(v\d+)?$/

/** Remove punctuation that ends a sentence rather than the DOI. */
export function trimDoi(d: string): string {
  d = d.replace(/[.,;:'"”’>\]]+$/, '')
  // A closing parenthesis belongs to the DOI only if the DOI opened one.
  while (d.endsWith(')') && (d.match(/\(/g) ?? []).length < (d.match(/\)/g) ?? []).length) d = d.slice(0, -1).replace(/[.,;:]+$/, '')
  return d
}

/** arXiv's own DOIs (10.48550/arXiv.1706.03762) are better looked up at arXiv. */
function arxivDoi(doi: string): RefId | null {
  const m = doi.match(/^10\.48550\/arxiv\.(.+)$/i)
  return m && (ARXIV_NEW.test(m[1]) || ARXIV_OLD.test(m[1])) ? { kind: 'arxiv', id: m[1] } : null
}

/** One token (a word on a line) to a DOI or arXiv ID; `strict` requires an explicit DOI/arXiv form. */
export function parseId(token: string, strict = false): RefId | null {
  let t = token.trim().replace(/^<|>$/g, '')
  if (!t) return null
  const arxivUrl = t.match(/^https?:\/\/(?:www\.|export\.)?arxiv\.org\/(?:abs|pdf)\/(.+?)(?:\.pdf)?\/?$/i)
  const arxivPre = t.match(/^arxiv:\s*(.+)$/i)
  const ax = (arxivUrl?.[1] ?? arxivPre?.[1] ?? (strict ? '' : t)).trim()
  if (ax && (ARXIV_NEW.test(ax) || ((arxivUrl || arxivPre) && ARXIV_OLD.test(ax)))) return { kind: 'arxiv', id: ax }
  if (arxivUrl || arxivPre) return null
  const url = t.match(/^https?:\/\/(?:dx\.)?doi\.org\/(.+)$/i)
  if (url) {
    try {
      t = decodeURIComponent(url[1])
    } catch {
      t = url[1]
    }
  } else if (/^doi:\s*/i.test(t)) t = t.replace(/^doi:\s*/i, '')
  else if (strict && !/^10\.\d{4,9}\//.test(t)) return null
  const m = t.match(DOI_RE)
  if (!m || (strict && m.index !== 0)) return null
  const id = trimDoi(m[0])
  if (!/^10\.\d{4,9}\/\S+$/.test(id)) return null
  return arxivDoi(id) ?? { kind: 'doi', id }
}

/** Every DOI or arXiv ID in pasted text (one per line, or separated by spaces), without repeats. */
export function parseIds(text: string): RefId[] {
  const out: RefId[] = []
  const seen = new Set<string>()
  for (const line of text.split(/\r?\n/)) {
    // "doi: 10.1/x" and "arXiv: 2101.00001" have a space after the prefix.
    const tokens = line.trim().replace(/\b(doi|arxiv):\s+/gi, '$1:').split(/\s+/)
    for (const ref of tokens.map((t) => parseId(t)).filter((r): r is RefId => Boolean(r))) {
      const k = `${ref.kind}:${ref.id.toLowerCase()}`
      if (!seen.has(k)) seen.add(k), out.push(ref)
    }
  }
  return out
}

/** The arXiv ID without its version: 1706.03762v7 → 1706.03762. */
export const arxivBase = (id: string): string => id.replace(/v\d+$/, '')

/**
 * The paper's own identifier in the text of a PDF's first page. An arXiv stamp ("arXiv:1706.03762v7
 * [cs.CL] 2 Aug 2023") wins; otherwise the first DOI, which on a first page is nearly always the
 * paper's own (references come later).
 */
export function idFromPageText(text: string): RefId | null {
  const flat = text.replace(/\s+/g, ' ')
  const stamp = flat.match(/arXiv:\s?(\d{4}\.\d{4,5}(?:v\d+)?|[a-z-]+(?:\.[A-Z]{2})?\/\d{7}(?:v\d+)?)/)
  if (stamp) return { kind: 'arxiv', id: arxivBase(stamp[1]) }
  // pdf.js sometimes splits "doi.org/10.1038/ nature14539" over two text items: rejoin after the slash.
  const d = flat.replace(/(10\.\d{4,9}\/) /g, '$1').match(/(?:doi(?:\.org)?[:/]\s*)?(10\.\d{4,9}\/[^\s"<>]+)/i)
  if (d) {
    const id = trimDoi(d[1])
    if (/^10\.\d{4,9}\/\S+$/.test(id)) return arxivDoi(id) ?? { kind: 'doi', id }
  }
  return null
}

/**
 * A DOI recorded in the PDF's own metadata (XMP's prism:doi / dc:identifier, or a /doi entry in the
 * Info dictionary), found in the raw bytes since those parts are usually stored uncompressed. Links in
 * the reference list are deliberately not searched: they point at other papers.
 */
export function idFromPdfMetadata(raw: string): RefId | null {
  const pats = [
    /<prism:doi>\s*(?:doi:)?([^<\s]+)\s*<\/prism:doi>/i,
    /prism:doi="(?:doi:)?([^"\s]+)"/i,
    /<pdfx:doi>\s*([^<\s]+)\s*<\/pdfx:doi>/i,
    /pdfx:doi="([^"\s]+)"/i,
    /<crossmark:DOI>\s*([^<\s]+)\s*<\/crossmark:DOI>/i,
    /<dc:identifier>[\s\S]{0,200}?(?:doi:|doi\.org\/)(10\.\d{4,9}\/[^<\s]+)/i,
    /\/doi\s*\((10\.\d{4,9}\/[^)\s]+)\)/i
  ]
  for (const re of pats) {
    const m = raw.match(re)
    if (!m) continue
    const id = trimDoi(m[1].replace(/^https?:\/\/(dx\.)?doi\.org\//i, ''))
    if (/^10\.\d{4,9}\/\S+$/.test(id)) return arxivDoi(id) ?? { kind: 'doi', id }
  }
  return null
}
