// A stand-in for the main process when the page runs in a plain browser (npm run dev:web), so the
// UI can be built and screenshotted without Electron. Holds a sample library in memory.
// The metadata below describes real, well-known papers and books; nothing here is marked retracted.
import { AddResult, Collection, Highlight, Item, LibraryEvent, LibrarySnapshot, StacksApi } from '../../shared/types'

type Seed = [key: string, type: Item['type'], title: string, authors: string, year: number, journal: string, extra?: Partial<Item>]

const P = (s: string): Item['authors'] =>
  s.split(';').map((a) => {
    const [family, given] = a.split(',').map((x) => x.trim())
    return given ? { family, given } : { family }
  })

const SEEDS: Seed[] = [
  ['vaswani2017attention', 'inproceedings', 'Attention Is All You Need', 'Vaswani, Ashish; Shazeer, Noam; Parmar, Niki; Uszkoreit, Jakob; Jones, Llion; Gomez, Aidan N.; Kaiser, Łukasz; Polosukhin, Illia', 2017, 'Advances in Neural Information Processing Systems', { arxiv: '1706.03762', collections: ['ml'], read: 'read', starred: true }],
  ['he2016deep', 'inproceedings', 'Deep Residual Learning for Image Recognition', 'He, Kaiming; Zhang, Xiangyu; Ren, Shaoqing; Sun, Jian', 2016, 'IEEE Conference on Computer Vision and Pattern Recognition', { doi: '10.1109/CVPR.2016.90', collections: ['ml'], read: 'read' }],
  ['lecun2015deep', 'article', 'Deep learning', 'LeCun, Yann; Bengio, Yoshua; Hinton, Geoffrey', 2015, 'Nature', { volume: '521', pages: '436–444', doi: '10.1038/nature14539', collections: ['ml', 'classics'], read: 'reading', lastPage: 4 }],
  ['ophus2019four', 'article', 'Four-Dimensional Scanning Transmission Electron Microscopy (4D-STEM): From Scanning Nanodiffraction to Ptychography and Beyond', 'Ophus, Colin', 2019, 'Microscopy and Microanalysis', { volume: '25', pages: '563–582', doi: '10.1017/S1431927619000497', collections: ['stem', 'tpx4'], read: 'read', starred: true }],
  ['krivanek2010atom', 'article', 'Atom-by-atom structural and chemical analysis by annular dark-field electron microscopy', 'Krivanek, Ondrej L.; Chisholm, Matthew F.; Nicolosi, Valeria; Pennycook, Timothy J.; Corbin, George J.; Dellby, Niklas; Murfitt, Matthew F.; Own, Christopher S.; Szilagyi, Zoltan S.; Oxley, Mark P.; Pantelides, Sokrates T.; Pennycook, Stephen J.', 2010, 'Nature', { volume: '464', pages: '571–574', doi: '10.1038/nature08879', collections: ['stem', 'classics'], read: 'read' }],
  ['jiang2018electron', 'article', 'Electron ptychography of 2D materials to deep sub-ångström resolution', 'Jiang, Yi; Chen, Zhen; Han, Yimo; Deb, Pratiti; Gao, Hui; Xie, Saien; Purohit, Prafull; Tate, Mark W.; Park, Jiwoong; Gruner, Sol M.; Elser, Veit; Muller, David A.', 2018, 'Nature', { volume: '559', pages: '343–349', doi: '10.1038/s41586-018-0298-5', collections: ['stem', 'tpx4'], read: 'reading', lastPage: 3 }],
  ['llopart2022timepix4', 'article', 'Timepix4, a large area pixel detector readout chip which can be tiled on 4 sides providing sub-200 ps timestamp binning', 'Llopart, X.; Alozy, J.; Ballabriga, R.; Campbell, M.; Casanova, R.; Gromov, V.; Heijne, E. H. M.; Poikela, T.; Santin, E.; Sriskaran, V.; Tlustos, L.; Vitkovskiy, A.', 2022, 'Journal of Instrumentation', { volume: '17', pages: 'C01044', doi: '10.1088/1748-0221/17/01/C01044', collections: ['tpx4'], read: 'read', starred: true }],
  ['rodenburg2004phase', 'article', 'A phase retrieval algorithm for shifting illumination', 'Rodenburg, J. M.; Faulkner, H. M. L.', 2004, 'Applied Physics Letters', { volume: '85', pages: '4795–4797', doi: '10.1063/1.1823034', collections: ['stem'], read: 'unread' }],
  ['novoselov2004electric', 'article', 'Electric Field Effect in Atomically Thin Carbon Films', 'Novoselov, K. S.; Geim, A. K.; Morozov, S. V.; Jiang, D.; Zhang, Y.; Dubonos, S. V.; Grigorieva, I. V.; Firsov, A. A.', 2004, 'Science', { volume: '306', pages: '666–669', doi: '10.1126/science.1102896', collections: ['classics', 'qis'], read: 'read' }],
  ['geim2007rise', 'article', 'The rise of graphene', 'Geim, A. K.; Novoselov, K. S.', 2007, 'Nature Materials', { volume: '6', pages: '183–191', doi: '10.1038/nmat1849', collections: ['qis'], read: 'unread' }],
  ['kingma2014adam', 'preprint', 'Adam: A Method for Stochastic Optimization', 'Kingma, Diederik P.; Ba, Jimmy', 2014, 'arXiv', { arxiv: '1412.6980', collections: ['ml'], read: 'read' }],
  ['goodfellow2014generative', 'inproceedings', 'Generative Adversarial Nets', 'Goodfellow, Ian; Pouget-Abadie, Jean; Mirza, Mehdi; Xu, Bing; Warde-Farley, David; Ozair, Sherjil; Courville, Aaron; Bengio, Yoshua', 2014, 'Advances in Neural Information Processing Systems', { collections: ['ml'], read: 'unread' }],
  ['ronneberger2015unet', 'inproceedings', 'U-Net: Convolutional Networks for Biomedical Image Segmentation', 'Ronneberger, Olaf; Fischer, Philipp; Brox, Thomas', 2015, 'Medical Image Computing and Computer-Assisted Intervention', { arxiv: '1505.04597', collections: ['ml', 'tpx4'], read: 'reading', lastPage: 2 }],
  ['hohenberg1964inhomogeneous', 'article', 'Inhomogeneous Electron Gas', 'Hohenberg, P.; Kohn, W.', 1964, 'Physical Review', { volume: '136', pages: 'B864–B871', doi: '10.1103/PhysRev.136.B864', collections: ['dft', 'classics'], read: 'read' }],
  ['kohn1965self', 'article', 'Self-Consistent Equations Including Exchange and Correlation Effects', 'Kohn, W.; Sham, L. J.', 1965, 'Physical Review', { volume: '140', pages: 'A1133–A1138', doi: '10.1103/PhysRev.140.A1133', collections: ['dft', 'classics'], read: 'read' }],
  ['perdew1996generalized', 'article', 'Generalized Gradient Approximation Made Simple', 'Perdew, John P.; Burke, Kieron; Ernzerhof, Matthias', 1996, 'Physical Review Letters', { volume: '77', pages: '3865–3868', doi: '10.1103/PhysRevLett.77.3865', collections: ['dft', 'tanno'], read: 'unread' }],
  ['shannon1948mathematical', 'article', 'A Mathematical Theory of Communication', 'Shannon, C. E.', 1948, 'Bell System Technical Journal', { volume: '27', pages: '379–423', collections: ['classics'], read: 'read', starred: true }],
  ['kalinin2015big', 'article', 'Big–deep–smart data in imaging for guiding materials design', 'Kalinin, Sergei V.; Sumpter, Bobby G.; Archibald, Richard K.', 2015, 'Nature Materials', { volume: '14', pages: '973–980', doi: '10.1038/nmat4395', collections: ['ml', 'stem'], read: 'unread' }],
  ['silver2016mastering', 'article', 'Mastering the game of Go with deep neural networks and tree search', 'Silver, David; Huang, Aja; Maddison, Chris J.; Guez, Arthur; Sifre, Laurent; van den Driessche, George; Schrittwieser, Julian; Antonoglou, Ioannis; Panneershelvam, Veda; Lanctot, Marc', 2016, 'Nature', { volume: '529', pages: '484–489', doi: '10.1038/nature16961', collections: ['ml'], read: 'unread' }],
  ['jumper2021highly', 'article', 'Highly accurate protein structure prediction with AlphaFold', 'Jumper, John; Evans, Richard; Pritzel, Alexander; Green, Tim; Figurnov, Michael; Ronneberger, Olaf; Tunyasuvunakool, Kathryn; Bates, Russ; Žídek, Augustin; Potapenko, Anna', 2021, 'Nature', { volume: '596', pages: '583–589', doi: '10.1038/s41586-021-03819-2', collections: ['ml'], read: 'reading', lastPage: 6 }],
  ['williams2009transmission', 'book', 'Transmission Electron Microscopy: A Textbook for Materials Science', 'Williams, David B.; Carter, C. Barry', 2009, 'Springer', { collections: ['stem', 'classics'], read: 'reading', lastPage: 212 }],
  ['kirkland2010advanced', 'book', 'Advanced Computing in Electron Microscopy', 'Kirkland, Earl J.', 2010, 'Springer', { collections: ['stem'], read: 'unread' }],
  ['egerton2011electron', 'book', 'Electron Energy-Loss Spectroscopy in the Electron Microscope', 'Egerton, R. F.', 2011, 'Springer', { collections: ['stem', 'tanno'], read: 'reading', lastPage: 88 }],
  ['devlin2019bert', 'inproceedings', 'BERT: Pre-training of Deep Bidirectional Transformers for Language Understanding', 'Devlin, Jacob; Chang, Ming-Wei; Lee, Kenton; Toutanova, Kristina', 2019, 'Proceedings of NAACL-HLT', { arxiv: '1810.04805', collections: ['ml'], read: 'unread' }],
  ['brown2020language', 'inproceedings', 'Language Models are Few-Shot Learners', 'Brown, Tom B.; Mann, Benjamin; Ryder, Nick; Subbiah, Melanie; Kaplan, Jared; Dhariwal, Prafulla; Neelakantan, Arvind; Shyam, Pranav; Sastry, Girish; Askell, Amanda', 2020, 'Advances in Neural Information Processing Systems', { arxiv: '2005.14165', collections: ['ml'], read: 'unread', inbox: true, unverified: true }],
  ['hochreiter1997long', 'article', 'Long Short-Term Memory', 'Hochreiter, Sepp; Schmidhuber, Jürgen', 1997, 'Neural Computation', { volume: '9', pages: '1735–1780', doi: '10.1162/neco.1997.9.8.1735', collections: ['ml', 'classics'], read: 'read' }],
  ['pennycook2011scanning', 'book', 'Scanning Transmission Electron Microscopy: Imaging and Analysis', 'Pennycook, Stephen J.; Nellist, Peter D.', 2011, 'Springer', { collections: ['stem', 'tpx4'], read: 'unread', inbox: true, unverified: true }],
  ['tate2016high', 'article', 'High Dynamic Range Pixel Array Detector for Scanning Transmission Electron Microscopy', 'Tate, Mark W.; Purohit, Prafull; Chamberlain, Darol; Nguyen, Kayla X.; Hovden, Robert; Chang, Celesta S.; Deb, Pratiti; Turgut, Emrah; Heron, John T.; Schlom, Darrell G.; Ralph, Daniel C.; Fuchs, Gregory D.; Shanks, Katherine S.; Philipp, Hugh T.; Muller, David A.; Gruner, Sol M.', 2016, 'Microscopy and Microanalysis', { volume: '22', pages: '237–249', doi: '10.1017/S1431927615015664', collections: [], read: 'unread', inbox: true, proposedBy: 'Claude' }]
]

