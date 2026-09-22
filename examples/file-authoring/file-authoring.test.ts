import { spawnSync } from 'node:child_process'
import { toArrayBuffer } from 'bun:ffi'
import { afterEach, expect, test } from 'bun:test'
import { mkdtempSync, realpathSync, mkdirSync, writeFileSync, renameSync, symlinkSync, rmSync, statSync, utimesSync, appendFileSync, readdirSync } from 'node:fs'
import { tmpdir, constants as systemConstants } from 'node:os'
import { join } from 'node:path'
import { openRoots } from './rooted-read'
import { readReference, selectExcerpt } from './file-reference'
import { openExcerptStore } from './excerpt-store'
import { isVerifiedPlatform, loadPlatformLibrary, VERIFIED_PLATFORMS } from './rooted-read'
const supported = isVerifiedPlatform()
const nativeTest = supported ? test : test.skip
const garbage: string[] = []
const fixture = () => { const dir = realpathSync(mkdtempSync(join(tmpdir(), 'file-authoring-'))); garbage.push(dir); return dir }
afterEach(() => { for (const dir of garbage.splice(0)) rmSync(dir, { recursive: true, force: true }) })
const sourceFile = (content: string | Buffer = 'abc') => { const dir = fixture(); writeFileSync(join(dir, 'a.txt'), content); return dir }
const openFds = () => readdirSync('/dev/fd').length
// A whole-process descriptor count is not this owner's ledger: it also falls
// when the runtime finalizes an unrelated handle part-way through a test, which
// failed this file in roughly 1 run in 25 here. A leaked descriptor is a rise
// in that count, and only a rise, so that is what these tests assert.
const expectNoLeakedFds = (before: number) => expect(openFds()).toBeLessThanOrEqual(before)
const storeModule = new URL('./excerpt-store.ts', import.meta.url).href
const storeScript = (body: string) => `import { openExcerptStore } from ${JSON.stringify(storeModule)}; ${body}`
const ref = { root: 'work', path: 'a.txt' }
const range = { start: { line: 1, column: 0 }, end: { line: 1, column: 3 } }
nativeTest('bounded exact bytes, BOM, CRLF, UTF16, content revisions', () => {
  const dir = sourceFile('\uFEFFa😀\r\nb\n')
  const roots = openRoots({ work: dir })
  try {
    const first = readReference(roots, ref)
    expect(first.text).toBe('\uFEFFa😀\r\nb\n')
    expect(selectExcerpt(first, { start: { line: 1, column: 1 }, end: { line: 2, column: 1 } }).toString()).toBe('a😀\r\nb')
    expect(() => selectExcerpt(first, { start: { line: 1, column: 3 }, end: { line: 2, column: 1 } })).toThrow('surrogate')
    const timestamp = statSync(join(dir, 'a.txt')); writeFileSync(join(dir, 'a.txt'), '\uFEFFz😀\r\nb\n'); utimesSync(join(dir, 'a.txt'), timestamp.atime, timestamp.mtime)
    expect(readReference(roots, ref).revision).not.toBe(first.revision)
    writeFileSync(join(dir, 'a.txt'), Buffer.from([0xc0, 0xaf])); expect(() => readReference(roots, ref)).toThrow()
    writeFileSync(join(dir, 'a.txt'), Buffer.alloc(1024 * 1024 + 1)); expect(() => readReference(roots, ref)).toThrow('limit')
  } finally { roots.close() }
})
nativeTest('traversal, symlink, nonregular and ancestor replacement refusal', () => {
  const dir = fixture(); const outside = fixture(); writeFileSync(join(outside, 'secret'), 'secret'); mkdirSync(join(dir, 'sub')); writeFileSync(join(dir, 'sub/a'), 'safe'); symlinkSync(outside, join(dir, 'link')); symlinkSync(join(outside, 'secret'), join(dir, 'leaf'))
  const roots = openRoots({ work: dir })
  try {
    for (const path of ['../secret', '/secret', 'sub/../sub/a', 'link/secret', 'leaf', 'sub', 'a\0.txt']) expect(() => roots.read({ root: 'work', path })).toThrow()
    expect(() => roots.read({ root: 'missing', path: 'a' })).toThrow()
    expect(() => roots.read({ root: 'work', path: 'sub/a' }, () => { renameSync(join(dir, 'sub'), join(dir, 'old')); mkdirSync(join(dir, 'sub')); writeFileSync(join(dir, 'sub/a'), 'evil') })).toThrow('changed')
  } finally { roots.close() }
  expect(() => roots.read(ref)).toThrow('closed')
})
nativeTest('growth and same-size mutation during read are refused', () => {
  const dir = sourceFile(); const roots = openRoots({ work: dir })
  try {
    expect(() => roots.read(ref, () => appendFileSync(join(dir, 'a.txt'), 'd'))).toThrow('changed')
    expect(() => roots.read(ref, () => { const s = statSync(join(dir, 'a.txt')); writeFileSync(join(dir, 'a.txt'), 'zzzz'); utimesSync(join(dir, 'a.txt'), s.atime, s.mtime) })).toThrow('changed')
  } finally { roots.close() }
})
nativeTest('range validation and excerpt limits', () => {
  const dir = sourceFile('x'.repeat(40000) + '\n' + 'x\n'.repeat(501)); const roots = openRoots({ work: dir })
  try {
    const source = readReference(roots, ref)
    for (const selection of [ { start: { line: 0, column: 0 }, end: { line: 1, column: 0 } }, { start: { line: 1, column: -1 }, end: { line: 1, column: 0 } }, { start: { line: 2, column: 1 }, end: { line: 1, column: 0 } }, { start: { line: 1, column: 0.5 }, end: { line: 1, column: 1 } }, { start: { line: 2, column: 0 }, end: { line: 2, column: 2 } } ]) expect(() => selectExcerpt(source, selection)).toThrow()
    expect(() => selectExcerpt(source, { start: { line: 1, column: 0 }, end: { line: 1, column: 40000 } })).toThrow('limit')
    expect(() => selectExcerpt(source, { start: { line: 2, column: 0 }, end: { line: 503, column: 0 } })).toThrow('limit')
  } finally { roots.close() }
})
nativeTest('exclusive store owner, stale refusal, caps, immutable readback and reopen', () => {
  const dir = sourceFile(); const storage = fixture(); const roots = openRoots({ work: dir }); const source = readReference(roots, ref)
  let store = openExcerptStore(storage, { maxEntries: 1, maxBytes: 32768 })
  try {
    expect(() => openExcerptStore(storage)).toThrow('owner')
    expect(() => store.freeze(roots, ref, 'wrong', range)).toThrow('revision')
    const pin = store.freeze(roots, ref, source.revision, range)
    expect(() => store.freeze(roots, ref, source.revision, range)).toThrow('capacity')
    writeFileSync(join(dir, 'a.txt'), 'new'); expect(store.read(pin.id).text).toBe('abc')
    expect(() => store.freeze(roots, ref, source.revision, range)).toThrow('revision')
    store.close(); store = openExcerptStore(storage, { maxEntries: 1, maxBytes: 32768 }); expect(store.read(pin.id)).toEqual(pin)
    expect(() => store.read('../a')).toThrow()
  } finally { store.close(); roots.close() }
})

