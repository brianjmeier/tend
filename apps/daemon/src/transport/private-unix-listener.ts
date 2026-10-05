/** A private, unpublished birth socket is normalized before its canonical
 * name exists. Native listener shutdown never addresses the canonical path. */
import { chmod, link, lstat, mkdtemp, rmdir, unlink } from "node:fs/promises"
import { dirname, join, sep } from "node:path"
import type { DaemonScope } from "../runtime/daemon-runtime"

type Identity = Readonly<{ dev: number; ino: number }>
const same = (left: Identity, right: Identity): boolean => left.dev === right.dev && left.ino === right.ino
const refused = (): Error => new Error("The private daemon socket publication was refused.")
const missing = (error: unknown): boolean => (error as NodeJS.ErrnoException)?.code === "ENOENT"

export const preparePrivateUnixSocketPublication = async (input: {
  readonly scope: DaemonScope
  readonly socketPath: string
  readonly stopListener: () => Promise<void>
}) => {
  const uid = process.getuid?.()
  if (uid === undefined || !input.scope.accepting || !input.socketPath.startsWith("/")) throw refused()
  const parent = dirname(input.socketPath)
  let directory: string | undefined
  let directoryIdentity: Identity | undefined
  let birthPath: string | undefined
  let birth: Identity | undefined
  let published: Identity | undefined
  let publishing: Promise<void> | undefined
  let closing: Promise<void> | undefined
  const prepared = Promise.withResolvers<void>()
  const removeOwned = async (path: string, identity: Identity | undefined): Promise<void> => {
    if (identity === undefined) return
    const current = await lstat(path).catch(error => { if (missing(error)) return undefined; throw error })
    if (current === undefined || !same(current, identity)) return
    await unlink(path).catch(error => { if (!missing(error)) throw error })
  }
  const close = (): Promise<void> => closing ??= (async () => {
    await prepared.promise
    // Publication owns its primary failure; cleanup joins its settlement before
    // inspecting names so a late link cannot escape the drain.
    if (publishing !== undefined) await Promise.allSettled([publishing])
    const failures: unknown[] = []
    try { await input.stopListener() } catch (error) { failures.push(error) }
    const outcomes = await Promise.allSettled([removeOwned(input.socketPath, published),
      ...(birthPath === undefined ? [] : [removeOwned(birthPath, birth)])])
    failures.push(...outcomes.flatMap(outcome => outcome.status === "rejected" ? [outcome.reason] : []))
    try {
      if (directory !== undefined && directoryIdentity !== undefined) {
        const current = await lstat(directory).catch(error => { if (missing(error)) return undefined; throw error })
        if (current !== undefined && same(current, directoryIdentity)) await rmdir(directory)
      }
    } catch (error) { if (!missing(error)) failures.push(error) }
    if (failures.length > 0) throw new AggregateError(failures, "Private daemon socket cleanup failed.")
  })()
  input.scope.own(close)
  let parentIdentity
  try {
    parentIdentity = await lstat(parent)
    if (!parentIdentity.isDirectory() || parentIdentity.isSymbolicLink() ||
        parentIdentity.uid !== uid || (parentIdentity.mode & 0o777) !== 0o700 || !input.scope.accepting) throw refused()
    // A six-character private directory keeps the birth address no longer
    // than the normal tend.sock address, including on Darwin's Unix limit.
    directory = await mkdtemp(parent + sep)
    const status = await lstat(directory)
    directoryIdentity = { dev: status.dev, ino: status.ino }
    if (!status.isDirectory() || status.isSymbolicLink() || status.uid !== uid ||
        (status.mode & 0o777) !== 0o700 || !input.scope.accepting) throw refused()
    birthPath = join(directory, "s")
  } finally { prepared.resolve() }
  const privateDirectoryPath = directory
  const privateDirectoryIdentity = directoryIdentity
  const sourcePath = birthPath
  return {
    birthPath: sourcePath,
    publish: (): Promise<void> => publishing ??= (async () => {
      if (!input.scope.accepting) throw refused()
      const source = await lstat(sourcePath)
      if (!source.isSocket() || source.isSymbolicLink() || source.uid !== uid || source.nlink !== 1) throw refused()
      birth = { dev: source.dev, ino: source.ino }
      const privateDirectory = await lstat(privateDirectoryPath)
      if (!same(privateDirectory, privateDirectoryIdentity) || privateDirectory.isSymbolicLink() ||
          privateDirectory.uid !== uid || (privateDirectory.mode & 0o777) !== 0o700) throw refused()
      // This address is still private and unpublished; canonical/live
      // endpoints are never chmod targets.
      await chmod(sourcePath, 0o600)
      const normalized = await lstat(sourcePath)
      if (!same(normalized, birth) || !normalized.isSocket() || normalized.isSymbolicLink() ||
          normalized.uid !== uid || normalized.nlink !== 1 || (normalized.mode & 0o777) !== 0o600) throw refused()
      const parentNow = await lstat(parent)
      if (!same(parentNow, parentIdentity) || parentNow.isSymbolicLink() ||
          parentNow.uid !== uid || (parentNow.mode & 0o777) !== 0o700 || !input.scope.accepting) throw refused()
      // Hard-link publication is atomic and refuses any existing canonical
      // endpoint. Removing the birth name leaves one canonical socket inode.
      await link(sourcePath, input.socketPath)
      published = birth
      const canonical = await lstat(input.socketPath)
      if (!same(canonical, published) || !canonical.isSocket() || canonical.isSymbolicLink() ||
          canonical.uid !== uid || (canonical.mode & 0o777) !== 0o600) throw refused()
      await removeOwned(sourcePath, birth)
      await rmdir(privateDirectoryPath)
      const finalSocket = await lstat(input.socketPath)
      if (!same(finalSocket, published) || !finalSocket.isSocket() || finalSocket.isSymbolicLink() ||
          finalSocket.uid !== uid || finalSocket.nlink !== 1 || (finalSocket.mode & 0o777) !== 0o600 ||
          !input.scope.accepting) throw refused()
    })(),
  }
}