let n = 0
const ITEMS: Item[] = SEEDS.map(([key, type, title, authors, year, journal, extra]) => {
  n++
  const pages = type === 'book' ? 300 + ((n * 37) % 400) : 4 + ((n * 7) % 22)
  return {
    key, type, title, authors: P(authors), year, journal,
    tags: [], collections: [], read: 'unread',
    added: new Date(Date.UTC(2026, 0, 1) + n * 86400000 * 9).toISOString(),
    opened: extra?.read !== 'unread',
    pdf: n % 9 === 5 ? undefined : { hash: (n * 2654435761).toString(16).padStart(64, '0'), pages, size: pages * 180000 },
    ...extra
  } as Item
})

const COLLECTIONS: Collection[] = [
  { id: 'tpx4', name: 'TPx4 paper', row: 'Projects' },
  { id: 'tanno', name: 'Ta-NNO', row: 'Projects' },
  { id: 'qis', name: 'QIS', row: 'Projects' },
  { id: 'stem', name: '4D-STEM & microscopy', row: 'Reading' },
  { id: 'ml', name: 'Machine learning', row: 'Reading' },
  { id: 'dft', name: 'DFT', row: 'Reading' },
  { id: 'classics', name: 'Classics', row: 'Reading' }
]

// ---------- ?big=1: a 300-paper "Big test" collection, for checking the Shelf view at scale ----------

