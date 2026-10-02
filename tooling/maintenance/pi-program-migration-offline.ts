/** Maintenance-only, stopped-daemon migration of historical Pi IDs.
 * No cleanup path removes a backup, transcript, or old launch file. */

import { createHash } from "node:crypto"
import { constants } from "node:fs"
import { lstat, mkdir, open, readFile, readdir } from "node:fs/promises"
import { basename, dirname, isAbsolute, join, resolve } from "node:path"

import type { AgentProgram } from "../../packages/tend/src/index"
import { piSessionFileOf } from "../../packages/tend/src/pi-transport"
import { verifyLaunchFiles } from "../../apps/daemon/src/conversations/launch-files"
import { digestStationTransferBytes } from "../../apps/daemon/src/stations/station-transfer"
import { bootIdentity } from "../../apps/daemon/src/conversations/process-groups"
import { uptime } from "node:os"
import { saveStateDocumentFile } from "../../apps/daemon/src/state/state-document-store"
import { syncOwnerDirectory, writeOwnerFile } from "../../apps/daemon/src/state/owner-file"
import { encodeStateDocumentFile, restoreStateDocument, STATE_DOCUMENT_SCHEMA_VERSION } from "../../apps/daemon/src/state/state-document-version"
import type { SessionRecord, StateDocument } from "../../apps/daemon/src/state/state-document"
import { planPiProgramMigration, type PiMigrationIntent, type PiMigrationPlan } from "./pi-program-migration"

const sha = (bytes: string | Uint8Array): string => createHash("sha256").update(bytes).digest("hex")
const RECEIPT = "pi-program-migration-receipt.json"
const FILE = "state-document.json"
const OLD = new Set(["devbox-pi", "shell-pi"])
const PI_NATIVE_SESSION_FILE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}-[0-9]{2}-[0-9]{2}-[0-9]{3}Z_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]jsonl$/
const SHELL_AGENT_SHA256 = "9792ba6261dc7f0457757c0793499894e09c60659ba14e64e7c0c3b74181482b"

export type ActivePiSourceProof = Readonly<{ fingerprint: string; transferDigest: string }>
export type OfflinePiMigrationInput = Readonly<{
  stateDirectory: string
  expectedBuildId: string
  expectedStateSha256: string
  expectedMachineId: string
  intent: Omit<PiMigrationIntent, "targetFiles">
  programs: Readonly<Record<string, AgentProgram>>
  activeSources: Readonly<Record<string, ActivePiSourceProof>>
  proveStopped: () => Promise<void>
  /** Test seam; the operator CLI always uses the reviewed source digest. */
  expectedShellAgentSha256?: string
}>

type Checked = Readonly<{
  original: string
  originalSha: string
  next: string
  nextSha: string
  plan: PiMigrationPlan
  stateDirectory: string
}>

const privateStatus = async (path: string, kind: "file" | "directory", mode: number): Promise<Awaited<ReturnType<typeof lstat>>> => {
  const found = await lstat(path)
  if (found.isSymbolicLink() || (kind === "file" ? !found.isFile() || found.nlink !== 1 : !found.isDirectory()) ||
    found.uid !== process.getuid?.() || (found.mode & 0o777) !== mode) {
    throw new Error(`The private migration ${kind} at ${path} was refused.`)
  }
  return found
}

const sourcesOf = (programs: OfflinePiMigrationInput["programs"]): PiMigrationIntent["targetFiles"] =>
  Object.fromEntries(Object.entries(programs).map(([stationId, program]) => {
    if (program.id !== "pi") throw new Error(`The authored program for ${stationId} is not pi.`)
    return [stationId, program.files ?? {}]
  }))

const oldRecords = (document: StateDocument): Array<{ stationId: string; session: SessionRecord }> => [
  ...document.stations.flatMap((station) => station.sessions.map((session) => ({ stationId: station.id, session }))),
  ...document.archived.map(({ stationId, session }) => ({ stationId, session })),
].filter(({ session }) => session.run?.kind === "conversation" && OLD.has(session.run.program))

