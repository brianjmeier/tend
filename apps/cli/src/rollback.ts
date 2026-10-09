import { link, lstat, mkdir, readdir, readFile, rename } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"

import { downgradeChoiceFor } from "../../daemon/src/machines/remote-downgrade-choice"
import { isRemoteMachineId } from "../../daemon/src/machines/machine-id"
import { relateBuilds } from "../../../packages/protocol/src/build-version"
import { isBuildIdentity, isRecord } from "../../../packages/protocol/src/wire-vocabulary"
import { EXIT_OK, EXIT_REFUSED, EXIT_USAGE } from "./tend-api"

const BUNDLE_IDENTIFIER = "dev.michiadas.tend"
const DAEMON_LABEL = `${BUNDLE_IDENTIFIER}.daemon`
const DOCUMENT = "state-document.json"
const BEFORE_PREFIX = `${DOCUMENT}.before-`
const KEPT_GENERATIONS = [1, 2, 3] as const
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
    uid: process.getuid?.() ?? 0,
    stateDirectory,
    applicationPath: "/Applications/Tend.app",
    launchAgentPath: join(homedir(), "Library", "LaunchAgents", `${DAEMON_LABEL}.plist`),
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

type RollbackPlan = {
  target: string
  from: string
  current: DocumentFacts
  kept: DocumentFacts
  keptSince: number
  slot: string
  previousApplication: string
  rolledBackApplication: string
  remotes: readonly RemoteDowngrade[]
}

const remoteMachinesOf = (ledger: string | undefined): readonly string[] => {
  if (ledger === undefined) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(ledger)
  } catch {
    throw new RollbackRefusal("The remote station ownership ledger is not valid JSON.")
  }
  const stations = isRecord(parsed) && Array.isArray(parsed.stations) ? parsed.stations : []
  return [...new Set(stations.flatMap((station: unknown) =>
    isRecord(station) && isRemoteMachineId(station.machineId) ? [station.machineId] : []))]
}

const planRollback = async (io: RollbackIo): Promise<RollbackPlan> => {
  const state = io.stateDirectory
  const slots = (await io.files.list(state)).filter((name) => name.startsWith(BEFORE_PREFIX))
  if (slots.length === 0) {
    throw new RollbackRefusal(`${state} keeps no state document from an earlier build; there is nothing to roll back to.`)
  }
  if (slots.length > 1) {
    throw new RollbackRefusal(`${state} keeps more than one earlier state document (${slots.join(", ")}); keep the one to return to.`)
  }
  const slot = join(state, slots[0]!)
  const target = slots[0]!.slice(BEFORE_PREFIX.length)
  const documentPath = join(state, DOCUMENT)
  const current = factsOf(documentPath, await io.files.readText(documentPath))
  const kept = factsOf(slot, await io.files.readText(slot))
  if (kept.buildId !== target) {
    throw new RollbackRefusal(`${slot} was written by Tend ${kept.buildId}, not ${target}.`)
  }
  if (relateBuilds(target, current.buildId) !== "remote-newer") {
    throw new RollbackRefusal(`The state document was written by Tend ${current.buildId}, which is not newer than ${target}; there is nothing to roll back.`)
  }
  const from = current.buildId
  const previousApplication = join(state, "installs", "previous", "Tend.app")
  if ((await io.files.modifiedAt(previousApplication)) === undefined) {
    throw new RollbackRefusal(`There is no previous Tend at ${previousApplication}.`)
  }
  const rolledBackApplication = join(state, "installs", "rolled-back", `Tend-${from}.app`)
  const aside = join(state, `${DOCUMENT}.rolled-back-${from}`)
  for (const taken of [aside, ...KEPT_GENERATIONS.map((generation) => `${aside}.${generation}`), rolledBackApplication]) {
    if ((await io.files.modifiedAt(taken)) !== undefined) {
      throw new RollbackRefusal(`${taken} is already there; move it away to roll back from Tend ${from} again.`)
    }
  }
  const remotes: RemoteDowngrade[] = []
  for (const machineId of remoteMachinesOf(await io.files.readText(join(state, "remote-station-ownership-v1.json")))) {
    const buildId = await downgradeChoiceFor(state, machineId).lastRemoteBuild()
    if (buildId !== undefined && relateBuilds(target, buildId) === "remote-newer") remotes.push({ machineId, buildId })
  }
  return {
    target,
    from,
    current,
    kept,
    keptSince: (await io.files.modifiedAt(slot))!,
    slot,
    previousApplication,
    rolledBackApplication,
    remotes,
  }
}

const describePlan = (plan: RollbackPlan): string =>
  `tend rollback returns this Mac to Tend ${plan.target} from ${plan.from}.\n` +
  `  The state document goes back from revision ${plan.current.revision} to revision ${plan.kept.revision}, written by Tend ${plan.target}.\n` +
  `  Conversations and changes since ${new Date(plan.keptSince).toISOString()} will be lost.\n` +
  plan.remotes
    .map((remote) => `  ${remote.machineId} goes back from Tend ${remote.buildId} to ${plan.target} when this Mac next reaches it.\n`)
    .join("")

const waitForDaemonRelease = async (io: RollbackIo, service: string): Promise<boolean> => {
  for (let waited = 0; waited <= RELEASE_PATIENCE_MS; waited += RELEASE_POLL_MS) {
    if ((await io.run(["launchctl", "print", service])).exitCode !== 0) return true
    await io.sleep(RELEASE_POLL_MS)
  }
  return false
}

const restoreKeptDocument = async (io: RollbackIo, plan: RollbackPlan): Promise<void> => {
  const documentPath = join(io.stateDirectory, DOCUMENT)
  const aside = join(io.stateDirectory, `${DOCUMENT}.rolled-back-${plan.from}`)
  for (const generation of KEPT_GENERATIONS) {
    const kept = `${documentPath}.${generation}`
    if ((await io.files.modifiedAt(kept)) !== undefined) await io.files.move(kept, `${aside}.${generation}`)
  }
  await io.files.keepAlso(documentPath, aside)
  await io.files.move(plan.slot, documentPath)
}

const returnPreviousApplication = async (io: RollbackIo, plan: RollbackPlan): Promise<void> => {
  await io.files.makeDirectory(dirname(plan.rolledBackApplication))
  await io.files.move(io.applicationPath, plan.rolledBackApplication)
  await io.files.move(plan.previousApplication, io.applicationPath)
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
  await restoreKeptDocument(io, plan)
  io.stdout(`Restored the state document Tend ${plan.target} kept; the one Tend ${plan.from} wrote is beside it as ${DOCUMENT}.rolled-back-${plan.from}.\n`)
  await returnPreviousApplication(io, plan)
  io.stdout(`Returned Tend ${plan.target} to ${io.applicationPath}; Tend ${plan.from} is at ${plan.rolledBackApplication}.\n`)
  for (const remote of plan.remotes) {
    await downgradeChoiceFor(io.stateDirectory, remote.machineId).choose(remote.buildId)
    io.stdout(`Chose the downgrade of ${remote.machineId} from Tend ${remote.buildId}.\n`)
  }
  const bootstrapped = await io.run(["launchctl", "bootstrap", `gui/${io.uid}`, io.launchAgentPath])
  if (bootstrapped.exitCode !== 0) {
    io.stderr(`tend: launchd did not take ${io.launchAgentPath} back; Tend starts its daemon when it opens.\n`)
  }
  await io.run(["open", io.applicationPath])
  return EXIT_OK
}
