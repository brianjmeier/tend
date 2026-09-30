#!/usr/bin/env bun
/** Review-only until the operator explicitly chooses --apply yes. The pass
 * invokes sessions.revive once per receipt entry, never sessions.prompt. */

import { createHash } from "node:crypto"
import { constants } from "node:fs"
import { lstat, open, readFile, realpath } from "node:fs/promises"
import { homedir } from "node:os"
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path"

import { piSessionFileOf } from "../../packages/tend/src/pi-transport"
import { TEND_BUILD_ID, WIRE_PROTOCOL_VERSION } from "../../packages/protocol/src/wire-vocabulary"
import { deriveArtifactGeneration } from "../../apps/daemon/src/machines/artifact-generation"
import { createRemoteDaemonPlan } from "../../apps/daemon/src/machines/remote-daemon-plan"
import { restoreStateDocument, STATE_DOCUMENT_SCHEMA_VERSION } from "../../apps/daemon/src/state/state-document-version"
import type { SessionRecord, StateDocument } from "../../apps/daemon/src/state/state-document"
import type { OfflinePiMigrationReceipt } from "./pi-program-migration-offline"
import { reviewDeferredPiRevives, runBoundedPiRevives } from "./pi-resume"

const ROOT = join(homedir(), ".local", "share", "dev.michiadas.tend")
const STATE = join(ROOT, "state")
const BUN = "/nix/store/a9gabjjwk0617csjlgm5f6gz5fv9jq11-bun-1.3.2/bin/bun"
const BUN_SHA = "a0db30fcf491c85f41ddd82286e3c3e20caed5f36b2d356a4c5f25a5012022d4"
const MAX_TRANSCRIPT = 64 * 1024 * 1024
const MAX_CALL_MS = 90_000
const MAX_PASS_MS = 30 * 60_000
const MAX_INTENTS = 40
const hex = /^[0-9a-f]{64}$/
const MACHINE = "brian_theoai_ai@dev-brian"

const sha = (bytes: string | Uint8Array): string => createHash("sha256").update(bytes).digest("hex")
export const provePrivateDirectory = async (path: string): Promise<void> => {
  const found = await lstat(path)
  if (!found.isDirectory() || found.isSymbolicLink() || found.uid !== process.getuid?.() || (found.mode & 0o777) !== 0o700) {
    throw new Error(`The private resume directory at ${path} is unsafe.`)
  }
}
const privateFile = async (path: string, modes: readonly number[], maxBytes: number) => {
  const found = await lstat(path)
  if (!found.isFile() || found.isSymbolicLink() || found.uid !== process.getuid?.() || found.nlink !== 1 ||
    !modes.includes(found.mode & 0o777) || found.size === 0 || found.size > maxBytes) throw new Error(`The private resume file at ${path} is unsafe.`)
  return found
}

const readPrivateBytes = async (path: string, modes: readonly number[], maxBytes: number): Promise<Buffer> => {
  const before = await privateFile(path, modes, maxBytes)
  const handle = await open(path, constants.O_NOFOLLOW | constants.O_RDONLY)
  try {
    const opened = await handle.stat()
    if (!opened.isFile() || opened.dev !== before.dev || opened.ino !== before.ino || opened.uid !== before.uid ||
      opened.mode !== before.mode || opened.nlink !== before.nlink || opened.size !== before.size) {
      throw new Error(`The private resume file at ${path} changed before read.`)
    }
    const bytes = await handle.readFile()
    const after = await handle.stat(), standing = await lstat(path)
    if (bytes.length !== before.size || after.dev !== before.dev || after.ino !== before.ino ||
      after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs ||
      standing.dev !== before.dev || standing.ino !== before.ino || standing.isSymbolicLink()) {
      throw new Error(`The private resume file at ${path} changed during read.`)
    }
    return bytes
  } finally { await handle.close() }
}

const checkedDocument = async (path: string): Promise<StateDocument> => {
  await provePrivateDirectory(dirname(path))
  const raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await readPrivateBytes(path, [0o600], 128 * 1024 * 1024))) as Record<string, unknown>
  if (raw.schemaVersion !== STATE_DOCUMENT_SCHEMA_VERSION || raw.buildId !== TEND_BUILD_ID) throw new Error("The resume document has another schema or writing build.")
  return restoreStateDocument(raw, { buildId: TEND_BUILD_ID, now: Date.now() }).document
}

