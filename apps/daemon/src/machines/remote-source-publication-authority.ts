/** Durable publication authority. Transport and hosting owners consume this API. */
import { lstat, mkdir, open, opendir, unlink } from "node:fs/promises"
import { constants } from "node:fs"
import { join } from "node:path"
import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import type { DaemonRuntime } from "../runtime/daemon-runtime"
import { openStationSourceFilesystem } from "../stations/station-source-filesystem"
import { readStableRegularFile } from "../state/stable-regular-file"
import { syncOwnerDirectory, writeOwnerFile } from "../state/owner-file"
import { fromPreRenameSpelling, toPreRenameSpelling } from "../state/pre-rename-spelling"
import {
  decodePublicationAuthorityProof, decodePublicationAuthorityReconciliation, decodePublicationGrant, decodePublicationProvision,
  decodePublicationRequest, decodePublicationOwnerRegistration, publicationDigest, publicationHash, type PublicationAuthorityProof, type PublicationAuthorityReconciliation,
  publicationProvisionDescriptor, type PublicationProvisionDescriptor, type PublicationProvision, type PublicationGrant, type PublicationRequest,
  type PublicationOwnerRegistration,
} from "./remote-source-publication-protocol"

const liveOwners = new Set<string>(), maximumBytes = 1024 * 1024, maximumPeerBytes = 128 * 1024, maximumPendingBytes = 256 * 1024, maximumGrants = 256, maximumPeers = 256
export const refused = (check: string): never => { throw new Error(`The source publication authority was refused: ${check}.`) }
const ownerIdentifier = (value: unknown): string => {
  if (typeof value !== "string" || Buffer.byteLength(value) > 128 || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(value)) return refused("an owner identifier is malformed")
  return value
}
type Peer = { readonly machineId: string; readonly ownerId: string; readonly credential: string; readonly retirementFloor: number;
  readonly retained: readonly PublicationProvisionDescriptor[]; readonly revision: number;
  readonly lastProof?: { readonly requestDigest: string; readonly proofDigest: string; readonly retainedGrantIds: readonly string[] } }
type Transaction = PublicationAuthorityReconciliation & { readonly machineId: string }
type RecordV2 = { readonly version: 2; readonly ownerId: string; readonly credential: string; readonly nextOrdinal: number;
  readonly issued: readonly PublicationProvision[]; readonly received: readonly PublicationProvision[]; readonly peers: readonly Peer[]; readonly transaction?: Transaction }
const bytesHash = (value: string | Uint8Array): string => createHash("sha256").update(value).digest("hex")
const boundedNames = async (path: string, maximum: number): Promise<readonly string[]> => {
  const directory = await opendir(path), names: string[] = []
  try {
    for await (const entry of directory) {
      names.push(entry.name)
      if (names.length > maximum) return refused("a directory listing exceeds its bound")
    }
  } finally { try { await directory.close() } catch { /* The iterator may already have closed it. */ } }
  return names
}
const boundedMatchingNames = async (path: string, maximum: number, matches: (name: string) => boolean): Promise<readonly string[]> => {
  const directory = await opendir(path), names: string[] = []
  try {
    for await (const entry of directory) if (matches(entry.name)) {
      names.push(entry.name)
      if (names.length > maximum) return refused("a directory listing exceeds its bound")
    }
  } finally { try { await directory.close() } catch { /* The iterator may already have closed it. */ } }
  return names
}
const syncProvedFile = async (path: string, parentPath: string, expectedHash: string, maximumSize: number): Promise<void> => {
  const captured = await lstat(path, { bigint: true })
  const bytes = await readStableRegularFile({ path, maximumSize, accepts: stat => stat.uid === process.getuid!() && (stat.mode & 0o777) === 0o600 && stat.nlink === 1,
    refused: () => new Error("The proved publication authority file changed during recovery.") })
  if (bytesHash(bytes) !== expectedHash) return refused("the proved file's hash differs from the pending record's")
  const afterRead = await lstat(path, { bigint: true })
  if (captured.dev !== afterRead.dev || captured.ino !== afterRead.ino || captured.size !== afterRead.size || captured.mode !== afterRead.mode || captured.uid !== afterRead.uid) return refused("the proved file changed during recovery")
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const opened = await handle.stat({ bigint: true })
    if (opened.dev !== captured.dev || opened.ino !== captured.ino) return refused("the proved file was replaced before sync")
    await handle.sync()
    const standing = await lstat(path, { bigint: true })
    if (standing.dev !== opened.dev || standing.ino !== opened.ino) return refused("the proved file was replaced after sync")
  } finally { await handle.close() }
  await syncOwnerDirectory(parentPath)
}
const cleanupProvedTemporary = async (temporaryPath: string, targetPath: string, parentPath: string, expectedTemporaryHash: string, expectedTargetHash: string | null): Promise<void> => {
  const captured = await lstat(temporaryPath, { bigint: true })
  const temporaryBytes = await readStableRegularFile({ path: temporaryPath, maximumSize: maximumBytes,
    accepts: stat => stat.uid === process.getuid!() && (stat.mode & 0o777) === 0o600 && stat.nlink === 1,
    refused: () => new Error("The publication authority temporary evidence changed during cleanup.") })
  if (bytesHash(temporaryBytes) !== expectedTemporaryHash) return refused("the temporary evidence hash differs from the pending record's")
  const afterTemporaryRead = await lstat(temporaryPath, { bigint: true })
  if (captured.dev !== afterTemporaryRead.dev || captured.ino !== afterTemporaryRead.ino || captured.size !== afterTemporaryRead.size || captured.mode !== afterTemporaryRead.mode || captured.uid !== afterTemporaryRead.uid) return refused("the temporary evidence changed during cleanup")
  const targetExists = await lstat(targetPath).then(() => true).catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return false; throw error })
  if (targetExists) {
    if (expectedTargetHash === null) return refused("the cleanup target exists where none was expected")
    const capturedTarget = await lstat(targetPath, { bigint: true })
    const targetBytes = await readStableRegularFile({ path: targetPath, maximumSize: maximumBytes,
      accepts: stat => stat.uid === process.getuid!() && (stat.mode & 0o777) === 0o600 && stat.nlink === 1,
      refused: () => new Error("The publication authority cleanup target changed.") })
    if (bytesHash(targetBytes) !== expectedTargetHash) return refused("the cleanup target's hash differs from the pending record's")
    const afterTargetRead = await lstat(targetPath, { bigint: true })
    if (capturedTarget.dev !== afterTargetRead.dev || capturedTarget.ino !== afterTargetRead.ino || capturedTarget.size !== afterTargetRead.size || capturedTarget.mode !== afterTargetRead.mode || capturedTarget.uid !== afterTargetRead.uid) return refused("the cleanup target changed during cleanup")
    const target = await open(targetPath, constants.O_RDONLY | constants.O_NOFOLLOW)
    try { await target.sync() } finally { await target.close() }
  } else if (expectedTargetHash !== null) return refused("the cleanup target is missing")
  const current = await lstat(temporaryPath, { bigint: true })
  if (!captured.isFile() || captured.isSymbolicLink() || captured.dev !== current.dev || captured.ino !== current.ino || captured.uid !== current.uid || captured.mode !== current.mode || captured.size !== current.size) return refused("the temporary evidence changed before unlink")
  await unlink(temporaryPath)
  await syncOwnerDirectory(parentPath)
}
const exactKeys = (value: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []): boolean => {
  const keys = Object.keys(value)
  return required.every(key => Object.hasOwn(value, key)) && keys.every(key => required.includes(key) || optional.includes(key)) && keys.length >= required.length
}
/* A peer key is a pure hash of three short strings, looked up for every peer
   on every durable transition; remembering recent answers keeps a full
   256-peer authority from rehashing the same identities per lookup. */
const peerKeys = new Map<string, string>()
const peerKeyFor = (peer: Pick<Peer, "ownerId" | "machineId" | "credential">): string => {
  const identity = JSON.stringify([peer.ownerId, peer.machineId, peer.credential])
  const known = peerKeys.get(identity)
  if (known !== undefined) return known
  if (peerKeys.size >= 4 * maximumPeers) peerKeys.clear()
  const key = bytesHash(identity)
  peerKeys.set(identity, key)
  return key
}
const encodePeer = (authorityOwnerId: string, peer: Peer): string => JSON.stringify({
  version: 1,
  authorityOwnerId,
  ownerId: peer.ownerId,
  credential: peer.credential,
  machineId: peer.machineId,
  retirementFloor: peer.retirementFloor,
  revision: peer.revision,
  retained: peer.retained,
  ...(peer.lastProof ? { lastProof: { requestDigest: peer.lastProof.requestDigest, proofDigest: peer.lastProof.proofDigest } } : {}),
})
const decodePeer = (raw: unknown, authorityOwnerId: string, expectedKey: string): Peer => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return refused("a peer record is not an object")
  const value = raw as Record<string, unknown>
  if (!exactKeys(value, ["version", "authorityOwnerId", "ownerId", "credential", "machineId", "retirementFloor", "revision", "retained"], ["lastProof"]) ||
      value.version !== 1 || value.authorityOwnerId !== authorityOwnerId || typeof value.machineId !== "string" || !value.machineId || Buffer.byteLength(value.machineId) > 512 || /[\0\r\n]/.test(value.machineId) ||
      !Number.isSafeInteger(value.retirementFloor) || (value.retirementFloor as number) < 0 || !Number.isSafeInteger(value.revision) || (value.revision as number) < 0 || !Array.isArray(value.retained) || value.retained.length > maximumGrants) return refused("a peer record has an unexpected shape")
  const retained = value.retained.map(item => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return refused("a retained grant entry is not an object")
    const entry = item as Record<string, unknown>
    if (!exactKeys(entry, ["grantId", "issuanceOrdinal", "provisionDigest"]) || !Number.isSafeInteger(entry.issuanceOrdinal) || (entry.issuanceOrdinal as number) < 0) return refused("a retained grant entry has an unexpected shape")
    if (typeof entry.grantId !== "string" || Buffer.byteLength(entry.grantId) > 128 || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(entry.grantId)) return refused("a retained grant id is malformed")
    return { grantId: entry.grantId, issuanceOrdinal: entry.issuanceOrdinal as number, provisionDigest: publicationDigest(entry.provisionDigest) }
  })
  if (new Set(retained.map(item => item.grantId)).size !== retained.length) return refused("a peer record retains a grant twice")
  const peer: Peer = { ownerId: ownerIdentifier(value.ownerId), credential: publicationDigest(value.credential), machineId: value.machineId,
    retirementFloor: value.retirementFloor as number, revision: value.revision as number, retained,
    ...(value.lastProof === undefined ? {} : (() => {
      if (!value.lastProof || typeof value.lastProof !== "object" || Array.isArray(value.lastProof)) return refused("a peer record's last proof is not an object")
      const proof = value.lastProof as Record<string, unknown>
      if (!exactKeys(proof, ["requestDigest", "proofDigest"])) return refused("a peer record's last proof has an unexpected shape")
      return { lastProof: { requestDigest: publicationDigest(proof.requestDigest), proofDigest: publicationDigest(proof.proofDigest), retainedGrantIds: retained.map(item => item.grantId).sort() } }
    })()) }
  if ((peer.revision === 0 && (peer.retirementFloor !== 0 || peer.retained.length !== 0 || peer.lastProof !== undefined)) ||
      (peer.revision > 0 && peer.lastProof === undefined) || peer.retained.some(item => item.issuanceOrdinal > peer.retirementFloor)) return refused("a peer record's revision, floor and proof disagree")
  if (peerKeyFor(peer) !== expectedKey || Buffer.byteLength(encodePeer(authorityOwnerId, peer)) > maximumPeerBytes) return refused("a peer record's key or size does not match its file")
  return peer
}

