#!/usr/bin/env node
// Make a real library folder holding the same sample items and collections as the browser mock
// (src/renderer/src/mock-api.ts), without PDFs, so the Electron app has something to show:
//   node scripts/make-sample-library.mjs <folder>
// The mock and the library writer are TypeScript, so they're bundled with esbuild on the fly.
import { build } from 'esbuild'
import { mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { dirname, join, resolve } from 'path'
import { fileURLToPath, pathToFileURL } from 'url'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const target = process.argv[2]
if (!target) {
  console.error('Usage: node scripts/make-sample-library.mjs <folder>')
  process.exit(1)
}

const entry = `
import { mockApi } from './src/renderer/src/mock-api'
import { writeSample } from './src/main/library/sample'
export default async (root: string) => writeSample(root, await mockApi().snapshot())
`
const out = await build({
  stdin: { contents: entry, resolveDir: repo, loader: 'ts', sourcefile: 'sample-entry.ts' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  write: false,
  external: ['pdfjs-dist', 'pdfjs-dist/*', 'electron'],
  logLevel: 'error'
})
const dir = await mkdtemp(join(tmpdir(), 'stacks-sample-'))
const file = join(dir, 'sample.mjs')
try {
  await writeFile(file, out.outputFiles[0].text)
  const { default: run } = await import(pathToFileURL(file).href)
  const root = resolve(target)
  const n = await run(root)
  console.log(`Wrote ${n} sample items to ${root}`)
} finally {
  await rm(dir, { recursive: true, force: true })
}
