import { link, lstat, mkdir, readdir, readFile, rename } from "node:fs/promises"
import { homedir, userInfo } from "node:os"
import { basename, dirname, join } from "node:path"

import { downgradeChoiceFor } from "../../daemon/src/machines/remote-downgrade-choice"
import {
  STATE_DOCUMENT_KEPT_GENERATIONS,
  stateDocumentBeforeSlotBuild,
  stateDocumentBeforeSlotPath,
  stateDocumentGenerationPath,
  stateDocumentRolledBackPath,
} from "../../daemon/src/state/state-document-store"
import { decodeRemoteOwnershipLedger, REMOTE_OWNERSHIP_FILENAME } from "../../daemon/src/machines/remote-ownership-format"
import { isBelowFloor, relateBuilds } from "../../../packages/protocol/src/build-version"
import { isBuildIdentity, isRecord, TEND_CUTOVER_FLOOR } from "../../../packages/protocol/src/wire-vocabulary"
import { EXIT_OK, EXIT_REFUSED, EXIT_USAGE } from "./tend-api"

const BUNDLE_IDENTIFIER = "dev.michiadas.tend"
const DAEMON_LABEL = `${BUNDLE_IDENTIFIER}.daemon`
const KEPT_GENERATIONS = Array.from({ length: STATE_DOCUMENT_KEPT_GENERATIONS }, (_, index) => index + 1)
const RELEASE_POLL_MS = 100
const RELEASE_PATIENCE_MS = 30_000

export type RollbackFiles = Readonly<{
  list(directory: string): Promise<readonly string[]>
  readText(path: string): Promise<string | undefined>
  modifiedAt(path: string): Promise<number | undefined>
  move(from: string, to: string): Promise<void>
  keepAlso(path: string, alias: string): Promise<void>
  makeDirectory(path: string): Promise<void>
}>

export type RollbackIo = Readonly<{
  platform: string
  uid: number
  stateDirectory: string
  applicationPath: string
  launchAgentPath: string
  cutoverFloor: string
  files: RollbackFiles
  run: (argv: readonly string[]) => Promise<{ exitCode: number; stdout: string }>
  sleep: (ms: number) => Promise<void>
  stdout: (text: string) => void
  stderr: (text: string) => void
}>

const missingAsUndefined = async <T>(read: Promise<T>): Promise<T | undefined> => {
  try {
    return await read
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return undefined
    throw error
  }
}

export const nodeRollbackFiles: RollbackFiles = {
  list: async (directory) => (await missingAsUndefined(readdir(directory))) ?? [],
  readText: (path) => missingAsUndefined(readFile(path, "utf8")),
  modifiedAt: async (path) => (await missingAsUndefined(lstat(path)))?.mtimeMs,
  move: (from, to) => rename(from, to),
  keepAlso: (path, alias) => link(path, alias),
  makeDirectory: async (path) => {
    await mkdir(path, { recursive: true, mode: 0o700 })
  },
}

export const nodeRollbackIo = (): RollbackIo => {
  const stateDirectory = join(homedir(), "Library", "Application Support", BUNDLE_IDENTIFIER)
  return {
    platform: process.platform,
    uid: userInfo().uid,
    stateDirectory,
    applicationPath: "/Applications/Tend.app",
    launchAgentPath: join(homedir(), "Library", "LaunchAgents", `${DAEMON_LABEL}.plist`),
    cutoverFloor: TEND_CUTOVER_FLOOR,
    files: nodeRollbackFiles,
    run: async (argv) => {
      const child = Bun.spawn([...argv], { stdin: "ignore", stdout: "pipe", stderr: "ignore" })
      const [stdout, exitCode] = await Promise.all([new Response(child.stdout).text(), child.exited])
      return { exitCode, stdout }
    },
    sleep: (ms) => Bun.sleep(ms),
    stdout: (text) => {
      process.stdout.write(text)
    },
    stderr: (text) => {
      process.stderr.write(text)
    },
  }
}

class RollbackRefusal extends Error {}

type DocumentFacts = { buildId: string; revision: number }