const checkActiveSource = async (stateDirectory: string, stationId: string, machineId: string, proof: ActivePiSourceProof, shellAgentSha256: string): Promise<void> => {
  await privateStatus(join(stateDirectory, "hosted-stations"), "directory", 0o700)
  const directory = join(stateDirectory, "hosted-stations", stationId)
  await privateStatus(directory, "directory", 0o700)
  const path = join(directory, ".tend-host.json")
  await privateStatus(path, "file", 0o600)
  const raw = JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>
  if (raw.version !== 1 || (raw.stationId ?? raw.contextId) !== stationId || raw.machineId !== machineId || raw.removed === true ||
    raw.fingerprint !== proof.fingerprint || raw.transferDigest !== proof.transferDigest ||
    !Number.isSafeInteger(raw.activatedRevision) || Number(raw.activatedRevision) < 0) {
    throw new Error(`The active authored Pi source for ${stationId} differs from its activation proof.`)
  }
  const shellAgent = join(directory, "lib", "shell-agent.ts")
  await privateStatus(shellAgent, "file", 0o600)
  if (sha(await readFile(shellAgent)) !== shellAgentSha256) {
    throw new Error(`The active authored Pi shell agent for ${stationId} differs from its reviewed bytes.`)
  }
  const files: Array<{ path: string; bytes: Uint8Array }> = []
  let totalBytes = 0
  const walk = async (at: string, prefix: string): Promise<void> => {
    for (const name of await readdir(at)) {
      if (prefix === "" && name === ".tend-host.json") continue
      const logical = prefix === "" ? name : `${prefix}/${name}`
      if (logical.includes("..") || logical.includes("\\") || logical.includes("\0")) throw new Error(`The active authored Pi source for ${stationId} has an unsafe path.`)
      const path = join(at, name)
      const found = await lstat(path)
      if (found.isSymbolicLink() || found.uid !== process.getuid?.() || (found.mode & 0o077) !== 0) throw new Error(`The active authored Pi source for ${stationId} is unsafe.`)
      if (found.isDirectory()) { await walk(path, logical); continue }
      if (!found.isFile() || found.nlink !== 1 || files.length >= 4_096 || totalBytes + found.size > 64 * 1024 * 1024) {
        throw new Error(`The active authored Pi source for ${stationId} exceeds its file custody bound.`)
      }
      const bytes = await readFile(path)
      const after = await lstat(path)
      if (after.dev !== found.dev || after.ino !== found.ino || after.size !== found.size || after.mtimeMs !== found.mtimeMs || after.ctimeMs !== found.ctimeMs) {
        throw new Error(`The active authored Pi source for ${stationId} changed during inspection.`)
      }
      totalBytes += bytes.byteLength
      files.push({ path: logical, bytes })
    }
  }
  await walk(directory, "")
  if (digestStationTransferBytes(files) !== proof.transferDigest) {
    throw new Error(`The active authored Pi source for ${stationId} differs from its transferred bytes.`)
  }
}

const targetPaths = (conversations: string, id: string, manifest: Readonly<Record<string, string>>): Readonly<Record<string, string>> =>
  Object.fromEntries(Object.entries(manifest).map(([name, hash]) => [name, join(conversations, `${id}.launch-files`, `${hash}-${name}`)]))

