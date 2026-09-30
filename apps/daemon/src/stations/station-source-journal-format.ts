import { toPreRenameSpelling } from "../state/pre-rename-spelling"
import { createHash } from "node:crypto"
import { isAbsolute, normalize, relative } from "node:path"
import type { StationConfig } from "../../../../packages/tend/src/index"
import { decodeStampedStationChange, type StampedStationChange } from "./station-change-log"
import { isStationId, isVersionFingerprint } from "../../../../packages/protocol/src/wire-vocabulary"
import { decodeCapturedStationSource, decodeStationSourceManifest, type CapturedStationSource, type StationSourceManifest } from "./station-source-snapshot"
import type { RecordedSourceTree, SourceDirectoryIdentity } from "./station-source-filesystem"
import { decodePublicationRequest, validatePublicationCapture, type PublicationRequest } from "../machines/remote-source-publication-protocol"

export const journalLimits = { records: 64, decodedBytes: 256 * 1024 * 1024, admissionBytes: 96 * 1024 * 1024, totalAdmissionBytes: 384 * 1024 * 1024, progressBytes: 1024 * 1024 } as const
export type ScopeAuthority = {
  readonly scopeId: string
  readonly originScope: string | null
  readonly sourceMachineId: string
  readonly sourceRoot: string
  readonly destinationRoot: { readonly directory: string; readonly identity: SourceDirectoryIdentity }
  readonly allowedOperations: readonly ("create" | "replace")[]
  readonly publication?: PublicationRequest
}
export type NormalizedPublicationInput = {
  readonly source: { readonly machineId: string; readonly directory: string; readonly expectedManifest?: StationSourceManifest }
  readonly destinationName: string
  readonly sourceDigest: string
  readonly operation: { readonly kind: "create" } | { readonly kind: "replace"; readonly expectedStationId: string; readonly expectedSourceDigest: string }
  /** The commit message a replacement carries, its author stamped by the daemon that saw the caller. */
  readonly change?: StampedStationChange
}
export type PreparedFacts = {
  readonly id: string
  readonly title: string
  readonly machine: { readonly transport: "local" | "ssh"; readonly host: string | null; readonly terminalId: string; readonly agentId: string | null }
  readonly viewStatus: "absent" | "built" | "failed"
  readonly build: { readonly bunVersion: string; readonly artifactGeneration: string | null }
}
export type Admission = { readonly version: 1; readonly authority: ScopeAuthority; readonly requestId: string; readonly input: NormalizedPublicationInput; readonly inputDigest: string; readonly capture: CapturedStationSource }
/** The durable description of a recorded tree: everything but the source payload. */
export type TreeEvidence = Omit<RecordedSourceTree, "source">
export type StagedReceipt = { readonly kind: "private-stage"; readonly requestId: string; readonly sourceDigest: string; readonly facts: PreparedFacts; readonly tree: TreeEvidence }
export type CreatedReceipt = { readonly kind: "canonical-create"; readonly requestId: string; readonly sourceDigest: string; readonly facts: PreparedFacts; readonly tree: TreeEvidence; readonly activation: { readonly fingerprint: string; readonly revision: number; readonly machine?: string; readonly viewStatus?: "absent" | "built" | "failed" } }
export type ReplacedReceipt = Omit<CreatedReceipt, "kind"> & { readonly kind: "canonical-replace" }
export type ReplacementEvidence = {
  readonly stage: TreeEvidence
  readonly original: TreeEvidence
  readonly generation: { readonly buildId: string; readonly fingerprints: { readonly whole: string; readonly activation: string } }
}
export type ReplacementRejectionReason = "expected-station" | "expected-source" | "ownership" | "native"
export type ReplacementRejection = { readonly status: "rejected"; readonly reason: ReplacementRejectionReason }
export type RejectionEvidence = { readonly stage: TreeEvidence } & (
  | { readonly from: "staged" }
  | ({ readonly from: "intent" } & Omit<ReplacementEvidence, "stage">)
)
export type ProgressBase = { readonly version: 1; readonly requestKey: string; readonly inputDigest: string; readonly facts: PreparedFacts }
export type Progress = ProgressBase & (
  | { readonly phase: "prepared" }
  | { readonly phase: "create-intent"; readonly name: string; readonly parentIdentity: SourceDirectoryIdentity }
  | { readonly phase: "created"; readonly tree: TreeEvidence }
  | { readonly phase: "move-intent"; readonly tree: TreeEvidence; readonly destination: string }
  | { readonly phase: "staged"; readonly receipt: StagedReceipt }
  | { readonly phase: "canonical-move-intent"; readonly stage: TreeEvidence }
  | { readonly phase: "published"; readonly tree: TreeEvidence }
  | { readonly phase: "completed"; readonly receipt: CreatedReceipt }
  | (RejectionEvidence & { readonly phase: "replacement-rejected"; readonly reason: ReplacementRejectionReason })
  | (ReplacementEvidence & { readonly phase: "replacement-intent" | "replacement-exchanged" })
  | (ReplacementEvidence & { readonly phase: "replacement-completed"; readonly receipt: ReplacedReceipt })
)
const invalid = (): never => { throw new Error("The source journal record is invalid.") }
const object = (v: unknown): Record<string, unknown> => { if (!v || typeof v !== "object" || Array.isArray(v)) return invalid(); return v as Record<string, unknown> }
const string = (v: unknown, maximum = 4096): string => { if (typeof v !== "string" || !v || Buffer.byteLength(v) > maximum || /[\0\r\n]/.test(v)) return invalid(); return v }
const decimal = (v: unknown): string => { const s = string(v, 20); if (!/^(0|[1-9][0-9]*)$/.test(s)) return invalid(); return s }
const adapterId = (v: unknown): string => { if (typeof v !== "string" || !v || Buffer.byteLength(v) > journalLimits.progressBytes) return invalid(); return v }
export const digest = (v: unknown): string => { const s = string(v, 64); if (!/^[0-9a-f]{64}$/.test(s)) return invalid(); return s }
export const identifier = (v: unknown): string => { const s = string(v, 128); if (!/^[A-Za-z0-9_-]+$/.test(s)) return invalid(); return s }
export const canonicalPath = (v: unknown): string => { const s = string(v); if (!isAbsolute(s) || normalize(s) !== s) return invalid(); return s }
export const filename = (v: unknown): string => { const s = string(v, 255); if (!/^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(s) || s.toLowerCase().endsWith(".bak")) return invalid(); return s }
const identity = (v: unknown): SourceDirectoryIdentity => { const o = object(v); return Object.freeze({ device: decimal(o.device), inode: decimal(o.inode) }) }
const sameIdentity = (a: SourceDirectoryIdentity, b: SourceDirectoryIdentity) => a.device === b.device && a.inode === b.inode
export const hash = (v: unknown): string => createHash("sha256").update(JSON.stringify(toPreRenameSpelling(v))).digest("hex")
/** The durable key binding a request to its scope authority, and the stage names derived from it. The
 * journal writes these; `progress` verifies them, so both sides must share one derivation. */