const factsOf = (path: string, contents: string | undefined): DocumentFacts => {
  if (contents === undefined) throw new RollbackRefusal(`There is no state document at ${path}.`)
  let parsed: unknown
  try {
    parsed = JSON.parse(contents)
  } catch {
    throw new RollbackRefusal(`The state document at ${path} is not valid JSON.`)
  }
  if (!isRecord(parsed) || !isBuildIdentity(parsed.buildId) || typeof parsed.revision !== "number") {
    throw new RollbackRefusal(`The state document at ${path} names no build that wrote it.`)
  }
  return { buildId: parsed.buildId, revision: parsed.revision }
}

type RemoteDowngrade = { machineId: string; buildId: string }

type MacRollback = {
  kind: "mac-and-remotes"
  target: string
  from: string
  current: DocumentFacts
  kept: DocumentFacts
  keptSince: number
  slot: string
  aside: string
  previousApplication: string
  rolledBackApplication: string
  remotes: readonly RemoteDowngrade[]
}

type RemotesRollback = {
  kind: "remotes"
  target: string
  remotes: readonly RemoteDowngrade[]
}

type RollbackPlan = MacRollback | RemotesRollback

const remoteMachinesOf = (ledger: string | undefined): readonly string[] => {
  if (ledger === undefined) return []
  try {
    return [...new Set(decodeRemoteOwnershipLedger(ledger).map((station) => station.machineId))]
  } catch (error) {
    throw new RollbackRefusal(error instanceof Error ? error.message : String(error))
  }
}

const BUNDLE_VERSION = /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]*)<\/string>/

const freeName = async (
  io: RollbackIo,
  candidate: (cycle: number) => string,
  members: (name: string) => readonly string[],
): Promise<string> => {
  for (let cycle = 1; ; cycle += 1) {
    const name = candidate(cycle)
    const taken = await Promise.all(members(name).map(async (member) => (await io.files.modifiedAt(member)) !== undefined))
    if (!taken.includes(true)) return name
  }
}

const cycleSuffix = (cycle: number): string => (cycle === 1 ? "" : `.~${cycle}~`)

const newerRemotesThan = async (io: RollbackIo, target: string): Promise<readonly RemoteDowngrade[]> => {
  const remotes: RemoteDowngrade[] = []
  const ledger = await io.files.readText(join(io.stateDirectory, REMOTE_OWNERSHIP_FILENAME))
  for (const machineId of remoteMachinesOf(ledger)) {
    const buildId = await downgradeChoiceFor(io.stateDirectory, machineId).lastRemoteBuild()
    if (buildId !== undefined && relateBuilds(target, buildId) === "remote-newer") remotes.push({ machineId, buildId })
  }
  return remotes
}

