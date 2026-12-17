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
  ['brown2020language', 'inproceedings', 'Language Models are Few-Shot Learners', 'Brown, Tom B.; Mann, Benjamin; Ryder, Nick; Subbiah, Melanie; Kaplan, Jared; Dhariwal, Prafulla; Neelakantan, Arvind; Shyam, Pranav; Sastry, Girish; Askell, Amanda', 2020, 'Advances in Neural Information Processing Systems', { arxiv: '2005.14165', collections: ['ml'], read: 'unread', inbox: true }],
  ['hochreiter1997long', 'article', 'Long Short-Term Memory', 'Hochreiter, Sepp; Schmidhuber, Jürgen', 1997, 'Neural Computation', { volume: '9', pages: '1735–1780', doi: '10.1162/neco.1997.9.8.1735', collections: ['ml', 'classics'], read: 'read' }],
  ['pennycook2011scanning', 'book', 'Scanning Transmission Electron Microscopy: Imaging and Analysis', 'Pennycook, Stephen J.; Nellist, Peter D.', 2011, 'Springer', { collections: ['stem', 'tpx4'], read: 'unread', inbox: true }],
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

export function mockApi(): StacksApi {
  const items = structuredClone(ITEMS)
  const collections = structuredClone(COLLECTIONS)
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
  const added = (key: string, partial: Partial<Item>, collection?: string): AddResult => {
    const have = items.find((i) => i.key === key)
    if (have) {
      if (collection && !have.collections.includes(collection)) have.collections.push(collection)
      fire({ type: 'duplicate', keys: [key] })
      return { ok: true, keys: [], duplicates: [key] }
    }
    const filed = collection && collections.some((c) => c.id === collection)
    items.push({ key, type: 'article', title: key, authors: [], tags: [], collections: filed ? [collection] : [], read: 'unread', added: new Date().toISOString(), inbox: !filed, ...partial })
    fire({ type: 'added', keys: [key] })
    return { ok: true, keys: [key], duplicates: [] }
  }
  return {
    openLibrary: async () => snap(),
    chooseLibrary: async () => snap(),
    snapshot: async () => snap(),
    updateItem: async (key, patch) => {
      Object.assign(find(key), patch)
      fire({ type: 'changed', keys: [key] })
      return structuredClone(find(key))
    },
    updateItems: async (keys, patch) => {
      for (const k of keys) Object.assign(find(k), patch)
      fire({ type: 'changed', keys })
    },
    addFiles: async (paths, opts) => {
      const r = paths.map((p) => added(p.split('/').pop()!.replace(/\.\w+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, ''), { title: p.split('/').pop()! }, opts?.collection))
      return { ok: true, keys: r.flatMap((x) => (x.ok ? x.keys : [])), duplicates: r.flatMap((x) => (x.ok ? x.duplicates : [])) }
    },
    addText: async (text, opts) => {
      const t = text.trim()
      if (!t) return { ok: false, error: 'Paste a DOI, arXiv ID, URL or BibTeX.' }
      const doi = t.match(/10\.\d{4,9}\/\S+/)?.[0]
      return added(`sample${Date.now() % 100000}`, { title: doi ? `Looked up ${doi}` : t.slice(0, 80), doi, authors: [{ family: 'Sample' }], year: 2026 }, opts?.collection)
    },
    removeItems: async (keys) => {
      for (const k of keys) items.splice(items.findIndex((i) => i.key === k), 1)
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
      for (const k of keys) items.splice(items.findIndex((i) => i.key === k), 1)
      fire({ type: 'removed', keys })
    },
    exportBibtex: async (keys) => keys.map((k) => `@article{${k},\n  title = {${find(k).title}}\n}`).join('\n\n'),
    reveal: async () => undefined,
    pathForFile: (f) => `/Users/you/Downloads/${f.name}`,
    onEvent: (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    }
  }
}
