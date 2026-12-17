import { mkdtemp, readFile, readdir, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { LibraryEvent } from '../../shared/types'
import { sha256 } from './fsutil'
import { Session } from './session'
import { initLibrary, Library } from './store'

/** A one-page PDF whose text is `text` (enough for pdf.js to read); with `cover`, a blank page comes first. */
function makePdf(text: string, info = '', cover = false): Buffer {
  const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    cover ? '<< /Type /Pages /Kids [7 0 R 3 0 R] /Count 2 >>' : '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< ${info} >>`,
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>'
  ]
  let out = '%PDF-1.4\n'
  const offs: number[] = []
  objs.forEach((o, i) => {
    offs.push(out.length)
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const x = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${x}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}

let dir: string
let events: LibraryEvent[]
let trashed: string[]
const deps = () => ({
  emit: (e: LibraryEvent) => void events.push(e),
  trash: async (p: string) => {
    trashed.push(p)
    await rm(p, { recursive: true, force: true })
  }
})

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'stacks-test-'))
  events = []
  trashed = []
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

async function newLib(): Promise<Library> {
  const root = join(dir, 'lib')
  await initLibrary(root, 'main', 'Test')
  return Library.open(root, deps())
}

const BIB = `@article{lecun2015deep, author = {LeCun, Yann and Bengio, Yoshua}, title = {Deep learning}, journal = {Nature}, year = {2015}, doi = {10.1038/nature14539}}
@article{Geim:2007, author = {Geim, A. K.}, title = {The rise of graphene}, journal = {Nature Materials}, year = {2007}}`

