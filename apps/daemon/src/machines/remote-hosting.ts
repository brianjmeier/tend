
import { CARRIED_UI_DIRECTORY } from "../../../../packages/protocol/src/station-view-surface"
import { TransferNotHeld } from "../../../../packages/protocol/src/station-refusals"
import {
  lstat,
  mkdir,
  open,
  readFile,
  readdir,
  readlink,
  rename,
  rm,
  symlink,
} from "node:fs/promises"
import { constants } from "node:fs"
import { dirname, join, posix } from "node:path"

import { createSerialWorker } from "../runtime/serial-worker"
import { directoryExists, spawnInFolder } from "../runtime/spawn-folder"
import type { DaemonRuntime } from "../runtime/daemon-runtime"

import { decodePublicationProvision, type PublicationProvision } from "./remote-source-publication-protocol"
import type { StationHost } from "../stations/station-hosting"
import { digestStationTransferBytes } from "../stations/station-transfer"
import { stationEntryNameIn } from "../stations/station-discovery"
import { CARRY_INCOMING_PREFIX, carriedTreeDigest } from "../stations/carried-tree"
import { filename } from "../stations/station-source-journal-format"
import { decodeStationSourceManifest } from "../stations/station-source-snapshot"
import type { StateWriter } from "../state/state-writer"
import { STATION_ID, hasExactKeys, isRecord, isVersionFingerprint } from "../../../../packages/protocol/src/wire-vocabulary"
import { CARRY_SLOT } from "../../../../packages/tend/src/refusals"
import { countLoad } from "../runtime/main-thread-watch"
import type { Clock, Timers } from "../runtime/timers"
import type { LaunchEnvironment } from "../runtime/launch-environment"
import type { StationChange, StationLoadManifest } from "../../../../packages/tend/src/index"
import type { StationChangeLog } from "../stations/station-change-log"

export type SyncedStationSource = {
  readonly destinationName: string
  readonly sourceDigest: string
  readonly manifest: StationLoadManifest
}

type HostSyncIdentity = {
  readonly machineId: string
  readonly stationId: string
  readonly fingerprint: string
  readonly transferDigest: string
}

export type HostSyncInput = HostSyncIdentity &
  (
    | {
        readonly files?: readonly {
          readonly path: string
          readonly contents: string
        }[]
        readonly source?: SyncedStationSource
        readonly history?: readonly StationChange[]
        readonly removed?: never
      }
    | { readonly removed: true; readonly files?: never; readonly source?: never; readonly history?: never }
  )

export type HostActivateInput = {
  readonly publication?: PublicationProvision
  readonly publicationReceipt?: true
  readonly machineId: string
  readonly stationId: string
  readonly fingerprint: string
  readonly transferDigest: string
}

export type HostActivationReceipt = {
  readonly machine?: string
  readonly viewStatus?: "absent" | "built" | "failed"
  readonly fingerprint: string
  readonly transferDigest: string
  readonly revision: number
}

export type RemoteHostingController = {
  ready(): Promise<void>
  sync(input: HostSyncInput): Promise<{
    fingerprint: string
    transferDigest: string
    activeFingerprint: string | null
  }>
  activate(input: HostActivateInput): Promise<HostActivationReceipt>
  syncCarry(input: HostCarrySyncInput): Promise<{ readonly slot: string; readonly digest: string }>
  activateCarry(input: HostCarryActivateInput): Promise<CarryReceipt>
  source(stationId: string, options?: { readonly files?: true }): Promise<(SyncedStationSource & { files?: readonly { readonly path: string; readonly contents: string }[] }) | undefined>
  publishedGeneration(stationId: string): Promise<string | undefined>
  withPublicationAuthorityGate?<Result>(run: (references: readonly { stationId: string; generation: string }[]) => Promise<Result>): Promise<Result>
  stop(): Promise<void>
}

type HostManifest = {
  readonly version: 1
  readonly machineId: string
  readonly stationId: string
  readonly fingerprint: string
  readonly transferDigest: string
  readonly source?: SyncedStationSource
  readonly removed?: true
  readonly activatedRevision?: number
  readonly activatedViewStatus?: "absent" | "built" | "failed"
}

const MANIFEST = ".tend-host.json"
const manifestIncoming =
  /^\.tend-host\.json\.incoming-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const transactionDirectory =
  /^\.(incoming|previous)-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const stagedDirectory = /^[0-9a-f]{64}$/
const transferDigestValue = /^[0-9a-f]{64}$/
export const DEFAULT_MAXIMUM_HOSTED_FILES = 4_096
export const DEFAULT_MAXIMUM_HOSTED_BYTES = 64 * 1024 * 1024
const reducedBound = (selected: number | undefined, product: number): number => {
  if (selected === undefined) return product
  if (!Number.isSafeInteger(selected) || selected < 1 || selected > product) {
    throw new Error("A hosted transfer bound may only reduce the product's.")
  }
  return selected
}
const maximumManifestBytes = 8_192 + DEFAULT_MAXIMUM_HOSTED_FILES * 640

const refused = (): Error => new Error("The hosted station transfer was refused.")

const codeOf = (error: unknown): unknown =>
  typeof error === "object" && error !== null
    ? Reflect.get(error, "code")
    : undefined

const validatePrivateDirectory = async (
  path: string,
  uid: number,
): Promise<{ readonly dev: number; readonly ino: number }> => {
  const stat = await lstat(path).catch(() => undefined)
  if (
    stat === undefined ||
    stat.isSymbolicLink() ||
    !stat.isDirectory() ||
    stat.uid !== uid ||
    (stat.mode & 0o077) !== 0
  ) {
    throw refused()
  }
  return { dev: stat.dev, ino: stat.ino }
}

const ensurePrivateDirectory = async (
  path: string,
  uid: number,
): Promise<void> => {
  try {
    await mkdir(path, { mode: 0o700 })
  } catch (error) {
    if (codeOf(error) !== "EEXIST") throw refused()
  }
  await validatePrivateDirectory(path, uid)
}

export type HostedFilesystem = {
  readonly open: typeof open
  readonly rename: typeof rename
  readonly readdir: typeof readdir
}
const nodeFilesystem: HostedFilesystem = { open, rename, readdir }

const readPrivateFile = async (
  files: HostedFilesystem,
  path: string,
  uid: number,
  maximumSize: number,
): Promise<Uint8Array> => {
  let handle: Awaited<ReturnType<typeof open>> | undefined
  try {
    handle = await files.open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    const before = await handle.stat()
    if (
      !before.isFile() ||
      before.uid !== uid ||
      (before.mode & 0o077) !== 0 ||
      before.size > maximumSize
    ) {
      throw refused()
    }
    const bytes = Buffer.alloc(before.size)
    let offset = 0
    while (offset < bytes.byteLength) {
      const read = await handle.read(
        bytes,
        offset,
        bytes.byteLength - offset,
        offset,
      )
      if (read.bytesRead === 0) throw refused()
      offset += read.bytesRead
    }
    const overflow = Buffer.alloc(1)
    const extra = await handle.read(overflow, 0, 1, bytes.byteLength)
    const after = await handle.stat()
    const standing = await lstat(path)
    if (
      extra.bytesRead !== 0 ||
      !after.isFile() ||
      after.dev !== before.dev ||
      after.ino !== before.ino ||
      after.uid !== before.uid ||
      after.mode !== before.mode ||
      after.size !== before.size ||
      after.mtimeMs !== before.mtimeMs ||
      after.ctimeMs !== before.ctimeMs ||
      bytes.byteLength !== after.size ||
      standing.isSymbolicLink() ||
      !standing.isFile() ||
      standing.dev !== after.dev ||
      standing.ino !== after.ino ||
      standing.uid !== after.uid ||
      standing.mode !== after.mode ||
      standing.size !== after.size ||
      standing.mtimeMs !== after.mtimeMs ||
      standing.ctimeMs !== after.ctimeMs
    ) {
      throw refused()
    }
    return bytes
  } catch {
    throw refused()
  } finally {
    await handle?.close().catch(() => undefined)
  }
}

const syncDirectory = async (files: HostedFilesystem, path: string): Promise<void> => {
  const handle = await files.open(path, "r")
  try {
    await handle.sync()
  } finally {
    await handle.close()
  }
}

