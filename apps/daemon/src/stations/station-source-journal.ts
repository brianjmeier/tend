/** Durable captured-source staging and local canonical publication. */
import { decodePreRename, encodePreRename } from "../state/pre-rename-spelling"
import { constants } from "node:fs"
import { lstat, mkdir, open, opendir } from "node:fs/promises"
import { dirname, join } from "node:path"
import type { DaemonRuntime } from "../runtime/daemon-runtime"
import { syncOwnerDirectory, writeOwnerFile } from "../state/owner-file"
import { prepareCapturedStationSource } from "./station-source-build"
import { openStationSourceFilesystem, SourceTreeMoveError, type StationSourceDirectory, type OwnedSourceTree, type RecordedSourceTree, type SourceDirectoryIdentity } from "./station-source-filesystem"
import type { StationHost, SourcePublicationReservation } from "./station-hosting"
import { fingerprintStationDirectories } from "./station-discovery"
import type { StationDiscoveryWorker } from "./station-discovery-worker-protocol"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import type { CapturedStationSource } from "./station-source-snapshot"
import * as format from "./station-source-journal-format"

export type AdmittedSourceScope = { readonly scopeId: string }
type Prepared = Awaited<ReturnType<typeof prepareCapturedStationSource>>
type Pending = { readonly status: "pending"; readonly reason: "preparation" | "io" | "conflict" | "shutdown" | "activation"; readonly error?: unknown }
export type StagingResult = { readonly status: "staged"; readonly receipt: format.StagedReceipt } | Pending
export type CreationResult = { readonly status: "completed"; readonly receipt: format.CreatedReceipt } | Pending
export type ReplacementResult = { readonly status: "completed"; readonly receipt: format.ReplacedReceipt } | format.ReplacementRejection | Pending
type ReplacementProgress = Extract<format.Progress, { readonly phase: "replacement-intent" | "replacement-exchanged" | "replacement-completed" }>
const isReplacementProgress = (progress: format.Progress | undefined): progress is ReplacementProgress =>
  progress?.phase === "replacement-intent" || progress?.phase === "replacement-exchanged" || progress?.phase === "replacement-completed"
const liveRoots = new Set<string>()
const same = (a: unknown, b: unknown) => format.hash(a) === format.hash(b)
const evidence = ({ source: _, ...record }: RecordedSourceTree): format.TreeEvidence => record
const hydrate = (tree: format.TreeEvidence, capture: CapturedStationSource): RecordedSourceTree => Object.freeze({ ...tree, source: capture })
/** A self-owned 0700 directory that is not a symlink; returns its identity. */
const inspectPrivateDirectory = async (path: string, message: string): Promise<SourceDirectoryIdentity> => {
  const stat = await lstat(path, { bigint: true })
  if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== BigInt(process.getuid!()) || (stat.mode & 0o777n) !== 0o700n) throw new Error(message)
  return { device: stat.dev.toString(), inode: stat.ino.toString() }
}