const operationCode = (operations: PublicationProvision["grant"]["operations"]): number =>
  operations.length === 2 ? 3 : operations[0] === "create" ? 1 : 2
const operationsFor = (value: unknown): readonly ("create" | "replace")[] => {
  if (value === 1) return ["create"]
  if (value === 2) return ["replace"]
  if (value === 3) return ["create", "replace"]
  return refused("a grant operation code is unknown")
}
const provisionFromTuple = (value: unknown, ownerId: string, credential: string, includesOwner: boolean): PublicationProvision => {
  if (!Array.isArray(value) || value.length !== (includesOwner ? 8 : 7)) return refused("a provision tuple has the wrong arity")
  const offset = includesOwner ? 1 : 0, ordinal = value[0]
  if (!Number.isSafeInteger(ordinal) || (ordinal as number) < 0) return refused("a provision ordinal is invalid")
  const actualOwner = includesOwner ? ownerIdentifier(value[2]) : ownerId
  const grant = decodePublicationGrant({ ownerId: actualOwner, grantId: value[1], peerMachineId: value[2 + offset], stationId: value[3 + offset],
    generation: value[4 + offset], sourceRoot: value[5 + offset], destinationScope: { kind: "stations-root-children" }, operations: operationsFor(value[6 + offset]) })
  return decodePublicationProvision((ordinal as number) === 0 ? { grant, credential } : { version: 2, issuanceOrdinal: ordinal, grant, credential })
}
const decodeLegacy = (value: Record<string, unknown>): RecordV2 => {
  if (Object.keys(value).length !== 5 || value.version !== 1 || !Array.isArray(value.issued) || !Array.isArray(value.received)) return refused("the legacy authority record has an unexpected shape")
  const ownerId = publicationDigest(value.ownerId), credential = publicationDigest(value.credential)
  const issued = value.issued.map(decodePublicationProvision), received = value.received.map(decodePublicationProvision)
  if (issued.length > maximumGrants || received.length > maximumGrants || issued.some(item => item.grant.ownerId !== ownerId || item.credential !== credential) ||
      [...issued, ...received].some(item => item.version !== undefined || item.issuanceOrdinal !== undefined) ||
      new Set(issued.map(item => item.grant.grantId)).size !== issued.length ||
      new Set(received.map(item => `${item.grant.stationId}\0${item.grant.generation}`)).size !== received.length) return refused("the legacy authority record's grants are inconsistent")
  const peerMap = new Map<string, Peer>()
  for (const item of [...issued, ...received]) {
    const peerKey = `${item.grant.ownerId}\0${item.grant.peerMachineId}\0${item.credential}`
    peerMap.set(peerKey, { machineId: item.grant.peerMachineId, ownerId: item.grant.ownerId, credential: item.credential,
      retirementFloor: 0, retained: [], revision: 0 })
  }
  return { version: 2, ownerId, credential, nextOrdinal: 1, issued, received, peers: [...peerMap.values()] }
}
/* Every peer entry and provision `decode` has produced. They are never
   mutated, and a record rebuilt around unchanged ones re-decodes to those
   same values, so they are taken as they stand: only a new or changed entry
   pays for field-by-field validation. Cross-entry checks still run whole. */
const decodedPeers = new WeakSet<object>(), decodedProvisions = new WeakSet<object>()
const decodeProvisionOnce = (value: unknown): PublicationProvision => {
  if (typeof value === "object" && value !== null && decodedProvisions.has(value)) return value as PublicationProvision
  const provision = decodePublicationProvision(value)
  decodedProvisions.add(provision)
  return provision
}
const decode = (value: unknown, recoveringPeerKey?: string): RecordV2 => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return refused("the authority record is not an object")
  const raw = value as Record<string, unknown>
  if (raw.version === 1) return decodeLegacy(raw)
  const allowed = ["version", "ownerId", "credential", "nextOrdinal", "issued", "received", "peers", ...(Object.hasOwn(raw, "transaction") ? ["transaction"] : [])]
  if (Object.keys(raw).length !== allowed.length || allowed.some(key => !Object.hasOwn(raw, key)) || raw.version !== 2 ||
      !Number.isSafeInteger(raw.nextOrdinal) || (raw.nextOrdinal as number) < 1 || !Array.isArray(raw.issued) || !Array.isArray(raw.received) || !Array.isArray(raw.peers) ||
      raw.issued.length > maximumGrants || raw.received.length > maximumGrants || raw.peers.length > maximumPeers) return refused("the authority record has an unexpected shape")
  const ownerId = publicationDigest(raw.ownerId), credential = publicationDigest(raw.credential), issued = raw.issued.map(decodeProvisionOnce), received = raw.received.map(decodeProvisionOnce)
  if (issued.some(item => item.grant.ownerId !== ownerId || item.credential !== credential) || new Set(issued.map(item => item.grant.grantId)).size !== issued.length ||
      new Set(received.map(item => `${item.grant.stationId}:${item.grant.generation}`)).size !== received.length ||
      issued.some(item => item.issuanceOrdinal !== undefined && item.issuanceOrdinal >= (raw.nextOrdinal as number))) return refused("the authority record's grants are inconsistent")
  const peers = raw.peers.map((item): Peer => {
    if (decodedPeers.has(item)) return item as Peer
    if (!item || typeof item !== "object" || Array.isArray(item)) return refused("a peer entry is not an object")
    const peer = item as Record<string, unknown>, keys = ["machineId", "ownerId", "credential", "retirementFloor", "retained", "revision", ...(Object.hasOwn(peer, "lastProof") ? ["lastProof"] : [])]
    if (Object.keys(peer).length !== keys.length || keys.some(key => !Object.hasOwn(peer, key)) || typeof peer.machineId !== "string" || !peer.machineId ||
        !Number.isSafeInteger(peer.retirementFloor) || (peer.retirementFloor as number) < 0 || !Number.isSafeInteger(peer.revision) || (peer.revision as number) < 0 || !Array.isArray(peer.retained)) return refused("a peer entry has an unexpected shape")
    if (peer.retained.length > maximumGrants) return refused("a peer entry retains more grants than the authority allows")
    const retained = peer.retained.map(item => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return refused("a retained grant entry is not an object")
      const value = item as Record<string, unknown>
      if (Object.keys(value).sort().join(",") !== "grantId,issuanceOrdinal,provisionDigest" || typeof value.grantId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(value.grantId) ||
          !Number.isSafeInteger(value.issuanceOrdinal) || (value.issuanceOrdinal as number) < 0) return refused("a retained grant entry has an unexpected shape")
      return { grantId: value.grantId, issuanceOrdinal: value.issuanceOrdinal as number, provisionDigest: publicationDigest(value.provisionDigest) }
    }), lastProof = peer.lastProof === undefined ? undefined : (() => {
      if (!peer.lastProof || typeof peer.lastProof !== "object" || Array.isArray(peer.lastProof)) return refused("a peer entry's last proof is not an object")
      const proof = peer.lastProof as Record<string, unknown>
      if (Object.keys(proof).sort().join(",") !== "proofDigest,requestDigest,retainedGrantIds" || !Array.isArray(proof.retainedGrantIds) || proof.retainedGrantIds.length > maximumGrants) return refused("a peer entry's last proof has an unexpected shape")
      const retainedGrantIds = proof.retainedGrantIds.map(id => { if (typeof id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id)) return refused("a retained grant id is malformed"); return id })
      if (new Set(retainedGrantIds).size !== retainedGrantIds.length) return refused("a last proof retains a grant twice")
      return { requestDigest: publicationDigest(proof.requestDigest), proofDigest: publicationDigest(proof.proofDigest), retainedGrantIds }
    })()
    if (new Set(retained.map(item => item.grantId)).size !== retained.length) return refused("a peer entry retains a grant twice")
    const decoded: Peer = { machineId: peer.machineId, ownerId: ownerIdentifier(peer.ownerId), credential: publicationDigest(peer.credential), retirementFloor: peer.retirementFloor as number,
      retained, revision: peer.revision as number, ...(lastProof ? { lastProof } : {}) }
    decodedPeers.add(decoded)
    return decoded
  })
  if (new Set(peers.map(peer => `${peer.ownerId}:${peer.machineId}:${peer.credential}`)).size !== peers.length) return refused("two peer entries share one identity")
  let transaction: Transaction | undefined
  if (raw.transaction !== undefined) {
    const tx = raw.transaction as Record<string, unknown>
    if (!tx || typeof tx !== "object" || Array.isArray(tx) || typeof tx.machineId !== "string") return refused("the pending transaction is not an object")
    transaction = { machineId: tx.machineId, ...decodePublicationAuthorityReconciliation(Object.fromEntries(Object.entries(tx).filter(([key]) => key !== "machineId"))) }
  }
  for (const provision of received) {
    const peer = peers.find(item => item.ownerId === provision.grant.ownerId && item.machineId === provision.grant.peerMachineId && item.credential === provision.credential)
    if (!peer || peer.credential !== provision.credential) return refused("a received grant names no registered peer")
    if (recoveringPeerKey === peerKeyFor(peer)) continue
    if (!(provision.issuanceOrdinal === undefined && peer.revision === 0) && (provision.issuanceOrdinal ?? 0) <= peer.retirementFloor &&
        !peer.retained.some(item => item.grantId === provision.grant.grantId && item.issuanceOrdinal === (provision.issuanceOrdinal ?? 0) && item.provisionDigest === publicationHash(provision))) return refused("a received grant below its peer's retirement floor is not retained")
  }
  if (transaction) {
    const inventory = issued.filter(item => item.grant.peerMachineId === transaction.machineId && (item.issuanceOrdinal ?? 0) <= transaction.issuanceCutoff).map(publicationProvisionDescriptor)
    if (transaction.issuanceCutoff >= (raw.nextOrdinal as number) || publicationHash(inventory) !== transaction.inventoryDigest ||
        transaction.peerRevision !== (peers.find(peer => peer.machineId === transaction!.machineId && peer.ownerId === ownerId)?.revision ?? 0) + 1) return refused("the pending transaction disagrees with the record")
  }
  return Object.freeze({ version: 2, ownerId, credential, nextOrdinal: raw.nextOrdinal as number, issued: Object.freeze(issued), received: Object.freeze(received), peers: Object.freeze(peers), ...(transaction ? { transaction } : {}) })
}

