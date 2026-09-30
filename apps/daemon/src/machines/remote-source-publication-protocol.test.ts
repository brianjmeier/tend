import { expect, test } from "bun:test"
import { createStationSourceManifest } from "../stations/station-source-snapshot"
import { digestEncodedStationTransferFiles } from "../stations/station-transfer"
import { createPublicationRequest, decodePublicationAuthorityProof, decodePublicationAuthorityProofReply, decodePublicationGrant, decodePublicationRequest, decodePublicationSettlement, publicationAuthorityProofReply, publicationHash, type PublicationSettlement } from "./remote-source-publication-protocol"
import * as journal from "../stations/station-source-journal-format"

const bytes = [{ path: "tend.station.ts", bytes: Buffer.from("export default {}") }]
const files = bytes.map(file => ({ path: file.path, contents: file.bytes.toString("base64") }))
const source = { manifest: createStationSourceManifest(bytes), files, sourceDigest: digestEncodedStationTransferFiles(files) }
const grant = { ownerId: "owner", grantId: "grant", peerMachineId: "brian@devbox", stationId: "author", generation: "a".repeat(64), sourceRoot: "/authoring", destinationScope: { kind: "stations-root-children" }, operations: ["create", "replace"] }
const input = { requestId: "request", source: { machine: "brian@devbox", directory: "/authoring/new", expectedManifest: source.manifest }, destinationName: "new-station", operation: { kind: "create" } }

test("canonical admission retains the verified publication binding and rejects changed capture intent", () => {
  const publication = createPublicationRequest(grant, input, source)
  const authority = journal.authority({ scopeId: "scope", originScope: grant.stationId, sourceMachineId: input.source.machine, sourceRoot: input.source.directory,
    destinationRoot: { directory: "/stations", identity: { device: "1", inode: "2" } }, allowedOperations: ["create"], publication })
  expect(authority.publication).toEqual(publication)
  const normalized = journal.input({ source: { machineId: input.source.machine, directory: input.source.directory }, destinationName: input.destinationName,
    sourceDigest: source.sourceDigest, operation: input.operation }, authority)
  const admitted = { version: 1, requestId: `publication-${publication.key}`, authority, input: normalized, inputDigest: journal.hash(normalized), capture: source }
  expect(journal.admission(admitted).authority.publication).toEqual(publication)
  expect(() => journal.authority({ ...authority, originScope: "another" })).toThrow()
  const changed = { ...normalized, destinationName: "other" }
  expect(() => journal.admission({ ...admitted, input: changed, inputDigest: journal.hash(changed) })).toThrow()
  const facts = { id: "child", title: "Child", machine: { transport: "ssh", host: "dev-brian", terminalId: "fake", agentId: null },
    viewStatus: "built", build: { bunVersion: Bun.version, artifactGeneration: null } } satisfies journal.PreparedFacts
  const receipt = { kind: "canonical-create", requestId: admitted.requestId, sourceDigest: source.sourceDigest, facts,
    tree: { parentIdentity: authority.destinationRoot.identity, name: input.destinationName, treeIdentity: { device: "1", inode: "3" }, directories: [] },
    activation: { fingerprint: "b".repeat(64), revision: 83, machine: "brian@devbox", viewStatus: "failed" } } satisfies journal.CreatedReceipt
  const completed = { version: 1, requestKey: journal.requestKey(authority, admitted.requestId), inputDigest: admitted.inputDigest, facts, phase: "completed", receipt } satisfies journal.Progress
  expect(journal.progress(completed, journal.admission(admitted))).toEqual(completed)
  expect(() => journal.progress({ ...completed, receipt: { ...receipt, activation: { fingerprint: "b".repeat(64), revision: 83 } } }, journal.admission(admitted))).toThrow()
})

