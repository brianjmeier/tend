/** One stopped-state replacement of Pi's pinned model-discovery source.
 * No backup, old launch file or transcript is removed by this module. */

import { createHash } from "node:crypto"
import { constants } from "node:fs"
import { lstat, link, mkdir, open, readFile, readdir, unlink } from "node:fs/promises"
import { dirname, isAbsolute, join, resolve } from "node:path"

import { piSessionFileOf } from "../../packages/tend/src/pi-transport"
import { digestStationTransferBytes } from "../../apps/daemon/src/stations/station-transfer"
import { verifyLaunchFiles } from "../../apps/daemon/src/conversations/launch-files"
import { bootIdentity } from "../../apps/daemon/src/conversations/process-groups"
import { uptime } from "node:os"
import { saveStateDocumentFile } from "../../apps/daemon/src/state/state-document-store"
import { syncOwnerDirectory, writeOwnerFile } from "../../apps/daemon/src/state/owner-file"
import { encodeStateDocumentFile, restoreStateDocument, STATE_DOCUMENT_SCHEMA_VERSION } from "../../apps/daemon/src/state/state-document-version"
import type { SessionRecord, StateDocument } from "../../apps/daemon/src/state/state-document"
import { planPiCacheFileMigration, planPiCacheFileMigrationAtHash, type PiCacheFileMigrationIntent, type PiCacheFilePlan } from "./pi-cache-file-migration"

const FILE = "state-document.json"
const SOURCE = "litellm-models.js"
const RECEIPT = "pi-cache-file-migration-receipt.json"
const MAX_RECEIPT_BYTES = 8 * 1024 * 1024
const MAX_HOST_MANIFEST_BYTES = 64 * 1024
const ACTIVE_SOURCE_SHA256 = "b50befe97dcd31ed5462459b14a527c1fc064f35d2469ac3c29ae3d4daf01906"
const ACTIVE_SOURCE_BYTES = 8_122
const sha = (bytes: string | Uint8Array): string => createHash("sha256").update(bytes).digest("hex")
const PI_NATIVE_FILE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}-[0-9]{2}-[0-9]{2}-[0-9]{3}Z_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]jsonl$/

export type CacheActiveSourceProof = Readonly<{ fingerprint: string; transferDigest: string }>
export type CacheOfflineInput = Readonly<{
  stateDirectory: string
  expectedBuildId: string
  expectedStateSha256: string
  expectedMachineId: string
  intent: PiCacheFileMigrationIntent
  activeSources: Readonly<Record<string, CacheActiveSourceProof>>
  proveStopped: () => Promise<void>
  /** Test seam; the operator CLI always uses the two pinned source hashes. */
  testHashes?: Readonly<{ target: string; bytes: number; old: string }>
  /** Test seam; production pins the reviewed hosted TS bytes above. */
  testActiveSource?: Readonly<{ sha256: string; bytes: number }>
  /** Test seam for a refused stopped-state commit. */
  saveDocument?: typeof saveStateDocumentFile
}>
export type CacheChecked = Readonly<{ original: string; oldSha256: string; nextSha256: string; plan: PiCacheFilePlan; receiptBytes: number }>
export type CacheReceipt = Readonly<{
  version: 1; buildId: string; oldSha256: string; newSha256: string; count: number
  entries: PiCacheFilePlan["entries"]
  inventory: PiCacheFilePlan["inventory"]
  rawInventory: PiCacheFilePlan["rawInventory"]
  activeSources: CacheOfflineInput["activeSources"]
}>

const receiptFor = (checked: Pick<CacheChecked, "oldSha256" | "nextSha256" | "plan">, input: CacheOfflineInput): CacheReceipt => ({
  version: 1, buildId: input.expectedBuildId, oldSha256: checked.oldSha256, newSha256: checked.nextSha256,
  count: checked.plan.count, entries: checked.plan.entries, inventory: checked.plan.inventory,
  rawInventory: checked.plan.rawInventory, activeSources: input.activeSources,
})
const receiptText = (receipt: CacheReceipt): string => `${JSON.stringify(receipt, null, 2)}\n`
/** This is the exact on-disk encoding, including whitespace and the final newline. */
export const cacheReceiptByteLength = (receipt: CacheReceipt): number => Buffer.byteLength(receiptText(receipt))
export const requireBoundedReceipt = (receipt: CacheReceipt): number => {
  const bytes = cacheReceiptByteLength(receipt)
  if (bytes > MAX_RECEIPT_BYTES) throw new Error("The cache receipt exceeds its 8 MiB retry/readback bound.")
  return bytes
}

