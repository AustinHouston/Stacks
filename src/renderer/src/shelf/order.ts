// What stands where, before any pixels: which collections get a stack and in what order, the books of a
// room in their hand-arranged order, and what a project library's sign says. Pure (no DOM), so it's tested.
import { Collection, Item, LibraryInfo, LibrarySnapshot } from '../../../shared/types'

/** Waiting on the New arrivals cart rather than on a shelf. */
export const onCart = (i: Item): boolean => !!(i.inbox || i.proposedBy)

/** The id of the room for books in no collection. */
export const UNSHELVED = '\u0000unshelved'

export interface StackSpec {
  id: string | null // collection id; UNSHELVED for loose books; null for a project library with no collection here
  name: string
  row: string
  project?: LibraryInfo
  items: Item[] // in room order
  count: number
}

export interface GroupSpec {
  row: string
  stacks: StackSpec[]
}

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })
const byYear = (a: Item, b: Item): number =>
  (a.year ?? 9999) - (b.year ?? 9999) || collator.compare(a.authors[0]?.family ?? a.title, b.authors[0]?.family ?? b.title) || collator.compare(a.title, b.title)
const byAdded = (a: Item, b: Item): number => a.added.localeCompare(b.added) || collator.compare(a.key, b.key)

/** A room's books in hand order: `order` first (stale keys ignored), then the rest in the order they were filed.
 *  With no order, by year, oldest first. */
export function roomOrder(items: Item[], order: readonly string[] | undefined): Item[] {
  if (!order) return [...items].sort(byYear)
  const by = new Map(items.map((i) => [i.key, i]))
  const out: Item[] = []
  const seen = new Set<string>()
  for (const k of order) {
    const it = by.get(k)
    if (it && !seen.has(k)) out.push(it), seen.add(k)
  }
  out.push(...items.filter((i) => !seen.has(i.key)).sort(byAdded))
  return out
}

/** Move `keys` to position `at` of `order` (an index into `order` as it was, before they left it). */
export function moveKeys(order: readonly string[], keys: readonly string[], at: number): string[] {
  const moving = new Set(keys)
  const before = order.slice(0, Math.max(0, at)).filter((k) => !moving.has(k)).length
  const rest = order.filter((k) => !moving.has(k))
  rest.splice(before, 0, ...keys)
  return rest
}

export const rowOf = (c: Collection): string => c.row?.trim() || 'Collections'

/** Every collection as a stack, grouped by row: Projects first, then the rest in the order they first appear. */
export function stackGroups(snap: LibrarySnapshot | null, override?: { id: string; keys: string[] } | null): GroupSpec[] {
  const items = snap?.items ?? []
  const collections = snap?.collections ?? []
  const projects = snap?.projects ?? []
  const known = new Set(collections.map((c) => c.id))
  // A book filed into a collection stands in its room even while it also waits on the cart (details guessed);
  // an agent's proposal stays off the shelves until it's accepted.
  const inC = new Map<string, Item[]>(collections.map((c) => [c.id, []]))
  const loose: Item[] = []
  for (const it of items) {
    if (it.proposedBy) continue
    const ids = it.collections.filter((id) => known.has(id))
    if (!ids.length && !onCart(it)) loose.push(it)
    for (const id of new Set(ids)) inC.get(id)!.push(it)
  }
  const rows: string[] = []
  for (const c of collections) if (!rows.includes(rowOf(c))) rows.push(rowOf(c))
  if (projects.length && !rows.includes('Projects')) rows.unshift('Projects')
  rows.sort((a, b) => (a === 'Projects' ? -1 : b === 'Projects' ? 1 : 0))
  if (!rows.length) rows.push('Collections')

  const matched = new Set<string>()
  const groups: GroupSpec[] = rows.map((row) => {
    const stacks: StackSpec[] = []
    for (const c of collections) {
      if (rowOf(c) !== row) continue
      const project = row === 'Projects' ? projects.find((p) => p.name === c.name && !matched.has(p.root)) : undefined
      if (project) matched.add(project.root)
      const order = override && override.id === c.id ? override.keys : c.order
      const list = roomOrder(inC.get(c.id)!, order)
      stacks.push({ id: c.id, name: c.name, row, project, items: list, count: list.length })
    }
    if (row === 'Projects')
      for (const p of projects) if (!matched.has(p.root)) stacks.push({ id: null, name: p.name, row, project: p, items: [], count: p.count ?? 0 })
    return { row, stacks }
  })
  if (loose.length) {
    const last = groups[groups.length - 1]
    last.stacks.push({ id: UNSHELVED, name: 'Unshelved', row: last.row, items: roomOrder(loose, undefined), count: loose.length })
  }
  return groups.filter((g) => g.stacks.length)
}

// ---------- A project library's sign ----------

export interface SignPart {
  text: string
  tone: 'ink' | 'green' | 'amber' | 'red' | 'blue'
}

/** The sign as short glyphs: ⎇ git, ⌂ local folder, ☁ cloud; ● in sync, ✎ uncommitted, ↑2 to push, ↓1 to pull. */
export function signParts(p: LibraryInfo): SignPart[] {
  const s = p.sign
  const out: SignPart[] = []
  out.push({ text: s.kind === 'local' ? '⌂' : s.kind === 'cloud' ? '☁' : '⎇', tone: 'ink' })
  const git = s.kind === 'git-local' || s.kind === 'git-remote'
  const ahead = s.kind === 'git-remote' ? (s.ahead ?? 0) : 0
  const behind = s.kind === 'git-remote' ? (s.behind ?? 0) : 0
  if (s.kind === 'git-remote' && !s.dirty && !ahead && !behind) out.push({ text: '●', tone: 'green' })
  if (git && s.dirty) out.push({ text: '✎', tone: 'amber' })
  if (ahead) out.push({ text: `↑${Math.min(99, ahead)}`, tone: 'red' })
  if (behind) out.push({ text: `↓${Math.min(99, behind)}`, tone: 'blue' })
  return out
}

export function signText(p: LibraryInfo): string {
  const s = p.sign
  const parts: string[] = []
  if (s.kind === 'local') parts.push('Local folder')
  else if (s.kind === 'git-local') parts.push('Git, no remote')
  else if (s.kind === 'git-remote') parts.push('Git with a remote')
  else parts.push(s.cloud ? `In ${s.cloud}` : 'In a cloud folder')
  if (s.dirty) parts.push('uncommitted changes')
  if (s.ahead) parts.push(`${s.ahead} to push`)
  if (s.behind) parts.push(`${s.behind} to pull`)
  if (s.kind === 'git-remote' && !s.dirty && !s.ahead && !s.behind) parts.push('in sync')
  return parts.join(', ')
}

/** The name on a spine: the first author's family name, or the title's first word when there are no authors. */
export function spineName(item: Item): string {
  const fam = item.authors[0]?.family?.trim()
  if (fam) return fam
  return item.title.trim().split(/\s+/)[0] || 'Untitled'
}

export const spineYear = (item: Item): string => (item.year ? String(item.year) : 'n.d.')

export const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`