const find = (document: StateDocument, stationId: string, id: string): SessionRecord | undefined =>
  document.stations.find((station) => station.id === stationId)?.sessions.find((session) => session.id === id)

const selectedTranscript = (session: SessionRecord): string => {
  if (session.run?.kind !== "conversation") throw new Error(`The session ${session.id} is not a conversation.`)
  const conversations = join(STATE, "conversations")
  const path = session.run.stateDir === undefined ? session.run.sessionFile : piSessionFileOf(session.run.stateDir, session.run.resume)
  const exact = session.run.stateDir === undefined
    ? path !== undefined && dirname(path) === conversations
    : session.run.stateDir === join(conversations, session.id) && path !== undefined && dirname(path) === session.run.stateDir
  if (!exact || path === undefined || !isAbsolute(path) || !resolve(path).startsWith(`${resolve(conversations)}/`)) {
    throw new Error(`The session ${session.id} has no private transcript locator.`)
  }
  return path
}

const checkedParent = async (path: string, stateRoot: string): Promise<void> => {
  const conversations = join(stateRoot, "conversations")
  const parent = dirname(path)
  for (const directory of [stateRoot, conversations, ...(parent === conversations ? [] : [parent])]) {
    const found = await lstat(directory)
    if (!found.isDirectory() || found.isSymbolicLink() || found.uid !== process.getuid?.() || (found.mode & 0o777) !== 0o700) {
      throw new Error(`The transcript ancestor at ${directory} is unsafe.`)
    }
  }
}

const unchangedTranscript = async (backupState: string, prior: SessionRecord, current: SessionRecord): Promise<void> => {
  const original = selectedTranscript(prior)
  const backupTranscript = join(backupState, relative(STATE, original))
  const currentTranscript = selectedTranscript(current)
  await checkedParent(backupTranscript, backupState)
  await checkedParent(currentTranscript, STATE)
  const saved = await digestFile(backupTranscript), standing = await digestFile(currentTranscript)
  if (saved.size !== standing.size || saved.sha256 !== standing.sha256) {
    throw new Error(`The conversation ${current.id} transcript changed since the stopped-state backup.`)
  }
}

const preservedPrefix = async (backupState: string, prior: SessionRecord, current: SessionRecord): Promise<void> => {
  const original = selectedTranscript(prior)
  const backupTranscript = join(backupState, relative(STATE, original))
  const currentTranscript = selectedTranscript(current)
  await checkedParent(backupTranscript, backupState)
  await checkedParent(currentTranscript, STATE)
  const saved = await digestFile(backupTranscript)
  if (await prefixDigest(currentTranscript, saved.size) !== saved.sha256) {
    throw new Error(`The conversation ${current.id} no longer has its saved transcript prefix.`)
  }
  await metadataOnlyTail(currentTranscript, saved.size)
}

export const digestFile = async (path: string, limit = MAX_TRANSCRIPT): Promise<{ size: number; sha256: string }> => {
  const before = await privateFile(path, [0o600, 0o644], limit)
  const handle = await open(path, constants.O_NOFOLLOW | constants.O_RDONLY)
  const digest = createHash("sha256")
  try {
    let offset = 0
    const buffer = Buffer.alloc(64 * 1024)
    while (offset < before.size) {
      const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, before.size - offset), offset)
      if (bytesRead === 0) throw new Error(`The transcript at ${path} ended during inspection.`)
      digest.update(buffer.subarray(0, bytesRead))
      offset += bytesRead
    }
    const after = await handle.stat(), standing = await lstat(path)
    if (after.dev !== before.dev || after.ino !== before.ino || after.size !== before.size ||
      after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs ||
      standing.dev !== before.dev || standing.ino !== before.ino) throw new Error(`The transcript at ${path} changed while it was checked.`)
  } finally { await handle.close() }
  return { size: before.size, sha256: digest.digest("hex") }
}

