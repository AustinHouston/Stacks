// Writes a snapshot (the browser mock's sample library) into a real library folder, for
// scripts/make-sample-library.mjs. PDFs are left out: the mock's hashes point at nothing.
import { join } from 'path'
import type { LibrarySnapshot } from '../../shared/types'
import { notesFile, serializeCollections, serializeItem } from './format'
import { exists, writeAtomic } from './fsutil'
import { initLibrary } from './store'

export async function writeSample(root: string, snap: LibrarySnapshot): Promise<number> {
  if (await exists(join(root, 'stacks.json'))) throw new Error(`${root} is already a library; choose an empty folder.`)
  await initLibrary(root, 'main', 'Sample library')
  await writeAtomic(join(root, 'collections.json'), serializeCollections(snap.collections))
  for (const it of snap.items) {
    const item = { ...it }
    delete item.pdf
    await writeAtomic(join(root, 'items', item.key, 'item.json'), serializeItem(item))
    await writeAtomic(join(root, 'items', item.key, 'notes.md'), notesFile(item, ''))
  }
  return snap.items.length
}
