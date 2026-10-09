import type { Timers } from "../runtime/timers"
import { lstat, mkdir, readdir, readFile, realpath } from "node:fs/promises"
import { dirname, join } from "node:path"
import { isStationId } from "../../../../packages/protocol/src/wire-vocabulary"
import { StationHeldElsewhere } from "../../../../packages/protocol/src/station-refusals"
import { decodeTendToolInput, type CarriedLoadInput, type CarriedLoadReceipt, type StationChange, type StationChangeAuthor, type StationLoadInput, type StationLoadManifest, type StationLoadReceipt, type StationSourceInput, type StationSourceReceipt } from "../../../../packages/tend/src/index"
import { stationChangeAuthorOf, stampStationChange, type StationChangeLog, type StampedStationChange } from "./station-change-log"
import type { DaemonRuntime } from "../runtime/daemon-runtime"
import type { MutationLease } from "../sessions/tend-handle"
import { syncOwnerDirectory, writeOwnerFile } from "../state/owner-file"
import type { StationHost } from "./station-hosting"
import { CapturedSourceBuildFailure, prepareCapturedStationSource } from "./station-source-build"
import type { StationDiscoveryWorker } from "./station-discovery-worker-protocol"
import { CarriedTreeChangedError, openStationSourceFilesystem } from "./station-source-filesystem"
import { captureCarriedSource, carriedSubtreeDigest, collectCarriedSource, type CapturedCarriedSource, type CapturedStationSource } from "./station-source-snapshot"
import { CARRY_INCOMING_PREFIX, CARRY_MANIFEST_FILENAME, carryFilterOf, carryListsPath, fingerprintCarriedTree, readCarryManifest, sha256Hex } from "./station-discovery"
import { openStationSourceJournal, readStationSourceJournalAdmissions, type StationSourceAdmissionSummary, type CreationResult, type ReplacementResult } from "./station-source-journal"
import * as format from "./station-source-journal-format"
import { publicationHash, validatePublicationCapture, type PublicationRequest } from "../machines/remote-source-publication-protocol"

export type StationLoad = {
  (origin: StationLoadOrigin, input: CarriedLoadInput, lease?: MutationLease): Promise<CarriedLoadReceipt>
  (origin: StationLoadOrigin, input: StationLoadInput, lease?: MutationLease): Promise<StationLoadReceipt>
  (origin: StationLoadOrigin, input: StationLoadInput | CarriedLoadInput, lease?: MutationLease): Promise<StationLoadReceipt | CarriedLoadReceipt>
}
const isCarriedLoad = (input: StationLoadInput | CarriedLoadInput): input is CarriedLoadInput =>
  input.operation.kind === "replace" && Object.hasOwn(input.operation, "carried")
const capturePending = (): never => { throw new StationLoadPendingError("The publication capture is needed before admission; retry the same request ID.") }
const carriedCaptureOf = (source: CapturedStationSource | CapturedCarriedSource): CapturedCarriedSource => {
  if (!("skipped" in source)) throw new Error("A carried replace's publication captured a station source.")
  return source
}
const stationCaptureOf = (source: CapturedStationSource | CapturedCarriedSource): CapturedStationSource => {
  if ("skipped" in source) throw new Error("A station replace's publication captured a carried source.")
  return source
}
const invalidSource = (input: Pick<CarriedLoadInput, "requestId">, error: unknown): StationLoadRefusedError =>
  new StationLoadRefusedError(`Station load ${input.requestId} was refused: ${error instanceof Error ? error.message : String(error)}`, "invalid-source")
const refusedOnFailure = <Value>(input: Pick<CarriedLoadInput, "requestId">, run: () => Value): Value => {
  try { return run() }
  catch (error) { throw invalidSource(input, error) }
}
const listedPaths = (paths: readonly string[]): string =>
  paths.length <= 5 ? paths.join(", ") : `${paths.slice(0, 5).join(", ")} and ${paths.length - 5} more`
export type StationLoadOrigin = { readonly kind: "user" } | { readonly kind: "station"; readonly stationId: string; readonly actor?: StationChangeAuthor }
const authorOf = (origin: StationLoadOrigin): StationChangeAuthor =>
  origin.kind === "user" ? { kind: "user" } : stationChangeAuthorOf(origin.stationId, origin.actor)