const persistManifest = async (
  files: HostedFilesystem,
  directory: string,
  manifest: HostManifest,
  randomId: () => string,
  syncManifestDirectory: (directory: string) => Promise<void> = (path) => syncDirectory(files, path),
): Promise<void> => {
  const incoming = join(
    directory,
    MANIFEST + ".incoming-" + randomId(),
  )
  const handle = await files.open(incoming, "wx", 0o600)
  try {
    await handle.writeFile(JSON.stringify(manifest))
    await handle.sync()
  } catch (error) {
    await handle.close().catch(() => undefined)
    await rm(incoming, { force: true }).catch(() => undefined)
    throw error
  }
  await handle.close()
  try {
    await files.rename(incoming, join(directory, MANIFEST))
    await syncManifestDirectory(directory)
  } catch (error) {
    await rm(incoming, { force: true }).catch(() => undefined)
    throw error
  }
}

const decodePath = (path: unknown): string[] => {
  if (
    typeof path !== "string" ||
    path.length === 0 ||
    path.length > 512 ||
    path.startsWith("/") ||
    path.includes("\\") ||
    /[\u0000-\u001f\u007f\u0085\u2028\u2029]/.test(path)
  ) {
    throw refused()
  }
  const parts = path.split("/")
  if (
    parts.some(
      (part, index) =>
        part.length === 0 ||
        part === "." ||
        part === ".." ||
        (part.startsWith(".") && !(index === 0 && part === CARRIED_UI_DIRECTORY)) ||
        part.toLowerCase().endsWith(".bak"),
    )
  ) {
    throw refused()
  }
  return parts
}

export type HostedDecoder = (encoded: string) => Uint8Array
const bufferDecoder: HostedDecoder = (encoded) => Buffer.from(encoded, "base64")

const decodeBase64 = (
  encoded: unknown,
  maximumSize: number,
  decode: HostedDecoder,
): Uint8Array => {
  if (
    typeof encoded !== "string" ||
    encoded.length > Math.ceil(maximumSize / 3) * 4 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
      encoded,
    )
  ) {
    throw refused()
  }
  const padding = encoded.endsWith("==")
    ? 2
    : encoded.endsWith("=")
      ? 1
      : 0
  const decodedSize = (encoded.length / 4) * 3 - padding
  if (decodedSize > maximumSize) throw refused()
  const bytes = decode(encoded)
  if (bytes.byteLength !== decodedSize) throw refused()
  return bytes
}

const decodeIdentity = (
  input: HostActivateInput,
  machineId: string,
): void => {
  if (
    input.machineId !== machineId ||
    !STATION_ID.test(input.stationId) ||
    !isVersionFingerprint(input.fingerprint) ||
    !transferDigestValue.test(input.transferDigest)
  ) {
    throw refused()
  }
}

const decodeManifest = (value: unknown): HostManifest => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw refused()
  }
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (
    keys.some(
      (key) =>
        ![
          "version",
          "machineId",
          "stationId",
          "fingerprint",
          "transferDigest",
          "source",
          "removed",
          "activatedRevision",
          "activatedViewStatus",
        ].includes(key),
    ) ||
    record.version !== 1 ||
    typeof record.machineId !== "string" ||
    typeof record.stationId !== "string" ||
    typeof record.fingerprint !== "string" ||
    typeof record.transferDigest !== "string" ||
    !transferDigestValue.test(record.transferDigest) ||
    (record.source !== undefined && !isSyncedStationSource(record.source)) ||
    (record.removed !== undefined && record.removed !== true) ||
    (record.activatedViewStatus !== undefined && !["absent", "built", "failed"].includes(record.activatedViewStatus as string)) ||
    (record.activatedRevision !== undefined &&
      (!Number.isSafeInteger(record.activatedRevision) ||
        (record.activatedRevision as number) < 0))
  ) {
    throw refused()
  }
  return record as unknown as HostManifest
}

const isSyncedStationSource = (value: unknown): value is SyncedStationSource => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (!Object.keys(record).every(key => ["destinationName", "sourceDigest", "manifest"].includes(key))) return false
  if (typeof record.sourceDigest !== "string" || !transferDigestValue.test(record.sourceDigest)) return false
  try {
    filename(record.destinationName)
    decodeStationSourceManifest(record.manifest)
    return true
  } catch {
    return false
  }
}

const withoutActivationReceipt = (manifest: HostManifest): HostManifest => ({
  version: manifest.version,
  machineId: manifest.machineId,
  stationId: manifest.stationId,
  fingerprint: manifest.fingerprint,
  transferDigest: manifest.transferDigest,
  ...(manifest.source === undefined ? {} : { source: manifest.source }),
  ...(manifest.removed === true ? { removed: true as const } : {}),
})

const readManifest = async (
  files: HostedFilesystem,
  directory: string,
  uid: number,
): Promise<HostManifest | undefined> => {
  try {
    const directoryStat = await lstat(directory)
    if (
      directoryStat.isSymbolicLink() ||
      !directoryStat.isDirectory() ||
      directoryStat.uid !== uid ||
      (directoryStat.mode & 0o077) !== 0
    ) {
      throw refused()
    }
    const manifestPath = join(directory, MANIFEST)
    return decodeManifest(
      JSON.parse(new TextDecoder().decode(await readPrivateFile(files, manifestPath, uid, maximumManifestBytes))),
    )
  } catch (error) {
    if (codeOf(error) === "ENOENT") return undefined
    throw refused()
  }
}

export type CarryEntryKind = "file" | "directory" | "link" | "other"

export type CarryEntry = { readonly kind: CarryEntryKind; readonly ino: number; readonly mtimeMs: number; readonly mode: number }

export type CarryFilesystem = {
  entry(path: string): Promise<CarryEntry | null>
  read(path: string): Promise<Uint8Array>
  readLink(path: string): Promise<string>
  create(path: string, bytes: Uint8Array, mode: number): Promise<void>
  createLink(target: string, path: string): Promise<void>
  append(path: string, text: string): Promise<void>
  rename(from: string, to: string): Promise<void>
  remove(path: string): Promise<void>
  removeTree(path: string): Promise<void>
  makeDirectory(path: string): Promise<void>
  list(path: string): Promise<readonly string[]>
}

const missingAs = <Value>(error: unknown, value: Value): Value => {
  if (codeOf(error) === "ENOENT") return value
  throw error
}

export const nodeCarryFilesystem: CarryFilesystem = {
  entry: async (path) => {
    const stat = await lstat(path).catch((error: unknown) => missingAs(error, null))
    if (stat === null) return null
    if (stat.isSymbolicLink()) return { kind: "link", ino: stat.ino, mtimeMs: stat.mtimeMs, mode: stat.mode }
    return { kind: stat.isFile() ? "file" : stat.isDirectory() ? "directory" : "other", ino: stat.ino, mtimeMs: stat.mtimeMs, mode: stat.mode }
  },
  read: async (path) => {
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    try { return new Uint8Array(await handle.readFile()) } finally { await handle.close() }
  },
  readLink: (path) => readlink(path),
  create: async (path, bytes, mode) => {
    const handle = await open(path, "wx", mode)
    try {
      await handle.writeFile(bytes)
      await handle.chmod(mode)
      await handle.sync()
    } finally { await handle.close() }
  },
  createLink: async (target, path) => {
    await symlink(target, path)
  },
  append: async (path, text) => {
    const handle = await open(path, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW, 0o600)
    try {
      await handle.writeFile(text)
      await handle.sync()
    } finally { await handle.close() }
  },
  rename: async (from, to) => {
    await rename(from, to)
    const parent = await open(dirname(to), constants.O_RDONLY | constants.O_DIRECTORY)
    try { await parent.sync() } finally { await parent.close() }
  },
  remove: (path) => rm(path),
  removeTree: (path) => rm(path, { recursive: true, force: true }),
  makeDirectory: async (path) => {
    await mkdir(path, { mode: 0o700 }).catch((error: unknown) => { if (codeOf(error) !== "EEXIST") throw error })
  },
  list: async (path) => readdir(path).catch((error: unknown) => missingAs(error, [])),
}

export type CarryRunner = (input: {
  readonly command: string
  readonly cwd: string
  readonly environment: Readonly<Record<string, string>>
  readonly signal: AbortSignal
}) => Promise<{ readonly exitCode: number; readonly stderr: string }>

export const carryStepRunner = (launchEnvironment: LaunchEnvironment): CarryRunner => async ({ command, cwd, environment, signal }) => {
  const child = spawnInFolder({ cwd, role: "station folder", folderExists: directoryExists, spawn: () => Bun.spawn(["/bin/sh", "-c", command], {
    cwd, env: { ...launchEnvironment.variables(), ...environment }, stdin: "ignore", stdout: "ignore", stderr: "pipe", signal,
  }) })
  const [exitCode, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()])
  return { exitCode, stderr }
}