const readJournalRecord = async (journalPath: string, name: string, limit: number): Promise<{ value: unknown; bytes: number }> => {
      const file = await open(join(journalPath, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
      try {
        const stat = await file.stat()
        if (!stat.isFile() || stat.uid !== process.getuid?.() || (stat.mode & 0o777) !== 0o600 || stat.size > limit) throw new Error("The source journal file is invalid or oversized.")
        const bytes = Buffer.alloc(stat.size)
        let offset = 0
        while (offset < bytes.length) { const result = await file.read(bytes, offset, bytes.length - offset, offset); if (!result.bytesRead) throw new Error("The source journal file changed."); offset += result.bytesRead }
        if ((await file.stat()).size !== bytes.length) throw new Error("The source journal file changed.")
        return { value: decodePreRename(bytes.toString("utf8")), bytes: bytes.length }
      } finally { await file.close() }
    }

export type StationSourceAdmissionSummary = {
  readonly admission: Omit<format.Admission, "capture">
  readonly encodedBytes: number
  readonly decodedBytes: number
  /** How far the request got: its last durable progress, or `admitted` when none was written. */
  readonly phase: format.Progress["phase"] | "admitted"
}

/** Read the existing journal inventory without retaining its source payloads. */
export const readStationSourceJournalAdmissions = async (directory: string): Promise<StationSourceAdmissionSummary[]> => {
  const path = format.canonicalPath(directory)
  const identity = await inspectPrivateDirectory(path, "The source journal root is not private.")
  const admissions = new Map<string, Omit<StationSourceAdmissionSummary, "phase">>(), progress: string[] = []
  const entries = await opendir(path)
  let count = 0
  for await (const entry of entries) {
    if (++count > 128 || !/^(admission|progress)-[0-9a-f]{64}\.json$/.test(entry.name)) throw new Error("The source journal inventory is unknown or exceeds capacity.")
    if (!entry.name.startsWith("admission-")) { progress.push(entry.name); continue }
    const data = await readJournalRecord(path, entry.name, format.journalLimits.admissionBytes)
    const { capture, ...admission } = format.admission(data.value)
    if (entry.name !== `admission-${format.requestKey(admission.authority, admission.requestId)}.json`) throw new Error("The source admission key changed.")
    admissions.set(entry.name.slice(10, -5), { admission, encodedBytes: data.bytes, decodedBytes: capture.manifest.files.reduce((sum, file) => sum + file.byteLength, 0) })
  }
  const phases = new Map<string, format.Progress["phase"]>()
  for (const name of progress) {
    const key = name.slice(9, -5), admitted = admissions.get(key)
    if (!admitted) throw new Error("The source journal progress has no admission.")
    phases.set(key, format.progress((await readJournalRecord(path, name, format.journalLimits.progressBytes)).value, admitted.admission).phase)
  }
  if (!same(identity, await inspectPrivateDirectory(path, "The source journal root changed."))) throw new Error("The source journal root changed.")
  return [...admissions].map(([key, summary]) => ({ ...summary, phase: phases.get(key) ?? "admitted" }))
}

export const openStationSourceJournal = async (options: {
  readonly runtime: DaemonRuntime
  readonly authority: format.ScopeAuthority
  readonly journalDirectory: string
  readonly stageDirectory: string
  readonly artifactGeneration?: string
  readonly prepare?: typeof prepareCapturedStationSource
  /** Who answers the journal's fingerprint and build jobs; absent, the disposable Bun child. */
  readonly discoveryWorker?: StationDiscoveryWorker
  readonly write?: typeof writeOwnerFile
  readonly syncDirectory?: typeof syncOwnerDirectory
  readonly hosting?: Pick<StationHost, "createSourcePublicationOwner" | "reserveSourcePublication" | "releaseSourcePublication" | "installPreparedCreate"> & Partial<Pick<StationHost, "installPreparedReplacement" | "reconcileReleasedSource">>
}) => {
  const authority = format.authority(options.authority), journalPath = format.canonicalPath(options.journalDirectory), stagePath = format.canonicalPath(options.stageDirectory)
  const artifactGeneration = options.artifactGeneration === undefined ? null : format.digest(options.artifactGeneration)
  const prepare = options.prepare ?? prepareCapturedStationSource, write = options.write ?? writeOwnerFile, syncDirectory = options.syncDirectory ?? syncOwnerDirectory
  const prepareCapture = (capture: CapturedStationSource) => prepare({ runtime: options.runtime, source: capture, stateDirectory: stagePath, worker: options.discoveryWorker })
  const discovery = { runtime: options.runtime, worker: options.discoveryWorker }
  const declaredFacts = (prepared: Prepared) => format.preparedFacts(prepared.config, prepared.view.status, artifactGeneration)
  /** A rebuilt generation must restate the recorded declaration; only its build provenance may differ. */
  const assertDeclaration = (prepared: Prepared, prior: format.PreparedFacts) => {
    if (!same({ ...declaredFacts(prepared), build: null }, { ...prior, build: null })) throw new Error("The rebuilt station declaration differs from its stored prepared facts.")
  }
  const filesystem = openStationSourceFilesystem()
  const startup = Promise.withResolvers<(() => Promise<void>) | undefined>()
  void startup.promise.catch(() => undefined)
  let stopped = false
  options.runtime.own(async () => { stopped = true; await (await startup.promise)?.() })
  const checkpoint = () => { if (stopped) throw new Error("The source journal startup was interrupted.") }
  const privateRoot = async (path: string) => {
    await mkdir(path, { mode: 0o700 }).catch(error => { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error })
    await syncDirectory(dirname(path))
    checkpoint()
    await inspectPrivateDirectory(path, "The source journal root is not private.")
    return filesystem.openRoot(path)
  }
  let releaseRoot: string | undefined
  try {
    checkpoint()
    const journalRoot = await privateRoot(journalPath), stageRoot = await privateRoot(stagePath)
    const journalIdentity = filesystem.identity(journalRoot), stageIdentity = filesystem.identity(stageRoot)
    const destination = filesystem.openRoot(authority.destinationRoot.directory)
    try { if (!same(filesystem.identity(destination), authority.destinationRoot.identity)) throw new Error("The admitted destination root identity changed.") } finally { destination.close() }
    const rootKey = format.hash(journalIdentity)
    if (liveRoots.has(rootKey)) throw new Error("The source journal already has a live owner.")
    liveRoots.add(rootKey); releaseRoot = rootKey
    const scope = Object.freeze({ scopeId: authority.scopeId }), scopes = new WeakSet([scope])
    /** Immutable admission metadata; the capture itself is only loaded while an operation needs it. */
    type Metadata = { readonly admission: Omit<format.Admission, "capture">; readonly bytes: number; readonly decodedBytes: number }
    type Entry = {
      readonly metadata: Metadata
      progress?: format.Progress
      prepared?: Prepared
      reservation?: SourcePublicationReservation
      accepted?: format.CreatedReceipt
      acceptedReplacement?: format.ReplacedReceipt
      /** A rejected host call may already have committed. Only restart clears this fence. */
      hostUncertain?: boolean
    }
    const publicationOwner = options.hosting?.createSourcePublicationOwner()
    const metadata = ({ capture, ...admission }: format.Admission, bytes: number): Metadata => ({ admission, bytes, decodedBytes: capture.manifest.files.reduce((n, file) => n + file.byteLength, 0) })
    const withinCapacity = (held: number, encoded: number, decoded: number) => held < format.journalLimits.records && encoded <= format.journalLimits.totalAdmissionBytes && decoded <= format.journalLimits.decodedBytes
    let entries = new Map<string, Entry>()
    let fenced = false, active: Promise<void> | undefined, closed: Promise<void> | undefined
    const keyFor = (requestId: string) => format.requestKey(authority, format.identifier(requestId))
    const guardRoot = async () => { if (!same(await inspectPrivateDirectory(journalPath, "The source journal root changed."), journalIdentity)) throw new Error("The source journal root changed.") }
    const read = (name: string, limit: number) => readJournalRecord(journalPath, name, limit)
    const load = async () => {
      await guardRoot()
      const names: string[] = []
      const directory = await opendir(journalPath)
      for await (const entry of directory) {
        if (names.length >= 128 || !/^(admission|progress)-[0-9a-f]{64}\.json$/.test(entry.name)) throw new Error("The source journal inventory is unknown or exceeds capacity; recovery is required.")
        names.push(entry.name)
      }
      const next = new Map<string, Entry>()
      let encoded = 0, decoded = 0
      for (const name of names.filter(name => name.startsWith("admission-"))) {
        const data = await read(name, format.journalLimits.admissionBytes), admitted = format.admission(data.value), key = keyFor(admitted.requestId)
        if (!same(admitted.authority, authority) || name !== `admission-${key}.json`) throw new Error("The source journal scope authority changed.")
        const record = metadata(admitted, data.bytes)
        encoded += record.bytes; decoded += record.decodedBytes
        if (!withinCapacity(next.size, encoded, decoded)) throw new Error("The source journal capacity is exceeded.")
        const previous = entries.get(key)
        if (previous && !same(previous.metadata, record)) throw new Error("The immutable source admission changed.")
        next.set(key, { ...previous, metadata: record, progress: undefined })
      }
      for (const name of names.filter(name => name.startsWith("progress-"))) {
        const entry = next.get(name.slice(9, -5))
        if (!entry) throw new Error("The source journal progress has no admission.")
        const data = await read(name, format.journalLimits.progressBytes)
        entry.progress = format.progress(data.value, entry.metadata.admission)
      }
      await guardRoot()
      if ([...entries.keys()].some(key => !next.has(key))) throw new Error("An admitted source request disappeared.")
      entries = next
    }
    const loadCapture = async (key: string, entry: Entry) => {
      await guardRoot()
      const data = await read(`admission-${key}.json`, format.journalLimits.admissionBytes)
      const admitted = format.admission(data.value)
      if (!same(metadata(admitted, data.bytes), entry.metadata)) throw new Error("The immutable source admission changed.")
      return admitted.capture
    }
    const persist = async (name: string, text: string, limit: number) => {
      if (Buffer.byteLength(text) > limit) throw new Error("The source journal record exceeds its encoded limit.")
      try { await guardRoot(); await write(join(journalPath, name), text, 0o600); await guardRoot() }
      catch (error) { fenced = true; throw error }
    }
    const save = async (key: string, entry: Entry, next: format.Progress): Promise<format.Progress> => {
      const checked = format.progress(next, entry.metadata.admission)
      await persist(`progress-${key}.json`, encodePreRename(checked), format.journalLimits.progressBytes)
      return entry.progress = checked
    }
    const presence = (name: string, expected?: RecordedSourceTree, parent: StationSourceDirectory = stageRoot): "absent" | "matching" | "other" => {
      let directory
      try { directory = filesystem.openDirectory(parent, name) }
      catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return "absent"; throw error }
      try {
        if (!expected) return "other"
        const found = filesystem.inspectTree(directory)
        return same(found.identity, expected.treeIdentity) && found.source.sourceDigest === expected.source.sourceDigest && same(found.directories, expected.directories) ? "matching" : "other"
      } finally { directory.close() }
    }
    /** Runs `attempt` while `tree` is in automatic custody, then releases custody under the record that describes
     * where the tree now is. The attempt's own rejection is rethrown as-is, even when it is `undefined`. */
    const custody = async <T>(tree: OwnedSourceTree, attempt: () => Promise<T> | T, recorded: (result: T) => RecordedSourceTree, recovered: (cause: unknown) => RecordedSourceTree): Promise<T> => {
      let outcome: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly cause: unknown }
      try { outcome = { ok: true, value: await attempt() } } catch (cause) { outcome = { ok: false, cause } }
      try { filesystem.releaseOwnedTree(tree, outcome.ok ? recorded(outcome.value) : recovered(outcome.cause)) }
      catch (release) { throw outcome.ok ? release : new AggregateError([outcome.cause, release], "Staging and durable custody release failed.") }
      if (!outcome.ok) throw outcome.cause
      return outcome.value
    }
    const execute = async (key: string, entry: Entry): Promise<StagingResult> => {
      const admitted = entry.metadata.admission
      const capture = await loadCapture(key, entry)
      let progress = entry.progress
      if (progress?.phase === "staged") return { status: "staged", receipt: progress.receipt }
      if (fenced) return { status: "pending", reason: "io" }
      if (closed || stopped) return { status: "pending", reason: "shutdown" }
      if (!progress) {
        let prepared: Prepared
        try { prepared = entry.prepared ??= await prepareCapture(capture) }
        catch (error) { return { status: "pending", reason: closed || stopped ? "shutdown" : "preparation", error } }
        if (closed || stopped) return { status: "pending", reason: "shutdown" }
        progress = await save(key, entry, { version: 1, requestKey: key, inputDigest: admitted.inputDigest, facts: declaredFacts(prepared), phase: "prepared" })
      }
      const base = { version: 1 as const, requestKey: key, inputDigest: admitted.inputDigest, facts: progress.facts }
      if (progress.phase === "prepared") progress = await save(key, entry, { ...base, phase: "create-intent", name: format.stageName("building", key), parentIdentity: stageIdentity })
      if (progress.phase === "create-intent") {
        if (!same(progress.parentIdentity, stageIdentity) || presence(progress.name) !== "absent") return { status: "pending", reason: "conflict", error: new Error("The intended stage has an unknown occupant; no recorded identity permits adoption.") }
        const tree = filesystem.createTree(stageRoot, progress.name, capture), record = filesystem.describeOwnedTree(tree)
        progress = await custody(tree, () => save(key, entry, { ...base, phase: "created", tree: evidence(record) }), () => record, () => record)
      }
      if (progress.phase === "created") progress = await save(key, entry, { ...base, phase: "move-intent", tree: progress.tree, destination: format.stageName("ready", key) })
      if (progress.phase === "move-intent") {
        const source = hydrate(progress.tree, capture), destination = Object.freeze({ ...source, name: progress.destination })
        if (!same(source.parentIdentity, stageIdentity)) return { status: "pending", reason: "conflict" }
        const from = presence(source.name, source), to = presence(destination.name, destination)
        let record: RecordedSourceTree
        if (from === "absent" && to === "matching") { filesystem.sync(stageRoot); record = destination }
        else if (from === "matching" && to === "absent") {
          const tree = filesystem.adoptTree(stageRoot, source)
          record = await custody(tree, () => filesystem.moveOwnedTree(tree, stageRoot, destination.name), moved => moved, cause => cause instanceof SourceTreeMoveError && cause.outcome === "moved" ? destination : source)
        } else return { status: "pending", reason: "conflict", error: new Error("The stage move cannot be recovered without ambiguous or competing entries.") }
        const receipt: format.StagedReceipt = { kind: "private-stage", requestId: admitted.requestId, sourceDigest: capture.sourceDigest, facts: base.facts, tree: evidence(record) }
        progress = await save(key, entry, { ...base, phase: "staged", receipt })
      }
      if (progress.phase !== "staged") throw new Error("The private stage did not reach a retained receipt.")
      return { status: "staged", receipt: progress.receipt }
    }
    const assertRunning = () => { if (closed || stopped) throw new Error("The source journal is closed.") }
    const reserve = async (key: string, entry: Entry) => {
      if (!options.hosting || !publicationOwner) throw new Error("Canonical creation requires its station host.")
      if (!entry.progress) throw new Error("The source has no prepared declaration.")
      if (!entry.reservation) entry.reservation = await options.hosting.reserveSourcePublication(publicationOwner, {
        directoryName: entry.metadata.admission.input.destinationName, stationId: entry.progress.facts.id,
        ...(entry.metadata.admission.input.operation.kind === "replace" ? { expectedStationId: entry.metadata.admission.input.operation.expectedStationId } : {}),
        requestKey: key, parentIdentity: authority.destinationRoot.identity,
      })
      return { owner: publicationOwner, handle: entry.reservation }
    }
    const release = async (entry: Entry) => {
      if (entry.reservation) {
        await options.hosting!.releaseSourcePublication(publicationOwner!, entry.reservation)
        entry.reservation = undefined
      }
      entry.prepared = undefined
      entry.accepted = undefined
      entry.acceptedReplacement = undefined
    }
    const restoreReservations = async () => {
      for (const [key, entry] of entries) {
        if (entry.progress?.phase === "canonical-move-intent" || entry.progress?.phase === "published" ||
            entry.progress?.phase === "replacement-intent" || entry.progress?.phase === "replacement-exchanged") {
          assertRunning()
          await reserve(key, entry)
        } else if (entry.progress?.phase === "completed" || entry.progress?.phase === "replacement-completed" || entry.progress?.phase === "replacement-rejected") await release(entry)
      }
    }
    const openDestination = () => {
      const parent = filesystem.openRoot(authority.destinationRoot.directory)
      try { if (!same(filesystem.identity(parent), authority.destinationRoot.identity)) throw new Error("The canonical destination root changed.") }
      catch (error) { parent.close(); throw error }
      return parent
    }
    /** Retains the accepted receipt durably, then drops the transient state that carried it. */
    const complete = async (key: string, entry: Entry, base: format.ProgressBase, receipt: format.CreatedReceipt): Promise<CreationResult> => {
      const completed = await save(key, entry, { ...base, phase: "completed", receipt })
      await release(entry)
      if (completed.phase !== "completed") throw new Error("The canonical receipt was not retained.")
      return { status: "completed", receipt: completed.receipt }
    }
    const executeCreate = async (key: string, entry: Entry): Promise<CreationResult> => {
      const admitted = entry.metadata.admission
      /** Where the staged tree belongs once it is canonical. */
      const canonical = (tree: RecordedSourceTree): RecordedSourceTree => ({ ...tree, parentIdentity: authority.destinationRoot.identity, name: admitted.input.destinationName })
      if (entry.progress?.phase === "completed") {
        await release(entry)
        return { status: "completed", receipt: entry.progress.receipt }
      }
      if (fenced) return { status: "pending", reason: "io" }
      if (entry.hostUncertain) return { status: "pending", reason: "activation", error: new Error("The host completion is uncertain; restart recovery is required.") }
      assertRunning()
      if (entry.progress?.phase !== "canonical-move-intent" && entry.progress?.phase !== "published") {
        const staged = await execute(key, entry)
        if (staged.status === "pending") return staged
      }
      let progress: format.Progress = entry.progress!
      const base: format.ProgressBase = { version: 1, requestKey: key, inputDigest: admitted.inputDigest, facts: progress.facts }
      if (entry.accepted) return complete(key, entry, base, entry.accepted)
      const capture = await loadCapture(key, entry)
      let prepared: Prepared
      try { prepared = entry.prepared ??= await prepareCapture(capture) }
      catch (error) { return { status: "pending", reason: closed || stopped ? "shutdown" : "preparation", error } }
      assertRunning()
      assertDeclaration(prepared, progress.facts)
      const reservation = await reserve(key, entry)
      assertRunning()
      if (progress.phase === "staged") progress = await save(key, entry, { ...base, phase: "canonical-move-intent", stage: progress.receipt.tree })
      if (!same(await inspectPrivateDirectory(stagePath, "The source stage root changed."), stageIdentity)) throw new Error("The source stage root changed.")
      assertRunning()
      let published: RecordedSourceTree | undefined
      let staged: RecordedSourceTree | undefined
      const destination = openDestination()
      try {
        if (progress.phase === "canonical-move-intent") {
          staged = hydrate(progress.stage, capture)
          if (!same(staged.parentIdentity, stageIdentity)) throw new Error("The recorded stage parent changed.")
          const expected = canonical(staged)
          const from = presence(staged.name, staged), to = presence(expected.name, expected, destination)
          if (from === "absent" && to === "matching") {
            filesystem.sync(stageRoot); filesystem.sync(destination)
            published = expected
            progress = await save(key, entry, { ...base, phase: "published", tree: evidence(published) })
          } else if (from !== "matching" || to !== "absent") throw new Error("The canonical move has ambiguous or competing entries.")
        } else if (progress.phase === "published") {
          published = hydrate(progress.tree, capture)
          if (presence(published.name, published, destination) !== "matching") throw new Error("The published canonical tree changed.")
        } else throw new Error("The source has no canonical publication intent.")
      } finally { destination.close() }
      const path = published ? join(authority.destinationRoot.directory, published.name) : join(stagePath, staged!.name)
      const [fingerprints] = await fingerprintStationDirectories([path], discovery)
      if (!fingerprints) throw new Error("The prepared generation has no ordinary fingerprint.")
      assertRunning()
      const publishSource = async () => {
        assertRunning()
        const parent = openDestination()
        let moved: RecordedSourceTree
        try {
          const original = staged!, expected = canonical(original)
          const tree = filesystem.adoptTree(stageRoot, original)
          moved = await custody(tree, () => filesystem.moveOwnedTree(tree, parent, expected.name), record => record,
            cause => cause instanceof SourceTreeMoveError && cause.outcome === "moved" ? expected : original)
        } finally { parent.close() }
        progress = await save(key, entry, { ...base, phase: "published", tree: evidence(moved) })
        return moved
      }
      // Even a rejected host call can have committed before its final pin/write work.
      // Retain this fence across reconcile; an absent answer never authorizes another activation.
      entry.hostUncertain = true
      const input = { directoryName: admitted.input.destinationName, source: capture, filesystem,
        expectedParentIdentity: authority.destinationRoot.identity, reservation,
        generation: { buildId: TEND_BUILD_ID, config: prepared.config, stationSource: Buffer.from(prepared.controllerSource, "base64"), view: prepared.view, fingerprints } }
      const activation = await options.hosting!.installPreparedCreate(published ? { ...input, publishedSource: published } : { ...input, publishSource })
      if (entry.progress?.phase !== "published") throw new Error("The host accepted a source without its publication record.")
      const accepted = entry.accepted = Object.freeze({ kind: "canonical-create", requestId: admitted.requestId, sourceDigest: capture.sourceDigest,
        facts: base.facts, tree: entry.progress.tree, activation: Object.freeze({ ...activation }) })
      entry.hostUncertain = false
      return complete(key, entry, base, accepted)
    }
    const inspectAt = (parent: StationSourceDirectory, name: string): RecordedSourceTree | undefined => {
      let directory: StationSourceDirectory
      try { directory = filesystem.openDirectory(parent, name) }
      catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined; throw error }
      try {
        const found = filesystem.inspectTree(directory)
        return { parentIdentity: filesystem.identity(parent), name, treeIdentity: found.identity, source: found.source, directories: found.directories }
      } finally { directory.close() }
    }
    const inspectReplacement = (progress: format.ReplacementEvidence, capture: CapturedStationSource, expectedDigest: string) => {
      if (!same(progress.stage.parentIdentity, stageIdentity)) throw new Error("The replacement stage root changed.")
      const parent = openDestination()
      try {
        const canonical = inspectAt(parent, progress.original.name), staged = inspectAt(stageRoot, progress.stage.name)
        const newCanonical = { ...progress.stage, parentIdentity: progress.original.parentIdentity, name: progress.original.name }
        const retired = { ...progress.original, parentIdentity: progress.stage.parentIdentity, name: progress.stage.name }
        const matches = (found: RecordedSourceTree | undefined, tree: format.TreeEvidence, sourceDigest: string): found is RecordedSourceTree =>
          found !== undefined && same(evidence(found), tree) && found.source.sourceDigest === sourceDigest
        if (matches(canonical, progress.original, expectedDigest) && matches(staged, progress.stage, capture.sourceDigest)) {
          return { layout: "unchanged" as const, canonical, staged, original: canonical }
        }
        if (matches(canonical, newCanonical, capture.sourceDigest) && matches(staged, retired, expectedDigest)) {
          return { layout: "exchanged" as const, canonical, staged, original: hydrate(progress.original, staged.source) }
        }
        throw new Error("The replacement trees have ambiguous or competing evidence.")
      } finally { parent.close() }
    }
    const completeReplacement = async (key: string, entry: Entry, progress: ReplacementProgress, receipt: format.ReplacedReceipt): Promise<ReplacementResult> => {
      const completed = await save(key, entry, { ...progress, phase: "replacement-completed", receipt })
      await release(entry)
      if (completed.phase !== "replacement-completed") throw new Error("The replacement receipt was not retained.")
      return { status: "completed", receipt: completed.receipt }
    }
    const acknowledgeExchange = async (key: string, entry: Entry, progress: ReplacementProgress, capture: CapturedStationSource, expectedDigest: string): Promise<ReplacementProgress> => {
      filesystem.sync(stageRoot)
      const parent = openDestination(); try { filesystem.sync(parent) } finally { parent.close() }
      if (inspectReplacement(progress, capture, expectedDigest).layout !== "exchanged") throw new Error("The replacement pair changed before acknowledgment.")
      return await save(key, entry, { ...progress, phase: "replacement-exchanged" }) as ReplacementProgress
    }
    const releaseRejectedReplacement = async (entry: Entry) => {
      await release(entry)
      await options.hosting?.reconcileReleasedSource?.(entry.metadata.admission.input.destinationName)
    }
    const rejectReplacement = async (key: string, entry: Entry, progress: format.Progress, reason: format.ReplacementRejectionReason): Promise<ReplacementResult> => {
      const base = { version: 1 as const, requestKey: key, inputDigest: entry.metadata.admission.inputDigest, facts: progress.facts,
        phase: "replacement-rejected" as const, reason }
      const next: format.Progress = progress.phase === "staged"
        ? { ...base, from: "staged", stage: progress.receipt.tree }
        : progress.phase === "replacement-intent"
          ? { ...base, from: "intent", stage: progress.stage, original: progress.original, generation: progress.generation }
          : (() => { throw new Error("The replacement cannot settle a rejection after publication.") })()
      await save(key, entry, next)
      entry.hostUncertain = false
      await releaseRejectedReplacement(entry)
      return { status: "rejected", reason }
    }
    const executeReplace = async (key: string, entry: Entry): Promise<ReplacementResult> => {
      const admitted = entry.metadata.admission
      if (admitted.input.operation.kind !== "replace" || !options.hosting?.installPreparedReplacement) throw new Error("The replacement request is not admitted.")
      if (entry.progress?.phase === "replacement-rejected") {
        await releaseRejectedReplacement(entry)
        return { status: "rejected", reason: entry.progress.reason }
      }
      if (entry.progress?.phase === "replacement-completed") {
        await release(entry)
        return { status: "completed", receipt: entry.progress.receipt }
      }
      if (fenced) return { status: "pending", reason: "io" }
      if (entry.hostUncertain) return { status: "pending", reason: "activation", error: new Error("The replacement host completion requires restart recovery.") }
      assertRunning()
      const recovering = isReplacementProgress(entry.progress)
      if (!recovering) {
        const staged = await execute(key, entry)
        if (staged.status === "pending") return staged
      }
      let progress: format.Progress = entry.progress!
      if (progress.facts.viewStatus === "failed") return { status: "pending", reason: "conflict", error: new Error("Replacement requires a passing generation.") }
      const capture = await loadCapture(key, entry)
      let prepared: Prepared
      try { prepared = entry.prepared ??= await prepareCapture(capture) }
      catch (error) { return { status: "pending", reason: closed || stopped ? "shutdown" : "preparation", error } }
      assertRunning()
      assertDeclaration(prepared, progress.facts)
      const inspectOriginal = () => {
        const parent = openDestination()
        try { return inspectAt(parent, admitted.input.destinationName) } finally { parent.close() }
      }
      if (progress.phase === "staged") {
        const original = inspectOriginal()
        if (!original || original.source.sourceDigest !== admitted.input.operation.expectedSourceDigest) return rejectReplacement(key, entry, progress, "expected-source")
      }
      const reservation = await reserve(key, entry)
      assertRunning()
      if (!same(await inspectPrivateDirectory(stagePath, "The source stage root changed."), stageIdentity)) throw new Error("The source stage root changed.")
      if (progress.phase === "staged") {
        const original = inspectOriginal()
        if (!original || original.source.sourceDigest !== admitted.input.operation.expectedSourceDigest) return rejectReplacement(key, entry, progress, "expected-source")
        const [fingerprints] = await fingerprintStationDirectories([join(stagePath, progress.receipt.tree.name)], discovery)
        if (!fingerprints) throw new Error("The replacement has no ordinary fingerprints.")
        progress = await save(key, entry, { version: 1, requestKey: key, inputDigest: admitted.inputDigest, facts: progress.facts,
          phase: "replacement-intent", stage: progress.receipt.tree, original: evidence(original), generation: { buildId: TEND_BUILD_ID, fingerprints } })
      }
      if (!isReplacementProgress(progress)) throw new Error("The replacement has no durable exchange intent.")
      if (progress.generation.buildId !== TEND_BUILD_ID) return { status: "pending", reason: "preparation", error: new Error("The replacement intent belongs to another build.") }
      let pair = inspectReplacement(progress, capture, admitted.input.operation.expectedSourceDigest)
      if (pair.layout === "exchanged" && progress.phase === "replacement-intent") {
        progress = await acknowledgeExchange(key, entry, progress, capture, admitted.input.operation.expectedSourceDigest)
      }
      if (progress.phase === "replacement-exchanged" && pair.layout !== "exchanged") throw new Error("An acknowledged exchange no longer holds its recorded pair.")
      if (entry.acceptedReplacement) {
        if (!same(entry.acceptedReplacement.tree, evidence(pair.canonical))) throw new Error("The accepted replacement no longer holds its canonical tree.")
        return completeReplacement(key, entry, progress, entry.acceptedReplacement)
      }
      const original = pair.original, staged = hydrate(progress.stage, capture)
      const publishSource = () => {
        const parent = openDestination()
        let left: OwnedSourceTree | undefined, right: OwnedSourceTree | undefined
        let result: ReturnType<typeof filesystem.exchangeOwnedTrees> | undefined
        let publicationFailed = false, publicationError: unknown
        try {
          left = filesystem.adoptTree(stageRoot, staged)
          right = filesystem.adoptTree(parent, original)
          result = filesystem.exchangeOwnedTrees(left, right)
          return result.left
        } catch (error) {
          publicationFailed = true; publicationError = error
          throw error
        } finally {
          const failures: unknown[] = []
          // The durable intent owns both possible locations, even if exchange
          // or acknowledgment fails. Shutdown must not remove either tree.
          if (left) try { filesystem.releaseOwnedTree(left, result?.left ?? staged) } catch (error) { failures.push(error) }
          if (right) try { filesystem.releaseOwnedTree(right, result?.right ?? original) } catch (error) { failures.push(error) }
          try { parent.close() } catch (error) { failures.push(error) }
          if (failures.length) throw new AggregateError(publicationFailed ? [publicationError, ...failures] : failures,
            "Replacement publication and custody release require recovery.", publicationFailed ? { cause: publicationError } : undefined)
        }
      }
      entry.hostUncertain = true
      let activation: format.CreatedReceipt["activation"] | undefined, hostError: unknown, failed = false
      try {
        const result = await options.hosting.installPreparedReplacement({ directoryName: admitted.input.destinationName,
          source: capture, filesystem, expectedParentIdentity: authority.destinationRoot.identity, reservation, requestKey: key,
          expectedStationId: admitted.input.operation.expectedStationId, expectedSource: original,
          preparedSource: staged, preparedDirectory: join(stagePath, staged.name), publishSource,
          ...(recovering ? { recovery: { layout: pair.layout } } : {}),
          ...(admitted.input.change === undefined ? {} : { change: { ...admitted.input.change, requestId: admitted.requestId } }),
          generation: { ...progress.generation, config: prepared.config, stationSource: Buffer.from(prepared.controllerSource, "base64"), view: prepared.view } })
        if ("status" in result) {
          if (inspectReplacement(progress, capture, admitted.input.operation.expectedSourceDigest).layout !== "unchanged") throw new Error("A refused replacement has uncertain publication evidence.")
          return await rejectReplacement(key, entry, progress, result.reason)
        }
        activation = result
      } catch (error) { failed = true; hostError = error }
      try {
        pair = inspectReplacement(progress, capture, admitted.input.operation.expectedSourceDigest)
        if (!failed) {
          entry.hostUncertain = false
          entry.acceptedReplacement = Object.freeze({ kind: "canonical-replace", requestId: admitted.requestId, sourceDigest: capture.sourceDigest,
            facts: progress.facts, tree: evidence(pair.canonical), activation: Object.freeze({ ...activation! }) })
        }
        if (pair.layout === "exchanged") progress = await acknowledgeExchange(key, entry, progress, capture, admitted.input.operation.expectedSourceDigest)
      } catch (error) {
        if (failed) throw new AggregateError([hostError, error], "Replacement hosting and exchange reconciliation require recovery.", { cause: hostError })
        throw error
      }
      if (failed) throw hostError
      return completeReplacement(key, entry, progress, entry.acceptedReplacement!)
    }
    /** At most one operation runs; a second admission is refused rather than queued. The slot clears
     * directly on settlement, ahead of the caller's own continuation, and retains no result. */
    const idle = () => { active = undefined }
    const serialize = <T>(run: () => Promise<T>): Promise<T> => {
      if (closed || stopped) return Promise.reject(new Error("The source journal is closed."))
      if (active) return Promise.reject(new Error("The source journal is busy; no additional capture was admitted."))
      const next = run()
      active = next.then(idle, idle)
      return next
    }
    const assertScope = (given: AdmittedSourceScope) => { if (!scopes.has(given)) throw new Error("The source scope is not admitted by this journal.") }
    /** Admits a request under this scope, or returns nothing while writes are fenced. */
    const admitRequest = async (given: AdmittedSourceScope, requestId: string, raw: format.NormalizedPublicationInput, source: CapturedStationSource) => {
      assertScope(given)
      const id = format.identifier(requestId), normalized = format.input(raw, authority), key = keyFor(id)
      let entry = entries.get(key)
      if (entry && !same(entry.metadata.admission.input, normalized)) throw new Error("The request ID was already admitted with different input.")
      if (fenced) return undefined
      if (!entry) {
        const admitted = format.admission({ version: 1, authority, requestId: id, input: normalized, inputDigest: format.hash(normalized), capture: source })
        const text = encodePreRename(admitted), record = metadata(admitted, Buffer.byteLength(text))
        let encoded = record.bytes, decoded = record.decodedBytes
        for (const held of entries.values()) { encoded += held.metadata.bytes; decoded += held.metadata.decodedBytes }
        if (!withinCapacity(entries.size, encoded, decoded)) throw new Error("The source journal capacity is exhausted; no receipts were evicted.")
        try { await persist(`admission-${key}.json`, text, format.journalLimits.admissionBytes) } catch { return undefined }
        entry = { metadata: record }
        entries.set(key, entry)
      }
      return { key, entry }
    }
    await load()
    await syncDirectory(journalPath)
    checkpoint()
    const close = (): Promise<void> => closed ??= (async () => { try { await active } finally { try { filesystem.close() } finally { entries.clear(); liveRoots.delete(rootKey) } } })()
    startup.resolve(close)
    return {
      scope,
      close,
      reconcile: () => serialize(async () => { await load(); await syncDirectory(journalPath); await restoreReservations(); fenced = false }),
      restoreReservations: () => serialize(async () => { await load(); await syncDirectory(journalPath); await restoreReservations() }),
      stage: (given: AdmittedSourceScope, requestId: string, raw: format.NormalizedPublicationInput, source: CapturedStationSource): Promise<StagingResult> => serialize(async () => {
        const admitted = await admitRequest(given, requestId, raw, source)
        if (!admitted) return { status: "pending", reason: "io" }
        try { return await execute(admitted.key, admitted.entry) } catch (error) { return { status: "pending", reason: fenced ? "io" : "conflict", error } }
      }),
      create: (given: AdmittedSourceScope, requestId: string, raw: format.NormalizedPublicationInput, source: CapturedStationSource): Promise<CreationResult> => serialize(async () => {
        if (!options.hosting) throw new Error("Canonical creation requires its station host.")
        if (raw.operation.kind !== "create") throw new Error("Only canonical creation is supported.")
        const admitted = await admitRequest(given, requestId, raw, source)
        if (!admitted) return { status: "pending", reason: "io" }
        try { return await executeCreate(admitted.key, admitted.entry) }
        catch (error) { return { status: "pending", reason: closed || stopped ? "shutdown" : fenced ? "io" : admitted.entry.hostUncertain ? "activation" : "conflict", error } }
      }),
      resumeCreate: (given: AdmittedSourceScope, requestId: string): Promise<CreationResult> => serialize(async () => {
        assertScope(given)
        const key = keyFor(requestId), entry = entries.get(key)
        if (!entry || entry.metadata.admission.input.operation.kind !== "create" || !options.hosting) throw new Error("The canonical request is not admitted.")
        try { return await executeCreate(key, entry) }
        catch (error) { return { status: "pending", reason: closed || stopped ? "shutdown" : fenced ? "io" : entry.hostUncertain ? "activation" : "conflict", error } }
      }),
      replace: (given: AdmittedSourceScope, requestId: string, raw: format.NormalizedPublicationInput, source: CapturedStationSource): Promise<ReplacementResult> => serialize(async () => {
        if (!options.hosting?.installPreparedReplacement || raw.operation.kind !== "replace") throw new Error("Canonical replacement requires its station host and replacement input.")
        const admitted = await admitRequest(given, requestId, raw, source)
        if (!admitted) return { status: "pending", reason: "io" }
        try { return await executeReplace(admitted.key, admitted.entry) }
        catch (error) { return { status: "pending", reason: closed || stopped ? "shutdown" : fenced ? "io" : admitted.entry.hostUncertain ? "activation" : "conflict", error } }
      }),
      resumeReplace: (given: AdmittedSourceScope, requestId: string): Promise<ReplacementResult> => serialize(async () => {
        assertScope(given)
        const key = keyFor(requestId), entry = entries.get(key)
        if (!entry || entry.metadata.admission.input.operation.kind !== "replace" || !options.hosting?.installPreparedReplacement) throw new Error("The replacement request is not admitted.")
        try { return await executeReplace(key, entry) }
        catch (error) { return { status: "pending", reason: closed || stopped ? "shutdown" : fenced ? "io" : entry.hostUncertain ? "activation" : "conflict", error } }
      }),
      rebuildForUse: (given: AdmittedSourceScope, requestId: string) => serialize(async () => {
        assertScope(given)
        if (fenced) throw new Error("The source journal requires reconciliation.")
        const key = keyFor(requestId), entry = entries.get(key)
        if (entry?.progress?.phase !== "staged") throw new Error("The source has no historical staged receipt.")
        const capture = await loadCapture(key, entry)
        const record = hydrate(entry.progress.receipt.tree, capture)
        if (presence(record.name, record) !== "matching") throw new Error("The retained stage changed.")
        const prepared = await prepareCapture(capture)
        if (closed || stopped) throw new Error("The source journal closed during preparation.")
        assertDeclaration(prepared, entry.progress.facts)
        return prepared
      }),
    }
  } catch (error) {
    try { filesystem.close() } catch (cleanup) { startup.reject(cleanup); throw new AggregateError([error, cleanup], "Journal admission and cleanup failed.") }
    finally { if (releaseRoot) liveRoots.delete(releaseRoot); startup.resolve(undefined) }
    throw error
  }
}
