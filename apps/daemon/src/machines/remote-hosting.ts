/** Remote daemon hosting procedures (§7, §10).
 *
 * Discovery remains on the user's computer. A remote daemon receives one
 * complete, fingerprinted station tree into daemon-owned staging, then an
 * exact `host.activate` atomically promotes it and asks the ordinary hosting
 * lifecycle to build/activate it. The public procedure pair is intentionally
 * smaller than the filesystem work hidden here.
 */

import { CARRIED_UI_DIRECTORY } from "../../../../packages/protocol/src/station-view-surface"
import {
  lstat,
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  rm,
} from "node:fs/promises"
import { constants } from "node:fs"
import { join } from "node:path"

import { createSerialWorker } from "../runtime/serial-worker"
import type { DaemonRuntime } from "../runtime/daemon-runtime"

import { decodePublicationProvision, type PublicationProvision } from "./remote-source-publication-protocol"
import type { StationHost } from "../stations/station-hosting"
import { digestStationTransferBytes } from "../stations/station-transfer"
import { stationEntryNameIn } from "../stations/station-discovery"
import { filename } from "../stations/station-source-journal-format"
import { decodeStationSourceManifest } from "../stations/station-source-snapshot"
import type { StateWriter } from "../state/state-writer"
import { STATION_ID, isVersionFingerprint } from "../../../../packages/protocol/src/wire-vocabulary"
import type { StationChange, StationLoadManifest } from "../../../../packages/tend/src/index"
import type { StationChangeLog } from "../stations/station-change-log"

/** The owner's reading of the station's source, shipped beside the transfer
 *  so a hosted station can name it when it asks for a replacement: the
 *  owner's directory name, the digest a replacement must expect, the files
 *  it covers. Absent when the owner's tree is not publishable. */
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
        readonly files: readonly {
          readonly path: string
          readonly contents: string
        }[]
        readonly source?: SyncedStationSource
        /** The owner's change log for this station, newest first, decoded by the wire. */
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
  /** Complete filesystem recovery before the daemon publishes its first view. */
  ready(): Promise<void>
  sync(input: HostSyncInput): Promise<{
    fingerprint: string
    transferDigest: string
    activeFingerprint: string | null
  }>
  activate(input: HostActivateInput): Promise<HostActivationReceipt>
  /** What the owner last shipped as the active station's source; undefined
   *  before any sync carried one. With files, the manifest's files read from
   *  the active tree and checked against their hashes. */
  source(stationId: string, options?: { readonly files?: true }): Promise<(SyncedStationSource & { files?: readonly { readonly path: string; readonly contents: string }[] }) | undefined>
  /** The generation the owner issued and this host accepted at activation —
   *  the active manifest's fingerprint — for a station the hosting declares
   *  on this machine; undefined before activation completed or after removal. */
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
/** How many files one hosted transfer may carry, inclusive; sync and
 *  activation share it. A test injects a small bound to prove the edge
 *  without writing thousands of files; it can never raise this one. */
export const DEFAULT_MAXIMUM_HOSTED_FILES = 4_096
/** How many decoded bytes one hosted transfer may carry, inclusive. A test
 *  injects a smaller bound; it can never raise this one. */
export const DEFAULT_MAXIMUM_HOSTED_BYTES = 64 * 1024 * 1024
/** A bound handed in over a product one: it may only reduce it. */
const reducedBound = (selected: number | undefined, product: number): number => {
  if (selected === undefined) return product
  if (!Number.isSafeInteger(selected) || selected < 1 || selected > product) {
    throw new Error("A hosted transfer bound may only reduce the product's.")
  }
  return selected
}
/* The manifest carries the owner's reading of the source: one path (≤ 512
   bytes), one digest and one length per transferred file, so its bound is
   the transfer's file bound, not a fixed page. */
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

