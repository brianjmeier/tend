import { posix } from "node:path"
import { isVersionFingerprint } from "../../../../packages/protocol/src/wire-vocabulary"
import { REQUEST_ID_PATTERN, type CarriedLoadReceipt, type StationCarriedPath, type StationLoadReceipt } from "../../../../packages/tend/src/index"
import { decodeCapturedCarriedSource, decodeCarriedSourceManifest, decodeStationSourceManifest, decodeCapturedStationSource, type CapturedCarriedSource, type CarriedSourceManifest, type StationSourceManifest, type CapturedStationSource } from "../stations/station-source-snapshot"
import { preRenameDigest } from "../state/pre-rename-spelling"
import { CARRY_SLOT } from "../../../../packages/tend/src/refusals"
import { decodeStationChange, decodeStampedStationChange, type StampedStationChange } from "../stations/station-change-log"

export type PublicationBinding = {
  readonly ownerId: string
  readonly grantId: string
  readonly peerMachineId: string
  readonly stationId: string
  readonly generation: string
}
export type PublicationGrant = PublicationBinding & {
  readonly sourceRoot: string
  readonly destinationScope: { readonly kind: "stations-root-children" }
  readonly operations: readonly ("create" | "replace")[]
}
export type PublicationInput = {
  readonly requestId: string
  readonly source: { readonly machine: string; readonly directory: string; readonly expectedManifest: StationSourceManifest }
  readonly destinationName: string
  readonly operation: { readonly kind: "create" } | { readonly kind: "replace"; readonly expectedStationId: string; readonly expectedSourceDigest: string }
  readonly change?: StampedStationChange
} | {
  readonly requestId: string
  readonly source: { readonly machine: string; readonly directory: string; readonly expectedManifest: CarriedSourceManifest }
  readonly destinationName: string
  readonly operation: { readonly kind: "replace"; readonly expectedStationId: string; readonly expectedSourceDigest: string; readonly carried: StationCarriedPath }
  readonly change: StampedStationChange
}
export type PublicationRequest = {
  readonly version: 1
  readonly key: string
  readonly grant: PublicationGrant
  readonly input: PublicationInput
  readonly inputDigest: string
  readonly sourceDigest: string
}
export type PublicationOutcome = { readonly status: "completed"; readonly receipt: StationLoadReceipt | CarriedLoadReceipt }
  | { readonly status: "rejected"; readonly code: "conflict" | "unsupported" | "invalid-source"; readonly message: string }
export type PublicationSettlement = { readonly version: 1; readonly key: string; readonly inputDigest: string; readonly outcome: PublicationOutcome }
export const publicationLimits = { records: 64, decodedBytes: 256 * 1024 * 1024, encodedBytes: 384 * 1024 * 1024, requestBytes: 96 * 1024 * 1024, settlementBytes: 16 * 1024 } as const
export const publicationHash = preRenameDigest
const invalid = (): never => { throw new Error("The source publication protocol value is invalid.") }
const exact = (value: unknown, keys: readonly string[]) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalid()
  const record = value as Record<string, unknown>
  if (Object.keys(record).length !== keys.length || keys.some(key => !Object.hasOwn(record, key))) return invalid()
  return record
}
const exactWithOptional = (value: unknown, keys: readonly string[], optional: readonly string[]) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalid()
  const record = value as Record<string, unknown>
  const present = Object.keys(record)
  if (keys.some(key => !Object.hasOwn(record, key)) || present.some(key => !keys.includes(key) && !optional.includes(key))) return invalid()
  return record
}
const text = (value: unknown, maximum: number): string => {
  if (typeof value !== "string" || !value || Buffer.byteLength(value) > maximum || /[\0\r\n]/.test(value)) return invalid()
  return value
}
const identifier = (value: unknown, maximum = 128) => {
  const result = text(value, maximum)
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(result)) return invalid()
  return result
}
export const publicationDigest = (value: unknown): string => {
  const result = text(value, 64)
  if (!/^[0-9a-f]{64}$/.test(result)) return invalid()
  return result
}
const path = (value: unknown) => {
  const result = text(value, 4096)
  if (!posix.isAbsolute(result) || posix.normalize(result) !== result || result.includes("\\")) return invalid()
  return result
}
const destination = (value: unknown) => {
  const result = text(value, 255)
  if (!/^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(result) || result.toLowerCase().endsWith(".bak")) return invalid()
  return result
}
const fingerprint = (value: unknown) => isVersionFingerprint(value) ? value : invalid()