type PeerImage = { readonly key: string; readonly text: string; readonly hash: string; readonly peer: Peer }
/* Records are immutable values, so a record's images and grant text are
   computed once per record rather than once per comparison. */
const recordImages = new WeakMap<RecordV2, readonly PeerImage[]>(), recordTexts = new WeakMap<RecordV2, string>(), recordHashes = new WeakMap<RecordV2, string>()
const imagesOfPeers = new WeakMap<Peer, { readonly authorityOwnerId: string; readonly image: PeerImage }>()
const peerImages = (record: RecordV2): readonly PeerImage[] => {
  const known = recordImages.get(record)
  if (known !== undefined) return known
  const images = record.peers.map(peer => {
    const standing = imagesOfPeers.get(peer)
    if (standing !== undefined && standing.authorityOwnerId === record.ownerId) return standing.image
    const key = peerKeyFor(peer), text = encodePeer(record.ownerId, peer)
    if (Buffer.byteLength(text) > maximumPeerBytes) return refused("a peer image exceeds its size bound")
    const image = { key, text, hash: bytesHash(text), peer }
    imagesOfPeers.set(peer, { authorityOwnerId: record.ownerId, image })
    return image
  })
  recordImages.set(record, images)
  return images
}
const assertRecordRole = (record: RecordV2, machineId: string): RecordV2 => {
  if (machineId === "local" ? record.received.length !== 0 || record.peers.some(peer => peer.ownerId !== record.ownerId || peer.credential !== record.credential) :
      record.issued.length !== 0 || record.received.some(item => item.grant.peerMachineId !== machineId) || record.peers.some(peer => peer.machineId !== machineId)) return refused("the authority record does not fit this machine's role")
  return record
}
const encodeGrantV3 = (record: RecordV2): string => {
  const known = recordTexts.get(record)
  if (known !== undefined) return known
  const images = peerImages(record), index = new Map(images.map((image, position) => [image.key, position]))
  const tuple = (provision: PublicationProvision): readonly unknown[] => {
    const key = peerKeyFor({ ownerId: provision.grant.ownerId, machineId: provision.grant.peerMachineId, credential: provision.credential })
    const peerIndex = index.get(key)
    if (peerIndex === undefined) return refused("a grant names a peer the record does not hold")
    return [provision.issuanceOrdinal ?? 0, provision.grant.grantId, peerIndex, provision.grant.stationId, provision.grant.generation,
      provision.grant.sourceRoot, operationCode(provision.grant.operations)]
  }
  const text = JSON.stringify({ version: 3, ownerId: record.ownerId, credential: record.credential, nextOrdinal: record.nextOrdinal,
    peers: images.map(image => [image.key, image.hash]), issued: record.issued.map(tuple), received: record.received.map(tuple) })
  if (Buffer.byteLength(text) > maximumBytes) throw new Error("Publication authority capacity exhausted.")
  recordTexts.set(record, text)
  return text
}
const grantHashOf = (record: RecordV2): string => {
  const known = recordHashes.get(record)
  if (known !== undefined) return known
  const hash = bytesHash(encodeGrantV3(record))
  recordHashes.set(record, hash)
  return hash
}
const decodeGrantV3 = (raw: unknown, peers: readonly Peer[], roleMachineId: string, recoveringPeerKey?: string): RecordV2 => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return refused("the v3 authority record is not an object")
  const value = raw as Record<string, unknown>
  if (!exactKeys(value, ["version", "ownerId", "credential", "nextOrdinal", "peers", "issued", "received"]) || value.version !== 3 ||
      !Number.isSafeInteger(value.nextOrdinal) || (value.nextOrdinal as number) < 1 || !Array.isArray(value.peers) || !Array.isArray(value.issued) || !Array.isArray(value.received) ||
      value.peers.length !== peers.length || value.peers.length > maximumPeers || value.issued.length > maximumGrants || value.received.length > maximumGrants) return refused("the v3 authority record has an unexpected shape")
  const ownerId = publicationDigest(value.ownerId), credential = publicationDigest(value.credential)
  const tuple = (item: unknown): PublicationProvision => {
    if (!Array.isArray(item) || item.length !== 7 || !Number.isSafeInteger(item[0]) || (item[0] as number) < 0 || !Number.isSafeInteger(item[2]) || (item[2] as number) < 0 ||
        typeof item[4] !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/.test(item[4])) return refused("a v3 grant tuple has an unexpected shape")
    const peer = peers[item[2] as number]
    if (!peer) return refused("a v3 grant tuple names a peer index the record does not hold")
    return provisionFromTuple([item[0], item[1], peer.ownerId, peer.machineId, item[3], item[4], item[5], item[6]], ownerId, peer.credential, true)
  }
  const issued = value.issued.map(tuple), received = value.received.map(tuple)
  if (issued.some(item => item.grant.ownerId !== ownerId || item.credential !== credential) ||
      (roleMachineId === "local" ? peers.some(peer => peer.ownerId !== ownerId || peer.credential !== credential) : peers.some(peer => peer.machineId !== roleMachineId)) ||
      (roleMachineId === "local" ? received.length !== 0 : issued.length !== 0 || received.some(item => item.grant.peerMachineId !== roleMachineId)) ||
      new Set(issued.map(item => item.grant.grantId)).size !== issued.length ||
      new Set(received.map(item => `${item.grant.stationId}\0${item.grant.generation}`)).size !== received.length ||
      issued.some(item => item.issuanceOrdinal !== undefined && item.issuanceOrdinal >= (value.nextOrdinal as number))) return refused("the v3 authority record's grants are inconsistent")
  const normalized: RecordV2 = { version: 2, ownerId, credential, nextOrdinal: value.nextOrdinal as number, issued, received, peers }
  return decode(normalized, recoveringPeerKey)
}

