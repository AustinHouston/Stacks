#!/usr/bin/env node
// End-to-end check of the real Electron app: `npm run e2e` (add --keep to leave the temp folder for a look).
//
// Builds the app with the page's DEV hooks (window.__shelf, window.__stacksStore) into a temp folder, starts
// it with its own user-data folder and a fresh library there, and drives the page over the DevTools protocol
// with real clicks, drags and file drops. After each step it checks the library folder on disk.
// Offline by design: references come from BibTeX, PDFs are made here (no DOI), and Chromium's host resolver
// is pointed at nothing, so lookups fail fast and the run never touches the network.
//
//   1. the library opens; the table counts every paper; the Shelves hall has a stack per collection
//   2. dragging a book in a room writes the new `order` to collections.json
//   3. dropping PDFs (on a room shelf, a stack end, the cart) copies them into files/, writes item.json and
//      files them where they were dropped
//   4. dragging a book off the cart onto a stack, and in the triage room onto a crate, files it
//   5. double-clicking a book opens the reader; Esc comes back
//   7. quitting in the middle of an add finishes the add; after a relaunch the order, the view and the
//      library are as they were
// The page must log no errors or uncaught exceptions throughout.
import { spawn } from 'child_process'
import { createHash } from 'crypto'
import { existsSync, readdirSync, readFileSync } from 'fs'
import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises'
import { createRequire } from 'module'
import { createServer } from 'net'
import { tmpdir } from 'os'
import { dirname, join, resolve } from 'path'
import { fileURLToPath } from 'url'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const keep = process.argv.includes('--keep')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---------- Reporting ----------
let failed = 0
let passed = 0
const pageErrors = []
function check(name, ok, detail = '') {
  if (ok) passed++
  else failed++
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `\n        ${String(detail).replace(/\n/g, '\n        ')}` : ''}`)
  return ok
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const step = (t) => console.log(`\n${t}`)

// ---------- Processes ----------
const running = new Set()
function freePort() {
  return new Promise((res, rej) => {
    const s = createServer()
    s.once('error', rej)
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => res(port))
    })
  })
}

/** Start Electron in its own process group, so stopping it stops its helpers too. */
async function launch(appDir, userData, log) {
  const electron = createRequire(import.meta.url)('electron') // the binary's path
  const cdp = await freePort()
  const inspect = await freePort()
  const args = [`--remote-debugging-port=${cdp}`, `--inspect=${inspect}`, '--host-resolver-rules=MAP * ~NOTFOUND', appDir]
  const child = spawn(electron, args, { detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, STACKS_E2E_USERDATA: userData } })
  child.stdout.on('data', (d) => log.push(String(d)))
  child.stderr.on('data', (d) => log.push(String(d)))
  const exited = new Promise((r) => child.once('exit', (code, sig) => r({ code, sig })))
  const proc = { child, cdp, inspect, exited, done: false }
  exited.then(() => ((proc.done = true), running.delete(proc)))
  running.add(proc)
  return proc
}

async function stop(proc) {
  if (proc.done) return
  try {
    process.kill(-proc.child.pid, 'SIGTERM')
  } catch {}
  if (await Promise.race([proc.exited.then(() => true), sleep(5000).then(() => false)])) return
  try {
    process.kill(-proc.child.pid, 'SIGKILL')
  } catch {}
  await Promise.race([proc.exited, sleep(2000)])
}

function stopAllNow() {
  for (const p of running)
    try {
      process.kill(-p.child.pid, 'SIGKILL')
    } catch {}
}
process.on('exit', stopAllNow)
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'])
  process.on(sig, () => {
    stopAllNow()
    process.exit(130)
  })

// ---------- The DevTools protocol ----------
async function wsSession(url, onEvent) {
  const ws = new WebSocket(url)
  await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = () => j(new Error(`can't connect to ${url}`)))))
  let id = 0
  const waits = new Map()
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data)
    if (msg.id && waits.has(msg.id)) {
      const w = waits.get(msg.id)
      waits.delete(msg.id)
      msg.error ? w.rej(new Error(`${w.method}: ${JSON.stringify(msg.error)}`)) : w.res(msg.result)
    } else if (msg.method) onEvent?.(msg)
  }
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const i = ++id
      waits.set(i, { res, rej, method })
      ws.send(JSON.stringify({ id: i, method, params }))
    })
  return { send, close: () => ws.close() }
}

