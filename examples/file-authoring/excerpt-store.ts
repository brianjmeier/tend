import { closeSync, constants, fstatSync, fsyncSync, openSync, readdirSync, linkSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { readReference, selectExcerpt, revisionOf, EXCERPT_LIMIT, LINE_LIMIT, type Selection } from './file-reference'
import { SOURCE_LIMIT, O_CLOEXEC, badComponent, loadPlatformLibrary, readFully, type FileReference, type RootReader } from './rooted-read'
type Excerpt = { id: string; reference: FileReference; revision: string; selection: Selection; text: string; digest: string }
// On-disk JSON bytes per entry, enforced identically when writing and reading back.
const ENTRY_LIMIT = 256 * 1024
const LOCK_EX = 2; const LOCK_NB = 4
const SHA256 = /^[0-9a-f]{64}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const decoder = new TextDecoder('utf-8', { fatal: true })
const exactObject = (value: unknown, keys: string[]): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key))
const sha256 = (value: unknown) => typeof value === 'string' && SHA256.test(value)
const validPosition = (point: unknown): point is { line: number; column: number } =>
  exactObject(point, ['line', 'column']) && typeof point.line === 'number' && Number.isSafeInteger(point.line) &&
  point.line >= 1 && point.line <= SOURCE_LIMIT + 1 && typeof point.column === 'number' &&
  Number.isSafeInteger(point.column) && point.column >= 0 && point.column <= SOURCE_LIMIT
function validateExcerpt(value: unknown): asserts value is Excerpt {
  const invalid = () => { throw new Error('Invalid stored excerpt') }
  if (!exactObject(value, ['id', 'reference', 'revision', 'selection', 'text', 'digest'])) return invalid()
  const reference = value.reference
  if (!exactObject(reference, ['root', 'path']) || typeof reference.root !== 'string' || !reference.root ||
    typeof reference.path !== 'string' || reference.path.split('/').some(badComponent)) return invalid()
  if (!sha256(value.revision) || !sha256(value.digest) || typeof value.text !== 'string') return invalid()
  const bytes = Buffer.from(value.text)
  if (bytes.length > EXCERPT_LIMIT || bytes.toString('utf8') !== value.text || revisionOf(bytes) !== value.digest) return invalid()
  const selection = value.selection
  if (!exactObject(selection, ['start', 'end']) || !validPosition(selection.start) || !validPosition(selection.end)) return invalid()
  const { start, end } = selection
  const lineCount = end.line - start.line + 1
  const lines = value.text.split('\n')
  if (lineCount > LINE_LIMIT || lines.length !== lineCount ||
    (lineCount === 1 ? end.column - start.column !== value.text.length : end.column !== lines.at(-1)!.length)) return invalid()
  // Source bytes are absent on reopen: well-formed provenance is not authenticated.
}
// Exactly one live owner per trusted, private store directory. Nonblocking flock
// admission is exclusive across processes; synchronous calls serialize admissions.
// Limits count on-disk JSON bytes, including metadata. No eviction. The directory
// is trusted owner-only storage, not an attacker-controlled filesystem root.
// The reusable lock inode is never unlinked; process exit releases the OS lock.
export function openExcerptStore(directory: string, limits = { maxEntries: 128, maxBytes: 4 * 1024 * 1024 }) {
  const { maxEntries, maxBytes } = limits
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 1 || !Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new Error('Invalid capacity')
  const native = loadPlatformLibrary({ flock: { args: ['i32', 'i32'], returns: 'i32' } })
  let lockFd: number | undefined
  try {
    lockFd = openSync(join(directory, '.owner'), constants.O_RDWR | constants.O_CREAT | constants.O_NOFOLLOW | constants.O_NONBLOCK | O_CLOEXEC, 0o600)
    if (!fstatSync(lockFd).isFile() || native.symbols.flock(lockFd, LOCK_EX | LOCK_NB) !== 0) throw new Error('Excerpt store already has an owner or is unavailable')
  } catch (error) {
    try { if (lockFd !== undefined) closeSync(lockFd) } finally { native.close() }
    throw error
  }
  const release = () => { try { closeSync(lockFd!) } finally { native.close() } }
  let closed = false
  const check = () => { if (closed) throw new Error('Store is closed') }
  const exceeds = (entries: number, total: number) => entries > maxEntries || total > maxBytes
  const readEntry = (id: string): { value: Excerpt; size: number } => {
    check(); if (!UUID.test(id)) throw new Error('Invalid excerpt ID')
    const fd = openSync(join(directory, `${id}.json`), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const stat = fstatSync(fd); if (!stat.isFile() || stat.size > ENTRY_LIMIT) throw new Error('Invalid stored excerpt size')
      const data = readFully(fd, stat.size)
      const after = fstatSync(fd)
      if (data.length !== stat.size || after.size !== stat.size || after.ctimeMs !== stat.ctimeMs || after.mtimeMs !== stat.mtimeMs) throw new Error('Stored excerpt changed')
      const value: unknown = JSON.parse(decoder.decode(data))
      validateExcerpt(value)
      if (value.id !== id) throw new Error('Invalid stored excerpt')
      return { value, size: data.length }
    } finally { closeSync(fd) }
  }
  const read = (id: string) => readEntry(id).value
  let count = 0; let bytes = 0
  try {
    for (const name of readdirSync(directory)) {
      if (name === '.owner') continue
      if (!name.endsWith('.json')) throw new Error('Unrecognized store entry')
      const entry = readEntry(name.slice(0, -5)); count++; bytes += entry.size
      if (exceeds(count, bytes)) throw new Error('Store capacity exceeded')
    }
  } catch (error) { release(); throw error }
  return {
    read,
    freeze(roots: RootReader, reference: FileReference, expectedRevision: string, selection: Selection): Excerpt {
      check()
      const source = readReference(roots, reference)
      if (source.revision !== expectedRevision) throw new Error('Source revision is stale')
      const excerpt = selectExcerpt(source, selection)
      if (exceeds(count + 1, bytes)) throw new Error('Store capacity exceeded')
      const value: Excerpt = { id: randomUUID(), reference, revision: source.revision, selection, text: excerpt.toString('utf8'), digest: revisionOf(excerpt) }
      validateExcerpt(value)
      const serialized = JSON.stringify(value)
      const size = Buffer.byteLength(serialized)
      if (size > ENTRY_LIMIT || exceeds(count + 1, bytes + size)) throw new Error('Store capacity exceeded')
      const temporary = join(directory, `${value.id}.tmp`); const target = join(directory, `${value.id}.json`)
      const fd = openSync(temporary, 'wx', 0o600)
      try { writeFileSync(fd, serialized); fsyncSync(fd) } catch (error) { unlinkSync(temporary); throw error } finally { closeSync(fd) }
      linkSync(temporary, target)
      unlinkSync(temporary)
      count++; bytes += size
      const parent = openSync(directory, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
      try { fsyncSync(parent) } finally { closeSync(parent) }
      // Deliberate readback: the returned excerpt is what the store can actually reopen.
      return read(value.id)
    },
    close() { if (!closed) { closed = true; release() } },
  }
}
