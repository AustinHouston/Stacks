import { mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import type { LibraryEvent } from '../../shared/types'
import { parseFileName, pickVerified, plausibleAuthors, plausibleTitle, searchCrossref, searchQueries, tidyCaps, titleOnPage } from './identify'
import { baseKey } from './keys'
import type { Fetch } from './lookup'
import { initLibrary, Library } from './store'

describe('junk Info fields', () => {
  it('rejects URLs, Word names, file and scan names, numbers and scraps', () => {
    expect(plausibleTitle('https://pdf.sciencedirectassets.com/271581/1-s2.0-S0304399100X01246/main.pdf?X-Amz-Security-Token=abc')).toBeUndefined()
    expect(plausibleTitle('https:/mmm.edpsciences.org/articles/mmm/pdf/1992/02/mmm_1992')).toBeUndefined()
    expect(plausibleTitle('Microsoft Word - Guo and Lupini M&M manuscript_finalized 2023.docx')).toBeUndefined()
    expect(plausibleTitle('yex4084.PDF')).toBeUndefined()
    expect(plausibleTitle('12505996')).toBeUndefined()
    expect(plausibleTitle('untitled')).toBeUndefined()
    expect(plausibleTitle('Paper draft v3.tex')).toBeUndefined()
    expect(plausibleTitle('An event-driven hybrid pixel detector for low-dose 4D-STEM')).toBe('An event-driven hybrid pixel detector for low-dose 4D-STEM')
  })

  it('keeps only Info authors the first page bears out', () => {
    const page = 'Automatic measurement\nYueming Guo 1*, Andrew R. Lupini 1*\nOak Ridge'
    expect(plausibleAuthors('Austin Houston', page, false)).toEqual([])
    expect(plausibleAuthors('Phil Davis', page, true)).toEqual([])
    expect(plausibleAuthors('Yueming Guo; Andrew R. Lupini', page, false)).toEqual([{ family: 'Guo', given: 'Yueming' }, { family: 'Lupini', given: 'Andrew R.' }])
    expect(plausibleAuthors('Ada Lindqvist, Tomas Ferreira', 'Ada Lindqvist 1 , Tomás Ferreira 1', true)).toHaveLength(2)
    // No page text (a scan): trusted only next to a plausible title.
    expect(plausibleAuthors('Ray Egerton', '', true)).toEqual([{ family: 'Egerton', given: 'Ray' }])
    expect(plausibleAuthors('Ray Egerton', '', false)).toEqual([])
  })
})

const KRIVANEK_1987 =
  'Ultramicroscopy   22 (1987)   103-116\nNorth-Holland,   Amsterdam\n103 \nP A R ALL E L   D ETE C T I ON   E L E C T R ON   S P E C T R O M ETE R   U S I N G   Q U A D R U P O L E   L E NS E S \nO.L.   KRIVANEK,   C.C.   AHN   and R.B.   KEENEY \nGatan   Inc.'
const KRIVANEK_1992 = '187-\nDesign and   first applications of a post-column imaging   filter\nOndrej L. Krivanek (1), Alexander J. Gubbens   (1)\n(Received June 15, 1992)'

describe('checking a found title against the page', () => {
  it('sees through letter-spacing', () => {
    expect(titleOnPage('Parallel detection electron spectrometer using quadrupole lenses', KRIVANEK_1987)).toBe('exact')
  })

  it('sees through line breaks and hyphenation', () => {
    expect(titleOnPage('Electron ptychography of 2D materials', 'Electron ptycho-\ngraphy of 2D ma-\nterials to deep sub-ångström resolution')).toBe('exact')
  })

  it('rejects a near miss: a related paper missing a word', () => {
    expect(titleOnPage('Design and applications of a post-column imaging filter', KRIVANEK_1992)).toBeNull()
    expect(titleOnPage('Design and first applications of a post-column imaging filter', KRIVANEK_1992)).toBe('exact')
  })

  it('allows a few OCR slips, but not short titles', () => {
    const page = 'TRANSPORT A COMPUTER PROGRAM FOR DESIGNING\nCUGED PARTICLE BEAM TRANSPORT SYSTEMS* K. L. BROWN'
    expect(titleOnPage('Transport: A Computer Program for Designing Charged Particle Beam Transport Systems', page)).toBe('close')
    expect(titleOnPage('Deep learning', 'Deep learning by LeCun')).toBeNull()
  })

  it('trusts a close match only with the first author on the page, and prefers the year on the page', () => {
    const page = 'TRANSPORT A COMPUTER PROGRAM FOR DESIGNING CUGED PARTICLE BEAM TRANSPORT SYSTEMS* K. L. BROWN AND F. ROTHACKER 1977'
    const title = ['TRANSPORT A COMPUTER PROGRAM FOR DESIGNING CHARGED PARTICLE BEAM TRANSPORT SYSTEMS']
    const works = [
      { DOI: '10.2172/1', title, issued: { 'date-parts': [[1974]] } }, // no author: not trusted
      { DOI: '10.2172/2', title, author: [{ family: 'Brown' }], issued: { 'date-parts': [[1983]] } },
      { DOI: '10.2172/3', title, author: [{ family: 'Brown' }], issued: { 'date-parts': [[1977]] } }
    ]
    expect(pickVerified(works, page)?.doi).toBe('10.2172/3')
    expect(pickVerified(works.slice(0, 1), page)).toBeNull()
  })

  it('looks past an archive’s note on the title, and counts the file name’s year as evidence', () => {
    const page = 'SLAG91, Rev. 3 TRANSPORT A COMPUTER PROGRAM FOR DESIGNING CUGED PARTICLE BEAM TRANSPORT SYSTEMS* K. L. BROWN AND F. ROTHACKER'
    const works = [
      { DOI: '10.2172/7093470', title: ['TRANSPORT: a computer program for designing charged particle beam transport systems'], author: [{ family: 'Brown' }], issued: { 'date-parts': [[1977]] } },
      { DOI: '10.2172/1453863', title: ['Transport: A Computer Program for Designing Charged Particle Beam Transport Systems (Rev. 2)'], author: [{ family: 'Brown' }], issued: { 'date-parts': [[1983]] } }
    ]
    expect(pickVerified(works, page, 1983)).toMatchObject({ doi: '10.2172/1453863', yearConfirmed: true })
    // Without the year anywhere, the first hit is taken but flagged: it may be another edition.
    expect(pickVerified(works, page)).toMatchObject({ doi: '10.2172/7093470', yearConfirmed: false })
  })
})

describe('file names', () => {
  it('drops numbering and tags, and reads name + year', () => {
    expect(parseFileName('brown1983.pdf')).toMatchObject({ authors: [{ family: 'Brown' }], year: 1983 })
    expect(parseFileName('02 Gubbens2010.pdf')).toMatchObject({ authors: [{ family: 'Gubbens' }], year: 2010 })
    expect(parseFileName('05 Guo Lupini 2023 Spectrometer aberrations in monochromated EELS (arXiv).pdf')).toEqual({
      title: 'Spectrometer aberrations in monochromated EELS', authors: [{ family: 'Guo' }, { family: 'Lupini' }], year: 2023,
      query: 'Guo Lupini Spectrometer aberrations in monochromated EELS'
    })
    expect(parseFileName('109 Rose.pdf')).toMatchObject({ title: 'Rose', authors: [{ family: 'Rose' }] })
  })

  it('takes a leading name only when the page bears it out', () => {
    const name = '08b Brown (CERN conf.) General first- and second-order theory of beam transport optics.pdf'
    expect(parseFileName(name, '507 Session IX BROWN: The path length')).toMatchObject({ title: 'General first- and second-order theory of beam transport optics', authors: [{ family: 'Brown' }] })
    expect(parseFileName(name, '').authors).toEqual([])
    expect(parseFileName('Attention Is All You Need.pdf', 'Attention Is All You Need Ashish Vaswani').authors).toEqual([])
    expect(parseFileName('06 US patent 12505996 EELS auto-alignment.pdf').authors).toEqual([])
  })

  it('never makes keys from URLs or repeats the name', () => {
    expect(baseKey([{ family: 'Houston' }], undefined, 'https://pdf.sciencedirectassets.com/x')).toBe('houston')
    expect(baseKey([{ family: 'Krivanek' }], 1992, 'Krivanek1992')).toBe('krivanek1992')
    expect(baseKey([{ family: 'Egerton' }], undefined, 'Egerton')).toBe('egerton')
  })
})

describe('tidying shouting records', () => {
  it('sentence-cases all-caps titles and names, leaving initials', () => {
    const r = tidyCaps({ type: 'book', key: '', fields: { title: 'FIRST- AND SECOND-ORDER MATRIX THEORY.' }, authors: [{ family: 'KRIVANEK', given: 'O.L.' }, { family: 'van der Berg', given: 'Jan' }] })
    expect(r.fields.title).toBe('First- and second-order matrix theory')
    expect(r.authors).toEqual([{ family: 'Krivanek', given: 'O.L.' }, { family: 'van der Berg', given: 'Jan' }])
  })
})

/** A fetch that answers Crossref searches and doi.org lookups from tables, recording what was asked. */
function fakeFetch(search: unknown[], bib: Record<string, string>, asked: string[]): Fetch {
  return async (url) => {
    asked.push(url)
    if (url.startsWith('https://api.crossref.org/works?')) return { status: 200, text: async () => JSON.stringify({ message: { items: search } }) }
    const doi = decodeURIComponent(url.replace('https://doi.org/', ''))
    if (bib[doi]) return { status: 200, text: async () => bib[doi] }
    return { status: 404, text: async () => '' }
  }
}

describe('searching Crossref', () => {
  it('builds queries without e-mail addresses or URLs, the head cut before the boilerplate', () => {
    const page = 'Automatic and quantitative measurement of spectrometer aberrations Yueming Guo 1*, Andrew R. Lupini 1* *corresponding authors: dr.x@gmail.com and arl@ornl.gov Notice: This manuscript has been authored by UT-Battelle, LLC see https://energy.gov/x'
    const qs = searchQueries(page, 'Guo Lupini Spectrometer aberrations')
    expect(qs.join(' ')).not.toMatch(/@|https?:/)
    expect(qs[1]).toBe('Automatic and quantitative measurement of spectrometer aberrations Yueming Guo 1*, Andrew R. Lupini 1* *')
    expect(qs[2]).toBe('Guo Lupini Spectrometer aberrations')
  })

  it('accepts a verified hit and reports offline', async () => {
    const asked: string[] = []
    const hit = { DOI: '10.1016/0304-3991(87)90054-4', title: ['Parallel detection electron spectrometer using quadrupole lenses'], author: [{ family: 'Krivanek', given: 'O.L.' }], issued: { 'date-parts': [[1987]] } }
    const r = await searchCrossref(fakeFetch([hit], {}, asked), KRIVANEK_1987)
    expect(r.found?.doi).toBe(hit.DOI)
    expect(r.found?.score).toBe(4)
    expect(asked[0]).toContain('query.bibliographic=')
    const off = await searchCrossref(async () => Promise.reject(new Error('getaddrinfo ENOTFOUND')), KRIVANEK_1987)
    expect(off).toEqual({ found: null, offline: true })
  })

  it('rejects hits whose titles are not on the page (an invented paper)', async () => {
    const page = 'An event-driven hybrid pixel detector for low-dose\nfour-dimensional scanning transmission electron microscopy\nAda Lindqvist 1, Tomás Ferreira 1,2'
    const near = [
      { DOI: '10.1016/j.ultramic.2026.114410', title: ['Characterization of the Timepix4 hybrid pixel detector and its impact on four-dimensional STEM'], author: [{ family: 'Skoumal' }] },
      { DOI: '10.1/x', title: ['Hybrid pixel detector'], author: [{ family: 'Lindqvist' }] } // on the page, but too short to prove anything
    ]
    expect(await searchCrossref(fakeFetch(near, {}, []), page)).toEqual({ found: null, offline: false })
  })
})

describe('adding a PDF with no identifier', () => {
  /** A one-page PDF with `lines` of text and an Info dictionary. */
  function makePdf(lines: string[], info: string): Buffer {
    const stream = 'BT /F1 11 Tf 72 740 Td 14 TL ' + lines.map((l) => `(${l}) '`).join(' ') + ' ET'
    const objs = [
      '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< ${info} >>`
    ]
    let out = '%PDF-1.4\n'
    const offs: number[] = []
    objs.forEach((o, i) => {
      offs.push(out.length)
      out += `${i + 1} 0 obj\n${o}\nendobj\n`
    })
    const x = out.length
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')
    return Buffer.from(out + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${x}\n%%EOF\n`, 'latin1')
  }

  const LINES = ['Ultramicroscopy 22 (1987) 103-116', 'P A R ALL E L D ETE C T I ON E L E C T R ON S P E C T R O M ETE R', 'U S I N G Q U A D R U P O L E L E NS E S', 'O.L. KRIVANEK, C.C. AHN and R.B. KEENEY']
  const INFO = '/Title (https://pdf.sciencedirectassets.com/271581/main.pdf?token=x) /Author (Austin Houston)'
  const HIT = { DOI: '10.1016/0304-3991(87)90054-4', title: ['Parallel detection electron spectrometer using quadrupole lenses'], author: [{ family: 'Krivanek', given: 'O.L.' }], issued: { 'date-parts': [[1987]] } }
  const BIB = '@article{Krivanek_1987, title={Parallel detection electron spectrometer using quadrupole lenses}, volume={22}, DOI={10.1016/0304-3991(87)90054-4}, journal={Ultramicroscopy}, author={Krivanek, O.L. and Ahn, C.C. and Keeney, R.B.}, year={1987}, pages={103–115}}'

  async function setUp(fetch?: Fetch): Promise<{ lib: Library; file: string; done: () => Promise<void> }> {
    const dir = await mkdtemp(join(tmpdir(), 'stacks-identify-'))
    await initLibrary(join(dir, 'lib'), 'main', 'T')
    const lib = await Library.open(join(dir, 'lib'), { emit: (_e: LibraryEvent) => undefined, trash: async () => undefined, fetch })
    const file = join(dir, '07 Krivanek.pdf')
    await writeFile(file, makePdf(LINES, INFO))
    return { lib, file, done: () => rm(dir, { recursive: true, force: true }) }
  }

  it('fills it in from a verified search, filed out of the Inbox', async () => {
    const { lib, file, done } = await setUp(fakeFetch([HIT], { [HIT.DOI]: BIB }, []))
    const c = await lib.createCollection('EELS')
    const r = await lib.addFiles([file], { collection: c.id })
    expect(r).toEqual({ ok: true, keys: ['krivanek1987parallel'], duplicates: [] })
    expect(lib.get('krivanek1987parallel')).toMatchObject({ type: 'article', doi: HIT.DOI, journal: 'Ultramicroscopy', year: 1987, collections: [c.id] })
    expect(lib.get('krivanek1987parallel')).not.toHaveProperty('inbox')
    await done()
  })

  it('when the PDF’s own DOI can’t be looked up, takes the search record for that same DOI', async () => {
    const asked: string[] = []
    const { lib, file, done } = await setUp(fakeFetch([HIT], {}, asked)) // doi.org knows nothing: 404
    await writeFile(file, makePdf([...LINES, 'doi:10.1016/0304-3991(87)90054-4'], INFO))
    const r = await lib.addFiles([file])
    expect(r).toEqual({ ok: true, keys: ['krivanek1987parallel'], duplicates: [] })
    expect(lib.get('krivanek1987parallel')).toMatchObject({ title: HIT.title[0], year: 1987, doi: HIT.DOI })
    expect(asked.some((u) => u.includes('query.bibliographic'))).toBe(true)
    await done()
  })

  it('offline: adds it promptly from the file name, kept in the Inbox even when filed', async () => {
    const { lib, file, done } = await setUp(async () => Promise.reject(new Error('offline')))
    const c = await lib.createCollection('EELS')
    const t0 = Date.now()
    const r = await lib.addFiles([file], { collection: c.id })
    expect(Date.now() - t0).toBeLessThan(3000)
    expect(r).toEqual({ ok: true, keys: ['krivanek'], duplicates: [] })
    // The URL title and the person who saved it are not used.
    expect(lib.get('krivanek')).toMatchObject({ title: 'Krivanek', authors: [{ family: 'Krivanek' }], inbox: true, collections: [c.id] })
    await done()
  })
})
