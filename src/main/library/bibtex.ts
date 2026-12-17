// BibTeX in and out. Parsing (with nested braces) is ported from OpenTex's parseEntry
// (src/renderer/src/doi.ts); export writes proper BibTeX from Items. Pure.
import type { Item, Person } from '../../shared/types'

export interface BibEntry {
  type: string // lower case
  key: string
  fields: Record<string, string> // lower-case names; values as written, braces inside kept
}

/** Each @type{…} chunk of a .bib text, balanced on braces. */
export function splitEntries(text: string): string[] {
  const out: string[] = []
  let i = text.indexOf('@')
  while (i >= 0) {
    const open = text.slice(i).search(/[{(]/)
    if (open < 0) break
    let depth = 0
    let j = i + open
    for (; j < text.length; j++) {
      if (text[j] === '\\') j++
      else if (text[j] === '{' || text[j] === '(') depth++
      else if ((text[j] === '}' || text[j] === ')') && --depth === 0) break
    }
    out.push(text.slice(i, j + 1))
    i = text.indexOf('@', j + 1)
  }
  return out
}

/** One entry, fields with nested braces, "quoted" values, bare numbers and # concatenation. */
export function parseEntry(src: string, strings: Record<string, string> = {}): BibEntry | null {
  const head = src.match(/@\s*(\w+)\s*[{(]\s*([^,\s]*)\s*,/)
  if (!head) return null
  const fields: Record<string, string> = {}
  let i = head.index! + head[0].length
  const n = src.length
  const readValue = (): string => {
    if (src[i] === '{') {
      let depth = 0
      const start = i + 1
      for (; i < n; i++) {
        if (src[i] === '\\') i++
        else if (src[i] === '{') depth++
        else if (src[i] === '}' && --depth === 0) break
      }
      const v = src.slice(start, i)
      i++
      return v
    }
    if (src[i] === '"') {
      const start = i + 1
      let depth = 0
      for (i++; i < n; i++) {
        if (src[i] === '\\') i++
        else if (src[i] === '{') depth++
        else if (src[i] === '}') depth--
        else if (src[i] === '"' && depth <= 0) break
      }
      const v = src.slice(start, i)
      i++
      return v
    }
    const bare = /^[^,}#\s)]+/.exec(src.slice(i))?.[0] ?? ''
    i += bare.length
    return strings[bare.toLowerCase()] ?? MONTHS_LONG[bare.toLowerCase()] ?? bare
  }
  while (i < n) {
    const m = /^\s*([A-Za-z][\w:.+-]*)\s*=\s*/.exec(src.slice(i, i + 200))
    if (!m) break
    const name = m[1].toLowerCase()
    i += m[0].length
    let value = readValue()
    // "a" # " b" # month
    for (let c = /^\s*#\s*/.exec(src.slice(i)); c; c = /^\s*#\s*/.exec(src.slice(i))) {
      i += c[0].length
      value += readValue()
    }
    fields[name] = value
    i += /^\s*,?/.exec(src.slice(i))![0].length
  }
  return { type: head[1].toLowerCase(), key: head[2], fields }
}

const MONTHS_LONG: Record<string, string> = {
  jan: 'January', feb: 'February', mar: 'March', apr: 'April', may: 'May', jun: 'June',
  jul: 'July', aug: 'August', sep: 'September', oct: 'October', nov: 'November', dec: 'December'
}

/** Every entry in a .bib text (with @string macros applied; @comment and @preamble skipped). */
export function parseBibtex(text: string): BibEntry[] {
  const strings: Record<string, string> = {}
  const out: BibEntry[] = []
  for (const chunk of splitEntries(text)) {
    const t = chunk.match(/^@\s*(\w+)/)?.[1].toLowerCase()
    if (t === 'comment' || t === 'preamble') continue
    if (t === 'string') {
      const m = chunk.match(/^@\s*string\s*[{(]\s*(\w+)\s*=\s*([\s\S]*)[})]$/i)
      if (m) {
        const e = parseEntry(`@x{k, v = ${m[2]}}`, strings)
        if (e) strings[m[1].toLowerCase()] = e.fields.v ?? ''
      }
      continue
    }
    const e = parseEntry(chunk, strings)
    if (e) out.push(e)
  }
  return out
}

// ---------- LaTeX → Unicode, for the readable text kept in item.json ----------

const ACCENTS: Record<string, string> = {
  "'": '́', '`': '̀', '^': '̂', '"': '̈', '~': '̃', '=': '̄', '.': '̇',
  u: '̆', v: '̌', H: '̋', c: '̧', k: '̨', r: '̊', d: '̣', b: '̱'
}
const LETTERS: Record<string, string> = {
  ss: 'ß', o: 'ø', O: 'Ø', l: 'ł', L: 'Ł', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', aa: 'å', AA: 'Å', i: 'ı', j: 'ȷ',
  dh: 'ð', DH: 'Ð', th: 'þ', TH: 'Þ', ng: 'ŋ', NG: 'Ŋ'
}
const SYMBOLS: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', iota: 'ι',
  kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ',
  varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π',
  Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω', textendash: '–', textemdash: '—', textasciitilde: '~', textbackslash: '\\',
  textregistered: '®', texttrademark: '™', textcopyright: '©', textdegree: '°', degree: '°', times: '×', pm: '±',
  approx: '≈', leq: '≤', geq: '≥', rightarrow: '→', to: '→', infty: '∞', hbar: 'ℏ', AA: 'Å', angstrom: 'Å', S: '§', dag: '†'
}

/** BibTeX/LaTeX text to plain Unicode: accents, dashes, escapes, \emph{…}; braces dropped. */
export function latexToUnicode(s: string): string {
  let t = s
  // Accents: \'e, \'{e}, {\'e}, \"{\i}, \c{c}
  t = t.replace(/\\(['`^"~=.])\s*\{?\\?([A-Za-z])\}?/g, (_m, a: string, c: string) => (c === 'i' ? 'i' : c) + ACCENTS[a])
  t = t.replace(/\\([uvHckrdb])\s*\{\\?([A-Za-z])\}/g, (_m, a: string, c: string) => (c === 'i' ? 'i' : c) + ACCENTS[a])
  t = t.replace(/\\([uvHckrdb]) ([A-Za-z])/g, (_m, a: string, c: string) => c + ACCENTS[a])
  t = t.replace(/\\(ss|ae|AE|oe|OE|aa|AA|dh|DH|th|TH|ng|NG|[oOlLij])(?![A-Za-z])\s?/g, (_m, l: string) => LETTERS[l])
  t = t.replace(/\\(?:textit|textbf|emph|textsc|textrm|textsf|texttt|mathrm|mathit|mathbf|text|textup|textnormal|mbox|url)\s*\{/g, '{')
  t = t.replace(/\\([A-Za-z]+)(?![A-Za-z])\s?/g, (m, name: string) => SYMBOLS[name] ?? m)
  t = t.replace(/\\([&%#_${}])/g, '$1')
  t = t.replace(/---/g, '—').replace(/--/g, '–').replace(/(^|[^\\])~/g, '$1 ').replace(/``|''/g, '"')
  // Math: drop $ and turn simple sub/superscripts into plain text (MoS$_2$ → MoS2).
  t = t.replace(/\$([^$]*)\$/g, (_m, x: string) => x.replace(/[_^]\{?([^{}]*)\}?/g, '$1'))
  t = t.replace(/(^|[^\\])[{}]/g, '$1').replace(/(^|[^\\])[{}]/g, '$1')
  return t.normalize('NFC').replace(/ /g, ' ').replace(/\s+/g, ' ').trim()
}

// ---------- Names ----------

/** Split a BibTeX name list ("A and B and others") at top-level " and ". */
export function splitNames(s: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  const words = s.split(/(\s+and\s+|[{}])/i)
  for (const w of words) {
    if (w === '{') depth++
    else if (w === '}') depth--
    if (depth === 0 && /^\s+and\s+$/i.test(w)) {
      out.push(cur)
      cur = ''
    } else cur += w
  }
  out.push(cur)
  return out.map((x) => x.trim()).filter((x) => x && !/^others$/i.test(x))
}

/** One BibTeX name ("Last, First", "First von Last", "{ACME Collaboration}") to a Person, LaTeX decoded. */
export function parseName(raw: string, decode = true): Person {
  const d = (x: string): string => (decode ? latexToUnicode(x) : x.replace(/[{}]/g, '').trim())
  const s = raw.trim()
  if (/^\{[^{}]*\}$/.test(s)) return { family: d(s) } // a corporate name, kept whole
  // Commas at the top level only.
  const parts: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of s) {
    if (ch === '{') depth++
    if (ch === '}') depth--
    if (ch === ',' && depth === 0) parts.push(cur), (cur = '')
    else cur += ch
  }
  parts.push(cur)
  if (parts.length >= 2) {
    // "Last, Jr, First" or "Last, First"
    const given = parts.length === 3 ? parts[2] : parts[1]
    const family = parts.length === 3 ? `${parts[0]}, ${parts[1]}` : parts[0]
    return given.trim() ? { family: d(family), given: d(given) } : { family: d(family) }
  }
  // "First von Last": the family name starts at the first lower-case word (von, van der, de la), else it's the last word.
  const words = s.split(/\s+(?![^{]*\})/)
  if (words.length === 1) return { family: d(words[0]) }
  let at = words.findIndex((w, i) => i > 0 && i < words.length - 1 && /^[a-z]/.test(w))
  if (at < 0) at = words.length - 1
  return { family: d(words.slice(at).join(' ')), given: d(words.slice(0, at).join(' ')) }
}

// ---------- Export: Items → BibTeX ----------

const GREEK: Record<string, string> = Object.fromEntries(
  Object.entries(SYMBOLS).filter(([k, v]) => /^[A-Za-z]+$/.test(k) && /[Ͱ-Ͽ]/.test(v) && k !== 'varepsilon' && k !== 'varphi').map(([k, v]) => [v, `$\\${k}$`])
)
const MARKS: Record<string, string> = Object.fromEntries(Object.entries(ACCENTS).map(([k, v]) => [v, k]))
const LETTER_OUT: Record<string, string> = Object.fromEntries(Object.entries(LETTERS).filter(([k]) => k !== 'i' && k !== 'j').map(([k, v]) => [v, `{\\${k}}`]))

const PUNCT: Record<string, string> = { '—': '---', '–': '--', '“': '``', '”': "''", '‘': '`', '’': "'", '\u00a0': '~' }

/** Plain text to BibTeX that compiles with pdfLaTeX: specials escaped, accents as {\'e}, Greek in math. */
export function unicodeToLatex(s: string): string {
  const chars = [...s.normalize('NFD')]
  let out = ''
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]
    let t =
      c === '\\' ? '\\textbackslash{}'
      : '&%#_${}'.includes(c) ? `\\${c}`
      : c === '~' ? '\\textasciitilde{}'
      : (LETTER_OUT[c] ?? GREEK[c] ?? PUNCT[c] ?? c)
    // Combining marks after a letter: é (e + U+0301) → {\'e}.
    while (i + 1 < chars.length && /[\u0300-\u036f]/.test(chars[i + 1])) {
      const cmd = MARKS[chars[++i]]
      if (!cmd) continue
      const base = t === 'i' ? '\\i' : t
      t = /[A-Za-z]/.test(cmd) ? `{\\${cmd}{${base}}}` : `{\\${cmd}${base}}`
    }
    out += t
  }
  return out
}

const BIB_TYPE: Record<Item['type'], string> = {
  article: 'article', book: 'book', inproceedings: 'inproceedings', incollection: 'incollection',
  thesis: 'phdthesis', report: 'techreport', preprint: 'misc', misc: 'misc'
}

const nameOut = (p: Person): string => {
  const fam = unicodeToLatex(p.family)
  // A family name with a comma or several capitalized words (a collaboration) is braced so BibTeX keeps it whole.
  const family = !p.given && /\s/.test(p.family) ? `{${fam}}` : fam
  return p.given ? `${family}, ${unicodeToLatex(p.given)}` : family
}

/** One BibTeX entry for an item. */
export function itemToBibtex(it: Item): string {
  const f: [string, string][] = []
  const add = (k: string, v: string | number | undefined, raw = false): void => {
    if (v === undefined || v === '') return
    f.push([k, raw ? String(v) : unicodeToLatex(String(v))])
  }
  if (it.authors.length) f.push(['author', it.authors.map(nameOut).join(' and ')])
  // Double braces keep the title's capitalization as entered.
  if (it.title) f.push(['title', `{${unicodeToLatex(it.title)}}`])
  const venue = it.journal && !(it.type === 'preprint' && /^arxiv$/i.test(it.journal)) ? it.journal : undefined
  const venueField = { article: 'journal', inproceedings: 'booktitle', incollection: 'booktitle', book: 'publisher', thesis: 'school', report: 'institution', preprint: 'journal', misc: 'howpublished' }[it.type]
  add(venueField, venue)
  add('year', it.year, true)
  add('volume', it.volume)
  add('number', it.issue)
  add('pages', it.pages?.replace(/\s*[–—-]+\s*/g, '--'), true)
  add('doi', it.doi, true)
  if (it.arxiv) {
    add('eprint', it.arxiv, true)
    add('archiveprefix', 'arXiv', true)
    if (it.type === 'preprint' && !venue) add('howpublished', `arXiv:${it.arxiv}`, true)
  }
  add('url', it.url, true)
  if (it.tags.length) add('keywords', it.tags.join(', '))
  const width = Math.max(...f.map(([k]) => k.length))
  const lines = f.map(([k, v]) => `  ${k.padEnd(width)} = {${v}}`)
  return `@${BIB_TYPE[it.type]}{${it.key},\n${lines.join(',\n')}\n}`
}

export function itemsToBibtex(items: Item[]): string {
  return items.map(itemToBibtex).join('\n\n') + (items.length ? '\n' : '')
}
