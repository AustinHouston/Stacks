// The "Keyboard shortcuts" sheet: "?" anywhere you aren't typing, or the "?" button in the status bar.
// Keep it in step with the handlers: table/grid.ts, table/quick-add.ts, main.ts, shelf/index.ts, reader/reader.ts, reader/peek.ts.

type Row = [keys: string, what: string]

const SECTIONS: [title: string, rows: Row[]][] = [
  [
    'Anywhere',
    [
      ['⌘K', 'Add by DOI, arXiv ID, URL or BibTeX'],
      ['⌘O', 'Add PDFs'],
      ['⌘F', 'Search the library (in the reader: find in the PDF)'],
      ['⌘1  ⌘2', 'Table or Shelves'],
      ['⌥⌘S', 'Show or hide the sidebar (table)'],
      ['⌥⌘I', 'Show or hide details (table)'],
      ['Space', 'Quick look at the selected paper’s PDF'],
      ['?', 'This list']
    ]
  ],
  [
    'Table',
    [
      ['↑  ↓', 'Previous or next paper'],
      ['⇧↑  ⇧↓', 'Extend the selection'],
      ['⌘↑  ⌘↓', 'First or last paper'],
      ['⌘A', 'Select all'],
      ['Return', 'Open in the reader'],
      ['S', 'Star or unstar'],
      ['R', 'Mark read or unread'],
      ['⌘C', 'Copy \\cite{…}'],
      ['⇧⌘C', 'Copy BibTeX'],
      ['⌘⌫', 'Move to Trash'],
      ['Esc', 'Clear the selection'],
      ['⇧F10', 'Menu for the selection']
    ]
  ],
  [
    'Shelves',
    [
      ['← → ↑ ↓', 'Move between stacks or books'],
      ['Home  End', 'First or last stack or book'],
      ['Return', 'Go into a stack, or show the book’s card (Return again opens it)'],
      ['⌥←  ⌥→', 'Move the book along its shelf (room)'],
      ['F', 'File the book in a collection (cart and triage)'],
      ['Esc', 'Close the card, or go back to the hall']
    ]
  ],
  [
    'Reader',
    [
      ['←  →', 'Previous or next page (page fitted)'],
      ['⌘+  ⌘−', 'Zoom in or out'],
      ['⌘0', 'Fit width'],
      ['⌘F', 'Find in the PDF'],
      ['⌘G  ⇧⌘G', 'Next or previous match'],
      ['⇧⌘A', 'Markup tools'],
      ['⌥⌘1', 'Show or hide the sidebar'],
      ['⌥⌘2  ⌥⌘3  ⌥⌘4', 'Thumbnails, contents or highlights'],
      ['⌘C', 'Copy the selected text, cleaned'],
      ['⌘Z', 'Undo the last highlight change'],
      ['⌫', 'Delete the open highlight'],
      ['Esc', 'Step back; the last Esc returns to the library']
    ]
  ],
  [
    'Quick look',
    [
      ['Space  Esc', 'Close'],
      ['Return', 'Open in the reader']
    ]
  ]
]

let dialog: HTMLDialogElement | null = null

function build(): HTMLDialogElement {
  const d = document.createElement('dialog')
  d.className = 'shortcuts-sheet'
  d.setAttribute('aria-labelledby', 'shortcuts-title')
  const head = document.createElement('div')
  head.className = 'shortcuts-head'
  const h = document.createElement('h2')
  h.id = 'shortcuts-title'
  h.textContent = 'Keyboard shortcuts'
  const close = document.createElement('button')
  close.className = 'shortcuts-close'
  close.type = 'button'
  close.textContent = 'Done'
  close.onclick = () => d.close()
  head.append(h, close)
  const body = document.createElement('div')
  body.className = 'shortcuts-body'
  for (const [title, rows] of SECTIONS) {
    const sec = document.createElement('section')
    const h3 = document.createElement('h3')
    h3.textContent = title
    const dl = document.createElement('dl')
    for (const [keys, what] of rows) {
      const dt = document.createElement('dt')
      for (const k of keys.split(/\s{2,}/)) {
        const kbd = document.createElement('kbd')
        kbd.textContent = k
        dt.append(kbd)
      }
      const dd = document.createElement('dd')
      dd.textContent = what
      dl.append(dt, dd)
    }
    sec.append(h3, dl)
    body.append(sec)
  }
  d.append(head, body)
  // A click on the backdrop (outside the sheet's box) closes it.
  d.addEventListener('click', (e) => {
    const r = d.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close()
  })
  document.body.append(d)
  return d
}

export function showShortcuts(): void {
  dialog ??= build()
  if (dialog.open) return dialog.close()
  dialog.showModal()
  dialog.querySelector<HTMLButtonElement>('.shortcuts-close')?.focus()
}
