import { lstat, open, readFile, unlink } from "node:fs/promises"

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

/**
 * Publish the daemon's existing PID lock before any slow reconciliation.
 * Creation is exclusive, so direct launches cannot overwrite a live starter;
 * only a strict, private lock whose named process is gone can be reclaimed.
 */
export const claimDaemonLock = async (options: {
  readonly path: string
  readonly document: DaemonLockDocument
  readonly processIsAlive?: (pid: number) => boolean
}): Promise<void> => {
  const isAlive = options.processIsAlive ?? processIsAlive
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let handle: Awaited<ReturnType<typeof open>> | undefined
    let identity: { readonly device: number; readonly inode: number } | undefined
    try {
      handle = await open(options.path, "wx", 0o600)
    } catch (error) {
      if (codeOf(error) !== "EEXIST") throw error
      const before = await lstat(options.path).catch(() => undefined)
      if (
        before === undefined ||
        before.isSymbolicLink() ||
        !before.isFile() ||
        before.uid !== options.document.uid ||
        (before.mode & 0o777) !== 0o600 ||
        before.nlink !== 1 ||
        before.size > 256
      ) {
        throw lockIssue()
      }
      const existing = decodeDaemonLock(
        await readFile(options.path, "utf8").catch(() => {
          throw lockIssue()
        }),
      )
      if (existing.uid !== options.document.uid) throw lockIssue()
      if (isAlive(existing.pid)) {
        throw new Error("Another Tend daemon is already starting.")
      }
      const after = await lstat(options.path).catch(() => undefined)
      if (
        after === undefined ||
        after.dev !== before.dev ||
        after.ino !== before.ino
      ) {
        throw lockIssue()
      }
      /* Verify once more through a fresh descriptor immediately before the
         removal: a lock swapped in between the check and the unlink would
         otherwise delete a stranger's file. */
      const verified = await open(options.path, "r").catch(() => undefined)
      if (verified === undefined) throw lockIssue()
      try {
        const standing = await verified.stat()
        if (standing.dev !== before.dev || standing.ino !== before.ino) {
          throw lockIssue()
        }
      } finally {
        await verified.close().catch(() => undefined)
      }
      await unlink(options.path)
      continue
    }
    if (handle === undefined) throw lockIssue()
    const claimed = handle

    try {
      const initial = await claimed.stat()
      identity = { device: initial.dev, inode: initial.ino }
      await claimed.chmod(0o600)
      const status = await claimed.stat()
      if (
        !status.isFile() ||
        status.uid !== options.document.uid ||
        status.nlink !== 1 ||
        (status.mode & 0o777) !== 0o600
      ) {
        throw lockIssue()
      }
      await claimed.writeFile(JSON.stringify(options.document))
      await claimed.sync()
      await claimed.close()
      handle = undefined
      return
    } catch (error) {
      await claimed.close().catch(() => undefined)
      handle = undefined
      const standing = await lstat(options.path).catch(() => undefined)
      if (
        identity !== undefined &&
        standing?.dev === identity.device &&
        standing.ino === identity.inode
      ) {
        await unlink(options.path).catch(() => undefined)
      }
      throw error
    }
  }
  throw lockIssue()
}