/** The filesystem calls the controller's custody rests on — every open,
 *  rename and listing of a generation or manifest. A test interposes on
 *  them through `startRemoteHostingController({ filesystem })` to fail or
 *  race one exact step; absent, they are Node's own. */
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
  syncManifestDirectory: (directory: string) => Promise<void> = (path) => syncDirectory(files, path),
): Promise<void> => {
  const incoming = join(
    directory,
    MANIFEST + ".incoming-" + crypto.randomUUID(),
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
        // The carried shared-ui copy is the one dot directory a transfer
        // legitimately holds; the view resolves the alias from it first.
        (part.startsWith(".") && !(index === 0 && part === CARRIED_UI_DIRECTORY)) ||
        part.toLowerCase().endsWith(".bak"),
    )
  ) {
    throw refused()
  }
  return parts
}

/** Turns validated base64 text into its bytes. The controller only ever
 *  hands it text whose decoded size already fits the remaining budget. */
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

/* A manifest a build before the station rename wrote names its station
   `contextId`; it reads as the same station, and the next write says
   `stationId`. Both keys at once is no manifest either build wrote. */
const withStationKey = (record: Record<string, unknown>): Record<string, unknown> =>
  !Object.hasOwn(record, "contextId") || Object.hasOwn(record, "stationId")
    ? record
    : Object.fromEntries(Object.entries(record).map(([key, entry]) => [key === "contextId" ? "stationId" : key, entry]))

const decodeManifest = (value: unknown): HostManifest => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw refused()
  }
  const record = withStationKey(value as Record<string, unknown>)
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