const planRollback = async (io: RollbackIo): Promise<RollbackPlan> => {
  const state = io.stateDirectory
  const slots = (await io.files.list(state)).filter((name) => stateDocumentBeforeSlotBuild(name) !== undefined)
  if (slots.length > 1) {
    throw new RollbackRefusal(`${state} keeps more than one earlier state document (${slots.join(", ")}); keep the one to return to.`)
  }
  const documentPath = stateDocumentGenerationPath(state, 0)
  const current = factsOf(documentPath, await io.files.readText(documentPath))
  const target = slots[0] === undefined ? undefined : stateDocumentBeforeSlotBuild(slots[0])
  if (target !== undefined && isBelowFloor(target, io.cutoverFloor)) {
    throw new RollbackRefusal(
      `Tend ${target} predates ${io.cutoverFloor}, which moved phones to the new relay; Tend cannot roll back past it.`,
    )
  }
  if (target === undefined || relateBuilds(target, current.buildId) !== "remote-newer") {
    const remotes = await newerRemotesThan(io, current.buildId)
    if (remotes.length > 0) {
      if (isBelowFloor(current.buildId, io.cutoverFloor)) {
        throw new RollbackRefusal(
          `Tend ${current.buildId} predates ${io.cutoverFloor}, which moved phones to the new relay; Tend cannot roll back past it.`,
        )
      }
      return { kind: "remotes", target: current.buildId, remotes }
    }
    if (target === undefined) {
      throw new RollbackRefusal(`${state} keeps no state document from an earlier build; there is nothing to roll back to.`)
    }
    throw new RollbackRefusal(`The state document was written by Tend ${current.buildId}, which is not newer than ${target}; there is nothing to roll back.`)
  }
  const slot = stateDocumentBeforeSlotPath(state, target)
  const kept = factsOf(slot, await io.files.readText(slot))
  if (kept.buildId !== target) {
    throw new RollbackRefusal(`${slot} was written by Tend ${kept.buildId}, not ${target}.`)
  }
  const from = current.buildId
  const previousApplication = join(state, "installs", "previous", "Tend.app")
  if ((await io.files.modifiedAt(previousApplication)) === undefined) {
    throw new RollbackRefusal(`There is no previous Tend at ${previousApplication}.`)
  }
  const previousVersion = (await io.files.readText(join(previousApplication, "Contents", "Info.plist")))?.match(BUNDLE_VERSION)?.[1]
  if (previousVersion !== target) {
    throw new RollbackRefusal(
      `${previousApplication} is Tend ${previousVersion ?? "of no stated version"}, not ${target}, which kept the state document.`,
    )
  }
  const aside = await freeName(
    io,
    (cycle) => `${stateDocumentRolledBackPath(state, from)}${cycleSuffix(cycle)}`,
    (name) => [name, ...KEPT_GENERATIONS.map((generation) => `${name}.${generation}`)],
  )
  const rolledBackApplication = await freeName(
    io,
    (cycle) => join(state, "installs", "rolled-back", `Tend-${from}${cycleSuffix(cycle)}.app`),
    (name) => [name],
  )
  return {
    kind: "mac-and-remotes",
    target,
    from,
    current,
    kept,
    keptSince: (await io.files.modifiedAt(slot))!,
    slot,
    aside,
    previousApplication,
    rolledBackApplication,
    remotes: await newerRemotesThan(io, target),
  }
}

const describeRemotes = (plan: RollbackPlan): string =>
  plan.remotes
    .map((remote) => `  ${remote.machineId} goes back from Tend ${remote.buildId} to ${plan.target} when this Mac next reaches it.\n`)
    .join("")

const describePlan = (plan: RollbackPlan): string =>
  plan.kind === "remotes"
    ? `tend rollback leaves this Mac on Tend ${plan.target} and returns its remotes to it.\n` + describeRemotes(plan)
    : `tend rollback returns this Mac to Tend ${plan.target} from ${plan.from}.\n` +
      `  The state document goes back from revision ${plan.current.revision} to revision ${plan.kept.revision}, written by Tend ${plan.target}.\n` +
      `  Conversations and changes since ${new Date(plan.keptSince).toISOString()} will be lost.\n` +
      describeRemotes(plan)

const chooseRemoteDowngrades = async (io: RollbackIo, remotes: readonly RemoteDowngrade[]): Promise<void> => {
  for (const remote of remotes) {
    await downgradeChoiceFor(io.stateDirectory, remote.machineId).choose(remote.buildId)
    io.stdout(`Chose the downgrade of ${remote.machineId} from Tend ${remote.buildId}.\n`)
  }
}

const waitForDaemonRelease = async (io: RollbackIo, service: string): Promise<boolean> => {
  for (let waited = 0; waited <= RELEASE_PATIENCE_MS; waited += RELEASE_POLL_MS) {
    if ((await io.run(["launchctl", "print", service])).exitCode !== 0) return true
    await io.sleep(RELEASE_POLL_MS)
  }
  return false
}

const restoreKeptDocument = async (io: RollbackIo, plan: MacRollback): Promise<void> => {
  const documentPath = stateDocumentGenerationPath(io.stateDirectory, 0)
  for (const generation of KEPT_GENERATIONS) {
    const kept = stateDocumentGenerationPath(io.stateDirectory, generation)
    if ((await io.files.modifiedAt(kept)) === undefined) continue
    await io.files.move(kept, `${plan.aside}.${generation}`)
    io.stdout(`Moved ${basename(kept)} aside as ${basename(plan.aside)}.${generation}.\n`)
  }
  await io.files.keepAlso(documentPath, plan.aside)
  await io.files.move(plan.slot, documentPath)
  io.stdout(`Restored the state document Tend ${plan.target} kept; the one Tend ${plan.from} wrote is beside it as ${basename(plan.aside)}.\n`)
}

