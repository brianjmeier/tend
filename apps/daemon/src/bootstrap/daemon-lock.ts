import { constants, type Stats } from "node:fs"
import { lstat, open, unlink } from "node:fs/promises"
import { dirname } from "node:path"

type DaemonLockDocument = {
  readonly version: 1
  readonly pid: number
  readonly uid: number
}

const lockIssue = (): Error =>
  new Error("The existing Tend daemon lock is ambiguous.")

const codeOf = (error: unknown): unknown =>
  typeof error === "object" && error !== null
    ? Reflect.get(error, "code")
    : undefined

const decodeDaemonLock = (source: string): DaemonLockDocument => {
  let value: unknown
  try {
    value = JSON.parse(source) as unknown
  } catch {
    throw lockIssue()
  }
  if (
    typeof value !== "object" ||
    value === null ||
    Object.keys(value).sort().join(",") !== "pid,uid,version" ||
    !("version" in value) ||
    value.version !== 1 ||
    !("pid" in value) ||
    !Number.isSafeInteger(value.pid) ||
    (value.pid as number) <= 0 ||
    !("uid" in value) ||
    !Number.isSafeInteger(value.uid) ||
    (value.uid as number) < 0
  ) {
    throw lockIssue()
  }
  return {
    version: 1,
    pid: value.pid as number,
    uid: value.uid as number,
  }
}

const processIsAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return codeOf(error) !== "ESRCH"
  }
}

type Identity = { readonly dev: number; readonly ino: number }
const same = (left: Identity, right: Identity): boolean => left.dev === right.dev && left.ino === right.ino
const socketIssue = (): Error => new Error("The existing Tend daemon socket is ambiguous or live.")
const statusAt = async (path: string): Promise<Stats | undefined> => {
  try { return await lstat(path) }
  catch (error) { if (codeOf(error) === "ENOENT") return undefined; throw error }
}
const privateLock = (status: Stats, uid: number): boolean => status.isFile() && !status.isSymbolicLink() &&
  status.uid === uid && (status.mode & 0o777) === 0o600 && status.nlink === 1 && status.size <= 256
const unchanged = (left: Stats, right: Stats): boolean => same(left, right) &&
  left.uid === right.uid && left.mode === right.mode && left.nlink === right.nlink &&
  left.size === right.size && left.mtimeMs === right.mtimeMs && left.ctimeMs === right.ctimeMs

// Read only a proved regular file through its held, no-follow descriptor.
const readLock = async (path: string, expected: Stats, uid: number): Promise<string> => {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const before = await handle.stat()
    if (!privateLock(before, uid) || !unchanged(before, expected)) throw lockIssue()
    const source = await handle.readFile("utf8")
    const after = await handle.stat()
    const named = await statusAt(path)
    if (!unchanged(before, after) || named === undefined || !unchanged(after, named)) throw lockIssue()
    return source
  } finally { await handle.close() }
}

export const claimDaemonLock = async (options: {
  readonly path: string
  readonly document: DaemonLockDocument
  readonly processIsAlive?: (pid: number) => boolean
  readonly socketPath?: string
  readonly socketIsInactive?: (path: string) => Promise<boolean>
}): Promise<void> => {
  const isAlive = options.processIsAlive ?? processIsAlive
  const socketPath = options.socketPath
  if (socketPath !== undefined && (!socketPath.startsWith("/") || options.path !== `${socketPath}.lock`)) throw socketIssue()
  const parent = socketPath === undefined ? undefined : await lstat(dirname(socketPath))
  if (parent !== undefined && (!parent.isDirectory() || parent.isSymbolicLink() ||
      parent.uid !== options.document.uid || (parent.mode & 0o777) !== 0o700)) throw socketIssue()
  const capturedSocket = socketPath === undefined ? undefined : await statusAt(socketPath)
  const privateSocket = (status: Stats): boolean => status.isSocket() && !status.isSymbolicLink() &&
    status.uid === options.document.uid && status.nlink === 1 &&
    [(0o600), (0o700)].includes(status.mode & 0o777)
  if (capturedSocket !== undefined && !privateSocket(capturedSocket)) throw socketIssue()
  let deadOwner: DaemonLockDocument | undefined
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let handle: Awaited<ReturnType<typeof open>>
    try {
      handle = await open(options.path, "wx", 0o600)
    } catch (error) {
      if (codeOf(error) !== "EEXIST") throw error
      const before = await statusAt(options.path)
      if (before === undefined || !privateLock(before, options.document.uid)) throw lockIssue()
      const source = await readLock(options.path, before, options.document.uid)
      const existing = decodeDaemonLock(source)
      if (existing.uid !== options.document.uid) throw lockIssue()
      if (isAlive(existing.pid)) throw new Error("Another Tend daemon is already starting.")
      if (await readLock(options.path, before, options.document.uid) !== source) throw lockIssue()
      await unlink(options.path)
      deadOwner = existing
      continue
    }
    const claimed = handle
    let identity: Stats | undefined
    let closed = false
    const ownSource = JSON.stringify(options.document)
    try {
      identity = await claimed.stat()
      await claimed.chmod(0o600)
      if (!privateLock(await claimed.stat(), options.document.uid)) throw lockIssue()
      await claimed.writeFile(ownSource)
      await claimed.sync()
      await claimed.close()
      closed = true
      const committed = await statusAt(options.path)
      if (committed === undefined || !same(committed, identity) ||
          await readLock(options.path, committed, options.document.uid) !== ownSource) throw lockIssue()
      if (socketPath !== undefined) {
        const assertClaim = async (): Promise<void> => {
          const currentParent = await lstat(dirname(socketPath))
          if (parent === undefined || !same(currentParent, parent) || !currentParent.isDirectory() ||
              currentParent.isSymbolicLink() || currentParent.uid !== options.document.uid ||
              (currentParent.mode & 0o777) !== 0o700) throw socketIssue()
          if (await readLock(options.path, committed, options.document.uid) !== ownSource) throw lockIssue()
        }
        await assertClaim()
        const standing = await statusAt(socketPath)
        if (standing !== undefined) {
          if (deadOwner === undefined || capturedSocket === undefined || !unchanged(standing, capturedSocket) ||
              !privateSocket(standing) || options.socketIsInactive === undefined) throw socketIssue()
          if (isAlive(deadOwner.pid) || !await options.socketIsInactive(socketPath)) throw socketIssue()
          await assertClaim()
          if (isAlive(deadOwner.pid)) throw socketIssue()
          const finalSocket = await statusAt(socketPath)
          if (finalSocket !== undefined) {
            if (!privateSocket(finalSocket) || !unchanged(finalSocket, capturedSocket)) throw socketIssue()
            await unlink(socketPath)
          }
        }
      }
      return
    } catch (primary) {
      const failures: unknown[] = []
      if (!closed) { try { await claimed.close() } catch (error) { failures.push(error) } }
      try {
        const standing = await statusAt(options.path)
        if (identity !== undefined && standing !== undefined && same(standing, identity) &&
            privateLock(standing, options.document.uid) &&
            await readLock(options.path, standing, options.document.uid) === ownSource) await unlink(options.path)
      } catch (error) { failures.push(error) }
      if (failures.length > 0) throw new AggregateError([primary, ...failures], "Daemon lock claim and cleanup failed.")
      throw primary
    }
  }
  throw lockIssue()
}
