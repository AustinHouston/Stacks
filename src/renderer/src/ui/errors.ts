// Turning system errors into plain causes for the status bar. Errors that cross IPC arrive as
// "Error invoking remote method 'stacks:addFiles': Error: ENOENT: no such file or directory, open '/x/y.pdf'",
// so this reads the code out of the message as well as from `code`.

const CAUSES: [RegExp, string][] = [
  [/\bENOENT\b|no such file/i, 'the file or folder isn’t there any more (it may have been moved, renamed or deleted)'],
  [/\bE(ACCES|PERM)\b|permission denied|operation not permitted/i, 'Stacks isn’t allowed to read or write there. Check the folder’s permissions, or give Stacks access in System Settings › Privacy & Security'],
  [/\bENOSPC\b|no space left/i, 'the disk is full. Free some space and try again'],
  [/\bEROFS\b|read-only file system/i, 'that disk is read-only'],
  [/\bEISDIR\b/i, 'that’s a folder, not a file'],
  [/\bEBUSY\b|resource busy/i, 'another app is using the file. Try again in a moment'],
  [/\bEMFILE\b|too many open files/i, 'too many files are open at once. Try adding fewer at a time'],
  [
    /\b(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH)\b|net::ERR_|Failed to fetch|fetch failed|network/i,
    'Stacks couldn’t reach the internet. Check your connection and try again'
  ]
]

/** A plain-language cause for an error, for "Couldn't add: <cause>." */
export function plainError(err: unknown): string {
  const raw = err instanceof Error ? `${(err as { code?: string }).code ?? ''} ${err.message}` : String(err ?? '')
  for (const [re, cause] of CAUSES) if (re.test(raw)) return cause
  // Unknown: keep the message, without Electron's IPC wrapper or a leading "Error:".
  const msg = (err instanceof Error ? err.message : String(err ?? '')).replace(/^Error invoking remote method '[^']*':\s*/, '').replace(/^(\w*Error):\s*/, '').replace(/[.\s]+$/, '')
  return msg || 'something went wrong'
}

/** "Couldn't save: the disk is full. Free some space and try again." */
export function couldnt(what: string, err: unknown): string {
  const cause = plainError(err)
  return `Couldn’t ${what}: ${cause}${/[.!?]$/.test(cause) ? '' : '.'}`
}