const checkOldRecord = async (conversations: string, session: SessionRecord): Promise<void> => {
  const run = session.run
  if (run?.kind !== "conversation" || !OLD.has(run.program)) return
  if (session.alive || run.summary.status !== "exited") throw new Error(`The old Pi session ${session.id} has not stopped cleanly.`)
  const home = run.stateDir ?? run.sessionFile
  if (home === undefined) throw new Error(`The old Pi session ${session.id} has no transcript home.`)
  const directPiFile =
    (basename(home) === `${session.id}.jsonl` || PI_NATIVE_SESSION_FILE.test(basename(home))) &&
    home === join(conversations, basename(home))
  if (run.stateDir === undefined ? !directPiFile : home !== join(conversations, session.id)) {
    throw new Error(`The old Pi session ${session.id} has no exact direct transcript home.`)
  }
  const transcript = run.stateDir === undefined ? home : piSessionFileOf(home, run.resume)
  if (dirname(resolve(transcript)) !== resolve(run.stateDir ?? conversations)) throw new Error(`The old Pi session ${session.id} has an unsafe transcript name.`)
  if (run.stateDir !== undefined) {
    await privateStatus(home, "directory", 0o700)
  } else {
    /* The legacy raw revive will rename this file into the daemon's new
       per-session directory. Any existing destination could be overwritten
       by rename, so a partial older attempt is an explicit refusal. */
    const destination = join(conversations, session.id)
    try { await lstat(destination); throw new Error(`The legacy Pi relocation destination for ${session.id} already exists.`) }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
  }
  /* Older Pi transcripts were mode 0644 below the private 0700 state
     tree; keep their bytes and mode. New program source files stay 0600. */
  const found = await lstat(transcript).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") throw new Error(`The old Pi transcript for ${session.id} is missing.`)
    throw error
  })
  if (!found.isFile() || found.isSymbolicLink() || found.uid !== process.getuid?.() || found.nlink !== 1 ||
    ![0o600, 0o644].includes(found.mode & 0o777) || found.size === 0 || found.size > 64 * 1024 * 1024) {
    throw new Error(`The old Pi transcript for ${session.id} is unsafe.`)
  }
  await verifyLaunchFiles(conversations, session.id, run.files)
}

const checkMissingHome = async (conversations: string, session: SessionRecord): Promise<void> => {
  const run = session.run
  if (run?.kind !== "conversation" || session.alive || run.summary.status !== "exited") throw new Error(`The skipped Pi session ${session.id} is not safely resting.`)
  const home = run.stateDir ?? run.sessionFile
  if (home === undefined || !isAbsolute(home) || !resolve(home).startsWith(`${resolve(conversations)}/`) ||
    home.split("/").some((part) => part === "." || part === "..")) throw new Error(`The skipped Pi session ${session.id} has no bounded transcript home.`)
  const transcript = run.stateDir === undefined ? home : piSessionFileOf(home, run.resume)
  if (!resolve(transcript).startsWith(`${resolve(conversations)}/`)) throw new Error(`The skipped Pi session ${session.id} has an unsafe transcript name.`)
  let ancestor = dirname(resolve(home))
  const root = resolve(conversations)
  while (ancestor !== root) {
    const found = await lstat(ancestor).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined
      throw error
    })
    if (found !== undefined && (!found.isDirectory() || found.isSymbolicLink() || found.uid !== process.getuid?.() || (found.mode & 0o077) !== 0)) {
      throw new Error(`The skipped Pi session ${session.id} has an unsafe transcript ancestor.`)
    }
    ancestor = dirname(ancestor)
  }
  if (run.stateDir !== undefined) {
    try { await privateStatus(home, "directory", 0o700) }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
  } else {
    const destination = join(conversations, session.id)
    try { await lstat(destination); throw new Error(`The skipped Pi session ${session.id} has a possible relocated transcript.`) }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
  }
  try { await lstat(transcript); throw new Error(`The skipped Pi session ${session.id} has a transcript and must be migrated.`) }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
}

/** The daemon has stopped, but its detached child groups may have survived.
 * Only a proven absent group allows the state writer to be replaced. */
const proveNoConversationWriter = async (conversations: string): Promise<void> => {
  for (const name of await readdir(conversations)) {
    if (!name.endsWith(".process-group")) continue
    if (!/^sess-[a-zA-Z0-9-]+[.]process-group$/.test(name)) throw new Error("A process-group note has an invalid identity.")
    const path = join(conversations, name)
    await privateStatus(path, "file", 0o600)
    const note = JSON.parse(await readFile(path, "utf8")) as { pgid?: unknown; boot?: unknown }
    if (!Number.isSafeInteger(note.pgid) || Number(note.pgid) <= 1 || !Number.isSafeInteger(note.boot)) {
      throw new Error(`The process-group note ${name} cannot prove its child is gone.`)
    }
    if (Math.abs(Number(note.boot) - bootIdentity(Date.now(), uptime())) > 5) continue
    try { process.kill(-Number(note.pgid), 0); throw new Error(`The process group ${note.pgid} still holds a conversation child.`) }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error }
  }
}