const privateStatus = async (path: string, kind: "file" | "directory", modes: readonly number[], maxBytes = Number.MAX_SAFE_INTEGER) => {
  const found = await lstat(path)
  if (found.isSymbolicLink() || found.uid !== process.getuid?.() || !modes.includes(found.mode & 0o777) ||
    (kind === "file" ? !found.isFile() || found.nlink !== 1 || found.size > maxBytes : !found.isDirectory())) {
    throw new Error(`The private cache migration ${kind} at ${path} is unsafe.`)
  }
  return found
}
const privateRead = async (path: string, maxBytes: number): Promise<Buffer> => {
  const before = await privateStatus(path, "file", [0o600], maxBytes)
  const handle = await open(path, constants.O_NOFOLLOW | constants.O_RDONLY)
  try {
    const opened = await handle.stat()
    if (opened.dev !== before.dev || opened.ino !== before.ino || opened.size !== before.size) throw new Error("The private cache file changed before read.")
    const bytes = await handle.readFile()
    const after = await handle.stat(), standing = await lstat(path)
    if (bytes.length !== before.size || after.dev !== before.dev || after.ino !== before.ino || after.size !== before.size ||
      after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs || standing.dev !== before.dev || standing.ino !== before.ino) {
      throw new Error("The private cache file changed during read.")
    }
    return bytes
  } finally { await handle.close() }
}

const recordsOf = (document: StateDocument) => [
  ...document.stations.flatMap((station) => station.sessions.map((session) => ({ stationId: station.id, session }))),
  ...document.archived.map(({ stationId, session }) => ({ stationId, session })),
]

const proveNoChildWriter = async (conversations: string): Promise<void> => {
  for (const name of await readdir(conversations)) {
    if (!name.endsWith(".process-group")) continue
    if (!/^sess-[a-zA-Z0-9-]+[.]process-group$/.test(name)) throw new Error("A process-group note has an invalid identity.")
    const path = join(conversations, name)
    await privateStatus(path, "file", [0o600], 256)
    const note = JSON.parse(await readFile(path, "utf8")) as { pgid?: unknown; boot?: unknown }
    if (!Number.isSafeInteger(note.pgid) || Number(note.pgid) <= 1 || !Number.isSafeInteger(note.boot)) throw new Error("A process-group note is invalid.")
    if (Math.abs(Number(note.boot) - bootIdentity(Date.now(), uptime())) > 5) continue
    try { process.kill(-Number(note.pgid), 0); throw new Error(`A Pi process group ${note.pgid} survived daemon stop.`) }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error }
  }
}