const replacementRefusal = (
  reason: format.ReplacementRejectionReason,
  input: Pick<StationLoadInput, "requestId" | "destinationName">,
): string =>
  reason === "native"
    ? `${input.destinationName} is a shipped station: Tend updates it; customize it to change it.`
    : `Station load ${input.requestId} was refused: ${reason}.`
export class StationLoadPendingError extends Error {}
export class StationLoadRefusedError extends Error {
  constructor(message: string, readonly code: "conflict" | "unsupported" | "invalid-source" = "conflict") { super(message) }
}
class UnsupportedStationLoad extends StationLoadRefusedError {
  constructor(message: string) { super(message, "unsupported") }
}
type Journal = Awaited<ReturnType<typeof openStationSourceJournal>>
type Entry = { summary: Omit<StationSourceAdmissionSummary, "phase">; journal: Journal; pendingCapture?: CapturedStationSource }
const ABANDONED = "abandoned.json"
type Abandonment = { readonly version: 1; readonly requestId: string; readonly phase: StationSourceAdmissionSummary["phase"]; readonly reason: string }
const finished = (phase: StationSourceAdmissionSummary["phase"]) => phase === "completed" || phase === "replacement-completed" || phase === "replacement-rejected"
type Limits = { records: number; decodedBytes: number; totalAdmissionBytes: number }