nativeTest('persisted byte capacity rejects atomically and stored corruption is refused', () => {
  const dir = sourceFile(); const storage = fixture(); const roots = openRoots({ work: dir }); const source = readReference(roots, ref)
  let store = openExcerptStore(storage, { maxEntries: 2, maxBytes: 1 })
  try {
    expect(() => store.freeze(roots, ref, source.revision, range)).toThrow('capacity')
    expect(readdirSync(storage)).toEqual(['.owner'])
    store.close(); store = openExcerptStore(storage)
    const value = store.freeze(roots, ref, source.revision, range)
    writeFileSync(join(storage, value.id + '.json'), JSON.stringify({ ...value, text: 'corrupted' }))
    expect(() => store.read(value.id)).toThrow('Invalid')
    store.close(); expect(() => openExcerptStore(storage)).toThrow('Invalid')
    expect(readdirSync(storage)).toContain('.owner')
  } finally { store.close(); roots.close() }
})
nativeTest('all descriptors close after repeated success, failure and partial initialization', () => {
  const dir = sourceFile()
  const before = openFds()
  for (let i = 0; i < 20; i++) {
    const roots = openRoots({ work: dir })
    expect(roots.read(ref).toString()).toBe('abc')
    expect(() => roots.read({ root: 'work', path: 'missing/leaf' })).toThrow()
    expect(() => roots.read(ref, () => { throw new Error('observer failure') })).toThrow()
    roots.close(); roots.close()
    expect(() => openRoots({ first: dir, second: dir + '/missing' })).toThrow()
  }
  expectNoLeakedFds(before)
})
nativeTest('replaced configured root and symlink-swapped ancestor are refused', () => {
  const parent = fixture(); const root = join(parent, 'root'); mkdirSync(root); mkdirSync(join(root, 'sub')); writeFileSync(join(root, 'sub/a'), 'safe')
  const roots = openRoots({ work: root })
  try {
    expect(() => roots.read({ root: 'work', path: 'sub/a' }, () => { renameSync(join(root, 'sub'), join(root, 'old')); symlinkSync('old', join(root, 'sub')) })).toThrow('changed')
    renameSync(root, join(parent, 'old-root')); mkdirSync(root)
    expect(() => roots.read({ root: 'work', path: 'old/a' })).toThrow('changed')
  } finally { roots.close() }
})