export const decodePublicationGrant = (value: unknown): PublicationGrant => {
  const record = exact(value, ["ownerId", "grantId", "peerMachineId", "stationId", "generation", "sourceRoot", "destinationScope", "operations"])
  const destinationScope = exact(record.destinationScope, ["kind"])
  if (destinationScope.kind !== "stations-root-children" || !Array.isArray(record.operations) || !record.operations.length || record.operations.length > 2 || record.operations.some(kind => kind !== "create" && kind !== "replace")) return invalid()
  if (new Set(record.operations).size !== record.operations.length) return invalid()
  return Object.freeze({ ownerId: identifier(record.ownerId), grantId: identifier(record.grantId), peerMachineId: text(record.peerMachineId, 512),
    stationId: identifier(record.stationId, 80), generation: fingerprint(record.generation), sourceRoot: path(record.sourceRoot),
    destinationScope: Object.freeze({ kind: "stations-root-children" as const }), operations: Object.freeze([...record.operations].sort()) as PublicationGrant["operations"] })
}
export const decodePublicationInput = (value: unknown, grant: PublicationGrant): PublicationInput => {
  const carriesChange = typeof value === "object" && value !== null && Object.hasOwn(value, "change")
  const record = exact(value, carriesChange ? ["requestId", "source", "destinationName", "operation", "change"] : ["requestId", "source", "destinationName", "operation"])
  const source = exact(record.source, ["machine", "directory", "expectedManifest"]), directory = path(source.directory)
  const relative = posix.relative(grant.sourceRoot, directory), name = destination(record.destinationName)
  if (source.machine !== grant.peerMachineId || relative === ".." || relative.startsWith("../")) return invalid()
  if (!record.operation || typeof record.operation !== "object") return invalid()
  const kind = (record.operation as Record<string, unknown>).kind
  if (kind !== "create" && kind !== "replace" || !grant.operations.includes(kind)) return invalid()
  const carried = kind === "replace" && Object.hasOwn(record.operation, "carried")
  const operation = exact(record.operation, kind === "create" ? ["kind"] : ["kind", "expectedStationId", "expectedSourceDigest", ...(carried ? ["carried"] : [])])
  if (kind === "create" && carriesChange) return invalid()
  const change = carriesChange ? decodeStampedStationChange(record.change) : undefined
  if (change !== undefined && change.author.kind === "session" && change.author.machine !== grant.peerMachineId) return invalid()
  const requestId = text(record.requestId, 128)
  if (!REQUEST_ID_PATTERN.test(requestId)) return invalid()
  if (carried) {
    if (change === undefined) return invalid()
    const target = exact(operation.carried, ["slot", "path"])
    const slot = text(target.slot, 64), path = text(target.path, 4096)
    if (!CARRY_SLOT.test(slot)) return invalid()
    if (path.split("/").some(part => !part || part === "." || part === ".." || part.includes("\\"))) return invalid()
    return Object.freeze({ requestId, source: Object.freeze({ machine: grant.peerMachineId, directory, expectedManifest: decodeCarriedSourceManifest(source.expectedManifest) }), destinationName: name,
      operation: Object.freeze({ kind: "replace" as const, expectedStationId: identifier(operation.expectedStationId, 80), expectedSourceDigest: publicationDigest(operation.expectedSourceDigest),
        carried: Object.freeze({ slot, path }) }), change })
  }
  return Object.freeze({ requestId, source: Object.freeze({ machine: grant.peerMachineId, directory,
    expectedManifest: decodeStationSourceManifest(source.expectedManifest) }), destinationName: name,
    operation: Object.freeze(kind === "create" ? { kind } : { kind, expectedStationId: identifier(operation.expectedStationId, 80), expectedSourceDigest: publicationDigest(operation.expectedSourceDigest) }),
    ...(change === undefined ? {} : { change }) })
}
export const isCarriedPublication = (input: PublicationInput): input is Extract<PublicationInput, { readonly change: StampedStationChange; readonly operation: { readonly carried: StationCarriedPath } }> =>
  input.operation.kind === "replace" && Object.hasOwn(input.operation, "carried")
