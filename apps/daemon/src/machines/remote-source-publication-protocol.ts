import { createHash } from "node:crypto"
import { posix } from "node:path"
import { isVersionFingerprint } from "../../../../packages/protocol/src/wire-vocabulary"
import type { ContextLoadReceipt } from "../../../../packages/tend/src/index"
import { decodeContextSourceManifest, decodeCapturedContextSource, type ContextSourceManifest, type CapturedContextSource } from "../contexts/context-source-snapshot"

export type PublicationBinding = {
  readonly ownerId: string
  readonly grantId: string
  readonly peerMachineId: string
  readonly contextId: string
  readonly generation: string
}
export type PublicationGrant = PublicationBinding & {
  readonly sourceRoot: string
  readonly destinationScope: { readonly kind: "contexts-root-children" }
  readonly operations: readonly ("create" | "replace")[]
}
export type PublicationInput = {
  readonly requestId: string
  readonly source: { readonly machine: string; readonly directory: string; readonly expectedManifest: ContextSourceManifest }
  readonly destinationName: string
  readonly operation: { readonly kind: "create" } | { readonly kind: "replace"; readonly expectedContextId: string; readonly expectedSourceDigest: string }
}
export type PublicationRequest = {
  readonly version: 1
  readonly key: string
  readonly grant: PublicationGrant
  readonly input: PublicationInput
  readonly inputDigest: string
  readonly sourceDigest: string
}
export type PublicationOutcome = { readonly status: "completed"; readonly receipt: ContextLoadReceipt }
  | { readonly status: "rejected"; readonly code: "conflict" | "unsupported" | "invalid-source"; readonly message: string }
export type PublicationSettlement = { readonly version: 1; readonly key: string; readonly inputDigest: string; readonly outcome: PublicationOutcome }
export const publicationLimits = { records: 64, decodedBytes: 256 * 1024 * 1024, encodedBytes: 384 * 1024 * 1024, requestBytes: 96 * 1024 * 1024, settlementBytes: 16 * 1024 } as const
export const publicationHash = (value: unknown): string => createHash("sha256").update(JSON.stringify(value)).digest("hex")
const invalid = (): never => { throw new Error("The source publication protocol value is invalid.") }
const exact = (value: unknown, keys: readonly string[]) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalid()
  const record = value as Record<string, unknown>
  if (Object.keys(record).length !== keys.length || keys.some(key => !Object.hasOwn(record, key))) return invalid()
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