describe('Library', () => {
  it('creates the folder layout', async () => {
    const lib = await newLib()
    expect(JSON.parse(await readFile(join(lib.root, 'stacks.json'), 'utf8'))).toEqual({ stacks: 1, name: 'Test', kind: 'main' })
    expect(await readFile(join(lib.root, '.gitignore'), 'utf8')).toBe('.cache/\n')
    expect(await readFile(join(lib.root, 'collections.json'), 'utf8')).toBe('[]\n')
  })

  it('adds pasted BibTeX to the Inbox, with notes, and spots duplicates', async () => {
    const lib = await newLib()
    const r = await lib.addText(BIB)
    expect(r).toEqual({ ok: true, keys: ['lecun2015deep', 'geim2007rise'], duplicates: [] })
    const it1 = lib.get('lecun2015deep')
    expect(it1).toMatchObject({ inbox: true, read: 'unread', doi: '10.1038/nature14539', collections: [] })
    expect(Date.parse(it1.added)).toBeGreaterThan(0)
    expect(await readFile(join(lib.root, 'items/lecun2015deep/notes.md'), 'utf8')).toContain('key: lecun2015deep')
    expect(events).toContainEqual({ type: 'added', keys: ['lecun2015deep', 'geim2007rise'] })

    // Same DOI under another key, and the same title + year: both duplicates.
    const again = await lib.addText('@article{other, title = {Deep Learning}, doi = {10.1038/NATURE14539}, year = 2015}\n@misc{y, title={The rise of graphene}, year={2007}, author={Geim, A.}}')
    expect(again).toEqual({ ok: true, keys: [], duplicates: ['lecun2015deep', 'geim2007rise'] })
    expect(events.at(-1)).toEqual({ type: 'duplicate', keys: ['lecun2015deep', 'geim2007rise'] })
    // A DOI already in the library needs no lookup.
    expect(await lib.addText('https://doi.org/10.1038/nature14539')).toEqual({ ok: true, keys: [], duplicates: ['lecun2015deep'] })
  })

  it('reloads the same items from disk (and from its cache)', async () => {
    const lib = await newLib()
    await lib.addText(BIB)
    await lib.close()
    const again = await Library.open(lib.root, deps())
    const byKey = (l: Library) => l.list().sort((a, b) => a.key.localeCompare(b.key))
    expect(byKey(again)).toEqual(byKey(lib))
    expect(await readdir(join(lib.root, '.cache'))).toContain('index.json')
  })

  it('adds a PDF, finds its DOI, stores it by hash and dedupes by hash', async () => {
    const lib = await newLib()
    const pdf = makePdf('A paper by Ada Lovelace  doi:10.1234/stacks.test  more text', '/Title (A Test Paper About Things) /Author (Ada Lovelace)')
    const p1 = join(dir, 'paper.pdf')
    const p2 = join(dir, 'copy.pdf')
    await writeFile(p1, pdf)
    await writeFile(p2, pdf)
    const r = await lib.addFiles([p1])
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.keys).toHaveLength(1)
    const it1 = lib.get(r.keys[0])
    const hash = sha256(pdf)
    // No network here: metadata comes from the PDF itself.
    expect(it1).toMatchObject({ title: 'A Test Paper About Things', authors: [{ family: 'Lovelace', given: 'Ada' }], doi: '10.1234/stacks.test', pdf: { hash, pages: 1, size: pdf.length }, inbox: true })
    expect(await readFile(join(lib.root, 'files', hash.slice(0, 2), `${hash}.pdf`))).toEqual(pdf)
    expect(Buffer.from((await lib.readPdf(it1.key))!)).toEqual(pdf)

    const dup = await lib.addFiles([p2])
    expect(dup).toEqual({ ok: true, keys: [], duplicates: [it1.key] })
    expect(events.at(-1)).toEqual({ type: 'duplicate', keys: [it1.key] })
  })

  it('attaches a PDF to an item added earlier by DOI', async () => {
    const lib = await newLib()
    await lib.addText(BIB)
    const p = join(dir, 'lecun.pdf')
    await writeFile(p, makePdf('Deep learning doi:10.1038/nature14539'))
    const r = await lib.addFiles([p])
    expect(r).toEqual({ ok: true, keys: [], duplicates: ['lecun2015deep'] })
    expect(lib.get('lecun2015deep').pdf?.pages).toBe(1)
  })

  it('attaches a PDF without an identifier to the paper whose title and author are on its first page with text', async () => {
    const lib = await newLib()
    await lib.addText(`@book{Egerton2011, author = {Egerton, R.F.}, title = {Electron Energy-Loss Spectroscopy in the Electron Microscope}, publisher = {Springer US}, year = {2011}}`)
    const p = join(dir, 'egerton.pdf')
    // A scanned cover (no text), then the title page.
    await writeFile(p, makePdf('R.F. Egerton  Electron Energy-Loss Spectroscopy in the Electron Microscope  Third Edition', '', true))
    const r = await lib.addFiles([p])
    expect(r).toEqual({ ok: true, keys: [], duplicates: ['Egerton2011'] })
    expect(lib.get('Egerton2011').pdf?.pages).toBe(2)
    expect(lib.list()).toHaveLength(1)
  })

  it('does not attach a PDF to a paper whose author is not on the page, or that already has a PDF', async () => {
    const lib = await newLib()
    await lib.addText(`@article{Smith2020, author = {Smith, Jane}, title = {A long enough title about electron energy loss}, year = {2020}}`)
    const p = join(dir, 'other.pdf')
    await writeFile(p, makePdf('A long enough title about electron energy loss  by J. Doe'))
    const r = await lib.addFiles([p])
    expect(r.ok && r.keys.length).toBe(1)
    expect(lib.get('Smith2020').pdf).toBeUndefined()
  })

  it('files a dropped PDF straight into a collection, and adds an existing paper to it', async () => {
    const lib = await newLib()
    const c = await lib.createCollection('TPx4 paper')
    const p = join(dir, 'new.pdf')
    await writeFile(p, makePdf('A paper doi:10.1234/stacks.filed', '/Title (A Paper Filed On Its Shelf)'))
    const r = await lib.addFiles([p], { collection: c.id })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const it = lib.get(r.keys[0])
    expect(it.collections).toEqual([c.id])
    // Its details weren't looked up (no network in tests), so it also waits in the Inbox to be checked.
    expect(it.inbox).toBe(true)

    // The same PDF dropped on another collection: no new item, but it's filed there too.
    const d = await lib.createCollection('Reading list')
    const again = await lib.addFiles([p], { collection: d.id })
    expect(again).toEqual({ ok: true, keys: [], duplicates: [it.key] })
    expect(lib.get(it.key).collections).toEqual([c.id, d.id])
  })

  it('refuses files it can’t read', async () => {
    const lib = await newLib()
    const p = join(dir, 'notes.docx')
    await writeFile(p, 'x')
    const r = await lib.addFiles([p])
    expect(r.ok).toBe(false)
  })

  it('updates items, keeping the notes body and never the key', async () => {
    const lib = await newLib()
    await lib.addText(BIB)
    await lib.setNotes('lecun2015deep', 'My thoughts.\n')
    const it1 = await lib.updateItem('lecun2015deep', { title: 'Deep Learning (review)', tags: ['ml'], key: 'nope', starred: true } as never)
    expect(it1.key).toBe('lecun2015deep')
    expect(it1).toMatchObject({ title: 'Deep Learning (review)', tags: ['ml'], starred: true })
    const notes = await readFile(join(lib.root, 'items/lecun2015deep/notes.md'), 'utf8')
    expect(notes).toContain('title: "Deep Learning (review)"')
    expect(notes.endsWith('\nMy thoughts.\n')).toBe(true)
    expect(await lib.getNotes('lecun2015deep')).toBe('My thoughts.\n')
    // null/undefined remove a field
    expect(await lib.updateItem('lecun2015deep', { starred: undefined, inbox: null as never })).not.toHaveProperty('starred')
    expect(lib.get('lecun2015deep')).not.toHaveProperty('inbox')
  })

  it('keeps highlights', async () => {
    const lib = await newLib()
    await lib.addText(BIB)
    const h = [{ id: 'h1', page: 1, color: 0, kind: 'highlight' as const, rects: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.02 }], created: '2026-01-01T00:00:00Z' }]
    await lib.setHighlights('geim2007rise', h)
    expect(await lib.getHighlights('geim2007rise')).toEqual(h)
    expect(await lib.getHighlights('lecun2015deep')).toEqual([])
  })

  it('accepts and rejects proposals', async () => {
    const lib = await newLib()
    await lib.addText(BIB)
    await lib.updateItem('geim2007rise', { proposedBy: 'Claude' })
    await lib.acceptProposal(['geim2007rise'])
    expect(lib.get('geim2007rise')).not.toHaveProperty('proposedBy')
    expect(lib.get('geim2007rise')).not.toHaveProperty('inbox')
    await lib.rejectProposal(['lecun2015deep'])
    expect(lib.items.has('lecun2015deep')).toBe(false)
    expect(trashed).toEqual([join(lib.root, 'items', 'lecun2015deep')])
    // A removed key is never handed out again in this session.
    await lib.addText('@article{LeCun:2015, author={LeCun, Yann}, title={Deep learning}, year={2015}, journal={Other}}')
    expect(lib.items.has('lecun2015deepa')).toBe(true)
  })

  it('trashes a PDF only when no other item uses it', async () => {
    const lib = await newLib()
    const p = join(dir, 'a.pdf')
    await writeFile(p, makePdf('hello'))
    const r = await lib.addFiles([p])
    if (!r.ok) throw new Error(r.error)
    const key = r.keys[0]
    const hash = lib.get(key).pdf!.hash
    await lib.addText(BIB)
    await lib.updateItem('geim2007rise', { pdf: lib.get(key).pdf })
    await lib.removeItems([key])
    expect(trashed).toEqual([join(lib.root, 'items', key)])
    await lib.removeItems(['geim2007rise'])
    expect(trashed.at(-1)).toBe(join(lib.root, 'files', hash.slice(0, 2), `${hash}.pdf`))
  })

  it('manages collections', async () => {
    const lib = await newLib()
    await lib.addText(BIB)
    const ml = await lib.createCollection('Machine learning', undefined, 'Reading')
    expect(ml).toEqual({ id: 'machine-learning', name: 'Machine learning', row: 'Reading' })
    const sub = await lib.createCollection('Deep', ml.id)
    await lib.updateItem('lecun2015deep', { collections: [ml.id, sub.id] })
    await lib.updateCollection(sub.id, { name: 'Deep nets', row: 'Reading' })
    await expect(lib.updateCollection(ml.id, { parent: sub.id })).rejects.toThrow()
    await lib.deleteCollection(ml.id)
    expect(lib.collections).toEqual([{ id: 'deep', name: 'Deep nets', row: 'Reading' }])
    expect(lib.get('lecun2015deep').collections).toEqual(['deep'])
    expect(await readFile(join(lib.root, 'collections.json'), 'utf8')).toBe('[\n  { "id": "deep", "name": "Deep nets", "row": "Reading" }\n]\n')
    expect(events.filter((e) => e.type === 'collections')).toHaveLength(4)
  })

  it('exports BibTeX', async () => {
    const lib = await newLib()
    await lib.addText(BIB)
    expect(lib.exportBibtex(['geim2007rise'])).toBe('@article{geim2007rise,\n  author  = {Geim, A. K.},\n  title   = {{The rise of graphene}},\n  journal = {Nature Materials},\n  year    = {2007}\n}\n')
  })

  it('notices edits made by other tools', async () => {
    const lib = await newLib()
    await lib.addText(BIB)
    lib.watch()
    await new Promise((r) => setTimeout(r, 200))
    const p = join(lib.root, 'items/geim2007rise/item.json')
    const text = (await readFile(p, 'utf8')).replace('"The rise of graphene"', '"The Rise of Graphene"')
    // Wait out the window in which the watcher takes changes to be our own.
    await new Promise((r) => setTimeout(r, 3100))
    await writeFile(p, text)
    for (let i = 0; i < 40 && !events.some((e) => e.type === 'reloaded'); i++) await new Promise((r) => setTimeout(r, 100))
    lib.unwatch()
    expect(events.at(-1)).toEqual({ type: 'reloaded' })
    expect(lib.get('geim2007rise').title).toBe('The Rise of Graphene')
  }, 10000)
})

