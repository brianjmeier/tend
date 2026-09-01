/**
 * One atomic file write: a private temp beside the target (created
 * exclusively, never through a symlink), fsynced, chmodded past the umask,
 * renamed into place; the temp never outlives a failure.
 */

import { randomUUID } from "node:crypto"
import { constants } from "node:fs"
import { open, rename, unlink } from "node:fs/promises"
import { dirname } from "node:path"

export const syncOwnerDirectory = async (path: string): Promise<void> => {
  let directory: Awaited<ReturnType<typeof open>> | undefined
  try {
    directory = await open(path, constants.O_RDONLY)
    await directory.sync()
  } catch (error) {
    if (
      !["EISDIR", "EPERM", "EINVAL"].includes(
        (error as NodeJS.ErrnoException).code ?? "",
      )
    ) {
      throw error
    }
  } finally {
    await directory?.close()
  }
}

export const writeOwnerFile = async (
  path: string,
  contents: string,
  mode: number,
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
    await file.sync()
    await file.chmod(mode)
    await file.close()
    file = undefined
    await rename(temporaryPath, path)
    await syncOwnerDirectory(dirname(path))
  } finally {
    await file?.close().catch(() => {})
    await unlink(temporaryPath).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error
      },
    )
  }
}
