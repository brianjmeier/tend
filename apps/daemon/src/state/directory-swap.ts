import { mkdir, rename, rm } from "node:fs/promises"
import { dirname, join } from "node:path"
import { syncOwnerDirectory, type writeOwnerFile } from "./owner-file"

type IsPresent = (path: string) => Promise<boolean>

export const recoverDirectorySwap = async (directory: string, isPresent: IsPresent): Promise<void> => {
  const next = `${directory}.next`
  if (!await isPresent(directory) && await isPresent(next)) {
    await rename(next, directory)
    await syncOwnerDirectory(dirname(directory))
  }
  await rm(next, { recursive: true, force: true })
  await rm(`${directory}.old`, { recursive: true, force: true })
}

export const stageDirectorySwap = async (
  directory: string,
  files: readonly { readonly name: string; readonly text: string }[],
  write: typeof writeOwnerFile,
): Promise<void> => {
  const next = `${directory}.next`
  try {
    await rm(next, { recursive: true, force: true })
    await mkdir(next, { mode: 0o700 })
    for (const file of files) await write(join(next, file.name), file.text, 0o600)
    await syncOwnerDirectory(next)
  } catch (error) {
    await rm(next, { recursive: true, force: true })
    throw error
  }
}

export const commitDirectorySwap = async (directory: string, isPresent: IsPresent): Promise<void> => {
  if (await isPresent(directory)) await rename(directory, `${directory}.old`)
  await rename(`${directory}.next`, directory)
  await syncOwnerDirectory(dirname(directory))
}

export const finishDirectorySwap = (directory: string): Promise<void> =>
  rm(`${directory}.old`, { recursive: true, force: true })