const proveActiveSource = async (stateDirectory: string, stationId: string, machineId: string, proof: CacheActiveSourceProof,
  sourceIdentity: { sha256: string; bytes: number } = { sha256: ACTIVE_SOURCE_SHA256, bytes: ACTIVE_SOURCE_BYTES }): Promise<void> => {
  await privateStatus(join(stateDirectory, "hosted-stations"), "directory", [0o700])
  const root = join(stateDirectory, "hosted-stations", stationId)
  await privateStatus(root, "directory", [0o700])
  const manifest = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await privateRead(join(root, ".tend-host.json"), MAX_HOST_MANIFEST_BYTES))) as Record<string, unknown>
  if (manifest.version !== 1 || manifest.machineId !== machineId || (manifest.stationId ?? manifest.contextId) !== stationId || manifest.removed === true ||
    manifest.fingerprint !== proof.fingerprint || manifest.transferDigest !== proof.transferDigest ||
    !Number.isSafeInteger(manifest.activatedRevision)) throw new Error(`The ${stationId} active cache-only source differs from its receipt.`)
  const activeSource = await privateRead(join(root, "lib", "litellm-model-discovery.ts"), sourceIdentity.bytes)
  if (activeSource.byteLength !== sourceIdentity.bytes || sha(activeSource) !== sourceIdentity.sha256) {
    throw new Error(`The ${stationId} active cache-only source differs from its reviewed bytes.`)
  }
  const files: Array<{ path: string; bytes: Uint8Array }> = []
  let total = 0
  const walk = async (directory: string, prefix: string): Promise<void> => {
    for (const name of await readdir(directory)) {
      if (prefix === "" && name === ".tend-host.json") continue
      if (name === "." || name === ".." || name.includes("/") || name.includes("\\")) throw new Error("A hosted source path is unsafe.")
      const logical = prefix === "" ? name : `${prefix}/${name}`
      const path = join(directory, name)
      const found = await lstat(path)
      if (found.isSymbolicLink() || found.uid !== process.getuid?.() || (found.mode & 0o077) !== 0) throw new Error("A hosted source file is unsafe.")
      if (found.isDirectory()) { await walk(path, logical); continue }
      if (!found.isFile() || found.nlink !== 1 || files.length >= 4_096 || total + found.size > 64 * 1024 * 1024) throw new Error("The hosted source exceeds its bound.")
      const bytes = await readFile(path), after = await lstat(path)
      if (after.dev !== found.dev || after.ino !== found.ino || after.size !== found.size || after.mtimeMs !== found.mtimeMs) throw new Error("A hosted source file changed during read.")
      total += bytes.byteLength
      files.push({ path: logical, bytes })
    }
  }
  await walk(root, "")
  if (digestStationTransferBytes(files) !== proof.transferDigest) throw new Error(`The ${stationId} source tree changed after activation.`)
}

const selectedTranscript = (conversations: string, session: SessionRecord): string => {
  const run = session.run
  if (run?.kind !== "conversation") throw new Error("The cache migration found no conversation.")
  if (run.stateDir !== undefined) {
    if (run.stateDir !== join(conversations, session.id)) throw new Error(`The Pi session ${session.id} has an unreviewed state directory.`)
    return piSessionFileOf(run.stateDir, run.resume)
  }
  const path = run.sessionFile
  if (path === undefined || dirname(path) !== conversations ||
    !(path === join(conversations, `${session.id}.jsonl`) || PI_NATIVE_FILE.test(path.slice(conversations.length + 1)))) {
    throw new Error(`The Pi session ${session.id} has an unreviewed transcript locator.`)
  }
  return path
}

const checkRecordFiles = async (conversations: string, session: SessionRecord): Promise<void> => {
  const run = session.run
  if (run?.kind !== "conversation" || run.program !== "pi") return
  if (session.alive || run.summary.status !== "exited") throw new Error(`The Pi session ${session.id} still runs.`)
  const selected = selectedTranscript(conversations, session)
  if (run.stateDir !== undefined) await privateStatus(run.stateDir, "directory", [0o700])
  const transcript = await privateStatus(selected, "file", [0o600, 0o644], 64 * 1024 * 1024)
  if (transcript.size === 0) throw new Error(`The Pi session ${session.id} has an empty transcript.`)
  await verifyLaunchFiles(conversations, session.id, run.files)
}

