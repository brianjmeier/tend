import { dlopen, ptr, read, toArrayBuffer } from "bun:ffi"
import { constants, openSync, closeSync, fchmodSync, fstatSync, readSync, writeSync, fsyncSync } from "node:fs"
import { isAbsolute, normalize } from "node:path"
import { getSystemErrorName } from "node:util"
import { decodeCapturedStationSource, createStationSourceManifest, type CapturedStationSource } from "./station-source-snapshot"
import { digestEncodedStationTransferFiles } from "./station-transfer"

export type SourceDirectoryIdentity = { readonly device: string; readonly inode: string }
export type OwnedSourceTree = { readonly name: string }
export type InspectedSourceTree = { readonly identity: SourceDirectoryIdentity; readonly source: CapturedStationSource; readonly directories: readonly string[] }
export type RecordedSourceTree = {
  readonly parentIdentity: SourceDirectoryIdentity
  readonly name: string
  readonly treeIdentity: SourceDirectoryIdentity
  readonly source: CapturedStationSource
  readonly directories: readonly string[]
}
export type SourceTreeMoveIntent = { readonly source: RecordedSourceTree; readonly destination: { readonly parentIdentity: SourceDirectoryIdentity; readonly name: string } }
export class SourceTreeMoveError extends Error {
  constructor(readonly intent: SourceTreeMoveIntent, readonly outcome: "ambiguous" | "moved", cause: unknown) {
    super(outcome === "ambiguous" ? "Source movement is ambiguous; cleanup custody is unavailable and both locations require recovery." : "Source moved, but its directory barriers were not confirmed.", { cause })
  }
}
export type SourceTreeExchangeIntent = { readonly left: RecordedSourceTree; readonly right: RecordedSourceTree }
export type SourceTreeExchangeReceipt = SourceTreeExchangeIntent
export class SourceTreeExchangeError extends Error {
  readonly cleanupDisposition = "disarmed" as const
  constructor(readonly intent: SourceTreeExchangeIntent, readonly outcome: "unchanged" | "exchanged" | "ambiguous", cause: unknown) {
    super("Source exchange requires explicit recovery; automatic cleanup of both trees is disarmed.", { cause })
  }
}
export class SourceTreeReleaseError extends Error {
  readonly cleanupDisposition = "disarmed" as const
  constructor(readonly record: RecordedSourceTree | undefined, readonly location: { readonly name: string; readonly treeIdentity?: SourceDirectoryIdentity }, cause: unknown) {
    super(`Automatic source cleanup is permanently disarmed; release failed: ${cause instanceof Error ? cause.message : String(cause)}`, { cause })
  }
}
export class SourceTreeCreationError extends Error {
  constructor(readonly tree: OwnedSourceTree, cause: unknown, readonly cleanupFailure: unknown) {
    super("Source creation failed and its tree remains in explicit custody.", { cause })
  }
}

export type CarriedSourceFile = { readonly path: string; readonly bytes: Uint8Array; readonly executable: boolean }
export type InspectedCarriedTree = { readonly files: readonly CarriedSourceFile[]; readonly skipped: readonly string[] }
export type CarriedTreeFilter = {
  readonly visits: (directory: string) => boolean
  readonly lists: (file: string) => boolean
  readonly names: (symlink: string) => boolean
}
export type CarriedWrite = CarriedSourceFile & { readonly standing: string | null }
export type CarriedRemoval = { readonly path: string; readonly standing: string }
export type CarriedWritePlan = {
  readonly subtree: string
  readonly write: readonly CarriedWrite[]
  readonly remove: readonly CarriedRemoval[]
  readonly incoming: string
}
export class CarriedTreeChangedError extends Error {
  constructor(readonly path: string) { super(`${path} changed on the owner while the carried replace was landing.`) }
}
export type StationSourceDirectory = { close(): void }
export type StationSourceFilesystem = {
  openRoot(path: string): StationSourceDirectory
  openDirectory(parent: StationSourceDirectory, name: string): StationSourceDirectory
  readFile(parent: StationSourceDirectory, path: string, byteLength: number): Uint8Array
  renameAbsent(from: StationSourceDirectory, name: string, to: StationSourceDirectory, target: string): void
  identity(directory: StationSourceDirectory): SourceDirectoryIdentity
  sync(directory: StationSourceDirectory): void
  inspectTree(directory: StationSourceDirectory): InspectedSourceTree
  inspectCarriedTree(directory: StationSourceDirectory, filter: CarriedTreeFilter): InspectedCarriedTree
  writeCarriedFiles(root: StationSourceDirectory, plan: CarriedWritePlan): void
  createTree(parent: StationSourceDirectory, name: string, source: CapturedStationSource): OwnedSourceTree
  describeOwnedTree(tree: OwnedSourceTree): RecordedSourceTree
  adoptTree(parent: StationSourceDirectory, record: RecordedSourceTree): OwnedSourceTree
  moveOwnedTree(tree: OwnedSourceTree, parent: StationSourceDirectory, name: string): RecordedSourceTree
  exchangeOwnedTrees(left: OwnedSourceTree, right: OwnedSourceTree): SourceTreeExchangeReceipt
  releaseOwnedTree(tree: OwnedSourceTree, record: RecordedSourceTree): void
  removeOwnedTree(tree: OwnedSourceTree): void
  close(): void
}

const component = (name: string): string => {
  if (!name || name === "." || name === ".." || Buffer.byteLength(name) > 255 || /[/\\\0]/.test(name)) {
    throw new Error("A source path component is invalid.")
  }
  return name
}

const withDescriptors = <Value>(run: (owned: number[]) => Value): Value => {
  const owned: number[] = []
  const failures: unknown[] = []
  let result!: Value
  try { result = run(owned) } catch (error) { failures.push(error) }
  for (const fd of owned.reverse()) {
    try { closeSync(fd) } catch (error) { failures.push(error) }
  }
  if (failures.length === 1) throw failures[0]
  if (failures.length > 1) throw new AggregateError(failures, "Source operation and descriptor cleanup failed.")
  return result
}

