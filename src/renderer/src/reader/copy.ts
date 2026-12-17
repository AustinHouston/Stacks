// Clean copy: text selected in a PDF comes out as the sentence the author wrote, not as the lines the
// typesetter broke it into. Pure functions, so they're easy to test (copy.test.ts).
import type { Item } from '../../../shared/types'
import { authorShort } from '../../../shared/types'

const LIGATURES: Record<string, string> = { 'ﬀ': 'ff', 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬃ': 'ffi', 'ﬄ': 'ffl', 'ﬅ': 'st', 'ﬆ': 'st' }

/** Replace typographic ligatures (ﬁ ﬂ ﬀ ﬃ ﬄ) with their letters. */
export function unligature(s: string): string {
  return s.replace(/[ﬀ-ﬆ]/g, (c) => LIGATURES[c] ?? c)
}

/**
 * Text as it should land on the clipboard:
 * - ligatures become letters;
 * - a word broken across lines with a hyphen ("detec-↵tor") is joined ("detector");
 * - wrapped lines are joined into one paragraph (a blank line still separates paragraphs);
 * - runs of spaces collapse to one.
 */
export function cleanText(raw: string): string {
  let s = unligature(raw).replace(/\r\n?/g, '\n').replace(/­/g, '').replace(/[\t ]/g, ' ')
  // A hyphen at the end of a line between two letters, the next line starting in lower case.
  s = s.replace(/(\p{L})[-‐]\s*\n\s*(?=\p{Ll})/gu, '$1')
  // Before a capital or a digit the hyphen is part of the word ("Monte-↵Carlo", "Timepix-↵4"): keep it.
  s = s.replace(/(\p{L})([-‐])\s*\n\s*(?=[\p{Lu}\d])/gu, '$1$2')
  return s
    .split(/\n[ \t]*\n+/) // paragraphs
    .map((p) => p.replace(/\s*\n\s*/g, ' ').replace(/ {2,}/g, ' ').trim())
    .filter(Boolean)
    .join('\n\n')
}

/** `"…" (Vaswani et al. 2017, p. 4)` */
export function quote(text: string, item: Pick<Item, 'authors' | 'year'> | undefined, page: number): string {
  const who = item ? authorShort(item.authors) : ''
  const cite = [who, item?.year].filter(Boolean).join(' ')
  return `“${cleanText(text)}” (${cite ? `${cite}, ` : ''}p. ${page})`
}

/**
 * A range's text with line ends: Range.toString() drops the <br>s pdf.js puts at the end of each line,
 * which glues the last word of one line to the first of the next.
 */
export function rangeText(range: Range): string {
  const root = range.commonAncestorContainer
  if (root.nodeType === Node.TEXT_NODE) return range.toString()
  let out = ''
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!range.intersectsNode(n)) continue
    if (n.nodeType === Node.TEXT_NODE) {
      const t = n as Text
      const start = n === range.startContainer ? range.startOffset : 0
      const end = n === range.endContainer ? range.endOffset : t.data.length
      out += t.data.slice(start, end)
    } else if ((n as Element).tagName === 'BR') out += '\n'
  }
  return out
}
