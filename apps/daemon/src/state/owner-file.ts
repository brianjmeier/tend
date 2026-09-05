/**
 * One atomic file write: a private temp beside the target (created
 * exclusively, never through a symlink), fsynced, chmodded past the umask,
 * renamed into place; the temp never outlives a failure.
 */

import { randomUUID } from "node:crypto"
import { constants } from "node:fs"
import { open, rename, unlink } from "node:fs/promises"
import { dirname } from "node:path"

/** The replacement is visible, but its crash durability is unconfirmed.
 * Callers must reconcile it before accepting further writes. */
export class OwnerFileCommitUncertainError extends Error {
  constructor(path: string, cause: unknown) {
    super(`The replacement at ${path} could not be confirmed durable.`, { cause })
    this.name = "OwnerFileCommitUncertainError"
  }
}

type DirectoryHandle = Pick<Awaited<ReturnType<typeof open>>, "sync" | "close">

export const syncOwnerDirectory = async (
  path: string,
  openDirectory: (path: string) => Promise<DirectoryHandle> =
    (directoryPath) => open(directoryPath, constants.O_RDONLY),
): Promise<void> => {
  let directory: DirectoryHandle | undefined
  try {
    directory = await openDirectory(path)
    await directory.sync()
  } finally {
    await directory?.close()
  }
}

export const writeOwnerFile = async (
  path: string,
  contents: string,
  mode: number,
  syncDirectory: typeof syncOwnerDirectory = syncOwnerDirectory,
): Promise<void> => {
  const temporaryPath = `${path}.${randomUUID()}.tmp`
  let file: Awaited<ReturnType<typeof open>> | undefined
  try {
    file = await open(
      temporaryPath,
      constants.O_CREAT |
        constants.O_EXCL |
        constants.O_NOFOLLOW |
        constants.O_WRONLY,
      mode,
    )
    await file.writeFile(contents, "utf8")
    await file.chmod(mode)
    await file.sync()
    await file.close()
    file = undefined
    await rename(temporaryPath, path)
    try {
      await syncDirectory(dirname(path))
    } catch (error) {
      throw new OwnerFileCommitUncertainError(path, error)
    }
  } finally {
    await file?.close().catch(() => {})
    await unlink(temporaryPath).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error
      },
    )
  }
}
