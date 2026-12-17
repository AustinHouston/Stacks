// The reader's icons: drawn on a 16×16 grid with a 1.5 stroke, round caps, no fill, so they sit with
// the system font the way SF Symbols do in Preview.
const P: Record<string, string> = {
  sidebar: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><line x1="6" y1="3" x2="6" y2="13"/>',
  close: '<line x1="4" y1="4" x2="12" y2="12"/><line x1="12" y1="4" x2="4" y2="12"/>',
  minus: '<line x1="4" y1="8" x2="12" y2="8"/>',
  plus: '<line x1="4" y1="8" x2="12" y2="8"/><line x1="8" y1="4" x2="8" y2="12"/>',
  pen: '<path d="M10.5 2.5l3 3-7.5 7.5H3v-3z"/><line x1="9" y1="4" x2="12" y2="7"/>',
  page: '<rect x="3.5" y="2" width="9" height="12" rx="1"/><line x1="6" y1="5.5" x2="10" y2="5.5"/><line x1="6" y1="8" x2="10" y2="8"/>',
  invert: '<circle cx="8" cy="8" r="5.5"/><path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor" stroke="none"/>',
  highlight: '<path d="M5 11l-1.5 2.5h4L8 12"/><path d="M5 11l5.5-8.5 3 2L8 12z"/>',
  underline: '<path d="M5 3v4.5a3 3 0 0 0 6 0V3"/><line x1="3.5" y1="13.5" x2="12.5" y2="13.5"/>',
  strike: '<path d="M11 4.5C10.5 3.5 9.5 3 8 3 6.3 3 5 3.9 5 5.2c0 1 .6 1.7 2 2.1"/><path d="M5.2 11.3c.6 1 1.6 1.7 2.9 1.7 1.8 0 3-1 3-2.3 0-.6-.2-1.1-.6-1.5"/><line x1="3" y1="8" x2="13" y2="8"/>',
  note: '<path d="M3 3h10v7.5L10.5 13H3z"/><path d="M10.5 13v-2.5H13"/><line x1="5.5" y1="6" x2="10.5" y2="6"/><line x1="5.5" y1="8.5" x2="8.5" y2="8.5"/>',
  box: '<rect x="2.5" y="3.5" width="11" height="9" rx="1" stroke-dasharray="2 1.6"/>',
  search: '<circle cx="7" cy="7" r="4"/><line x1="10" y1="10" x2="13.5" y2="13.5"/>',
  chevronDown: '<polyline points="4.5 6.5 8 10 11.5 6.5"/>',
  chevronLeft: '<polyline points="10 3.5 5.5 8 10 12.5"/>',
  chevronUp: '<polyline points="4.5 9.5 8 6 11.5 9.5"/>',
  quote: '<path d="M4 9.5c0-2.5 1-4 3-4.5M4 9.5h2.5V12H4zM9 9.5c0-2.5 1-4 3-4.5M9 9.5h2.5V12H9z"/>',
  trash: '<path d="M3.5 4.5h9M6.5 4.5V3h3v1.5M5 4.5l.6 8.5h4.8l.6-8.5"/>',
  check: '<polyline points="3.5 8.5 6.5 11.5 12.5 4.5"/>',
  thumbs: '<rect x="4" y="1.5" width="8" height="5.5" rx="1"/><rect x="4" y="9" width="8" height="5.5" rx="1"/>',
  toc: '<line x1="3" y1="4" x2="13" y2="4"/><line x1="5.5" y1="8" x2="13" y2="8"/><line x1="5.5" y1="12" x2="13" y2="12"/>',
  open: '<path d="M9 3h4v4M13 3L7.5 8.5M11.5 9.5V13H3V4.5h3.5"/>'
}

export type IconName = keyof typeof P

export function icon(name: string, label?: string): string {
  const a = label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'
  return `<svg class="rd-icon" viewBox="0 0 16 16" ${a}>${P[name] ?? ''}</svg>`
}
