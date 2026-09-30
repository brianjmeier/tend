#!/usr/bin/env bun
/** The reviewed operator entry for one stopped alpha.48 devbox. Bundle this
 * file and the authored-program module separately; run with the exact
 * Nix-store Bun 1.3.2 binary, never active/runtime or a login-PATH bun. */

import { createHash } from "node:crypto"
import { constants } from "node:fs"
import { homedir } from "node:os"
import { lstat, open, readFile, realpath } from "node:fs/promises"
import { basename, dirname, isAbsolute, join } from "node:path"
import { pathToFileURL } from "node:url"

import type { AgentProgram } from "../../packages/tend/src/index"
import { isRemoteMachineId } from "../../apps/daemon/src/machines/machine-id"
import { TEND_BUILD_ID } from "../../packages/protocol/src/wire-vocabulary"
import { applyOfflinePiMigration, inspectOfflinePiMigration, type ActivePiSourceProof } from "./pi-program-migration-offline"
import type { PiMigrationCount, PiMigrationSkip } from "./pi-program-migration"

type OperatorPlan = {
  version: 1
  buildId: string
  machineId: string
  stateSha256: string
  expected: PiMigrationCount[]
  interrupted: Array<{ stationId: string; id: string; epoch: number }>
  skipMissing: PiMigrationSkip[]
  activeSources: Record<string, ActivePiSourceProof>
}

const hex = /^[0-9a-f]{64}$/
const root = join(homedir(), ".local", "share", "dev.michiadas.tend")
const stateDirectory = join(root, "state")
const unitName = "dev.michiadas.tend.daemon.service"
const generalBun = "/nix/store/a9gabjjwk0617csjlgm5f6gz5fv9jq11-bun-1.3.2/bin/bun"
const generalBunSha256 = "a0db30fcf491c85f41ddd82286e3c3e20caed5f36b2d356a4c5f25a5012022d4"

const privateBytes = async (path: string, expectedSha: string, maxBytes: number): Promise<Uint8Array> => {
  if (!isAbsolute(path) || !hex.test(expectedSha)) throw new Error("The reviewed artifact path or SHA-256 is invalid.")
  const found = await lstat(path)
  if (!found.isFile() || found.isSymbolicLink() || found.uid !== process.getuid?.() || found.nlink !== 1 ||
    (found.mode & 0o077) !== 0 || found.size === 0 || found.size > maxBytes) throw new Error(`The reviewed artifact at ${path} is unsafe.`)
  const handle = await open(path, constants.O_NOFOLLOW | constants.O_RDONLY)
  try {
    const before = await handle.stat()
    const bytes = await handle.readFile()
    const after = await handle.stat()
    if (before.dev !== found.dev || before.ino !== found.ino || after.dev !== found.dev || after.ino !== found.ino ||
      after.size !== found.size || createHash("sha256").update(bytes).digest("hex") !== expectedSha) throw new Error(`The reviewed artifact at ${path} changed.`)
    return bytes
  } finally { await handle.close() }
}

const proveGeneralBun = async (expectedSha: string, expectedVersion: string): Promise<void> => {
  if (expectedSha !== generalBunSha256 || expectedVersion !== "1.3.2" || Bun.version !== expectedVersion) {
    throw new Error("The reviewed general Bun version differs from this runtime.")
  }
  const found = await lstat(generalBun)
  if (!found.isFile() || found.isSymbolicLink() || found.uid !== 0 || found.nlink !== 1 ||
    (found.mode & 0o777) !== 0o555 || found.size !== 105_184_792) {
    throw new Error("The reviewed general Bun executable is unsafe.")
  }
  if (createHash("sha256").update(await readFile(generalBun)).digest("hex") !== expectedSha ||
    await realpath(process.execPath) !== await realpath(generalBun)) {
    throw new Error("The migration is not running under the reviewed general Bun executable.")
  }
}