test("compact authority proof replies reconstruct the exact full proof within the 128 KiB wire bound", () => {
  const issued = Array.from({ length: 256 }, (_, index) => ({ grantId: `${index.toString(16).padStart(4, "0")}${"g".repeat(124)}`,
    issuanceOrdinal: Number.MAX_SAFE_INTEGER - index, provisionDigest: index.toString(16).padStart(64, "0") }))
  issued.sort((left, right) => left.issuanceOrdinal - right.issuanceOrdinal)
  const protectedGrantIds = issued.map(item => item.grantId)
  const request = { version: 1 as const, peerRevision: Number.MAX_SAFE_INTEGER, issuanceCutoff: Number.MAX_SAFE_INTEGER,
    inventoryDigest: publicationHash(issued), issued, protectedGrantIds }
  const full = decodePublicationAuthorityProof({ ...request, retainedGrantIds: protectedGrantIds,
    proofDigest: publicationHash({ ...request, retainedGrantIds: protectedGrantIds }) })
  const reply = publicationAuthorityProofReply(full)
  expect(Buffer.byteLength(JSON.stringify(reply))).toBeLessThanOrEqual(128 * 1024)
  expect(decodePublicationAuthorityProofReply(reply, request)).toEqual(full)
  for (const changed of [
    { ...reply, peerRevision: reply.peerRevision - 1 },
    { ...reply, issuanceCutoff: reply.issuanceCutoff - 1 },
    { ...reply, inventoryDigest: "f".repeat(64) },
    { ...reply, retainedGrantIds: reply.retainedGrantIds.slice(1) },
    { ...reply, proofDigest: "f".repeat(64) },
    { ...reply, unknown: true },
  ]) expect(() => decodePublicationAuthorityProofReply(changed, request)).toThrow()
})

test("a replacement's stamped change rides the publication whole and is bound into its digest", () => {
  const change = { subject: "Allow a self review before undrafting", body: "Why: the handoff undrafted too early.", author: { kind: "session" as const, id: "wf-1", machine: "brian@devbox" } }
  const replace = { ...input, operation: { kind: "replace", expectedStationId: "workers", expectedSourceDigest: "a".repeat(64) }, change }
  const request = createPublicationRequest(grant, replace, source)
  expect(request.input.change).toEqual(change)
  expect(decodePublicationRequest(JSON.parse(JSON.stringify(request))).input.change).toEqual(change)
  expect(() => decodePublicationRequest({ ...request, input: { ...request.input, change: { ...change, subject: "Another subject" } } })).toThrow()
  expect(createPublicationRequest(grant, { ...replace, change: { ...change, body: "Other body" } }, source).inputDigest).not.toBe(request.inputDigest)
})

test("a session author is bound to the grant's peer machine: a change naming another machine is refused", () => {
  const replace = { ...input, operation: { kind: "replace", expectedStationId: "workers", expectedSourceDigest: "a".repeat(64) } }
  const elsewhere = { subject: "Allow a self review", body: "", author: { kind: "session" as const, id: "wf-1", machine: "brian@elsewhere" } }
  expect(() => createPublicationRequest(grant, { ...replace, change: elsewhere }, source)).toThrow()
  expect(createPublicationRequest(grant, { ...replace, change: { ...elsewhere, author: { kind: "user" } } }, source).input.change?.author).toEqual({ kind: "user" })
})

test("a replacement stored before change messages existed still decodes without one, while a create never carries one", () => {
  const replace = { ...input, operation: { kind: "replace", expectedStationId: "workers", expectedSourceDigest: "a".repeat(64) } }
  const request = createPublicationRequest(grant, replace, source)
  expect(request.input.change).toBeUndefined()
  expect(decodePublicationRequest(JSON.parse(JSON.stringify(request)))).toEqual(request)
})

test("publication input cannot exceed its verified grant or replace intended bytes", () => {
  const request = createPublicationRequest(grant, input, source)
  expect(request.sourceDigest).toBe(source.sourceDigest)
  for (const invalid of [
    { ...input, source: { ...input.source, machine: "another@machine" } },
    { ...input, source: { ...input.source, directory: "/outside" } },
    { ...input, destinationName: "nested/child" },
    { ...input, operation: { kind: "replace" } },
    { ...input, change: { subject: "A create carries no message", body: "", author: { kind: "user" } } },
    { ...input, operation: { kind: "replace", expectedStationId: "workers", expectedSourceDigest: "a".repeat(64) }, change: { subject: "No author", body: "" } },
    { ...input, source: { ...input.source, expectedManifest: { ...source.manifest, files: [{ ...source.manifest.files[0], sha256: "f".repeat(64) }] } } },
  ]) expect(() => createPublicationRequest(grant, invalid, source)).toThrow()
})