nativeTest('held source descriptors have close-on-exec on every verified ABI', () => {
  const dir = sourceFile()
  const native = loadPlatformLibrary({ fcntl: { args: ['i32', 'i32'], returns: 'i32' } })
  const descriptors = () => new Set(readdirSync('/dev/fd').map(Number).filter(fd => native.symbols.fcntl(fd, 1) >= 0))
  const before = descriptors(); const roots = openRoots({ work: dir })
  try {
    const held = [...descriptors()].filter(fd => !before.has(fd))
    expect(held.length).toBeGreaterThan(0)
    for (const fd of held) expect(native.symbols.fcntl(fd, 1) & 1).toBe(1)
    roots.read(ref, () => { for (const fd of descriptors()) if (!before.has(fd)) expect(native.symbols.fcntl(fd, 1) & 1).toBe(1) })
  } finally { roots.close(); native.close() }
})

nativeTest('a second process cannot admit while the store owner is live', () => {
  const storage = fixture(); const store = openExcerptStore(storage)
  try {
    const child = spawnSync(process.execPath, ['-e', storeScript(`try { const s = openExcerptStore(Bun.argv.at(-1)); s.close(); process.exit(2) } catch (e) { if (!String(e).includes('owner')) process.exit(3) }`), storage], { encoding: 'utf8' })
    expect(child.status).toBe(0)
    expect(child.error).toBeUndefined()
  } finally { store.close() }
})

nativeTest('process death releases store ownership without deleting the lock inode', async () => {
  const storage = fixture()
  const child = Bun.spawn([process.execPath, '-e', storeScript(`openExcerptStore(Bun.argv.at(-1)); console.log('owned'); setInterval(() => {}, 1000)`), storage], { stdout: 'pipe', stderr: 'pipe' })
  try {
    const reader = child.stdout.getReader()
    const first = await reader.read(); reader.releaseLock()
    expect(new TextDecoder().decode(first.value)).toContain('owned')
    expect(() => openExcerptStore(storage)).toThrow('owner')
    const inode = statSync(join(storage, '.owner')).ino
    child.kill('SIGKILL'); await child.exited
    const before = openFds()
    const reopened = openExcerptStore(storage)
    expect(statSync(join(storage, '.owner')).ino).toBe(inode)
    reopened.close()
    expectNoLeakedFds(before)
    expect(statSync(join(storage, '.owner')).ino).toBe(inode)
  } finally { child.kill(); await child.exited }
})

nativeTest('normal process exit also releases ownership without explicit close', async () => {
  const storage = fixture()
  const child = Bun.spawn([process.execPath, '-e', storeScript(`openExcerptStore(Bun.argv.at(-1)); process.exit(0)`), storage], { stdout: 'pipe', stderr: 'pipe' })
  expect(await child.exited).toBe(0)
  const store = openExcerptStore(storage)
  store.close()
})

nativeTest('store ownership descriptors close on repeated competing admissions and reopen', () => {
  const storage = fixture(); const before = openFds()
  for (let i = 0; i < 20; i++) {
    const store = openExcerptStore(storage)
    expect(() => openExcerptStore(storage)).toThrow('owner')
    store.close(); store.close()
  }
  expectNoLeakedFds(before)
})

const unsupportedTest = supported ? test.skip : test
unsupportedTest('native APIs refuse unsupported platforms', () => {
  expect(() => openRoots({})).toThrow('Unsupported platform')
  expect(() => openExcerptStore(fixture())).toThrow('Unsupported platform')
})