/** A small seeded PRNG (mulberry32), so the big collection is the same on every load and screenshots stay stable. */
function rng(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const FAMILIES = (
  'Kim Lee Ito Rao Liu Sun Hsu Cao Wei Roy Nam Abe Ota Paz Gil Lam Tan Diaz Shah Chen Wang Zhao Yang Park Choi Khan Bose Iyer Sato Mori Ueda Ruiz Vega Rossi Bauer Weber Meyer Novak Horvat Silva Costa Moreau Dubois Laurent ' +
  'Nakamura Yamamoto Takahashi Watanabe Kobayashi Hashimoto Fernández González Rodríguez Hernández Martínez Lindqvist Johansson Andersson Nieminen Virtanen Kowalczyk Nowakowski Wojciechowski Szymanowski Lewandowski ' +
  'Papadopoulos Georgiou Konstantinidis Chakraborty Raghunathan Subramanian Venkataraman Bhattacharya Okonkwo Adeyemi Oyelaran Mensah Haddad Nasser Yilmaz Demir Öztürk Petrov Ivanova Kuznetsov Sokolov ' +
  'Vandenberghe Vanderbilt Vermeulen Janssens Dekker Smit Müller Schmidt Fischer Schäfer Hoffmann Zimmermann Krishnamurthy Ramaswamy Abernathy Whitfield Thornton Harrington Castellanos Bergström Øverland ' +
  'Nguyen Tran Pham Hoang Vu Do Okafor Mwangi Kamau Achebe Ferreira Carvalho Oliveira Esposito Romano Ricci Marino Greco Brennan Gallagher McAllister Fitzgerald MacGowan Kaczmarek Dvořák Svoboda Horváth Szabó'
)
  .split(' ')
  .filter((f) => f.length >= 3 && f.length <= 14)
const GIVEN = 'A. B. C. D. E. F. G. H. J. K. L. M. N. P. R. S. T. V. W. Y. Z. Ana Ben Chloé Dmitri Elena Farid Grace Hiro Ingrid Jun Kwame Lucía Mei Nils Omar Priya Quentin Rosa Sven Tomás Uma Viktor Wen Yara Zoltán'.split(' ')
const ADJ = 'Atomic Quantitative Rapid Robust Scalable Coherent Ultrafast Low-dose Direct Adaptive Sparse Nonlinear Self-consistent Cryogenic High-resolution Statistical Bayesian Three-dimensional Operando Topological'.split(' ')
const NOUN = 'imaging|diffraction|ptychography|spectroscopy|tomography|reconstruction|detection|segmentation|transport|ordering|dynamics|relaxation|scattering|phase retrieval|denoising|alignment|growth|defects|strain|magnetism'.split('|')
const OBJ = 'thin films|nanoparticles|perovskite oxides|graphene|layered materials|catalysts|polymers|biological specimens|interfaces|quantum dots|superconductors|battery cathodes|zeolites|alloys|liquids|proteins|semiconductors|ferroelectrics|glasses'.split('|')
const VENUES = 'Nature|Science|Physical Review B|Physical Review Letters|Ultramicroscopy|Microscopy and Microanalysis|Nano Letters|ACS Nano|Journal of Applied Physics|Applied Physics Letters|Nature Communications|Small Methods|Journal of Microscopy|Acta Crystallographica A|npj Computational Materials'.split('|')
const PUBLISHERS = 'Springer|Cambridge University Press|Oxford University Press|Wiley|Elsevier|CRC Press'.split('|')
const INSTITUTIONS = 'Cornell University|ETH Zürich|University of Tokyo|Oak Ridge National Laboratory|Lawrence Berkeley National Laboratory|Delft University of Technology|Tsinghua University|University of Cape Town'.split('|')

function bigItems(taken: Set<string>): Item[] {
  const r = rng(20261217)
  const pick = <T>(xs: T[]): T => xs[Math.floor(r() * xs.length)]
  const out: Item[] = []
  for (let i = 0; i < 300; i++) {
    const t = r()
    const type: Item['type'] = t < 0.7 ? 'article' : t < 0.78 ? 'inproceedings' : t < 0.86 ? 'book' : t < 0.91 ? 'thesis' : t < 0.96 ? 'report' : 'preprint'
    const year = 1950 + Math.floor(r() * 77)
    const authors = Array.from({ length: type === 'thesis' ? 1 : 1 + Math.floor(r() * r() * 7) }, () => ({ family: pick(FAMILIES), given: pick(GIVEN) }))
    const title = type === 'book' ? `${pick(ADJ)} ${pick(NOUN)}: theory and practice` : `${pick(ADJ)} ${pick(NOUN)} of ${pick(OBJ)}`
    const journal = type === 'book' ? pick(PUBLISHERS) : type === 'thesis' || type === 'report' ? pick(INSTITUTIONS) : type === 'preprint' ? 'arXiv' : pick(VENUES)
    const ascii = authors[0].family.normalize('NFKD').replace(/[^A-Za-z]/g, '').toLowerCase()
    const word = title.split(/[\s:-]+/).find((w) => w.length > 3)!.toLowerCase().replace(/[^a-z]/g, '')
    let key = `${ascii}${year}${word}`
    for (let n = 0; taken.has(key); n++) key = `${ascii}${year}${word}${String.fromCharCode(97 + (n % 26))}${n >= 26 ? Math.floor(n / 26) : ''}`
    taken.add(key)
    const pages = type === 'book' || type === 'thesis' ? 150 + Math.floor(r() * 450) : 3 + Math.floor(r() * 25)
    const opened = r() < 0.3
    const reading = opened && r() < 0.12
    const it: Item = {
      key, type, title, authors, year, journal,
      tags: [], collections: ['big'], read: reading ? 'reading' : opened && r() < 0.6 ? 'read' : 'unread',
      added: new Date(Date.UTC(2025, 0, 1) + i * 86400000).toISOString()
    }
    if (opened) it.opened = true
    if (reading) it.lastPage = 1 + Math.floor(r() * pages)
    if (r() < 0.04) it.starred = true
    if (r() >= 0.1) it.pdf = { hash: (0x9e3779b9 * (i + 1) >>> 0).toString(16).padStart(64, 'b'), pages, size: pages * 150000 }
    if (type === 'article' && r() < 0.7) it.doi = `10.5555/big.${year}.${i}`
    out.push(it)
  }
  return out
}

const isBig = (): boolean => typeof location !== 'undefined' && new URLSearchParams(location.search).get('big') === '1'

/** Fields whose edit means the user has checked the details (the real library clears `unverified` on these). */
const DETAILS = ['type', 'title', 'authors', 'year', 'journal', 'volume', 'issue', 'pages', 'doi', 'arxiv', 'url'] as const

export function mockApi(): StacksApi {
  const items = structuredClone(ITEMS)
  const collections = structuredClone(COLLECTIONS)
  if (isBig()) {
    collections.push({ id: 'big', name: 'Big test', row: 'Reading' })
    items.push(...bigItems(new Set(items.map((i) => i.key))))
  }
  const notes = new Map<string, string>()
  const highlights = new Map<string, Highlight[]>()
  const listeners = new Set<(e: LibraryEvent) => void>()
  const fire = (e: LibraryEvent): void => {
    setTimeout(() => listeners.forEach((cb) => cb(e)), 0)
  }
  const snap = (): LibrarySnapshot => ({
    library: { root: '/Users/you/Stacks', name: 'Stacks', kind: 'main', sign: { kind: 'git-remote', remote: 'git@github.com:you/stacks.git' }, count: items.length },
    items: structuredClone(items),
    collections: structuredClone(collections),
    projects: [
      { root: '/Users/you/Papers/TPx4/library', name: 'TPx4 paper', kind: 'project', sign: { kind: 'git-remote', remote: 'git@github.com:you/tpx4-paper.git' }, count: 6 },
      { root: '/Users/you/Papers/Ta-NNO/library', name: 'Ta-NNO', kind: 'project', sign: { kind: 'local' }, count: 2 },
      { root: '/Users/you/Papers/QIS/library', name: 'QIS', kind: 'project', sign: { kind: 'git-remote', ahead: 2, dirty: true }, count: 2 }
    ]
  })
  const find = (key: string): Item => {
    const it = items.find((i) => i.key === key)
    if (!it) throw new Error(`No item ${key}`)
    return it
  }
  /** As the real library does: hand orders follow filing and unfiling, and editing details confirms a guess. */
  const patch = (key: string, p: Partial<Item>): void => {
    const it = find(key)
    const before = [...it.collections]
    const old = structuredClone(it)
    Object.assign(it, p)
    for (const [k, v] of Object.entries(p)) if (v === undefined || v === null) delete (it as unknown as Record<string, unknown>)[k]
    if (old.unverified && !('unverified' in p) && DETAILS.some((k) => JSON.stringify(old[k]) !== JSON.stringify(it[k]))) delete it.unverified
    for (const c of collections) {
      if (!c.order) continue
      if (it.collections.includes(c.id) && !before.includes(c.id) && !c.order.includes(key)) c.order.push(key)
      if (!it.collections.includes(c.id) && c.order.includes(key)) c.order = c.order.filter((k) => k !== key)
    }
  }
  const remove = (keys: string[]): void => {
    for (const k of keys) {
      const i = items.findIndex((x) => x.key === k)
      if (i >= 0) items.splice(i, 1)
      for (const c of collections) if (c.order?.includes(k)) c.order = c.order.filter((x) => x !== k)
    }
  }
  const added = (key: string, partial: Partial<Item>, collection?: string): AddResult => {
    const have = items.find((i) => i.key === key)
    if (have) {
      if (collection && collections.some((c) => c.id === collection) && !have.collections.includes(collection)) patch(key, { collections: [...have.collections, collection] })
      fire({ type: 'duplicate', keys: [key] })
      return { ok: true, keys: [], duplicates: [key] }
    }
    const filed = collection && collections.some((c) => c.id === collection)
    // A guessed item filed on a shelf still waits on the cart to be checked.
    items.push({ key, type: 'article', title: key, authors: [], tags: [], collections: [], read: 'unread', added: new Date().toISOString(), inbox: !filed || !!partial.unverified, ...partial })
    if (filed) patch(key, { collections: [collection] })
    fire({ type: 'added', keys: [key] })
    if (filed && collections.find((c) => c.id === collection)?.order) fire({ type: 'collections' })
    return { ok: true, keys: [key], duplicates: [] }
  }
  return {
    openLibrary: async () => snap(),
    chooseLibrary: async () => snap(),
    snapshot: async () => snap(),
    updateItem: async (key, p) => {
      patch(key, p)
      fire({ type: 'changed', keys: [key] })
      if ('collections' in p) fire({ type: 'collections' })
      return structuredClone(find(key))
    },
    updateItems: async (keys, p) => {
      for (const k of keys) patch(k, p)
      fire({ type: 'changed', keys })
      if ('collections' in p) fire({ type: 'collections' })
    },
    setOrder: async (id, keys) => {
      const c = collections.find((x) => x.id === id)
      if (!c) throw new Error(`There is no collection ${id}.`)
      // Only the collection's own items, each once (as the real library saves it).
      c.order = [...new Set(keys.filter((k) => typeof k === 'string' && items.some((i) => i.key === k && i.collections.includes(id))))]
      fire({ type: 'collections' })
    },
    addFiles: async (paths, opts) => {
      // A reference file brings two canned entries; a PDF has no DOI to look up, so its details are guesses from the name.
      const bibs = paths.filter((p) => /\.(bib|bibtex|ris|nbib|xml|json)$/i.test(p))
      paths = paths.filter((p) => !bibs.includes(p))
      const refs = bibs.flatMap((_, i) => [
        added(`imported${i}a`, { title: 'An imported reference', authors: [{ family: 'Sample', given: 'A.' }], year: 2024, journal: 'Imported Journal' }, opts?.collection),
        added(`imported${i}b`, { title: 'Another imported reference', authors: [{ family: 'Example', given: 'B.' }], year: 2025, journal: 'Imported Journal' }, opts?.collection)
      ])
      const r = [...refs, ...paths.map((p) => added(p.split('/').pop()!.replace(/\.\w+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, ''), { title: p.split('/').pop()!, unverified: true }, opts?.collection))]
      return { ok: true, keys: r.flatMap((x) => (x.ok ? x.keys : [])), duplicates: r.flatMap((x) => (x.ok ? x.duplicates : [])) }
    },
    addText: async (text, opts) => {
      const t = text.trim()
      if (!t) return { ok: false, error: 'Paste a DOI, arXiv ID, URL or BibTeX.' }
      const doi = t.match(/10\.\d{4,9}\/\S+/)?.[0]
      return added(`sample${Date.now() % 100000}`, { title: doi ? `Looked up ${doi}` : t.slice(0, 80), doi, authors: [{ family: 'Sample' }], year: 2026 }, opts?.collection)
    },
    removeItems: async (keys) => {
      remove(keys)
      fire({ type: 'removed', keys })
    },
    createCollection: async (name, parent, row) => {
      const c = { id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, parent, row }
      collections.push(c)
      fire({ type: 'collections' })
      return c
    },
    updateCollection: async (id, patch) => {
      const c = collections.find((x) => x.id === id)!
      Object.assign(c, patch)
      fire({ type: 'collections' })
      return c
    },
    deleteCollection: async (id) => {
      collections.splice(collections.findIndex((c) => c.id === id), 1)
      for (const i of items) i.collections = i.collections.filter((c) => c !== id)
      fire({ type: 'collections' })
    },
    readPdf: async (key) => {
      if (!find(key).pdf) return null
      for (const url of [`/sample/${key}.pdf`, '/sample/sample.pdf']) {
        const r = await fetch(url).catch(() => null)
        if (r?.ok && (r.headers.get('content-type') ?? '').includes('pdf')) return new Uint8Array(await r.arrayBuffer())
      }
      return null
    },
    getNotes: async (key) => notes.get(key) ?? '',
    setNotes: async (key, md) => void notes.set(key, md),
    getHighlights: async (key) => structuredClone(highlights.get(key) ?? []),
    setHighlights: async (key, hs) => void highlights.set(key, structuredClone(hs)),
    acceptProposal: async (keys) => {
      for (const k of keys) delete find(k).proposedBy
      fire({ type: 'changed', keys })
    },
    rejectProposal: async (keys) => {
      remove(keys)
      fire({ type: 'removed', keys })
    },
    exportBibtex: async (keys) => keys.map((k) => `@article{${k},\n  title = {${find(k).title}}\n}`).join('\n\n'),
    reveal: async () => undefined,
    // No dialog in the browser build: pretend the user picked one file.
    chooseFiles: async (kind) => [kind === 'bib' ? '/Users/you/Downloads/references.bib' : '/Users/you/Downloads/Sample paper.pdf'],
    pathForFile: (f) => `/Users/you/Downloads/${f.name}`,
    onEvent: (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    }
  }
}