export type CarryHosting = {
  readonly filesystem: CarryFilesystem
  readonly run: CarryRunner
  readonly timers: Timers
  readonly clock: Clock
  readonly log: (line: string) => void
  readonly runDeadlineMs: number
}

export const CARRY_RUN_DEADLINE_MS = 10 * 60_000
const CARRY_REWALK_MS = 60_000

export type CarryUploadFile = { readonly path: string; readonly contents: string; readonly executable: boolean; readonly link: string | null }

export type HostCarrySyncInput = {
  readonly machineId: string
  readonly stationId: string
  readonly carry:
    | { readonly slot: string; readonly digest: string }
    | { readonly slot: string; readonly digest: string; readonly run: readonly string[]; readonly files: readonly CarryUploadFile[] }
}

export type HostCarryActivateInput = {
  readonly machineId: string
  readonly stationId: string
  readonly carry: { readonly slot: string; readonly digest: string }
}

export type CarryConflict = { readonly path: string; readonly carried: string | null; readonly onMachine: string | null }

export type CarryReceipt = {
  readonly slot: string
  readonly digest: string
  readonly written: readonly string[]
  readonly deleted: readonly string[]
  readonly conflicts: readonly CarryConflict[]
  readonly skipped: readonly string[]
  readonly runFailed: string | null
}

type StagedCarryFile = { readonly path: string; readonly byteLength: number; readonly sha256: string; readonly executable: boolean; readonly link: string | null }
type StagedCarry = { readonly version: 1; readonly digest: string; readonly run: readonly string[]; readonly files: readonly StagedCarryFile[] }
type LedgerEntry = { readonly path: string; readonly byteLength: number; readonly sha256: string }

const CARRY_STAGING = ".staging"
const sha256Of = (bytes: Uint8Array): string => new Bun.CryptoHasher("sha256").update(bytes).digest("hex")

const decodeCarryPath = (path: unknown): string[] => {
  if (
    typeof path !== "string" || path.length === 0 || path.length > 1024 || path.startsWith("/") ||
    path.includes("\\") || /[\u0000-\u001f\u007f\u0085\u2028\u2029]/.test(path)
  ) throw refused()
  const parts = path.split("/")
  if (parts.length > 32 || parts.some(part => part.length === 0 || part.length > 255 || part === "." || part === ".." || part.startsWith(CARRY_INCOMING_PREFIX))) {
    throw refused()
  }
  return parts
}

const decodeCarryLink = (path: string, link: unknown): string | null => {
  if (link === null) return null
  if (
    typeof link !== "string" || link.length === 0 || link.length > 1024 || link.startsWith("/") ||
    link.includes("\\") || /[\u0000-\u001f\u007f\u0085\u2028\u2029]/.test(link)
  ) throw refused()
  const segments = link.split("/")
  const climbs = segments.findIndex(segment => segment !== "..")
  const names = segments.slice(climbs)
  const isDescending = climbs !== -1 && names.length > 0 && names.every(segment => segment.length > 0 && segment !== "." && segment !== ".." && segment.length <= 255)
  if (!isDescending || climbs > path.split("/").length - 1) throw refused()
  return link
}

const decodeCarryIdentity = (input: { readonly machineId: unknown; readonly stationId: unknown; readonly carry: unknown }, machineId: string): { slot: string; digest: string } => {
  if (input.machineId !== machineId || typeof input.stationId !== "string" || !STATION_ID.test(input.stationId)) throw refused()
  const carry = input.carry
  if (!isRecord(carry) || typeof carry.slot !== "string" || !CARRY_SLOT.test(carry.slot) || typeof carry.digest !== "string" || !transferDigestValue.test(carry.digest)) {
    throw refused()
  }
  return { slot: carry.slot, digest: carry.digest }
}

const decodeStagedCarry = (value: unknown, digest: string): StagedCarry => {
  if (!isRecord(value) || value.version !== 1 || value.digest !== digest || !Array.isArray(value.run) || !value.run.every(line => typeof line === "string") || !Array.isArray(value.files)) {
    throw refused()
  }
  const files = value.files.map((file: unknown): StagedCarryFile => {
    if (!isRecord(file) || typeof file.path !== "string" || !Number.isSafeInteger(file.byteLength) || typeof file.sha256 !== "string" ||
      !transferDigestValue.test(file.sha256) || typeof file.executable !== "boolean") throw refused()
    decodeCarryPath(file.path)
    const link = decodeCarryLink(file.path, file.link)
    return { path: file.path, byteLength: file.byteLength as number, sha256: file.sha256, executable: file.executable, link }
  })
  if (carriedTreeDigest(files, value.run as string[], sha256Of) !== digest) throw refused()
  return { version: 1, digest, run: value.run as string[], files }
}

const decodeLedger = (text: string): readonly LedgerEntry[] => {
  const value: unknown = JSON.parse(text)
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.files)) throw refused()
  return value.files.map((file: unknown): LedgerEntry => {
    if (!isRecord(file) || typeof file.path !== "string" || !Number.isSafeInteger(file.byteLength) || typeof file.sha256 !== "string" || !transferDigestValue.test(file.sha256)) {
      throw refused()
    }
    decodeCarryPath(file.path)
    return { path: file.path, byteLength: file.byteLength as number, sha256: file.sha256 }
  })
}

const journalEntriesOf = (text: string): readonly { readonly path: string; readonly sha256: string | null }[] =>
  text.split("\n").flatMap(line => {
    try {
      const entry: unknown = JSON.parse(line)
      return isRecord(entry) && typeof entry.path === "string" && (entry.sha256 === null || (typeof entry.sha256 === "string" && transferDigestValue.test(entry.sha256)))
        ? [{ path: entry.path, sha256: entry.sha256 as string | null }]
        : []
    } catch {
      return []
    }
  })

const sameCarryEntry = (left: CarryEntry | null, right: CarryEntry | null): boolean =>
  left === null || right === null ? left === right : left.kind === right.kind && left.ino === right.ino && left.mtimeMs === right.mtimeMs

const isExecutable = (entry: CarryEntry): boolean => (entry.mode & 0o100) !== 0

const lastLineOf = (text: string): string => (text.trim().split("\n").at(-1) ?? "").trim().slice(0, 300)

