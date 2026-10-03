
import { randomUUID } from "node:crypto"
import { constants } from "node:fs"
import { open, rename, unlink } from "node:fs/promises"
import { dirname } from "node:path"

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
  beforeReplace?: () => Promise<void>,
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
    await beforeReplace?.()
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