export const openSourcePublicationAuthority = async (options: { runtime: DaemonRuntime; stateDirectory: string; machineId: string; limits?: { grants?: number }; write?: typeof writeOwnerFile }) => {
  const limit = options.limits?.grants ?? maximumGrants
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > maximumGrants) throw new Error("Invalid publication authority capacity.")
  const path = join(options.stateDirectory, "source-publication-authority.json"), peerDirectory = join(options.stateDirectory, "source-publication-authority-peers"),
    pendingPath = join(options.stateDirectory, "source-publication-authority.pending.json"), filesystem = openStationSourceFilesystem()
  const ownerScope = options.runtime.scope("services")
  let fenced = false, rootKey: string | undefined, peerRootKey: string | undefined, active: Promise<unknown> | undefined, stopping: Promise<void> | undefined, record!: RecordV2
  const started = Promise.withResolvers<void>(); void started.promise.catch(() => {})
  ownerScope.own(() => stopping ??= (async () => { await started.promise.catch(() => {}); await active?.catch(() => {}); filesystem.close(); if (rootKey) liveOwners.delete(rootKey) })())
  const close = () => ownerScope.close()
  const assertOpen = () => { if (!ownerScope.accepting || fenced) throw new Error("Publication authority is closed or needs restart reconciliation.") }
  const identity = async () => { const stat = await lstat(options.stateDirectory, { bigint: true }); if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== BigInt(process.getuid!()) || (stat.mode & 0o777n) !== 0o700n) return refused("the state directory is not a private directory owned by this user"); return `${stat.dev}:${stat.ino}` }
  const peerIdentity = async () => { const stat = await lstat(peerDirectory, { bigint: true }); if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== BigInt(process.getuid!()) || (stat.mode & 0o777n) !== 0o700n) return refused("the peer directory is not a private directory owned by this user"); return `${stat.dev}:${stat.ino}` }
  const guard = async () => { try { if (await identity() !== rootKey) return refused("the state directory identity changed") } catch (error) { fenced = true; throw error } }
  const guardPeer = async () => { const current = await peerIdentity(); if (peerRootKey === undefined) peerRootKey = current; else if (current !== peerRootKey) return refused("the peer directory identity changed") }
  const durableWrite = async (target: string, contents: string, mode: number) => {
    const rootNames = await boundedMatchingNames(options.stateDirectory, 3, name => name.startsWith("source-publication-authority"))
    if (rootNames.some(name => name !== "source-publication-authority.json" && name !== "source-publication-authority.pending.json" &&
        name !== "source-publication-authority-peers" && !/^source-publication-authority(?:\.pending)?\.json\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/.test(name))) return refused("the state directory holds a foreign authority file")
    if (rootNames.some(name => /^source-publication-authority(?:\.pending)?\.json\..+\.tmp$/.test(name))) return refused("an authority temporary file is still pending")
    const peerExists = await lstat(peerDirectory).then(() => true).catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return false; throw error })
    if (peerExists) {
      await guardPeer()
      const peerNames = await boundedNames(peerDirectory, maximumPeers + 2)
      if (peerNames.some(name => /^[0-9a-f]{64}\.json\..+\.tmp$/.test(name))) return refused("a peer temporary file is still pending")
    }
    await (options.write ?? writeOwnerFile)(target, contents, mode)
  }
  const clearPending = async (expectedText: string) => {
    const captured = await lstat(pendingPath, { bigint: true })
    const bytes = await readStableRegularFile({ path: pendingPath, maximumSize: maximumPendingBytes,
      accepts: stat => stat.uid === process.getuid!() && (stat.mode & 0o777) === 0o600 && stat.nlink === 1,
      refused: () => new Error("The publication authority intent changed before clear.") })
    if (new TextDecoder("utf-8", { fatal: true }).decode(bytes) !== expectedText) return refused("the pending intent changed before clear")
    const confirmed = await readStableRegularFile({ path: pendingPath, maximumSize: maximumPendingBytes,
      accepts: stat => stat.uid === process.getuid!() && (stat.mode & 0o777) === 0o600 && stat.nlink === 1,
      refused: () => new Error("The publication authority intent changed before clear.") })
    if (new TextDecoder("utf-8", { fatal: true }).decode(confirmed) !== expectedText) return refused("the pending intent changed before clear")
    const current = await lstat(pendingPath, { bigint: true })
    if (captured.dev !== current.dev || captured.ino !== current.ino || captured.uid !== current.uid || captured.mode !== current.mode || captured.size !== current.size) return refused("the pending intent file changed before clear")
    await unlink(pendingPath); await syncOwnerDirectory(options.stateDirectory)
  }
  const encodedBytes = (value: RecordV2) => Buffer.byteLength(encodeGrantV3(value))
  const assertRecoveryCapacity = (value: RecordV2) => {
    if (encodedBytes(value) > maximumBytes || peerImages(value).some(image => Buffer.byteLength(image.text) > maximumPeerBytes)) {
      throw new Error("Publication authority capacity exhausted while reserving recovery proof space.")
    }
  }
  type DurableTransition = { readonly operation: "issue" | "accept"; readonly peer: Peer; readonly provision: PublicationProvision } |
    { readonly operation: "local-commit" | "remote-proof"; readonly peer: Peer; readonly request: PublicationAuthorityReconciliation } |
    { readonly operation: "register-owner"; readonly peer: Peer; readonly registration: PublicationOwnerRegistration }
  const persist = async (next: RecordV2, reserveRecovery = false, transition?: DurableTransition) => {
    const normalized = decode(next)
    const images = peerImages(normalized), text = encodeGrantV3(normalized)
    if (Buffer.byteLength(text) > maximumBytes) throw new Error("Publication authority capacity exhausted.")
    if (reserveRecovery) assertRecoveryCapacity(normalized)
    try {
      await guard()
      if (!transition && normalized.transaction && record && encodeGrantV3(record) === text) {
        const { machineId, ...request } = normalized.transaction
        const pending = JSON.stringify(toPreRenameSpelling({ version: 1, kind: "prepared", authorityOwnerId: normalized.ownerId,
          peerKey: peerKeyFor({ ownerId: normalized.ownerId, machineId, credential: normalized.credential }), machineId, request }))
        if (Buffer.byteLength(pending) > maximumPendingBytes) return refused("the pending intent exceeds its size bound")
        await durableWrite(pendingPath, pending, 0o600)
        await guard(); record = normalized; return
      }
      await mkdir(peerDirectory, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => { if (error.code !== "EEXIST") throw error })
      await guardPeer()
      const directoryStat = await lstat(peerDirectory, { bigint: true })
      if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink() || directoryStat.uid !== BigInt(process.getuid!()) || (directoryStat.mode & 0o777n) !== 0o700n) return refused("the peer directory is not a private directory owned by this user")
      if (transition) {
        const afterImage = images.find(image => image.key === peerKeyFor(transition.peer)) ?? refused("the transition's peer has no image")
        const beforePeer = record?.peers?.find(peer => peerKeyFor(peer) === afterImage.key)
        const beforePeerHash = beforePeer ? bytesHash(encodePeer(normalized.ownerId, beforePeer)) : null
        const beforeGrantHash = record ? grantHashOf(record) : grantHashOf(normalized)
        const transitionPayload = "provision" in transition ? { provision: transition.provision } : "request" in transition ? { request: transition.request } : { registration: transition.registration }
        const pending = JSON.stringify(toPreRenameSpelling({ version: 1, kind: "applying", authorityOwnerId: normalized.ownerId, operation: transition.operation,
          beforeGrantHash, afterGrantHash: grantHashOf(normalized), peerKey: afterImage.key, machineId: transition.peer.machineId,
          ...transitionPayload,
          nextPeer: JSON.parse(afterImage.text), beforePeer: beforePeer ? JSON.parse(encodePeer(normalized.ownerId, beforePeer)) : null, beforePeerHash, afterPeerHash: afterImage.hash }))
        if (Buffer.byteLength(pending) > maximumPendingBytes) return refused("the pending intent exceeds its size bound")
        await durableWrite(pendingPath, pending, 0o600)
      }
      const standing = new Map(record === undefined ? [] : peerImages(record).map(image => [image.key, image]))
      for (const image of images) {
        const existing = standing.get(image.key)
        const existingText = existing === undefined ? undefined : record!.ownerId === normalized.ownerId ? existing.text : encodePeer(normalized.ownerId, existing.peer)
        if (existingText !== image.text) {
          await durableWrite(join(peerDirectory, `${image.key}.json`), image.text, 0o600)
        }
      }
      await durableWrite(path, text, 0o600)
      if (transition) {
        const afterImage = images.find(image => image.key === peerKeyFor(transition.peer))!
        const beforePeer = record?.peers?.find(peer => peerKeyFor(peer) === afterImage.key)
        const transitionPayload = "provision" in transition ? { provision: transition.provision } : "request" in transition ? { request: transition.request } : { registration: transition.registration }
        const expectedPending = JSON.stringify(toPreRenameSpelling({ version: 1, kind: "applying", authorityOwnerId: normalized.ownerId, operation: transition.operation,
          beforeGrantHash: record ? grantHashOf(record) : grantHashOf(normalized), afterGrantHash: grantHashOf(normalized), peerKey: afterImage.key,
          machineId: transition.peer.machineId, ...transitionPayload, nextPeer: JSON.parse(afterImage.text),
          beforePeer: beforePeer ? JSON.parse(encodePeer(normalized.ownerId, beforePeer)) : null,
          beforePeerHash: beforePeer ? bytesHash(encodePeer(normalized.ownerId, beforePeer)) : null, afterPeerHash: afterImage.hash }))
        await clearPending(expectedPending)
      }
      else if (normalized.transaction) {
        const { machineId, ...request } = normalized.transaction
        const pending = JSON.stringify(toPreRenameSpelling({ version: 1, kind: "prepared", authorityOwnerId: normalized.ownerId, peerKey: peerKeyFor({ ownerId: normalized.ownerId, machineId, credential: normalized.credential }), machineId, request }))
        if (Buffer.byteLength(pending) > maximumPendingBytes) return refused("the pending intent exceeds its size bound")
        await durableWrite(pendingPath, pending, 0o600)
      }
      await guard()
      await guardPeer()
    }
    catch (error) { fenced = true; throw error }
    record = normalized
  }
  const serialize = <T>(run: () => Promise<T>): Promise<T> => { try { assertOpen() } catch (error) { return Promise.reject(error) }; if (active) return Promise.reject(new Error("Publication authority is busy; retry.")); const result = (async () => { await guard(); assertOpen(); return run() })(); active = result; void result.then(() => { active = undefined }, () => { active = undefined }); return result }
  const migrateLegacy = async (legacyText: string, next: RecordV2) => {
    const images = peerImages(next), afterText = encodeGrantV3(next)
    const pending = JSON.stringify(toPreRenameSpelling({ version: 1, kind: "applying", authorityOwnerId: next.ownerId, operation: "migrate",
      beforeGrantHash: bytesHash(legacyText), afterGrantHash: bytesHash(afterText) }))
    if (Buffer.byteLength(pending) > maximumPendingBytes) return refused("the migration intent exceeds its size bound")
    await mkdir(peerDirectory, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => { if (error.code !== "EEXIST") throw error })
    await guardPeer()
    const metadata = await lstat(peerDirectory, { bigint: true })
    if (!metadata.isDirectory() || metadata.isSymbolicLink() || metadata.uid !== BigInt(process.getuid!()) || (metadata.mode & 0o777n) !== 0o700n) return refused("the peer directory is not a private directory owned by this user")
    const existingNames = await boundedNames(peerDirectory, maximumPeers + 1), expectedNames = images.map(image => `${image.key}.json`)
    if (existingNames.some(name => !expectedNames.includes(name))) return refused("the peer directory holds a file the migration does not expect")
    for (const name of existingNames) {
      const image = images.find(candidate => `${candidate.key}.json` === name)!
      const bytes = await readStableRegularFile({ path: join(peerDirectory, name), maximumSize: maximumPeerBytes,
        accepts: stat => stat.uid === process.getuid!() && (stat.mode & 0o777) === 0o600 && stat.nlink === 1,
        refused: () => new Error("The source publication peer authority file is invalid.") })
      if (new TextDecoder("utf-8", { fatal: true }).decode(bytes) !== image.text) return refused("a peer file differs from its migrated image")
    }
    await durableWrite(pendingPath, pending, 0o600)
    for (const image of images) await durableWrite(join(peerDirectory, `${image.key}.json`), image.text, 0o600)
    await durableWrite(path, afterText, 0o600)
    await clearPending(pending)
    record = decode(next)
  }
  try {
    const key = await identity(); if (liveOwners.has(key)) throw new Error("Publication authority already has a live owner.")
    filesystem.openRoot(options.stateDirectory); rootKey = key; liveOwners.add(key)
    const rootNames = await boundedMatchingNames(options.stateDirectory, 4, name => name.startsWith("source-publication-authority"))
    if (rootNames.some(name => name !== "source-publication-authority.json" && name !== "source-publication-authority.pending.json" &&
        name !== "source-publication-authority-peers" && !/^source-publication-authority(?:\.pending)?\.json\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/.test(name))) return refused("the state directory holds a foreign authority file")
    const ownedTemps = rootNames.filter(name => /^source-publication-authority(?:\.pending)?\.json\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/.test(name))
    const existingPeerDirectory = await lstat(peerDirectory).then(() => true).catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return false; throw error })
    if (existingPeerDirectory) await guardPeer()
    const peerTempNames = existingPeerDirectory ? (await boundedNames(peerDirectory, maximumPeers + 2)).filter(name => /^[0-9a-f]{64}\.json\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/.test(name)) : []
    if (ownedTemps.length + peerTempNames.length > 1) return refused("more than one temporary file survived")
    let rootTempEvidence: { path: string; targetName: string; temporaryHash: string; standingHash: string; identical: boolean } | undefined
    let peerTempEvidence: { path: string; targetPath: string; temporaryHash: string; standingHash: string | null; name: string } | undefined
    for (const name of ownedTemps) {
      const targetName = name.startsWith("source-publication-authority.pending") ? "source-publication-authority.pending.json" : "source-publication-authority.json"
      const temporary = await readStableRegularFile({ path: join(options.stateDirectory, name), maximumSize: targetName.includes("pending") ? maximumPendingBytes : maximumBytes,
        accepts: stat => stat.uid === process.getuid!() && (stat.mode & 0o777) === 0o600 && stat.nlink === 1, refused: () => new Error(`Unresolved publication authority temporary evidence: ${name}`) })
      const standing = await readStableRegularFile({ path: join(options.stateDirectory, targetName), maximumSize: targetName.includes("pending") ? maximumPendingBytes : maximumBytes,
        accepts: stat => stat.uid === process.getuid!() && (stat.mode & 0o777) === 0o600 && stat.nlink === 1, refused: () => new Error(`Unresolved publication authority temporary evidence: ${name}`) })
      rootTempEvidence = { path: join(options.stateDirectory, name), targetName, temporaryHash: bytesHash(temporary), standingHash: bytesHash(standing),
        identical: temporary.byteLength === standing.byteLength && timingSafeEqual(Buffer.from(temporary), Buffer.from(standing)) }
    }
    const exists = await lstat(path).then(() => true).catch(error => { if ((error as NodeJS.ErrnoException).code === "ENOENT") return false; throw error })
    let legacy = false, legacyText: string | undefined
    if (exists) {
      const bytes = await readStableRegularFile({ path, maximumSize: maximumBytes, accepts: stat => stat.uid === process.getuid!() && (stat.mode & 0o777) === 0o600 && stat.nlink === 1, refused: () => new Error("The source publication authority file is invalid.") })
      const rawText = new TextDecoder("utf-8", { fatal: true }).decode(bytes), raw = fromPreRenameSpelling(JSON.parse(rawText)) as Record<string, any>
      legacy = raw?.version === 1
      if (legacy) legacyText = rawText
      if (raw?.version === 2) return refused("a version 2 authority file cannot be opened")
      const pendingExists = await lstat(pendingPath).then(() => true).catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return false; throw error })
      let pendingRaw: Record<string, unknown> | undefined, pendingText: string | undefined
      if (pendingExists) {
        const pendingBytes = await readStableRegularFile({ path: pendingPath, maximumSize: maximumPendingBytes,
          accepts: stat => stat.uid === process.getuid!() && (stat.mode & 0o777) === 0o600 && stat.nlink === 1,
          refused: () => new Error("The source publication pending authority file is invalid.") })
        pendingText = new TextDecoder("utf-8", { fatal: true }).decode(pendingBytes)
        const parsedPending = JSON.parse(pendingText) as Record<string, unknown>
        if (JSON.stringify(parsedPending) !== pendingText) return refused("the pending intent is not canonical JSON")
        pendingRaw = fromPreRenameSpelling(parsedPending) as Record<string, unknown>
      }
      if (peerTempNames.length === 1) {
        const name = peerTempNames[0]!, match = /^([0-9a-f]{64})\.json\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/.exec(name)
        if (!match || pendingRaw?.kind !== "applying" || pendingRaw.peerKey !== match[1] || typeof pendingRaw.afterPeerHash !== "string") return refused("a peer temporary file has no matching pending intent")
        const temporaryPath = join(peerDirectory, name), standingPath = join(peerDirectory, `${match[1]}.json`)
        const temporary = await readStableRegularFile({ path: temporaryPath, maximumSize: maximumPeerBytes,
          accepts: stat => stat.uid === process.getuid!() && (stat.mode & 0o777) === 0o600 && stat.nlink === 1,
          refused: () => new Error(`Unresolved publication authority temporary evidence: ${name}`) })
        const standingExists = await lstat(standingPath).then(() => true).catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return false; throw error })
        const standingHash = standingExists ? bytesHash(await readStableRegularFile({ path: standingPath, maximumSize: maximumPeerBytes,
          accepts: stat => stat.uid === process.getuid!() && (stat.mode & 0o777) === 0o600 && stat.nlink === 1,
          refused: () => new Error(`Unresolved publication authority temporary evidence: ${name}`) })) : null
        peerTempEvidence = { path: temporaryPath, targetPath: standingPath, temporaryHash: bytesHash(temporary), standingHash, name }
      }
      if (raw?.version === 3) {
        const canonicalRoot = JSON.stringify({ version: raw.version, ownerId: raw.ownerId, credential: raw.credential, nextOrdinal: raw.nextOrdinal,
          peers: raw.peers, issued: raw.issued, received: raw.received })
        if (canonicalRoot !== rawText) return refused("the authority file is not canonical JSON")
        await guardPeer()
        if (!Array.isArray(raw.peers) || raw.peers.length > maximumPeers) return refused("the authority file's peer manifest has an unexpected shape")
        const names = await boundedNames(peerDirectory, maximumPeers + 1)
        const expectedNames = raw.peers.map((entry: unknown) => {
          if (!Array.isArray(entry) || entry.length !== 2 || !/^[0-9a-f]{64}$/.test(entry[0]) || !/^[0-9a-f]{64}$/.test(entry[1])) return refused("a peer manifest entry is malformed")
          return `${entry[0]}.json`
        })
        const applyingName = pendingRaw?.kind === "applying" && typeof pendingRaw.peerKey === "string" ? `${pendingRaw.peerKey}.json` : undefined
        if (names.some(name => !expectedNames.includes(name) && name !== applyingName && name !== peerTempEvidence?.name) ||
            names.length > expectedNames.length + (applyingName && !expectedNames.includes(applyingName) ? 1 : 0) + (peerTempEvidence ? 1 : 0)) return refused("the peer directory holds files the manifest does not name")
        const peers: Peer[] = []
        for (let index = 0; index < raw.peers.length; index++) {
          const [peerKey, peerHash] = raw.peers[index]
          const peerBytes = await readStableRegularFile({ path: join(peerDirectory, `${peerKey}.json`), maximumSize: maximumPeerBytes,
            accepts: stat => stat.uid === process.getuid!() && (stat.mode & 0o777) === 0o600 && stat.nlink === 1,
            refused: () => new Error("The source publication peer authority file is invalid.") })
          const peerText = new TextDecoder("utf-8", { fatal: true }).decode(peerBytes)
          const acceptedAfter = pendingRaw?.kind === "applying" && pendingRaw.peerKey === peerKey && pendingRaw.afterPeerHash === bytesHash(peerText)
          if (bytesHash(peerText) !== peerHash && !acceptedAfter) return refused("a peer file's hash differs from the manifest's")
          const decodedPeer = decodePeer(JSON.parse(peerText), publicationDigest(raw.ownerId), peerKey)
          if (encodePeer(publicationDigest(raw.ownerId), decodedPeer) !== peerText) return refused("a peer file is not canonical")
          peers.push(decodedPeer)
        }
        record = decodeGrantV3(raw, peers, options.machineId, pendingRaw?.kind === "applying" && typeof pendingRaw.peerKey === "string" ? pendingRaw.peerKey : undefined)
      } else record = decode(raw)
      if (legacy && (options.machineId === "local" ? record.received.length !== 0 : record.issued.length !== 0 || record.received.some(item => item.grant.peerMachineId !== options.machineId))) return refused("the legacy record does not fit this machine's role")
      if (rootTempEvidence?.identical && !pendingRaw) {
        await cleanupProvedTemporary(rootTempEvidence.path, join(options.stateDirectory, rootTempEvidence.targetName), options.stateDirectory, rootTempEvidence.temporaryHash, rootTempEvidence.standingHash); rootTempEvidence = undefined
      } else if (rootTempEvidence && !rootTempEvidence.identical && (rootTempEvidence.targetName !== "source-publication-authority.json" || pendingRaw?.kind !== "applying" ||
          pendingRaw.beforeGrantHash !== rootTempEvidence.standingHash || pendingRaw.afterGrantHash !== rootTempEvidence.temporaryHash)) return refused("the surviving temporary file matches no pending intent")
      if (pendingRaw) {
        if (pendingRaw.kind === "applying" && pendingRaw.operation === "migrate") {
          if (!exactKeys(pendingRaw, ["version", "kind", "authorityOwnerId", "operation", "beforeGrantHash", "afterGrantHash"]) || pendingRaw.version !== 1 ||
              pendingRaw.authorityOwnerId !== record.ownerId || typeof pendingRaw.beforeGrantHash !== "string" || typeof pendingRaw.afterGrantHash !== "string") return refused("the migration intent has an unexpected shape")
          if (raw.version === 1) {
            if (bytesHash(rawText) !== pendingRaw.beforeGrantHash || grantHashOf(record) !== pendingRaw.afterGrantHash) return refused("the migration intent's hashes differ from the files")
            if (rootTempEvidence) { await cleanupProvedTemporary(rootTempEvidence.path, path, options.stateDirectory, rootTempEvidence.temporaryHash, rootTempEvidence.standingHash); rootTempEvidence = undefined }
            await migrateLegacy(rawText, record); legacy = false
          } else {
            if (raw.version !== 3 || bytesHash(rawText) !== pendingRaw.afterGrantHash) return refused("the migrated authority file's hash differs from the intent's")
            if (rootTempEvidence) {
              if (!rootTempEvidence.identical) return refused("the surviving temporary file differs from the migrated file")
              await cleanupProvedTemporary(rootTempEvidence.path, path, options.stateDirectory, rootTempEvidence.temporaryHash, rootTempEvidence.standingHash); rootTempEvidence = undefined
            }
            if (peerTempEvidence) return refused("a peer temporary file survived a migration")
            for (const entry of raw.peers as readonly [string, string][]) await syncProvedFile(join(peerDirectory, `${entry[0]}.json`), peerDirectory, entry[1], maximumPeerBytes)
            await syncProvedFile(path, options.stateDirectory, pendingRaw.afterGrantHash, maximumBytes)
            await clearPending(pendingText!)
          }
          await guard()
        } else if (pendingRaw.kind === "applying") {
          const operation = pendingRaw.operation
          if ((operation !== "issue" && operation !== "accept" && operation !== "local-commit" && operation !== "remote-proof" && operation !== "register-owner") ||
              !exactKeys(pendingRaw, ["version", "kind", "authorityOwnerId", "operation", "beforeGrantHash", "afterGrantHash", "peerKey", "machineId",
                operation === "issue" || operation === "accept" ? "provision" : operation === "register-owner" ? "registration" : "request", "nextPeer", "beforePeer", "beforePeerHash", "afterPeerHash"]) ||
              pendingRaw.version !== 1 || pendingRaw.authorityOwnerId !== record.ownerId || typeof pendingRaw.peerKey !== "string" || typeof pendingRaw.machineId !== "string" ||
              typeof pendingRaw.beforeGrantHash !== "string" || typeof pendingRaw.afterGrantHash !== "string" || typeof pendingRaw.afterPeerHash !== "string") return refused("the applying intent has an unexpected shape")
          if ((options.machineId === "local") !== (operation === "issue" || operation === "local-commit") || operation === "register-owner" && options.machineId === "local") return refused("the applying intent's operation does not fit this machine's role")
          const nextPeer = decodePeer(pendingRaw.nextPeer, record.ownerId, pendingRaw.peerKey)
          if (nextPeer.machineId !== pendingRaw.machineId || bytesHash(encodePeer(record.ownerId, nextPeer)) !== pendingRaw.afterPeerHash) return refused("the applying intent's next peer differs from its hash")
          const declaredBefore = pendingRaw.beforePeer === null ? undefined : decodePeer(pendingRaw.beforePeer, record.ownerId, pendingRaw.peerKey)
          if ((declaredBefore ? bytesHash(encodePeer(record.ownerId, declaredBefore)) : null) !== pendingRaw.beforePeerHash ||
              (declaredBefore && (declaredBefore.ownerId !== nextPeer.ownerId || declaredBefore.credential !== nextPeer.credential || declaredBefore.machineId !== nextPeer.machineId))) return refused("the applying intent's before peer differs from its hash")
          let validatedRequest: PublicationAuthorityReconciliation | undefined
          let validatedProvision: PublicationProvision | undefined
          let validatedRegistration: PublicationOwnerRegistration | undefined
          if (operation === "local-commit" || operation === "remote-proof") {
            validatedRequest = decodePublicationAuthorityReconciliation(pendingRaw.request)
            const retainedGrantIds = nextPeer.retained.map(item => item.grantId).sort()
            const expectedProof = publicationHash({ ...validatedRequest, retainedGrantIds })
            if (nextPeer.revision !== validatedRequest.peerRevision || nextPeer.retirementFloor !== validatedRequest.issuanceCutoff ||
                nextPeer.lastProof?.requestDigest !== publicationHash(validatedRequest) || nextPeer.lastProof.proofDigest !== expectedProof ||
                nextPeer.retained.some(item => !validatedRequest!.issued.some(candidate => candidate.grantId === item.grantId && candidate.issuanceOrdinal === item.issuanceOrdinal && candidate.provisionDigest === item.provisionDigest)) ||
                validatedRequest.protectedGrantIds.some(id => !retainedGrantIds.includes(id))) return refused("the applying intent's proof disagrees with its next peer")
            if (!declaredBefore || validatedRequest.peerRevision !== declaredBefore.revision + 1 || validatedRequest.issuanceCutoff < declaredBefore.retirementFloor) return refused("the applying intent's revision does not follow its before peer")
          } else if (operation === "issue" || operation === "accept") {
            validatedProvision = decodePublicationProvision(pendingRaw.provision)
            if (declaredBefore || pendingRaw.beforePeerHash !== null || nextPeer.revision !== 0 || nextPeer.retirementFloor !== 0 || nextPeer.retained.length !== 0 ||
                peerKeyFor({ ownerId: validatedProvision.grant.ownerId, machineId: validatedProvision.grant.peerMachineId, credential: validatedProvision.credential }) !== pendingRaw.peerKey) return refused("the applying intent's provision does not fit a fresh peer")
          } else {
            validatedRegistration = decodePublicationOwnerRegistration(pendingRaw.registration)
            if (declaredBefore || pendingRaw.beforePeerHash !== null || nextPeer.revision !== 0 || nextPeer.retirementFloor !== 0 || nextPeer.retained.length !== 0 ||
                validatedRegistration.machineId !== options.machineId || peerKeyFor({ ownerId: validatedRegistration.ownerId, machineId: validatedRegistration.machineId, credential: validatedRegistration.credential }) !== pendingRaw.peerKey ||
                nextPeer.ownerId !== validatedRegistration.ownerId || nextPeer.machineId !== validatedRegistration.machineId || nextPeer.credential !== validatedRegistration.credential) return refused("the applying intent's registration does not fit a fresh peer")
          }
          const manifestNames = Array.isArray(raw.peers) ? raw.peers.map((entry: unknown) => Array.isArray(entry) ? entry[0] : undefined) : []
          if (!manifestNames.includes(pendingRaw.peerKey)) {
            const extraPath = join(peerDirectory, `${pendingRaw.peerKey}.json`)
            const extraExists = await lstat(extraPath).then(() => true).catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return false; throw error })
            if (extraExists) {
              const extra = await readStableRegularFile({ path: extraPath, maximumSize: maximumPeerBytes,
                accepts: stat => stat.uid === process.getuid!() && (stat.mode & 0o777) === 0o600 && stat.nlink === 1,
                refused: () => new Error("The source publication peer authority file is invalid.") })
              if (new TextDecoder("utf-8", { fatal: true }).decode(extra) !== encodePeer(record.ownerId, nextPeer)) return refused("an unmanifested peer file differs from the applying intent")
            }
          }
          const standingHash = bytesHash(rawText)
          if (validatedProvision) {
            const ordinal = validatedProvision.issuanceOrdinal
            if (operation === "issue" && (ordinal === undefined || ordinal < 1 ||
                (standingHash === pendingRaw.beforeGrantHash ? ordinal !== record.nextOrdinal : record.nextOrdinal !== ordinal + 1))) return refused("the applying intent's issuance ordinal does not follow the record")
            if (standingHash === pendingRaw.afterGrantHash) {
              const collection = operation === "issue" ? record.issued : record.received
              if (!collection.some(item => publicationHash(item) === publicationHash(validatedProvision))) return refused("the applied record does not hold the intent's provision")
            }
          }
          const cleanupValidatedEvidence = async () => {
            if (rootTempEvidence) { await cleanupProvedTemporary(rootTempEvidence.path, path, options.stateDirectory, rootTempEvidence.temporaryHash, rootTempEvidence.standingHash); rootTempEvidence = undefined }
            if (peerTempEvidence) {
              if (peerTempEvidence.temporaryHash !== pendingRaw.afterPeerHash || peerTempEvidence.standingHash !== pendingRaw.beforePeerHash) return refused("the peer temporary file's hashes differ from the applying intent's")
              await cleanupProvedTemporary(peerTempEvidence.path, peerTempEvidence.targetPath, peerDirectory, peerTempEvidence.temporaryHash, peerTempEvidence.standingHash); peerTempEvidence = undefined
            }
          }
          if (standingHash === pendingRaw.afterGrantHash) {
            assertRecordRole(record, options.machineId)
            const durable = record.peers.find(peer => peerKeyFor(peer) === pendingRaw.peerKey)
            if (!durable || bytesHash(encodePeer(record.ownerId, durable)) !== pendingRaw.afterPeerHash) return refused("the applied peer file differs from the applying intent")
            record = decode(record)
            await cleanupValidatedEvidence()
            await syncProvedFile(join(peerDirectory, `${pendingRaw.peerKey}.json`), peerDirectory, pendingRaw.afterPeerHash, maximumPeerBytes)
            await syncProvedFile(path, options.stateDirectory, pendingRaw.afterGrantHash, maximumBytes)
          } else {
            if (standingHash !== pendingRaw.beforeGrantHash) return refused("the authority file matches neither side of the applying intent")
            const manifestEntry = Array.isArray(raw.peers) ? raw.peers.find((entry: unknown) => Array.isArray(entry) && entry[0] === pendingRaw.peerKey) : undefined
            if ((manifestEntry ? manifestEntry[1] : null) !== pendingRaw.beforePeerHash) return refused("the peer manifest's hash differs from the applying intent's before hash")
            const existing = record.peers.find(peer => peerKeyFor(peer) === pendingRaw.peerKey)
            const beforeHash = existing ? bytesHash(encodePeer(record.ownerId, existing)) : null
            if (beforeHash !== pendingRaw.beforePeerHash && beforeHash !== pendingRaw.afterPeerHash) return refused("the standing peer file matches neither side of the applying intent")
            if (existing && (nextPeer.ownerId !== existing.ownerId || nextPeer.credential !== existing.credential || nextPeer.machineId !== existing.machineId)) return refused("the standing peer's identity differs from the applying intent's")
            let next: RecordV2
            if (operation === "issue" || operation === "accept") {
              const provision = validatedProvision!
              if (peerKeyFor({ ownerId: provision.grant.ownerId, machineId: provision.grant.peerMachineId, credential: provision.credential }) !== pendingRaw.peerKey || declaredBefore) return refused("the applying intent's provision names another peer")
              next = operation === "issue" ? { ...record, nextOrdinal: record.nextOrdinal + 1, issued: [...record.issued, provision], peers: [...record.peers, nextPeer] } :
                { ...record, received: [...record.received, provision], peers: [...record.peers, nextPeer] }
            } else if (operation === "register-owner") {
              if (existing || !validatedRegistration) return refused("a register-owner intent names a peer that already exists")
              next = { ...record, peers: [...record.peers, nextPeer] }
            } else {
              if (!existing) return refused("a reconciliation intent names a peer that does not exist")
              const request = validatedRequest!
              const retained = new Set(nextPeer.retained.map(item => item.grantId))
              if (operation === "local-commit") {
                const { transaction: _transaction, ...base } = record
                next = { ...base, issued: record.issued.filter(item => peerKeyFor({ ownerId: item.grant.ownerId, machineId: item.grant.peerMachineId, credential: item.credential }) !== pendingRaw.peerKey ||
                  retained.has(item.grant.grantId) || (item.issuanceOrdinal ?? 0) > request.issuanceCutoff), peers: record.peers.map(item => item === existing ? nextPeer : item) }
              } else next = { ...record, received: record.received.filter(item => peerKeyFor({ ownerId: item.grant.ownerId, machineId: item.grant.peerMachineId, credential: item.credential }) !== pendingRaw.peerKey ||
                retained.has(item.grant.grantId) || (item.issuanceOrdinal ?? 0) > request.issuanceCutoff), peers: record.peers.map(item => item === existing ? nextPeer : item) }
            }
            const afterText = encodeGrantV3(next)
            if (bytesHash(afterText) !== pendingRaw.afterGrantHash) return refused("the replayed record's hash differs from the applying intent's")
            assertRecordRole(decode(next), options.machineId)
            await cleanupValidatedEvidence()
            await durableWrite(join(peerDirectory, `${pendingRaw.peerKey}.json`), encodePeer(record.ownerId, nextPeer), 0o600)
            await durableWrite(path, afterText, 0o600)
            record = decode(next)
          }
          record = decode(record)
          await clearPending(pendingText!)
        } else {
        if (!exactKeys(pendingRaw, ["version", "kind", "authorityOwnerId", "peerKey", "machineId", "request"]) || pendingRaw.version !== 1 ||
            pendingRaw.kind !== "prepared" || pendingRaw.authorityOwnerId !== record.ownerId || typeof pendingRaw.machineId !== "string" ||
            pendingRaw.peerKey !== peerKeyFor({ ownerId: record.ownerId, machineId: pendingRaw.machineId, credential: record.credential })) return refused("the prepared intent has an unexpected shape")
        if (!record.peers.some(peer => peerKeyFor(peer) === pendingRaw.peerKey && peer.ownerId === record.ownerId && peer.credential === record.credential && peer.machineId === pendingRaw.machineId)) return refused("the prepared intent names a peer the record does not hold")
        const transaction = { machineId: pendingRaw.machineId, ...decodePublicationAuthorityReconciliation(pendingRaw.request) }
        record = decode({ ...record, transaction })
        if (rootTempEvidence) {
          if (!rootTempEvidence.identical) return refused("the surviving temporary file differs from the authority file")
          await cleanupProvedTemporary(rootTempEvidence.path, join(options.stateDirectory, rootTempEvidence.targetName), options.stateDirectory, rootTempEvidence.temporaryHash, rootTempEvidence.standingHash); rootTempEvidence = undefined
        }
        if (peerTempEvidence) return refused("a peer temporary file survived a prepared intent")
        }
      }
      await guard()
    }
    else {
      const peerEvidence = await lstat(peerDirectory).then(() => true).catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return false; throw error })
      const pendingEvidence = await lstat(pendingPath).then(() => true).catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return false; throw error })
      if (peerEvidence || pendingEvidence) return refused("peer or pending evidence exists without an authority file")
      await persist({ version: 2, ownerId: randomBytes(32).toString("hex"), credential: randomBytes(32).toString("hex"), nextOrdinal: 1, issued: [], received: [], peers: [] })
    }
    if (options.machineId === "local" ? record.received.length !== 0 : record.issued.length !== 0 || record.received.some(item => item.grant.peerMachineId !== options.machineId)) return refused("the authority record does not fit this machine's role")
    if (legacy) await migrateLegacy(legacyText!, record)
    started.resolve()
  } catch (error) { started.reject(error); await close(); throw error }
  const peerFor = (ownerId: string, machineId = options.machineId, credential?: string) => record.peers.find(peer => peer.ownerId === ownerId && peer.machineId === machineId && (credential === undefined || peer.credential === credential))
  const retirementSignals = new Map<string, number>()
  return {
    peerMachineIds: () => Object.freeze([...new Set([
      ...record.peers.map(peer => peer.machineId),
      ...record.issued.map(item => item.grant.peerMachineId),
      ...(record.transaction === undefined ? [] : [record.transaction.machineId]),
    ])].sort()),
    reconciliationTrigger: (machineId: string) => publicationHash({
      issued: record.issued.filter(item => item.grant.peerMachineId === machineId).map(publicationProvisionDescriptor),
      capacityRefusals: retirementSignals.get(machineId) ?? 0,
    }),
    registerOwner: (raw: unknown) => serialize(async () => {
      if (options.machineId === "local") return refused("the configuration owner registers no owners")
      const registration = decodePublicationOwnerRegistration(raw)
      if (registration.machineId !== options.machineId || record.transaction) return refused("the registration names another machine, or reconciliation is pending")
      const exact = peerFor(registration.ownerId, registration.machineId, registration.credential)
      if (exact) return Object.freeze({ version: 1 as const, ownerId: registration.ownerId, machineId: registration.machineId })
      if (record.peers.some(peer => peer.ownerId === registration.ownerId && peer.machineId === registration.machineId) || record.peers.length >= maximumPeers) return refused("the owner is already registered under another credential, or the peer table is full")
      const peer: Peer = { ownerId: registration.ownerId, machineId: registration.machineId, credential: registration.credential,
        retirementFloor: 0, revision: 0, retained: [] }
      await persist({ ...record, peers: [...record.peers, peer] }, false, { operation: "register-owner", peer, registration })
      return Object.freeze({ version: 1 as const, ownerId: registration.ownerId, machineId: registration.machineId })
    }),
    issue: (peerMachineId: string, stationId: string, generation: string) => serialize(async () => {
      if (options.machineId !== "local" || peerMachineId === "local") return refused("only the configuration owner issues, and never to itself")
      const prior = record.issued.find(item => item.grant.peerMachineId === peerMachineId && item.grant.stationId === stationId && item.grant.generation === generation)
      if (prior) {
        const pending = record.transaction
        if (pending?.machineId === peerMachineId && (prior.issuanceOrdinal ?? 0) <= pending.issuanceCutoff && !pending.protectedGrantIds.includes(prior.grant.grantId)) {
          throw new Error(`Publication recovery is pending for ${peerMachineId}.`)
        }
        return prior
      }
      if (record.issued.length >= limit) {
        retirementSignals.set(peerMachineId, (retirementSignals.get(peerMachineId) ?? 0) + 1)
        throw new Error(`Publication permissions are full while recovery waits for ${peerMachineId}. Reconnect that machine and retry.`)
      }
      const issuanceOrdinal = record.nextOrdinal, binding = { ownerId: record.ownerId, peerMachineId, stationId, generation, sourceRoot: "/", destinationScope: { kind: "stations-root-children" }, operations: ["create", "replace"] }
      const grant = decodePublicationGrant({ ...binding, grantId: publicationHash({ ...binding, issuanceOrdinal }) })
      const provision = decodePublicationProvision({ version: 2, issuanceOrdinal, grant, credential: record.credential })
      const existingPeer = peerFor(record.ownerId, peerMachineId, record.credential)
      if (!existingPeer && record.transaction) throw new Error("Publication authority reconciliation is busy; retry.")
      if (!existingPeer && record.peers.length >= maximumPeers) throw new Error("Publication authority peer capacity exhausted.")
      const peers = existingPeer ? record.peers : [...record.peers, { machineId: peerMachineId, ownerId: record.ownerId, credential: record.credential,
        retirementFloor: 0, retained: [], revision: 0 }]
      await persist({ ...record, nextOrdinal: issuanceOrdinal + 1, issued: [...record.issued, provision], peers }, true,
        existingPeer ? undefined : { operation: "issue", peer: peers[peers.length - 1]!, provision }); return provision
    }),
    accept: (raw: unknown, expected: { machineId: string; stationId: string; fingerprint: string }) => serialize(async () => {
      const provision = decodePublicationProvision(raw), { grant } = provision
      if (options.machineId === "local" || expected.machineId !== options.machineId || grant.peerMachineId !== options.machineId || grant.stationId !== expected.stationId || grant.generation !== expected.fingerprint) return refused(`the provision does not bind ${expected.stationId}@${expected.fingerprint} on ${options.machineId}`)
      const prior = record.received.find(item => item.grant.grantId === grant.grantId && item.grant.ownerId === grant.ownerId &&
        item.grant.peerMachineId === grant.peerMachineId && item.credential === provision.credential)
      if (prior) { if (publicationHash(prior) !== publicationHash(provision)) return refused("the grant was already accepted with other contents"); return }
      const peer = peerFor(grant.ownerId, grant.peerMachineId, provision.credential)
      const belowFloor = (provision.issuanceOrdinal ?? 0) <= peer?.retirementFloor!
      if (peer && !(provision.issuanceOrdinal === undefined && peer.revision === 0) && belowFloor && !peer.retained.some(item => item.grantId === grant.grantId && item.provisionDigest === publicationHash(provision))) return refused("the provision is below its peer's retirement floor and not retained")
      if (peer && (peer.machineId !== grant.peerMachineId || peer.credential !== provision.credential)) return refused("the provision's peer differs from the registered one")
      if (record.received.some(item => item.grant.stationId === grant.stationId && item.grant.ownerId !== grant.ownerId) ||
          record.received.some(item => item.grant.stationId === grant.stationId && item.grant.generation === grant.generation && publicationHash(item) !== publicationHash(provision))) return refused(`${grant.stationId} is already granted by another owner, or ${grant.generation} under other contents`)
      if (record.received.length >= limit) throw new Error("Publication authority capacity exhausted while required work is retained.")
      const peers = peer ? record.peers : [...record.peers, { machineId: grant.peerMachineId, ownerId: grant.ownerId, credential: provision.credential, retirementFloor: 0, retained: [], revision: 0 }]
      await persist({ ...record, received: [...record.received, provision], peers }, true,
        peer ? undefined : { operation: "accept", peer: peers[peers.length - 1]!, provision })
    }),
    prepare: (machineId: string, protectedGrantIds: readonly string[]) => serialize(async () => {
      if (options.machineId !== "local" || record.transaction) throw new Error("Publication authority reconciliation is busy; retry.")
      const peer = record.peers.find(item => item.machineId === machineId && item.ownerId === record.ownerId && item.credential === record.credential)
      if (!peer) return refused(`${machineId} is not a registered peer`)
      const provisions = record.issued.filter(item => item.grant.peerMachineId === machineId), issued = provisions.map(publicationProvisionDescriptor), peerRevision = peer.revision + 1
      const request = decodePublicationAuthorityReconciliation({ version: 1, peerRevision, issuanceCutoff: record.nextOrdinal - 1, inventoryDigest: publicationHash(issued), issued, protectedGrantIds })
      const transaction = { machineId, ...request }; await persist({ ...record, transaction }); return request
    }),
    prove: (raw: unknown, remotelyProtected: readonly string[], authenticated: { ownerId: string; peerMachineId: string }, credential?: unknown) => serialize(async () => {
      if (options.machineId === "local") return refused("the configuration owner proves nothing"); const request = decodePublicationAuthorityReconciliation(raw)
      const ownerId = ownerIdentifier(authenticated.ownerId); if (authenticated.peerMachineId !== options.machineId) return refused("the proof names another machine"); const peer = peerFor(ownerId, options.machineId, credential === undefined ? undefined : publicationDigest(credential)); if (!peer) return refused("the owner is not a registered peer")
      const ownedReceived = record.received.filter(item => item.grant.ownerId === ownerId && item.grant.peerMachineId === peer.machineId && item.credential === peer.credential)
      /* Grant ids are unique within a decoded request, so each received grant meets at most its one descriptor. */
      const descriptorOf = new Map(request.issued.map(descriptor => [descriptor.grantId, descriptor]))
      const matching = ownedReceived.filter(item => descriptorOf.get(item.grant.grantId)?.provisionDigest === publicationHash(item))
      if (ownedReceived.some(item => { const descriptor = descriptorOf.get(item.grant.grantId); return descriptor !== undefined && descriptor.provisionDigest !== publicationHash(item) })) return refused("a received grant differs from the owner's inventory")
      if (request.peerRevision < peer.revision) return refused("the proof request's revision is behind the peer's")
      if (request.peerRevision === peer.revision) {
        if (!peer.lastProof) return refused("the peer has no last proof to replay")
        if (peer.lastProof.requestDigest !== publicationHash(request)) return refused("the proof request differs from the last proved one")
        return decodePublicationAuthorityProof({ ...request, retainedGrantIds: peer.lastProof.retainedGrantIds, proofDigest: peer.lastProof.proofDigest })
      }
      if (request.peerRevision !== peer.revision + 1 || request.issuanceCutoff < peer.retirementFloor || matching.some(item => item.grant.ownerId !== ownerId || item.grant.peerMachineId !== options.machineId || item.credential !== peer.credential) ||
          matching.some(item => descriptorOf.get(item.grant.grantId)!.issuanceOrdinal !== (item.issuanceOrdinal ?? 0))) return refused("the proof request's revision, cutoff or inventory disagree with the peer")
      const protectedWithinCutoff = remotelyProtected.map(id => {
        const provision = record.received.find(item => item.grant.ownerId === ownerId && item.grant.peerMachineId === peer.machineId && item.credential === peer.credential && item.grant.grantId === id)
        if (!provision) return refused("a protected grant was never received")
        return (provision.issuanceOrdinal ?? 0) <= request.issuanceCutoff ? id : undefined
      }).filter((id): id is string => id !== undefined)
      const retainedGrantIds = [...new Set([...request.protectedGrantIds, ...protectedWithinCutoff])].sort()
      if (retainedGrantIds.some(id => !descriptorOf.has(id))) return refused("a retained grant is not in the owner's inventory")
      const proof = decodePublicationAuthorityProof({ ...request, retainedGrantIds, proofDigest: publicationHash({ ...request, retainedGrantIds }) })
      const retainedIds = new Set(retainedGrantIds)
      const retained = request.issued.filter(item => retainedIds.has(item.grantId))
      const received = record.received.filter(item => item.grant.ownerId !== ownerId || item.credential !== peer.credential ||
        retainedIds.has(item.grant.grantId) || (item.issuanceOrdinal ?? 0) > request.issuanceCutoff)
      const lastProof = { requestDigest: publicationHash(request), proofDigest: proof.proofDigest, retainedGrantIds: proof.retainedGrantIds }
      const updated = { ...peer, retirementFloor: Math.max(peer.retirementFloor, request.issuanceCutoff), retained, revision: request.peerRevision, lastProof }
      await persist({ ...record, received, peers: record.peers.map(item => item.ownerId === ownerId && item.machineId === peer.machineId && item.credential === peer.credential ? updated : item) }, false,
        { operation: "remote-proof", peer: updated, request }); return proof
    }),
    commit: (raw: unknown) => serialize(async () => {
      const proof = decodePublicationAuthorityProof(raw), tx = record.transaction
      if (!tx) return refused("no reconciliation is pending")
      const { machineId: _machineId, ...prepared } = tx
      const { retainedGrantIds: _retainedIds, proofDigest: _proofDigest, ...answered } = proof
      if (publicationHash(prepared) !== publicationHash(answered)) return refused("the proof answers another request")
      const retained = new Set(proof.retainedGrantIds), issued = record.issued.filter(item => item.grant.peerMachineId !== tx.machineId || retained.has(item.grant.grantId) || (item.issuanceOrdinal ?? 0) > tx.issuanceCutoff)
      const existing = record.peers.find(peer => peer.machineId === tx.machineId), peer = { machineId: tx.machineId, ownerId: record.ownerId, credential: record.credential,
        retirementFloor: tx.issuanceCutoff, retained: proof.issued.filter(item => retained.has(item.grantId)), revision: tx.peerRevision,
        lastProof: { requestDigest: publicationHash(prepared), proofDigest: proof.proofDigest, retainedGrantIds: proof.retainedGrantIds } }
      const { transaction: _transaction, ...withoutTransaction } = record
      await persist({ ...withoutTransaction, issued, peers: existing ? record.peers.map(item => item === existing ? peer : item) : [...record.peers, peer] }, false,
        { operation: "local-commit", peer, request: prepared }); return proof
    }),
    pending: () => {
      if (record.transaction === undefined) return undefined
      const { machineId, ...request } = record.transaction
      return Object.freeze({ machineId, ...decodePublicationAuthorityReconciliation(request) })
    },
    referencedGrantIds: (authenticated: { ownerId: string; peerMachineId: string }, references: readonly { stationId: string; generation: string }[]) => {
      assertOpen()
      if (authenticated.peerMachineId !== options.machineId) return refused("the references name another machine")
      return Object.freeze([...new Set(references.map(reference => {
        const provision = record.received.find(item => item.grant.ownerId === authenticated.ownerId && item.grant.peerMachineId === authenticated.peerMachineId &&
          item.grant.stationId === reference.stationId && item.grant.generation === reference.generation)
        return provision?.grant.grantId ?? refused(`no received grant for ${reference.stationId}@${reference.generation}`)
      }))])
    },
    receivedGrantIdsForReferences: (authenticated: { ownerId: string; peerMachineId: string }, credential: unknown,
      references: readonly { stationId: string; generation: string }[]) => {
      assertOpen()
      if (authenticated.peerMachineId !== options.machineId) return refused("the references name another machine")
      const exactCredential = publicationDigest(credential)
      return Object.freeze([...new Set(references.flatMap(reference => {
        const matches = record.received.filter(item => item.grant.stationId === reference.stationId && item.grant.generation === reference.generation)
        if (matches.length === 0) return refused(`no received grant for ${reference.stationId}@${reference.generation}`)
        return matches.filter(item => item.grant.ownerId === authenticated.ownerId && item.grant.peerMachineId === authenticated.peerMachineId && item.credential === exactCredential)
          .map(item => item.grant.grantId)
      }))])
    },
    receivedGrantIdsFor: (authenticated: { ownerId: string; peerMachineId: string }, credential: unknown, grants: readonly PublicationGrant[]) => {
      assertOpen()
      const exactCredential = publicationDigest(credential)
      if (authenticated.peerMachineId !== options.machineId) return refused("the grants name another machine")
      const candidates = new Set(grants.map(grant => publicationHash(decodePublicationGrant(grant))))
      if ([...candidates].some(grantHash => !record.received.some(item => publicationHash(item.grant) === grantHash))) return refused("a referenced grant was never received")
      return Object.freeze(record.received.filter(item => item.grant.ownerId === authenticated.ownerId && item.grant.peerMachineId === authenticated.peerMachineId &&
        item.credential === exactCredential && candidates.has(publicationHash(item.grant))).map(item => item.grant.grantId))
    },
    issuedGrantIds: (machineId: string, references: readonly { stationId: string; generation: string }[]) => {
      assertOpen()
      if (options.machineId !== "local") return refused("only the configuration owner holds issued grants")
      return Object.freeze([...new Set(references.map(reference => {
        const provision = record.issued.find(item => item.grant.peerMachineId === machineId && item.grant.stationId === reference.stationId && item.grant.generation === reference.generation)
        return provision?.grant.grantId ?? refused(`no issued grant for ${reference.stationId}@${reference.generation}`)
      }))])
    },
    issuedGrantIdsFor: (machineId: string, grantIds: readonly string[]) => {
      assertOpen()
      if (options.machineId !== "local") return refused("only the configuration owner holds issued grants")
      const candidates = new Set(grantIds)
      if ([...candidates].some(grantId => !record.issued.some(item => item.grant.grantId === grantId))) return refused("a protected grant was never issued")
      return Object.freeze(record.issued.filter(item => item.grant.peerMachineId === machineId && candidates.has(item.grant.grantId)).map(item => item.grant.grantId))
    },
    reconciliationDigest: (machineId: string, protectedGrantIds: readonly string[]) => {
      assertOpen()
      const issued = record.issued.filter(item => item.grant.peerMachineId === machineId).map(publicationProvisionDescriptor)
      return publicationHash({ issued, protectedGrantIds: [...protectedGrantIds].sort() })
    },
    received: (stationId: string, generation: string) => { assertOpen(); return record.received.find(item => item.grant.stationId === stationId && item.grant.generation === generation) ?? refused(`no received grant for ${stationId}@${generation}`) },
    verify: (peerMachineId: string, raw: unknown): PublicationRequest => {
      assertOpen()
      const request = decodePublicationRequest(raw)
      if (options.machineId !== "local" || request.grant.peerMachineId !== peerMachineId) return refused("the request names another peer, or this is not the configuration owner")
      const provision = record.issued.find(item => item.grant.grantId === request.grant.grantId)
      if (!provision || publicationHash(provision.grant) !== publicationHash(request.grant)) return refused("the request's grant was never issued, or differs from the issued one")
      const pending = record.transaction
      if (pending?.machineId === peerMachineId && (provision.issuanceOrdinal ?? 0) <= pending.issuanceCutoff && !pending.protectedGrantIds.includes(provision.grant.grantId)) return refused("the request's grant awaits reconciliation")
      return request
    },
    authorizeOwner: async (credential: unknown) => { assertOpen(); await guard(); const supplied = Buffer.from(publicationDigest(credential), "hex"), peers = record.peers.filter(item => timingSafeEqual(Buffer.from(item.credential, "hex"), supplied)); if (peers.length !== 1) return refused("the credential matches no registered owner"); return { ownerId: peers[0]!.ownerId, peerMachineId: peers[0]!.machineId } },
    owner: () => { assertOpen(); if (options.machineId !== "local") return refused("only the configuration owner has an owner credential"); return Object.freeze({ ownerId: record.ownerId, credential: record.credential }) },
    inspect: () => Object.freeze({ issued: record.issued.length, received: record.received.length, bytes: encodedBytes(record), nextOrdinal: record.nextOrdinal }),
    close,
  }
}