async function waitJson(url, pick, ms = 20000) {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    try {
      const found = pick(await (await fetch(url)).json())
      if (found) return found
    } catch {}
    await sleep(150)
  }
  throw new Error(`timed out waiting for ${url}`)
}

/** The page: evaluate, real mouse and drag input, waiting. */
async function connectPage(proc) {
  const target = await waitJson(`http://127.0.0.1:${proc.cdp}/json`, (ts) => ts.find((t) => t.type === 'page' && /index\.html/.test(t.url)))
  const s = await wsSession(target.webSocketDebuggerUrl, (msg) => {
    if (msg.method === 'Runtime.exceptionThrown') pageErrors.push(`exception: ${msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text}`)
    else if (msg.method === 'Runtime.consoleAPICalled' && (msg.params.type === 'error' || msg.params.type === 'assert'))
      pageErrors.push(`console.${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description).join(' ')}`)
    else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') pageErrors.push(`log: ${msg.params.entry.text} ${msg.params.entry.url ?? ''}`)
  })
  await s.send('Runtime.enable')
  await s.send('Log.enable')
  const evaluate = async (expression) => {
    const r = await s.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })
    if (r.exceptionDetails) throw new Error(`in the page: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}\n  ${expression.slice(0, 200)}`)
    return r.result.value
  }
  const waitFor = async (expression, ms = 15000) => {
    const t0 = Date.now()
    let v
    while (Date.now() - t0 < ms) {
      v = await evaluate(expression).catch(() => undefined)
      if (v) return v
      await sleep(100)
    }
    return v
  }
  const mouse = (type, x, y, extra = {}) => s.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', ...extra })
  const io = {
    async click([x, y], clickCount = 1) {
      await mouse('mouseMoved', x, y)
      await mouse('mousePressed', x, y, { clickCount, buttons: 1 })
      await mouse('mouseReleased', x, y, { clickCount, buttons: 0 })
    },
    async dblclick(p) {
      await io.click(p, 1)
      await io.click(p, 2)
    },
    async drag([x0, y0], [x1, y1], steps = 16) {
      await mouse('mouseMoved', x0, y0)
      await mouse('mousePressed', x0, y0, { clickCount: 1, buttons: 1 })
      for (let i = 1; i <= steps; i++) {
        await mouse('mouseMoved', x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, { buttons: 1 })
        await sleep(16)
      }
      await mouse('mouseReleased', x1, y1, { clickCount: 1, buttons: 0 })
    },
    /** Files dragged in from the Finder: the page gets real File objects with paths. */
    async drop([x, y], files) {
      const data = { items: [], files, dragOperationsMask: 1 }
      await s.send('Input.dispatchDragEvent', { type: 'dragEnter', x, y, data })
      await s.send('Input.dispatchDragEvent', { type: 'dragOver', x, y, data })
      await sleep(80)
      await s.send('Input.dispatchDragEvent', { type: 'drop', x, y, data })
    },
    async key(key, keyCode) {
      await s.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: keyCode })
      await s.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: keyCode })
    }
  }
  // Art pixels -> client coordinates, through the shelf's own transform.
  await evaluate(`window.__e2e = {
    frames: () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))),
    at(x, y) { const sh = __shelf, r = sh.cv.getBoundingClientRect(); return [r.left + (x * sh.dev - Math.round(sh.scroller.scrollLeft * sh.dpr)) / sh.dpr, r.top + (y * sh.dev + sh.oy) / sh.dpr] },
    mid(b) { return this.at(b.x + b.w / 2, b.y + b.h / 2) },
    // A stack end's middle, once the hall is laid out with it (just after a launch the first layout has no library yet).
    async stack(name) {
      for (let i = 0; i < 100; i++) {
        const L = __shelf.L, s = L?.kind === 'hall' && !__shelf.layoutDirty && L.stacks.find(s => s.spec.name === name)
        if (s) return this.mid(s.card ?? s)
        await new Promise(r => setTimeout(r, 100))
      }
      throw new Error('no stack end for ' + name + ' in the hall')
    },
    status: () => document.getElementById('status').textContent
  }; true`)
  return { evaluate, waitFor, io, close: s.close }
}