test("grant codec refuses public-looking identities and unbounded authority", () => {
  for (const invalid of [{ ...grant, ownerId: "" }, { ...grant, generation: "bad generation!" },
    { ...grant, destinationScope: { kind: "filesystem" } }, { ...grant, operations: ["delete"] }, { ...grant, user: true }]) {
    expect(() => decodePublicationGrant(invalid)).toThrow()
  }
})

test("terminal acknowledgement binds the exact request and canonical publication facts", () => {
  const request = createPublicationRequest(grant, input, source)
  const settlement = { version: 1, key: request.key, inputDigest: request.inputDigest, outcome: { status: "completed", receipt: {
    requestId: "request", stationId: "new-id", sourceDigest: source.sourceDigest, destinationName: "new-station",
    activation: { machine: "brian@devbox", fingerprint: "b".repeat(64), revision: 7 }, viewStatus: "built",
  } } } satisfies PublicationSettlement
  expect(decodePublicationSettlement(settlement, request)).toEqual(settlement)
  expect(() => decodePublicationSettlement({ ...settlement, key: "f".repeat(64) }, request)).toThrow()
  expect(() => decodePublicationSettlement({ ...settlement, outcome: { ...settlement.outcome, receipt: { ...settlement.outcome.receipt, sourceDigest: "f".repeat(64) } } }, request)).toThrow()
})

test("a completed receipt carries the change entry the owner wrote, whole, and a malformed one is refused — the first devbox landing settled nothing until it did", () => {
  const request = createPublicationRequest(grant, input, source)
  const change = { at: "2026-09-19T01:35:11.968Z", requestId: "publication-" + "8".repeat(64), stationId: "workers", from: "3".repeat(64), to: "8".repeat(64),
    files: { added: [], changed: ["README.md"], removed: [], omitted: 0 }, author: { kind: "session" as const, id: "sess-af640e37-9c18", machine: "brian@devbox" },
    subject: "Document the change record for in-place station replacement", body: "WC-08 made every in-place replacement carry a commit message." }
  const settlement = { version: 1, key: request.key, inputDigest: request.inputDigest, outcome: { status: "completed", receipt: {
    requestId: "request", stationId: "workers", sourceDigest: source.sourceDigest, destinationName: "new-station",
    activation: { machine: "brian@devbox", fingerprint: "b".repeat(64), revision: 7 }, viewStatus: "built", change,
  } } } satisfies PublicationSettlement
  expect(decodePublicationSettlement(settlement, request)).toEqual(settlement)
  expect(() => decodePublicationSettlement({ ...settlement, outcome: { ...settlement.outcome, receipt: { ...settlement.outcome.receipt, change: { ...change, subject: "" } } } }, request)).toThrow()
  expect(() => decodePublicationSettlement({ ...settlement, outcome: { ...settlement.outcome, receipt: { ...settlement.outcome.receipt, extra: 1 } } }, request)).toThrow()
})

test("a daemon-issued child namespace permits a new name but no scope substitution", () => {
  const { destinationScope: _, ...binding } = grant
  const scoped = { ...binding, destinationScope: { kind: "stations-root-children" } }
  const chosen = { ...input, destinationName: "not-known-at-deployment" }
  expect(createPublicationRequest(scoped, chosen, source).input.destinationName).toBe(chosen.destinationName)
  for (const destinationScope of [{ kind: "filesystem" }, { kind: "stations-root-children", directory: "/another-owner" }]) {
    expect(() => createPublicationRequest({ ...scoped, destinationScope }, chosen, source)).toThrow()
  }
  for (const destinationName of ["../outside", "nested/child", "deployment.bak"]) {
    expect(() => createPublicationRequest(scoped, { ...chosen, destinationName }, source)).toThrow()
  }
})
