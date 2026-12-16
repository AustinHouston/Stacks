// Themes, in OpenTex's format (src/renderer/src/themes/*.json in OpenTex), applied as CSS variables:
// --bg --panel --panelAlt --border --text --muted --accent --accentText --selection --error --warning --pdfBg
import light from './themes/light.json'
import dark from './themes/dark.json'
import sepia from './themes/sepia.json'
import paper from './themes/paper.json'

export interface Theme {
  name: string
  dark: boolean
  colors: Record<string, string>
}

export const THEMES: Theme[] = [light, paper, sepia, dark] as Theme[]

let current: Theme = THEMES[0]
const listeners = new Set<(t: Theme) => void>()

export function theme(): Theme {
  return current
}

export function onTheme(cb: (t: Theme) => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

export function applyTheme(name?: string): void {
  const prefersDark = matchMedia('(prefers-color-scheme: dark)').matches
  current = THEMES.find((t) => t.name === name) ?? (prefersDark ? THEMES.find((t) => t.dark)! : THEMES[0])
  const root = document.documentElement
  for (const [k, v] of Object.entries(current.colors)) root.style.setProperty(`--${k}`, v)
  root.dataset.theme = current.name.toLowerCase()
  root.style.colorScheme = current.dark ? 'dark' : 'light'
  localStorage.setItem('stacks.theme', current.name)
  for (const cb of listeners) cb(current)
}

export function reducedMotion(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches
}
