/** The public load operation. Journal admissions are its only durable inventory. */
import { lstat, mkdir, readdir, realpath } from "node:fs/promises"
import { dirname, join } from "node:path"
import { isStationId } from "../../../../packages/protocol/src/wire-vocabulary"
import { StationHeldElsewhere } from "../../../../packages/protocol/src/station-refusals"
import { decodeTendToolInput, type StationChangeAuthor, type StationLoadInput, type StationLoadReceipt, type StationSourceInput, type StationSourceReceipt } from "../../../../packages/tend/src/index"
import { contextChangeAuthorOf, stampContextChange, type ContextChangeLog, type StampedContextChange } from "./context-change-log"
import type { DaemonRuntime } from "../runtime/daemon-runtime"
import type { MutationLease } from "../sessions/tend-handle"
import { syncOwnerDirectory } from "../state/owner-file"
import type { ContextHost } from "./context-hosting"
import { CapturedSourceBuildFailure, prepareCapturedContextSource } from "./context-source-build"
import type { ContextDiscoveryWorker } from "./context-discovery-worker-protocol"
import { openContextSourceFilesystem } from "./context-source-filesystem"
import type { CapturedContextSource } from "./context-source-snapshot"
import { openContextSourceJournal, readContextSourceJournalAdmissions, type ContextSourceAdmissionSummary, type CreationResult, type ReplacementResult } from "./context-source-journal"
import * as format from "./context-source-journal-format"
import { publicationHash, validatePublicationCapture, type PublicationRequest } from "../machines/remote-source-publication-protocol"

/** Who is loading: the user over the socket, or trusted context code — running
 *  for the session whose action called it when the host knows one. */
export type ContextLoadOrigin = { readonly kind: "user" } | { readonly kind: "context"; readonly contextId: string; readonly actor?: StationChangeAuthor }
const authorOf = (origin: ContextLoadOrigin): StationChangeAuthor =>
  origin.kind === "user" ? { kind: "user" } : contextChangeAuthorOf(origin.contextId, origin.actor)
/** A replacement refusal in the daemon's own sentence: a shipped station says
 *  what it is and what to do instead; every other reason names the load. */
const replacementRefusal = (
  reason: format.ReplacementRejectionReason,
  input: Pick<StationLoadInput, "requestId" | "destinationName">,
): string =>
  reason === "native"
    ? `${input.destinationName} is a shipped station: Tend updates it; customize it to change it.`
    : `Context load ${input.requestId} was refused: ${reason}.`
export class ContextLoadPendingError extends Error {}
export class ContextLoadRefusedError extends Error {
  constructor(message: string, readonly code: "conflict" | "unsupported" | "invalid-source" = "conflict") { super(message) }
}
class UnsupportedContextLoad extends ContextLoadRefusedError {
  constructor(message: string) { super(message, "unsupported") }
}
type Journal = Awaited<ReturnType<typeof openContextSourceJournal>>
type Entry = { summary: ContextSourceAdmissionSummary; journal: Journal; pendingCapture?: CapturedContextSource }
type Limits = { records: number; decodedBytes: number; totalAdmissionBytes: number }

