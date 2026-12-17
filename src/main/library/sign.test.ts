import { execFileSync } from 'child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cloudOf, shelfSign } from './sign'

let dir: string
const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'init.defaultBranch=main', '-c', 'commit.gpgsign=false', ...args], { cwd }).toString()

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'stacks-sign-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('shelf signs', () => {
  it('local, then git-local, then git-remote with dirty/ahead/behind', async () => {
    const lib = join(dir, 'paper', 'library')
    await mkdir(lib, { recursive: true })
    await writeFile(join(lib, 'stacks.json'), '{}\n')
    expect(await shelfSign(lib, dir)).toEqual({ kind: 'local' })

    const repo = join(dir, 'paper')
    git(repo, 'init', '-q')
    expect(await shelfSign(lib, dir)).toEqual({ kind: 'git-local', dirty: true })
    git(repo, 'add', '-A')
    git(repo, 'commit', '-qm', 'one')
    expect(await shelfSign(lib, dir)).toEqual({ kind: 'git-local' })

    // A bare "remote" on disk: no network involved.
    const remote = join(dir, 'remote.git')
    git(dir, 'init', '-q', '--bare', remote)
    git(repo, 'remote', 'add', 'origin', remote)
    expect(await shelfSign(lib, dir)).toEqual({ kind: 'git-remote', remote })
    git(repo, 'push', '-q', '-u', 'origin', 'HEAD')
    expect(await shelfSign(lib, dir)).toEqual({ kind: 'git-remote', remote, ahead: 0, behind: 0 })
    await writeFile(join(lib, 'new.txt'), 'x')
    git(repo, 'add', '-A')
    git(repo, 'commit', '-qm', 'two')
    await writeFile(join(lib, 'dirty.txt'), 'y')
    expect(await shelfSign(lib, dir)).toEqual({ kind: 'git-remote', remote, ahead: 1, behind: 0, dirty: true })
    // Changes elsewhere in the repo don't make this library dirty.
    await rm(join(lib, 'dirty.txt'))
    await writeFile(join(repo, 'main.tex'), 'z')
    expect((await shelfSign(lib, dir)).dirty).toBeUndefined()
  }, 30_000) // many git commands; slow when the machine is busy

  it('recognizes cloud folders', () => {
    const home = '/Users/u'
    expect(cloudOf('/Users/u/Library/CloudStorage/Dropbox/Lib', home)).toBe('Dropbox')
    expect(cloudOf('/Users/u/Library/CloudStorage/OneDrive-ORNL/Lib', home)).toBe('OneDrive')
    expect(cloudOf('/Users/u/Library/CloudStorage/GoogleDrive-me@x.com/My Drive', home)).toBe('Google Drive')
    expect(cloudOf('/Users/u/Library/Mobile Documents/com~apple~CloudDocs/Lib', home)).toBe('iCloud Drive')
    expect(cloudOf('/Users/u/Dropbox/Lib', home)).toBe('Dropbox')
    expect(cloudOf('/Users/u/OneDrive - ORNL/Lib', home)).toBe('OneDrive')
    expect(cloudOf('/Users/u/Stacks', home)).toBeUndefined()
  })
})