nativeTest('readback and reopen reject malformed stored provenance', () => {
  const sourceDir = sourceFile(); const storage = fixture()
  const roots = openRoots({ work: sourceDir }); let store = openExcerptStore(storage)
  try {
    const original = store.freeze(roots, ref, readReference(roots, ref).revision, range)
    const malformed = [
      { ...original, reference: undefined }, { ...original, reference: { root: 42, path: 'a.txt' } },
      { ...original, reference: { root: 'work', path: '../a' } }, { ...original, revision: undefined },
      { ...original, revision: 123 }, { ...original, revision: 'invalid' }, { ...original, selection: null },
      { ...original, selection: { start: { line: 1, column: '0' }, end: range.end } },
      { ...original, selection: { start: { line: 0, column: 0 }, end: range.end } },
      { ...original, selection: { start: range.end, end: range.start } },
      { ...original, selection: { start: range.start, end: { line: 1, column: 2 } } },
      { ...original, selection: { start: range.start, end: { line: 2, column: 3 } } },
      { ...original, extra: true },
    ]
    for (const value of malformed) {
      writeFileSync(join(storage, original.id + '.json'), JSON.stringify(value))
      expect(() => store.read(original.id)).toThrow('Invalid stored excerpt')
      store.close(); expect(() => openExcerptStore(storage)).toThrow('Invalid stored excerpt')
      writeFileSync(join(storage, original.id + '.json'), JSON.stringify(original)); store = openExcerptStore(storage)
    }
  } finally { store.close(); roots.close() }
})

nativeTest('valid multiline Unicode provenance survives reopen', () => {
  const sourceDir = sourceFile('\uFEFFa😀\r\nb\n'); const storage = fixture()
  const roots = openRoots({ work: sourceDir }); let store = openExcerptStore(storage)
  try {
    const selection = { start: { line: 1, column: 1 }, end: { line: 3, column: 0 } }
    const pin = store.freeze(roots, ref, readReference(roots, ref).revision, selection)
    expect(pin.text).toBe('a😀\r\nb\n')
    store.close(); store = openExcerptStore(storage)
    expect(store.read(pin.id)).toEqual(pin)
  } finally { store.close(); roots.close() }
})

nativeTest('optimistic save preserves exact bytes and mode, then refuses stale revisions', () => {
  const dir = sourceFile('\uFEFFbefore\r\n'); const roots = openRoots({ work: dir })
  try {
    const before = readReference(roots, ref); const mode = statSync(join(dir, 'a.txt')).mode & 0o777
    const saved = roots.save(ref, before.revision, '\uFEFFafter😀\r\n')
    expect(readReference(roots, ref)).toEqual({ text: '\uFEFFafter😀\r\n', revision: saved.revision })
    expect(statSync(join(dir, 'a.txt')).mode & 0o777).toBe(mode)
    expect(() => roots.save(ref, before.revision, 'stale')).toThrow('revision')
    expect(() => roots.save(ref, saved.revision, '\ud800')).toThrow('UTF-8')
    expect(() => roots.save(ref, saved.revision, 'x'.repeat(8193))).toThrow('limit')
  } finally { roots.close() }
})

nativeTest('save refuses observed external edits, substitutions and competing owners without losing content', () => {
  const dir = sourceFile('before'); const roots = openRoots({ work: dir }); const other = openRoots({ work: dir })
  try {
    const before = readReference(roots, ref)
    expect(() => roots.save(ref, before.revision, 'ours', () => {
      expect(() => other.save(ref, before.revision, 'competitor')).toThrow('busy')
      writeFileSync(join(dir, 'a.txt'), 'external')
    })).toThrow('revision')
    expect(readReference(roots, ref).text).toBe('external')
    const current = readReference(roots, ref)
    expect(() => roots.save(ref, current.revision, 'ours', () => {
      renameSync(join(dir, 'a.txt'), join(dir, 'old')); writeFileSync(join(dir, 'a.txt'), 'substitute')
    })).toThrow('changed')
    expect(readReference(roots, ref).text).toBe('substitute')
    expect(readdirSync(dir).filter(name => name.startsWith('.tend-save-'))).toEqual([])
  } finally { other.close(); roots.close() }
})

nativeTest('failed save closes descriptors and does not publish its temporary file', () => {
  const dir = sourceFile(); const roots = openRoots({ work: dir }); const before = openFds()
  try {
    const failure = new Error('cancelled before publish')
    let observed: unknown
    try { roots.save(ref, readReference(roots, ref).revision, 'new', () => { throw failure }) } catch (error) { observed = error }
    expect(observed).toBe(failure)
    expect(readReference(roots, ref).text).toBe('abc')
    expectNoLeakedFds(before)
    expect(readdirSync(dir)).toEqual(['a.txt'])
  } finally { roots.close() }
})

