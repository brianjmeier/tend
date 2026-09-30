/** DevBox request custody, never a canonical station-source registry. */
import { lstat, mkdir, readdir } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import type { DaemonRuntime } from "../runtime/daemon-runtime"
import type { MutationLease } from "../sessions/tend-handle"
import { readStableRegularFile } from "../state/stable-regular-file"
import { syncOwnerDirectory, writeOwnerFile } from "../state/owner-file"
import { fromPreRenameSpelling, toPreRenameSpelling } from "../state/pre-rename-spelling"
import { openStationSourceFilesystem } from "./station-source-filesystem"
import {
  createPublicationRequest, decodePublicationGrant, decodePublicationInput, decodePublicationRequest, decodePublicationSettlement,
  publicationDigest, publicationHash, publicationKey, publicationLimits, validatePublicationCapture,
  type PublicationRequest, type PublicationSettlement, type PublicationGrant, type PublicationInput,
} from "../machines/remote-source-publication-protocol"

type Limits = { records: number; decodedBytes: number; encodedBytes: number }
type Entry = { request: PublicationRequest; settlement?: PublicationSettlement; capture: boolean; encodedBytes: number; decodedBytes: number }
const liveRoots = new Set<string>()
export class SourcePublicationPendingError extends Error {}

export const openStationSourcePublications = async (options: {
  runtime: DaemonRuntime
  directory: string
  /** These authenticate daemon-owned capabilities, not decoded public claims. */
  authorizeOrigin(credential: unknown): Promise<{ grant: unknown; lease: Pick<MutationLease, "assertLive"> }>
  authorizeOwner(credential: unknown): Promise<{ ownerId: string; peerMachineId: string }>
  capture?: (grant: PublicationGrant, input: PublicationInput) => Promise<unknown>
  limits?: Partial<Limits>
  write?: typeof writeOwnerFile
  syncDirectory?: typeof syncOwnerDirectory
}) => {
  const directory = resolve(options.directory)
  if (directory !== options.directory) throw new Error("Publication custody needs a canonical absolute directory.")
  const limits: Limits = { records: publicationLimits.records, decodedBytes: publicationLimits.decodedBytes, encodedBytes: publicationLimits.encodedBytes }
  for (const key of Object.keys(limits) as (keyof Limits)[]) {
    const selected = options.limits?.[key]
    if (selected !== undefined) {
      if (!Number.isSafeInteger(selected) || selected < 1 || selected > limits[key]) throw new Error("Invalid publication capacity.")
      limits[key] = selected
    }
  }
  const write = options.write ?? writeOwnerFile, syncDirectory = options.syncDirectory ?? syncOwnerDirectory
  const filesystem = openStationSourceFilesystem()
  let active: Promise<unknown> | undefined, closing: Promise<void> | undefined, stopped = false, fenced = false, rootKey: string | undefined
  let entries = new Map<string, Entry>()
  const startup = Promise.withResolvers<void>()
  void startup.promise.catch(() => {})
  const close = () => {
    stopped = true
    return closing ??= (async () => {
      await startup.promise.catch(() => {})
      await active?.catch(() => {})
      filesystem.close()
      if (rootKey) liveRoots.delete(rootKey)
    })()
  }
  options.runtime.own(close)
  const assertOpen = () => { if (stopped) throw new SourcePublicationPendingError("Publication custody is closed.") }
  const assertWritable = () => { assertOpen(); if (fenced) throw new SourcePublicationPendingError("Publication custody needs reconciliation.") }
  const identity = async () => {
    const stat = await lstat(directory, { bigint: true })
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== BigInt(process.getuid!()) || (stat.mode & 0o777n) !== 0o700n) throw new Error("Publication custody is not a private directory.")
    return `${stat.dev}:${stat.ino}`
  }
  const guard = async () => {
    try { if (await identity() !== rootKey) throw new Error("Publication custody directory changed.") }
    catch (error) { fenced = true; throw error }
  }
  const read = async (name: string, maximumSize: number) => {
    await guard()
    const bytes = await readStableRegularFile({ path: join(directory, name), maximumSize,
      accepts: stat => stat.uid === process.getuid!() && (stat.mode & 0o777) === 0o600 && stat.nlink === 1,
      refused: () => new Error("The publication custody file is invalid or changed."),
    })
    await guard()
    return { value: fromPreRenameSpelling(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))), bytes: bytes.byteLength }
  }
  const decodeStored = (value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid stored publication.")
    const record = value as Record<string, unknown>, keys = Object.keys(record)
    if (!Object.hasOwn(record, "request") || keys.some(key => key !== "request" && key !== "capture")) throw new Error("Invalid stored publication.")
    const request = decodePublicationRequest(record.request)
    const capture = Object.hasOwn(record, "capture") ? validatePublicationCapture(request, record.capture) : undefined
    return { request, capture }
  }
  const capacity = (candidate: Map<string, Entry>, reserveSettlements = true) => {
    const held = [...candidate.values()]
    if (held.length > limits.records || held.reduce((n, entry) => n + entry.encodedBytes + (entry.settlement || !reserveSettlements ? 0 : publicationLimits.settlementBytes), 0) > limits.encodedBytes ||
        held.reduce((n, entry) => n + entry.decodedBytes, 0) > limits.decodedBytes) throw new Error("Publication custody capacity exhausted; no requests were evicted.")
  }
  const reload = async () => {
    await guard()
    const names = await readdir(directory)
    if (names.length > publicationLimits.records * 2 || names.some(name => !/^(request|result)-[0-9a-f]{64}\.json$/.test(name))) throw new Error("Publication custody has unknown or excess records.")
    const next = new Map<string, Entry>()
    for (const name of names.filter(name => name.startsWith("request-"))) {
      const record = await read(name, publicationLimits.requestBytes), { request, capture } = decodeStored(record.value)
      if (name !== `request-${request.key}.json`) throw new Error("Publication custody request binding changed.")
      const previous = entries.get(request.key)
      if (previous && publicationHash(previous.request) !== publicationHash(request)) throw new Error("The retained publication request changed.")
      next.set(request.key, { request, capture: capture !== undefined, encodedBytes: record.bytes,
        decodedBytes: capture?.manifest.files.reduce((n, file) => n + file.byteLength, 0) ?? 0 })
      capacity(next, false)
    }
    for (const name of names.filter(name => name.startsWith("result-"))) {
      const key = name.slice(7, -5), entry = next.get(key)
      if (!entry) throw new Error("Publication settlement has no admitted request.")
      const record = await read(name, publicationLimits.settlementBytes)
      entry.settlement = decodePublicationSettlement(record.value, entry.request)
      entry.encodedBytes += record.bytes
      const previous = entries.get(key)?.settlement
      if (previous && publicationHash(previous) !== publicationHash(entry.settlement)) throw new Error("The retained publication settlement changed.")
    }
    for (const [key, entry] of next) {
      if (!entry.capture && !entry.settlement) throw new Error("Pending publication lost its captured source.")
      if (entries.get(key)?.settlement && !entry.settlement) throw new Error("The retained publication settlement disappeared.")
    }
    if ([...entries.keys()].some(key => !next.has(key))) throw new Error("An admitted publication disappeared.")
    capacity(next)
    await guard()
    entries = next
  }
  const persist = async (name: string, text: string, maximum: number) => {
    if (Buffer.byteLength(text) > maximum) throw new Error("The publication custody record exceeds its limit.")
    try { await guard(); await write(join(directory, name), text, 0o600); await guard() }
    catch (error) { fenced = true; throw error }
  }
  const serialize = <T>(run: () => Promise<T>, recovering = false): Promise<T> => {
    try { recovering ? assertOpen() : assertWritable() } catch (error) { return Promise.reject(error) }
    if (active) return Promise.reject(new SourcePublicationPendingError("Publication custody is busy; retry the same request."))
    const result = (async () => { await guard(); assertOpen(); return run() })().catch(error => {
      if (fenced && !(error instanceof SourcePublicationPendingError)) throw new SourcePublicationPendingError(error instanceof Error ? error.message : "Publication custody needs reconciliation.", { cause: error })
      throw error
    })
    active = result
    void result.then(() => { active = undefined }, () => { active = undefined })
    return result
  }
  const ownerFor = async (credential: unknown) => {
    const owner = await options.authorizeOwner(credential)
    assertOpen()
    return { ownerId: owner.ownerId, peerMachineId: owner.peerMachineId }
  }
  const owned = (owner: { ownerId: string; peerMachineId: string }, key: string) => {
    const entry = entries.get(publicationDigest(key))
    if (!entry || entry.request.grant.ownerId !== owner.ownerId || entry.request.grant.peerMachineId !== owner.peerMachineId) throw new Error("The publication belongs to another owner or peer.")
    return entry
  }
  try {
    assertOpen()
    await mkdir(directory, { mode: 0o700 }).catch(error => { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error })
    await syncDirectory(dirname(directory))
    assertOpen()
    const key = await identity()
    if (liveRoots.has(key)) throw new Error("Publication custody already has a live owner.")
    filesystem.openRoot(directory)
    rootKey = key; liveRoots.add(key)
    await reload(); await syncDirectory(directory); assertOpen()
    startup.resolve()
  } catch (error) { startup.reject(error); await close(); throw error }
  return {
    admit: (credential: unknown, rawInput: unknown, source?: unknown): Promise<PublicationRequest> => serialize(async () => {
      const origin = await options.authorizeOrigin(credential)
      assertOpen(); origin.lease.assertLive()
      const grant = decodePublicationGrant(origin.grant), input = decodePublicationInput(rawInput, grant), key = publicationKey(grant, input.requestId)
      const previous = entries.get(key)
      if (previous) {
        if (publicationHash(previous.request.grant) !== publicationHash(grant) || previous.request.inputDigest !== publicationHash(input)) throw new Error("The publication request was admitted with different input.")
        return previous.request
      }
      const supplied = source === undefined && options.capture ? await options.capture(grant, input) : source
      assertOpen(); origin.lease.assertLive()
      const request = createPublicationRequest(grant, input, supplied), capture = validatePublicationCapture(request, supplied)
      const text = JSON.stringify(toPreRenameSpelling({ request, capture }))
      const entry: Entry = { request, capture: true, encodedBytes: Buffer.byteLength(text), decodedBytes: capture.manifest.files.reduce((n, file) => n + file.byteLength, 0) }
      capacity(new Map(entries).set(key, entry))
      origin.lease.assertLive(); assertOpen()
      await persist(`request-${key}.json`, text, publicationLimits.requestBytes)
      entries.set(key, entry)
      return request
    }),
    list: (credential: unknown) => serialize(async () => {
      const owner = await ownerFor(credential)
      return [...entries.values()].filter(entry => entry.request.grant.ownerId === owner.ownerId && entry.request.grant.peerMachineId === owner.peerMachineId)
        .map(entry => ({ key: entry.request.key, requestId: entry.request.input.requestId, inputDigest: entry.request.inputDigest,
          sourceDigest: entry.request.sourceDigest, status: entry.settlement ? "settled" as const : "pending" as const }))
    }),
    read: (credential: unknown, key: string) => serialize(async () => {
      const entry = owned(await ownerFor(credential), key)
      if (entry.settlement) return { request: entry.request, settlement: entry.settlement }
      try {
        const { request, capture } = decodeStored((await read(`request-${key}.json`, publicationLimits.requestBytes)).value)
        if (publicationHash(request) !== publicationHash(entry.request) || !capture) throw new Error("The retained publication changed.")
        return { request, capture }
      } catch (error) { fenced = true; throw error }
    }),
    settle: (credential: unknown, key: string, raw: unknown): Promise<PublicationSettlement> => serialize(async () => {
      const entry = owned(await ownerFor(credential), key), settlement = decodePublicationSettlement(raw, entry.request)
      if (entry.settlement && publicationHash(entry.settlement) !== publicationHash(settlement)) throw new Error("The publication already has a different settlement.")
      const text = JSON.stringify(toPreRenameSpelling(settlement))
      if (!entry.settlement) {
        capacity(new Map(entries).set(key, { ...entry, settlement, encodedBytes: entry.encodedBytes + Buffer.byteLength(text) }))
        await persist(`result-${key}.json`, text, publicationLimits.settlementBytes)
        entry.settlement = settlement; entry.encodedBytes += Buffer.byteLength(text)
      }
      if (entry.capture) {
        const compact = JSON.stringify(toPreRenameSpelling({ request: entry.request }))
        await persist(`request-${key}.json`, compact, publicationLimits.requestBytes)
        entry.capture = false; entry.decodedBytes = 0; entry.encodedBytes = Buffer.byteLength(compact) + Buffer.byteLength(text)
      }
      return entry.settlement
    }),
    withPublicationAuthorityGate: <T>(credential: unknown, run: (owner: { ownerId: string; peerMachineId: string }, grants: readonly PublicationGrant[]) => Promise<T>): Promise<T> => serialize(async () => {
      const owner = await ownerFor(credential)
      const grants = Object.freeze([...new Map([...entries.values()]
        .map(entry => [publicationHash(entry.request.grant), entry.request.grant])).values()])
      return run(owner, grants)
    }),
    reconcile: () => serialize(async () => {
      try { await reload(); await syncDirectory(directory); fenced = false }
      catch (error) { fenced = true; throw error }
    }, true),
    close,
  }
}
