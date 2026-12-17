// Quick add: "+ Add" in the toolbar, or ⌘K. One field for a DOI, arXiv ID, URL or pasted BibTeX, and buttons that open
// the system's file dialog for PDFs (⌘O) or a BibTeX file. While a collection is open in the table, adds go into it.
import { AppHost, Mountable } from '../contracts'
import { plainError } from '../ui/errors'
import { Store } from '../store'
import { h, icon, plural } from './dom'
import './quick-add.css'

/** The collection an add from the table goes to: the one the sidebar has open, in the table view. */
export function openCollection(store: Store): { id: string; name: string } | null {
  const s = store.source
  if (store.view !== 'table' || s.kind !== 'collection') return null
  const c = store.snap?.collections.find((x) => x.id === s.id)
  return c ? { id: c.id, name: c.name } : null
}

/** Open the system's file dialog for PDFs or reference files and add what's chosen (into the open collection). */
export async function chooseAndAdd(host: AppHost, kind: 'pdf' | 'bib'): Promise<void> {
  let paths: string[]
  try {
    paths = await host.api.chooseFiles(kind)
  } catch (err) {
    host.status(`Couldn't open the file dialog: ${plainError(err)}.`, { error: true })
    return
  }
  if (paths.length) await host.addFiles(paths, openCollection(host.store)?.id)
}

export const quickAdd: Mountable & { open(): void } = {
  open: () => undefined,
  mount(slot, host) {
    const { api, store } = host
    const btn = h('button.stk-qa-btn', { type: 'button', title: 'Add by DOI, arXiv ID, URL or BibTeX (⌘K)', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }, icon('plus'), h('span', null, 'Add'))
    const pop = h('div.stk-qa-pop', { role: 'dialog', 'aria-label': 'Add a paper', hidden: true })
    const input = h('textarea.stk-qa-input', { rows: 1, spellcheck: 'false', placeholder: 'DOI, arXiv ID, URL or BibTeX', 'aria-label': 'DOI, arXiv ID, URL or BibTeX' })
    const go = h('button.stk-qa-go', { type: 'button' }, 'Add')
    const result = h('div.stk-qa-result', { role: 'status', 'aria-live': 'polite' })
    const hint = h('div.stk-qa-hint')
    const setHint = (): void => {
      const c = openCollection(store)
      const where = c ? ` to “${c.name}”` : ''
      hint.textContent = /^\s*@/.test(input.value) ? `⌘Return to add the BibTeX${where} · Esc to close` : `Return to add${where} · Esc to close`
    }
    setHint()
    const pdfs = h('button.stk-qa-file', { type: 'button', title: 'Choose PDFs to add (⌘O)' }, 'Choose PDFs…')
    const bib = h('button.stk-qa-file', { type: 'button', title: 'Import a BibTeX, RIS, EndNote XML or CSL JSON file' }, 'Import BibTeX…')
    pdfs.onclick = () => (close(false), void chooseAndAdd(host, 'pdf'))
    bib.onclick = () => (close(false), void chooseAndAdd(host, 'bib'))
    pop.append(h('div.stk-qa-row', null, input, go), result, h('div.stk-qa-files', null, h('span', null, 'Or add files:'), pdfs, bib), hint)
    slot.append(btn)
    document.body.append(pop)
    let busy = false

    function place(): void {
      const r = btn.getBoundingClientRect()
      pop.style.top = `${r.bottom + 6}px`
      pop.style.right = `${Math.max(8, innerWidth - r.right)}px`
    }
    function open(): void {
      if (!pop.hidden) return input.focus(), input.select()
      place()
      pop.hidden = false
      btn.setAttribute('aria-expanded', 'true')
      result.replaceChildren()
      result.className = 'stk-qa-result'
      setHint()
      input.focus()
      input.select()
    }
    function close(refocus = true): void {
      if (pop.hidden) return
      pop.hidden = true
      btn.setAttribute('aria-expanded', 'false')
      if (refocus) btn.focus()
    }
    quickAdd.open = open

    function grow(): void {
      input.style.height = 'auto'
      input.style.height = `${Math.min(input.scrollHeight, 180)}px`
    }
    input.oninput = () => {
      grow()
      setHint()
    }

    async function submit(): Promise<void> {
      const text = input.value.trim()
      if (busy) return
      if (!text) {
        say('Paste a DOI, an arXiv ID, a URL or a BibTeX entry.', 'error')
        return
      }
      busy = true
      go.disabled = true
      say(/^@/.test(text) ? 'Reading BibTeX…' : 'Looking it up…', 'busy')
      const into = openCollection(store)
      try {
        const r = await api.addText(text, into ? { collection: into.id } : undefined)
        if (!r.ok) {
          say(r.error, 'error')
          host.status(r.error, { error: true })
          return
        }
        const parts: string[] = []
        if (r.keys.length) parts.push(`Added ${plural(r.keys.length, 'paper')} to ${into ? `“${into.name}”` : 'New arrivals'}`)
        if (r.duplicates.length) parts.push(`${plural(r.duplicates.length, 'paper')} already in the library${into ? `, now also in “${into.name}”` : ''}`)
        const msg = `${parts.join('; ')}.`
        host.status(msg)
        say(msg, 'ok')
        const keys = [...r.keys, ...r.duplicates]
        if (keys.length) {
          const show = h('button.stk-qa-show', { type: 'button' }, 'Show')
          show.onclick = () => {
            store.setView('table')
            store.setSource(into ? { kind: 'collection', id: into.id } : r.keys.length ? { kind: 'inbox' } : { kind: 'all' })
            // The new item may not be in the snapshot yet: select it once it is.
            if (keys.every((k) => store.item(k))) store.select(keys)
            else {
              const off = store.on('snapshot', () => {
                if (!keys.every((k) => store.item(k))) return
                off()
                store.select(keys)
              })
            }
            close(false)
          }
          result.append(' ', show)
        }
        input.value = ''
        grow()
        setHint()
      } catch (err) {
        say(`Couldn't add it: ${plainError(err)}.`, 'error')
      } finally {
        busy = false
        go.disabled = false
      }
    }
    function say(text: string, kind: 'ok' | 'error' | 'busy'): void {
      result.className = `stk-qa-result ${kind}`
      result.replaceChildren(h('span', null, text))
    }

    btn.onclick = () => (pop.hidden ? open() : close())
    go.onclick = submit
    input.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !(/^\s*@/.test(input.value) && !e.metaKey)) {
        e.preventDefault()
        submit()
      } else if (e.key === 'Enter' && e.metaKey) {
        e.preventDefault()
        submit()
      } else if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        close()
      }
    }
    pop.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    })
    addEventListener('mousedown', (e) => {
      if (!pop.hidden && !pop.contains(e.target as Node) && !btn.contains(e.target as Node)) close(false)
    })
    addEventListener('resize', () => !pop.hidden && place())
    addEventListener('keydown', (e) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return
      const k = e.key.toLowerCase()
      if (k === 'k') {
        e.preventDefault()
        open()
      } else if (k === 'o' && store.view !== 'reader') {
        e.preventDefault()
        close(false)
        void chooseAndAdd(host, 'pdf')
      }
    })
  }
}
