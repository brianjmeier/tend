#!/usr/bin/env bun
/** Reviewed one-time cache-source migration, run with the pinned general Bun
 * executable. Dry-run is read-only; apply needs a fresh private backup. */

import { createHash } from "node:crypto"
import { constants } from "node:fs"
import { homedir } from "node:os"
import { lstat, open, readFile, readdir, realpath } from "node:fs/promises"
import { basename, dirname, isAbsolute, join } from "node:path"

import { isRemoteMachineId } from "../../apps/daemon/src/machines/machine-id"
import { TEND_BUILD_ID } from "../../packages/protocol/src/wire-vocabulary"
import { proveStoppedPiService } from "./migrate-pi-programs"
import { applyOfflinePiCacheMigration, inspectOfflinePiCacheMigration, type CacheActiveSourceProof } from "./pi-cache-file-migration-offline"
import { PINNED_OLD_SOURCE_SHA256, type PiCacheFileMigrationIntent } from "./pi-cache-file-migration"

type OperatorPlan = { version: 1; buildId: string; machineId: string; stateSha256: string; intent: PiCacheFileMigrationIntent; activeSources: Record<string, CacheActiveSourceProof> }
const ROOT = join(homedir(), ".local", "share", "dev.michiadas.tend")
const STATE = join(ROOT, "state")
const BUN = "/nix/store/a9gabjjwk0617csjlgm5f6gz5fv9jq11-bun-1.3.2/bin/bun"
const BUN_SHA = "a0db30fcf491c85f41ddd82286e3c3e20caed5f36b2d356a4c5f25a5012022d4"
const hex = /^[0-9a-f]{64}$/
const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex")

/** A stopped unit and absent socket do not exclude an orphaned Pi writer.
 * Inspect every same-user command line. Linux may deny environ for unrelated
 * user-manager processes, while Tend's Pi launch leaves its RPC and wrapper
 * identity in cmdline. Other agents may legitimately retain TEND_SOCKET. */
export const proveNoOrphanPiChildren = async (procRoot = "/proc"): Promise<void> => {
  const uid = process.getuid?.()
  if (uid === undefined) throw new Error("The Pi child scan requires a Unix user.")
  for (const name of await readdir(procRoot)) {
    if (!/^[1-9][0-9]*$/.test(name) || Number(name) === process.pid) continue
    const home = join(procRoot, name)
    try {
      const processEntry = await lstat(home)
      if (!processEntry.isDirectory() || processEntry.uid !== uid) continue
      const command = await readFile(join(home, "cmdline"))
      if (command.byteLength > 1024 * 1024) throw new Error("A same-user command line exceeds the Pi child-scan bound.")
      if (command.byteLength === 0) {
        const status = await readFile(join(home, "status"), "utf8")
        if (!/^State:\s+Z\b/m.test(status)) throw new Error("A same-user process has no readable command line.")
        continue // A zombie cannot write a transcript.
      }
      const argv = new TextDecoder("utf-8", { fatal: true }).decode(command).split("\0").filter(Boolean)
      const rpcMode = argv.some((arg, index) => (arg === "--mode" && argv[index + 1] === "rpc") || arg === "--mode=rpc")
      const session = argv.some((arg) => arg === "--session" || arg.startsWith("--session="))
      const wrapper = argv.some((arg) => arg === "tend-shell-pi" || arg === "tend-devbox-pi" ||
        (arg.includes("--mode rpc") && arg.includes("--session") && arg.includes("tend-shell-pi")))
      const retiredSource = argv.some((arg) => arg.includes("litellm-models.js") || arg.includes(PINNED_OLD_SOURCE_SHA256))
      if ((rpcMode && session) || wrapper || retiredSource) throw new Error("A same-user Pi writer or retired extension process survived daemon stop.")
      const after = await lstat(home)
      if (after.dev !== processEntry.dev || after.ino !== processEntry.ino || after.uid !== uid) {
        throw new Error("A same-user process changed identity during the Pi child scan.")
      }
    } catch (error) {
      if (["ENOENT", "ESRCH"].includes((error as NodeJS.ErrnoException).code ?? "")) continue
      throw error
    }
  }
}

const proveStoppedWithChildren = async (): Promise<void> => {
  await proveStoppedPiService()
  await proveNoOrphanPiChildren()
}

