import { describe, expect, it } from 'vitest'
import { plainError } from './errors'

describe('plainError', () => {
  it('names the cause of common system errors, even through the IPC wrapper', () => {
    const ipc = (m: string): Error => new Error(`Error invoking remote method 'stacks:addFiles': Error: ${m}`)
    expect(plainError(ipc("ENOENT: no such file or directory, open '/x/a.pdf'"))).toMatch(/isn’t there any more/)
    expect(plainError(ipc("EACCES: permission denied, open '/x/a.pdf'"))).toMatch(/isn’t allowed/)
    expect(plainError(ipc('EPERM: operation not permitted'))).toMatch(/isn’t allowed/)
    expect(plainError(ipc('ENOSPC: no space left on device, write'))).toMatch(/disk is full/)
    expect(plainError(new TypeError('Failed to fetch'))).toMatch(/couldn’t reach the internet/)
    expect(plainError(Object.assign(new Error('getaddrinfo'), { code: 'ENOTFOUND' }))).toMatch(/internet/)
  })
  it('keeps other messages, without the wrapper or a trailing period', () => {
    expect(plainError(new Error("Error invoking remote method 'stacks:x': Error: The library is locked."))).toBe('The library is locked')
    expect(plainError('odd')).toBe('odd')
  })
})
