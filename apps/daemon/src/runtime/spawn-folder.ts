import { statSync } from "node:fs"

export type FolderExists = (path: string) => boolean

export const directoryExists: FolderExists = path => statSync(path, { throwIfNoEntry: false })?.isDirectory() === true

export class MissingSpawnFolder extends Error {
  constructor(readonly folder: string, readonly role: string) {
    super(`the ${role} ${folder} does not exist`)
  }
}

const codeOf = (error: unknown): unknown =>
  typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined

export const spawnInFolder = <T>(input: {
  readonly cwd: string
  readonly role: string
  readonly folderExists: FolderExists
  readonly spawn: () => T
}): T => {
  try {
    return input.spawn()
  } catch (error) {
    if (codeOf(error) === "ENOENT" && !input.folderExists(input.cwd)) throw new MissingSpawnFolder(input.cwd, input.role)
    throw error
  }
}
