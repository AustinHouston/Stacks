// A small in-app confirmation sheet for destructive actions. Uses <dialog>, so focus is trapped, Esc cancels and
// focus returns to whatever had it. Resolves true only when the user picks the action.
export interface ConfirmOptions {
  title: string
  body?: string
  /** The action button's label: say what it does ("Move to Trash"), never "OK". */
  action: string
  danger?: boolean
}

export function confirmAction(o: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const d = document.createElement('dialog')
    d.className = 'confirm-sheet'
    d.setAttribute('aria-labelledby', 'confirm-title')
    const h = document.createElement('h2')
    h.id = 'confirm-title'
    h.textContent = o.title
    d.append(h)
    if (o.body) {
      const p = document.createElement('p')
      p.textContent = o.body
      d.append(p)
    }
    const row = document.createElement('div')
    row.className = 'confirm-actions'
    const cancel = document.createElement('button')
    cancel.textContent = 'Cancel'
    const ok = document.createElement('button')
    ok.textContent = o.action
    ok.className = o.danger ? 'is-danger' : 'is-primary'
    row.append(cancel, ok)
    d.append(row)
    let result = false
    cancel.onclick = () => d.close()
    ok.onclick = () => {
      result = true
      d.close()
    }
    d.addEventListener('close', () => {
      d.remove()
      resolve(result)
    })
    document.body.append(d)
    d.showModal()
    ;(o.danger ? cancel : ok).focus()
  })
}