const withCleanup = <Value>(run: () => Value, cleanup: () => void): Value => {
  const failures: unknown[] = []
  let result!: Value
  try { result = run() } catch (error) { failures.push(error) }
  try { cleanup() } catch (error) { failures.push(error) }
  if (failures.length === 1) throw failures[0]
  if (failures.length) throw new AggregateError(failures, "Source operation and cleanup failed.")
  return result
}

export const openStationSourceFilesystem = (io: { write?: (fd: number, bytes: Buffer, offset: number, length: number, position: number) => number; sync?: typeof fsyncSync; beforeMove?: () => void; beforeExchange?: () => void; afterExchange?: () => void; duringEnumeration?: () => void; readDirectoryEntry?: (read: () => number) => number; closeReleased?: typeof closeSync } = {}): StationSourceFilesystem => {
  if (process.platform !== "darwin" && process.platform !== "linux") {
    throw new Error("Atomic source moves are unsupported on this platform.")
  }
  const shared = {
    openat: { args: ["i32", "ptr", "i32", "u32"], returns: "i32" },
    mkdirat: { args: ["i32", "ptr", "u32"], returns: "i32" },
    unlinkat: { args: ["i32", "ptr", "i32"], returns: "i32" },
  } as const
  const native = process.platform === "darwin"
    ? dlopen("/usr/lib/libSystem.B.dylib", {
      ...shared,
      renameatx_np: { args: ["i32", "ptr", "i32", "ptr", "u32"], returns: "i32" },
      __error: { args: [], returns: "ptr" },
    })
    : dlopen("libc.so.6", {
      ...shared,
      renameat2: { args: ["i32", "ptr", "i32", "ptr", "u32"], returns: "i32" },
      __errno_location: { args: [], returns: "ptr" },
    })
  const errorPointer = "__error" in native.symbols
    ? native.symbols.__error
    : native.symbols.__errno_location
  const rename = "renameatx_np" in native.symbols
    ? native.symbols.renameatx_np
    : native.symbols.renameat2
  const renameFlag = process.platform === "darwin" ? 4 : 1
  // node:fs omits O_CLOEXEC; these are the Darwin / Linux x64-arm64 ABI values.
  const closeOnExec = process.platform === "darwin" ? 0x01000000 : 0x00080000
  // Enumeration and creation are enabled only for platform/architecture pairs
  // whose libc ABI has an executed proof: macOS arm64 (2026-09-05) and Linux
  // x64 (2026-09-09), both recorded by running
  // tooling/verification/station-source-dirent.c on the target itself; the
  // Linux run and its JSON are in
  // backlog/research/2026-09-09-linux-x64-enumeration-proof.md. Every
  // other pair — Linux arm64 included — keeps read/open/rename support and
  // refuses enumeration and creation with one message; nothing is inferred
  // from a neighbouring architecture.
  const verifiedTarget = (process.platform === "darwin" && process.arch === "arm64") || (process.platform === "linux" && process.arch === "x64")
  // The record length is a u16 at offset 16 on both proven targets; the name
  // offset and the record bounds are not shared and are never carried across.
  // Darwin arm64: d_reclen 16, d_name 21, d_name capacity 1024.
  // Linux x64: d_ino 0, d_off 8, d_reclen 16, d_type 18, d_name 19,
  // sizeof(struct dirent) 280, observed record lengths 24..280.
  const dirent = process.platform === "darwin"
    ? { nameOffset: 21, minimumRecord: 22, maximumRecord: 1048 }
    : { nameOffset: 19, minimumRecord: 20, maximumRecord: 280 }
  const library = process.platform === "darwin" ? "/usr/lib/libSystem.B.dylib" : "libc.so.6"
  const enumeration = (() => {
    const held: { close(): void }[] = []
    const release = () => { for (const handle of held.splice(0).reverse()) handle.close() }
    try {
      if (!verifiedTarget) return undefined
      const streams = dlopen(library, { fdopendir: { args: ["i32"], returns: "ptr" }, readdir_r: { args: ["ptr", "ptr", "ptr"], returns: "i32" }, closedir: { args: ["ptr"], returns: "i32" } })
      held.push(streams)
      // Apple's libsyscall/wrappers/open-base.c declares this fixed-arity
      // syscall. The public variadic openat ABI cannot pass mode through FFI.
      // glibc also declares openat variadic, but on x86-64 the same fixed-arity
      // declaration already used for read-only opens carries a 4-byte mode_t:
      // the harness creates an exclusive close-on-exec 0600 file through it.
      const create = process.platform === "darwin" ? dlopen(library, { __openat: { args: ["i32", "ptr", "i32", "u16"], returns: "i32" } }) : undefined
      if (create) held.push(create)
      return { symbols: streams.symbols, createAt: create ? create.symbols.__openat : native.symbols.openat, close: release }
    } catch (error) { return withCleanup(() => { throw error }, () => withCleanup(release, () => native.close())) }
  })()
  const requireEnumeration = () => { if (!enumeration) throw new Error("Source tree enumeration is unverified on this platform; only macOS arm64 and Linux x64 are supported.") }
  const directories = new WeakMap<StationSourceDirectory, { fd: number; closed: boolean }>()
  const liveDirectories = new Set<StationSourceDirectory>()
  let closed = false
  const checkOpen = () => { if (closed) throw new Error("The source filesystem is closed.") }
  const descriptor = (directory: StationSourceDirectory): number => {
    checkOpen()
    const held = directories.get(directory)
    if (!held) throw new Error("The source directory is not owned by this filesystem.")
    if (held.closed) throw new Error("The source directory is closed.")
    return held.fd
  }
  const nativeFailure = (operation: string, errno = read.i32(errorPointer()!)): Error => {
    const code = getSystemErrorName(-errno)
    const reason = code === "EEXIST" ? "The destination already exists."
      : ["ENOSYS", "ENOTSUP", "EOPNOTSUPP", "EINVAL"].includes(code)
        ? "The source operation is unsupported by this platform or filesystem."
        : `The source operation failed (${code}).`
    return Object.assign(new Error(`${reason} ${operation}`), { code, errno })
  }
  const failed = (operation: string): never => { throw nativeFailure(operation) }
  const openChild = (parent: number, name: string, flags: number): number => {
    const bytes = Buffer.from(component(name) + "\0")
    let fd: number
    if (flags & constants.O_CREAT) {
      // Creation only exists on a proven target: Darwin needs Apple's
      // fixed-arity wrapper, Linux uses the fixed-arity glibc declaration.
      requireEnumeration()
      fd = enumeration!.createAt(parent, ptr(bytes), flags | closeOnExec, 0o600)
    } else fd = native.symbols.openat(parent, ptr(bytes), flags | closeOnExec, 0)
    if (fd === -1) failed("openat")
    return fd
  }
  const directoryFlags = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW | closeOnExec
  const identity = (fd: number): SourceDirectoryIdentity => {
    const stat = fstatSync(fd, { bigint: true })
    return Object.freeze({ device: stat.dev.toString(), inode: stat.ino.toString() })
  }
  const sameIdentity = (a: SourceDirectoryIdentity, b: SourceDirectoryIdentity) => a.device === b.device && a.inode === b.inode
  const stationName = (name: string): boolean => /^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(name) && !name.toLowerCase().endsWith(".bak") && name.toLowerCase() !== "node_modules"
  const carriedName = (name: string): boolean => !/[\u0000-\u001f\u007f\\]/.test(name)
  const names = (fd: number, accepts: (name: string) => boolean = stationName): string[] => {
    requireEnumeration()
    const copy = native.symbols.openat(fd, ptr(Buffer.from(".\0")), directoryFlags, 0)
    if (copy === -1) failed("openat enumeration")
    const stream = enumeration!.symbols.fdopendir(copy)
    if (!stream) { const error = nativeFailure("fdopendir"); return withCleanup(() => { throw error }, () => closeSync(copy)) }
    const answer: string[] = []
    // readdir_r returns its error directly across FFI: no JS clear/read of
    // errno, whitelist, or retry can confuse a failed prefix with complete EOF.
    // Although deprecated for unbounded NAME_MAX, its copy is bounded on our
    // verified ABIs: glibc caps d_name at NAME_MAX+1 (256); Darwin uses its
    // 1024-byte d_name. Allocate the complete respective struct before calling.
    // The native harness verifies both bounds; decoding still caps names at 255.
    const record = Buffer.alloc(dirent.maximumRecord)
    const result = Buffer.alloc(8) // Both verified targets have 64-bit pointers.
    const nextEntry = () => enumeration!.symbols.readdir_r(stream, ptr(record), ptr(result))
    return withCleanup(() => {
      while (true) {
        io.duringEnumeration?.()
        const status = io.readDirectoryEntry ? io.readDirectoryEntry(nextEntry) : nextEntry()
        if (status !== 0) throw nativeFailure("readdir_r", status)
        if (read.ptr(ptr(result)) === 0) break
        const entry = ptr(record)
        const length = read.u16(entry, 16)
        if (length < dirent.minimumRecord || length > dirent.maximumRecord) throw new Error("The directory entry ABI is invalid.")
        const bytes = Buffer.from(toArrayBuffer(entry, dirent.nameOffset, Math.min(length - dirent.nameOffset, 256)))
        const end = bytes.indexOf(0)
        if (end < 0) throw new Error("The directory entry name is invalid.")
        const name = bytes.subarray(0, end).toString("utf8")
        if (name === "." || name === "..") continue
        if (!Buffer.from(name).equals(bytes.subarray(0, end)) || !accepts(name)) throw new Error("The source tree contains an unsupported entry.")
        answer.push(name)
        if (answer.length > 8192) throw new Error("The source tree exceeds its entry limit.")
      }
      return answer.sort()
    }, () => { if (enumeration!.symbols.closedir(stream) !== 0) failed("closedir") })
  }
  type Entry = { path: string; identity: SourceDirectoryIdentity; bytes?: Buffer }
  const inspect = (root: number): Entry[] => {
    const entries: Entry[] = []
    const spellings = new Set<string>()
    let total = 0, files = 0, dirs = 0, metadata = 0
    const walk = (fd: number, prefix: string, depth: number) => {
      for (const name of names(fd)) {
        const path = prefix + name
        if (spellings.has(path.toLowerCase())) throw new Error("The source tree paths collide.")
        spellings.add(path.toLowerCase())
        metadata += Buffer.byteLength(path)
        if (path.length > 4096 || metadata > 256 * 1024 || depth > 32) throw new Error("The source tree exceeds its path limit.")
        const child = openChild(fd, name, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
        withCleanup(() => {
          const stat = fstatSync(child)
          const entry: Entry = { path, identity: identity(child) }
          if (stat.isDirectory()) {
            if (++dirs > 4096) throw new Error("The source tree exceeds its directory limit.")
            entries.push(entry); walk(child, path + "/", depth + 1)
          } else if (stat.isFile()) {
            total += stat.size
            if (++files > 4096 || total > 64 * 1024 * 1024) throw new Error("The source tree exceeds its file or byte limit.")
            const bytes = Buffer.alloc(stat.size)
            let offset = 0
            while (offset < bytes.length) { const count = readSync(child, bytes, offset, bytes.length - offset, offset); if (!count) throw new Error("The source tree changed during inspection."); offset += count }
            if (readSync(child, Buffer.alloc(1), 0, 1, bytes.length) || fstatSync(child).size !== bytes.length) throw new Error("The source tree changed during inspection.")
            entries.push({ ...entry, bytes })
          } else throw new Error("The source tree contains a special file.")
        }, () => closeSync(child))
      }
    }
    walk(root, "", 1)
    return entries
  }
  const readOpened = (fd: number, byteLength: number, path: string): Buffer => {
    const bytes = Buffer.alloc(byteLength)
    let offset = 0
    while (offset < byteLength) {
      const count = readSync(fd, bytes, offset, byteLength - offset, offset)
      if (!count) throw new Error(`Source ${JSON.stringify(path)} does not match its expected length.`)
      offset += count
    }
    if (readSync(fd, Buffer.alloc(1), 0, 1, byteLength) !== 0 || fstatSync(fd).size !== byteLength) {
      throw new Error(`Source ${JSON.stringify(path)} does not match its expected length.`)
    }
    return bytes
  }
  const isSymlinkRefusal = (error: unknown): boolean => (error as { code?: unknown }).code === "ELOOP"
  const isSpecialFileRefusal = (error: unknown): boolean => ["ENXIO", "EOPNOTSUPP"].includes(String((error as { code?: unknown }).code))
  const inspectCarried = (root: number, filter: CarriedTreeFilter): InspectedCarriedTree => {
    const files: CarriedSourceFile[] = []
    const skipped: string[] = []
    let total = 0, metadata = 0, dirs = 0
    const walk = (fd: number, prefix: string, depth: number) => {
      for (const name of names(fd, carriedName)) {
        const path = prefix + name
        const listed = filter.lists(path)
        if (!listed && !filter.visits(path) && !filter.names(path)) continue
        metadata += Buffer.byteLength(path)
        if (path.length > 4096 || metadata > 256 * 1024 || depth > 32) throw new Error("The carried tree exceeds its path limit.")
        let child: number
        try { child = openChild(fd, name, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK) }
        catch (error) {
          if (isSymlinkRefusal(error)) { if (filter.names(path)) skipped.push(path); continue }
          if (!listed && isSpecialFileRefusal(error)) continue
          throw error
        }
        withCleanup(() => {
          const stat = fstatSync(child)
          if (stat.isDirectory()) {
            if (!filter.visits(path)) return
            if (++dirs > 4096) throw new Error("The carried tree exceeds its directory limit.")
            walk(child, path + "/", depth + 1)
          } else if (!listed) {
            return
          } else if (stat.isFile()) {
            total += stat.size
            if (files.length + 1 > 4096 || total > 64 * 1024 * 1024) throw new Error("The carried tree exceeds its 4,096-file / 64 MiB limit.")
            files.push(Object.freeze({ path, bytes: readOpened(child, stat.size, path), executable: (stat.mode & 0o111) !== 0 }))
          } else throw new Error(`The carried tree holds a special file: ${path}.`)
        }, () => closeSync(child))
      }
    }
    walk(root, "", 1)
    return Object.freeze({ files: Object.freeze(files), skipped: Object.freeze(skipped) })
  }
  const unlinkFile = (parent: number, name: string) => {
    if (native.symbols.unlinkat(parent, ptr(Buffer.from(component(name) + "\0")), 0) === -1) {
      const error = nativeFailure("unlinkat")
      if ((error as { code?: unknown }).code !== "ENOENT") throw error
    }
  }
  const carriedDirectory = (parent: number, name: string, create: boolean, path: string): number | undefined => {
    try { return openChild(parent, name, directoryFlags) }
    catch (error) {
      if (isSymlinkRefusal(error) || (error as { code?: unknown }).code === "ENOTDIR") throw new Error(`${path} is not a directory on the owner; a carried replace does not follow it.`)
      if ((error as { code?: unknown }).code !== "ENOENT") throw error
      if (!create) return undefined
      if (native.symbols.mkdirat(parent, ptr(Buffer.from(component(name) + "\0")), 0o755) === -1) failed("mkdirat")
      ;(io.sync ?? fsyncSync)(parent)
      return openChild(parent, name, directoryFlags)
    }
  }
  const writeCarried = (root: number, plan: CarriedWritePlan): void => {
    const within = (path: string) => plan.subtree.length === 0 ? path : `${plan.subtree}/${path}`
    const leafOf = (path: string) => within(path).split("/").at(-1)!
    const openParent = (path: string, create: boolean, owned: number[]): number | undefined => {
      const parts = within(path).split("/")
      let fd = root
      for (const [index, part] of parts.slice(0, -1).entries()) {
        const next = carriedDirectory(fd, part, create, parts.slice(0, index + 1).join("/"))
        if (next === undefined) return undefined
        owned.push(next); fd = next
      }
      return fd
    }
    const existingParent = (path: string, owned: number[]): number => {
      const parent = openParent(path, false, owned)
      if (parent === undefined) throw new CarriedTreeChangedError(within(path))
      return parent
    }
    const standingOf = (parent: number, path: string): { readonly mode: number; readonly sha256: string } | null => {
      let standing: number
      try { standing = openChild(parent, leafOf(path), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK) }
      catch (error) {
        if (isSymlinkRefusal(error)) throw new Error(`${within(path)} is a symlink on the owner; a carried replace does not follow it.`)
        if ((error as { code?: unknown }).code !== "ENOENT") throw error
        return null
      }
      return withCleanup(() => {
        const stat = fstatSync(standing)
        if (!stat.isFile()) throw new Error(`${within(path)} is not a regular file on the owner.`)
        return { mode: stat.mode & 0o777, sha256: new Bun.CryptoHasher("sha256").update(readOpened(standing, stat.size, within(path))).digest("hex") }
      }, () => closeSync(standing))
    }
    const staged: { readonly path: string; readonly incoming: string }[] = []
    const discardStaged = (): unknown[] => staged.flatMap(({ path, incoming }) => {
      try {
        withDescriptors(owned => { const parent = openParent(path, false, owned); if (parent !== undefined) unlinkFile(parent, incoming) })
        return []
      } catch (failure) { return [failure] }
    })
    const assertStanding = (path: string, expected: string | null) => withDescriptors(owned => {
      const parent = openParent(path, false, owned)
      if ((parent === undefined ? null : standingOf(parent, path)?.sha256 ?? null) !== expected) throw new CarriedTreeChangedError(within(path))
    })
    try {
      for (const [index, file] of plan.write.entries()) {
        withDescriptors(owned => {
          const parent = openParent(file.path, true, owned)!
          const mode = standingOf(parent, file.path)?.mode ?? 0o644
          const readable = mode & 0o444
          const target = file.executable ? mode | (readable >> 2) : mode & ~0o111
          const incoming = `${plan.incoming}-${index}`
          unlinkFile(parent, incoming)
          const fd = openChild(parent, incoming, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW); owned.push(fd)
          staged.push({ path: file.path, incoming })
          let offset = 0
          while (offset < file.bytes.length) { const written = (io.write ?? writeSync)(fd, Buffer.from(file.bytes.buffer, file.bytes.byteOffset, file.bytes.byteLength), offset, file.bytes.length - offset, offset); if (!written) throw new Error("A carried write made no progress."); offset += written }
          fchmodSync(fd, target)
          ;(io.sync ?? fsyncSync)(fd)
        })
      }
      for (const file of plan.write) assertStanding(file.path, file.standing)
      for (const file of plan.remove) assertStanding(file.path, file.standing)
      while (staged.length > 0) {
        const { path, incoming } = staged[0]!
        withDescriptors(owned => {
          const parent = existingParent(path, owned)
          if (rename(parent, ptr(Buffer.from(incoming + "\0")), parent, ptr(Buffer.from(component(leafOf(path)) + "\0")), 0) === -1) failed("rename")
          staged.shift()
          ;(io.sync ?? fsyncSync)(parent)
        })
      }
    } catch (error) {
      const failures = discardStaged()
      if (failures.length > 0) throw new AggregateError([error, ...failures], "The carried replace failed and its temp files were not all removed.")
      throw error
    }
    for (const { path } of plan.remove) {
      withDescriptors(owned => {
        const parent = openParent(path, false, owned)
        if (parent === undefined) return
        unlinkFile(parent, leafOf(path))
        ;(io.sync ?? fsyncSync)(parent)
      })
    }
  }
  type Custody = { parent: number; name: string; fd?: number; identity?: SourceDirectoryIdentity; entries: Map<string, Entry>; complete: boolean; removed: boolean; phase?: "ambiguous" | "released"; moveIntent?: SourceTreeMoveIntent; exchangeIntent?: SourceTreeExchangeIntent }
  const trees = new Map<OwnedSourceTree, Custody>()
  const inspected = (fd: number, entries = inspect(fd)): InspectedSourceTree => {
    const files = entries.filter(entry => entry.bytes !== undefined).map(entry => ({ path: entry.path, bytes: entry.bytes! }))
    const manifest = createStationSourceManifest(files)
    const encoded = files.map(file => ({ path: file.path, contents: file.bytes.toString("base64") }))
    return Object.freeze({ identity: identity(fd), source: decodeCapturedStationSource({ manifest, files: encoded, sourceDigest: digestEncodedStationTransferFiles(encoded) }), directories: Object.freeze(entries.filter(entry => entry.bytes === undefined).map(entry => entry.path).sort()) })
  }
  const owned = (tree: OwnedSourceTree): Custody => {
    checkOpen()
    const held = trees.get(tree)
    if (!held) throw new Error("The source tree is not owned by this filesystem.")
    return held
  }
  const assertActive = (held: Custody) => {
    if (held.phase !== undefined || held.removed || !held.complete || held.fd === undefined || held.identity === undefined) throw new Error("The source tree has no complete active custody.")
  }
  const decodeRecord = (input: RecordedSourceTree): RecordedSourceTree => {
    const bad = (): never => { throw new Error("The recorded source tree evidence is invalid.") }
    const decodeIdentity = (value: SourceDirectoryIdentity): SourceDirectoryIdentity => {
      if (!value || typeof value.device !== "string" || typeof value.inode !== "string" || !/^(0|[1-9][0-9]{0,19})$/.test(value.device) || !/^(0|[1-9][0-9]{0,19})$/.test(value.inode)) return bad()
      return Object.freeze({ device: value.device, inode: value.inode })
    }
    if (!input || typeof input.name !== "string" || !Array.isArray(input.directories) || input.directories.length > 4096) return bad()
    component(input.name)
    const source = decodeCapturedStationSource(input.source)
    let metadata = source.files.reduce((total, file) => total + Buffer.byteLength(file.path), 0)
    const directories: string[] = []
    for (const path of input.directories) {
      if (typeof path !== "string" || path.length > 4096 || path.split("/").length > 32 || path.split("/").some(part => part.length > 255 || !/^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(part) || part.toLowerCase().endsWith(".bak") || part.toLowerCase() === "node_modules")) return bad()
      metadata += Buffer.byteLength(path)
      if (metadata > 256 * 1024) return bad()
      directories.push(path)
    }
    directories.sort()
    if (new Set(directories.map(path => path.toLowerCase())).size !== directories.length) return bad()
    return Object.freeze({ parentIdentity: decodeIdentity(input.parentIdentity), name: input.name, treeIdentity: decodeIdentity(input.treeIdentity), source, directories: Object.freeze(directories) })
  }
  const checkEntries = (held: Custody, found: Entry[]) => {
    if (found.length !== held.entries.size) throw new Error("The owned source tree changed.")
    for (const entry of found) {
      const expected = held.entries.get(entry.path)
      if (!expected || !sameIdentity(entry.identity, expected.identity) || (entry.bytes === undefined) !== (expected.bytes === undefined) || (entry.bytes && !(held.complete ? entry.bytes.equals(expected.bytes!) : entry.bytes.equals(expected.bytes!.subarray(0, entry.bytes.length))))) throw new Error("The owned source tree changed.")
    }
  }
  const expectedRecord = (held: Custody): RecordedSourceTree => {
    const snapshot = inspected(held.fd!, [...held.entries.values()])
    return Object.freeze({ parentIdentity: identity(held.parent), name: held.name, treeIdentity: held.identity!, source: snapshot.source, directories: snapshot.directories })
  }
  const describe = (tree: OwnedSourceTree): RecordedSourceTree => {
    const held = owned(tree); assertActive(held)
    const current = openChild(held.parent, held.name, directoryFlags)
    withCleanup(() => { if (!sameIdentity(identity(current), held.identity!)) throw new Error("The owned source tree was replaced.") }, () => closeSync(current))
    const entries = inspect(held.fd!); checkEntries(held, entries)
    const result = inspected(held.fd!, entries)
    return Object.freeze({ parentIdentity: identity(held.parent), name: held.name, treeIdentity: result.identity, source: result.source, directories: result.directories })
  }
  const token = (held: Custody): OwnedSourceTree => { const tree = Object.freeze({ get name() { return held.name } }); trees.set(tree, held); return tree }
  const remove = (tree: OwnedSourceTree): void => {
    requireEnumeration(); checkOpen()
    const held = owned(tree)
    if (held.phase === "ambiguous" && held.exchangeIntent) throw new SourceTreeExchangeError(held.exchangeIntent, "ambiguous", new Error("The exchanged pair has not been reconciled."))
    if (held.phase === "ambiguous" && held.moveIntent) throw new SourceTreeMoveError(held.moveIntent, "ambiguous", new Error("The moved generation has not been reconciled."))
    if (held.phase !== undefined) throw new Error("The source tree's cleanup custody is unavailable.")
    if (held.removed) { (io.sync ?? fsyncSync)(held.parent); closeSync(held.parent); trees.delete(tree); return }
    if (held.fd === undefined || held.identity === undefined) throw new Error("The source tree's identity was not established; custody is retained.")
    const current = openChild(held.parent, held.name, directoryFlags)
    withCleanup(() => { if (!sameIdentity(identity(current), held.identity!)) throw new Error("The owned source tree was replaced.") }, () => closeSync(current))
    const found = inspect(held.fd)
    checkEntries(held, found)
    const unlink = (parent: number, name: string, directory: boolean) => { if (native.symbols.unlinkat(parent, ptr(Buffer.from(component(name) + "\0")), directory ? (process.platform === "darwin" ? 0x80 : 0x200) : 0) === -1) failed("unlinkat") }
    for (const entry of [...found].reverse()) {
      withDescriptors(owned => {
        const parts = entry.path.split("/"); let parent = held.fd!
        for (const part of parts.slice(0, -1)) { parent = openChild(parent, part, directoryFlags); owned.push(parent) }
        const leaf = openChild(parent, parts.at(-1)!, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); owned.push(leaf)
        if (!sameIdentity(identity(leaf), entry.identity)) throw new Error("The owned source tree changed during cleanup.")
        unlink(parent, parts.at(-1)!, entry.bytes === undefined)
        held.entries.delete(entry.path)
      })
    }
    const final = openChild(held.parent, held.name, directoryFlags)
    withCleanup(() => { if (!sameIdentity(identity(final), held.identity!)) throw new Error("The owned source tree was replaced.") }, () => closeSync(final))
    unlink(held.parent, held.name, true)
    held.removed = true
    closeSync(held.fd); held.fd = undefined
    ;(io.sync ?? fsyncSync)(held.parent)
    closeSync(held.parent); trees.delete(tree)
  }
  const retain = (fd: number): StationSourceDirectory => {
    const held = { fd, closed: false }
    const directory = Object.freeze({ close() {
      if (held.closed) return
      held.closed = true
      liveDirectories.delete(directory)
      closeSync(fd)
    } })
    directories.set(directory, held)
    liveDirectories.add(directory)
    return directory
  }
  return {
    openRoot(path) {
      checkOpen()
      if (!isAbsolute(path) || normalize(path) !== path || Buffer.byteLength(path) > 4096 || path.includes("\0")) {
        throw new Error("The source root must be a canonical absolute path.")
      }
      return withDescriptors(owned => {
        let fd = openSync("/", directoryFlags)
        owned.push(fd)
        for (const name of path.split("/").filter(Boolean)) {
          fd = openChild(fd, name, directoryFlags)
          owned.push(fd)
        }
        owned.pop()
        return retain(fd)
      })
    },
    openDirectory(parent, name) {
      return retain(openChild(descriptor(parent), name, directoryFlags))
    },
    readFile(parent, path, byteLength) {
      let fd = descriptor(parent)
      if (!Number.isSafeInteger(byteLength) || byteLength < 0 || byteLength > 64 * 1024 * 1024) {
        throw new Error("The source file length is invalid.")
      }
      if (Buffer.byteLength(path) > 4096) throw new Error("The source path is too long.")
      const parts = path.split("/").map(component)
      return withDescriptors(owned => {
        for (const part of parts.slice(0, -1)) {
          fd = openChild(fd, part, directoryFlags)
          owned.push(fd)
        }
        fd = openChild(fd, parts[parts.length - 1]!, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
        owned.push(fd)
        const before = fstatSync(fd)
        if (!before.isFile() || before.size !== byteLength) throw new Error(`Source ${JSON.stringify(path)} does not match its expected length.`)
        return readOpened(fd, byteLength, path)
      })
    },
    inspectCarriedTree(directory, filter) {
      requireEnumeration()
      return inspectCarried(descriptor(directory), filter)
    },
    writeCarriedFiles(root, plan) {
      requireEnumeration()
      writeCarried(descriptor(root), plan)
    },
    renameAbsent(from, name, to, target) {
      const fromFd = descriptor(from), toFd = descriptor(to)
      const a = Buffer.from(component(name) + "\0"), b = Buffer.from(component(target) + "\0")
      if (rename(fromFd, ptr(a), toFd, ptr(b), renameFlag) === -1) failed("renameAbsent")
    },
    identity(directory) { return identity(descriptor(directory)) },
    sync(directory) { (io.sync ?? fsyncSync)(descriptor(directory)) },
    inspectTree(directory) {
      return inspected(descriptor(directory))
    },
    createTree(parent, name, input) {
      requireEnumeration()
      const source = decodeCapturedStationSource(input), parentFd = descriptor(parent)
      const directories = new Set(source.files.flatMap(file => { const parts = file.path.split("/"); return parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join("/")) }))
      if (directories.size > 4096) throw new Error("The source tree exceeds its directory limit.")
      if ([...directories, ...source.files.map(file => file.path)].reduce((total, path) => total + Buffer.byteLength(path), 0) > 256 * 1024) throw new Error("The source tree exceeds its path limit.")
      component(name)
      const heldParent = native.symbols.openat(parentFd, ptr(Buffer.from(".\0")), directoryFlags, 0)
      if (heldParent === -1) failed("openat custody")
      if (native.symbols.mkdirat(heldParent, ptr(Buffer.from(name + "\0")), 0o700) === -1) { const error = nativeFailure("mkdirat"); return withCleanup(() => { throw error }, () => closeSync(heldParent)) }
      const held: Custody = { parent: heldParent, name, entries: new Map(), complete: false, removed: false }, tree = token(held)
      try {
        held.fd = openChild(heldParent, name, directoryFlags); held.identity = identity(held.fd)
        for (const file of source.files) {
          withDescriptors(owned => {
            let parent = held.fd!, prefix = ""
            const parts = file.path.split("/")
            for (const part of parts.slice(0, -1)) {
              const path = prefix + part
              if (!held.entries.has(path) && native.symbols.mkdirat(parent, ptr(Buffer.from(part + "\0")), 0o700) === -1) failed("mkdirat")
              parent = openChild(parent, part, directoryFlags); owned.push(parent)
              held.entries.set(path, { path, identity: identity(parent) }); prefix = path + "/"
            }
            const fd = openChild(parent, parts.at(-1)!, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW); owned.push(fd)
            const bytes = Buffer.from(file.contents, "base64")
            held.entries.set(file.path, { path: file.path, identity: identity(fd), bytes })
            let offset = 0
            while (offset < bytes.length) { const written = (io.write ?? writeSync)(fd, bytes, offset, bytes.length - offset, offset); if (!written) throw new Error("A source write made no progress."); offset += written }
            ;(io.sync ?? fsyncSync)(fd)
          })
        }
        for (const entry of [...held.entries.values()].reverse()) if (entry.bytes === undefined) withDescriptors(owned => {
          let fd = held.fd!
          for (const part of entry.path.split("/")) { fd = openChild(fd, part, directoryFlags); owned.push(fd) }
          ;(io.sync ?? fsyncSync)(fd)
        })
        ;(io.sync ?? fsyncSync)(held.fd)
        ;(io.sync ?? fsyncSync)(held.parent)
        held.complete = true
        return tree
      } catch (error) {
        try { remove(tree) } catch (cleanup) { throw new SourceTreeCreationError(tree, error, cleanup) }
        throw error
      }
    },
    describeOwnedTree: describe,
    adoptTree(parent, input) {
      requireEnumeration()
      const parentFd = descriptor(parent), record = decodeRecord(input)
      if (!sameIdentity(identity(parentFd), record.parentIdentity)) throw new Error("The recorded source parent was replaced.")
      if ([...trees.values()].some(held => held.identity && sameIdentity(held.identity, record.treeIdentity))) throw new Error("The source tree already has custody in this owner.")
      return withDescriptors(acquired => {
        const heldParent = native.symbols.openat(parentFd, ptr(Buffer.from(".\0")), directoryFlags, 0)
        if (heldParent === -1) failed("openat adoption")
        acquired.push(heldParent)
        const fd = openChild(heldParent, record.name, directoryFlags); acquired.push(fd)
        if (!sameIdentity(identity(fd), record.treeIdentity)) throw new Error("The recorded source tree was replaced.")
        const entries = inspect(fd), result = inspected(fd, entries)
        if (result.source.sourceDigest !== record.source.sourceDigest || JSON.stringify(result.directories) !== JSON.stringify(record.directories)) throw new Error("The recorded source tree changed.")
        const tree = token({ parent: heldParent, name: record.name, fd, identity: result.identity, entries: new Map(entries.map(entry => [entry.path, entry])), complete: true, removed: false })
        acquired.length = 0
        return tree
      })
    },
    moveOwnedTree(tree, parent, name) {
      requireEnumeration()
      const source = describe(tree), held = owned(tree), target = descriptor(parent)
      component(name)
      const intent: SourceTreeMoveIntent = Object.freeze({ source, destination: Object.freeze({ parentIdentity: identity(target), name }) })
      const nextParent = native.symbols.openat(target, ptr(Buffer.from(".\0")), directoryFlags, 0)
      if (nextParent === -1) failed("openat movement")
      let retained = false
      return withCleanup(() => {
        io.beforeMove?.()
        if (rename(held.parent, ptr(Buffer.from(held.name + "\0")), nextParent, ptr(Buffer.from(name + "\0")), renameFlag) === -1) failed("renameAbsent")
        held.phase = "ambiguous"; held.moveIntent = intent
        try {
          const moved = openChild(nextParent, name, directoryFlags)
          withCleanup(() => { if (!sameIdentity(identity(moved), held.identity!)) throw new Error("The moved source entry is a competitor."); checkEntries(held, inspect(moved)) }, () => closeSync(moved))
        } catch (cause) { throw new SourceTreeMoveError(intent, "ambiguous", cause) }
        const previousParent = held.parent
        held.parent = nextParent; held.name = name; held.phase = undefined; retained = true
        try {
          withCleanup(() => { (io.sync ?? fsyncSync)(previousParent); (io.sync ?? fsyncSync)(nextParent) }, () => closeSync(previousParent))
        } catch (cause) { throw new SourceTreeMoveError(intent, "moved", cause) }
        return Object.freeze({ ...source, parentIdentity: intent.destination.parentIdentity, name })
      }, () => { if (!retained) closeSync(nextParent) })
    },
    exchangeOwnedTrees(left, right) {
      requireEnumeration()
      if (left === right) throw new Error("Source exchange needs two distinct trees.")
      const a = owned(left), b = owned(right)
      assertActive(a); assertActive(b)
      const leftRecord = expectedRecord(a), rightRecord = expectedRecord(b)
      if (sameIdentity(leftRecord.treeIdentity, rightRecord.treeIdentity)) throw new Error("Source exchange needs two distinct tree identities.")
      const intent = Object.freeze({ left: leftRecord, right: rightRecord })
      const receipt = Object.freeze({
        left: Object.freeze({ ...leftRecord, parentIdentity: rightRecord.parentIdentity, name: rightRecord.name }),
        right: Object.freeze({ ...rightRecord, parentIdentity: leftRecord.parentIdentity, name: leftRecord.name }),
      })
      const binding = (held: Custody, parent: number, record: RecordedSourceTree, contents: boolean) => {
        if (!sameIdentity(identity(parent), record.parentIdentity)) throw new Error("The exchange parent changed.")
        const fd = openChild(parent, record.name, directoryFlags)
        withCleanup(() => {
          if (!sameIdentity(identity(fd), record.treeIdentity)) throw new Error("An exchange tree was replaced.")
          if (contents) checkEntries(held, inspect(fd))
        }, () => closeSync(fd))
      }
      const verify = (exchanged: boolean) => {
        const leftParent = exchanged ? b.parent : a.parent, rightParent = exchanged ? a.parent : b.parent
        const records = exchanged ? receipt : intent
        binding(a, leftParent, records.left, true); binding(b, rightParent, records.right, true)
        binding(a, leftParent, records.left, false); binding(b, rightParent, records.right, false)
      }
      a.phase = b.phase = "ambiguous"; a.exchangeIntent = b.exchangeIntent = intent
      let outcome: SourceTreeExchangeError["outcome"] = "unchanged"
      try {
        if ([leftRecord.treeIdentity, rightRecord.treeIdentity, leftRecord.parentIdentity, rightRecord.parentIdentity].some(value => value.device !== leftRecord.parentIdentity.device)) throw new Error("Source exchange requires one filesystem.")
        if ([...a.entries.values()].some(entry => entry.bytes === undefined && sameIdentity(entry.identity, rightRecord.treeIdentity)) ||
            [...b.entries.values()].some(entry => entry.bytes === undefined && sameIdentity(entry.identity, leftRecord.treeIdentity))) throw new Error("Source exchange cannot exchange an ancestor with its descendant.")
        verify(false)
        io.beforeExchange?.()
        outcome = "ambiguous"
        if (rename(a.parent, ptr(Buffer.from(a.name + "\0")), b.parent, ptr(Buffer.from(b.name + "\0")), 2) === -1) failed("renameExchange")
        io.afterExchange?.()
        verify(true)
        outcome = "exchanged"
        const failures: unknown[] = []
        for (const parent of [a.parent, b.parent]) {
          try { (io.sync ?? fsyncSync)(parent) } catch (error) { failures.push(error) }
        }
        try { verify(true) } catch (error) { outcome = "ambiguous"; failures.push(error) }
        if (failures.length === 1) throw failures[0]
        if (failures.length) throw new AggregateError(failures, "Source exchange barriers and verification failed.")
        const aParent = a.parent
        a.parent = b.parent; a.name = receipt.left.name
        b.parent = aParent; b.name = receipt.right.name
        a.phase = b.phase = undefined; a.exchangeIntent = b.exchangeIntent = undefined
        return receipt
      } catch (cause) { throw new SourceTreeExchangeError(intent, outcome, cause) }
    },
    releaseOwnedTree(tree, input) {
      const held = owned(tree)
      held.phase = "released"
      let expected: RecordedSourceTree | undefined
      try {
        if (held.removed || !held.complete || held.fd === undefined || !held.identity) throw new Error("The source tree has no complete custody to release.")
        expected = expectedRecord(held)
        const record = decodeRecord(input)
        if (held.name !== record.name || !sameIdentity(expected.parentIdentity, record.parentIdentity) || !sameIdentity(held.identity, record.treeIdentity) || expected.source.sourceDigest !== record.source.sourceDigest || JSON.stringify(expected.directories) !== JSON.stringify(record.directories)) throw new Error("The released source record does not match custody.")
        trees.delete(tree)
        withCleanup(() => (io.closeReleased ?? closeSync)(held.fd!), () => (io.closeReleased ?? closeSync)(held.parent))
      } catch (cause) { throw new SourceTreeReleaseError(expected, Object.freeze({ name: held.name, treeIdentity: held.identity }), cause) }
    },
    removeOwnedTree: remove,
    close() {
      if (closed) return
      const failures: unknown[] = []
      for (const tree of trees.keys()) {
        if (trees.get(tree)!.phase === "released") continue
        try { remove(tree) } catch (cause) { failures.push(new Error(`Source tree ${JSON.stringify(tree.name)} still requires recovery.`, { cause })) }
      }
      closed = true
      for (const directory of liveDirectories) {
        try { directory.close() } catch (error) { failures.push(error) }
      }
      liveDirectories.clear()
      for (const held of trees.values()) {
        try { if (held.fd !== undefined) closeSync(held.fd) } catch (error) { failures.push(error) }
        try { closeSync(held.parent) } catch (error) { failures.push(error) }
      }
      trees.clear()
      try { enumeration?.close() } catch (error) { failures.push(error) }
      try { native.close() } catch (error) { failures.push(error) }
      if (failures.length) throw new AggregateError(failures, "Source filesystem cleanup failed.")
    },
  }
}
