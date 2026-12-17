// The shelf sign: where a library's files live (a plain folder, a git repo with or without a
// remote, or a cloud-synced folder). Uses the git CLI through execFile (no shell) and never touches
// the network: ahead/behind are as of the user's last fetch. No Electron import.
import { execFile } from 'child_process'
import { homedir } from 'os'
import { join, resolve, sep } from 'path'
import type { ShelfSign } from '../../shared/types'

function git(cwd: string, args: string[]): Promise<string | null> {
  return new Promise((done) => {
    // GIT_OPTIONAL_LOCKS=0: a status check must not take locks that would get in the user's way.
    execFile('git', args, { cwd, timeout: 5000, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' }, maxBuffer: 4 << 20 }, (err, stdout) =>
      done(err ? null : stdout.toString())
    )
  })
}

/** Which sync service, if any, owns this folder (by where it is under the home folder). */
export function cloudOf(root: string, home = homedir()): ShelfSign['cloud'] | undefined {
  const p = resolve(root) + sep
  const under = (dir: string): boolean => p.startsWith(join(home, dir) + sep)
  const cs = join(home, 'Library', 'CloudStorage') + sep
  if (p.startsWith(cs)) {
    const name = p.slice(cs.length).split(sep)[0]
    if (/^Dropbox/i.test(name)) return 'Dropbox'
    if (/^OneDrive/i.test(name)) return 'OneDrive'
    if (/^GoogleDrive/i.test(name)) return 'Google Drive'
    if (/^iCloud/i.test(name)) return 'iCloud Drive'
  }
  if (under(join('Library', 'Mobile Documents'))) return 'iCloud Drive'
  if (under('Dropbox') || /^Dropbox \(/.test(p.slice(home.length + 1))) return 'Dropbox'
  const top = p.slice(home.length + 1).split(sep)[0]
  if (p.startsWith(home + sep) && /^OneDrive/i.test(top)) return 'OneDrive'
  if (p.startsWith(home + sep) && /^Google Drive/i.test(top)) return 'Google Drive'
  return undefined
}

export async function shelfSign(root: string, home = homedir()): Promise<ShelfSign> {
  const cloud = cloudOf(root, home)
  const inside = await git(root, ['rev-parse', '--is-inside-work-tree'])
  if (inside?.trim() !== 'true') return cloud ? { kind: 'cloud', cloud } : { kind: 'local' }
  const remotes = (await git(root, ['remote']))?.split('\n').map((r) => r.trim()).filter(Boolean) ?? []
  if (!remotes.length) return { kind: 'git-local', ...(cloud ? { cloud } : {}), ...(await dirty(root)) }
  // The upstream's remote if the branch has one, else origin, else the first.
  const upstream = (await git(root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']))?.trim()
  const name = (upstream && remotes.find((r) => upstream.startsWith(r + '/'))) || (remotes.includes('origin') ? 'origin' : remotes[0])
  const url = (await git(root, ['remote', 'get-url', name]))?.trim()
  const sign: ShelfSign = { kind: 'git-remote', ...(await dirty(root)), ...(url ? { remote: url } : {}), ...(cloud ? { cloud } : {}) }
  if (upstream) {
    // "<behind>\t<ahead>": left is the upstream, right is HEAD.
    const counts = (await git(root, ['rev-list', '--left-right', '--count', '@{u}...HEAD']))?.trim().split(/\s+/).map(Number)
    if (counts?.length === 2 && counts.every(Number.isFinite)) {
      sign.behind = counts[0]
      sign.ahead = counts[1]
    }
  }
  return sign
}

/** Uncommitted changes to this library's folder (not the whole repo it may sit in). */
async function dirty(root: string): Promise<{ dirty?: boolean }> {
  const out = await git(root, ['status', '--porcelain', '--untracked-files=normal', '--', '.'])
  return out?.trim() ? { dirty: true } : {}
}