export const startRemoteHostingController = (options: {
  runtime: DaemonRuntime
  stateDirectory: string
  stationsRoot: string
  machineId: string
  hosting: StationHost
  writer: StateWriter
  uid?: number
  syncManifestDirectory?: (directory: string) => Promise<void>
  /** Where the owner's shipped history lands, so `stations.history` answers here too. */
  changes?: StationChangeLog
  acceptPublication?: (provision: PublicationProvision, expected: HostActivateInput) => Promise<void>
  /** The inclusive file bound a transfer may carry; the production default
   *  unless a test hands in a smaller one. A larger one is refused. */
  maximumFiles?: number
  /** The inclusive decoded-byte bound a transfer may carry; 64 MiB unless a
   *  test hands in a smaller one. A larger one is refused. */
  maximumBytes?: number
  /** Interposition on the controller's own open, rename and listing calls. */
  filesystem?: Partial<HostedFilesystem>
  /** The base64 decoder; Node's Buffer unless a test hands in a counting one. */
  decode?: HostedDecoder
}): RemoteHostingController => {
  const maximumFiles = reducedBound(options.maximumFiles, DEFAULT_MAXIMUM_HOSTED_FILES)
  const maximumBytes = reducedBound(options.maximumBytes, DEFAULT_MAXIMUM_HOSTED_BYTES)
  const filesystem: HostedFilesystem = { ...nodeFilesystem, ...options.filesystem }
  const decode = options.decode ?? bufferDecoder
  const writeManifestAtomically = (directory: string, manifest: HostManifest) =>
    persistManifest(filesystem, directory, manifest, options.syncManifestDirectory)
  const uid = options.uid ?? process.getuid?.() ?? 0
  const stagingRoot = join(options.stateDirectory, "hosted-staging")
  // Registered before recovery or any filesystem call: the worker is the
  // protected producer every hosting request and the recovery itself ride.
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
            /* A partial atomic-manifest temp is a recognized interrupted
               Tend write. It is cleaned only after the containing generation
               has passed the ownership and tree-safety checks above. */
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
    const outcomes = await Promise.allSettled([
      syncDirectory(filesystem, fromParent),
      ...(fromParent === toParent ? [] : [syncDirectory(filesystem, toParent)]),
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
          /* The path is inside the private, dedicated hosted-station root and
             its full tree passed the no-link/owner/mode safety walk. A valid
             previous manifest proves which Tend station owns this path. */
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

  /** The recovery is admitted as the worker's last step: a shutdown that
   *  arrives before any request still reconciles the staging root. */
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
      /* The history is the owner's word about its own log; it lands whole,
         beside the transfer, never inside the manifest and its size cap. */
      const adoptHistory = async () => {
        if (input.history === undefined || options.changes === undefined) return
        await options.changes.receive(input.stationId, input.history)
      }
      const decoded: Array<{ parts: string[]; bytes: Uint8Array }> = []
      let decodedBytes = 0
      if (!removed) {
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
          // The carried shared-ui copy is a directory; a file of that name
          // would shadow it.
          if (parts.length === 1 && parts[0] === CARRIED_UI_DIRECTORY) throw refused()
          decoded.push({ parts, bytes })
        }
      }
      if (!removed) {
        if (
          stationEntryNameIn((name) => decoded.some((file) => file.parts.join("/") === name), input.stationId) === undefined ||
          new Set(decoded.map((file) => file.parts.join("/"))).size !==
            decoded.length
        ) {
          throw refused()
        }
      }
      if (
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
        /* The same tree, now with the owner's reading of it: the first sync
           after the owner learned to ship one finds the active manifest bare. */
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

      const incoming = join(stagingRoot, `.incoming-${crypto.randomUUID()}`)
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
        /* Adopted while the tree is still invisible: a log the host cannot
           write refuses a transfer that has not landed, never one that has. */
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
  const acceptPublication = async (input: HostActivateInput) => {
    if (input.publication === undefined) return
    if (!options.acceptPublication) throw refused()
    await options.acceptPublication(decodePublicationProvision(input.publication), input)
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
        return publicationProof(input, activeManifest)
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

      const previous = join(stagingRoot, `.previous-${crypto.randomUUID()}`)
      let hadPrevious = false
      try {
        const activeStat = await lstat(active).catch(() => undefined)
        if (activeStat !== undefined) {
          if (
            activeStat.isSymbolicLink() ||
            !activeStat.isDirectory() ||
            activeStat.uid !== uid ||
            (activeStat.mode & 0o077) !== 0
          ) {
            throw refused()
          }
          await moveGeneration(
            active,
            options.stationsRoot,
            previous,
            stagingRoot,
          )
          hadPrevious = true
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
        await moveGeneration(
          staged,
          stagingRoot,
          active,
          options.stationsRoot,
        )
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
        await options.hosting.tick()
        const record = options.writer
          .current()
          .stations.find((station) => station.id === input.stationId)
        if (record?.pendingVersion !== null && record?.pendingVersion !== undefined) {
          await options.hosting.reload(
            input.stationId,
            record.pendingVersion.fingerprint,
          )
        }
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
          await options.hosting.tick()
          const restored = options.writer
            .current()
            .stations.find((station) => station.id === input.stationId)
          if (
            restored?.pendingVersion !== null &&
            restored?.pendingVersion !== undefined
          ) {
            await options.hosting.reload(
              input.stationId,
              restored.pendingVersion.fingerprint,
            )
          }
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

  // The scope memoizes its closing Promise before running the admission
  // callback, so explicit and root-driven stops observe the same one.
  const stop = (): Promise<void> => scope.close()

  const withPublicationAuthorityGate = <Result>(run: (references: readonly { stationId: string; generation: string }[]) => Promise<Result>): Promise<Result> =>
    serialized(async () => {
      await validateRoots()
      const references = new Map<string, { stationId: string; generation: string }>()
      const retain = (manifest: HostManifest | undefined) => {
        // Removal tombstones carry a synthetic coordination fingerprint and
        // never receive a source-publication grant. Real staged, rollback and
        // active source manifests remain pinned below.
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
        // A plain staged source exists before host.activate durably accepts its
        // provision, so it is not yet a remote authority reference. Transaction
        // directories are rollback survivors of an admitted activation.
        if (transactionDirectory.test(name)) retain(manifest)
      }
      // A running station is always backed by its manifest above. The host's
      // own version fingerprint hashes physical paths, so it is machine-specific
      // and never the generation a grant was issued for.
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

  return { ready, sync, activate, source, publishedGeneration, withPublicationAuthorityGate, stop }
}