nativeTest('save rejects a moved parent or symlink leaf before publication', () => {
  for (const moveParent of [true, false]) {
    const dir = fixture(); const outside = sourceFile('outside'); mkdirSync(join(dir, 'nested')); writeFileSync(join(dir, 'nested/a.txt'), 'before')
    const roots = openRoots({ work: dir }); const reference = { root: 'work', path: 'nested/a.txt' }
    try {
      const before = readReference(roots, reference)
      expect(() => roots.save(reference, before.revision, 'ours', () => {
        if (moveParent) { renameSync(join(dir, 'nested'), join(dir, 'moved')); symlinkSync(outside, join(dir, 'nested')) }
        else { renameSync(join(dir, 'nested/a.txt'), join(dir, 'nested/old')); symlinkSync(join(outside, 'a.txt'), join(dir, 'nested/a.txt')) }
      })).toThrow()
      const retained = openRoots({ retained: moveParent ? join(dir, 'moved') : join(dir, 'nested'), outside })
      try {
        expect(readReference(retained, { root: 'retained', path: moveParent ? 'a.txt' : 'old' }).text).toBe('before')
        expect(readReference(retained, { root: 'outside', path: 'a.txt' }).text).toBe('outside')
      } finally { retained.close() }
      expect(readdirSync(join(dir, moveParent ? 'moved' : 'nested')).some(name => name.startsWith('.tend-save-'))).toBe(false)
    } finally { roots.close() }
  }
})

nativeTest('rooted directory listing is bounded, exact, and never follows links', () => {
  const dir = fixture(); const outside = fixture()
  mkdirSync(join(dir, 'sub')); writeFileSync(join(dir, 'a file.ts'), 'safe')
  writeFileSync(join(dir, '.hidden'), 'hidden'); writeFileSync(join(dir, 'é.ts'), 'unicode')
  symlinkSync(outside, join(dir, 'link'))
  const roots = openRoots({ work: dir }); const before = openFds()
  try {
    expect(roots.list({ root: 'work', path: '' })).toEqual({
      entries: [ { name: 'sub', kind: 'directory' }, { name: '.hidden', kind: 'file' }, { name: 'a file.ts', kind: 'file' }, { name: 'link', kind: 'link' }, { name: 'é.ts', kind: 'file' } ],
      truncated: false, limit: 500,
    })
    expect(roots.list({ root: 'work', path: 'sub' }).entries).toEqual([])
    for (const path of ['link', 'a file.ts', '../outside', '/sub', 'sub/', 'sub/../sub']) expect(() => roots.list({ root: 'work', path })).toThrow()
    for (let i = 0; i < 510; i++) writeFileSync(join(dir, 'sub', `entry-${i}`), '')
    const many = roots.list({ root: 'work', path: 'sub' })
    expect(many.entries.length).toBe(500); expect(many.truncated).toBe(true)
    expect(Buffer.byteLength(JSON.stringify(many.entries))).toBeLessThanOrEqual(32 * 1024)
    mkdirSync(join(dir, 'long'))
    for (let i = 0; i < 200; i++) writeFileSync(join(dir, 'long', `${i}-${'x'.repeat(200)}`), '')
    const long = roots.list({ root: 'work', path: 'long' })
    expect(long.truncated).toBe(true); expect(long.entries.length).toBeLessThan(200)
    expect(Buffer.byteLength(JSON.stringify(long.entries))).toBeLessThanOrEqual(32 * 1024)
    expectNoLeakedFds(before)
  } finally { roots.close() }
})

nativeTest('rooted directory enumeration refuses observed mutations and closes descriptors', () => {
  const dir = fixture(); mkdirSync(join(dir, 'sub')); writeFileSync(join(dir, 'sub/a'), '')
  const roots = openRoots({ work: dir }); const before = openFds()
  try {
    expect(() => roots.list({ root: 'work', path: 'sub' }, () => {
      renameSync(join(dir, 'sub'), join(dir, 'old')); symlinkSync('old', join(dir, 'sub'))
    })).toThrow('changed')
    expectNoLeakedFds(before)
    const directoryBefore = statSync(dir)
    expect(() => roots.list({ root: 'work', path: '' }, () => {
      writeFileSync(join(dir, 'new'), '')
      utimesSync(dir, directoryBefore.atime, new Date(directoryBefore.mtimeMs + 1000))
    })).toThrow('changed')
    expectNoLeakedFds(before)
  } finally { roots.close() }
})