export const prefixDigest = async (path: string, length: number): Promise<string> => {
  const status = await privateFile(path, [0o600, 0o644], MAX_TRANSCRIPT)
  if (status.size < length) throw new Error("The revived transcript lost part of its earlier history.")
  const handle = await open(path, constants.O_NOFOLLOW | constants.O_RDONLY)
  const digest = createHash("sha256")
  try {
    let offset = 0
    const buffer = Buffer.alloc(64 * 1024)
    while (offset < length) {
      const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, length - offset), offset)
      if (bytesRead === 0) throw new Error("The revived transcript ended before its saved history.")
      digest.update(buffer.subarray(0, bytesRead))
      offset += bytesRead
    }
    const after = await lstat(path)
    if (after.dev !== status.dev || after.ino !== status.ino) throw new Error("The revived transcript changed during its prefix check.")
  } finally { await handle.close() }
  return digest.digest("hex")
}

/** A revive may append Pi's model selection metadata; a user, assistant or
 * tool row is evidence of a new turn and stops this maintenance pass. */
export const metadataOnlyTail = async (path: string, prefixBytes: number): Promise<void> => {
  const standing = await privateFile(path, [0o600, 0o644], MAX_TRANSCRIPT)
  const remaining = standing.size - prefixBytes
  if (!Number.isSafeInteger(prefixBytes) || prefixBytes <= 0 || remaining < 0 || remaining > 64 * 1024) {
    throw new Error("The revived transcript has an unsafe metadata tail.")
  }
  const handle = await open(path, constants.O_NOFOLLOW | constants.O_RDONLY)
  try {
    const boundary = Buffer.alloc(1)
    const edge = await handle.read(boundary, 0, 1, prefixBytes - 1)
    if (edge.bytesRead !== 1 || boundary[0] !== 10) throw new Error("The saved transcript did not end at a JSONL row boundary.")
    if (remaining === 0) return
    const bytes = Buffer.alloc(remaining)
    let offset = 0
    while (offset < remaining) {
      const read = await handle.read(bytes, offset, remaining - offset, prefixBytes + offset)
      if (read.bytesRead === 0) throw new Error("The revived transcript metadata tail was truncated.")
      offset += read.bytesRead
    }
    const after = await lstat(path)
    if (after.dev !== standing.dev || after.ino !== standing.ino || after.size !== standing.size ||
      after.mtimeMs !== standing.mtimeMs || after.ctimeMs !== standing.ctimeMs || bytes.at(-1) !== 10) {
      throw new Error("The revived transcript metadata tail changed or is incomplete.")
    }
    const lines = new TextDecoder("utf-8", { fatal: true }).decode(bytes).slice(0, -1).split("\n")
    if (lines.length > 8 || lines.some((line) => line.length === 0)) throw new Error("The revived transcript has too many metadata rows.")
    for (const line of lines) {
      let row: unknown
      try { row = JSON.parse(line) } catch { throw new Error("The revived transcript has malformed metadata JSONL.") }
      if (typeof row !== "object" || row === null || Array.isArray(row)) throw new Error("The revived transcript contains a non-metadata row.")
      const record = row as Record<string, unknown>
      if (Object.keys(record).sort().join(",") !== "id,modelId,parentId,provider,timestamp,type" || record.type !== "model_change" ||
        typeof record.id !== "string" || record.id.length === 0 || record.id.length > 128 ||
        typeof record.parentId !== "string" || record.parentId.length === 0 || record.parentId.length > 128 ||
        typeof record.timestamp !== "string" || !Number.isFinite(Date.parse(record.timestamp)) ||
        typeof record.provider !== "string" || record.provider.length === 0 || record.provider.length > 256 ||
        typeof record.modelId !== "string" || record.modelId.length === 0 || record.modelId.length > 256) {
        throw new Error("The revived transcript contains a prompt or another non-metadata row.")
      }
    }
  } finally { await handle.close() }
}

const boundedResponse = async (response: Response): Promise<string> => {
  const reader = response.body?.getReader()
  if (reader === undefined) throw new Error("The revive RPC returned no answer.")
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const next = await reader.read()
      if (next.done) break
      length += next.value.byteLength
      if (length > 64 * 1024) throw new Error("The revive RPC answer exceeded its bound.")
      chunks.push(next.value)
    }
  } finally { await reader.cancel().catch(() => undefined); reader.releaseLock() }
  return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, length))
}