describe('Hand order (Shelf view rooms)', () => {
  it('saves a collection’s order, keeping only its own items once each', async () => {
    const lib = await newLib()
    await lib.addText(BIB)
    const ml = await lib.createCollection('ML', undefined, 'Reading')
    await lib.updateItems(['lecun2015deep', 'geim2007rise'], { collections: [ml.id] })
    await lib.updateItem('geim2007rise', { collections: [] })
    events = []
    await lib.setOrder(ml.id, ['nope', 'geim2007rise', 'lecun2015deep', 'lecun2015deep', 5 as never])
    expect(lib.collections[0].order).toEqual(['lecun2015deep'])
    expect(events).toEqual([{ type: 'collections' }])
    expect(await readFile(join(lib.root, 'collections.json'), 'utf8')).toBe('[\n  { "id": "ml", "name": "ML", "row": "Reading", "order": ["lecun2015deep"] }\n]\n')
    await expect(lib.setOrder('missing', [])).rejects.toThrow(/no collection missing/)
  })

  it('appends newly filed items and drops ones that leave or are removed', async () => {
    const lib = await newLib()
    await lib.addText(BIB)
    const ml = await lib.createCollection('ML')
    const other = await lib.createCollection('Other')
    await lib.updateItem('lecun2015deep', { collections: [ml.id, other.id] })
    await lib.setOrder(ml.id, ['lecun2015deep'])
    const order = () => lib.collections.find((c) => c.id === ml.id)!.order

    // Filed by an edit, and by a drop on the collection.
    await lib.updateItems(['geim2007rise'], { collections: [ml.id] })
    expect(order()).toEqual(['lecun2015deep', 'geim2007rise'])
    const p = join(dir, 'drop.pdf')
    await writeFile(p, makePdf('Some words', '/Title (A Paper Dropped On The Shelf)'))
    const r = await lib.addFiles([p], { collection: ml.id })
    if (!r.ok) throw new Error(r.error)
    expect(order()).toEqual(['lecun2015deep', 'geim2007rise', r.keys[0]])
    // Editing an item that stays in the collection doesn't move it.
    await lib.updateItem('lecun2015deep', { starred: true })
    expect(order()).toEqual(['lecun2015deep', 'geim2007rise', r.keys[0]])

    // Unfiled, removed.
    await lib.updateItem('lecun2015deep', { collections: [other.id] })
    expect(order()).toEqual(['geim2007rise', r.keys[0]])
    await lib.removeItems([r.keys[0]])
    expect(order()).toEqual(['geim2007rise'])
    // An accepted proposal an agent filed by hand gets a place at the end.
    await lib.addText('@article{hohenberg1964inhomogeneous, author={Hohenberg, P.}, title={Inhomogeneous Electron Gas}, year={1964}}')
    await lib.updateItem('hohenberg1964inhomogeneous', { proposedBy: 'Claude' })
    lib.collections.find((c) => c.id === ml.id)!.order = ['geim2007rise'] // as if collections.json was written before the agent filed it
    lib.items.set('hohenberg1964inhomogeneous', { ...lib.get('hohenberg1964inhomogeneous'), collections: [ml.id] })
    await lib.acceptProposal(['hohenberg1964inhomogeneous'])
    expect(order()).toEqual(['geim2007rise', 'hohenberg1964inhomogeneous'])

    // What's on disk matches, and a collection without an order never gets one.
    const again = await Library.open(lib.root, deps())
    expect(again.collections).toEqual([
      { id: 'ml', name: 'ML', order: ['geim2007rise', 'hohenberg1964inhomogeneous'] },
      { id: 'other', name: 'Other' }
    ])
  })

  it('keeps collections.json stable through a reload and rewrite', async () => {
    const lib = await newLib()
    await lib.addText(BIB)
    const ml = await lib.createCollection('ML', undefined, 'Reading')
    await lib.updateItems(['lecun2015deep', 'geim2007rise'], { collections: [ml.id] })
    await lib.setOrder(ml.id, ['geim2007rise', 'lecun2015deep'])
    const text = await readFile(join(lib.root, 'collections.json'), 'utf8')
    expect(text).toBe('[\n  { "id": "ml", "name": "ML", "row": "Reading", "order": ["geim2007rise", "lecun2015deep"] }\n]\n')
    await lib.close()
    const again = await Library.open(lib.root, deps())
    await again.updateCollection(ml.id, { name: 'ML' })
    expect(await readFile(join(lib.root, 'collections.json'), 'utf8')).toBe(text)
    // Dropping the order goes back to sorting by year.
    await again.updateCollection(ml.id, { order: null as never })
    expect(again.collections[0]).not.toHaveProperty('order')
  })
})