/** Derive the actual target argv for every old record without starting it. */
const checkTargetCommand = (conversations: string, stationId: string, session: SessionRecord, program: AgentProgram, manifest: Readonly<Record<string, string>>): void => {
  const run = session.run
  if (run?.kind !== "conversation") throw new Error("A target Pi derivation has no conversation.")
  const stateDir = run.stateDir ?? join(conversations, session.id)
  const launch = program.command({
    stateDir,
    files: targetPaths(conversations, session.id, manifest),
    ...(run.stateDir === undefined || run.resume === undefined ? {} : { resume: run.resume }),
    environment: { ...(session.launch.env ?? {}), PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: process.env.HOME ?? "/" },
  })
  if (launch.executable !== "/bin/sh" || !launch.args.some((arg) => arg.includes("nix develop --command"))) {
    throw new Error(`The authored Pi program for ${stationId} does not derive the reviewed dev-shell launch.`)
  }
}

/** Strict dry run: no file mutation, no backup. */
export const inspectOfflinePiMigration = async (input: OfflinePiMigrationInput): Promise<Checked> => {
  await input.proveStopped()
  if (!isAbsolute(input.stateDirectory) || !/^[0-9a-f]{64}$/.test(input.expectedStateSha256)) throw new Error("The stopped-state path or digest is invalid.")
  await privateStatus(input.stateDirectory, "directory", 0o700)
  const documentPath = join(input.stateDirectory, FILE)
  const docStatus = await privateStatus(documentPath, "file", 0o600)
  if (docStatus.size > 128 * 1024 * 1024) throw new Error("The state document is over the migration bound.")
  const original = await readFile(documentPath, "utf8")
  const originalSha = sha(original)
  if (originalSha !== input.expectedStateSha256) throw new Error("The stopped state document changed after the reviewed digest.")
  const raw = JSON.parse(original) as Record<string, unknown>
  if (raw.schemaVersion !== STATE_DOCUMENT_SCHEMA_VERSION || raw.buildId !== input.expectedBuildId) {
    throw new Error("The state schema or writing build differs from the reviewed identity.")
  }
  const restored = restoreStateDocument(raw, { buildId: input.expectedBuildId, now: Date.now() })
  if (restored.migrations.length !== 0) throw new Error("The stopped document needs an unrelated schema migration.")
  const intent: PiMigrationIntent = { ...input.intent, targetFiles: sourcesOf(input.programs) }
  const plan = planPiProgramMigration(restored.document, intent)
  const conversations = join(input.stateDirectory, "conversations")
  await privateStatus(conversations, "directory", 0o700)
  await proveNoConversationWriter(conversations)
  const transcriptOwners = new Map<string, string>()
  const everySession = [
    ...restored.document.stations.flatMap((station) => station.sessions),
    ...restored.document.archived.map((entry) => entry.session),
  ]
  for (const session of everySession) {
    const run = session.run
    if (run?.kind !== "conversation") continue
    const selected = run.stateDir === undefined ? run.sessionFile : piSessionFileOf(run.stateDir, run.resume)
    if (selected === undefined) throw new Error(`The old Pi session ${session.id} has no transcript locator.`)
    const path = resolve(selected)
    const prior = transcriptOwners.get(path)
    if (prior !== undefined) throw new Error(`The old Pi sessions ${prior} and ${session.id} name the same transcript.`)
    transcriptOwners.set(path, session.id)
  }
  for (const stationId of Object.keys(plan.manifests)) {
    const proof = input.activeSources[stationId]
    if (proof === undefined) throw new Error(`The authored Pi source for ${stationId} has no activation proof.`)
    await checkActiveSource(input.stateDirectory, stationId, input.expectedMachineId, proof, input.expectedShellAgentSha256 ?? SHELL_AGENT_SHA256)
  }
  if (Object.keys(input.activeSources).some((stationId) => !Object.hasOwn(plan.manifests, stationId))) throw new Error("An activation proof names an unrelated station.")
  for (const { stationId, session } of oldRecords(restored.document)) {
    if (plan.skipped.some((entry) => entry.stationId === stationId && entry.id === session.id)) {
      await checkMissingHome(conversations, session)
      continue
    }
    await checkOldRecord(conversations, session)
    checkTargetCommand(conversations, stationId, session, input.programs[stationId]!, plan.manifests[stationId]!)
  }
  const next = encodeStateDocumentFile(plan.document, input.expectedBuildId)
  return { original, originalSha, next, nextSha: sha(next), plan, stateDirectory: input.stateDirectory }
}