const socketPath = `/tmp/tend-daemon-${process.getuid?.() ?? 0}/tend.sock`
export const proveSocketCustody = async (path: string): Promise<{ pid: number; socketDevice: number; socketInode: number; lockDevice: number; lockInode: number }> => {
  const runtime = dirname(path)
  const directory = await lstat(runtime)
  if (!directory.isDirectory() || directory.isSymbolicLink() || directory.uid !== process.getuid?.() ||
    (directory.mode & 0o777) !== 0o700 ||
    (process.platform === "linux" ? directory.nlink !== 2 : directory.nlink < 1)) throw new Error("The Tend runtime socket directory is unsafe.")
  const socket = await lstat(path)
  if (!socket.isSocket() || socket.isSymbolicLink() || socket.uid !== process.getuid?.() ||
    (socket.mode & 0o777) !== 0o700 || socket.nlink !== 1) throw new Error("The Tend Unix socket is unsafe.")
  const lockPath = `${path}.lock`
  const lock = await privateFile(lockPath, [0o600], 256)
  const text = new TextDecoder("utf-8", { fatal: true }).decode(await readPrivateBytes(lockPath, [0o600], 256))
  const value = JSON.parse(text) as Record<string, unknown>
  if (Object.keys(value).sort().join(",") !== "pid,uid,version" || value.version !== 1 || value.uid !== process.getuid?.() ||
    !Number.isSafeInteger(value.pid) || Number(value.pid) <= 1) throw new Error("The Tend socket lock is invalid.")
  return { pid: Number(value.pid), socketDevice: socket.dev, socketInode: socket.ino, lockDevice: lock.dev, lockInode: lock.ino }
}

const daemonInstance = async (generation: string): Promise<string> => {
  const unixFetch = fetch as UnixFetch
  const response = await unixFetch("http://tend.local/v1/health", { unix: socketPath, method: "GET", signal: AbortSignal.timeout(5_000) })
  const text = await boundedResponse(response)
  const value = JSON.parse(text) as Record<string, unknown>
  if (response.status !== 200 || value.status !== "ready" || value.buildId !== TEND_BUILD_ID ||
    value.protocolVersion !== WIRE_PROTOCOL_VERSION || typeof value.daemonInstanceId !== "string" ||
    value.artifactGeneration !== generation || !/^[0-9a-f-]{36}$/.test(value.daemonInstanceId)) throw new Error("The remote Tend daemon health identity changed or was refused.")
  return value.daemonInstanceId
}

const proveService = async (pid: number): Promise<string> => {
  const unit = "dev.michiadas.tend.daemon.service"
  const child = Bun.spawn(["systemctl", "--user", "show", unit,
    "--property=UnitFileState,LoadState,FragmentPath,DropInPaths,NeedDaemonReload,ActiveState,SubState,MainPID"],
    { stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  const timeout = setTimeout(() => child.kill(), 5_000)
  let code: number, output: string
  try { [code, output] = await Promise.all([child.exited, new Response(child.stdout).text()]) }
  finally { clearTimeout(timeout) }
  if (code !== 0 || output.length > 4096) throw new Error("The active Tend systemd service could not be proved.")
  const properties = new Map(output.trimEnd().split("\n").map((line) => {
    const at = line.indexOf("=")
    return [line.slice(0, at), line.slice(at + 1)] as const
  }))
  const expected = new Map([
    ["UnitFileState", "enabled"], ["LoadState", "loaded"],
    ["FragmentPath", join(homedir(), ".config", "systemd", "user", unit)],
    ["DropInPaths", ""], ["NeedDaemonReload", "no"],
    ["ActiveState", "active"], ["SubState", "running"], ["MainPID", String(pid)],
  ])
  if (properties.size !== expected.size || [...expected].some(([key, value]) => properties.get(key) !== value)) {
    throw new Error("The Unix socket does not belong to the expected active Tend service.")
  }
  const plan = createRemoteDaemonPlan({ remoteUid: String(process.getuid?.()), machineId: MACHINE, remoteHome: homedir() })
  const status = await readFile(`/proc/${pid}/status`, "utf8")
  const uids = /^Uid:\s+([0-9]+)\s+([0-9]+)\s+([0-9]+)\s+([0-9]+)/m.exec(status)
  if (uids === null || uids.slice(1).some((uid) => uid !== String(process.getuid?.()))) throw new Error("The Tend service process has another owner.")
  const command = await readFile(`/proc/${pid}/cmdline`)
  if (command.byteLength > 4096 || command.at(-1) !== 0 ||
    JSON.stringify(command.toString("utf8").slice(0, -1).split("\0")) !== JSON.stringify(plan.process.argv)) {
    throw new Error("The Tend service process command differs from its active generation.")
  }
  await provePrivateDirectory(ROOT)
  await provePrivateDirectory(plan.active.directory)
  const manifest = new TextDecoder("utf-8", { fatal: true }).decode(await readPrivateBytes(plan.active.manifestPath, [0o600], 256))
  const pair = /^runtime ([0-9a-f]{64})\ndaemon ([0-9a-f]{64})\n$/.exec(manifest)
  if (pair === null) throw new Error("The active Tend artifact manifest is invalid.")
  return deriveArtifactGeneration(pair[1]!, pair[2]!)
}

const proveServer = async (): Promise<{ instance: string; pid: number; socketDevice: number; socketInode: number; lockDevice: number; lockInode: number; generation: string }> => {
  const socket = await proveSocketCustody(socketPath)
  const generation = await proveService(socket.pid)
  const instance = await daemonInstance(generation)
  return { instance, ...socket, generation }
}

type UnixFetch = (url: string, init: RequestInit & { unix: string }) => Promise<Response>
export const reviveRpc = async (
  id: string,
  deadlineMs: number,
  socketPath = `/tmp/tend-daemon-${process.getuid?.() ?? 0}/tend.sock`,
  unixFetch: UnixFetch = fetch as UnixFetch,
): Promise<void> => {
  const response = await unixFetch("http://tend.local/v1/rpc/sessions.revive", {
    unix: socketPath, method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ id }), signal: AbortSignal.timeout(deadlineMs),
  })
  const body = await boundedResponse(response)
  if (response.status !== 200) throw new Error(`Revive refused for ${id}: ${body.slice(0, 240)}`)
}

