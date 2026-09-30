import { afterAll } from "bun:test"
import { mkdtempSync } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

/** A test file's temporary directories, removed once the file's tests end.
 *  Call it at a test file's top level so the removal belongs to that file. */
export const temporaryDirectories = () => {
  const created: string[] = []
  afterAll(async () => {
    await Promise.all(created.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
  })
  return {
    create: async (prefix: string): Promise<string> => {
      const directory = await mkdtemp(join(tmpdir(), prefix))
      created.push(directory)
      return directory
    },
    createSync: (prefix: string): string => {
      const directory = mkdtempSync(join(tmpdir(), prefix))
      created.push(directory)
      return directory
    },
  }
}
