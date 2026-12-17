import { describe, expect, it } from 'vitest'
import type { Item } from '../../shared/types'
import { itemToBibtex, latexToUnicode, parseBibtex, parseName, unicodeToLatex } from './bibtex'
import { idFromPageText, idFromPdfMetadata, parseId, parseIds } from './ids'
import { baseKey, makeKey, slugId } from './keys'
import { arxivPublished, withArxivDate } from './lookup'
import { detectFormat, parseRefs, refToItem } from './refs'

describe('DOI and arXiv detection', () => {
  it('reads bare IDs, prefixes and URLs', () => {
    expect(parseId('10.1038/nature14539')).toEqual({ kind: 'doi', id: '10.1038/nature14539' })
    expect(parseId('https://doi.org/10.1103/PhysRev.136.B864')).toEqual({ kind: 'doi', id: '10.1103/PhysRev.136.B864' })
    expect(parseId('doi:10.1063/1.1823034.')).toEqual({ kind: 'doi', id: '10.1063/1.1823034' })
    expect(parseId('1706.03762')).toEqual({ kind: 'arxiv', id: '1706.03762' })
    expect(parseId('arXiv:1706.03762v7')).toEqual({ kind: 'arxiv', id: '1706.03762v7' })
    expect(parseId('https://arxiv.org/abs/hep-th/9901001')).toEqual({ kind: 'arxiv', id: 'hep-th/9901001' })
    expect(parseId('https://arxiv.org/pdf/2005.14165.pdf')).toEqual({ kind: 'arxiv', id: '2005.14165' })
    expect(parseId('10.48550/arXiv.1412.6980')).toEqual({ kind: 'arxiv', id: '1412.6980' })
    expect(parseId('hello')).toBeNull()
  })

  it('keeps a DOI’s own parentheses but drops a sentence’s', () => {
    expect(parseId('(see 10.1016/0003-4916(63)90068-X)')?.id).toBe('10.1016/0003-4916(63)90068-X')
  })

  it('finds several in pasted text without repeats', () => {
    const ids = parseIds('doi: 10.1038/nature14539\narXiv: 1706.03762 and 10.1038/nature14539')
    expect(ids).toEqual([{ kind: 'doi', id: '10.1038/nature14539' }, { kind: 'arxiv', id: '1706.03762' }])
  })

  it('finds a paper’s own ID on its first page', () => {
    expect(idFromPageText('Attention Is All You Need\narXiv:1706.03762v7 [cs.CL] 2 Aug 2023')).toEqual({ kind: 'arxiv', id: '1706.03762' })
    expect(idFromPageText('Nature 521, 436–444 (2015) doi:10.1038/ nature14539 Received')).toEqual({ kind: 'doi', id: '10.1038/nature14539' })
    expect(idFromPageText('No identifier here')).toBeNull()
  })

  it('reads a DOI from XMP or the Info dictionary', () => {
    expect(idFromPdfMetadata('<rdf:Description><prism:doi>10.1017/S1431927619000497</prism:doi>')).toEqual({ kind: 'doi', id: '10.1017/S1431927619000497' })
    expect(idFromPdfMetadata('<< /doi (10.1063/1.1823034) /Title (x) >>')).toEqual({ kind: 'doi', id: '10.1063/1.1823034' })
    expect(idFromPdfMetadata('/URI (https://doi.org/10.1000/someone.else)')).toBeNull()
  })
})

describe('keys', () => {
  it('makes family + year + first meaningful word', () => {
    expect(baseKey([{ family: 'Vaswani', given: 'Ashish' }], 2017, 'Attention Is All You Need')).toBe('vaswani2017attention')
    expect(baseKey([{ family: 'Žídek' }], 2021, 'The rise of graphene')).toBe('zidek2021rise')
    expect(baseKey([{ family: 'van den Driessche' }], 2016, 'On a: B')).toBe('vandendriessche2016')
    expect(baseKey([], undefined, 'Untitled')).toBe('anonuntitled')
  })

  it('stays unique, case-insensitively', () => {
    const used = new Set(['he2016deep'])
    expect(makeKey([{ family: 'He' }], 2016, 'Deep residual', used)).toBe('he2016deepa')
    expect(makeKey([{ family: 'He' }], 2016, 'Deep again', used)).toBe('he2016deepb')
    expect(makeKey([{ family: 'X' }], 1, 't', used, 'He2016Deep')).toBe('x1') // the preferred key is taken (case-insensitively)
  })

  it('keeps a usable key the user brought, if free', () => {
    const used = new Set<string>()
    expect(makeKey([{ family: 'Smith' }], 2020, 'Graphene', used, 'Smith2020')).toBe('Smith2020')
    expect(makeKey([{ family: 'Smith' }], 2020, 'Graphene', used, 'Smith2020')).toBe('smith2020graphene')
    expect(makeKey([{ family: 'Smith' }], 2020, 'Graphene', used, 'bad key/with slash')).toBe('smith2020graphenea')
  })

  it('makes collection ids', () => {
    expect(slugId('4D-STEM & microscopy', new Set())).toBe('4d-stem-microscopy')
    expect(slugId('ML', new Set(['ml']))).toBe('ml-2')
  })
})

