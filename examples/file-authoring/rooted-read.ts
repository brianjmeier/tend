import { dlopen, ptr, read, toArrayBuffer } from 'bun:ffi'
import { constants, openSync, closeSync, fstatSync, readSync, writeFileSync, fsyncSync, fchmodSync } from 'node:fs'
import { constants as systemConstants } from 'node:os'
import { createHash, randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'
export type FileReference = { root: string; path: string }
export const SOURCE_LIMIT = 1024 * 1024
export const DRAFT_LIMIT = 8 * 1024
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
// One verified-platform predicate for every owner that depends on this ABI:
// each pair below has an executed libc proof (tooling/verification/context-source-dirent.c).
// Darwin arm64 2026-09-05, Linux x64 2026-09-09 (the executed Linux run and
// its layout JSON: backlog/research/2026-09-09-linux-x64-enumeration-proof.md).
// No unverified ABI fallback:
// Linux arm64 and every other pair are refused with this same message.
export const VERIFIED_PLATFORMS = [{ platform: 'darwin', arch: 'arm64' }, { platform: 'linux', arch: 'x64' }] as const
export const UNVERIFIED_PLATFORM = 'Unsupported platform: verified Darwin arm64 and Linux x64 only'
export const isVerifiedPlatform = (platform: string = process.platform, arch: string = process.arch) =>
  VERIFIED_PLATFORMS.some(target => target.platform === platform && target.arch === arch)
// readdir reports end of directory by returning NULL without touching errno, so
// the only protocol is: zero errno, call readdir, read errno back on NULL. The
// zeroing and the call are separate operations under this runtime, and anything
// it does between them — a collection, a futex wait, non-blocking IO — can leave
// an unrelated value in the thread's errno slot; a stale EAGAIN, which readdir
// never returns, failed the daemon's identical loop in 2 of 30 Linux x64 runs on
// 2026-09-09. Only readdir's own errors count (EBADF, EFAULT, EINVAL, ENOENT,
// ENOTDIR, EOVERFLOW), numbered from this platform's own headers.
const READDIR_ERRNOS: readonly number[] = [
  systemConstants.errno.EBADF, systemConstants.errno.EFAULT, systemConstants.errno.EINVAL,
  systemConstants.errno.ENOENT, systemConstants.errno.ENOTDIR, systemConstants.errno.EOVERFLOW,
]
export const isEnumerationFailure = (errno: number): boolean => errno !== 0 && READDIR_ERRNOS.includes(errno)
const darwin = process.platform === 'darwin'
export const O_CLOEXEC = darwin ? 0x01000000 : 0x00080000
// Directory record layout pinned per target by the harness above. The record
// length is a u16 at offset 16 on both; nothing else is shared between them.
export const DIRENT = darwin
  ? { nameOffset: 21, typeOffset: 20, minimumRecord: 22, maximumRecord: 1048 }
  : { nameOffset: 19, typeOffset: 18, minimumRecord: 20, maximumRecord: 280 }
export function loadPlatformLibrary<S extends Parameters<typeof dlopen>[1]>(symbols: S) {
  if (!isVerifiedPlatform()) throw new Error(UNVERIFIED_PLATFORM)
  return dlopen(darwin ? '/usr/lib/libSystem.B.dylib' : 'libc.so.6', symbols)
}
// One traversal rule for configured roots, read paths and persisted references.
export const badComponent = (part: string) => !part || part === '.' || part === '..' || part.includes('\0')
// Reads size bytes plus one so growth during the read is visible as a length mismatch.
export function readFully(fd: number, size: number): Buffer {
  const bytes = Buffer.alloc(size + 1); let length = 0
  while (length < bytes.length) { const count = readSync(fd, bytes, length, bytes.length - length, length); if (!count) break; length += count }
  return bytes.subarray(0, length)
}
// Configured root names are local to this owner; no session or machine inference.
export function openRoots(configured: Readonly<Record<string, string>>) {
  // Current context-source-filesystem uses this ABI for read-only opens; mode is unused.
  const shared = {
    openat: { args: ['i32', 'ptr', 'i32', 'u32'], returns: 'i32' },
    renameat: { args: ['i32', 'ptr', 'i32', 'ptr'], returns: 'i32' },
    unlinkat: { args: ['i32', 'ptr', 'i32'], returns: 'i32' },
    flock: { args: ['i32', 'i32'], returns: 'i32' },
    fdopendir: { args: ['i32'], returns: 'ptr' },
    readdir: { args: ['ptr'], returns: 'ptr' },
    closedir: { args: ['ptr'], returns: 'i32' },
  } as const
  const native = darwin
    ? loadPlatformLibrary({
      ...shared,
      // Darwin's fixed-arity create wrapper; the public variadic mode ABI is unsuitable.
      __openat: { args: ['i32', 'ptr', 'i32', 'u16'], returns: 'i32' },
      __error: { args: [], returns: 'ptr' },
    })
    // glibc's openat is variadic in the header, but the fixed-arity declaration
    // with a 4-byte mode_t carries the mode on x86-64; the harness proves an
    // exclusive close-on-exec 0600 creation through exactly that cast.
    : loadPlatformLibrary({ ...shared, __errno_location: { args: [], returns: 'ptr' } })
  const errorPointer = '__error' in native.symbols ? native.symbols.__error : native.symbols.__errno_location
  const createAt = '__openat' in native.symbols ? native.symbols.__openat : native.symbols.openat
  const directoryFlags = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW | O_CLOEXEC
  const leafFlags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  const flagsAt = (index: number, length: number) => (index === length - 1 ? leafFlags : directoryFlags)
  const owned = new Set<number>()
  const rootChains = new Map<string, { fds: number[]; names: string[] }>()
  let closed = false
  const take = (fd: number) => { if (fd < 0) throw new Error('Cannot open configured file without following links'); owned.add(fd); return fd }
  const release = (fd: number) => { owned.delete(fd); closeSync(fd) }
  const child = (parent: number, name: string, flags: number) => take(native.symbols.openat(parent, ptr(Buffer.from(name + '\0')), flags | O_CLOEXEC, 0))
  const identity = (fd: number) => { const s = fstatSync(fd, { bigint: true }); return `${s.dev}:${s.ino}` }
  // Reopens each name from its held parent and compares against the held child.
  // Any probe failure, including a vanished entry, counts as a binding change.
  const checkChain = (fds: number[], names: string[]) => {
    for (let i = 1; i < fds.length; i++) {
      let fd: number | undefined; let matches = false
      try { fd = child(fds[i - 1]!, names[i - 1]!, flagsAt(i, fds.length)); matches = identity(fd) === identity(fds[i]!) }
      catch { matches = false }
      finally { if (fd !== undefined) release(fd) }
      if (!matches) throw new Error('Source binding changed')
    }
  }
  const close = () => {
    if (closed) return
    closed = true
    const errors: unknown[] = []
    for (const fd of [...owned]) { try { release(fd) } catch (error) { errors.push(error) } }
    try { native.close() } catch (error) { errors.push(error) }
    if (errors.length) throw new AggregateError(errors, 'Root descriptor cleanup failed')
  }
  try {
    for (const [name, path] of Object.entries(configured)) {
      const names = path.split('/').filter(Boolean)
      if (!name || !isAbsolute(path) || names.some(badComponent)) throw new Error('Root must be an explicit absolute path')
      const fds = [take(openSync('/', directoryFlags))]
      for (const component of names) fds.push(child(fds.at(-1)!, component, directoryFlags))
      rootChains.set(name, { fds, names })
    }
  } catch (error) { close(); throw error }
  const withFile = <T>(reference: FileReference, run: (fds: number[], names: string[]) => T, directory = false): T => {
    if (closed) throw new Error('Roots are closed')
    const root = rootChains.get(reference.root)
    const names = directory && reference.path === '' ? [] : reference.path.split('/')
    if (!root || names.some(badComponent)) throw new Error('Invalid root or relative path')
    const fds = [...root.fds]
    try {
      for (let i = 0; i < names.length; i++) fds.push(child(fds.at(-1)!, names[i]!, directory ? directoryFlags : flagsAt(i, names.length)))
      return run(fds, [...root.names, ...names])
    } finally { for (const fd of fds.slice(root.fds.length).reverse()) release(fd) }
  }
  const readHeld = (fds: number[], names: string[], duringRead?: () => void) => {
    const fd = fds.at(-1)!; const before = fstatSync(fd, { bigint: true })
    if (!before.isFile()) throw new Error('Source must be a regular file')
    if (before.size > BigInt(SOURCE_LIMIT)) throw new Error('Source byte limit exceeded')
    checkChain(fds, names)
    duringRead?.()
    const bytes = readFully(fd, Number(before.size))
    const after = fstatSync(fd, { bigint: true }); checkChain(fds, names)
    if (bytes.length !== Number(before.size) || before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs) throw new Error('Source changed during read')
    return bytes
  }
  let saving = false
  return {
    close,
    list(reference: FileReference, duringList?: () => void, duringEnumeration?: () => void) {
      return withFile(reference, (fds, names) => {
        const fd = fds.at(-1)!
        checkChain(fds, names)
        const before = fstatSync(fd, { bigint: true })
        const copy = child(fd, '.', directoryFlags)
        const stream = native.symbols.fdopendir(copy)
        if (!stream) { release(copy); throw new Error('Cannot enumerate directory') }
        owned.delete(copy) // closedir owns this descriptor after fdopendir succeeds.
        const entries: { name: string; kind: 'file' | 'directory' | 'link' | 'other' }[] = []
        let encodedBytes = 2
        let truncated = false
        // One view over this thread's errno slot: nothing is allocated between
        // the zeroing and the call, and a foreign errno is not read as failure.
        const errnoView = new Int32Array(toArrayBuffer(errorPointer()!, 0, 4))
        // `duringEnumeration` stands in, deterministically, for whatever the
        // runtime leaves in that slot inside the zero-then-call window.
        const nextEntry = () => { errnoView[0] = 0; duringEnumeration?.(); return native.symbols.readdir(stream) }
        try {
          duringList?.()
          for (;;) {
            let entry = nextEntry()
            if (!entry) {
              // End of directory until readdir's own error set says otherwise twice.
              const observed = errnoView[0]
              entry = nextEntry()
              if (!entry) {
                if (isEnumerationFailure(observed) && isEnumerationFailure(errnoView[0])) throw new Error('Cannot enumerate directory')
                break
              }
            }
            // Each target's layout is pinned by context-source-dirent.c.
            const length = read.u16(entry, 16)
            if (length < DIRENT.minimumRecord || length > DIRENT.maximumRecord) throw new Error('Invalid directory record')
            const bytes = Buffer.from(toArrayBuffer(entry, DIRENT.nameOffset, Math.min(length - DIRENT.nameOffset, 256)))
            const end = bytes.indexOf(0)
            if (end < 0) throw new Error('Invalid directory name')
            const name = bytes.subarray(0, end).toString('utf8')
            if (name === '.' || name === '..') continue
            if (!Buffer.from(name).equals(bytes.subarray(0, end)) || badComponent(name) || name.includes('/')) throw new Error('Invalid directory name')
            const type = read.u8(entry, DIRENT.typeOffset)
            const kind = type === 4 ? 'directory' : type === 8 ? 'file' : type === 10 ? 'link' : 'other'
            const next = { name, kind } as const
            const nextBytes = Buffer.byteLength(JSON.stringify(next)) + (entries.length ? 1 : 0)
            if (entries.length >= 500 || encodedBytes + nextBytes > 32 * 1024) { truncated = true; break }
            entries.push(next)
            encodedBytes += nextBytes
          }
          const after = fstatSync(fd, { bigint: true }); checkChain(fds, names)
          if (before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs) throw new Error('Directory changed during listing')
          entries.sort((a, b) => Number(b.kind === 'directory') - Number(a.kind === 'directory') || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
          return { entries, truncated, limit: 500 }
        } finally { if (native.symbols.closedir(stream) !== 0) throw new Error('Directory cleanup failed') }
      }, true)
    },
    // Synchronous observers are deterministic real-filesystem race seams.
    read: (reference: FileReference, duringRead?: () => void): Buffer => withFile(reference, (fds, names) => readHeld(fds, names, duringRead)),
    save(reference: FileReference, expectedRevision: string, text: string, beforePublish?: () => void) {
      const bytes = Buffer.from(text, 'utf8')
      if (bytes.toString('utf8') !== text) throw new Error('Draft must be valid UTF-8')
      if (bytes.length > DRAFT_LIMIT) throw new Error('Draft byte limit exceeded')
      if (saving) throw new Error('Save owner is busy')
      saving = true
      try { return withFile(reference, (fds, names) => {
        const parent = fds.at(-2)!; const name = names.at(-1)!
        if (native.symbols.flock(parent, 2 | 4) !== 0) throw new Error('Save owner is busy')
        let temporary: string | undefined; let fd: number | undefined
        try {
          if (digest(readHeld(fds, names)) !== expectedRevision) throw new Error('Source revision is stale')
          const mode = fstatSync(fds.at(-1)!).mode & 0o777
          temporary = '.tend-save-' + randomUUID()
          fd = take(createAt(parent, ptr(Buffer.from(temporary + '\0')), constants.O_RDWR | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW | O_CLOEXEC, 0o600))
          writeFileSync(fd, bytes); fchmodSync(fd, mode); fsyncSync(fd)
          beforePublish?.()
          if (digest(readHeld(fds, names)) !== expectedRevision) throw new Error('Source revision is stale')
          // Optimistic replacement under the participating owner's directory lock.
          // This is not a content-CAS guarantee against noncooperating writers.
          if (native.symbols.renameat(parent, ptr(Buffer.from(temporary + '\0')), parent, ptr(Buffer.from(name + '\0'))) !== 0) throw new Error('Source replacement failed')
          temporary = undefined
          checkChain([...fds.slice(0, -1), fd], names)
          fsyncSync(parent)
          return { revision: digest(bytes) }
        } finally {
          try {
            if (temporary !== undefined && fd !== undefined && native.symbols.unlinkat(parent, ptr(Buffer.from(temporary + '\0')), 0) !== 0) throw new Error('Save temporary cleanup failed')
          } finally { try { if (fd !== undefined) release(fd) } finally { native.symbols.flock(parent, 8) } }
        }
      }) } finally { saving = false }
    },
  }
}
export type RootReader = ReturnType<typeof openRoots>
