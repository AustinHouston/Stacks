// The one read-state control: a segmented radio group (Unread / Reading / Read).
// One tab stop (the checked segment); arrow keys move the choice, Home/End jump to the ends,
// Space/Enter or a click picks. The inspector and the shelf card use it.
import { ReadState } from '../../../shared/types'
import './read-state.css'

export const READ_STATES: ReadState[] = ['unread', 'reading', 'read']
const LABEL: Record<ReadState, string> = { unread: 'Unread', reading: 'Reading', read: 'Read' }

export interface ReadStateControl extends HTMLElement {
  /** Show a new value (from a snapshot) without calling onChange. */
  update(value: ReadState): void
  readonly value: ReadState
}

export interface ReadStateOptions {
  /** The group's accessible name. Default "Read state". */
  label?: string
  /** 'sm' for tight places such as the shelf card (22px high, 11px text). */
  size?: 'md' | 'sm'
}

/** readState('unread', (v) => api.updateItem(key, { read: v })) */
export function readState(value: ReadState, onChange: (value: ReadState) => void, opts: ReadStateOptions = {}): ReadStateControl {
  const el = document.createElement('div') as unknown as ReadStateControl
  el.className = `rs-seg${opts.size === 'sm' ? ' sm' : ''}`
  el.setAttribute('role', 'radiogroup')
  el.setAttribute('aria-label', opts.label ?? 'Read state')
  let current = value

  const radios = READ_STATES.map((s) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.setAttribute('role', 'radio')
    b.dataset.value = s
    b.textContent = LABEL[s]
    b.onclick = () => pick(s, false)
    el.append(b)
    return b
  })

  function show(v: ReadState): void {
    current = v
    for (const b of radios) {
      const on = b.dataset.value === v
      b.setAttribute('aria-checked', String(on))
      b.tabIndex = on ? 0 : -1
    }
  }

  function pick(v: ReadState, focus: boolean): void {
    if (focus) radios[READ_STATES.indexOf(v)].focus()
    if (v === current) return
    show(v)
    onChange(v)
  }

  el.addEventListener('keydown', (e) => {
    const i = READ_STATES.indexOf(current)
    let j = -1
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') j = (i + 1) % READ_STATES.length
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') j = (i - 1 + READ_STATES.length) % READ_STATES.length
    else if (e.key === 'Home') j = 0
    else if (e.key === 'End') j = READ_STATES.length - 1
    else return
    e.preventDefault()
    e.stopPropagation()
    pick(READ_STATES[j], true)
  })

  Object.defineProperty(el, 'value', { get: () => current })
  el.update = (v) => {
    if (v !== current) show(v)
  }
  show(value)
  return el
}