export const createStationLoadService = (options: {
  runtime: DaemonRuntime
  timers: Timers
  stateDirectory: string
  stationsRoot: string
  hosting: Pick<StationHost, "createSourcePublicationOwner" | "reserveSourcePublication" | "releaseSourcePublication" | "installPreparedCreate" | "installPreparedReplacement" | "preflightReplacement" | "inspectSource" | "reconcileReleasedSource" | "carriedDeclarations">
  limits?: Partial<Limits>
  prepare?: typeof prepareCapturedStationSource
  discoveryWorker?: StationDiscoveryWorker
  write?: Parameters<typeof openStationSourceJournal>[0]["write"]
  capture?: (directory: string) => Promise<CapturedStationSource>
  verifyPublication?: (peerMachineId: string, raw: unknown) => PublicationRequest
  remoteExecution?: boolean
  changes?: StationChangeLog
}) => {
  let root: string
  const limits: Limits = { records: format.journalLimits.records, decodedBytes: format.journalLimits.decodedBytes, totalAdmissionBytes: format.journalLimits.totalAdmissionBytes }
  for (const key of Object.keys(limits) as (keyof Limits)[]) {
    const selected = options.limits?.[key]
    if (selected !== undefined) {
      if (!Number.isSafeInteger(selected) || selected < 1 || selected > limits[key]) throw new Error("The station load capacity is invalid.")
      limits[key] = selected
    }
  }
  const filesystem = openStationSourceFilesystem()
  const entries = new Map<string, Entry>(), folders = new Set<string>()
  const retired = new Map<string, string>()
  let rootIdentity: { device: string; inode: string } | undefined
  let stationsRoot: string
  let destinationIdentity: { device: string; inode: string } | undefined
  let ready: Promise<void> | undefined, active: Promise<void> | undefined, closing: Promise<void> | undefined
  let stopped = false
  const assertOpen = () => { if (stopped) throw new StationLoadPendingError("Station loading is shutting down; retry the same request ID.") }
  const privateIdentity = async (path: string) => {
    const stat = await lstat(path)
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== process.getuid?.() || (stat.mode & 0o777) !== 0o700) throw new Error("The station load inventory is not private.")
    const directory = filesystem.openRoot(path)
    try { return filesystem.identity(directory) } finally { directory.close() }
  }
  const privateDirectory = async (path: string) => {
    assertOpen()
    await mkdir(path, { mode: 0o700 }).catch(error => { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error })
    await syncOwnerDirectory(dirname(path))
    return privateIdentity(path)
  }
  const guardRoot = async () => {
    const current = await privateIdentity(root)
    if (rootIdentity && format.hash(current) !== format.hash(rootIdentity)) throw new Error("The station load inventory changed.")
  }
  const usage = () => {
    let encoded = 0, decoded = 0
    for (const { summary } of entries.values()) { encoded += summary.encodedBytes; decoded += summary.decodedBytes }
    return { encoded, decoded }
  }
  const assertCapacity = (additionalEncoded = 0, additionalDecoded = 0) => {
    const held = usage()
    if (folders.size > limits.records || held.encoded + additionalEncoded > limits.totalAdmissionBytes || held.decoded + additionalDecoded > limits.decodedBytes) throw new Error("The station load capacity is exhausted; no admissions were evicted.")
  }
  const requestDirectory = (id: string) => join(root, format.hash(id))
  const openJournal = (authority: format.ScopeAuthority, id: string) => openStationSourceJournal({ timers: options.timers,
    runtime: options.runtime, authority, hosting: options.hosting,
    journalDirectory: join(requestDirectory(id), "journal"), stageDirectory: join(requestDirectory(id), "stages"), write: options.write, discoveryWorker: options.discoveryWorker,
    prepare: async input => {
      let prepared
      try { prepared = await (options.prepare ?? prepareCapturedStationSource)(input) }
      catch (error) {
        if (error instanceof CapturedSourceBuildFailure) throw new StationLoadRefusedError(`The source does not build: ${error.message}`, "invalid-source")
        throw error
      }
      if (prepared.config.machine.transport !== "local" && !options.remoteExecution) throw new UnsupportedStationLoad("Remote station execution requires its managed hosting coordinator.")
      return prepared
    },
  })
  const validateAdmission = (summary: StationSourceAdmissionSummary, folder: string) => {
    const { admission } = summary, authority = admission.authority
    if (format.hash(admission.requestId) !== folder || authority.scopeId !== folder ||
        (authority.publication === undefined && authority.sourceMachineId !== "local") ||
        authority.sourceRoot !== admission.input.source.directory ||
        format.hash(authority.allowedOperations) !== format.hash([admission.input.operation.kind]) ||
        (authority.originScope !== null && !isStationId(authority.originScope))) throw new Error("The station load admission authority is invalid.")
  }
  const isBoundHere = (authority: format.ScopeAuthority) =>
    authority.destinationRoot.directory === stationsRoot && format.hash(authority.destinationRoot.identity) === format.hash(destinationIdentity)
  const formerRoot = (authority: format.ScopeAuthority) => authority.destinationRoot.directory === stationsRoot
    ? `an earlier directory at ${stationsRoot}, which is no longer the stations root`
    : `${authority.destinationRoot.directory}, which is no longer the stations root`
  const readAbandonment = async (path: string, requestId: string): Promise<Abandonment> => {
    const record = JSON.parse(await readFile(path, "utf8")) as Partial<Abandonment>
    if (record.version !== 1 || record.requestId !== requestId || typeof record.phase !== "string" || typeof record.reason !== "string") throw new Error("The station load abandonment record is invalid.")
    return record as Abandonment
  }
  const retire = async (summary: StationSourceAdmissionSummary, path: string, wasAbandoned: boolean): Promise<string> => {
    const { requestId, authority } = summary.admission
    if (wasAbandoned) return `Station load ${requestId} was abandoned: ${(await readAbandonment(join(path, ABANDONED), requestId)).reason}.`
    if (finished(summary.phase)) return `Station load ${requestId} was admitted under ${formerRoot(authority)}; it is history.`
    const record: Abandonment = { version: 1, requestId, phase: summary.phase,
      reason: `admitted under ${formerRoot(authority)} (${stationsRoot}), and never completed` }
    await (options.write ?? writeOwnerFile)(join(path, ABANDONED), JSON.stringify(record), 0o600)
    return `Station load ${requestId} was abandoned: ${record.reason}.`
  }
  const start = () => ready ??= (async () => {
    root = join(await realpath(options.stateDirectory), "station-loads")
    rootIdentity = await privateDirectory(root)
    await mkdir(options.stationsRoot, { recursive: true, mode: 0o700 })
    await syncOwnerDirectory(dirname(options.stationsRoot))
    stationsRoot = await realpath(options.stationsRoot)
    const destination = filesystem.openRoot(stationsRoot)
    try { destinationIdentity = filesystem.identity(destination) } finally { destination.close() }
    const names = await readdir(root)
    if (names.length > limits.records) throw new Error("The station load capacity is exceeded.")
    const restored: StationSourceAdmissionSummary[] = []
    for (const name of names.sort()) {
      assertOpen()
      if (!/^[0-9a-f]{64}$/.test(name)) throw new Error("The station load inventory is unknown.")
      const path = join(root, name)
      await privateDirectory(path)
      folders.add(name)
      const children = await readdir(path)
      if (children.some(child => child !== "journal" && child !== "stages" && child !== ABANDONED)) throw new Error("The station load request inventory is unknown.")
      const summaries = children.includes("journal") ? await readStationSourceJournalAdmissions(join(path, "journal")) : []
      if (summaries.length === 0) {
        for (const child of children) {
          await privateDirectory(join(path, child))
          if ((await readdir(join(path, child))).length !== 0) throw new Error("The station load request has no admission.")
        }
        continue
      }
      if (summaries.length !== 1) throw new Error("The station load request ID is ambiguous.")
      const summary = summaries[0]!, { authority, requestId } = summary.admission
      validateAdmission(summary, name)
      if (children.includes(ABANDONED) || !isBoundHere(authority)) { retired.set(requestId, await retire(summary, path, children.includes(ABANDONED))); continue }
      if (authority.publication && (!options.verifyPublication || format.hash(options.verifyPublication(authority.sourceMachineId, authority.publication)) !== format.hash(authority.publication))) throw new Error("The station load publication authority is invalid.")
      restored.push(summary)
    }
    const totals = restored.reduce((sum, summary) => ({ encoded: sum.encoded + summary.encodedBytes, decoded: sum.decoded + summary.decodedBytes }), { encoded: 0, decoded: 0 })
    if (totals.encoded > limits.totalAdmissionBytes || totals.decoded > limits.decodedBytes) throw new Error("The station load capacity is exceeded.")
    for (const summary of restored) {
      assertOpen()
      const id = summary.admission.requestId
      entries.set(id, { summary, journal: await openJournal(summary.admission.authority, id) })
    }
    await guardRoot()
  })()
  const stop = (): Promise<void> => {
    stopped = true
    return closing ??= (async () => {
      try { await ready?.catch(() => {}); await active }
      finally {
        const results = await Promise.allSettled([...entries.values()].map(entry => entry.journal.close()))
        filesystem.close(); entries.clear()
        const failures = results.flatMap(result => result.status === "rejected" ? [result.reason] : [])
        if (failures.length) throw new AggregateError(failures, "Station load shutdown failed.")
      }
    })()
  }
  options.runtime.own(stop)
  const capture = options.capture ?? (async (path: string) => {
    const directory = filesystem.openRoot(path)
    try {
      const captured = filesystem.inspectTree(directory)
      const current = filesystem.openRoot(path)
      try { if (format.hash(filesystem.identity(current)) !== format.hash(captured.identity)) throw new Error("The station source directory changed during capture.") }
      finally { current.close() }
      return captured.source
    } finally { directory.close() }
  })
  const resultReceipt = async (result: CreationResult | ReplacementResult, input: StationLoadInput): Promise<StationLoadReceipt> => {
    if (result.status === "rejected") throw new StationLoadRefusedError(`Station load ${input.requestId} was refused: ${result.reason}.`)
    if (result.status === "pending") {
      if (result.error instanceof StationLoadRefusedError || result.error instanceof StationHeldElsewhere) throw result.error
      const detail = result.error instanceof Error ? result.error.message : result.reason
      throw new StationLoadPendingError(`Station load ${input.requestId} is pending: ${detail}. Retry the same request ID.`)
    }
    const { receipt } = result, remote = receipt.facts.machine.transport === "ssh"
    if (remote && (!receipt.activation.machine || receipt.activation.machine === "local" || !receipt.activation.viewStatus)) throw new StationLoadPendingError("The declared execution host receipt is missing; retry the same request ID.")
    const change = receipt.kind === "canonical-replace" && options.changes ? await options.changes.find(receipt.facts.id, input.requestId) : undefined
    return { requestId: receipt.requestId, stationId: receipt.facts.id, sourceDigest: receipt.sourceDigest,
      destinationName: receipt.tree.name, activation: { machine: remote ? receipt.activation.machine! : "local", fingerprint: receipt.activation.fingerprint,
        revision: receipt.activation.revision }, viewStatus: remote ? receipt.activation.viewStatus! : receipt.facts.viewStatus,
      ...(change === undefined ? {} : { change }) }
  }
  const messageOf = (change: StampedStationChange | undefined) => change === undefined ? null : { subject: change.subject, body: change.body }
  const sameMessage = (prior: StampedStationChange | undefined, next: StampedStationChange | undefined) => prior === undefined || format.hash(messageOf(prior)) === format.hash(messageOf(next))
  const stampedChange = (origin: StationLoadOrigin, input: StationLoadInput | CarriedLoadInput, publication?: PublicationRequest): StampedStationChange | undefined => {
    if (publication !== undefined) return publication.input.change
    if (input.change === undefined) return undefined
    return stampStationChange(input.change, authorOf(origin))
  }
  const executeCarried = async (origin: StationLoadOrigin, input: CarriedLoadInput, lease: MutationLease | undefined, publication: PublicationRequest | undefined, suppliedCapture: CapturedStationSource | CapturedCarriedSource | undefined): Promise<CarriedLoadReceipt> => {
    const changes = options.changes
    if (changes === undefined) throw new UnsupportedStationLoad("A carried replace records its History, and this daemon keeps no station change log.")
    const change = stampedChange(origin, input, publication)
    if (change === undefined) throw new Error("A carried replace carries a change message.")
    format.identifier(input.requestId); format.canonicalPath(input.source.directory)
    const stationId = format.identifier(input.operation.expectedStationId), expectedSourceDigest = format.digest(input.operation.expectedSourceDigest)
    const { slot, path: subtree } = input.operation.carried
    assertOpen()
    await start()
    assertOpen()
    if (active) throw new StationLoadPendingError("Station loading is busy; retry the same request ID.")
    const run = (async (): Promise<CarriedLoadReceipt> => {
      await guardRoot()
      const declared = options.hosting.carriedDeclarations(stationId)
      if (declared === undefined || declared.directoryName !== input.destinationName) throw new StationLoadRefusedError(replacementRefusal("expected-station", input))
      if (origin.kind !== "user" && publication?.grant.peerMachineId !== declared.machineId) {
        throw new StationLoadRefusedError(`Station load ${input.requestId} was refused: ${stationId} carries to ${declared.machineId ?? "no machine yet"}, and only that machine or the person lands a carried replace.`)
      }
      const carry = declared.carries.find(candidate => candidate.slot === slot)
      if (carry === undefined) throw new StationLoadRefusedError(`Station load ${input.requestId} was refused: ${stationId} carries no slot "${slot}".`)
      const manifest = await readCarryManifest(carry.from).catch((error: unknown) => { throw invalidSource(input, error) })
      if (!carryListsPath(manifest, subtree, true)) {
        throw new StationLoadRefusedError(`Station load ${input.requestId} was refused: ${subtree} is not a subtree ${slot} carries; ${CARRY_MANIFEST_FILENAME} at ${carry.from} does not list it.`, "invalid-source")
      }
      const filter = carryFilterOf(manifest, subtree)
      const proposal = publication
        ? carriedCaptureOf(validatePublicationCapture(publication, suppliedCapture ?? capturePending()))
        : refusedOnFailure(input, () => {
          const directory = filesystem.openRoot(input.source.directory)
          try { return input.source.expectedManifest === undefined ? collectCarriedSource(filesystem, directory, filter) : captureCarriedSource(filesystem, directory, input.source.expectedManifest) }
          finally { directory.close() }
        })
      const skipped = proposal.skipped.filter(filter.names)
      assertOpen(); lease?.assertLive()
      const unlisted = proposal.manifest.files.map(file => `${subtree}/${file.path}`).filter(path => !carryListsPath(manifest, path, false))
      if (unlisted.length > 0) {
        throw new StationLoadRefusedError(`Station load ${input.requestId} was refused: ${CARRY_MANIFEST_FILENAME} at ${carry.from} does not list ${listedPaths(unlisted)}.`, "invalid-source")
      }
      const carried = { slot, path: subtree, from: carry.from }
      const receiptOf = (change: StationChange): CarriedLoadReceipt => ({ requestId: input.requestId, stationId, sourceDigest: proposal.sourceDigest, destinationName: input.destinationName,
        carried: { ...carried, files: proposal.manifest.files.length, skipped }, change })
      const replayed = await changes.find(stationId, input.requestId)
      if (replayed !== undefined) {
        if (replayed.carried?.slot !== slot || replayed.carried.path !== subtree || replayed.to !== proposal.sourceDigest || replayed.subject !== change.subject || replayed.body !== change.body) {
          throw new Error("The station load request ID was already admitted with different input.")
        }
        return receiptOf(replayed)
      }
      const tree = await fingerprintCarriedTree({ from: carry.from, previous: carry, hash: sha256Hex }).catch((error: unknown) => { throw invalidSource(input, error) })
      const prefix = `${subtree}/`
      const standing = tree.files.filter(file => file.path.startsWith(prefix))
        .map(file => ({ path: file.path.slice(prefix.length), byteLength: file.size, sha256: file.sha256, executable: file.executable }))
      const currentDigest = carriedSubtreeDigest(standing)
      if (currentDigest !== expectedSourceDigest && currentDigest !== proposal.sourceDigest) throw new StationLoadRefusedError(replacementRefusal("expected-source", input))
      if (currentDigest === proposal.sourceDigest) {
        const landed = (await changes.history(stationId)).find(entry => entry.to === proposal.sourceDigest && entry.carried?.slot === slot && entry.carried.path === subtree)
        if (landed !== undefined) return receiptOf(landed)
      }
      const shadowed = standing.filter(file => skipped.some(link => file.path === link || file.path.startsWith(`${link}/`))).map(file => `${prefix}${file.path}`)
      if (shadowed.length > 0) {
        throw new StationLoadRefusedError(`Station load ${input.requestId} was refused: ${listedPaths(shadowed)} ${shadowed.length === 1 ? "is a symlink" : "are symlinks"} on the machine and ${shadowed.length === 1 ? "a file" : "files"} on the owner; a carried replace does not carry symlinks.`)
      }
      assertOpen(); lease?.assertLive()
      if (currentDigest !== proposal.sourceDigest) {
        const before = new Map(standing.map(file => [file.path, file]))
        const proposed = new Set(proposal.manifest.files.map(file => file.path))
        const contents = new Map(proposal.files.map(file => [file.path, file.contents]))
        const write = proposal.manifest.files.filter(file => before.get(file.path)?.sha256 !== file.sha256 || before.get(file.path)?.executable !== file.executable)
          .map(file => ({ path: file.path, bytes: Buffer.from(contents.get(file.path)!, "base64"), executable: file.executable, standing: before.get(file.path)?.sha256 ?? null }))
        const remove = standing.filter(file => !proposed.has(file.path)).map(file => ({ path: file.path, standing: file.sha256 }))
        try {
          const root = filesystem.openRoot(carry.from)
          try { filesystem.writeCarriedFiles(root, { subtree, write, remove, incoming: `${CARRY_INCOMING_PREFIX}${format.hash(input.requestId).slice(0, 16)}` }) }
          finally { root.close() }
        } catch (error) {
          throw error instanceof CarriedTreeChangedError ? new StationLoadRefusedError(replacementRefusal("expected-source", input)) : invalidSource(input, error)
        }
      }
      const reading = (digest: string, files: readonly { path: string; byteLength: number; sha256: string }[]) => ({ sourceDigest: digest,
        manifest: { version: 1 as const, files: files.map(file => ({ path: `${prefix}${file.path}`, byteLength: file.byteLength, sha256: file.sha256 })) } satisfies StationLoadManifest })
      return receiptOf(await changes.record({ stationId, requestId: input.requestId, author: change.author,
        subject: change.subject, body: change.body, carried,
        from: reading(currentDigest, standing), to: reading(proposal.sourceDigest, proposal.manifest.files) }))
    })()
    active = run.then(() => {}, () => {})
    try { return await run } finally { active = undefined }
  }
  const executeLoad = async (origin: StationLoadOrigin, raw: StationLoadInput | CarriedLoadInput, lease?: MutationLease, publication?: PublicationRequest, suppliedCapture?: CapturedStationSource | CapturedCarriedSource): Promise<StationLoadReceipt | CarriedLoadReceipt> => {
    if (origin.kind !== "user" && origin.kind !== "station") throw new Error("Only the user and trusted station code can load stations.")
    if (origin.kind === "station" && (!isStationId(origin.stationId) || (!lease && !publication))) throw new Error("A trusted station load needs its live activation.")
    lease?.assertLive()
    const decoded = decodeTendToolInput("stations.load", raw) as StationLoadInput | CarriedLoadInput
    if (decoded.source.machine !== "local" && !publication) throw new UnsupportedStationLoad("Remote source loading requires its authenticated source daemon.")
    if (isCarriedLoad(decoded)) return executeCarried(origin, decoded, lease, publication, suppliedCapture)
    const input: StationLoadInput = decoded
    if (input.operation.kind === "create" && Object.keys(input.operation).length !== 1) throw new Error("Station creation takes no replacement expectations.")
    if (input.operation.kind === "replace" && (!Object.hasOwn(input.operation, "expectedStationId") || !Object.hasOwn(input.operation, "expectedSourceDigest"))) {
      throw new Error("Station replacement requires expectedStationId and expectedSourceDigest.")
    }
    const operation = input.operation.kind === "create" ? input.operation : {
      kind: "replace" as const, expectedStationId: format.identifier(input.operation.expectedStationId), expectedSourceDigest: format.digest(input.operation.expectedSourceDigest),
    }
    const change = stampedChange(origin, input, publication)
    format.identifier(input.requestId); format.canonicalPath(input.source.directory)
    if (input.destinationName.toLowerCase().endsWith(".bak")) throw new Error("The station destination name is invalid.")
    assertOpen()
    await start()
    assertOpen()
    if (active) throw new StationLoadPendingError("Station loading is busy; retry the same request ID.")
    const run = (async () => {
      await guardRoot()
      const refusal = retired.get(input.requestId)
      if (refusal !== undefined) throw new StationLoadRefusedError(refusal)
      let entry = entries.get(input.requestId)
      if (entry) {
        const prior = entry.summary.admission
        if (format.hash(prior.authority.publication ?? null) !== format.hash(publication ?? null)) throw new Error("The station load request ID was already admitted with different input.")
        if (!publication && format.hash(prior.input.source.expectedManifest ?? null) !== format.hash(input.source.expectedManifest ?? null)) throw new Error("The station load request ID was already admitted with different input.")
        if (origin.kind === "station" && prior.authority.originScope !== origin.stationId) throw new Error("The station load request belongs to another station or the user.")
        if (prior.input.source.machineId !== input.source.machine || prior.input.source.directory !== input.source.directory || prior.input.destinationName !== input.destinationName || format.hash(prior.input.operation) !== format.hash(operation) ||
            !sameMessage(prior.input.change, change)) throw new Error("The station load request ID was already admitted with different input.")
        try { await entry.journal.reconcile() }
        catch (error) { throw new StationLoadPendingError(`Station load recovery is pending: ${error instanceof Error ? error.message : String(error)}`) }
      } else {
        const folder = format.hash(input.requestId)
        if (!folders.has(folder) && folders.size >= limits.records) throw new Error("The station load capacity is exhausted; no admissions were evicted.")
        assertCapacity()
        if (operation.kind === "replace") {
          const preflight = await options.hosting.preflightReplacement({ directoryName: input.destinationName,
            expectedStationId: operation.expectedStationId, expectedSourceDigest: operation.expectedSourceDigest,
            expectedParentIdentity: destinationIdentity!, filesystem })
          if (preflight.status === "rejected") throw new StationLoadRefusedError(replacementRefusal(preflight.reason, input))
          assertOpen(); lease?.assertLive()
        }
        const source = publication
          ? stationCaptureOf(validatePublicationCapture(publication, suppliedCapture ?? capturePending()))
          : await capture(input.source.directory)
        assertOpen(); lease?.assertLive()
        const authority = format.authority({ scopeId: folder, originScope: origin.kind === "user" ? null : origin.stationId,
          sourceMachineId: input.source.machine, sourceRoot: input.source.directory, destinationRoot: { directory: stationsRoot, identity: destinationIdentity }, allowedOperations: [operation.kind], ...(publication === undefined ? {} : { publication }) })
        const normalized = format.input({ source: { machineId: input.source.machine, directory: input.source.directory,
          ...(!publication && input.source.expectedManifest ? { expectedManifest: input.source.expectedManifest } : {}) }, destinationName: input.destinationName, sourceDigest: source.sourceDigest, operation, ...(change === undefined ? {} : { change }) }, authority)
        const admitted = format.admission({ version: 1, authority, requestId: input.requestId, input: normalized, inputDigest: format.hash(normalized), capture: source })
        const { capture: _, ...admission } = admitted
        const summary = { admission, encodedBytes: Buffer.byteLength(JSON.stringify(admitted)), decodedBytes: source.manifest.files.reduce((sum, file) => sum + file.byteLength, 0) }
        assertCapacity(summary.encodedBytes, summary.decodedBytes)
        await privateDirectory(requestDirectory(input.requestId)); folders.add(folder)
        const journal = await openJournal(authority, input.requestId)
        try {
          assertOpen(); lease?.assertLive()
          entry = { summary, journal, pendingCapture: source }; entries.set(input.requestId, entry)
        } catch (error) {
          try { await journal.close() }
          catch (cleanup) { throw new AggregateError([error, cleanup], "Station load admission and journal cleanup failed.", { cause: error }) }
          throw error
        }
      }
      let result: CreationResult | ReplacementResult
      try {
        const create = entry.summary.admission.input.operation.kind === "create"
        const publish = create ? entry.journal.create : entry.journal.replace
        const resume = create ? entry.journal.resumeCreate : entry.journal.resumeReplace
        result = entry.pendingCapture
          ? await publish(entry.journal.scope, input.requestId, entry.summary.admission.input, entry.pendingCapture)
          : await resume(entry.journal.scope, input.requestId)
        if (result.status === "completed") entry.pendingCapture = undefined
        else if (entry.pendingCapture) {
          const held = await readStationSourceJournalAdmissions(join(requestDirectory(input.requestId), "journal"))
          if (held.length === 1 && format.hash(held[0]!.admission) === format.hash(entry.summary.admission)) entry.pendingCapture = undefined
        }
      } catch (error) {
        throw new StationLoadPendingError(`Station load durability is pending: ${error instanceof Error ? error.message : String(error)}`)
      }
      return await resultReceipt(result, input)
    })()
    active = run.then(() => {}, () => {})
    try { return await run } finally { active = undefined }
  }
  const publicationGrantIds = () => [...new Set([...entries.values()].flatMap(entry => {
    const grantId = entry.summary.admission.authority.publication?.grant.grantId
    return grantId === undefined ? [] : [grantId]
  }))].sort()
  const source = async (raw: unknown): Promise<StationSourceReceipt> => {
    const input = decodeTendToolInput("stations.source", raw) as StationSourceInput
    assertOpen()
    const inspection = await options.hosting.inspectSource({ stationId: input.stationId })
    if (inspection.status === "unavailable") throw new Error(`The source of station "${input.stationId}" cannot be read: ${inspection.reason}.`)
    const latestChange = options.changes ? (await options.changes.history(input.stationId)).find(change => change.carried === undefined) : undefined
    return { stationId: input.stationId, destinationName: inspection.directoryName,
      sourceDigest: inspection.source.sourceDigest, manifest: inspection.source.manifest,
      ...(input.files === true ? { files: inspection.source.files } : {}),
      ...(latestChange === undefined ? {} : { latestChange }) }
  }
  return {
    load: ((origin: StationLoadOrigin, input: StationLoadInput | CarriedLoadInput, lease?: MutationLease) => executeLoad(origin, input, lease)) as StationLoad,
    source,
    loadPublication: async (peerMachineId: string, raw: unknown, capture?: CapturedStationSource | CapturedCarriedSource): Promise<StationLoadReceipt | CarriedLoadReceipt> => {
      if (!options.verifyPublication) throw new Error("Publication authority is unavailable.")
      const publication = options.verifyPublication(peerMachineId, raw)
      const { change, ...intended } = publication.input
      const receipt = await executeLoad({ kind: "station", stationId: publication.grant.stationId },
        { ...intended, requestId: `publication-${publication.key}`, ...(change === undefined ? {} : { change: { subject: change.subject, body: change.body } }) }, undefined, publication, capture)
      return { ...receipt, requestId: publication.input.requestId }
    },
    withPublicationAuthorityGate: async <T>(run: (grantIds: readonly string[]) => Promise<T>): Promise<T> => {
      assertOpen(); await start(); assertOpen()
      if (active) throw new StationLoadPendingError("Station loading is busy; publication recovery will retry.")
      const grantIds = Object.freeze(publicationGrantIds())
      const gated = (async () => { await guardRoot(); assertOpen(); return run(grantIds) })()
      active = gated.then(() => {}, () => {})
      try { return await gated } finally { active = undefined }
    },
    publicationAuthorityReferenceDigest: () => publicationHash(publicationGrantIds()),
    stop,
    restoreReservations: async () => { assertOpen(); await start(); for (const { journal } of entries.values()) { assertOpen(); await journal.restoreReservations() } },
  }
}