/** Quit through Electron's own app.quit(), as Cmd+Q does, using the main process's inspector. */
async function quitApp(proc) {
  const t = await waitJson(`http://127.0.0.1:${proc.inspect}/json/list`, (ts) => ts[0])
  const s = await wsSession(t.webSocketDebuggerUrl)
  await s.send('Runtime.evaluate', { expression: `process.mainModule.require('electron').app.quit()` }).catch(() => undefined)
  s.close()
  return Promise.race([proc.exited.then(() => true), sleep(20000).then(() => false)])
}

// ---------- Fixtures ----------
/** A one-page PDF with its own title and author in Info and on the page, and no DOI. */
function makePdf(title, author) {
  const esc = (t) => t.replace(/[\\()]/g, (c) => '\\' + c)
  const text = `BT /F1 18 Tf 72 720 Td (${esc(title)}) Tj 0 -28 Td /F1 12 Tf (${esc(author)}) Tj ET`
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Title (${esc(title)}) /Author (${esc(author)}) >>`
  ]
  let out = '%PDF-1.4\n'
  const offs = []
  objs.forEach((o, i) => {
    offs.push(out.length)
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}

const NAMES = ['Krivanek', 'Rose', 'Haider', 'Brown', 'Egerton', 'Batson', 'Dellby', 'Lovejoy', 'Zach', 'Scherzer']
const bib = (prefix, n, y0) =>
  Array.from({ length: n }, (_, i) => `@article{${prefix}${i},\n  title = {${prefix} paper ${i} on aberration correction},\n  author = {${NAMES[i % 10]}, Ondrej and Smith, Jane},\n  journal = {Ultramicroscopy}, year = {${y0 + i * 3}}, volume = {${i + 1}}, pages = {1--10}\n}`).join('\n\n')

// ---------- The run ----------
const tmp = await mkdtemp(join(tmpdir(), 'stacks-e2e-'))
const appDir = join(tmp, 'app')
const userData = join(tmp, 'userdata')
const lib = join(tmp, 'library')
const pdfDir = join(tmp, 'pdfs')
const log = []
let proc = null
let page = null

const disk = {
  item: (k) => JSON.parse(readFileSync(join(lib, 'items', k, 'item.json'), 'utf8')),
  itemText: (k) => readFileSync(join(lib, 'items', k, 'item.json'), 'utf8'),
  collection: (id) => JSON.parse(readFileSync(join(lib, 'collections.json'), 'utf8')).find((c) => c.id === id),
  keys: () => readdirSync(join(lib, 'items')).filter((n) => !n.startsWith('.'))
}

async function main() {
  console.log(`Stacks e2e in ${tmp}`)
  step('Build (with the page’s DEV hooks)')
  const t0 = Date.now()
  const { build } = await import('electron-vite')
  await build({ root: repo, build: { outDir: join(appDir, 'out'), emptyOutDir: false }, define: { 'import.meta.env.DEV': 'true' }, logLevel: 'warn' })
  console.log(`  built in ${((Date.now() - t0) / 1000).toFixed(1)} s`)

  // A wrapper entry gives the app its own user-data folder, so the user's real settings are never touched.
  await writeFile(join(appDir, 'package.json'), JSON.stringify({ name: 'stacks-e2e', productName: 'Stacks E2E', version: '0.0.0', main: 'wrapper.js' }))
  await writeFile(
    join(appDir, 'wrapper.js'),
    `const { app } = require('electron')\napp.setPath('userData', process.env.STACKS_E2E_USERDATA)\nrequire(require('path').join(__dirname, 'out/main/index.js'))\n`
  )
  // A fresh library, already the "last" one, so the app opens it and never looks at ~/Stacks.
  for (const d of [join(lib, 'items'), join(lib, 'files'), userData, pdfDir]) await mkdir(d, { recursive: true })
  await writeFile(join(lib, 'stacks.json'), JSON.stringify({ stacks: 1, name: 'E2E', kind: 'main' }, null, 2) + '\n')
  await writeFile(join(lib, 'collections.json'), '[]\n')
  await writeFile(join(userData, 'stacks-settings.json'), JSON.stringify({ last: lib, main: lib }, null, 2) + '\n')
  const pdfs = ['Room drop', 'Stack drop one', 'Stack drop two', 'Cart drop'].map((t, i) => ({ path: join(pdfDir, `e2e-${i + 1}.pdf`), bytes: makePdf(`A plain test paper about ${t.toLowerCase()} in electron optics`, `Tess Tester`) }))
  for (const p of pdfs) await writeFile(p.path, p.bytes)

  proc = await launch(appDir, userData, log)
  page = await connectPage(proc)
  const { evaluate, waitFor, io } = page

  // Seed through the real API: three collections and their papers, and three new arrivals.
  await waitFor(`!!window.__stacksStore?.snap`)
  const seeded = await evaluate(`(async () => {
    const s = window.stacks
    const a = await s.createCollection('Optics', undefined, 'Reading')
    const b = await s.createCollection('Detectors', undefined, 'Reading')
    const c = await s.createCollection('Methods', undefined, 'Reading')
    const r = [await s.addText(${JSON.stringify(bib('opt', 9, 1960))}, { collection: a.id }), await s.addText(${JSON.stringify(bib('det', 4, 1990))}, { collection: b.id }),
      await s.addText(${JSON.stringify(bib('met', 3, 2000))}, { collection: c.id }), await s.addText(${JSON.stringify(bib('new', 3, 2010))})]
    __stacksStore.setSnapshot(await s.snapshot())
    __shelf.setRaccoon(false) // it wanders, and a click on it isn't a click on the shelf
    return { ids: [a.id, b.id, c.id], added: r.map(x => x.ok ? x.keys.length : x.error) }
  })()`)
  const [OPT, DET, MET] = seeded.ids
  const TOTAL = 19

  step('1. The library opens')
  check('seeded through IPC', same(seeded.added, [9, 4, 3, 3]), JSON.stringify(seeded.added))
  check('the table counts every paper', (await waitFor(`document.getElementById('count').textContent === '${TOTAL} papers'`)) === true, await evaluate(`document.getElementById('count').textContent`))
  await evaluate(`document.getElementById('view-btn-shelves').click(), __e2e.frames()`)
  const hall = await waitFor(`__shelf.L?.kind === 'hall' && { stacks: __shelf.L.stacks.map(s => s.spec.name + ':' + s.spec.count), cart: __shelf.L.cart.count }`)
  check('the Shelves hall has a stack per collection and the cart', same(hall, { stacks: ['Optics:9', 'Detectors:4', 'Methods:3'], cart: 3 }), JSON.stringify(hall))

  step('2. Reordering a book in a room')
  await io.click(await evaluate(`__e2e.stack('Optics')`))
  const room = await waitFor(`__shelf.L?.kind === 'room' && __shelf.L.spec.id === '${OPT}' && __shelf.L.books.map(b => b.item.key)`)
  check('clicking a stack end opens its room', Array.isArray(room) && room.length === 9, JSON.stringify(room))
  const mv = await evaluate(`(() => { const B = __shelf.L.books; const i = B.findIndex((b, i) => i >= 2 && B[i + 1] && B[i + 1].plank === b.plank);
    return { i, from: __e2e.mid(B[0]), to: __e2e.at((B[i].x + B[i].w + B[i + 1].x) / 2, B[i].y + B[i].h / 2) } })()`)
  await io.drag(mv.from, mv.to)
  const expected = [...room.slice(1, mv.i + 1), room[0], ...room.slice(mv.i + 1)]
  await waitFor(`JSON.stringify(__shelf.L.books.map(b => b.item.key)) === ${JSON.stringify(JSON.stringify(expected))}`)
  await sleep(300)
  check('the room shows the new order', same(await evaluate(`__shelf.L.books.map(b => b.item.key)`), expected))
  check('collections.json has the new order', same(disk.collection(OPT).order, expected), JSON.stringify(disk.collection(OPT)))

  step('3. Dropping PDFs')
  const sha = (b) => createHash('sha256').update(b).digest('hex')
  const stored = (b) => {
    const h = sha(b)
    const f = join(lib, 'files', h.slice(0, 2), `${h}.pdf`)
    return existsSync(f) && readFileSync(f).equals(b)
  }
  const added = async (before) => {
    const s = await waitFor(`/Added|already|Couldn|isn/.test(__e2e.status()) && __e2e.status()`, 30000)
    const keys = await evaluate(`__stacksStore.selection`)
    await evaluate(`document.getElementById('status').textContent = ''`)
    return { status: s, keys: keys.filter((k) => !before.includes(k)) }
  }
  // (a) on the room's shelf, between its 2nd and 3rd books
  let before = disk.keys()
  await waitFor(`__shelf.L?.kind === 'room' && !__shelf.layoutDirty && __shelf.L.books.length >= 3`)
  await evaluate(`__e2e.frames()`)
  const spot = await evaluate(`(() => { const B = __shelf.L.books; return __e2e.at((B[1].x + B[1].w + B[2].x) / 2, B[1].y + B[1].h / 2) })()`)
  await io.drop(spot, [pdfs[0].path])
  let r = await added(before)
  check('a PDF dropped on a room shelf is added', /Added 1 paper to “Optics”/.test(r.status) && r.keys.length === 1, r.status)
  const k1 = r.keys[0]
  if (k1) {
    const it = disk.item(k1)
    check('  its PDF is copied into files/<h0h1>/<sha256>.pdf', stored(pdfs[0].bytes) && it.pdf?.hash === sha(pdfs[0].bytes), JSON.stringify(it.pdf))
    check('  item.json has its details from the PDF, marked unverified', /plain test paper about room drop/i.test(it.title) && it.unverified === true, JSON.stringify(it))
    check('  it is filed in the room’s collection (and waits on the cart to be checked)', same(it.collections, [OPT]) && it.inbox === true, JSON.stringify(it))
    check('  it goes where it was dropped in the order', disk.collection(OPT).order?.[2] === k1, JSON.stringify(disk.collection(OPT).order))
  }
  // (b) on a stack end in the hall
  await io.key('Escape', 27)
  await waitFor(`__shelf.L?.kind === 'hall'`)
  before = disk.keys()
  await io.drop(await evaluate(`__e2e.stack('Detectors')`), [pdfs[1].path, pdfs[2].path])
  r = await added(before)
  check('two PDFs dropped on a stack end are added to it', /Added 2 papers to “Detectors”/.test(r.status) && r.keys.length === 2, r.status)
  check('  both are stored and filed there', r.keys.length === 2 && stored(pdfs[1].bytes) && stored(pdfs[2].bytes) && r.keys.every((k) => disk.item(k).collections.includes(DET)))
  // (c) on the cart: New arrivals
  before = disk.keys()
  await io.drop(await evaluate(`__e2e.mid(__shelf.L.cart.body)`), [pdfs[3].path])
  r = await added(before)
  const k4 = r.keys[0]
  check('a PDF dropped on the cart lands in New arrivals', /Added 1 paper to New arrivals/.test(r.status) && !!k4 && disk.item(k4).inbox === true && disk.item(k4).collections.length === 0, r.status)

  step('4. Filing')
  await waitFor(`__shelf.L?.kind === 'hall' && !__shelf.layoutDirty && __shelf.L.cart.books.some(b => b.item.key === 'new0')`)
  await evaluate(`__e2e.frames()`)
  await io.drag(await evaluate(`__e2e.mid(__shelf.L.cart.books.find(b => b.item.key === 'new0'))`), await evaluate(`__e2e.stack('Optics')`), 24)
  await waitFor(`/Filed/.test(__e2e.status())`)
  await sleep(300)
  let it = disk.item('new0')
  check('a book dragged off the cart onto a stack is filed there', same(it.collections, [OPT]) && !('inbox' in it), disk.itemText('new0'))
  check('  and put at the end of that collection’s order', disk.collection(OPT).order?.at(-1) === 'new0', JSON.stringify(disk.collection(OPT).order))
  await io.click(await evaluate(`__e2e.mid(__shelf.L.cart.body)`))
  const tri = await waitFor(`__shelf.L?.kind === 'triage' && __shelf.L.books.map(b => b.item.key)`)
  check('clicking the cart opens the triage room', Array.isArray(tri) && tri.includes('new1'), JSON.stringify(tri))
  await evaluate(`document.getElementById('status').textContent = ''`)
  await io.drag(await evaluate(`__e2e.mid(__shelf.L.books.find(b => b.item.key === 'new1'))`), await evaluate(`__e2e.mid(__shelf.L.crates.find(c => c.spec.id === '${MET}'))`), 24)
  await waitFor(`/Filed/.test(__e2e.status())`)
  await sleep(300)
  it = disk.item('new1')
  check('a book dragged onto a crate is filed there and leaves the cart', same(it.collections, [MET]) && !('inbox' in it), disk.itemText('new1'))
  check('  and leaves the triage table', (await evaluate(`__shelf.L.books.some(b => b.item.key === 'new1')`)) === false)

  step('5. The reader')
  await io.key('Escape', 27)
  await waitFor(`__shelf.L?.kind === 'hall'`)
  await io.click(await evaluate(`__e2e.stack('Optics')`))
  await waitFor(`__shelf.L?.kind === 'room'`)
  await io.dblclick(await evaluate(`__e2e.mid(__shelf.L.books.find(b => b.item.key === '${k1}'))`))
  const rd = await waitFor(`__stacksStore.view === 'reader' && document.querySelectorAll('#view-reader canvas').length > 0 && __stacksStore.readerKey`)
  check('double-clicking a book opens it in the reader', rd === k1, String(rd))
  await sleep(1200) // let it save where reading stopped
  await io.key('Escape', 27)
  const back = await waitFor(`__stacksStore.view === 'shelves' && __shelf.L?.kind === 'room' && __shelf.L.spec.id`)
  check('Esc goes back to the same room', back === OPT, String(back))
  it = disk.item(k1)
  check('  item.json records that it was opened', it.opened === true && !!it.lastOpened, disk.itemText(k1))

  step('7. Quitting and relaunching')
  const orderBefore = disk.collection(OPT).order
  // Quit in the middle of a 200-paper add: the add should finish before the app goes.
  await evaluate(`(window.stacks.addText(${JSON.stringify(bib('quit', 200, 1900))}), true)`)
  await sleep(50)
  page.close()
  page = null
  check('the app quits with app.quit()', await quitApp(proc), 'still running 20 s after app.quit()')
  check('  an add under way when quitting was finished', disk.keys().filter((k) => /^quit\d+$/.test(k)).length === 200, `${disk.keys().filter((k) => /^quit\d+$/.test(k)).length} of 200 written`)
  await stop(proc)
  proc = await launch(appDir, userData, log)
  page = await connectPage(proc)
  const again = await page.waitFor(`__stacksStore?.snap && __shelf.L && { view: __stacksStore.view, scene: __shelf.L.kind, items: __stacksStore.snap.items.length, order: __stacksStore.snap.collections.find(c => c.id === '${OPT}').order }`)
  check('after a relaunch the Shelves view is still showing', again?.view === 'shelves', JSON.stringify(again?.view))
  check('  the scene starts in the hall (scene memory is per session)', again?.scene === 'hall', JSON.stringify(again?.scene))
  check('  every item is there', again?.items === TOTAL + 4 + 200, String(again?.items))
  check('  the hand order is kept', same(again?.order, orderBefore) && same(disk.collection(OPT).order, orderBefore), JSON.stringify(again?.order))
  await page.io.click(await page.evaluate(`__e2e.stack('Optics')`))
  const roomAgain = await page.waitFor(`__shelf.L?.kind === 'room' && __shelf.L.books.map(b => b.item.key)`)
  check('  the room shows its books in that order', same(roomAgain, orderBefore), JSON.stringify(roomAgain))

  step('Page errors')
  check('no errors or uncaught exceptions in the page', pageErrors.length === 0, pageErrors.join('\n'))
}

let crashed = null
try {
  await main()
} catch (e) {
  crashed = e
}
try {
  page?.close()
  if (proc) await stop(proc)
} finally {
  stopAllNow()
}
if (crashed) {
  failed++
  console.log(`\n  FAIL  the run stopped: ${crashed.stack ?? crashed}`)
  if (pageErrors.length) console.log(`  page errors:\n    ${pageErrors.join('\n    ')}`)
}
if (failed) console.log(`\nApp log (last lines):\n${log.join('').split('\n').filter((l) => l && !/^(Debugger|For help|DevTools listening|Waiting for the debugger)/.test(l)).slice(-15).join('\n')}`)
if (keep) console.log(`\nKept ${tmp}`)
else await rm(tmp, { recursive: true, force: true })
console.log(`\n${failed ? 'FAILED' : 'PASSED'}: ${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
