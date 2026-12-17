// Which library is open, remembering the last one and the main library between runs
// (stacks-settings.json in the app's user-data folder), and the project libraries the main one knows.
// No Electron import: paths and dependencies come from ipc.ts.
import { join, resolve } from 'path'
import type { LibrarySnapshot } from '../../shared/types'
import { serializeLibraryFile, parseLibraryFile } from './format'
import { exists, readText, writeAtomic } from './fsutil'
import { defaultName, initLibrary, Library, peekLibrary, type LibraryDeps } from './store'

interface Settings {
  last?: string // the library open when Stacks last closed
  main?: string // the main library
}

export interface SessionOptions {
  settingsPath: string
  home: string
  deps: LibraryDeps
  /** Watch the open library for outside edits (off in tests). */
  watch?: boolean
}

export class Session {
  lib: Library | null = null

  constructor(private o: SessionOptions) {}

  private async settings(): Promise<Settings> {
    try {
      return JSON.parse((await readText(this.o.settingsPath)) ?? '{}') as Settings
    } catch {
      return {}
    }
  }

  private async saveSettings(s: Settings): Promise<void> {
    await writeAtomic(this.o.settingsPath, JSON.stringify(s, null, 2) + '\n')
  }

  private isLibrary = (root: string | undefined): Promise<boolean> => (root ? exists(join(root, 'stacks.json')) : Promise.resolve(false))

  /** Open a library (creating stacks.json if the folder has none); no root = the last one, else ~/Stacks. */
  async open(root?: string): Promise<LibrarySnapshot> {
    const s = await this.settings()
    let target = root ? resolve(root) : undefined
    if (!target) {
      for (const r of [s.last, s.main]) if (await this.isLibrary(r)) (target ??= r)
      target ??= join(this.o.home, 'Stacks')
    }
    if (!(await this.isLibrary(target))) {
      if (root && !(await exists(target))) throw new Error(`The folder ${target} doesn’t exist.`)
      // The first library is the main one; any later new library is a project library.
      const hasMain = (await this.isLibrary(s.main)) && s.main !== target
      await initLibrary(target, hasMain ? 'project' : 'main')
    }
    if (this.lib?.root !== target) {
      await this.lib?.close()
      this.lib = null
      const lib = await Library.open(target, this.o.deps)
      for (const p of lib.problems) console.warn(`[stacks] ${target}: ${p}`)
      if (this.o.watch !== false) lib.watch()
      this.lib = lib
    } else await this.lib.load()
    const lib = this.lib
    s.last = target
    if (lib.file.kind === 'main') s.main = target
    else if (s.main && s.main !== target) await this.rememberProject(s.main, target)
    await this.saveSettings(s)
    return this.snapshot()
  }

  /** Add a project library to the main library's list (stacks.json `projects`). */
  private async rememberProject(mainRoot: string, project: string): Promise<void> {
    const marker = join(mainRoot, 'stacks.json')
    const text = await readText(marker)
    if (text === null) return
    const f = parseLibraryFile(text, defaultName(mainRoot))
    if (f.projects?.includes(project)) return
    f.projects = [...(f.projects ?? []), project]
    await writeAtomic(marker, serializeLibraryFile(f))
  }

  current(): Library {
    if (!this.lib) throw new Error('No library is open.')
    return this.lib
  }

  async snapshot(): Promise<LibrarySnapshot> {
    if (!this.lib) return this.open()
    const lib = this.lib
    const s = await this.settings()
    let projects: string[] = []
    if (lib.file.kind === 'main') projects = lib.file.projects ?? []
    else if (s.main) projects = parseLibraryFile((await readText(join(s.main, 'stacks.json')).catch(() => null)) ?? '', '').projects ?? []
    const infos = await Promise.all(projects.filter((p) => p !== lib.root).map((p) => peekLibrary(p).catch(() => null)))
    return {
      library: await lib.info(),
      items: structuredClone(lib.list()),
      collections: structuredClone(lib.collections),
      projects: infos.filter((x): x is NonNullable<typeof x> => x !== null)
    }
  }

  async close(): Promise<void> {
    await this.lib?.close()
    this.lib = null
  }
}
