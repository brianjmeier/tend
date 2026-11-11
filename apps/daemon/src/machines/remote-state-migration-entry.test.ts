import { testClock } from "../../../../packages/protocol/src/test-clock"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises"
import { join } from "node:path"

import {
  REMOTE_STATE_MIGRATION_CONFLICT_EXIT,
  REMOTE_STATE_MIGRATION_MODE_FLAG,
} from "./remote-state-migration-entry"
import { createRemoteUserServicePlan } from "./remote-user-service"
import { openStateWriter } from "../state/state-writer"
import { homeGardenAsShipped } from "../state/state-document"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const runSidecar = async (
  argv: readonly string[],
): Promise<{ exitCode: number; stdout: string; stderr: string }> => {
  const directory = await temporary.create("tend-entry-bundle-")
  const bundle = join(directory, "daemon.mjs")
  try {
    const build = spawnSync(process.execPath, [
      "build", new URL("../bootstrap/sidecar-entry.ts", import.meta.url).pathname,
      "--target=bun", "--format=esm", "--minify", "--outfile", bundle,
    ], { encoding: "utf8" })
    if (build.error !== undefined) throw build.error
    if (build.status !== 0) throw new Error(`The migration test could not build the sidecar bundle: ${build.stderr}`)
    const child = spawnSync(process.execPath, [bundle, ...argv], {
      encoding: "utf8",
    })
    if (child.error !== undefined) throw child.error
    return {
      exitCode: child.status ?? 1,
      stdout: child.stdout,
      stderr: child.stderr,
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

const createWorld = async () => {
  const legacy = await mkdtemp("/tmp/tend-migration-entry-")
  const remoteHome = await temporary.create("tend-entry-home-")
  const remoteUid = String((await stat(remoteHome)).uid)
  const service = createRemoteUserServicePlan({
    remoteUid,
    remoteHome,
    machineId: "brian@dev.internal",
  })
  await chmod(legacy, 0o700)
  await mkdir(service.daemon.root, { recursive: true, mode: 0o700 })
  await chmod(service.daemon.root, 0o700)
  return { legacy, remoteHome, remoteUid, service }
}

describe("packaged remote-state migration mode", () => {
  test("the sidecar publishes state without entering daemon startup", async () => {
    const world = await createWorld()
    try {
      const result = await runSidecar([
        REMOTE_STATE_MIGRATION_MODE_FLAG,
        world.remoteUid,
        world.legacy,
        world.service.daemon.stateDirectory,
        "a".repeat(32),
        world.legacy,
      ])

      expect(result.exitCode).toBe(0)
      const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"),
        stateDirectory: world.service.daemon.stateDirectory,
      })
      try {
        expect(writer.current()).toEqual({
          revision: 0,
          homeGarden: homeGardenAsShipped(), gardens: [],
          stations: [],
          archived: [],
          invocations: {},
          retainedInvocations: [],
          requests: [],
        })
      } finally {
        await writer.close()
      }
      expect(
        await readFile(
          world.service.service.migrationReceipt.path,
          "utf8",
        ),
      ).toBe(world.service.service.migrationReceipt.text)
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
    }
  })

  test("a receipt without state exits as conflict and preserves both sides", async () => {
    const world = await createWorld()
    const receipt = world.service.service.migrationReceipt
    try {
      await writeFile(receipt.path, receipt.text, { mode: 0o600 })
      const result = await runSidecar([
        REMOTE_STATE_MIGRATION_MODE_FLAG,
        world.remoteUid,
        world.legacy,
        world.service.daemon.stateDirectory,
        "b".repeat(32),
        world.legacy,
      ])

      expect(result.exitCode).toBe(REMOTE_STATE_MIGRATION_CONFLICT_EXIT)
      expect(await readFile(receipt.path, "utf8")).toBe(receipt.text)
      expect((await lstat(world.legacy)).isDirectory()).toBe(true)
      await expect(lstat(world.service.daemon.stateDirectory)).rejects.toMatchObject({
        code: "ENOENT",
      })
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
    }
  })
})

let runtime: ReturnType<typeof createDaemonRuntime>
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())