export const createContextLoadService = (options: {
  runtime: DaemonRuntime
  stateDirectory: string
  contextsRoot: string
  hosting: Pick<ContextHost, "createSourcePublicationOwner" | "reserveSourcePublication" | "releaseSourcePublication" | "installPreparedCreate" | "installPreparedReplacement" | "preflightReplacement" | "inspectSource" | "reconcileReleasedSource">
  /** Fault and capacity seams; limits may only reduce the production bounds. */
  limits?: Partial<Limits>
  prepare?: typeof prepareCapturedContextSource
  /** Who answers the journals' fingerprint and build jobs; absent, the disposable Bun child. */
  discoveryWorker?: ContextDiscoveryWorker
  write?: Parameters<typeof openContextSourceJournal>[0]["write"]
  capture?: (directory: string) => Promise<CapturedContextSource>
  verifyPublication?: (peerMachineId: string, raw: unknown) => PublicationRequest
  /** Enabled only when hosting has the managed remote coordinator. */
  remoteExecution?: boolean
  /** The per-context change log hosting writes as a replacement activates; `contexts.history` reads it. */
  changes?: ContextChangeLog
}) => {
  let root: string
  const limits: Limits = { records: format.journalLimits.records, decodedBytes: format.journalLimits.decodedBytes, totalAdmissionBytes: format.journalLimits.totalAdmissionBytes }
  for (const key of Object.keys(limits) as (keyof Limits)[]) {
    const selected = options.limits?.[key]
    if (selected !== undefined) {
      if (!Number.isSafeInteger(selected) || selected < 1 || selected > limits[key]) throw new Error("The context load capacity is invalid.")
      limits[key] = selected
    }
  }
  const filesystem = openContextSourceFilesystem()
  const entries = new Map<string, Entry>(), folders = new Set<string>()
  let rootIdentity: { device: string; inode: string } | undefined
  let contextsRoot: string
  let destinationIdentity: { device: string; inode: string } | undefined
  let ready: Promise<void> | undefined, active: Promise<void> | undefined, closing: Promise<void> | undefined
  let stopped = false
  const assertOpen = () => { if (stopped) throw new ContextLoadPendingError("Context loading is shutting down; retry the same request ID.") }
  const privateIdentity = async (path: string) => {
    const stat = await lstat(path)
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== process.getuid?.() || (stat.mode & 0o777) !== 0o700) throw new Error("The context load inventory is not private.")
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
    if (rootIdentity && format.hash(current) !== format.hash(rootIdentity)) throw new Error("The context load inventory changed.")
  }
  const usage = () => {
    let encoded = 0, decoded = 0
    for (const { summary } of entries.values()) { encoded += summary.encodedBytes; decoded += summary.decodedBytes }
    return { encoded, decoded }
  }
  const assertCapacity = (additionalEncoded = 0, additionalDecoded = 0) => {
    const held = usage()
    if (folders.size > limits.records || held.encoded + additionalEncoded > limits.totalAdmissionBytes || held.decoded + additionalDecoded > limits.decodedBytes) throw new Error("The context load capacity is exhausted; no admissions were evicted.")
  }
  const requestDirectory = (id: string) => join(root, format.hash(id))
  const openJournal = (authority: format.ScopeAuthority, id: string) => openContextSourceJournal({
    runtime: options.runtime, authority, hosting: options.hosting,
    journalDirectory: join(requestDirectory(id), "journal"), stageDirectory: join(requestDirectory(id), "stages"), write: options.write, discoveryWorker: options.discoveryWorker,
    prepare: async input => {
      let prepared
      try { prepared = await (options.prepare ?? prepareCapturedContextSource)(input) }
      catch (error) {
        if (error instanceof CapturedSourceBuildFailure) throw new ContextLoadRefusedError(`The source does not build: ${error.message}`, "invalid-source")
        throw error
      }
      if (prepared.config.machine.transport !== "local" && !options.remoteExecution) throw new UnsupportedContextLoad("Remote context execution requires its managed hosting coordinator.")
      return prepared
    },
  })
  const validateAdmission = (summary: ContextSourceAdmissionSummary, folder: string) => {
    const { admission } = summary, authority = admission.authority
    if (format.hash(admission.requestId) !== folder || authority.scopeId !== folder ||
        (authority.publication === undefined && authority.sourceMachineId !== "local") ||
        authority.sourceRoot !== admission.input.source.directory || authority.destinationRoot.directory !== contextsRoot ||
        format.hash(authority.destinationRoot.identity) !== format.hash(destinationIdentity) ||
        format.hash(authority.allowedOperations) !== format.hash([admission.input.operation.kind]) ||
        (authority.originScope !== null && !isStationId(authority.originScope))) throw new Error("The context load admission authority is invalid.")
    if (authority.publication && (!options.verifyPublication || format.hash(options.verifyPublication(authority.sourceMachineId, authority.publication)) !== format.hash(authority.publication))) throw new Error("The context load publication authority is invalid.")
    if (entries.has(admission.requestId)) throw new Error("The context load request ID is ambiguous.")
  }
  const start = () => ready ??= (async () => {
    root = join(await realpath(options.stateDirectory), "context-loads")
    rootIdentity = await privateDirectory(root)
    await mkdir(options.contextsRoot, { recursive: true, mode: 0o700 })
    await syncOwnerDirectory(dirname(options.contextsRoot))
    contextsRoot = await realpath(options.contextsRoot)
    const destination = filesystem.openRoot(contextsRoot)
    try { destinationIdentity = filesystem.identity(destination) } finally { destination.close() }
    const names = await readdir(root)
    if (names.length > limits.records) throw new Error("The context load capacity is exceeded.")
    const restored: ContextSourceAdmissionSummary[] = []
    for (const name of names.sort()) {
      assertOpen()
      if (!/^[0-9a-f]{64}$/.test(name)) throw new Error("The context load inventory is unknown.")
      const path = join(root, name)
      await privateDirectory(path)
      folders.add(name)
      const children = await readdir(path)
      if (children.some(child => child !== "journal" && child !== "stages")) throw new Error("The context load request inventory is unknown.")
      const summaries = children.includes("journal") ? await readContextSourceJournalAdmissions(join(path, "journal")) : []
      if (summaries.length === 0) {
        for (const child of children) {
          await privateDirectory(join(path, child))
          if ((await readdir(join(path, child))).length !== 0) throw new Error("The context load request has no admission.")
        }
        continue
      }
      if (summaries.length !== 1) throw new Error("The context load request ID is ambiguous.")
      const summary = summaries[0]!
      validateAdmission(summary, name)
      restored.push(summary)
    }
    const totals = restored.reduce((sum, summary) => ({ encoded: sum.encoded + summary.encodedBytes, decoded: sum.decoded + summary.decodedBytes }), { encoded: 0, decoded: 0 })
    if (totals.encoded > limits.totalAdmissionBytes || totals.decoded > limits.decodedBytes) throw new Error("The context load capacity is exceeded.")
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
        if (failures.length) throw new AggregateError(failures, "Context load shutdown failed.")
      }
    })()
  }
  options.runtime.own(stop)
  const capture = options.capture ?? (async (path: string) => {
    const directory = filesystem.openRoot(path)
    try {
      const captured = filesystem.inspectTree(directory)
      const current = filesystem.openRoot(path)
      try { if (format.hash(filesystem.identity(current)) !== format.hash(captured.identity)) throw new Error("The context source directory changed during capture.") }
      finally { current.close() }
      return captured.source
    } finally { directory.close() }
  })
  const resultReceipt = async (result: CreationResult | ReplacementResult, input: StationLoadInput): Promise<StationLoadReceipt> => {
    if (result.status === "rejected") throw new ContextLoadRefusedError(`Context load ${input.requestId} was refused: ${result.reason}.`)
    if (result.status === "pending") {
      if (result.error instanceof ContextLoadRefusedError || result.error instanceof StationHeldElsewhere) throw result.error
      const detail = result.error instanceof Error ? result.error.message : result.reason
      throw new ContextLoadPendingError(`Context load ${input.requestId} is pending: ${detail}. Retry the same request ID.`)
    }
    const { receipt } = result, remote = receipt.facts.machine.transport === "ssh"
    if (remote && (!receipt.activation.machine || receipt.activation.machine === "local" || !receipt.activation.viewStatus)) throw new ContextLoadPendingError("The declared execution host receipt is missing; retry the same request ID.")
    const change = receipt.kind === "canonical-replace" && options.changes ? await options.changes.find(receipt.facts.id, input.requestId) : undefined
    return { requestId: receipt.requestId, contextId: receipt.facts.id, sourceDigest: receipt.sourceDigest,
      destinationName: receipt.tree.name, activation: { machine: remote ? receipt.activation.machine! : "local", fingerprint: receipt.activation.fingerprint,
        revision: receipt.activation.revision }, viewStatus: remote ? receipt.activation.viewStatus! : receipt.facts.viewStatus,
      ...(change === undefined ? {} : { change }) }
  }
  /** The words of a change, without its author: a replay of one request by
   *  another principal recovers the same admission, and the record keeps who
   *  first landed it. A replacement admitted before change messages existed
   *  recorded none, so any message replays it. */
  const messageOf = (change: StampedContextChange | undefined) => change === undefined ? null : { subject: change.subject, body: change.body }
  const sameMessage = (prior: StampedContextChange | undefined, next: StampedContextChange | undefined) => prior === undefined || format.hash(messageOf(prior)) === format.hash(messageOf(next))
  /** The message a replacement carries into its admission: the caller's
   *  subject and body, the author the daemon knows. A publication arrives
   *  already stamped by the daemon that saw its caller. */
  const stampedChange = (origin: ContextLoadOrigin, input: StationLoadInput, publication?: PublicationRequest): StampedContextChange | undefined => {
    if (publication !== undefined) return publication.input.change
    if (input.change === undefined) return undefined
    return stampContextChange(input.change, authorOf(origin))
  }
  const executeLoad = async (origin: ContextLoadOrigin, raw: StationLoadInput, lease?: MutationLease, publication?: PublicationRequest, suppliedCapture?: CapturedContextSource): Promise<StationLoadReceipt> => {
    if (origin.kind !== "user" && origin.kind !== "context") throw new Error("Only the user and trusted context code can load contexts.")
    if (origin.kind === "context" && (!isStationId(origin.contextId) || (!lease && !publication))) throw new Error("A trusted context load needs its live activation.")
    lease?.assertLive()
    const input = decodeTendToolInput("stations.load", raw) as StationLoadInput
    if (input.source.machine !== "local" && !publication) throw new UnsupportedContextLoad("Remote source loading requires its authenticated source daemon.")
    if (input.operation.kind === "create" && Object.keys(input.operation).length !== 1) throw new Error("Context creation takes no replacement expectations.")
    if (input.operation.kind === "replace" && (!Object.hasOwn(input.operation, "expectedContextId") || !Object.hasOwn(input.operation, "expectedSourceDigest"))) {
      throw new Error("Context replacement requires expectedContextId and expectedSourceDigest.")
    }
    const operation = input.operation.kind === "create" ? input.operation : {
      kind: "replace" as const, expectedContextId: format.identifier(input.operation.expectedContextId), expectedSourceDigest: format.digest(input.operation.expectedSourceDigest),
    }
    const change = stampedChange(origin, input, publication)
    format.identifier(input.requestId); format.canonicalPath(input.source.directory)
    if (input.destinationName.toLowerCase().endsWith(".bak")) throw new Error("The context destination name is invalid.")
    assertOpen()
    await start()
    assertOpen()
    if (active) throw new ContextLoadPendingError("Context loading is busy; retry the same request ID.")
    const run = (async () => {
      await guardRoot()
      let entry = entries.get(input.requestId)
      if (entry) {
        const prior = entry.summary.admission
        if (format.hash(prior.authority.publication ?? null) !== format.hash(publication ?? null)) throw new Error("The context load request ID was already admitted with different input.")
        if (!publication && format.hash(prior.input.source.expectedManifest ?? null) !== format.hash(input.source.expectedManifest ?? null)) throw new Error("The context load request ID was already admitted with different input.")
        if (origin.kind === "context" && prior.authority.originScope !== origin.contextId) throw new Error("The context load request belongs to another context or the user.")
        if (prior.input.source.machineId !== input.source.machine || prior.input.source.directory !== input.source.directory || prior.input.destinationName !== input.destinationName || format.hash(prior.input.operation) !== format.hash(operation) ||
            !sameMessage(prior.input.change, change)) throw new Error("The context load request ID was already admitted with different input.")
        try { await entry.journal.reconcile() }
        catch (error) { throw new ContextLoadPendingError(`Context load recovery is pending: ${error instanceof Error ? error.message : String(error)}`) }
      } else {
        const folder = format.hash(input.requestId)
        if (!folders.has(folder) && folders.size >= limits.records) throw new Error("The context load capacity is exhausted; no admissions were evicted.")
        assertCapacity()
        if (operation.kind === "replace") {
          const preflight = await options.hosting.preflightReplacement({ directoryName: input.destinationName,
            expectedContextId: operation.expectedContextId, expectedSourceDigest: operation.expectedSourceDigest,
            expectedParentIdentity: destinationIdentity!, filesystem })
          if (preflight.status === "rejected") throw new ContextLoadRefusedError(replacementRefusal(preflight.reason, input))
          assertOpen(); lease?.assertLive()
        }
        const source = publication
          ? validatePublicationCapture(publication, suppliedCapture ?? (() => { throw new ContextLoadPendingError("The publication capture is needed before admission; retry the same request ID.") })())
          : await capture(input.source.directory)
        assertOpen(); lease?.assertLive()
        const authority = format.authority({ scopeId: folder, originScope: origin.kind === "user" ? null : origin.contextId,
          sourceMachineId: input.source.machine, sourceRoot: input.source.directory, destinationRoot: { directory: contextsRoot, identity: destinationIdentity }, allowedOperations: [operation.kind], ...(publication === undefined ? {} : { publication }) })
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
          catch (cleanup) { throw new AggregateError([error, cleanup], "Context load admission and journal cleanup failed.", { cause: error }) }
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
          const held = await readContextSourceJournalAdmissions(join(requestDirectory(input.requestId), "journal"))
          if (held.length === 1 && format.hash(held[0]!.admission) === format.hash(entry.summary.admission)) entry.pendingCapture = undefined
        }
      } catch (error) {
        throw new ContextLoadPendingError(`Context load durability is pending: ${error instanceof Error ? error.message : String(error)}`)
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
  /** The read a replacement starts from: the owner's digest and manifest of
   *  one running context's source. Not journaled — it changes nothing. */
  const source = async (raw: unknown): Promise<StationSourceReceipt> => {
    const input = decodeTendToolInput("stations.source", raw) as StationSourceInput
    assertOpen()
    const inspection = await options.hosting.inspectSource({ contextId: input.contextId })
    if (inspection.status === "unavailable") throw new Error(`The source of context "${input.contextId}" cannot be read: ${inspection.reason}.`)
    const [latestChange] = options.changes ? await options.changes.history(input.contextId, 1) : []
    return { contextId: input.contextId, destinationName: inspection.directoryName,
      sourceDigest: inspection.source.sourceDigest, manifest: inspection.source.manifest,
      ...(input.files === true ? { files: inspection.source.files } : {}),
      ...(latestChange === undefined ? {} : { latestChange }) }
  }
  return {
    load: (origin: ContextLoadOrigin, input: StationLoadInput, lease?: MutationLease) => executeLoad(origin, input, lease),
    source,
    loadPublication: async (peerMachineId: string, raw: unknown, capture?: CapturedContextSource): Promise<StationLoadReceipt> => {
      if (!options.verifyPublication) throw new Error("Publication authority is unavailable.")
      const publication = options.verifyPublication(peerMachineId, raw)
      const { change, ...intended } = publication.input
      const receipt = await executeLoad({ kind: "context", contextId: publication.grant.contextId },
        { ...intended, requestId: `publication-${publication.key}`, ...(change === undefined ? {} : { change: { subject: change.subject, body: change.body } }) }, undefined, publication, capture)
      return { ...receipt, requestId: publication.input.requestId }
    },
    withPublicationAuthorityGate: async <T>(run: (grantIds: readonly string[]) => Promise<T>): Promise<T> => {
      assertOpen(); await start(); assertOpen()
      if (active) throw new ContextLoadPendingError("Context loading is busy; publication recovery will retry.")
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