export const startRemoteHostingController = (options: {
  runtime: DaemonRuntime
  randomId: () => string
  stateDirectory: string
  stationsRoot: string
  machineId: string
  hosting: StationHost
  writer: StateWriter
  uid?: number
  syncManifestDirectory?: (directory: string) => Promise<void>
  changes?: StationChangeLog
  acceptPublication?: (provision: PublicationProvision, expected: HostActivateInput) => Promise<void>
  maximumFiles?: number
  maximumBytes?: number
  filesystem?: Partial<HostedFilesystem>
  decode?: HostedDecoder
  carry: CarryHosting
}): RemoteHostingController => {
  const maximumFiles = reducedBound(options.maximumFiles, DEFAULT_MAXIMUM_HOSTED_FILES)
  const maximumBytes = reducedBound(options.maximumBytes, DEFAULT_MAXIMUM_HOSTED_BYTES)
  const filesystem: HostedFilesystem = { ...nodeFilesystem, ...options.filesystem }
  const decode = options.decode ?? bufferDecoder
  const writeManifestAtomically = (directory: string, manifest: HostManifest) =>
    persistManifest(filesystem, directory, manifest, options.randomId, options.syncManifestDirectory)
  const uid = options.uid ?? process.getuid?.() ?? 0
  const stagingRoot = join(options.stateDirectory, "hosted-staging")
  const requests = createSerialWorker({
    parent: options.runtime.scope("services"),
    closedMessage: "The hosted station transfer was refused.",
    closeAdmission: beginShutdown,
  })
  const scope = requests.scope
  const serialized = <Result>(operation: () => Promise<Result>): Promise<Result> => {
    if (!scope.accepting) return Promise.reject(refused())
    ready()
    const reply = Promise.withResolvers<Result>()
    void reply.promise.catch(() => undefined)
    requests.enqueue(async () => {
      try {
        await recovery
        reply.resolve(await operation())
      } catch (error) { reply.reject(error) }
    })
    return reply.promise
  }

  const locations = (stationId: string) => {
    const digest = new Bun.CryptoHasher("sha256")
      .update(`${options.machineId}\0${stationId}`)
      .digest("hex")
    return {
      staged: join(stagingRoot, digest),
      active: join(options.stationsRoot, stationId),
    }
  }

  const validateRoots = async (): Promise<void> => {
    await ensurePrivateDirectory(options.stationsRoot, uid)
    await ensurePrivateDirectory(stagingRoot, uid)
  }

  const inspectGeneration = async (
    directory: string,
  ): Promise<HostManifest | undefined> => {
    await validatePrivateDirectory(directory, uid)
    const files: Array<{ path: string; bytes: Uint8Array }> = []
    const manifestCandidates: Array<{
      path: string
      manifest: HostManifest
    }> = []
    let totalBytes = 0

    const visit = async (current: string, prefix: string): Promise<void> => {
      const entries = await filesystem.readdir(current, { withFileTypes: true })
      entries.sort((left, right) =>
        left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
      )
      for (const entry of entries) {
        const target = join(current, entry.name)
        const stat = await lstat(target).catch(() => undefined)
        if (
          stat === undefined ||
          stat.isSymbolicLink() ||
          stat.uid !== uid ||
          (stat.mode & 0o077) !== 0
        ) {
          throw refused()
        }
        const logicalPath =
          prefix.length === 0 ? entry.name : prefix + "/" + entry.name
        if (entry.isDirectory()) {
          decodePath(logicalPath)
          await visit(target, logicalPath)
          continue
        }
        if (!entry.isFile()) throw refused()
        if (
          prefix.length === 0 &&
          (entry.name === MANIFEST || manifestIncoming.test(entry.name))
        ) {
          try {
            manifestCandidates.push({
              path: target,
              manifest: decodeManifest(
                JSON.parse(
                  new TextDecoder().decode(
                    await readPrivateFile(filesystem, target, uid, maximumManifestBytes),
                  ),
                ),
              ),
            })
          } catch {
          }
          continue
        }
        decodePath(logicalPath)
        const bytes = await readPrivateFile(
          filesystem,
          target,
          uid,
          maximumBytes - totalBytes,
        )
        totalBytes += bytes.byteLength
        if (files.length >= maximumFiles || totalBytes > maximumBytes) {
          throw refused()
        }
        files.push({ path: logicalPath, bytes })
      }
    }
    await visit(directory, "")

    const durable = manifestCandidates.find(
      (candidate) => candidate.path === join(directory, MANIFEST),
    )
    const incoming = manifestCandidates.filter((candidate) =>
      manifestIncoming.test(candidate.path.slice(directory.length + 1)),
    )
    const selected = durable ?? (incoming.length === 1 ? incoming[0] : undefined)
    if (selected === undefined) return undefined
    const manifest = selected.manifest
    try {
      decodeIdentity(manifest, options.machineId)
    } catch {
      return undefined
    }
    if (
      (manifest.removed === true
        ? files.length !== 0
        : stationEntryNameIn((name) => files.some((file) => file.path === name), directory) === undefined) ||
      digestStationTransferBytes(files) !== manifest.transferDigest
    ) {
      return undefined
    }

    if (selected !== durable) {
      await filesystem.rename(selected.path, join(directory, MANIFEST))
      await syncDirectory(filesystem, directory)
    }
    const temporaryManifests = (
      await filesystem.readdir(directory, { withFileTypes: true })
    ).filter(
      (entry) => entry.isFile() && manifestIncoming.test(entry.name),
    )
    for (const temporary of temporaryManifests) {
      await rm(join(directory, temporary.name), { force: true })
    }
    if (temporaryManifests.length > 0) await syncDirectory(filesystem, directory)
    return manifest
  }

  const sameGeneration = (
    left: HostManifest,
    right: HostManifest,
  ): boolean =>
    left.machineId === right.machineId &&
    left.stationId === right.stationId &&
    left.fingerprint === right.fingerprint &&
    left.transferDigest === right.transferDigest &&
    (left.removed === true) === (right.removed === true)

  const removeGeneration = async (
    directory: string,
    parent: string,
  ): Promise<void> => {
    await rm(directory, { recursive: true })
    await syncDirectory(filesystem, parent)
  }

  const moveGeneration = async (
    from: string,
    fromParent: string,
    to: string,
    toParent: string,
  ): Promise<void> => {
    await filesystem.rename(from, to)
    await syncDirectories(fromParent, toParent)
  }

  const syncDirectories = async (first: string, second: string): Promise<void> => {
    const outcomes = await Promise.allSettled([
      syncDirectory(filesystem, first),
      ...(first === second ? [] : [syncDirectory(filesystem, second)]),
    ])
    for (const outcome of outcomes) {
      if (outcome.status === "rejected") throw outcome.reason
    }
  }

  const recover = async (): Promise<void> => {
    await validateRoots()
    const stagingEntries = await filesystem.readdir(stagingRoot, {
      withFileTypes: true,
    })
    const previous = new Map<
      string,
      Array<{ path: string; manifest: HostManifest }>
    >()
    const incoming: Array<{ path: string; manifest?: HostManifest }> = []

    for (const entry of stagingEntries) {
      const isTransaction = transactionDirectory.test(entry.name)
      const isStaged = stagedDirectory.test(entry.name)
      if (!isTransaction && !isStaged) continue
      if (!entry.isDirectory()) throw refused()
      const path = join(stagingRoot, entry.name)
      const manifest = await inspectGeneration(path)
      if (entry.name.startsWith(".incoming-")) {
        incoming.push({ path, manifest })
        continue
      }
      if (entry.name.startsWith(".previous-")) {
        if (
          manifest === undefined ||
          manifest.activatedRevision === undefined
        ) {
          throw refused()
        }
        const generations = previous.get(manifest.stationId) ?? []
        generations.push({ path, manifest })
        previous.set(manifest.stationId, generations)
        continue
      }
      if (
        manifest === undefined ||
        locations(manifest.stationId).staged !== path
      ) {
        throw refused()
      }
      if (manifest.activatedRevision !== undefined) {
        await writeManifestAtomically(path, withoutActivationReceipt(manifest))
      }
    }

    const activeEntries = await filesystem.readdir(options.stationsRoot, {
      withFileTypes: true,
    })
    const active = new Map<
      string,
      { path: string; manifest?: HostManifest }
    >()
    for (const entry of activeEntries) {
      if (!STATION_ID.test(entry.name)) continue
      if (!entry.isDirectory()) throw refused()
      const path = join(options.stationsRoot, entry.name)
      const manifest = await inspectGeneration(path)
      if (manifest !== undefined && manifest.stationId !== entry.name) {
        throw refused()
      }
      active.set(entry.name, { path, manifest })
    }

    for (const [stationId, generations] of previous) {
      generations.sort((left, right) => {
        const revision =
          right.manifest.activatedRevision! -
          left.manifest.activatedRevision!
        return revision !== 0
          ? revision
          : left.path < right.path
            ? -1
            : left.path > right.path
              ? 1
              : 0
      })
      const current = active.get(stationId)
      if (current?.manifest?.activatedRevision !== undefined) {
        for (const generation of generations) {
          await removeGeneration(generation.path, stagingRoot)
        }
        continue
      }
      if (current !== undefined) {
        if (current.manifest === undefined) {
        } else {
          const staged = locations(stationId).staged
          const stagedStat = await lstat(staged).catch(() => undefined)
          if (stagedStat === undefined) {
            await moveGeneration(
              current.path,
              options.stationsRoot,
              staged,
              stagingRoot,
            )
          } else {
            const stagedManifest = await inspectGeneration(staged)
            if (stagedManifest === undefined) throw refused()
            await removeGeneration(current.path, options.stationsRoot)
          }
        }
        if ((await lstat(current.path).catch(() => undefined)) !== undefined) {
          await removeGeneration(current.path, options.stationsRoot)
        }
      }
      const restored = generations[0]!
      await moveGeneration(
        restored.path,
        stagingRoot,
        locations(stationId).active,
        options.stationsRoot,
      )
      active.set(stationId, {
        path: locations(stationId).active,
        manifest: restored.manifest,
      })
      for (const stale of generations.slice(1)) {
        await removeGeneration(stale.path, stagingRoot)
      }
    }

    for (const [stationId, current] of active) {
      if (current.manifest?.activatedRevision !== undefined) continue
      if (current.manifest === undefined) throw refused()
      const staged = locations(stationId).staged
      const stagedStat = await lstat(staged).catch(() => undefined)
      if (stagedStat === undefined) {
        await moveGeneration(
          current.path,
          options.stationsRoot,
          staged,
          stagingRoot,
        )
      } else {
        const stagedManifest = await inspectGeneration(staged)
        if (
          stagedManifest === undefined ||
          !sameGeneration(stagedManifest, current.manifest)
        ) {
          throw refused()
        }
        await removeGeneration(current.path, options.stationsRoot)
      }
      active.delete(stationId)
    }

    for (const generation of incoming) {
      if (generation.manifest === undefined) {
        await removeGeneration(generation.path, stagingRoot)
        continue
      }
      const current = active.get(generation.manifest.stationId)
      if (
        current?.manifest !== undefined &&
        sameGeneration(current.manifest, generation.manifest)
      ) {
        await removeGeneration(generation.path, stagingRoot)
        continue
      }
      const staged = locations(generation.manifest.stationId).staged
      const stagedStat = await lstat(staged).catch(() => undefined)
      if (stagedStat === undefined) {
        await moveGeneration(
          generation.path,
          stagingRoot,
          staged,
          stagingRoot,
        )
        continue
      }
      if ((await inspectGeneration(staged)) === undefined) throw refused()
      await removeGeneration(generation.path, stagingRoot)
    }
  }

  let recovery: Promise<void> | undefined
  const ready = (): Promise<void> => {
    if (recovery !== undefined) return recovery
    const completion = Promise.withResolvers<void>()
    recovery = completion.promise
    void recovery.catch(() => undefined)
    requests.enqueue(async () => {
      try { await recover(); completion.resolve() }
      catch (error) { completion.reject(error) }
    })
    return recovery
  }

  scope.own(() => recovery!)

  function beginShutdown(): void {
    ready()
  }

  const sync = (
    input: HostSyncInput,
  ): Promise<{
    fingerprint: string
    transferDigest: string
    activeFingerprint: string | null
  }> =>
    serialized(async () => {
      decodeIdentity(input, options.machineId)
      const removed = input.removed === true
      if (input.source !== undefined && (removed || !isSyncedStationSource(input.source))) throw refused()
      if (input.history !== undefined && removed) throw refused()
      const adoptHistory = async () => {
        if (input.history === undefined || options.changes === undefined) return
        await options.changes.receive(input.stationId, input.history)
      }
      const decoded: Array<{ parts: string[]; bytes: Uint8Array }> = []
      let decodedBytes = 0
      const isAskingHeld = !removed && input.files === undefined
      if (!removed && !isAskingHeld) {
        if (
          !Array.isArray(input.files) ||
          input.files.length === 0 ||
          input.files.length > maximumFiles
        ) {
          throw refused()
        }
        for (const file of input.files) {
          const bytes = decodeBase64(
            file?.contents,
            maximumBytes - decodedBytes,
            decode,
          )
          decodedBytes += bytes.byteLength
          const parts = decodePath(file?.path)
          if (parts.length === 1 && parts[0] === CARRIED_UI_DIRECTORY) throw refused()
          decoded.push({ parts, bytes })
        }
      }
      if (!removed && !isAskingHeld) {
        if (
          stationEntryNameIn((name) => decoded.some((file) => file.parts.join("/") === name), input.stationId) === undefined ||
          new Set(decoded.map((file) => file.parts.join("/"))).size !==
            decoded.length
        ) {
          throw refused()
        }
      }
      if (
        !isAskingHeld &&
        digestStationTransferBytes(
          decoded.map((file) => ({
            path: file.parts.join("/"),
            bytes: file.bytes,
          })),
        ) !== input.transferDigest
      ) {
        throw refused()
      }
      await validateRoots()
      const { staged, active } = locations(input.stationId)
      const activeManifest = await readManifest(filesystem, active, uid)
      const activeFingerprint =
        activeManifest?.machineId === input.machineId &&
        activeManifest.stationId === input.stationId &&
        activeManifest.removed !== true &&
        options.hosting.declaredFacts(input.stationId)?.machine ===
          input.machineId &&
        !(
          activeManifest.fingerprint === input.fingerprint &&
          activeManifest.transferDigest !== input.transferDigest
        )
          ? activeManifest.fingerprint
          : null
      const matches = (manifest: HostManifest | undefined): boolean =>
        manifest?.machineId === input.machineId &&
        manifest.stationId === input.stationId &&
        manifest.fingerprint === input.fingerprint &&
        manifest.transferDigest === input.transferDigest &&
        (manifest.removed === true) === removed
      const activeMatches =
        matches(activeManifest) &&
        (removed
          ? options.hosting.declaredFacts(input.stationId) === undefined
          : options.hosting.declaredFacts(input.stationId)?.machine ===
            input.machineId)
      const stagedManifest = await readManifest(filesystem, staged, uid)
      const discardStaged = async (): Promise<void> => {
        if (stagedManifest === undefined) {
          if ((await lstat(staged).catch(() => undefined)) !== undefined) {
            throw refused()
          }
          return
        }
        if (
          stagedManifest.machineId !== input.machineId ||
          stagedManifest.stationId !== input.stationId
        ) {
          throw refused()
        }
        await validatePrivateDirectory(staged, uid)
        await removeGeneration(staged, stagingRoot)
      }
      if (activeMatches) {
        await discardStaged()
        if (input.source !== undefined && activeManifest!.source === undefined) {
          await writeManifestAtomically(active, { ...activeManifest!, source: input.source })
        }
        await adoptHistory()
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint,
        }
      }
      if (matches(stagedManifest)) {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint,
        }
      }
      if (isAskingHeld) throw new TransferNotHeld()

      const incoming = join(stagingRoot, `.incoming-${options.randomId()}`)
      await ensurePrivateDirectory(incoming, uid)
      try {
        for (const file of decoded) {
          let parent = incoming
          for (const part of file.parts.slice(0, -1)) {
            parent = join(parent, part)
            await ensurePrivateDirectory(parent, uid)
          }
          const target = join(parent, file.parts.at(-1)!)
          const handle = await filesystem.open(target, "wx", 0o600)
          try {
            await handle.writeFile(file.bytes)
            await handle.sync()
          } finally {
            await handle.close()
          }
        }
        const manifest: HostManifest = {
          version: 1,
          machineId: input.machineId,
          stationId: input.stationId,
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          ...(input.source === undefined ? {} : { source: input.source }),
          ...(removed ? { removed: true as const } : {}),
        }
        await writeManifestAtomically(incoming, manifest)
        await discardStaged()
        await adoptHistory()
        await moveGeneration(incoming, stagingRoot, staged, stagingRoot)
      } catch (error) {
        await rm(incoming, { recursive: true, force: true })
        if (codeOf(error) === "EEXIST") {
          const raced = await readManifest(filesystem, staged, uid)
          if (
            raced?.machineId === input.machineId &&
            raced.stationId === input.stationId &&
            raced.fingerprint === input.fingerprint &&
            raced.transferDigest === input.transferDigest
          ) {
            return {
              fingerprint: input.fingerprint,
              transferDigest: input.transferDigest,
              activeFingerprint,
            }
          }
        }
        throw refused()
      }
      return {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        activeFingerprint,
      }
    })

  const publicationProof = (input: HostActivateInput, manifest: HostManifest): HostActivationReceipt => {
    const receipt = { fingerprint: input.fingerprint, transferDigest: input.transferDigest, revision: manifest.activatedRevision! }
    if (input.publicationReceipt !== true) return receipt
    const actual = options.hosting.publicationGeneration(input.stationId)
    if (!actual || actual.fingerprint !== input.fingerprint || manifest.activatedViewStatus === undefined) throw new Error("The actual publication activation receipt is unavailable.")
    return { ...receipt, machine: options.machineId, viewStatus: manifest.activatedViewStatus }
  }
  const recordViewStatus = async (input: HostActivateInput, manifest: HostManifest, directory: string): Promise<HostManifest> => {
    if (input.publicationReceipt !== true || manifest.activatedViewStatus !== undefined) return manifest
    if (options.hosting.publicationGeneration(input.stationId)?.fingerprint !== input.fingerprint) {
      await options.hosting.tick()
      const ready = options.hosting.readyVersion(input.stationId)
      if (ready !== undefined) await options.hosting.reload(input.stationId, ready)
    }
    const actual = options.hosting.publicationGeneration(input.stationId)
    if (actual?.fingerprint !== input.fingerprint) return manifest
    const completed: HostManifest = { ...manifest, activatedViewStatus: actual.viewStatus }
    await writeManifestAtomically(directory, completed)
    return completed
  }
  const acceptPublication = async (input: HostActivateInput) => {
    if (input.publication === undefined) return
    if (!options.acceptPublication) throw refused()
    await options.acceptPublication(decodePublicationProvision(input.publication), input)
  }

  const passAfterMove = async (observed: () => boolean): Promise<void> => {
    await options.hosting.tick()
    if (!observed()) await options.hosting.tick()
  }

  const activate = (input: HostActivateInput): Promise<HostActivationReceipt> =>
    serialized(async () => {
      decodeIdentity(input, options.machineId)
      await validateRoots()
      const { staged, active } = locations(input.stationId)
      const activeManifest = await readManifest(filesystem, active, uid)
      if (
        activeManifest?.machineId === input.machineId &&
        activeManifest.stationId === input.stationId &&
        activeManifest.fingerprint === input.fingerprint &&
        activeManifest.transferDigest === input.transferDigest &&
        activeManifest.activatedRevision !== undefined &&
        (activeManifest.removed === true
          ? options.hosting.declaredFacts(input.stationId) === undefined
          : options.hosting.declaredFacts(input.stationId)?.machine ===
            input.machineId)
      ) {
        await acceptPublication(input)
        return publicationProof(input, await recordViewStatus(input, activeManifest, active))
      }
      let stagedManifest = await readManifest(filesystem, staged, uid)
      if (
        stagedManifest?.machineId !== input.machineId ||
        stagedManifest.stationId !== input.stationId ||
        stagedManifest.fingerprint !== input.fingerprint ||
        stagedManifest.transferDigest !== input.transferDigest ||
        stagedManifest.activatedRevision !== undefined
      ) {
        throw new Error("The requested station fingerprint has not been synced.")
      }
      await acceptPublication(input)
      const retryableManifest = withoutActivationReceipt(stagedManifest)

      const previous = join(stagingRoot, `.previous-${options.randomId()}`)
      let hadPrevious = false
      try {
        const activeStat = await lstat(active).catch(() => undefined)
        if (
          activeStat !== undefined && (
            activeStat.isSymbolicLink() ||
            !activeStat.isDirectory() ||
            activeStat.uid !== uid ||
            (activeStat.mode & 0o077) !== 0
          )
        ) {
          throw refused()
        }
        const inspectedManifest = await inspectGeneration(staged)
        if (
          inspectedManifest === undefined ||
          !sameGeneration(inspectedManifest, stagedManifest) ||
          inspectedManifest.activatedRevision !== undefined
        ) {
          throw refused()
        }
        stagedManifest = inspectedManifest
        const stagedIdentity = await validatePrivateDirectory(staged, uid)
        if (activeStat !== undefined) {
          await filesystem.rename(active, previous)
          hadPrevious = true
        }
        await filesystem.rename(staged, active)
        await syncDirectories(stagingRoot, options.stationsRoot)
        const promotedManifest = await inspectGeneration(active)
        const promotedIdentity = await validatePrivateDirectory(active, uid)
        if (
          promotedManifest === undefined ||
          !sameGeneration(promotedManifest, stagedManifest) ||
          promotedManifest.activatedRevision !== undefined ||
          promotedIdentity.dev !== stagedIdentity.dev ||
          promotedIdentity.ino !== stagedIdentity.ino
        ) {
          throw refused()
        }
        const removing = stagedManifest.removed === true
        await passAfterMove(() => removing
          ? options.hosting.declaredFacts(input.stationId) === undefined
          : options.hosting.readyVersion(input.stationId) !== undefined ||
            options.hosting.publicationGeneration(input.stationId)?.fingerprint === input.fingerprint)
        const ready = options.hosting.readyVersion(input.stationId)
        if (ready !== undefined) await options.hosting.reload(input.stationId, ready)
        const activated = options.hosting.declaredFacts(input.stationId)
        if (
          stagedManifest.removed === true
            ? activated !== undefined
            : activated?.machine !== input.machineId
        ) {
          throw refused()
        }
        const receipt = {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          revision: options.writer.current().revision,
        }
        const actual = options.hosting.publicationGeneration(input.stationId)
        const completed: HostManifest = { ...stagedManifest, activatedRevision: receipt.revision,
          ...(actual?.fingerprint === input.fingerprint ? { activatedViewStatus: actual.viewStatus } : {}) }
        await writeManifestAtomically(active, completed)
        if (hadPrevious) {
          await removeGeneration(previous, stagingRoot)
        }
        return publicationProof(input, completed)
      } catch (error) {
        const rollbackFailures: unknown[] = []
        const inspectRollbackDirectory = async (
          directory: string,
        ): Promise<Awaited<ReturnType<typeof lstat>> | undefined> => {
          try {
            const entry = await lstat(directory)
            if (
              entry.isSymbolicLink() ||
              !entry.isDirectory() ||
              entry.uid !== uid ||
              (entry.mode & 0o077) !== 0
            ) {
              rollbackFailures.push(refused())
              return undefined
            }
            return entry
          } catch (inspectionError) {
            if (codeOf(inspectionError) !== "ENOENT") {
              rollbackFailures.push(inspectionError)
            }
            return undefined
          }
        }
        const attemptRollback = async (
          operation: () => Promise<void>,
        ): Promise<void> => {
          try {
            await operation()
          } catch (rollbackError) {
            rollbackFailures.push(rollbackError)
          }
        }

        const previousGeneration = await inspectRollbackDirectory(previous)
        const activeGeneration = await inspectRollbackDirectory(active)
        const stagedGeneration = await inspectRollbackDirectory(staged)
        let activeIsPromoted = false
        if (
          activeGeneration !== undefined &&
          previousGeneration === undefined
        ) {
          try {
            const manifest = await inspectGeneration(active)
            activeIsPromoted =
              manifest !== undefined &&
              sameGeneration(manifest, stagedManifest) &&
              manifest.activatedRevision === undefined
          } catch (inspectionError) {
            rollbackFailures.push(inspectionError)
          }
        }
        if (
          activeGeneration !== undefined &&
          stagedGeneration === undefined &&
          (previousGeneration !== undefined || activeIsPromoted)
        ) {
          await attemptRollback(async () => {
            await moveGeneration(
              active,
              options.stationsRoot,
              staged,
              stagingRoot,
            )
            await writeManifestAtomically(staged, retryableManifest)
          })
        } else if (
          previousGeneration !== undefined &&
          activeGeneration !== undefined &&
          stagedGeneration !== undefined
        ) {
          rollbackFailures.push(refused())
        }

        if (previousGeneration !== undefined) {
          if ((await inspectRollbackDirectory(active)) === undefined) {
            await attemptRollback(() =>
              moveGeneration(
                previous,
                stagingRoot,
                active,
                options.stationsRoot,
              ),
            )
          }
          if (
            (await inspectRollbackDirectory(active)) === undefined &&
            (await inspectRollbackDirectory(staged)) !== undefined
          ) {
            await attemptRollback(() =>
              moveGeneration(
                staged,
                stagingRoot,
                active,
                options.stationsRoot,
              ),
            )
          }
        }
        await attemptRollback(async () => {
          await passAfterMove(() => options.hosting.readyVersion(input.stationId) !== undefined)
          const restored = options.hosting.readyVersion(input.stationId)
          if (restored !== undefined) await options.hosting.reload(input.stationId, restored)
        })
        if (rollbackFailures.length > 0) {
          const firstRollbackFailure = rollbackFailures[0]
          const detail =
            firstRollbackFailure instanceof Error
              ? firstRollbackFailure.message
              : String(firstRollbackFailure)
          throw new AggregateError(
            [error, ...rollbackFailures],
            `The hosted station activation rollback failed: ${detail}`,
          )
        }
        throw error
      }
    })

  const carryFiles = options.carry.filesystem
  const carriedRoot = join(options.stateDirectory, "carried")
  const carryPlaces = (stationId: string, slot: string) => {
    const station = join(carriedRoot, stationId)
    return {
      station,
      slot: join(station, slot),
      staging: join(station, CARRY_STAGING, slot),
      ledger: join(station, `${slot}.ledger.json`),
      journal: join(station, `${slot}.ledger.journal`),
    }
  }

  const ensureCarryDirectory = async (path: string): Promise<boolean> => {
    const before = await carryFiles.entry(path)
    if (before !== null) return before.kind === "directory"
    await carryFiles.makeDirectory(path)
    return (await carryFiles.entry(path))?.kind === "directory"
  }

  const ensureCarryDirectories = async (root: string, parts: readonly string[]): Promise<boolean> => {
    let current = root
    for (const part of parts) {
      current = join(current, part)
      if (!(await ensureCarryDirectory(current))) return false
    }
    return true
  }

  const readStagedCarry = async (staging: string, digest: string): Promise<StagedCarry | undefined> => {
    const manifest = join(staging, digest, "manifest.json")
    if ((await carryFiles.entry(manifest))?.kind !== "file") return undefined
    try {
      return decodeStagedCarry(JSON.parse(new TextDecoder().decode(await carryFiles.read(manifest))), digest)
    } catch {
      return undefined
    }
  }

  const decodeCarryUpload = (carry: { readonly run: unknown; readonly files: unknown }) => {
    if (!Array.isArray(carry.run) || !carry.run.every(line => typeof line === "string" && line.length > 0 && !line.includes("\n"))) throw refused()
    if (!Array.isArray(carry.files) || carry.files.length > maximumFiles) throw refused()
    const paths = new Set<string>()
    const directories = new Set<string>()
    let total = 0
    const files = carry.files.map((file: unknown) => {
      if (!isRecord(file) || typeof file.executable !== "boolean") throw refused()
      const parts = decodeCarryPath(file.path)
      const path = parts.join("/")
      const link = decodeCarryLink(path, file.link)
      const bytes = decodeBase64(file.contents, maximumBytes - total, decode)
      total += bytes.byteLength
      if (paths.has(path) || directories.has(path)) throw refused()
      paths.add(path)
      for (let index = 1; index < parts.length; index++) {
        const directory = parts.slice(0, index).join("/")
        if (paths.has(directory)) throw refused()
        directories.add(directory)
      }
      if (link !== null) {
        if (bytes.byteLength !== 0) throw refused()
        return { path, parts, bytes, sha256: sha256Of(Buffer.from(link)), executable: false, link }
      }
      return { path, parts, bytes, sha256: sha256Of(bytes), executable: file.executable, link }
    })
    return { run: carry.run as string[], files }
  }

  const syncCarry = (input: HostCarrySyncInput): Promise<{ readonly slot: string; readonly digest: string }> =>
    serialized(async () => {
      const { slot, digest } = decodeCarryIdentity(input, options.machineId)
      const carry = input.carry as Record<string, unknown>
      const isAsking = hasExactKeys(carry, ["slot", "digest"])
      if (!isAsking && !hasExactKeys(carry, ["slot", "digest", "run", "files"])) throw refused()
      const upload = isAsking ? undefined : decodeCarryUpload({ run: carry.run, files: carry.files })
      const places = carryPlaces(input.stationId, slot)
      if (!(await ensureCarryDirectories(options.stateDirectory, ["carried", input.stationId, CARRY_STAGING, slot]))) throw refused()
      if ((await readStagedCarry(places.staging, digest)) !== undefined) return { slot, digest }
      if (upload === undefined) throw new TransferNotHeld()
      const staged: StagedCarry = {
        version: 1,
        digest,
        run: upload.run,
        files: upload.files.map(file => ({ path: file.path, byteLength: file.bytes.byteLength, sha256: file.sha256, executable: file.executable, link: file.link })),
      }
      if (carriedTreeDigest(staged.files, staged.run, sha256Of) !== digest) throw refused()
      const incomingName = `${CARRY_INCOMING_PREFIX}${options.randomId()}`
      const incoming = join(places.staging, incomingName)
      try {
        if (!(await ensureCarryDirectories(places.staging, [incomingName, "files"]))) throw refused()
        for (const file of upload.files) {
          if (file.link === null) {
            if (!(await ensureCarryDirectories(join(incoming, "files"), file.parts.slice(0, -1)))) throw refused()
            await carryFiles.create(join(incoming, "files", ...file.parts), file.bytes, 0o600)
          }
        }
        await carryFiles.create(join(incoming, "manifest.json"), new TextEncoder().encode(JSON.stringify(staged)), 0o600)
        await carryFiles.removeTree(join(places.staging, digest))
        await carryFiles.rename(incoming, join(places.staging, digest))
      } catch (error) {
        await carryFiles.removeTree(incoming)
        throw error
      }
      return { slot, digest }
    })

  const applyCarry = async (stationId: string, slot: string, staged: StagedCarry): Promise<Omit<CarryReceipt, "runFailed">> => {
    const places = carryPlaces(stationId, slot)
    if (!(await ensureCarryDirectories(options.stateDirectory, ["carried", stationId, slot]))) throw refused()
    for (const directory of [places.station, places.slot]) {
      for (const name of await carryFiles.list(directory)) {
        if (name.startsWith(CARRY_INCOMING_PREFIX)) await carryFiles.remove(join(directory, name))
      }
    }
    const ledgerEntry = await carryFiles.entry(places.ledger)
    const ledger = new Map((ledgerEntry === null ? [] : decodeLedger(new TextDecoder().decode(await carryFiles.read(places.ledger)))).map(entry => [entry.path, entry]))
    const ours = new Map<string, Set<string>>()
    const acknowledge = (path: string, sha256: string | null) => {
      if (sha256 !== null) ours.set(path, (ours.get(path) ?? new Set()).add(sha256))
    }
    for (const entry of ledger.values()) acknowledge(entry.path, entry.sha256)
    const journaled = (await carryFiles.entry(places.journal)) === null ? [] : journalEntriesOf(new TextDecoder().decode(await carryFiles.read(places.journal)))
    for (const entry of journaled) acknowledge(entry.path, entry.sha256)
    const isOurs = (path: string, sha256: string): boolean => ours.get(path)?.has(sha256) === true

    const written: string[] = []
    const deleted: string[] = []
    const conflicts: CarryConflict[] = []
    const skipped: string[] = []
    const next = new Map<string, LedgerEntry>()
    const keepLedger = (path: string) => {
      const kept = ledger.get(path)
      if (kept !== undefined) next.set(path, kept)
    }
    const digestOnMachine = async (path: string, entry: CarryEntry | null): Promise<string | null> => {
      if (entry?.kind === "file") return sha256Of(await carryFiles.read(path))
      if (entry?.kind === "link") return sha256Of(Buffer.from(await carryFiles.readLink(path)))
      return null
    }
    const journal = (path: string, sha256: string | null) =>
      carryFiles.append(places.journal, `${JSON.stringify({ path, sha256 })}\n`)

    for (const file of staged.files) {
      const parts = decodeCarryPath(file.path)
      const target = join(places.slot, ...parts)
      const conflict = (onMachine: string | null) => {
        conflicts.push({ path: file.path, carried: file.sha256, onMachine })
        keepLedger(file.path)
      }
      if (!(await ensureCarryDirectories(places.slot, parts.slice(0, -1)))) {
        conflict(null)
        continue
      }
      const before = await carryFiles.entry(target)
      if (file.link !== null) {
        if (before !== null && before.kind !== "link") {
          conflict(await digestOnMachine(target, before))
        } else {
          const now = before === null ? null : sha256Of(Buffer.from(await carryFiles.readLink(target)))
          if (now === file.sha256) {
            skipped.push(file.path)
            next.set(file.path, { path: file.path, byteLength: file.byteLength, sha256: file.sha256 })
          } else if (now !== null && !isOurs(file.path, now)) {
            conflict(now)
          } else {
            await journal(file.path, file.sha256)
            const incoming = join(places.slot, `${CARRY_INCOMING_PREFIX}${options.randomId()}`)
            await carryFiles.createLink(file.link, incoming)
            const after = await carryFiles.entry(target)
            if (!sameCarryEntry(before, after)) {
              await carryFiles.remove(incoming)
              conflict(await digestOnMachine(target, after))
            } else {
              await carryFiles.rename(incoming, target)
              written.push(file.path)
              next.set(file.path, { path: file.path, byteLength: file.byteLength, sha256: file.sha256 })
            }
          }
        }
      } else {
        if (before !== null && before.kind !== "file") {
          conflict(await digestOnMachine(target, before))
          continue
        }
        const now = await digestOnMachine(target, before)
        if (before !== null && now === file.sha256 && isExecutable(before) === file.executable) {
          skipped.push(file.path)
          next.set(file.path, { path: file.path, byteLength: file.byteLength, sha256: file.sha256 })
          continue
        }
        if (now !== null && now !== file.sha256 && !isOurs(file.path, now)) {
          conflict(now)
          continue
        }
        const bytes = await carryFiles.read(join(places.staging, staged.digest, "files", ...parts))
        if (sha256Of(bytes) !== file.sha256) throw refused()
        await journal(file.path, file.sha256)
        const incoming = join(places.slot, `${CARRY_INCOMING_PREFIX}${options.randomId()}`)
        await carryFiles.create(incoming, bytes, file.executable ? 0o700 : 0o600)
        const after = await carryFiles.entry(target)
        if (!sameCarryEntry(before, after)) {
          await carryFiles.remove(incoming)
          conflict(await digestOnMachine(target, after))
          continue
        }
        await carryFiles.rename(incoming, target)
        written.push(file.path)
        next.set(file.path, { path: file.path, byteLength: file.byteLength, sha256: file.sha256 })
      }
    }

    const carried = new Set(staged.files.map(file => file.path))
    const tracked = [...new Set([...ledger.keys(), ...journaled.map(entry => entry.path)])].filter(path => !carried.has(path)).sort()
    for (const path of tracked) {
      const target = join(places.slot, ...decodeCarryPath(path))
      const before = await carryFiles.entry(target)
      if (before === null || (before.kind !== "file" && before.kind !== "link")) continue
      const now = before.kind === "link"
        ? sha256Of(Buffer.from(await carryFiles.readLink(target)))
        : sha256Of(await carryFiles.read(target))
      if (!isOurs(path, now)) {
        conflicts.push({ path, carried: null, onMachine: now })
        keepLedger(path)
        continue
      }
      await journal(path, null)
      const after = await carryFiles.entry(target)
      if (after === null) continue
      if (!sameCarryEntry(before, after)) {
        conflicts.push({ path, carried: null, onMachine: await digestOnMachine(target, after) })
        keepLedger(path)
        continue
      }
      await carryFiles.remove(target)
      deleted.push(path)
    }

    const compacted = join(places.station, `${CARRY_INCOMING_PREFIX}${options.randomId()}`)
    await carryFiles.create(compacted, new TextEncoder().encode(JSON.stringify({ version: 1, files: [...next.values()].sort((left, right) => left.path.localeCompare(right.path)) })), 0o600)
    await carryFiles.rename(compacted, places.ledger)
    if ((await carryFiles.entry(places.journal)) !== null) await carryFiles.remove(places.journal)
    for (const name of await carryFiles.list(places.staging)) {
      if (name !== staged.digest) await carryFiles.removeTree(join(places.staging, name))
    }
    return { slot, digest: staged.digest, written, deleted, conflicts, skipped }
  }

  const runCarrySteps = async (slotDirectory: string, lines: readonly string[]): Promise<string | null> => {
    for (const command of lines) {
      const controller = new AbortController()
      const expired = Promise.withResolvers<string>()
      const timer = options.carry.timers.setTimeout(() => {
        controller.abort()
        expired.resolve(`no exit within ${Math.round(options.carry.runDeadlineMs / 1000)}s`)
      }, options.carry.runDeadlineMs)
      try {
        const failure = await Promise.race([
          options.carry.run({ command, cwd: slotDirectory, environment: { TEND_CARRY_SLOT: slotDirectory }, signal: controller.signal })
            .then(
              result => result.exitCode === 0 ? null : [`exit ${result.exitCode}`, lastLineOf(result.stderr)].filter(part => part.length > 0).join(": "),
              (error: unknown) => error instanceof Error ? error.message : String(error),
            ),
          expired.promise,
        ])
        if (failure !== null) return `${command} (${failure})`
      } finally {
        options.carry.timers.clearTimeout(timer)
      }
    }
    return null
  }

  const lastCarries = new Map<string, { readonly digest: string; readonly at: number; readonly receipt: CarryReceipt }>()

  const activateCarry = async (input: HostCarryActivateInput): Promise<CarryReceipt> => {
    if (!isRecord(input.carry) || !hasExactKeys(input.carry, ["slot", "digest"])) throw refused()
    const { slot: askedSlot, digest: askedDigest } = decodeCarryIdentity(input, options.machineId)
    const carryKey = `${input.stationId}\u0000${askedSlot}`
    const last = lastCarries.get(carryKey)
    if (last !== undefined && last.digest === askedDigest && options.carry.clock.now() - last.at < CARRY_REWALK_MS) return last.receipt
    const started = options.carry.clock.now()
    const applied = await serialized(async () => {
      if (!isRecord(input.carry) || !hasExactKeys(input.carry, ["slot", "digest"])) throw refused()
      const { slot, digest } = decodeCarryIdentity(input, options.machineId)
      const active = await readManifest(filesystem, locations(input.stationId).active, uid)
      if (active === undefined || active.removed === true || active.activatedRevision === undefined || active.machineId !== options.machineId) {
        throw new Error("A carry is applied only to a station active on this machine.")
      }
      const staged = await readStagedCarry(carryPlaces(input.stationId, slot).staging, digest)
      if (staged === undefined) throw new Error("The requested carry has not been synced.")
      return { receipt: await applyCarry(input.stationId, slot, staged), run: staged.run }
    })
    const runFailed = await runCarrySteps(carryPlaces(input.stationId, applied.receipt.slot).slot, applied.run)
    const receipt = { ...applied.receipt, runFailed }
    const at = options.carry.clock.now()
    countLoad("carry walks")
    options.carry.log(`[tend] the carry ${askedSlot} of station "${input.stationId}" was walked and applied in ${String(Math.round(at - started))} ms.`)
    if (receipt.conflicts.length === 0 && runFailed === null) lastCarries.set(carryKey, { digest: askedDigest, at, receipt })
    else lastCarries.delete(carryKey)
    return receipt
  }

  const stop = (): Promise<void> => scope.close()

  const withPublicationAuthorityGate = <Result>(run: (references: readonly { stationId: string; generation: string }[]) => Promise<Result>): Promise<Result> =>
    serialized(async () => {
      await validateRoots()
      const references = new Map<string, { stationId: string; generation: string }>()
      const retain = (manifest: HostManifest | undefined) => {
        if (!manifest || manifest.removed === true) return
        references.set(`${manifest.stationId}:${manifest.fingerprint}`, { stationId: manifest.stationId, generation: manifest.fingerprint })
      }
      for (const name of await filesystem.readdir(options.stationsRoot)) {
        if (!STATION_ID.test(name)) throw refused()
        const manifest = await readManifest(filesystem, join(options.stationsRoot, name), uid)
        if (!manifest) throw refused()
        retain(manifest)
      }
      for (const name of await filesystem.readdir(stagingRoot)) {
        if (!stagedDirectory.test(name) && !transactionDirectory.test(name)) throw refused()
        const manifest = await readManifest(filesystem, join(stagingRoot, name), uid)
        if (!manifest) throw refused()
        if (transactionDirectory.test(name)) retain(manifest)
      }
      return run(Object.freeze([...references.values()]))
    })

  const source = (stationId: string, options: { readonly files?: true } = {}) =>
    serialized(async () => {
      if (!STATION_ID.test(stationId)) throw refused()
      const active = locations(stationId).active
      const manifest = await readManifest(filesystem, active, uid)
      const shipped = manifest?.removed === true ? undefined : manifest?.source
      if (shipped === undefined || options.files !== true) return shipped
      const files = await Promise.all(shipped.manifest.files.map(async file => {
        const bytes = await readFile(join(active, ...decodePath(file.path)))
        if (bytes.byteLength !== file.byteLength || new Bun.CryptoHasher("sha256").update(bytes).digest("hex") !== file.sha256) {
          throw new Error(`The hosted copy of ${JSON.stringify(file.path)} does not match the owner's reading of it.`)
        }
        return { path: file.path, contents: bytes.toString("base64") }
      }))
      return { ...shipped, files }
    })

  const publishedGeneration = (stationId: string): Promise<string | undefined> =>
    serialized(async () => {
      if (!STATION_ID.test(stationId)) return undefined
      const manifest = await readManifest(filesystem, locations(stationId).active, uid)
      if (manifest === undefined || manifest.removed === true || manifest.activatedRevision === undefined) return undefined
      const isDeclaredHere = manifest.machineId === options.machineId && manifest.stationId === stationId &&
        options.hosting.declaredFacts(stationId)?.machine === options.machineId
      return isDeclaredHere ? manifest.fingerprint : undefined
    })

  return { ready, sync, activate, syncCarry, activateCarry, source, publishedGeneration, withPublicationAuthorityGate, stop }
}
