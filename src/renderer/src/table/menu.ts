// A small context menu: panel background, hairline, menu shadow. Arrow keys, Enter, Escape.
import { h } from './dom'

/** `shortcut` is shown at the right as a reminder (e.g. '⌘C'); the key itself is handled by whoever owns it. */
export type MenuItem = { label: string; run: () => void; danger?: boolean; disabled?: boolean; shortcut?: string } | 'sep' | { heading: string }

let open: { el: HTMLElement; close: () => void } | null = null

export function closeMenu(): void {
  open?.close()
}

export function showMenu(x: number, y: number, items: MenuItem[], returnFocus?: HTMLElement | null): void {
  closeMenu()
  const el = h('div.stk-menu', { role: 'menu' })
  const buttons: HTMLButtonElement[] = []
  for (const it of items) {
    if (it === 'sep') el.append(h('div.stk-menu-sep', { role: 'separator' }))
    else if ('heading' in it) el.append(h('div.stk-menu-head', null, it.heading))
    else {
      const b = h('button.stk-menu-item', { role: 'menuitem', type: 'button', disabled: it.disabled }, it.label)
      if (it.shortcut) b.append(h('span.stk-menu-key', null, it.shortcut))
      if (it.danger) b.classList.add('danger')
      b.onclick = () => {
        close()
        it.run()
      }
      buttons.push(b)
      el.append(b)
    }
  }
  document.body.append(el)
  const r = el.getBoundingClientRect()
  el.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`
  el.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 4))}px`

  const onDown = (e: MouseEvent): void => {
    if (!el.contains(e.target as Node)) close()
  }
  const onKey = (e: KeyboardEvent): void => {
    const live = buttons.filter((b) => !b.disabled)
    const i = live.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      live[(i + 1) % live.length]?.focus()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      live[(i - 1 + live.length) % live.length]?.focus()
    }
  }
  function close(): void {
    el.remove()
    removeEventListener('mousedown', onDown, true)
    removeEventListener('keydown', onKey, true)
    removeEventListener('blur', close)
    if (open?.el === el) open = null
    returnFocus?.focus()
  }
  addEventListener('mousedown', onDown, true)
  addEventListener('keydown', onKey, true)
  addEventListener('blur', close)
  open = { el, close }
  buttons.find((b) => !b.disabled)?.focus()
}