// The verified-platform predicate is the one gate every file owner shares, so
// it is asserted directly rather than through whichever pair happens to run.
test('only pairs with an executed libc proof are verified', () => {
  expect(VERIFIED_PLATFORMS.map(target => `${target.platform}-${target.arch}`)).toEqual(['darwin-arm64', 'linux-x64'])
  for (const [platform, arch] of [['darwin', 'arm64'], ['linux', 'x64']]) expect(isVerifiedPlatform(platform, arch)).toBe(true)
  for (const [platform, arch] of [['linux', 'arm64'], ['darwin', 'x64'], ['win32', 'x64'], ['freebsd', 'x64'], ['linux', 'ia32']]) {
    expect(isVerifiedPlatform(platform, arch)).toBe(false)
  }
  expect(isVerifiedPlatform()).toBe(isVerifiedPlatform(process.platform, process.arch))
})

nativeTest('the longest component the platform allows is decoded exactly from its directory record', () => {
  const dir = fixture()
  const longest = 'n'.repeat(255)
  writeFileSync(join(dir, longest), 'exact')
  mkdirSync(join(dir, `d${'n'.repeat(254)}`))
  // A longer component cannot exist on disk, so no record can carry one.
  expect(() => writeFileSync(join(dir, 'n'.repeat(256)), '')).toThrow(/ENAMETOOLONG|EINVAL/)
  const roots = openRoots({ work: dir }); const before = openFds()
  try {
    expect(roots.list({ root: 'work', path: '' }).entries).toEqual([
      { name: `d${'n'.repeat(254)}`, kind: 'directory' },
      { name: longest, kind: 'file' },
    ])
    expect(roots.read({ root: 'work', path: longest }).toString()).toBe('exact')
    expectNoLeakedFds(before)
  } finally { roots.close() }
})

const darwinErrnoSlot = { __error: { args: [], returns: 'ptr' } } as const
const linuxErrnoSlot = { __errno_location: { args: [], returns: 'ptr' } } as const
/** A live view of this thread's errno slot, so a test can dirty it exactly. */
const errnoSlot = () => {
  const library = loadPlatformLibrary(process.platform === 'darwin' ? darwinErrnoSlot : linuxErrnoSlot)
  const locate = '__error' in library.symbols ? library.symbols.__error : library.symbols.__errno_location
  return { view: new Int32Array(toArrayBuffer(locate()!, 0, 4)), close: () => library.close() }
}
nativeTest('a foreign errno set before each native read does not fail a listing', () => {
  const dir = fixture(); mkdirSync(join(dir, 'sub'))
  for (let index = 0; index < 64; index++) writeFileSync(join(dir, `f-${index}.txt`), 'x')
  const slot = errnoSlot()
  const roots = openRoots({ work: dir })
  try {
    // End of directory leaves errno untouched, so whatever the runtime parked
    // there — EAGAIN from a futex or non-blocking read, EINTR from a signal —
    // used to be read back as a readdir failure.
    for (const foreign of [systemConstants.errno.EAGAIN, systemConstants.errno.EINTR, systemConstants.errno.EBADF, systemConstants.errno.EIO]) {
      const listed = roots.list({ root: 'work', path: '' }, undefined, () => { slot.view[0] = foreign })
      expect(listed.truncated).toBe(false)
      expect(listed.entries).toHaveLength(65)
      expect(listed.entries[0]).toEqual({ name: 'sub', kind: 'directory' })
    }
  } finally { roots.close(); slot.close() }
})

for (const code of ['EIO', 'EBADF', 'ENAMETOOLONG', 'EINTR', 'EAGAIN'] as const) nativeTest(`native ${code} after a collected prefix rejects the entire listing`, () => {
  const dir = sourceFile()
  let calls = 0
  const roots = openRoots({ work: dir }, { readDirectoryEntry(read) {
    // Three successful records include at least one non-dot entry.
    if (++calls === 4) return systemConstants.errno[code]
    return read()
  } })
  try {
    expect(() => roots.list({ root: 'work', path: '' })).toThrow('Cannot enumerate directory')
    expect(calls).toBe(4)
  } finally { roots.close() }
})

if (process.platform === 'darwin') nativeTest('a native name above 255 UTF-8 bytes is refused without truncation', () => {
  const dir = fixture()
  writeFileSync(join(dir, 'é'.repeat(128)), 'oversized')
  const roots = openRoots({ work: dir })
  try { expect(() => roots.list({ root: 'work', path: '' })).toThrow('Invalid directory name') }
  finally { roots.close() }
})
