/**
 * The person's explicit downgrade choice for one machine (CS-04).
 *
 * A remote daemon newer than this build is adopted, never replaced, and the
 * skew sentence names this file. Writing the remote's exact build here and
 * reconnecting is the whole ritual: the provisioner reads it at every
 * deployment, downgrades only when the content names the build it saw, and
 * the choice stays where the machine's other state lives. Anything else in
 * the file is no choice at all.
 *
 * A choice is spent by the attempt it authorizes: the provisioner consumes
 * the file the moment it decides to downgrade, so one act of writing it is
 * one downgrade. A standing file would re-arm the downgrade at every
 * reconnect — the two-desktop ping-pong the audit found, now on purpose —
 * and a downgrade that fails would be retried at every reconnect, each
 * attempt a readiness bound long.
 */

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
