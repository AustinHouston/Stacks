// Citation keys like vaswani2017attention, adapted from OpenTex's makeKey (refs-import.ts).
// A key is also the item's folder name, so it must be safe on every file system and unique
// case-insensitively (macOS and Windows folders ignore case). Pure.
import type { Person } from '../../shared/types'

const STOP = new Set(['a', 'an', 'the', 'on', 'of', 'in', 'for', 'and', 'to', 'with', 'from', 'by', 'at', 'is', 'are', 'towards', 'toward', 'via', 'into', 'its', 'how', 'what', 'why'])

export const ascii = (s: string): string =>
  s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/[øØ]/g, 'o').replace(/[łŁ]/g, 'l').replace(/[æÆ]/g, 'ae').replace(/[^A-Za-z0-9]/g, '').toLowerCase()

/** A key a user brought with them (from their .bib) is kept if it's safe as a folder name. */
export const usableKey = (k: string | undefined): k is string => !!k && /^[A-Za-z0-9][A-Za-z0-9_.+-]{0,79}$/.test(k)

/** family + year + first meaningful title word, e.g. vaswani2017attention. */
export function baseKey(authors: Person[], year: number | undefined, title: string): string {
  const who = ascii(authors[0]?.family ?? '').slice(0, 30) || 'anon'
  // Not the family name again (a file called "Egerton" or "Krivanek1992" by that author), and never a URL's pieces.
  const word = (/:\/|www\./i.test(title) ? '' : title).split(/[\s\-–—:/]+/).map(ascii).find((w) => w.length > 2 && !STOP.has(w) && !w.startsWith(who) && !/^(https?|www)/.test(w)) ?? ''
  return `${who}${year ?? ''}${word.slice(0, 30)}`
}

/** `base`, or base+a, base+b, … base+z, base+a1, … : the first not in `used` (lower-case keys). Adds it to `used`. */
export function uniqueKey(base: string, used: Set<string>): string {
  let key = base
  for (let i = 0; used.has(key.toLowerCase()); i++) key = base + String.fromCharCode(97 + (i % 26)) + (i >= 26 ? Math.floor(i / 26) : '')
  used.add(key.toLowerCase())
  return key
}

export function makeKey(authors: Person[], year: number | undefined, title: string, used: Set<string>, preferred?: string): string {
  if (usableKey(preferred) && !used.has(preferred.toLowerCase())) {
    used.add(preferred.toLowerCase())
    return preferred
  }
  return uniqueKey(baseKey(authors, year, title), used)
}

/** A collection id from its name: "4D-STEM & microscopy" → 4d-stem-microscopy. */
export function slugId(name: string, used: Set<string>): string {
  const base = name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'collection'
  let id = base
  for (let i = 2; used.has(id); i++) id = `${base}-${i}`
  return id
}