export const requestKey = (authority: ScopeAuthority, requestId: string): string => hash({ authority, requestId })
export const stageName = (phase: "building" | "ready", key: string): string => `${phase}-${key}`
export const authority = (v: unknown): ScopeAuthority => {
  const o = object(v), destination = object(o.destinationRoot)
  if (!Array.isArray(o.allowedOperations) || !o.allowedOperations.length || o.allowedOperations.length > 2 || o.allowedOperations.some(v => v !== "create" && v !== "replace")) return invalid()
  const publication = o.publication === undefined ? undefined : decodePublicationRequest(o.publication)
  if (publication && (o.originScope !== publication.grant.stationId || o.sourceMachineId !== publication.input.source.machine ||
      o.sourceRoot !== publication.input.source.directory || hash(o.allowedOperations) !== hash([publication.input.operation.kind]))) return invalid()
  return Object.freeze({ scopeId: identifier(o.scopeId), originScope: o.originScope === null ? null : identifier(o.originScope), sourceMachineId: string(o.sourceMachineId, 512), sourceRoot: canonicalPath(o.sourceRoot), destinationRoot: Object.freeze({ directory: canonicalPath(destination.directory), identity: identity(destination.identity) }), allowedOperations: Object.freeze([...new Set(o.allowedOperations)].sort()) as ScopeAuthority["allowedOperations"], ...(publication === undefined ? {} : { publication }) })
}
export const input = (v: unknown, scope: ScopeAuthority): NormalizedPublicationInput => {
  const o = object(v), source = object(o.source), operation = object(o.operation), directory = canonicalPath(source.directory)
  const rel = relative(scope.sourceRoot, directory)
  if (source.machineId !== scope.sourceMachineId || rel === ".." || rel.startsWith("../") || isAbsolute(rel) || !scope.allowedOperations.includes(operation.kind as "create" | "replace")) return invalid()
  const selected = operation.kind === "create" ? { kind: "create" as const } : operation.kind === "replace" ? { kind: "replace" as const, expectedStationId: identifier(operation.expectedStationId), expectedSourceDigest: digest(operation.expectedSourceDigest) } : invalid()
  /* A replacement admitted before change messages existed carries none; the SDK decoder demands one of new input. */
  if (selected.kind === "create" && o.change !== undefined) return invalid()
  return Object.freeze({ source: Object.freeze({ machineId: scope.sourceMachineId, directory,
    ...(source.expectedManifest === undefined ? {} : { expectedManifest: decodeStationSourceManifest(source.expectedManifest) }) }), destinationName: filename(o.destinationName), sourceDigest: digest(o.sourceDigest), operation: Object.freeze(selected),
    ...(o.change === undefined ? {} : { change: decodeStampedStationChange(o.change) }) })
}
export const admission = (v: unknown): Admission => {
  const o = object(v); if (o.version !== 1) return invalid()
  const scope = authority(o.authority), normalized = input(o.input, scope), inputDigest = hash(normalized), capture = decodeCapturedStationSource(o.capture)
  if (capture.sourceDigest !== normalized.sourceDigest || o.inputDigest !== inputDigest) return invalid()
  if (normalized.source.expectedManifest && hash(normalized.source.expectedManifest) !== hash(capture.manifest)) throw new Error("The captured source does not match the intended manifest.")
  if (scope.publication) {
    const request = scope.publication
    if (o.requestId !== `publication-${request.key}` || normalized.source.directory !== request.input.source.directory ||
        normalized.destinationName !== request.input.destinationName || hash(normalized.operation) !== hash(request.input.operation) ||
        hash(normalized.change === undefined ? null : normalized.change) !== hash(request.input.change === undefined ? null : request.input.change)) return invalid()
    validatePublicationCapture(request, capture)
  }
  return Object.freeze({ version: 1, authority: scope, requestId: identifier(o.requestId), input: normalized, inputDigest, capture })
}
export const preparedFacts = (config: StationConfig, viewStatus: PreparedFacts["viewStatus"], artifactGeneration: string | null): PreparedFacts => facts({ id: config.id, title: config.title, machine: { transport: config.machine.transport, host: config.machine.transport === "ssh" ? config.machine.host : null, terminalId: config.machine.terminal.id, agentId: config.machine.agent?.id ?? null }, viewStatus, build: { bunVersion: Bun.version, artifactGeneration } })
const facts = (v: unknown): PreparedFacts => {
  const o = object(v), machine = object(o.machine), build = object(o.build)
  if ((machine.transport !== "local" && machine.transport !== "ssh") || !["absent", "built", "failed"].includes(o.viewStatus as string)) return invalid()
  if (machine.transport === "local" && machine.host !== null) return invalid()
  if (typeof o.title !== "string" || !o.title.trim() || o.title !== o.title.trim() || o.title.length > 80 || /[\r\n]/.test(o.title)) return invalid()
  if (!isStationId(o.id)) return invalid()
  if (machine.transport === "ssh" && (typeof machine.host !== "string" || !machine.host.trim())) return invalid()
  return Object.freeze({ id: o.id, title: o.title, machine: Object.freeze({ transport: machine.transport, host: machine.transport === "ssh" ? adapterId(machine.host) : null, terminalId: adapterId(machine.terminalId), agentId: machine.agentId === null ? null : adapterId(machine.agentId) }), viewStatus: o.viewStatus as PreparedFacts["viewStatus"], build: Object.freeze({ bunVersion: string(build.bunVersion, 64), artifactGeneration: build.artifactGeneration === null ? null : digest(build.artifactGeneration) }) })
}
const tree = (v: unknown): TreeEvidence => {
  const o = object(v)
  if (!Array.isArray(o.directories) || o.directories.length > 4096) return invalid()
  let bytes = 0
  const directories = o.directories.map(v => { const s = string(v); bytes += Buffer.byteLength(s); if (bytes > 256 * 1024 || s.split("/").length > 32) return invalid(); s.split("/").forEach(filename); return s }).sort()
  if (new Set(directories).size !== directories.length) return invalid()
  return Object.freeze({ parentIdentity: identity(o.parentIdentity), name: filename(o.name), treeIdentity: identity(o.treeIdentity), directories: Object.freeze(directories) })
}
export const progress = (v: unknown, admitted: Omit<Admission, "capture">): Progress => {
  const key = requestKey(admitted.authority, admitted.requestId), building = stageName("building", key), ready = stageName("ready", key)
  const o = object(v); if (o.version !== 1 || o.inputDigest !== admitted.inputDigest || o.requestKey !== key) return invalid()
  const base: ProgressBase = { version: 1, requestKey: key, inputDigest: admitted.inputDigest, facts: facts(o.facts) }
  const activationReceipt = (raw: unknown): CreatedReceipt["activation"] => {
    const activation = object(raw), remote = base.facts.machine.transport === "ssh"
    if (!isVersionFingerprint(activation.fingerprint) || !Number.isSafeInteger(activation.revision) || (activation.revision as number) < 1) return invalid()
    if (remote && (activation.machine === "local" || typeof activation.machine !== "string" || !["absent", "built", "failed"].includes(activation.viewStatus as string))) return invalid()
    return Object.freeze({ fingerprint: activation.fingerprint, revision: activation.revision as number,
      ...(remote ? { machine: string(activation.machine, 512), viewStatus: activation.viewStatus as PreparedFacts["viewStatus"] } : {}) })
  }
  /** Every receipt restates the admission and the prepared facts; the phase-specific evidence follows. */
  const receipt = <K extends string>(v: unknown, kind: K) => {
    const r = object(v)
    if (r.kind !== kind || r.requestId !== admitted.requestId || r.sourceDigest !== admitted.input.sourceDigest || hash(facts(r.facts)) !== hash(base.facts)) return invalid()
    return { raw: r, header: { kind, requestId: admitted.requestId, sourceDigest: admitted.input.sourceDigest, facts: base.facts } }
  }
  if (o.phase === "prepared") return Object.freeze({ ...base, phase: "prepared" })
  if (o.phase === "create-intent") { if (o.name !== building) return invalid(); return Object.freeze({ ...base, phase: "create-intent", name: building, parentIdentity: identity(o.parentIdentity) }) }
  if (o.phase === "created" || o.phase === "move-intent") {
    const source = tree(o.tree); if (source.name !== building) return invalid()
    if (o.phase === "created") return Object.freeze({ ...base, phase: "created", tree: source })
    if (o.destination !== ready) return invalid()
    return Object.freeze({ ...base, phase: "move-intent", tree: source, destination: ready })
  }
  if (o.phase === "staged") {
    const { raw, header } = receipt(o.receipt, "private-stage"), receiptTree = tree(raw.tree)
    if (receiptTree.name !== ready) return invalid()
    return Object.freeze({ ...base, phase: "staged", receipt: Object.freeze({ ...header, tree: receiptTree }) })
  }
  if (o.phase === "replacement-rejected") {
    if (admitted.input.operation.kind !== "replace" ||
        !["expected-station", "expected-source", "ownership", "native"].includes(o.reason as string)) return invalid()
    const stage = tree(o.stage)
    if (stage.name !== ready) return invalid()
    const rejection = { ...base, phase: "replacement-rejected" as const, reason: o.reason as ReplacementRejectionReason, stage }
    if (o.from === "staged") {
      if (o.original !== undefined || o.generation !== undefined) return invalid()
      return Object.freeze({ ...rejection, from: "staged" })
    }
    if (o.from !== "intent") return invalid()
    const intent = progress({ ...o, phase: "replacement-intent" }, admitted)
    if (intent.phase !== "replacement-intent") return invalid()
    return Object.freeze({ ...rejection, from: "intent", original: intent.original, generation: intent.generation })
  }
  if (admitted.input.operation.kind === "replace") {
    const original = tree(o.original), stage = tree(o.stage), generation = object(o.generation), fingerprints = object(generation.fingerprints)
    if (original.name !== admitted.input.destinationName || !sameIdentity(original.parentIdentity, admitted.authority.destinationRoot.identity) ||
        stage.name !== ready || sameIdentity(original.treeIdentity, stage.treeIdentity) ||
        !isVersionFingerprint(fingerprints.whole) || !isVersionFingerprint(fingerprints.activation)) return invalid()
    const replacement: ReplacementEvidence = { original, stage, generation: Object.freeze({ buildId: string(generation.buildId, 512),
      fingerprints: Object.freeze({ whole: fingerprints.whole, activation: fingerprints.activation }) }) }
    if (o.phase === "replacement-intent" || o.phase === "replacement-exchanged") return Object.freeze({ ...base, ...replacement, phase: o.phase })
    if (o.phase === "replacement-completed") {
      const { raw, header } = receipt(o.receipt, "canonical-replace"), activation = object(raw.activation), canonical = tree(raw.tree)
      if (canonical.name !== original.name || !sameIdentity(canonical.parentIdentity, original.parentIdentity) ||
          (hash(canonical) !== hash({ ...stage, parentIdentity: original.parentIdentity, name: original.name }) &&
           !(admitted.input.sourceDigest === admitted.input.operation.expectedSourceDigest && hash(canonical) === hash(original))) ||
          activation.fingerprint !== replacement.generation.fingerprints.whole || !Number.isSafeInteger(activation.revision) || (activation.revision as number) < 1) return invalid()
      return Object.freeze({ ...base, ...replacement, phase: "replacement-completed", receipt: Object.freeze({ ...header, tree: canonical,
        activation: activationReceipt(activation) }) })
    }
    return invalid()
  }
  if (admitted.input.operation.kind !== "create") return invalid()
  if (o.phase === "canonical-move-intent") {
    const stage = tree(o.stage)
    if (stage.name !== ready) return invalid()
    return Object.freeze({ ...base, phase: "canonical-move-intent", stage })
  }
  const canonicalTree = (v: unknown) => {
    const result = tree(v)
    if (result.name !== admitted.input.destinationName || hash(result.parentIdentity) !== hash(admitted.authority.destinationRoot.identity)) return invalid()
    return result
  }
  if (o.phase === "published") return Object.freeze({ ...base, phase: "published", tree: canonicalTree(o.tree) })
  if (o.phase === "completed") {
    const { raw, header } = receipt(o.receipt, "canonical-create"), activation = object(raw.activation)
    if (!isVersionFingerprint(activation.fingerprint) || !Number.isSafeInteger(activation.revision) || (activation.revision as number) < 1) return invalid()
    return Object.freeze({ ...base, phase: "completed", receipt: Object.freeze({ ...header,
      tree: canonicalTree(raw.tree), activation: activationReceipt(activation) }) })
  }
  return invalid()
}