const proveRuntime = async (bundleSha: string): Promise<void> => {
  if (!hex.test(bundleSha) || Bun.version !== "1.3.2" || await realpath(process.execPath) !== BUN) throw new Error("The resume pass is not running on the reviewed Bun runtime.")
  const runtime = await lstat(BUN)
  if (!runtime.isFile() || runtime.isSymbolicLink() || runtime.uid !== 0 || runtime.nlink !== 1 || (runtime.mode & 0o777) !== 0o555 || runtime.size !== 105_184_792 ||
    sha(await readFile(BUN)) !== BUN_SHA) throw new Error("The reviewed Bun executable changed.")
  if (sha(await readPrivateBytes(import.meta.path, [0o600], 8 * 1024 * 1024)) !== bundleSha) throw new Error("The reviewed resume bundle changed.")
}

export const runPiResumeCli = async (argv: readonly string[]): Promise<void> => {
  if (argv.length !== 4 && argv.length !== 6 || argv[0] !== "--receipt" || argv[2] !== "--bundle-sha" ||
    (argv.length === 6 && (argv[4] !== "--apply" || argv[5] !== "yes"))) throw new Error("Use --receipt <private receipt> --bundle-sha <sha256> [--apply yes].")
  /* The cache-only launch-file receipt and a producer fence are not yet in
     this build. Keep the reviewed runner present, but unreachable for live
     calls until those two prerequisites have an exact proof. */
  if (argv.length === 6) throw new Error("Deferred Pi revive apply is held until cache-only launch files and mail admission are proved.")
  const receiptPath = argv[1]!, bundleSha = argv[3]!
  await proveRuntime(bundleSha)
  if (!isAbsolute(receiptPath) || basename(receiptPath) !== "pi-program-migration-receipt.json" ||
    dirname(dirname(receiptPath)) !== ROOT || !basename(dirname(receiptPath)).startsWith("pi-migration-backup-")) {
    throw new Error("The resume receipt is not in a reviewed private migration backup.")
  }
  const backupDirectory = dirname(receiptPath)
  await provePrivateDirectory(ROOT)
  await provePrivateDirectory(STATE)
  await provePrivateDirectory(join(STATE, "conversations"))
  await provePrivateDirectory(backupDirectory)
  await provePrivateDirectory(join(backupDirectory, "state"))
  await provePrivateDirectory(join(backupDirectory, "state", "conversations"))
  const receipt = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await readPrivateBytes(receiptPath, [0o600], 1024 * 1024))) as OfflinePiMigrationReceipt
  if (receipt.version !== 1 || receipt.buildId !== TEND_BUILD_ID || !Array.isArray(receipt.deferredRevives) ||
    receipt.deferredRevives.length > MAX_INTENTS || !Array.isArray(receipt.entries) || !Array.isArray(receipt.skipped)) throw new Error("The private migration receipt is invalid.")
  const backupPath = join(dirname(receiptPath), "state", "state-document.json")
  if (sha(await readPrivateBytes(backupPath, [0o600], 128 * 1024 * 1024)) !== receipt.oldSha256) throw new Error("The stopped-state backup differs from the migration receipt.")
  const backup = await checkedDocument(backupPath)
  const current = await checkedDocument(join(STATE, "state-document.json"))
  const server = await proveServer()
  const review = reviewDeferredPiRevives(receipt, current, backup)
  const backupState = join(dirname(receiptPath), "state")
  for (const item of review.already) {
    await preservedPrefix(backupState, find(backup, item.stationId, item.id)!, find(current, item.stationId, item.id)!)
  }
  for (const item of review.ready) {
    await unchangedTranscript(backupState, find(backup, item.stationId, item.id)!, find(current, item.stationId, item.id)!)
  }
  console.log(JSON.stringify({ status: "review", ready: review.ready.length, already: review.already.length,
    held: review.held.map((item) => item.id), refused: review.refused }, null, 2))
  if (review.refused.length > 0) { process.exitCode = 1; return }
  if (argv.length === 4) return
  const started = Date.now()
  const result = await runBoundedPiRevives(review.ready, {
    inspect: async (item) => {
      if (Date.now() - started >= MAX_PASS_MS) throw new Error("The bounded resume window ended.")
      if (JSON.stringify(await proveServer()) !== JSON.stringify(server)) throw new Error("The Tend service or socket changed during the resume pass.")
      const latest = await checkedDocument(join(STATE, "state-document.json"))
      const one = reviewDeferredPiRevives({ ...receipt, deferredRevives: [item] }, latest, backup)
      if (one.refused.length > 0) throw new Error(one.refused[0]!.reason)
      if (one.already.length > 0) return "already"
      const session = find(latest, item.stationId, item.id)!
      const original = find(backup, item.stationId, item.id)!
      await unchangedTranscript(backupState, original, session)
      return "ready"
    },
    revive: async (item) => {
      const remaining = MAX_PASS_MS - (Date.now() - started)
      if (remaining <= 0) throw new Error("The bounded resume window ended.")
      if (JSON.stringify(await proveServer()) !== JSON.stringify(server)) throw new Error("The Tend service or socket changed before revive.")
      await reviveRpc(item.id, Math.min(MAX_CALL_MS, remaining))
    },
    confirm: async (item) => {
      if (JSON.stringify(await proveServer()) !== JSON.stringify(server)) throw new Error("The Tend service or socket changed during confirmation.")
      const latest = await checkedDocument(join(STATE, "state-document.json"))
      const session = find(latest, item.stationId, item.id)
      const prior = find(backup, item.stationId, item.id)
      if (session?.run?.kind !== "conversation" || !session.alive || session.run.program !== "pi" ||
        session.run.summary.epoch !== item.epoch + 1 || session.run.summary.status !== "idle" || session.run.summary.pendingRequests !== 0 ||
        JSON.stringify(session.mail) !== JSON.stringify(prior?.mail)) throw new Error("The revived conversation did not settle idle at its next epoch without new mail.")
      await preservedPrefix(backupState, prior!, session)
      console.log(JSON.stringify({ status: "revived", id: item.id, epoch: session.run.summary.epoch }))
    },
  })
  console.log(JSON.stringify({ status: "finished", completed: result.completed.length, already: review.already.length + result.already.length,
    held: review.held.map((item) => item.id), refused: result.refused, notAttempted: result.notAttempted.length }, null, 2))
  if (result.refused !== undefined) process.exitCode = 1
}

if (import.meta.main) {
  await runPiResumeCli(Bun.argv.slice(2)).catch((error: unknown) => {
    console.error(`[tend pi resume] ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  })
}