const inspect = async (input: CacheOfflineInput): Promise<CacheChecked> => {
  await input.proveStopped()
  if (!isAbsolute(input.stateDirectory) || !/^[0-9a-f]{64}$/.test(input.expectedStateSha256)) throw new Error("The stopped cache-state path or digest is invalid.")
  await privateStatus(dirname(input.stateDirectory), "directory", [0o700])
  await privateStatus(input.stateDirectory, "directory", [0o700])
  const conversations = join(input.stateDirectory, "conversations")
  await privateStatus(conversations, "directory", [0o700])
  await proveNoChildWriter(conversations)
  const bytes = await privateRead(join(input.stateDirectory, FILE), 128 * 1024 * 1024)
  const oldSha256 = sha(bytes)
  if (oldSha256 !== input.expectedStateSha256) throw new Error("The stopped cache-state document changed after review.")
  const parsed = JSON.parse(bytes.toString("utf8")) as Record<string, unknown>
  if (parsed.schemaVersion !== STATE_DOCUMENT_SCHEMA_VERSION || parsed.buildId !== input.expectedBuildId) throw new Error("The cache-state schema or build differs from alpha.48.")
  const document = restoreStateDocument(parsed, { buildId: input.expectedBuildId, now: Date.now() }).document
  const plan = input.testHashes === undefined
    ? planPiCacheFileMigration(document, input.intent)
    : planPiCacheFileMigrationAtHash(document, input.intent, input.testHashes.target, input.testHashes.bytes, input.testHashes.old)
  for (const stationId of ["workers", "prs", "retrospective"]) {
    const proof = input.activeSources[stationId]
    if (proof === undefined) throw new Error(`The ${stationId} cache-only source has no activation proof.`)
    await proveActiveSource(input.stateDirectory, stationId, input.expectedMachineId, proof, input.testActiveSource)
  }
  if (Object.keys(input.activeSources).sort().join(",") !== "prs,retrospective,workers") throw new Error("The cache-only source proof names other stations.")
  const included = new Set(plan.entries.map((entry) => entry.id))
  for (const { session } of recordsOf(document)) {
    if (included.has(session.id) || (session.run?.kind === "conversation" && session.run.program === "pi" &&
      session.run.files?.[SOURCE] === plan.targetHash)) await checkRecordFiles(conversations, session)
  }
  const nextSha256 = sha(encodeStateDocumentFile(plan.document, input.expectedBuildId))
  const receiptBytes = requireBoundedReceipt(receiptFor({ oldSha256, nextSha256, plan }, input))
  return { original: bytes.toString("utf8"), oldSha256, nextSha256, plan, receiptBytes }
}

export const inspectOfflinePiCacheMigration = inspect

const run = async (argv: readonly string[]): Promise<void> => {
  const child = Bun.spawn([...argv], { stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()])
  if (code !== 0) throw new Error(`The stopped cache command failed: ${stderr.slice(0, 300)}`)
}

const stageSourceAt = async (directory: string, targetHash: string, source: string): Promise<void> => {
  const final = join(directory, `${targetHash}-${SOURCE}`)
  const incoming = join(directory, `.incoming-${targetHash}-${SOURCE}`)
  const expectedBytes = Buffer.byteLength(source)
  const readStage = async (path: string, links: number[]) => {
    const found = await lstat(path)
    if (!found.isFile() || found.isSymbolicLink() || found.uid !== process.getuid?.() ||
      (found.mode & 0o777) !== 0o600 || !links.includes(found.nlink) || found.size > 256 * 1024) throw new Error("A cache source stage is unsafe.")
    const handle = await open(path, constants.O_NOFOLLOW | constants.O_RDONLY)
    try {
      const before = await handle.stat(), bytes = await handle.readFile(), after = await handle.stat()
      if (before.dev !== found.dev || before.ino !== found.ino || after.dev !== found.dev || after.ino !== found.ino ||
        after.size !== found.size || after.mtimeMs !== found.mtimeMs || bytes.length !== found.size) throw new Error("A cache source stage changed during read.")
      return { found, bytes }
    } finally { await handle.close() }
  }
  const valid = (bytes: Uint8Array) => bytes.byteLength === expectedBytes && sha(bytes) === targetHash
  const existingFinal = await lstat(final).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined
    throw error
  })
  if (existingFinal !== undefined) {
    if (existingFinal.nlink === 1) {
      if (!valid(await privateRead(final, 256 * 1024))) throw new Error("The published cache source differs from the reviewed bytes.")
      return
    }
    const linked = await readStage(final, [2]), staged = await readStage(incoming, [2])
    if (linked.found.dev !== staged.found.dev || linked.found.ino !== staged.found.ino || !valid(linked.bytes)) {
      throw new Error("The linked cache source cannot be recovered safely.")
    }
    await unlink(incoming)
    await syncOwnerDirectory(directory)
    if (!valid(await privateRead(final, 256 * 1024))) throw new Error("The recovered cache source differs from its reviewed bytes.")
    return
  }
  const existingStage = await lstat(incoming).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined
    throw error
  })
  if (existingStage !== undefined) {
    const staged = await readStage(incoming, [1])
    if (!valid(staged.bytes)) {
      /* Only this exact new-source temp is cleared; no old source or
         published file is touched. The backup/receipt retain its cause. */
      await unlink(incoming)
      await syncOwnerDirectory(directory)
    }
  }
  const remainingStage = await lstat(incoming).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined
    throw error
  })
  if (remainingStage === undefined) {
    const handle = await open(incoming, constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW | constants.O_WRONLY, 0o600)
    try { await handle.writeFile(source); await handle.sync() } finally { await handle.close() }
    await syncOwnerDirectory(directory)
  }
  const staged = await readStage(incoming, [1])
  if (!valid(staged.bytes)) throw new Error("The cache source stage was incomplete after write.")
  await link(incoming, final) // Atomic no-replace publication; EEXIST refuses.
  await syncOwnerDirectory(directory)
  const linked = await lstat(final), sourceLink = await lstat(incoming)
  if (linked.dev !== sourceLink.dev || linked.ino !== sourceLink.ino || linked.nlink !== 2 || sourceLink.nlink !== 2) {
    throw new Error("The cache source link changed before stage retirement.")
  }
  await unlink(incoming)
  await syncOwnerDirectory(directory)
  if (!valid(await privateRead(final, 256 * 1024))) throw new Error("The published cache source differs from its reviewed bytes.")
}

