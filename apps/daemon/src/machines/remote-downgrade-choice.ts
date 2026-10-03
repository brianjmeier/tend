
import { readFile, unlink } from "node:fs/promises"
import { join } from "node:path"

import { isBuildIdentity } from "../../../../packages/protocol/src/wire-vocabulary"
import type { DowngradeChoice } from "./machine-provisioner"

const safeSegment = (machineId: string): string =>
  machineId.replace(/[^A-Za-z0-9@._-]/g, "_").replace(/^\.\.$/, "_")

export const downgradeChoiceFor = (
  stateDirectory: string,
  machineId: string,
): DowngradeChoice => {
  const path = join(stateDirectory, "machines", safeSegment(machineId), "downgrade")
  return {
    path,
    read: async () => {
      let contents: string
      try {
        contents = await readFile(path, "utf8")
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return undefined
        throw error
      }
      const chosen = contents.trim()
      return isBuildIdentity(chosen) ? chosen : undefined
    },
    consume: async () => {
      try {
        await unlink(path)
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return
        throw error
      }
    },
  }
}
