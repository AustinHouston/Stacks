// Shelf preferences, chosen in the status bar's appearance popover and kept in localStorage: how family names
// are lettered on the spines, and whether the library's light follows the clock.

export type SpineStyle = 'up' | 'stacked'
export type LibraryLight = 'clock' | 'day' | 'night'
/** The light in the library: day, a warm dusk (evening and early morning), or night with the lamps lit. */
export type Phase = 'day' | 'dusk' | 'night'

const SPINES = 'stacks.shelf.spines'
const LIGHT = 'stacks.shelf.light'
const listeners = new Set<() => void>()

const read = (k: string): string | null => (typeof localStorage === 'undefined' ? null : localStorage.getItem(k))

/** 'up': the name runs up the spine (the default). 'stacked': upright capitals, one under another. */
export function spineStyle(): SpineStyle {
  return read(SPINES) === 'stacked' ? 'stacked' : 'up'
}

export function libraryLight(): LibraryLight {
  const v = read(LIGHT)
  return v === 'day' || v === 'night' ? v : 'clock'
}

export function setSpineStyle(v: SpineStyle): void {
  localStorage.setItem(SPINES, v)
  for (const cb of listeners) cb()
}

export function setLibraryLight(v: LibraryLight): void {
  localStorage.setItem(LIGHT, v)
  for (const cb of listeners) cb()
}

export function onShelfPrefs(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

/** The time of day by the local clock: night from 20:00 to 06:00, dusk from 17:30 and until 07:30, day between. */
export function phaseAt(d: Date): Phase {
  const m = d.getHours() * 60 + d.getMinutes()
  if (m >= 20 * 60 || m < 6 * 60) return 'night'
  if (m >= 17 * 60 + 30 || m < 7 * 60 + 30) return 'dusk'
  return 'day'
}

/** The library's light now: the clock's, unless the person fixed it to day or night. */
export function libraryPhase(now = new Date()): Phase {
  const l = libraryLight()
  return l === 'clock' ? phaseAt(now) : l
}