describe('Unverified items', () => {
  it('marks a PDF added from guesses, and clears the mark when its details are edited', async () => {
    const lib = await newLib()
    const p = join(dir, 'Brown 1983 guessed.pdf')
    await writeFile(p, makePdf('Nothing to identify here'))
    const r = await lib.addFiles([p])
    if (!r.ok) throw new Error(r.error)
    const key = r.keys[0]
    expect(lib.get(key)).toMatchObject({ unverified: true, inbox: true })
    expect(await readFile(join(lib.root, 'items', key, 'item.json'), 'utf8')).toMatch(/"inbox": true,\n  "unverified": true\n}/)

    // Reading, starring, tagging or filing it doesn't confirm the details.
    await lib.updateItem(key, { read: 'reading', lastPage: 1, starred: true, tags: ['x'], inbox: undefined })
    expect(lib.get(key).unverified).toBe(true)
    await lib.updateItems([key], { rating: 3 })
    expect(lib.get(key).unverified).toBe(true)
    // Nor does sending back the same details unchanged.
    await lib.updateItem(key, { title: lib.get(key).title })
    expect(lib.get(key).unverified).toBe(true)

    await lib.updateItem(key, { year: 1984 })
    expect(lib.get(key)).not.toHaveProperty('unverified')
    expect(await readFile(join(lib.root, 'items', key, 'item.json'), 'utf8')).not.toContain('unverified')
  })

  it('clears the mark from a bulk details edit, and never marks references from a file or paste', async () => {
    const lib = await newLib()
    await lib.addText(BIB)
    expect(lib.list().some((i) => i.unverified)).toBe(false)
    const p = join(dir, 'x.pdf')
    await writeFile(p, makePdf('Plain text'))
    const r = await lib.addFiles([p])
    if (!r.ok) throw new Error(r.error)
    await lib.updateItems([r.keys[0]], { journal: 'Nature' })
    expect(lib.get(r.keys[0])).not.toHaveProperty('unverified')
  })
})

