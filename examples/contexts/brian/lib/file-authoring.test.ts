import { afterEach, expect, test } from 'bun:test'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { constants, tmpdir } from 'node:os'
import { join } from 'node:path'
// Use the same personal import as pairing-backend, from the shared owned helpers.
import { isVerifiedPlatform, openRoots } from './file-authoring/rooted-read'

const nativeTest = isVerifiedPlatform() ? test : test.skip
const garbage: string[] = []
afterEach(() => {
  for (const directory of garbage.splice(0)) rmSync(directory, { recursive: true, force: true })
})

for (const code of ['EIO', 'EBADF', 'ENAMETOOLONG', 'EINTR', 'EAGAIN'] as const) {
  nativeTest(`personal file listing rejects native ${code} after a prefix and can retry`, () => {
    const directory = realpathSync(mkdtempSync(join(tmpdir(), 'brian-file-authoring-')))
    garbage.push(directory)
    writeFileSync(join(directory, 'file.txt'), 'owned')
    let calls = 0
    let fail = true
    const roots = openRoots({ work: directory }, { readDirectoryEntry(read) {
      // Three records include at least one real entry, so returning that
      // collected prefix as a successful listing would lose visible files.
      if (++calls === 4 && fail) return constants.errno[code]
      return read()
    } })
    try {
      expect(() => roots.list({ root: 'work', path: '' })).toThrow('Cannot enumerate directory')
      expect(calls).toBe(4)
      fail = false
      expect(roots.list({ root: 'work', path: '' })).toEqual({
        entries: [{ name: 'file.txt', kind: 'file' }], truncated: false, limit: 500,
      })
    } finally { roots.close() }
  })
}