describe('LaTeX and names', () => {
  it('decodes accents, dashes and escapes', () => {
    expect(latexToUnicode('Kaiser, {\\L}ukasz')).toBe('Kaiser, Łukasz')
    expect(latexToUnicode("Schmidhuber, J{\\\"u}rgen")).toBe('Schmidhuber, Jürgen')
    expect(latexToUnicode("{\\v{Z}}{\\'\\i}dek")).toBe('Žídek')
    expect(latexToUnicode('{B}ig--deep--smart data \\& more')).toBe('Big–deep–smart data & more')
    expect(latexToUnicode('MoS$_2$ at 5~K')).toBe('MoS2 at 5 K')
    expect(latexToUnicode('sub-{\\aa}ngstr{\\"o}m')).toBe('sub-ångström')
  })

  it('parses name forms', () => {
    expect(parseName('Vaswani, Ashish')).toEqual({ family: 'Vaswani', given: 'Ashish' })
    expect(parseName('Ashish Vaswani')).toEqual({ family: 'Vaswani', given: 'Ashish' })
    expect(parseName('George van den Driessche')).toEqual({ family: 'van den Driessche', given: 'George' })
    expect(parseName('{ATLAS Collaboration}')).toEqual({ family: 'ATLAS Collaboration' })
    expect(parseName('Steele, Jr, Guy L.')).toEqual({ family: 'Steele, Jr', given: 'Guy L.' })
  })

  it('encodes for pdfLaTeX', () => {
    expect(unicodeToLatex('Žídek & Łukasz 50% α–β')).toBe("{\\v{Z}}{\\'\\i}dek \\& {\\L}ukasz 50\\% $\\alpha$--$\\beta$")
    expect(latexToUnicode(unicodeToLatex('Jürgen Schmidhuber, sub-ångström'))).toBe('Jürgen Schmidhuber, sub-ångström')
  })
})

const BIB = `@string{nips = "Advances in Neural Information Processing Systems"}
@inproceedings{Vaswani2017,
  author = {Vaswani, Ashish and Shazeer, Noam and Kaiser, {\\L}ukasz and others},
  title = {{Attention} Is All You Need},
  booktitle = nips,
  year = 2017,
  eprint = {1706.03762},
  archivePrefix = {arXiv},
  pages = {5998--6008},
  keywords = {transformers; attention}
}
@comment{ignored}
@article{lecun2015deep,
  author = "LeCun, Yann and Bengio, Yoshua and Hinton, Geoffrey",
  title = "Deep learning",
  journal = {Nature}, volume = {521}, number = {7553}, pages = {436--444},
  year = {2015}, doi = {10.1038/nature14539}, url = {https://doi.org/10.1038/nature14539}
}
@misc{kingma2023adam,
  title={Adam: A Method for Stochastic Optimization},
  author={Diederik P. Kingma and Jimmy Ba},
  year={2014}, eprint={1412.6980}, archivePrefix={arXiv}, primaryClass={cs.LG}
}`

describe('BibTeX import', () => {
  it('parses entries with macros, nesting and quotes', () => {
    const es = parseBibtex(BIB)
    expect(es.map((e) => e.key)).toEqual(['Vaswani2017', 'lecun2015deep', 'kingma2023adam'])
    expect(es[0].fields.booktitle).toBe('Advances in Neural Information Processing Systems')
    expect(es[0].fields.title).toBe('{Attention} Is All You Need')
  })

  it('converts to Items', () => {
    const [v, l, k] = parseRefs(BIB, 'bibtex').map(refToItem)
    expect(v).toMatchObject({
      type: 'inproceedings',
      title: 'Attention Is All You Need',
      authors: [{ family: 'Vaswani', given: 'Ashish' }, { family: 'Shazeer', given: 'Noam' }, { family: 'Kaiser', given: 'Łukasz' }],
      year: 2017,
      journal: 'Advances in Neural Information Processing Systems',
      pages: '5998–6008',
      arxiv: '1706.03762',
      tags: ['transformers', 'attention']
    })
    expect(l).toEqual({
      type: 'article', title: 'Deep learning', year: 2015, journal: 'Nature', volume: '521', issue: '7553', pages: '436–444', doi: '10.1038/nature14539', tags: [],
      authors: [{ family: 'LeCun', given: 'Yann' }, { family: 'Bengio', given: 'Yoshua' }, { family: 'Hinton', given: 'Geoffrey' }]
    })
    expect(k).toMatchObject({ type: 'preprint', journal: 'arXiv', arxiv: '1412.6980', authors: [{ family: 'Kingma', given: 'Diederik P.' }, { family: 'Ba', given: 'Jimmy' }] })
  })
})