describe('Session', () => {
  it('creates ~/Stacks the first time, remembers it, and lists project libraries', async () => {
    const home = join(dir, 'home')
    const s = new Session({ settingsPath: join(dir, 'settings.json'), home, deps: deps(), watch: false })
    const snap = await s.open()
    expect(snap.library).toMatchObject({ root: join(home, 'Stacks'), name: 'Stacks', kind: 'main', sign: { kind: 'local' }, count: 0 })

    const paper = join(dir, 'Paper', 'library')
    await initLibrary(paper, 'project')
    const proj = await s.open(paper)
    expect(proj.library).toMatchObject({ name: 'Paper', kind: 'project' })

    const s2 = new Session({ settingsPath: join(dir, 'settings.json'), home, deps: deps(), watch: false })
    expect((await s2.open()).library.root).toBe(paper) // the last one used
    const main = await s2.open(join(home, 'Stacks'))
    expect(main.projects).toEqual([{ root: paper, name: 'Paper', kind: 'project', sign: { kind: 'local' }, count: 0 }])
    await s.close()
    await s2.close()
  })

  it('makes a newly chosen folder a project library once a main one exists', async () => {
    const s = new Session({ settingsPath: join(dir, 'settings.json'), home: join(dir, 'home'), deps: deps(), watch: false })
    await s.open()
    const folder = join(dir, 'Other')
    await initLibrary(folder, 'project') // as chooseLibrary would via open(); here to create the folder
    await rm(join(folder, 'stacks.json'))
    const snap = await s.open(folder)
    expect(snap.library.kind).toBe('project')
    await s.close()
  })
})