const noEndpoint = async (path: string): Promise<void> => {
  try { await lstat(path); throw new Error(`The stopped daemon still has endpoint ${path}.`) }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
}

export const proveStoppedPiService = async (): Promise<void> => {
  if (process.platform !== "linux" || process.getuid?.() === undefined) throw new Error("Pi migration needs the devbox's Linux user service.")
  const child = Bun.spawn(["systemctl", "--user", "show", unitName,
    "--property=UnitFileState,LoadState,FragmentPath,DropInPaths,NeedDaemonReload,ActiveState,SubState,MainPID"],
    { stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  const [code, stdout] = await Promise.all([child.exited, new Response(child.stdout).text()])
  if (code !== 0) throw new Error("The exact remote Tend user service could not be inspected.")
  const properties = new Map(stdout.trimEnd().split("\n").map((line) => {
    const equal = line.indexOf("=")
    return [line.slice(0, equal), line.slice(equal + 1)] as const
  }))
  const expected = new Map([
    ["UnitFileState", "enabled"], ["LoadState", "loaded"],
    ["FragmentPath", join(homedir(), ".config", "systemd", "user", unitName)],
    ["DropInPaths", ""], ["NeedDaemonReload", "no"],
    ["ActiveState", "inactive"], ["SubState", "dead"], ["MainPID", "0"],
  ])
  if (properties.size !== expected.size || [...expected].some(([key, value]) => properties.get(key) !== value)) {
    throw new Error("The exact remote Tend user service is not inactive/dead with no process.")
  }
  const runtime = `/tmp/tend-daemon-${process.getuid()}`
  await noEndpoint(join(runtime, "tend.sock"))
  await noEndpoint(join(runtime, "tend.sock.lock"))
}

const parseArgs = (argv: readonly string[]) => {
  const allowed = new Set(["--plan", "--plan-sha", "--programs", "--programs-sha", "--bundle-sha", "--bun-sha", "--bun-version", "--apply", "--backup"])
  const values = new Map<string, string>()
  for (let at = 0; at < argv.length; at += 2) {
    const flag = argv[at], value = argv[at + 1]
    if (flag === undefined || !allowed.has(flag) || value === undefined || values.has(flag)) throw new Error("Pi migration flags were refused.")
    values.set(flag, value)
  }
  for (const required of ["--plan", "--plan-sha", "--programs", "--programs-sha", "--bundle-sha", "--bun-sha", "--bun-version"]) {
    if (!values.has(required)) throw new Error(`Pi migration needs ${required}.`)
  }
  if (values.get("--apply") !== undefined && values.get("--apply") !== "yes") throw new Error("Use --apply yes only after reviewing the dry run.")
  if ((values.get("--apply") !== undefined) !== (values.get("--backup") !== undefined)) throw new Error("An apply needs its fresh backup path.")
  return values
}

export const parsePiMigrationPlan = (bytes: Uint8Array): OperatorPlan => {
  const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as OperatorPlan
  if (value === null || typeof value !== "object" || value.version !== 1 || value.buildId !== TEND_BUILD_ID ||
    !isRemoteMachineId(value.machineId) || !hex.test(value.stateSha256) ||
    !Array.isArray(value.expected) || !Array.isArray(value.interrupted) || !Array.isArray(value.skipMissing) ||
    value.activeSources === null || typeof value.activeSources !== "object") {
    throw new Error("The reviewed Pi migration plan is invalid or names another build.")
  }
  return value
}

export const runPiMigrationCli = async (argv: readonly string[]): Promise<void> => {
  if (argv[0] === "--runtime-probe") {
    if (argv.length !== 9 || argv[1] !== "--bundle-sha" || argv[3] !== "--bun-sha" || argv[5] !== "--programs" || argv[7] !== "--programs-sha" ||
      argv[2] === undefined || argv[4] === undefined || argv[6] === undefined || argv[8] === undefined) {
      throw new Error("Use --runtime-probe --bundle-sha <sha256> --bun-sha <sha256> --programs <bundle> --programs-sha <sha256>.")
    }
    await proveGeneralBun(argv[4], "1.3.2")
    await privateBytes(import.meta.path, argv[2], 8 * 1024 * 1024)
    await privateBytes(argv[6], argv[8], 8 * 1024 * 1024)
    const loaded = await import(pathToFileURL(argv[6]).href) as { programs?: Record<string, AgentProgram> }
    if (loaded.programs === undefined || Object.keys(loaded.programs).sort().join(",") !== "prs,retrospective,workers") {
      throw new Error("The reviewed programs bundle does not offer exactly the three Pi stations.")
    }
    for (const [stationId, program] of Object.entries(loaded.programs)) {
      if (program.id !== "pi") throw new Error(`The reviewed ${stationId} program is not pi.`)
      const files = Object.fromEntries(Object.keys(program.files ?? {}).map((name) => [name, `/private/tmp/tend-pi-probe/${name}`]))
      const command = program.command({ stateDir: "/private/tmp/tend-pi-probe", files, environment: { HOME: homedir(), PATH: "/usr/bin:/bin" } })
      if (command.executable !== "/bin/sh" || !command.args.some((arg) => arg.includes("nix develop --command"))) {
        throw new Error(`The reviewed ${stationId} program does not derive the dev-shell Pi launch.`)
      }
    }
    console.log(JSON.stringify({ status: "runtime-ready", bunVersion: Bun.version, programs: Object.keys(loaded.programs).sort() }))
    return
  }
  const flags = parseArgs(argv)
  await proveGeneralBun(flags.get("--bun-sha")!, flags.get("--bun-version")!)
  const bundlePath = import.meta.path
  await privateBytes(bundlePath, flags.get("--bundle-sha")!, 8 * 1024 * 1024)
  const plan = parsePiMigrationPlan(await privateBytes(flags.get("--plan")!, flags.get("--plan-sha")!, 1024 * 1024))
  const programsPath = flags.get("--programs")!
  await privateBytes(programsPath, flags.get("--programs-sha")!, 8 * 1024 * 1024)
  const loaded = await import(pathToFileURL(programsPath).href) as { programs?: Record<string, AgentProgram> }
  if (loaded.programs === undefined || typeof loaded.programs !== "object") throw new Error("The reviewed programs bundle exported no programs.")
  const input = {
    stateDirectory, expectedBuildId: plan.buildId, expectedStateSha256: plan.stateSha256,
    expectedMachineId: plan.machineId, intent: { expected: plan.expected, interrupted: plan.interrupted, skipMissing: plan.skipMissing },
    programs: loaded.programs, activeSources: plan.activeSources, proveStopped: proveStoppedPiService,
  }
  if (flags.get("--apply") === undefined) {
    const checked = await inspectOfflinePiMigration(input)
    console.log(JSON.stringify({ status: "dry-run", oldSha256: checked.originalSha, newSha256: checked.nextSha,
      count: checked.plan.count, skipped: checked.plan.skipped.length,
      deferredRevives: checked.plan.deferredRevives.length, inventory: checked.plan.inventory }, null, 2))
    return
  }
  const backupDirectory = flags.get("--backup")!
  if (dirname(backupDirectory) !== root || !basename(backupDirectory).startsWith("pi-migration-backup-")) throw new Error("The backup path is not the reviewed private sibling of state.")
  const result = await applyOfflinePiMigration({ ...input, backupDirectory })
  console.log(JSON.stringify({ status: result.status, backupDirectory, newSha256: result.receipt.newSha256,
    count: result.receipt.count, skipped: result.receipt.skipped.length,
    deferredRevives: result.receipt.deferredRevives.length }, null, 2))
}

if (import.meta.main) {
  await runPiMigrationCli(Bun.argv.slice(2)).catch((error: unknown) => {
    console.error(`[tend pi migration] ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  })
}