const stage = async (checked: CacheChecked, input: CacheOfflineInput): Promise<void> => {
  const conversations = join(input.stateDirectory, "conversations")
  const source = restoreStateDocument(JSON.parse(checked.original), { buildId: input.expectedBuildId, now: Date.now() }).document
  const byId = new Map(recordsOf(source).map(({ session }) => [session.id, session]))
  for (const entry of checked.plan.entries) {
    const session = byId.get(entry.id)!
    const directory = join(conversations, `${session.id}.launch-files`)
    await privateStatus(directory, "directory", [0o700])
    await stageSourceAt(directory, checked.plan.targetHash, input.intent.targetSource)
    const migrated = checked.plan.document.stations.flatMap((station) => station.sessions).find((candidate) => candidate.id === entry.id) ??
      checked.plan.document.archived.find((candidate) => candidate.session.id === entry.id)?.session
    if (migrated?.run?.kind !== "conversation") throw new Error("The staged cache session changed in the plan.")
    await verifyLaunchFiles(conversations, entry.id, migrated.run.files)
  }
}

export const applyOfflinePiCacheMigration = async (input: CacheOfflineInput & { readonly backupDirectory: string }): Promise<{ status: "migrated" | "already-migrated"; receipt: CacheReceipt }> => {
  await input.proveStopped()
  if (!isAbsolute(input.backupDirectory) || dirname(input.backupDirectory) !== dirname(input.stateDirectory) || input.backupDirectory === input.stateDirectory) {
    throw new Error("The cache backup must be a fresh sibling of state.")
  }
  const receiptPath = join(input.backupDirectory, RECEIPT)
  let hasBackup = false
  try { await privateStatus(input.backupDirectory, "directory", [0o700]); hasBackup = true }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
  if (!hasBackup) {
    const checked = await inspect(input)
    await mkdir(input.backupDirectory, { mode: 0o700 })
    await run(["cp", "-a", "--", input.stateDirectory, join(input.backupDirectory, "state")])
    await run(["sync"])
    await privateStatus(input.backupDirectory, "directory", [0o700])
    await privateStatus(join(input.backupDirectory, "state"), "directory", [0o700])
    if (sha(await privateRead(join(input.backupDirectory, "state", FILE), 128 * 1024 * 1024)) !== checked.oldSha256) throw new Error("The cache backup differs from stopped state.")
  } else {
    try { await privateStatus(receiptPath, "file", [0o600], MAX_RECEIPT_BYTES) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        throw new Error("This backup has no durable cache receipt; retain it and retry with a fresh backup path.")
      }
      throw error
    }
  }
  await privateStatus(input.backupDirectory, "directory", [0o700])
  await privateStatus(join(input.backupDirectory, "state"), "directory", [0o700])
  await privateStatus(join(input.backupDirectory, "state", "conversations"), "directory", [0o700])
  const backed = await privateRead(join(input.backupDirectory, "state", FILE), 128 * 1024 * 1024)
  if (sha(backed) !== input.expectedStateSha256) throw new Error("The cache backup differs from the reviewed digest.")
  const checked = await inspect(input).catch(async (error) => {
    const current = await privateRead(join(input.stateDirectory, FILE), 128 * 1024 * 1024)
    const receipt = JSON.parse((await privateRead(receiptPath, MAX_RECEIPT_BYTES)).toString("utf8")) as CacheReceipt
    if (sha(current) !== receipt.newSha256 || receipt.oldSha256 !== sha(backed) || receipt.buildId !== input.expectedBuildId) throw error
    const before = restoreStateDocument(JSON.parse(backed.toString("utf8")), { buildId: input.expectedBuildId, now: Date.now() }).document
    const planned = input.testHashes === undefined ? planPiCacheFileMigration(before, input.intent) :
      planPiCacheFileMigrationAtHash(before, input.intent, input.testHashes.target, input.testHashes.bytes, input.testHashes.old)
    const expected = receiptFor({ oldSha256: sha(backed), nextSha256: sha(encodeStateDocumentFile(planned.document, input.expectedBuildId)), plan: planned }, input)
    if (JSON.stringify(receipt) !== JSON.stringify(expected)) throw new Error("The cache receipt differs from its private backup.")
    const accepted = restoreStateDocument(JSON.parse(current.toString("utf8")), { buildId: input.expectedBuildId, now: Date.now() }).document
    const conversations = join(input.stateDirectory, "conversations")
    await privateStatus(conversations, "directory", [0o700])
    await proveNoChildWriter(conversations)
    for (const stationId of ["workers", "prs", "retrospective"]) {
      await proveActiveSource(input.stateDirectory, stationId, input.expectedMachineId, input.activeSources[stationId]!, input.testActiveSource)
    }
    const included = new Set(planned.entries.map((entry) => entry.id))
    for (const { session } of recordsOf(accepted)) {
      if (included.has(session.id) || (session.run?.kind === "conversation" && session.run.program === "pi" &&
        session.run.files?.[SOURCE] === planned.targetHash)) await checkRecordFiles(conversations, session)
    }
    return undefined
  })
  if (checked === undefined) return { status: "already-migrated", receipt: JSON.parse((await privateRead(receiptPath, MAX_RECEIPT_BYTES)).toString("utf8")) as CacheReceipt }
  const receipt = receiptFor(checked, input)
  if (hasBackup) {
    const standing = JSON.parse((await privateRead(receiptPath, MAX_RECEIPT_BYTES)).toString("utf8")) as CacheReceipt
    if (JSON.stringify(standing) !== JSON.stringify(receipt)) throw new Error("The prior cache receipt differs from this attempt.")
  } else {
    if (requireBoundedReceipt(receipt) !== checked.receiptBytes) throw new Error("The reviewed cache receipt size changed.")
    await writeOwnerFile(receiptPath, receiptText(receipt), 0o600)
  }
  await stage(checked, input)
  if ((await inspect(input)).nextSha256 !== checked.nextSha256) throw new Error("The stopped cache state changed before commit.")
  await (input.saveDocument ?? saveStateDocumentFile)({ stateDirectory: input.stateDirectory, document: checked.plan.document, buildId: input.expectedBuildId,
    log: { info: () => {}, warn: () => {}, error: () => {} } })
  const accepted = await privateRead(join(input.stateDirectory, FILE), 128 * 1024 * 1024)
  if (sha(accepted) !== checked.nextSha256) throw new Error("The cache-state commit could not be confirmed.")
  restoreStateDocument(JSON.parse(accepted.toString("utf8")), { buildId: input.expectedBuildId, now: Date.now() })
  return { status: "migrated", receipt }
}
