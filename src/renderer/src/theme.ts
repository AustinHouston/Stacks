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

/** The saved choice: a theme name, or 'System' to follow the system's light or dark setting. */
export const SYSTEM = 'System'
let choice = SYSTEM
// Looked up on first use, so importing this module works where matchMedia doesn't exist (Node tests).
let systemDark: MediaQueryList | null = null
function system(): MediaQueryList {
  if (!systemDark) {
    systemDark = matchMedia('(prefers-color-scheme: dark)')
    systemDark.addEventListener('change', () => {
      if (choice === SYSTEM) applyTheme(SYSTEM)
    })
  }
  return systemDark
}

export function themeChoice(): string {
  return choice
}

/** Apply a theme by name, or follow the system when the name is missing, unknown or 'System'. */
export function applyTheme(name?: string): void {
  const named = THEMES.find((t) => t.name === name)
  choice = named ? named.name : SYSTEM
  current = named ?? (system().matches ? THEMES.find((t) => t.dark)! : THEMES[0])
  const root = document.documentElement
  for (const [k, v] of Object.entries(current.colors)) root.style.setProperty(`--${k}`, v)
  root.dataset.theme = current.name.toLowerCase()
  root.style.colorScheme = current.dark ? 'dark' : 'light'
  localStorage.setItem('stacks.theme', choice)
  for (const cb of listeners) cb(current)
}

export function reducedMotion(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches
}