export const publicationKey = (grant: PublicationGrant, requestId: string): string => publicationHash({
  ownerId: grant.ownerId, grantId: grant.grantId, peerMachineId: grant.peerMachineId, stationId: grant.stationId, generation: grant.generation, requestId,
})
export const decodePublicationRequest = (value: unknown): PublicationRequest => {
  const record = exact(value, ["version", "key", "grant", "input", "inputDigest", "sourceDigest"])
  const grant = decodePublicationGrant(record.grant), input = decodePublicationInput(record.input, grant)
  if (record.version !== 1 || record.key !== publicationKey(grant, input.requestId) || record.inputDigest !== publicationHash(input)) return invalid()
  return Object.freeze({ version: 1, key: record.key, grant, input, inputDigest: record.inputDigest, sourceDigest: publicationDigest(record.sourceDigest) })
}
export const validatePublicationCapture = (request: PublicationRequest, value: unknown): CapturedStationSource | CapturedCarriedSource => {
  const source = isCarriedPublication(request.input) ? decodeCapturedCarriedSource(value) : decodeCapturedStationSource(value)
  if (source.sourceDigest !== request.sourceDigest || publicationHash(source.manifest) !== publicationHash(request.input.source.expectedManifest)) return invalid()
  return source
}
export const createPublicationRequest = (rawGrant: unknown, rawInput: unknown, value: unknown): PublicationRequest => {
  const grant = decodePublicationGrant(rawGrant), input = decodePublicationInput(rawInput, grant)
  const source = isCarriedPublication(input) ? decodeCapturedCarriedSource(value) : decodeCapturedStationSource(value)
  const request = decodePublicationRequest({ version: 1, key: publicationKey(grant, input.requestId), grant, input, inputDigest: publicationHash(input), sourceDigest: source.sourceDigest })
  validatePublicationCapture(request, source)
  return request
}
export const decodePublicationSettlement = (value: unknown, request: PublicationRequest): PublicationSettlement => {
  const record = exact(value, ["version", "key", "inputDigest", "outcome"])
  if (record.version !== 1 || record.key !== request.key || record.inputDigest !== request.inputDigest) return invalid()
  if (!record.outcome || typeof record.outcome !== "object") return invalid()
  const status = (record.outcome as Record<string, unknown>).status
  let outcome: PublicationOutcome
  if (status === "rejected") {
    const rejected = exact(record.outcome, ["status", "code", "message"])
    if (rejected.code !== "conflict" && rejected.code !== "unsupported" && rejected.code !== "invalid-source") return invalid()
    outcome = Object.freeze({ status, code: rejected.code, message: text(rejected.message, 4096) })
  } else if (status === "completed" && isCarriedPublication(request.input)) {
    const completed = exact(record.outcome, ["status", "receipt"]), receipt = exactWithOptional(completed.receipt, ["requestId", "stationId", "sourceDigest", "destinationName", "carried"], ["change"])
    const carried = exact(receipt.carried, ["slot", "path", "from", "files", "skipped"])
    if (receipt.requestId !== request.input.requestId || receipt.sourceDigest !== request.sourceDigest || receipt.destinationName !== request.input.destinationName ||
        carried.slot !== request.input.operation.carried.slot || carried.path !== request.input.operation.carried.path || !Number.isSafeInteger(carried.files) || (carried.files as number) < 0 ||
        !Array.isArray(carried.skipped) || carried.skipped.length > 4096) return invalid()
    const change = receipt.change === undefined ? {} : { change: decodeStationChange(receipt.change) }
    outcome = Object.freeze({ status, receipt: Object.freeze({ requestId: request.input.requestId, stationId: identifier(receipt.stationId, 80), sourceDigest: request.sourceDigest,
      destinationName: request.input.destinationName, carried: Object.freeze({ slot: request.input.operation.carried.slot, path: request.input.operation.carried.path, from: path(carried.from),
        files: carried.files as number, skipped: Object.freeze(carried.skipped.map(entry => text(entry, 4096))) }), ...change }) })
  } else if (status === "completed") {
    const completed = exact(record.outcome, ["status", "receipt"]), receipt = exactWithOptional(completed.receipt, ["requestId", "stationId", "sourceDigest", "destinationName", "activation", "viewStatus"], ["change"])
    const activation = exact(receipt.activation, ["machine", "fingerprint", "revision"])
    const change = receipt.change === undefined ? {} : { change: decodeStationChange(receipt.change) }
    if (receipt.requestId !== request.input.requestId || receipt.sourceDigest !== request.sourceDigest || receipt.destinationName !== request.input.destinationName ||
        !Number.isSafeInteger(activation.revision) || (activation.revision as number) < 1 ||
        receipt.viewStatus !== "absent" && receipt.viewStatus !== "built" && receipt.viewStatus !== "failed") return invalid()
    outcome = Object.freeze({ status, receipt: Object.freeze({ requestId: request.input.requestId, stationId: identifier(receipt.stationId, 80), sourceDigest: request.sourceDigest,
      destinationName: request.input.destinationName, activation: Object.freeze({ machine: text(activation.machine, 512), fingerprint: fingerprint(activation.fingerprint), revision: activation.revision as number }), viewStatus: receipt.viewStatus, ...change }) })
  } else return invalid()
  return Object.freeze({ version: 1, key: request.key, inputDigest: request.inputDigest, outcome })
}

