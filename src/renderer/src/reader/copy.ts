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

// ---------- Word snapping ----------
// A selection dragged across a PDF usually starts and ends a few letters into a word. Highlights
// snap to whole words (unless ⌥ is held), so a stored quote never begins "ector counts…".

const WORD = /[\p{L}\p{N}\p{M}]/u
const DIGIT = /\p{N}/u
const LETTER = /\p{L}/u

/** Is the character at `i` part of a word? An apostrophe between letters ("don't") and a point or
 * comma between digits ("3.14", "1,024") count; a hyphen or dash doesn't. */
export function isWordAt(text: string, i: number): boolean {
  const c = text[i]
  if (c === undefined) return false
  if (WORD.test(c)) return true
  const a = text[i - 1] ?? ''
  const b = text[i + 1] ?? ''
  if ((c === "'" || c === '’') && LETTER.test(a) && LETTER.test(b)) return true
  if ((c === '.' || c === ',') && DIGIT.test(a) && DIGIT.test(b)) return true
  return false
}

/** A selection start at `i` moved back to the start of the word it falls inside (unchanged between words). */
export function wordStart(text: string, i: number): number {
  if (!isWordAt(text, i)) return i
  while (i > 0 && isWordAt(text, i - 1)) i--
  return i
}

/** A selection end at `i` (exclusive) moved on to the end of the word it falls inside (unchanged between words). */
export function wordEnd(text: string, i: number): number {
  if (!isWordAt(text, i - 1)) return i
  while (i < text.length && isWordAt(text, i)) i++
  return i
}

/**
 * Snap a range inside a pdf.js text layer to whole words, in place. Each text item is its own <span>,
 * and a word is now and then split across two (a kerning or font change), so the neighbouring span
 * is looked at too when it sits right beside this one on the same line.
 */
export function snapRangeToWords(range: Range, root: Node): void {
  const sc = range.startContainer
  if (sc.nodeType === Node.TEXT_NODE) {
    const node = sc as Text
    const prev = neighbour(node, root, -1)
    const before = prev?.data ?? ''
    const s = wordStart(before + node.data, before.length + range.startOffset)
    if (s >= before.length) range.setStart(node, s - before.length)
    else if (prev) range.setStart(prev, s)
  }
  const ec = range.endContainer
  if (ec.nodeType === Node.TEXT_NODE) {
    const node = ec as Text
    const next = neighbour(node, root, 1)
    const e = wordEnd(node.data + (next?.data ?? ''), range.endOffset)
    if (e <= node.data.length) range.setEnd(node, e)
    else if (next) range.setEnd(next, e - node.data.length)
  }
}

/** The text node just before or after `node` in reading order, if it continues the same line without a gap. */
function neighbour(node: Text, root: Node, dir: -1 | 1): Text | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  walker.currentNode = node
  for (let n = dir < 0 ? walker.previousNode() : walker.nextNode(); n; n = dir < 0 ? walker.previousNode() : walker.nextNode()) {
    if (n.nodeType === Node.ELEMENT_NODE) {
      if ((n as Element).tagName === 'BR') return null
      continue
    }
    const t = n as Text
    if (!t.data) continue
    const a = (dir < 0 ? t : node).parentElement?.getBoundingClientRect()
    const b = (dir < 0 ? node : t).parentElement?.getBoundingClientRect()
    if (!a || !b || !a.height || !b.height) return null
    const hgt = Math.min(a.height, b.height)
    const sameLine = Math.abs(a.top + a.height / 2 - (b.top + b.height / 2)) < hgt * 0.5
    const gap = b.left - a.right
    return sameLine && gap < hgt * 0.15 && gap > -hgt * 0.5 ? t : null
  }
  return null
}