/** Decoding checks shape and scope; only the trusted caller verifies a grant. */
export const decodePublicationGrant = (value: unknown): PublicationGrant => {
  const record = exact(value, ["ownerId", "grantId", "peerMachineId", "contextId", "generation", "sourceRoot", "destinationScope", "operations"])
  const destinationScope = exact(record.destinationScope, ["kind"])
  if (destinationScope.kind !== "contexts-root-children" || !Array.isArray(record.operations) || !record.operations.length || record.operations.length > 2 || record.operations.some(kind => kind !== "create" && kind !== "replace")) return invalid()
  if (new Set(record.operations).size !== record.operations.length) return invalid()
  return Object.freeze({ ownerId: identifier(record.ownerId), grantId: identifier(record.grantId), peerMachineId: text(record.peerMachineId, 512),
    contextId: identifier(record.contextId, 80), generation: fingerprint(record.generation), sourceRoot: path(record.sourceRoot),
    destinationScope: Object.freeze({ kind: "contexts-root-children" as const }), operations: Object.freeze([...record.operations].sort()) as PublicationGrant["operations"] })
}
export const decodePublicationInput = (value: unknown, grant: PublicationGrant): PublicationInput => {
  const record = exact(value, ["requestId", "source", "destinationName", "operation"])
  const source = exact(record.source, ["machine", "directory", "expectedManifest"]), directory = path(source.directory)
  const relative = posix.relative(grant.sourceRoot, directory), name = destination(record.destinationName)
  if (source.machine !== grant.peerMachineId || relative === ".." || relative.startsWith("../")) return invalid()
  if (!record.operation || typeof record.operation !== "object") return invalid()
  const kind = (record.operation as Record<string, unknown>).kind
  if (kind !== "create" && kind !== "replace" || !grant.operations.includes(kind)) return invalid()
  const operation = exact(record.operation, kind === "create" ? ["kind"] : ["kind", "expectedContextId", "expectedSourceDigest"])
  return Object.freeze({ requestId: identifier(record.requestId), source: Object.freeze({ machine: grant.peerMachineId, directory,
    expectedManifest: decodeContextSourceManifest(source.expectedManifest) }), destinationName: name,
    operation: Object.freeze(kind === "create" ? { kind } : { kind, expectedContextId: identifier(operation.expectedContextId, 80), expectedSourceDigest: publicationDigest(operation.expectedSourceDigest) }) })
}
export const publicationKey = (grant: PublicationGrant, requestId: string): string => publicationHash({
  ownerId: grant.ownerId, grantId: grant.grantId, peerMachineId: grant.peerMachineId, contextId: grant.contextId, generation: grant.generation, requestId,
})
export const decodePublicationRequest = (value: unknown): PublicationRequest => {
  const record = exact(value, ["version", "key", "grant", "input", "inputDigest", "sourceDigest"])
  const grant = decodePublicationGrant(record.grant), input = decodePublicationInput(record.input, grant)
  if (record.version !== 1 || record.key !== publicationKey(grant, input.requestId) || record.inputDigest !== publicationHash(input)) return invalid()
  return Object.freeze({ version: 1, key: record.key, grant, input, inputDigest: record.inputDigest, sourceDigest: publicationDigest(record.sourceDigest) })
}
export const validatePublicationCapture = (request: PublicationRequest, value: unknown): CapturedContextSource => {
  const source = decodeCapturedContextSource(value)
  if (source.sourceDigest !== request.sourceDigest || publicationHash(source.manifest) !== publicationHash(request.input.source.expectedManifest)) return invalid()
  return source
}
export const createPublicationRequest = (rawGrant: unknown, rawInput: unknown, value: unknown): PublicationRequest => {
  const grant = decodePublicationGrant(rawGrant), input = decodePublicationInput(rawInput, grant), source = decodeCapturedContextSource(value)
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
  } else if (status === "completed") {
    const completed = exact(record.outcome, ["status", "receipt"]), receipt = exact(completed.receipt, ["requestId", "contextId", "sourceDigest", "destinationName", "activation", "viewStatus"])
    const activation = exact(receipt.activation, ["machine", "fingerprint", "revision"])
    if (receipt.requestId !== request.input.requestId || receipt.sourceDigest !== request.sourceDigest || receipt.destinationName !== request.input.destinationName ||
        !Number.isSafeInteger(activation.revision) || (activation.revision as number) < 1 ||
        receipt.viewStatus !== "absent" && receipt.viewStatus !== "built" && receipt.viewStatus !== "failed") return invalid()
    outcome = Object.freeze({ status, receipt: Object.freeze({ requestId: request.input.requestId, contextId: identifier(receipt.contextId, 80), sourceDigest: request.sourceDigest,
      destinationName: request.input.destinationName, activation: Object.freeze({ machine: text(activation.machine, 512), fingerprint: fingerprint(activation.fingerprint), revision: activation.revision as number }), viewStatus: receipt.viewStatus }) })
  } else return invalid()
  return Object.freeze({ version: 1, key: request.key, inputDigest: request.inputDigest, outcome })
}

/** Carried only by the private managed hosting channel, never SDK input. */
export type PublicationProvision = { readonly grant: PublicationGrant; readonly credential: string }
export const decodePublicationProvision = (value: unknown): PublicationProvision => {
  const record = exact(value, ["grant", "credential"])
  return Object.freeze({ grant: decodePublicationGrant(record.grant), credential: publicationDigest(record.credential) })
}
