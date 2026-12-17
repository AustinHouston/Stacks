// Small DOM helpers and the line icons the table window draws (1.5px strokes in currentColor).

type Attrs = Record<string, string | number | boolean | undefined | null>

/** h('div.row.on', { title: 'x' }, child, 'text') */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K | `${K}.${string}`, attrs?: Attrs | null, ...kids: (Node | string | null | undefined | false)[]): HTMLElementTagNameMap[K] {
  const [name, ...classes] = tag.split('.')
  const el = document.createElement(name) as HTMLElementTagNameMap[K]
  if (classes.length) el.className = classes.join(' ')
  if (attrs)
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue
      el.setAttribute(k, v === true ? '' : String(v))
    }
  for (const k of kids) if (k !== null && k !== undefined && k !== false) el.append(k)
  return el
}

const PATHS: Record<string, string> = {
  inbox: '<path d="M3 11.5 5 4.5h10l2 7"/><path d="M3 11.5v4h14v-4h-4.2l-.8 1.6H8l-.8-1.6H3Z"/>',
  books: '<rect x="3.5" y="3.5" width="3.2" height="13" rx=".6"/><rect x="7.7" y="3.5" width="3.2" height="13" rx=".6"/><path d="m12.4 4.6 3-.8 2.6 11.9-3 .8Z"/>',
  dot: '<circle cx="10" cy="10" r="3.5"/>',
  unread: '<circle cx="10" cy="10" r="3.2"/><circle cx="10" cy="10" r="6.5"/>',
  clock: '<circle cx="10" cy="10" r="6.5"/><path d="M10 6v4.2l2.8 1.7"/>',
  folder: '<path d="M3 5.5a1 1 0 0 1 1-1h3.6l1.6 1.8H16a1 1 0 0 1 1 1v7.7a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z"/>',
  star: '<path d="m10 3.4 2 4.2 4.5.6-3.3 3.1.8 4.5L10 13.6l-4 2.2.8-4.5L3.5 8.2l4.5-.6Z"/>',
  nopdf: '<path d="M5.5 3.5h6l3 3v10h-9Z"/><path d="M11.5 3.5v3h3"/><path d="m3.5 17 13-13"/>',
  alert: '<path d="M10 3.5 17 16H3Z"/><path d="M10 8.5v3.5"/><circle cx="10" cy="14" r=".4"/>',
  agent: '<rect x="4" y="6" width="12" height="9" rx="2"/><path d="M10 3.5V6"/><circle cx="7.6" cy="10.3" r=".6"/><circle cx="12.4" cy="10.3" r=".6"/><path d="M8 13h4"/>',
  tag: '<path d="M3.5 4.5v5l7 7 6-6-7-7h-5a1 1 0 0 0-1 1Z"/><circle cx="7" cy="7.5" r="1"/>',
  local: '<rect x="4" y="4" width="12" height="12" rx="1.5"/><rect x="7" y="7" width="6" height="6" rx=".5"/>',
  git: '<circle cx="6" cy="5" r="1.6"/><circle cx="6" cy="15" r="1.6"/><circle cx="14" cy="8" r="1.6"/><path d="M6 6.6v6.8"/><path d="M14 9.6c0 3-8 2.2-8 3.8"/>',
  cloud: '<path d="M6 15.5a3.5 3.5 0 0 1-.4-7 4.5 4.5 0 0 1 8.7.9 3 3 0 0 1 .2 6.1Z"/>',
  plus: '<path d="M10 4.5v11M4.5 10h11"/>',
  x: '<path d="m5.5 5.5 9 9m0-9-9 9"/>',
  caret: '<path d="m7.5 5.5 4.5 4.5-4.5 4.5"/>',
  sortUp: '<path d="m6 12 4-4 4 4"/>',
  sortDown: '<path d="m6 8 4 4 4-4"/>',
  pdf: '<path d="M5.5 3.5h6l3 3v10h-9Z"/><path d="M11.5 3.5v3h3"/>',
  copy: '<rect x="7" y="7" width="9" height="9" rx="1.5"/><path d="M13 7V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h2"/>',
  external: '<path d="M11 4.5h4.5V9"/><path d="m15.5 4.5-7 7"/><path d="M13 12v3.5H4.5V7H8"/>',
  search: '<circle cx="8.5" cy="8.5" r="5"/><path d="m12.5 12.5 4.5 4.5"/>',
  highlight: '<path d="m12 4 4 4-7 7H5v-4Z"/><path d="M4 17h12"/>',
  trash: '<path d="M4 6h12"/><path d="M8 6V4.5h4V6"/><path d="M5.5 6 6.3 16h7.4l.8-10"/><path d="M8.5 9v4.5M11.5 9v4.5"/>'
}

export function icon(name: keyof typeof PATHS | string, cls = ''): SVGSVGElement {
  const t = document.createElement('template')
  t.innerHTML = `<svg class="ico ${cls}" viewBox="0 0 20 20" aria-hidden="true" focusable="false">${PATHS[name] ?? ''}</svg>`
  return t.content.firstElementChild as SVGSVGElement
}

/** Run fn after `ms` of quiet; .flush() runs a pending call now. */
export function debounce<A extends unknown[]>(fn: (...a: A) => void, ms: number): ((...a: A) => void) & { flush(): void; cancel(): void; pending(): boolean } {
  let t = 0
  let last: A | null = null
  const d = (...a: A): void => {
    last = a
    clearTimeout(t)
    t = window.setTimeout(() => {
      const x = last
      last = null
      if (x) fn(...x)
    }, ms)
  }
  d.flush = () => {
    clearTimeout(t)
    const x = last
    last = null
    if (x) fn(...x)
  }
  d.cancel = () => {
    clearTimeout(t)
    last = null
  }
  d.pending = () => last !== null
  return d
}

export const fmtDate = (iso?: string): string => {
  if (!iso) return ''
  const d = new Date(iso)
  return isNaN(+d) ? '' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

export const fmtSize = (bytes?: number): string => {
  if (!bytes) return ''
  if (bytes < 1e6) return `${Math.max(1, Math.round(bytes / 1e3))} KB`
  return `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`
}

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const ta = h('textarea', { style: 'position:fixed;left:-9999px;top:0' })
    ta.value = text
    document.body.append(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  }
}

/** The drag type for table rows dragged onto the sidebar. */
export const DRAG_TYPE = 'application/x-stacks-keys'