describe('RIS, CSL JSON and EndNote XML import', () => {
  it('reads RIS', () => {
    const ris = `TY  - JOUR
AU  - Rodenburg, J. M.
AU  - Faulkner, H. M. L.
TI  - A phase retrieval algorithm for
  shifting illumination
T2  - Applied Physics Letters
PY  - 2004
VL  - 85
SP  - 4795
EP  - 4797
DO  - https://doi.org/10.1063/1.1823034
ER  - `
    expect(detectFormat(ris)).toBe('ris')
    expect(refToItem(parseRefs(ris, 'ris')[0])).toEqual({
      type: 'article', title: 'A phase retrieval algorithm for shifting illumination', year: 2004, journal: 'Applied Physics Letters',
      volume: '85', pages: '4795–4797', doi: '10.1063/1.1823034', tags: [],
      authors: [{ family: 'Rodenburg', given: 'J. M.' }, { family: 'Faulkner', given: 'H. M. L.' }]
    })
  })

  it('reads CSL JSON', () => {
    const csl = JSON.stringify([{ id: 'geim2007rise', type: 'article-journal', title: 'The rise of graphene', 'container-title': 'Nature Materials', author: [{ family: 'Geim', given: 'A. K.' }], issued: { 'date-parts': [[2007, 3]] }, DOI: '10.1038/nmat1849' }])
    const [r] = parseRefs(csl, 'csl-json')
    expect(r.key).toBe('geim2007rise')
    expect(refToItem(r)).toMatchObject({ type: 'article', title: 'The rise of graphene', year: 2007, journal: 'Nature Materials', doi: '10.1038/nmat1849' })
  })

  it('reads EndNote XML without a DOM', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?><xml><records><record><ref-type name="Journal Article">17</ref-type>
<contributors><authors><author><style face="normal">Ophus, Colin</style></author></authors></contributors>
<titles><title><style>Four-Dimensional Scanning Transmission Electron Microscopy (4D-STEM) &amp; more</style></title><secondary-title>Microscopy and Microanalysis</secondary-title></titles>
<volume>25</volume><pages>563-582</pages><dates><year>2019</year></dates><electronic-resource-num>10.1017/S1431927619000497</electronic-resource-num></record></records></xml>`
    expect(detectFormat(xml, 'export.xml')).toBe('endnote-xml')
    expect(refToItem(parseRefs(xml, 'endnote-xml')[0])).toMatchObject({
      type: 'article', title: 'Four-Dimensional Scanning Transmission Electron Microscopy (4D-STEM) & more', authors: [{ family: 'Ophus', given: 'Colin' }],
      journal: 'Microscopy and Microanalysis', volume: '25', pages: '563–582', year: 2019, doi: '10.1017/S1431927619000497'
    })
  })
})

describe('BibTeX export', () => {
  it('writes a proper entry', () => {
    const it2: Item = {
      key: 'lecun2015deep', type: 'article', title: 'Deep learning', authors: [{ family: 'LeCun', given: 'Yann' }, { family: 'Bengio', given: 'Yoshua' }],
      year: 2015, journal: 'Nature', volume: '521', pages: '436–444', doi: '10.1038/nature14539', tags: [], collections: [], added: '', read: 'read'
    }
    expect(itemToBibtex(it2)).toBe(`@article{lecun2015deep,
  author  = {LeCun, Yann and Bengio, Yoshua},
  title   = {{Deep learning}},
  journal = {Nature},
  year    = {2015},
  volume  = {521},
  pages   = {436--444},
  doi     = {10.1038/nature14539}
}`)
  })

  it('round-trips through the importer', () => {
    const src: Item = {
      key: 'kaiser2017x', type: 'preprint', title: 'Ångström-scale 50% & more', authors: [{ family: 'Kaiser', given: 'Łukasz' }, { family: 'ATLAS Collaboration' }],
      year: 2017, journal: 'arXiv', arxiv: '1706.03762', tags: ['a b'], collections: [], added: '', read: 'unread'
    }
    const back = refToItem(parseRefs(itemToBibtex(src), 'bibtex')[0])
    expect(back).toMatchObject({ type: 'preprint', title: src.title, authors: src.authors, year: 2017, arxiv: '1706.03762', journal: 'arXiv', tags: ['a b'] })
  })
})

describe('arXiv first-version date', () => {
  it('replaces the revision year', () => {
    const date = arxivPublished('<feed><entry><updated>2023-08-02T00:00:00Z</updated><published>2017-06-12T17:57:34Z</published></entry></feed>')
    expect(date).toEqual({ year: '2017', month: 'jun' })
    expect(withArxivDate('@misc{x, year={2023}, month = aug}', date!)).toBe('@misc{x, year={2017}, month = jun}')
  })
})