export type PublicationProvision = {
  readonly version?: 2
  readonly issuanceOrdinal?: number
  readonly grant: PublicationGrant
  readonly credential: string
}
export const decodePublicationProvision = (value: unknown): PublicationProvision => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalid()
  const raw = value as Record<string, unknown>, legacy = !Object.hasOwn(raw, "version")
  const record = exact(value, legacy ? ["grant", "credential"] : ["version", "issuanceOrdinal", "grant", "credential"])
  const grant = decodePublicationGrant(record.grant), credential = publicationDigest(record.credential)
  if (legacy) return Object.freeze({ grant, credential })
  if (record.version !== 2 || !Number.isSafeInteger(record.issuanceOrdinal) || (record.issuanceOrdinal as number) < 1) return invalid()
  const issuanceOrdinal = record.issuanceOrdinal as number
  const { grantId: _grantId, ...binding } = grant
  if (grant.grantId !== publicationHash({ ...binding, issuanceOrdinal })) return invalid()
  return Object.freeze({ version: 2, issuanceOrdinal, grant, credential })
}

export type PublicationAuthorityReconciliation = {
  readonly version: 1
  readonly peerRevision: number
  readonly issuanceCutoff: number
  readonly inventoryDigest: string
  readonly issued: readonly PublicationProvisionDescriptor[]
  readonly protectedGrantIds: readonly string[]
}
export type PublicationProvisionDescriptor = { readonly grantId: string; readonly issuanceOrdinal: number; readonly provisionDigest: string }
export type PublicationOwnerRegistration = { readonly version: 1; readonly ownerId: string; readonly machineId: string; readonly credential: string }
export const decodePublicationOwnerRegistration = (value: unknown): PublicationOwnerRegistration => {
  const record = exact(value, ["version", "ownerId", "machineId", "credential"])
  if (record.version !== 1 || typeof record.machineId !== "string" || !record.machineId || Buffer.byteLength(record.machineId) > 512 || /[\0\r\n]/.test(record.machineId)) return invalid()
  return Object.freeze({ version: 1, ownerId: identifier(record.ownerId), machineId: record.machineId, credential: publicationDigest(record.credential) })
}
export type PublicationOwnerRegistrationAck = { readonly version: 1; readonly ownerId: string; readonly machineId: string }
export const decodePublicationOwnerRegistrationAck = (value: unknown): PublicationOwnerRegistrationAck => {
  const record = exact(value, ["version", "ownerId", "machineId"])
  if (record.version !== 1 || typeof record.machineId !== "string" || !record.machineId || Buffer.byteLength(record.machineId) > 512 || /[\0\r\n]/.test(record.machineId)) return invalid()
  return Object.freeze({ version: 1, ownerId: identifier(record.ownerId), machineId: record.machineId })
}
export const publicationProvisionDescriptor = (provision: PublicationProvision): PublicationProvisionDescriptor => Object.freeze({
  grantId: provision.grant.grantId, issuanceOrdinal: provision.issuanceOrdinal ?? 0, provisionDigest: publicationHash(provision),
})
const decodeDescriptor = (value: unknown): PublicationProvisionDescriptor => {
  const record = exact(value, ["grantId", "issuanceOrdinal", "provisionDigest"])
  if (!Number.isSafeInteger(record.issuanceOrdinal) || (record.issuanceOrdinal as number) < 0) return invalid()
  return Object.freeze({ grantId: identifier(record.grantId), issuanceOrdinal: record.issuanceOrdinal as number, provisionDigest: publicationDigest(record.provisionDigest) })
}
export type PublicationAuthorityProof = PublicationAuthorityReconciliation & {
  readonly retainedGrantIds: readonly string[]
  readonly proofDigest: string
}
export type PublicationAuthorityProofReply = {
  readonly version: 1
  readonly peerRevision: number
  readonly issuanceCutoff: number
  readonly inventoryDigest: string
  readonly retainedGrantIds: readonly string[]
  readonly proofDigest: string
}
const boundedIds = (value: unknown): readonly string[] => {
  if (!Array.isArray(value) || value.length > 256) return invalid()
  const ids = value.map(item => identifier(item))
  if (new Set(ids).size !== ids.length) return invalid()
  return Object.freeze(ids)
}
export const decodePublicationAuthorityReconciliation = (value: unknown): PublicationAuthorityReconciliation => {
  const record = exact(value, ["version", "peerRevision", "issuanceCutoff", "inventoryDigest", "issued", "protectedGrantIds"])
  if (record.version !== 1 || !Number.isSafeInteger(record.peerRevision) || (record.peerRevision as number) < 1 ||
      !Number.isSafeInteger(record.issuanceCutoff) || (record.issuanceCutoff as number) < 0 || !Array.isArray(record.issued) || record.issued.length > 256) return invalid()
  const issued = Object.freeze(record.issued.map(decodeDescriptor))
  const issuedIds = new Set(issued.map(item => item.grantId))
  if (issuedIds.size !== issued.length) return invalid()
  const protectedGrantIds = boundedIds(record.protectedGrantIds), inventoryDigest = publicationDigest(record.inventoryDigest)
  if (inventoryDigest !== publicationHash(issued) || issued.some(item => item.issuanceOrdinal > (record.issuanceCutoff as number)) ||
      protectedGrantIds.some(id => !issuedIds.has(id))) return invalid()
  return Object.freeze({ version: 1, peerRevision: record.peerRevision as number, issuanceCutoff: record.issuanceCutoff as number, inventoryDigest, issued, protectedGrantIds })
}
export const decodePublicationAuthorityProof = (value: unknown): PublicationAuthorityProof => {
  const record = exact(value, ["version", "peerRevision", "issuanceCutoff", "inventoryDigest", "issued", "protectedGrantIds", "retainedGrantIds", "proofDigest"])
  const request = decodePublicationAuthorityReconciliation({ version: record.version, peerRevision: record.peerRevision, issuanceCutoff: record.issuanceCutoff,
    inventoryDigest: record.inventoryDigest, issued: record.issued, protectedGrantIds: record.protectedGrantIds })
  const retainedGrantIds = boundedIds(record.retainedGrantIds), proofDigest = publicationDigest(record.proofDigest)
  const issuedIds = new Set(request.issued.map(item => item.grantId)), retained = new Set(retainedGrantIds)
  if (retainedGrantIds.some(id => !issuedIds.has(id)) ||
      request.protectedGrantIds.some(id => !retained.has(id)) || proofDigest !== publicationHash({ ...request, retainedGrantIds })) return invalid()
  return Object.freeze({ ...request, retainedGrantIds, proofDigest })
}
export const publicationAuthorityProofReply = (raw: unknown): PublicationAuthorityProofReply => {
  const proof = decodePublicationAuthorityProof(raw)
  return Object.freeze({ version: 1, peerRevision: proof.peerRevision, issuanceCutoff: proof.issuanceCutoff,
    inventoryDigest: proof.inventoryDigest, retainedGrantIds: proof.retainedGrantIds, proofDigest: proof.proofDigest })
}
export const decodePublicationAuthorityProofReply = (value: unknown, rawRequest: unknown): PublicationAuthorityProof => {
  const request = decodePublicationAuthorityReconciliation(rawRequest)
  const record = exact(value, ["version", "peerRevision", "issuanceCutoff", "inventoryDigest", "retainedGrantIds", "proofDigest"])
  const proof = decodePublicationAuthorityProof({ ...request, version: record.version, peerRevision: record.peerRevision,
    issuanceCutoff: record.issuanceCutoff, inventoryDigest: record.inventoryDigest,
    retainedGrantIds: record.retainedGrantIds, proofDigest: record.proofDigest })
  if (proof.peerRevision !== request.peerRevision || proof.issuanceCutoff !== request.issuanceCutoff || proof.inventoryDigest !== request.inventoryDigest) return invalid()
  return proof
}
