// The theme picker: a status-bar button that opens a popover of theme swatches, each a miniature of the app
// (toolbar, sidebar, list with a selected row) drawn in that theme's own colours, plus "Match system".
// Picking applies at once; arrow keys move through the swatches; Esc or a click outside closes it.
// Below the swatches, two choices for the Shelves view: how names are lettered on spines, and its light.
import { libraryLight, LibraryLight, setLibraryLight, setSpineStyle, spineStyle, SpineStyle } from '../shelf/prefs'
import { applyTheme, onTheme, SYSTEM, Theme, THEMES, theme, themeChoice } from '../theme'

const isSystemDark = (): boolean => matchMedia('(prefers-color-scheme: dark)').matches

/** A miniature window in one theme's colours. */
function mini(t: Theme): SVGSVGElement {
  const c = t.colors
  const NS = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(NS, 'svg')
  svg.setAttribute('viewBox', '0 0 96 60')
  svg.setAttribute('aria-hidden', 'true')
  const r = (x: number, y: number, w: number, h: number, fill: string, rx = 0): void => {
    const e = document.createElementNS(NS, 'rect')
    for (const [k, v] of Object.entries({ x, y, width: w, height: h, fill, rx })) e.setAttribute(k, String(v))
    svg.append(e)
  }
  r(0, 0, 96, 60, c.bg)
  r(0, 0, 96, 9, c.panel) // toolbar
  r(36, 3, 24, 3, c.bg, 1.5) // search field
  r(0, 9, 26, 51, c.panel) // sidebar
  r(26, 9, 0.6, 51, c.border)
  r(0, 9, 96, 0.6, c.border)
  for (let i = 0; i < 5; i++) {
    r(4, 14 + i * 7, 3, 3, i === 1 ? c.accent : c.muted, 0.6) // sidebar icons
    r(9, 14.5 + i * 7, 12 - (i % 3) * 2, 2, i === 1 ? c.text : c.muted, 1)
  }
  r(3, 20, 20, 5, c.selection, 1.2)
  r(4, 21, 3, 3, c.accent, 0.6)
  r(9, 21.5, 10, 2, c.text, 1)
  for (let i = 0; i < 6; i++) {
    const y = 13 + i * 7.5
    if (i === 2) r(27, y - 2, 69, 7, c.selection)
    else if (i % 2) r(27, y - 2, 69, 7, c.activeLine ?? c.bg)
    r(30, y, 2.4, 2.4, i % 3 === 0 ? c.accent : c.muted, 1.2) // read dot
    r(36, y + 0.2, 30 - (i % 3) * 5, 2, c.text, 1) // title
    r(72, y + 0.2, 14, 2, c.muted, 1) // authors
  }
  return svg
}

/** "Match system": light on the left, dark on the right, split on the diagonal. */
function splitMini(): HTMLElement {
  const wrap = document.createElement('span')
  wrap.className = 'tp-split'
  const light = THEMES.find((t) => !t.dark)!
  const dark = THEMES.find((t) => t.dark)!
  const a = mini(light)
  const b = mini(dark)
  b.classList.add('tp-split-dark')
  wrap.append(a, b)
  return wrap
}

/** A row of mutually exclusive choices (a radio group drawn as a segmented control). */
function segmented<T extends string>(label: string, options: { value: T; name: string; title?: string }[], get: () => T, set: (v: T) => void): HTMLElement {
  const row = document.createElement('div')
  row.className = 'tp-row'
  const lab = document.createElement('span')
  lab.className = 'tp-row-label'
  lab.textContent = label
  const id = `tp-${label.toLowerCase().replace(/\W+/g, '-')}`
  lab.id = id
  const seg = document.createElement('div')
  seg.className = 'tp-seg'
  seg.setAttribute('role', 'radiogroup')
  seg.setAttribute('aria-labelledby', id)
  const btns = options.map((o) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.setAttribute('role', 'radio')
    b.textContent = o.name
    if (o.title) b.title = o.title
    b.onclick = () => (set(o.value), sync())
    return b
  })
  const sync = (): void =>
    btns.forEach((b, i) => {
      const on = options[i].value === get()
      b.setAttribute('aria-checked', String(on))
      b.tabIndex = on ? 0 : -1
    })
  seg.addEventListener('keydown', (e) => {
    const i = btns.indexOf(document.activeElement as HTMLButtonElement)
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (i < 0 || !step) return
    e.preventDefault()
    const to = (i + step + btns.length) % btns.length
    btns[to].focus()
    btns[to].click()
  })
  seg.append(...btns)
  sync()
  row.append(lab, seg)
  return row
}

