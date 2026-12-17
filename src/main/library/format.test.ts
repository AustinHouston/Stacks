import { describe, expect, it } from 'vitest'
import type { Item } from '../../shared/types'
import { ITEM_FIELDS, notesBody, notesFile, notesHeader, parseCollections, parseItem, serializeCollections, serializeItem } from './format'

const item: Item = {
  key: 'vaswani2017attention',
  // deliberately out of order, to check the written order is fixed
  read: 'read',
  title: 'Attention Is All You Need',
  type: 'inproceedings',
  authors: [{ given: 'Ashish', family: 'Vaswani' }, { family: 'Shazeer', given: 'Noam' }],
  year: 2017,
  journal: 'Advances in Neural Information Processing Systems',
  arxiv: '1706.03762',
  tags: ['transformers', 'nlp'],
  collections: ['ml'],
  added: '2026-01-10T00:00:00.000Z',
  pdf: { size: 2163000, hash: 'ab'.repeat(32), pages: 15 },
  starred: true,
  lastPage: undefined
}

describe('item.json', () => {
  it('writes fields in a fixed order, one per line, without the key or undefined values', () => {
    const text = serializeItem(item)
    expect(text).toBe(`{
  "type": "inproceedings",
  "title": "Attention Is All You Need",
  "authors": [
    { "family": "Vaswani", "given": "Ashish" },
    { "family": "Shazeer", "given": "Noam" }
  ],
  "year": 2017,
  "journal": "Advances in Neural Information Processing Systems",
  "arxiv": "1706.03762",
  "tags": ["transformers", "nlp"],
  "collections": ["ml"],
  "added": "2026-01-10T00:00:00.000Z",
  "read": "read",
  "starred": true,
  "pdf": { "hash": "${'ab'.repeat(32)}", "pages": 15, "size": 2163000 }
}
`)
    expect(text).not.toContain('"key"')
    expect(text).not.toContain('lastPage')
  })

  it('round-trips', () => {
    const back = parseItem(item.key, serializeItem(item))
    const { lastPage: _l, ...expected } = item
    expect(back).toEqual(expected)
    expect(serializeItem(back)).toBe(serializeItem(item))
  })

  it('keeps unknown fields (after the known ones) and survives odd quoting', () => {
    const odd = { ...item, title: 'A "quoted", title: with {braces}', custom: 'x' } as Item
    const text = serializeItem(odd)
    expect(text.trim().split('\n').at(-2)).toContain('"custom": "x"')
    expect(parseItem(item.key, text).title).toBe(odd.title)
  })

  it('fills defaults for a sparse hand-written file', () => {
    const it2 = parseItem('x', '{"title": "Only a title"}')
    expect(it2).toMatchObject({ key: 'x', type: 'misc', title: 'Only a title', authors: [], tags: [], collections: [], read: 'unread' })
  })

  it('lists every Item field except key', () => {
    expect(ITEM_FIELDS).toContain('proposedBy')
    expect(ITEM_FIELDS).toContain('lastOpened')
    expect(ITEM_FIELDS).not.toContain('key' as never)
  })

  it('leaves out flags that are off (filing a book off the cart writes inbox: false)', () => {
    const text = serializeItem({ ...item, inbox: false, unverified: false, starred: false, opened: true, lastOpened: '2026-12-17T00:00:00.000Z', lastPage: 3 })
    expect(text).not.toMatch(/"(inbox|unverified|starred)"/)
    expect(text).toContain('"lastPage": 3,\n  "lastOpened": "2026-12-17T00:00:00.000Z",\n  "opened": true,')
  })
})

describe('notes.md', () => {
  it('writes a YAML header from the item', () => {
    expect(notesHeader(item)).toBe(`---
title: "Attention Is All You Need"
key: vaswani2017attention
year: 2017
authors:
  - "Ashish Vaswani"
  - "Noam Shazeer"
tags:
  - "transformers"
  - "nlp"
---
`)
  })

  it('regenerates the header and keeps the body byte for byte', () => {
    const body = 'My notes.\n\n---\n\nA rule above, and **bold**.\n'
    const first = notesFile(item, body)
    expect(notesBody(first)).toBe(body)
    const renamed = { ...item, title: 'New title', tags: [] }
    const second = notesFile(renamed, notesBody(first))
    expect(second).toContain('title: "New title"')
    expect(second).toContain('tags: []')
    expect(notesBody(second)).toBe(body)
  })

  it('treats a file with no header as all body', () => {
    expect(notesBody('Just text')).toBe('Just text')
  })
})

describe('collections.json', () => {
  it('writes one collection per line and reads it back', () => {
    const cs = [{ row: 'Projects', name: 'TPx4 paper', id: 'tpx4' }, { id: 'ml', name: 'Machine learning', parent: undefined }]
    const text = serializeCollections(cs)
    expect(text).toBe('[\n  { "id": "tpx4", "name": "TPx4 paper", "row": "Projects" },\n  { "id": "ml", "name": "Machine learning" }\n]\n')
    expect(parseCollections(text)).toEqual([{ id: 'tpx4', name: 'TPx4 paper', row: 'Projects' }, { id: 'ml', name: 'Machine learning' }])
  })
})
