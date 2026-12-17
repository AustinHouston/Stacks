// File helpers: atomic writes (temp file + rename, so a crash or a sync tool never sees half a
// file) and hashing. No Electron import.
import { createHash, randomBytes } from 'crypto'
import { createReadStream } from 'fs'
import { copyFile, mkdir, readFile, rename, rm, stat, writeFile } from 'fs/promises'
import { basename, dirname, join } from 'path'

/** Temp files start with ".stacks-tmp-" so the watcher can ignore them. */
export const TMP_PREFIX = '.stacks-tmp-'
const tmpBeside = (p: string): string => join(dirname(p), `${TMP_PREFIX}${basename(p)}-${randomBytes(4).toString('hex')}`)

export async function writeAtomic(path: string, data: string | Uint8Array): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const tmp = tmpBeside(path)
  try {
    await writeFile(tmp, data)
    await rename(tmp, path)
  } catch (e) {
    await rm(tmp, { force: true })
    throw e
  }
}

export async function copyAtomic(from: string, to: string): Promise<void> {
  await mkdir(dirname(to), { recursive: true })
  const tmp = tmpBeside(to)
  try {
    await copyFile(from, tmp)
    await rename(tmp, to)
  } catch (e) {
    await rm(tmp, { force: true })
    throw e
  }
}

export async function readText(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}

export async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false
  )
}

export const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

/** SHA-256 of a file without holding it all in memory. */
export function sha256File(path: string): Promise<string> {
  return new Promise((done, fail) => {
    const h = createHash('sha256')
    createReadStream(path)
      .on('data', (d) => h.update(d))
      .on('error', fail)
      .on('end', () => done(h.digest('hex')))
  })
}