export function mountThemePicker(btn: HTMLButtonElement): void {
  btn.setAttribute('aria-haspopup', 'dialog')
  btn.setAttribute('aria-expanded', 'false')
  const dot = document.createElement('span')
  dot.className = 'tp-dot'
  const label = document.createElement('span')
  btn.replaceChildren(dot, label)

  function refreshButton(): void {
    const t = theme()
    const sys = themeChoice() === SYSTEM
    label.textContent = sys ? `Match system · ${t.name}` : t.name
    dot.style.background = `linear-gradient(135deg, ${t.colors.bg} 50%, ${t.colors.accent} 50%)`
    dot.style.borderColor = t.colors.border
    btn.title = 'Theme'
    btn.setAttribute('aria-label', `Theme: ${label.textContent}`)
  }
  refreshButton()
  onTheme(refreshButton)

  let pop: HTMLElement | null = null

  function close(focusBack = true): void {
    if (!pop) return
    pop.remove()
    pop = null
    btn.setAttribute('aria-expanded', 'false')
    document.removeEventListener('pointerdown', outside, true)
    if (focusBack) btn.focus()
  }
  function outside(e: PointerEvent): void {
    if (pop && !pop.contains(e.target as Node) && !btn.contains(e.target as Node)) close(false)
  }

  function open(): void {
    pop = document.createElement('div')
    pop.className = 'tp-pop'
    pop.setAttribute('role', 'dialog')
    pop.setAttribute('aria-label', 'Theme')
    const head = document.createElement('div')
    head.className = 'tp-head'
    head.textContent = 'Theme'
    const group = document.createElement('div')
    group.className = 'tp-grid'
    group.setAttribute('role', 'radiogroup')
    group.setAttribute('aria-label', 'Theme')

    const choices: { value: string; name: string; note?: () => string; art: () => Element }[] = [
      { value: SYSTEM, name: 'Match system', note: () => (isSystemDark() ? 'Dark now' : 'Light now'), art: splitMini },
      ...THEMES.map((t) => ({ value: t.name, name: t.name, art: () => mini(t) }))
    ]
    const radios: HTMLButtonElement[] = []
    const sync = (): void => {
      for (const r of radios) {
        const on = r.dataset.value === themeChoice()
        r.setAttribute('aria-checked', String(on))
        r.tabIndex = on ? 0 : -1
      }
    }
    const pick = (value: string): void => {
      localStorage.setItem('stacks.themePicked', '1')
      applyTheme(value)
      sync()
    }
    for (const ch of choices) {
      const r = document.createElement('button')
      r.type = 'button'
      r.className = 'tp-opt'
      r.setAttribute('role', 'radio')
      r.dataset.value = ch.value
      const art = document.createElement('span')
      art.className = 'tp-art'
      art.append(ch.art())
      const name = document.createElement('span')
      name.className = 'tp-name'
      name.textContent = ch.name
      r.append(art, name)
      if (ch.note) {
        const note = document.createElement('span')
        note.className = 'tp-note'
        note.textContent = ch.note()
        r.append(note)
      }
      r.onclick = () => pick(ch.value)
      radios.push(r)
      group.append(r)
    }
    group.addEventListener('keydown', (e) => {
      const i = radios.indexOf(document.activeElement as HTMLButtonElement)
      if (i < 0) return
      const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
      const to = e.key === 'Home' ? 0 : e.key === 'End' ? radios.length - 1 : step ? (i + step + radios.length) % radios.length : -1
      if (to < 0) return
      e.preventDefault()
      radios[to].focus()
      pick(radios[to].dataset.value!)
    })
    pop.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        close()
      }
    })
    const shelves = document.createElement('div')
    shelves.className = 'tp-head tp-sub'
    shelves.textContent = 'Shelves'
    const spines = segmented<SpineStyle>(
      'Names on spines',
      [
        { value: 'up', name: 'Up the spine' },
        { value: 'stacked', name: 'Stacked letters', title: 'Upright capitals, one under another' }
      ],
      spineStyle,
      setSpineStyle
    )
    const light = segmented<LibraryLight>(
      'Light',
      [
        { value: 'clock', name: 'Time of day', title: 'Day, dusk and night by your clock' },
        { value: 'day', name: 'Day' },
        { value: 'night', name: 'Night' }
      ],
      libraryLight,
      setLibraryLight
    )
    pop.append(head, group, shelves, spines, light)
    document.body.append(pop)
    sync()
    // Sit above the status bar, right-aligned with the button but kept inside the window.
    const b = btn.getBoundingClientRect()
    const w = pop.offsetWidth
    pop.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, b.right - w))}px`
    pop.style.bottom = `${window.innerHeight - b.top + 6}px`
    btn.setAttribute('aria-expanded', 'true')
    document.addEventListener('pointerdown', outside, true)
    ;(radios.find((r) => r.tabIndex === 0) ?? radios[0]).focus()
  }

  btn.onclick = () => (pop ? close() : open())
}