const reviewedBytes = async (path: string, expectedSha: string, maxBytes: number): Promise<Buffer> => {
  if (!isAbsolute(path) || !hex.test(expectedSha)) throw new Error("A reviewed cache artifact path or digest is invalid.")
  const before = await lstat(path)
  if (!before.isFile() || before.isSymbolicLink() || before.uid !== process.getuid?.() || before.nlink !== 1 ||
    (before.mode & 0o777) !== 0o600 || before.size === 0 || before.size > maxBytes) throw new Error("A reviewed cache artifact is unsafe.")
  const handle = await open(path, constants.O_NOFOLLOW | constants.O_RDONLY)
  try {
    const opened = await handle.stat()
    if (opened.dev !== before.dev || opened.ino !== before.ino || opened.size !== before.size) throw new Error("A reviewed cache artifact changed before read.")
    const bytes = await handle.readFile()
    const after = await handle.stat(), standing = await lstat(path)
    if (bytes.length !== before.size || after.dev !== before.dev || after.ino !== before.ino ||
      after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs ||
      standing.dev !== before.dev || standing.ino !== before.ino || sha(bytes) !== expectedSha) throw new Error("A reviewed cache artifact changed during read.")
    return bytes
  } finally { await handle.close() }
}

const proveRuntime = async (bundleSha: string): Promise<void> => {
  if (!hex.test(bundleSha) || Bun.version !== "1.3.2" || await realpath(process.execPath) !== BUN) throw new Error("Cache migration requires the reviewed Bun 1.3.2 runtime.")
  const runtime = await lstat(BUN)
  if (!runtime.isFile() || runtime.isSymbolicLink() || runtime.uid !== 0 || runtime.nlink !== 1 ||
    (runtime.mode & 0o777) !== 0o555 || runtime.size !== 105_184_792 || sha(await readFile(BUN)) !== BUN_SHA) {
    throw new Error("The reviewed Bun executable changed.")
  }
  await reviewedBytes(import.meta.path, bundleSha, 8 * 1024 * 1024)
}

const parsePlan = (bytes: Uint8Array): OperatorPlan => {
  const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as OperatorPlan
  if (value === null || typeof value !== "object" || value.version !== 1 || value.buildId !== TEND_BUILD_ID ||
    !isRemoteMachineId(value.machineId) || !hex.test(value.stateSha256) || value.intent === null || typeof value.intent !== "object" ||
    value.activeSources === null || typeof value.activeSources !== "object") throw new Error("The cache migration plan is invalid or names another build.")
  return value
}

export const runPiCacheMigrationCli = async (argv: readonly string[]): Promise<void> => {
  if (argv[0] === "--runtime-probe") {
    if (argv.length !== 3 || argv[1] !== "--bundle-sha" || argv[2] === undefined) throw new Error("Use --runtime-probe --bundle-sha <sha256>.")
    await proveRuntime(argv[2])
    console.log(JSON.stringify({ status: "runtime-ready", bunVersion: Bun.version }))
    return
  }
  if ((argv.length !== 6 && argv.length !== 10) || argv[0] !== "--plan" || argv[2] !== "--plan-sha" || argv[4] !== "--bundle-sha" ||
    (argv.length === 10 && (argv[6] !== "--apply" || argv[7] !== "yes" || argv[8] !== "--backup" || argv[9] === undefined))) {
    throw new Error("Use --plan <private plan> --plan-sha <sha256> --bundle-sha <sha256> [--apply yes --backup <fresh path>].")
  }
  const planPath = argv[1]!, planSha = argv[3]!
  await proveRuntime(argv[5]!)
  const plan = parsePlan(await reviewedBytes(planPath, planSha, 1024 * 1024))
  const input = { stateDirectory: STATE, expectedBuildId: plan.buildId, expectedStateSha256: plan.stateSha256,
    expectedMachineId: plan.machineId, intent: plan.intent, activeSources: plan.activeSources, proveStopped: proveStoppedWithChildren }
  if (argv.length === 6) {
    const checked = await inspectOfflinePiCacheMigration(input)
    console.log(JSON.stringify({ status: "dry-run", oldSha256: checked.oldSha256, newSha256: checked.nextSha256,
      receiptBytes: checked.receiptBytes, count: checked.plan.count, inventory: checked.plan.inventory,
      rawScripts: checked.plan.rawInventory }, null, 2))
    return
  }
  const backupDirectory = argv[9]!
  if (!isAbsolute(backupDirectory) || dirname(backupDirectory) !== ROOT || !basename(backupDirectory).startsWith("pi-cache-backup-")) {
    throw new Error("The cache backup must be a fresh private sibling of state.")
  }
  const result = await applyOfflinePiCacheMigration({ ...input, backupDirectory })
  console.log(JSON.stringify({ status: result.status, backupDirectory, count: result.receipt.count, newSha256: result.receipt.newSha256 }, null, 2))
}

if (import.meta.main) {
  await runPiCacheMigrationCli(Bun.argv.slice(2)).catch((error: unknown) => {
    console.error(`[tend pi cache migration] ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  })
}
