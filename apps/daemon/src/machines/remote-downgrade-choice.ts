import { mkdir, readFile, unlink } from "node:fs/promises"
import { join } from "node:path"

import { isBuildIdentity } from "../../../../packages/protocol/src/wire-vocabulary"
import { writeOwnerFile } from "../state/owner-file"
import type { DowngradeChoice } from "./machine-provisioner"

const safeSegment = (machineId: string): string =>
  machineId.replace(/[^A-Za-z0-9@._-]/g, "_").replace(/^\.\.$/, "_")

export type MachineBuildRecord = DowngradeChoice & Readonly<{
  lastRemoteBuild(): Promise<string | undefined>
  choose(buildId: string): Promise<void>
}>

const readBuild = async (path: string): Promise<string | undefined> => {
  let contents: string
  try {
    contents = await readFile(path, "utf8")
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return undefined
    throw error
  }
  const build = contents.trim()
  return isBuildIdentity(build) ? build : undefined
}

export const downgradeChoiceFor = (
  stateDirectory: string,
  machineId: string,
): MachineBuildRecord => {
  const directory = join(stateDirectory, "machines", safeSegment(machineId))
  const path = join(directory, "downgrade")
  const remoteBuildPath = join(directory, "remote-build")
  const writeBuild = async (target: string, buildId: string): Promise<void> => {
    if (!isBuildIdentity(buildId)) throw new Error(`${buildId} is not a build identity.`)
    await mkdir(directory, { recursive: true, mode: 0o700 })
    await writeOwnerFile(target, `${buildId}\n`, 0o600)
  }
  return {
    path,
    read: () => readBuild(path),
    consume: async () => {
      try {
        await unlink(path)
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return
        throw error
      }
    },
    noteRemoteBuild: (buildId) => writeBuild(remoteBuildPath, buildId),
    lastRemoteBuild: () => readBuild(remoteBuildPath),
    choose: (buildId) => writeBuild(path, buildId),
  }
}