const run = async (argv: readonly string[]): Promise<void> => {
  const child = Bun.spawn([...argv], { stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  const [status, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()])
  if (status !== 0) throw new Error(`The migration command was refused: ${stderr.slice(0, 300)}`)
}

const stageSources = async (checked: Checked, programs: OfflinePiMigrationInput["programs"]): Promise<void> => {
  const conversations = join(checked.stateDirectory, "conversations")
  const source = restoreStateDocument(JSON.parse(checked.original), { buildId: JSON.parse(checked.original).buildId, now: Date.now() }).document
  for (const { stationId, session } of oldRecords(source)) {
    if (checked.plan.skipped.some((entry) => entry.stationId === stationId && entry.id === session.id)) continue
    const directory = join(conversations, `${session.id}.launch-files`)
    try { await privateStatus(directory, "directory", 0o700) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
      await mkdir(directory, { mode: 0o700 })
      await syncOwnerDirectory(conversations)
      await privateStatus(directory, "directory", 0o700)
    }
    for (const [name, text] of Object.entries(programs[stationId]!.files ?? {})) {
      const path = join(directory, `${sha(text)}-${name}`)
      try {
        const found = await privateStatus(path, "file", 0o600)
        if (found.size !== Buffer.byteLength(text) || sha(await readFile(path)) !== sha(text)) throw new Error(`The target Pi file ${name} differs from its source.`)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
        const handle = await open(path, constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW | constants.O_WRONLY, 0o600)
        try { await handle.writeFile(text); await handle.sync() } finally { await handle.close() }
        await syncOwnerDirectory(directory)
      }
    }
    await verifyLaunchFiles(conversations, session.id, checked.plan.manifests[stationId])
  }
}

export type OfflinePiMigrationReceipt = Readonly<{
  version: 1
  buildId: string
  oldSha256: string
  newSha256: string
  count: number
  deferredRevives: PiMigrationPlan["deferredRevives"]
  inventory: PiMigrationPlan["inventory"]
  skipped: PiMigrationPlan["skipped"]
  entries: PiMigrationPlan["entries"]
  manifests: PiMigrationPlan["manifests"]
  activeSources: OfflinePiMigrationInput["activeSources"]
}>

/** Apply only after a dry-run digest was reviewed. A prior receipt allows an
 * exact retry; an ambiguous or drifted document is left untouched. */
export const applyOfflinePiMigration = async (
  input: OfflinePiMigrationInput & { readonly backupDirectory: string },
): Promise<{ readonly status: "migrated" | "already-migrated"; readonly receipt: OfflinePiMigrationReceipt }> => {
  await input.proveStopped()
  if (!isAbsolute(input.backupDirectory) || dirname(input.backupDirectory) !== dirname(input.stateDirectory) ||
    input.backupDirectory === input.stateDirectory) throw new Error("The backup must be a fresh sibling of the stopped state directory.")
  const receiptPath = join(input.backupDirectory, RECEIPT)
  let backed = false
  try { await privateStatus(input.backupDirectory, "directory", 0o700); backed = true }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
  if (!backed) {
    const checked = await inspectOfflinePiMigration(input)
    await mkdir(input.backupDirectory, { mode: 0o700 })
    await run(["cp", "-a", "--", input.stateDirectory, join(input.backupDirectory, "state")])
    await run(["sync"])
    const backup = await readFile(join(input.backupDirectory, "state", FILE))
    if (sha(backup) !== checked.originalSha) throw new Error("The fresh stopped-state backup did not match its source.")
  }
  const backupRaw = await readFile(join(input.backupDirectory, "state", FILE), "utf8")
  if (sha(backupRaw) !== input.expectedStateSha256) throw new Error("The stopped-state backup does not match the reviewed digest.")
  const checked = await inspectOfflinePiMigration({ ...input, expectedStateSha256: sha(backupRaw) }).catch(async error => {
    const current = await readFile(join(input.stateDirectory, FILE), "utf8")
    const receipt = JSON.parse(await readFile(receiptPath, "utf8")) as OfflinePiMigrationReceipt
    if (sha(current) === receipt.newSha256 && receipt.oldSha256 === sha(backupRaw) && receipt.buildId === input.expectedBuildId) {
      const before = restoreStateDocument(JSON.parse(backupRaw), { buildId: input.expectedBuildId, now: Date.now() }).document
      const planned = planPiProgramMigration(before, { ...input.intent, targetFiles: sourcesOf(input.programs) })
      const expectedNew = sha(encodeStateDocumentFile(planned.document, input.expectedBuildId))
      const expectedReceipt: OfflinePiMigrationReceipt = {
        version: 1, buildId: input.expectedBuildId, oldSha256: sha(backupRaw), newSha256: expectedNew,
        count: planned.count, deferredRevives: planned.deferredRevives, inventory: planned.inventory, skipped: planned.skipped, entries: planned.entries,
        manifests: planned.manifests, activeSources: input.activeSources,
      }
      if (JSON.stringify(receipt) !== JSON.stringify(expectedReceipt) || receipt.newSha256 !== expectedNew) throw new Error("The retained migration receipt differs from its backup and reviewed sources.")
      for (const stationId of Object.keys(planned.manifests)) await checkActiveSource(input.stateDirectory, stationId, input.expectedMachineId, input.activeSources[stationId]!, input.expectedShellAgentSha256 ?? SHELL_AGENT_SHA256)
      const conversations = join(input.stateDirectory, "conversations")
      for (const { stationId, session } of oldRecords(before)) {
        if (planned.skipped.some((entry) => entry.stationId === stationId && entry.id === session.id)) continue
        await verifyLaunchFiles(conversations, session.id, planned.manifests[stationId])
      }
      restoreStateDocument(JSON.parse(current), { buildId: input.expectedBuildId, now: Date.now() })
      return undefined
    }
    throw error
  })
  if (checked === undefined) return { status: "already-migrated", receipt: JSON.parse(await readFile(receiptPath, "utf8")) as OfflinePiMigrationReceipt }
  const receipt: OfflinePiMigrationReceipt = {
    version: 1, buildId: input.expectedBuildId, oldSha256: checked.originalSha, newSha256: checked.nextSha,
    count: checked.plan.count, deferredRevives: checked.plan.deferredRevives, inventory: checked.plan.inventory, skipped: checked.plan.skipped, entries: checked.plan.entries,
    manifests: checked.plan.manifests, activeSources: input.activeSources,
  }
  if (backed) {
    const standing = JSON.parse(await readFile(receiptPath, "utf8")) as OfflinePiMigrationReceipt
    if (JSON.stringify(standing) !== JSON.stringify(receipt)) throw new Error("The retained migration receipt differs from this attempt.")
  } else {
    await writeOwnerFile(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`, 0o600)
  }
  await stageSources(checked, input.programs)
  const beforeCommit = await inspectOfflinePiMigration(input)
  if (beforeCommit.nextSha !== checked.nextSha) throw new Error("The stopped migration plan changed before its commit.")
  await saveStateDocumentFile({ stateDirectory: input.stateDirectory, document: checked.plan.document, buildId: input.expectedBuildId,
    log: { info: () => {}, warn: () => {}, error: () => {} } })
  const accepted = await readFile(join(input.stateDirectory, FILE), "utf8")
  if (sha(accepted) !== checked.nextSha) throw new Error("The state replacement could not be confirmed against its receipt.")
  restoreStateDocument(JSON.parse(accepted), { buildId: input.expectedBuildId, now: Date.now() })
  return { status: "migrated", receipt }
}
