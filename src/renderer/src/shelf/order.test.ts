import { describe, expect, it } from 'vitest'
import { Item, LibrarySnapshot } from '../../../shared/types'
import { moveKeys, roomOrder, signParts, spineName, spineYear, stackGroups, UNSHELVED } from './order'

const item = (key: string, extra: Partial<Item> = {}): Item => ({
  key, type: 'article', title: `Title of ${key}`, authors: [{ family: key }], tags: [], collections: [], added: '2026-01-01T00:00:00Z', read: 'unread', ...extra
})

describe('roomOrder', () => {
  const a = item('a', { year: 2010, added: '2026-01-03T00:00:00Z' })
  const b = item('b', { year: 1990, added: '2026-01-01T00:00:00Z' })
  const c = item('c', { added: '2026-01-02T00:00:00Z' }) // no year
  it('sorts by year, oldest first, when there is no hand order', () => {
    expect(roomOrder([a, b, c], undefined).map((i) => i.key)).toEqual(['b', 'a', 'c'])
  })
  it('keeps the hand order, ignores stale keys, and puts the rest at the end in filing order', () => {
    expect(roomOrder([a, b, c], ['c', 'gone', 'a']).map((i) => i.key)).toEqual(['c', 'a', 'b'])
    expect(roomOrder([a, b, c], []).map((i) => i.key)).toEqual(['b', 'c', 'a'])
  })
})

describe('moveKeys', () => {
  it('moves a key forward and back', () => {
    expect(moveKeys(['a', 'b', 'c', 'd'], ['a'], 3)).toEqual(['b', 'c', 'a', 'd'])
    expect(moveKeys(['a', 'b', 'c', 'd'], ['d'], 1)).toEqual(['a', 'd', 'b', 'c'])
  })
  it('inserts new keys at a spot', () => {
    expect(moveKeys(['a', 'b'], ['n1', 'n2'], 1)).toEqual(['a', 'n1', 'n2', 'b'])
    expect(moveKeys(['a', 'b'], ['n'], 9)).toEqual(['a', 'b', 'n'])
  })
})

describe('stackGroups', () => {
  const snap = (items: Item[]): LibrarySnapshot => ({
    library: { root: '/x', name: 'x', kind: 'main', sign: { kind: 'local' } },
    items,
    collections: [
      { id: 'r1', name: 'Reading one', row: 'Reading' },
      { id: 'p1', name: 'Paper', row: 'Projects', order: ['k2', 'k1'] }
    ],
    projects: [{ root: '/p', name: 'Paper', kind: 'project', sign: { kind: 'git-remote', ahead: 2 } }]
  })
  it('puts Projects first, matches project libraries, and applies hand order', () => {
    const g = stackGroups(snap([item('k1', { collections: ['p1'] }), item('k2', { collections: ['p1', 'r1'] })]))
    expect(g.map((x) => x.row)).toEqual(['Projects', 'Reading'])
    expect(g[0].stacks[0].project?.root).toBe('/p')
    expect(g[0].stacks[0].items.map((i) => i.key)).toEqual(['k2', 'k1'])
    expect(g[1].stacks[0].count).toBe(1)
  })
  it('shows guessed books in their room, keeps proposals out, and collects loose books', () => {
    const g = stackGroups(snap([item('g', { collections: ['r1'], inbox: true, unverified: true }), item('p', { collections: ['r1'], proposedBy: 'Claude', inbox: true }), item('loose'), item('new', { inbox: true })]))
    const reading = g.find((x) => x.row === 'Reading')!
    expect(reading.stacks[0].items.map((i) => i.key)).toEqual(['g'])
    const un = reading.stacks.find((s) => s.id === UNSHELVED)!
    expect(un.items.map((i) => i.key)).toEqual(['loose'])
  })
  it('uses an override order while a save is pending', () => {
    const g = stackGroups(snap([item('k1', { collections: ['p1'] }), item('k2', { collections: ['p1'] })]), { id: 'p1', keys: ['k1', 'k2'] })
    expect(g[0].stacks[0].items.map((i) => i.key)).toEqual(['k1', 'k2'])
  })
})

describe('spine words and signs', () => {
  it('names a spine by family name, else the title’s first word; n.d. without a year', () => {
    expect(spineName(item('x', { authors: [{ family: 'Vaswani' }] }))).toBe('Vaswani')
    expect(spineName(item('x', { authors: [], title: 'Deep learning' }))).toBe('Deep')
    expect(spineYear(item('x'))).toBe('n.d.')
    expect(spineYear(item('x', { year: 2017 }))).toBe('2017')
  })
  it('spells out a git sign', () => {
    expect(signParts({ root: '', name: '', kind: 'project', sign: { kind: 'git-remote' } }).map((p) => p.text)).toEqual(['⎇', '●'])
    expect(signParts({ root: '', name: '', kind: 'project', sign: { kind: 'git-remote', dirty: true, ahead: 2 } }).map((p) => p.text)).toEqual(['⎇', '✎', '↑2'])
  })
})