const returnPreviousApplication = async (io: RollbackIo, plan: MacRollback): Promise<void> => {
  await io.files.makeDirectory(dirname(plan.rolledBackApplication))
  await io.files.move(io.applicationPath, plan.rolledBackApplication)
  try {
    await io.files.move(plan.previousApplication, io.applicationPath)
  } catch (error) {
    await io.files.move(plan.rolledBackApplication, io.applicationPath)
    throw error
  }
  io.stdout(`Returned Tend ${plan.target} to ${io.applicationPath}; Tend ${plan.from} is at ${plan.rolledBackApplication}.\n`)
}

const putNewerApplicationBack = async (io: RollbackIo, plan: MacRollback): Promise<void> => {
  await io.files.move(io.applicationPath, plan.previousApplication)
  await io.files.move(plan.rolledBackApplication, io.applicationPath)
  io.stdout(`Put Tend ${plan.from} back at ${io.applicationPath}.\n`)
}

const rollBackMac = async (io: RollbackIo, plan: MacRollback): Promise<number> => {
  try {
    await returnPreviousApplication(io, plan)
    try {
      await restoreKeptDocument(io, plan)
    } catch (error) {
      await putNewerApplicationBack(io, plan)
      throw error
    }
    await chooseRemoteDowngrades(io, plan.remotes)
    return EXIT_OK
  } catch (error) {
    io.stderr(
      `tend: tend rollback stopped part way: ${error instanceof Error ? error.message : String(error)}. Only the steps printed above were done; Tend starts again as it stands.\n`,
    )
    return EXIT_REFUSED
  }
}

export const runTendRollback = async (argv: readonly string[], io: RollbackIo): Promise<number> => {
  const fail = (message: string, status: number): number => {
    io.stderr(`tend: ${message}\n`)
    return status
  }
  const unknown = argv.find((argument) => argument !== "--yes")
  if (unknown !== undefined) return fail(`tend rollback takes only --yes, not ${unknown}.`, EXIT_USAGE)
  if (io.platform !== "darwin") return fail("tend rollback runs on the Mac; it rolls each remote back from there.", EXIT_USAGE)
  let plan: RollbackPlan
  try {
    plan = await planRollback(io)
  } catch (error) {
    if (error instanceof RollbackRefusal) return fail(error.message, EXIT_REFUSED)
    throw error
  }
  io.stdout(describePlan(plan))
  if (!argv.includes("--yes")) {
    io.stdout("Run tend rollback --yes to go ahead.\n")
    return EXIT_REFUSED
  }
  if (plan.kind === "remotes") {
    await chooseRemoteDowngrades(io, plan.remotes)
    return EXIT_OK
  }
  const service = `gui/${io.uid}/${DAEMON_LABEL}`
  await io.run([
    "osascript",
    "-e",
    `if application id "${BUNDLE_IDENTIFIER}" is running then tell application id "${BUNDLE_IDENTIFIER}" to quit`,
  ])
  await io.run(["launchctl", "bootout", service])
  if (!(await waitForDaemonRelease(io, service))) {
    return fail(
      `launchd still holds ${DAEMON_LABEL} after ${RELEASE_PATIENCE_MS / 1000} s; nothing was moved. Run tend rollback --yes again.`,
      EXIT_REFUSED,
    )
  }
  const status = await rollBackMac(io, plan)
  const bootstrapped = await io.run(["launchctl", "bootstrap", `gui/${io.uid}`, io.launchAgentPath])
  if (bootstrapped.exitCode !== 0) {
    io.stderr(`tend: launchd did not take ${io.launchAgentPath} back; Tend starts its daemon when it opens.\n`)
  }
  await io.run(["open", io.applicationPath])
  return status
}
