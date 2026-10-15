import { isHomeId } from "../../../../packages/protocol/src/home-id"
/** A machine's bounded, public-key-only device grants. The home transports a
 * complete revision over its private managed SSH channel; the machine saves
 * it before replacing the live verifier and answers that exact revision. A
 * machine route, phone or relay carrier never writes this owner. The
 * machine's own user may only remove a device, and that removal is
 * permanent here: HOME's later projections never verify the id again. */

import { createHash, timingSafeEqual } from "node:crypto"
import { lstat } from "node:fs/promises"
import { join } from "node:path"

import type { DaemonScope } from "../runtime/daemon-runtime"
import { createDurableDocument } from "../state/durable-document"
import { OwnerFileCommitUncertainError } from "../state/owner-file"
import { readStableRegularFile } from "../state/stable-regular-file"
import { isRemoteMachineId } from "./machine-id"
import { compareOrdinalIds } from "./ordinal-id"
import { hasExactKeys, isIsoStamp, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"

const FILE = "machine-device-grants-v1.json"
const REVOCATIONS_FILE = "machine-device-revocations-v1.json"
export const MACHINE_GRANT_PATH = "/v1/machines/device-grants"
export const MACHINE_GRANT_MAX_BYTES = 64 * 1024
export const MACHINE_GRANT_MAX_DEVICES = 256
export const MACHINE_REVOCATION_MAX_DEVICES = 1024
const MACHINE_REVOCATION_MAX_BYTES = 192 * 1024
const TOKEN = /^[0-9a-f]{64}$/
const COORDINATE = /^[A-Za-z0-9_-]{43}$/
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

export type MachineGrant = Readonly<{ id: string; name: string; pairedAt: string; jwk: { kty: "EC"; crv: "P-256"; x: string; y: string } }>
export type MachineGrantProjection = Readonly<{
  version: 1
  machineId: string
  installationId: string
  revision: number
  grants: readonly MachineGrant[]
}>
export type MachineGrantReceipt = Readonly<{ version: 1; revision: number; digest: string }>

const refused = (reason: string): Error => new Error(`The machine device grants were refused: ${reason}.`)
export class MachineGrantCapabilityError extends Error {
  constructor() { super("The home capability for machine grants was refused.") }
}
export class MachineGrantUnseededError extends Error {
  constructor() { super("The machine has not committed an initial grant revision.") }
}
const digestOf = (projection: MachineGrantProjection): string => createHash("sha256").update(JSON.stringify(projection)).digest("hex")
export const machineGrantDigest = digestOf

export const decodeMachineGrantProjection = (value: unknown, expected: { machineId: string; installationId: string }): MachineGrantProjection => {
  if (Buffer.byteLength(JSON.stringify(value)) > MACHINE_GRANT_MAX_BYTES ||
      !isRecord(value) || !hasExactKeys(value, ["version", "machineId", "installationId", "revision", "grants"]) ||
      value.version !== 1 || value.machineId !== expected.machineId || value.installationId !== expected.installationId ||
      !Number.isSafeInteger(value.revision) || (value.revision as number) < 0 ||
      !Array.isArray(value.grants) || value.grants.length > MACHINE_GRANT_MAX_DEVICES) throw refused("invalid or over-bound projection")
  let previous = ""
  const grants = value.grants.map((item: unknown): MachineGrant => {
    if (!isRecord(item) || !hasExactKeys(item, ["id", "name", "pairedAt", "jwk"]) || typeof item.id !== "string" || !ID.test(item.id) || compareOrdinalIds(item.id, previous) <= 0 ||
        typeof item.name !== "string" || item.name.length === 0 || item.name.length > 80 || /[\r\n\0]/.test(item.name) || !isIsoStamp(item.pairedAt) ||
        !isRecord(item.jwk) || !hasExactKeys(item.jwk, ["kty", "crv", "x", "y"]) || item.jwk.kty !== "EC" || item.jwk.crv !== "P-256" ||
        typeof item.jwk.x !== "string" || !COORDINATE.test(item.jwk.x) || typeof item.jwk.y !== "string" || !COORDINATE.test(item.jwk.y)) {
      throw refused("only ordered, unique public P-256 keys are accepted")
    }
    previous = item.id
    return { id: item.id, name: item.name, pairedAt: item.pairedAt, jwk: { kty: "EC", crv: "P-256", x: item.jwk.x, y: item.jwk.y } }
  })
  return { version: 1, machineId: expected.machineId, installationId: expected.installationId, revision: value.revision as number, grants }
}

/** The home projects no last-seen metadata or private JWK. */
export const machineGrantProjectionOf = (
  home: { readonly grantRevision?: number; readonly devices: readonly { readonly id: string; readonly name: string; readonly pairedAt: string; readonly credential: { readonly jwk: JsonWebKey } }[] },
  machineId: string,
  installationId: string,
): MachineGrantProjection => {
  if (home.grantRevision !== undefined && (!Number.isSafeInteger(home.grantRevision) || home.grantRevision < 0)) throw refused("the home grant revision is invalid")
  const grants = home.devices.map(device => ({ id: device.id, name: device.name, pairedAt: device.pairedAt, jwk: device.credential.jwk })).sort((left, right) => compareOrdinalIds(left.id, right.id))
  if (grants.length > MACHINE_GRANT_MAX_DEVICES) throw refused("device bound exceeded")
  return decodeMachineGrantProjection({ version: 1, machineId, installationId, revision: home.grantRevision ?? 0, grants }, { machineId, installationId })
}

type MachineRevocations = Readonly<{ version: 1; machineId: string; installationId: string; revoked: readonly string[] }>

const decodeMachineRevocations = (value: unknown, expected: { machineId: string; installationId: string }): MachineRevocations => {
  if (!isRecord(value) || !hasExactKeys(value, ["version", "machineId", "installationId", "revoked"]) ||
      value.version !== 1 || value.machineId !== expected.machineId || value.installationId !== expected.installationId ||
      !Array.isArray(value.revoked) || value.revoked.length > MACHINE_REVOCATION_MAX_DEVICES) throw refused("invalid or over-bound revocations")
  let previous = ""
  const revoked = value.revoked.map((id: unknown): string => {
    if (typeof id !== "string" || !ID.test(id) || compareOrdinalIds(id, previous) <= 0) throw refused("revocations must be ordered, unique device ids")
    previous = id
    return id
  })
  return { version: 1, machineId: expected.machineId, installationId: expected.installationId, revoked }
}

const ownerHeld = (metadata: { mode: number; nlink: number; uid: number }): boolean =>
  (metadata.mode & 0o777) === 0o600 && metadata.nlink === 1 && (process.getuid === undefined || metadata.uid === process.getuid())

const readOwnerDocument = async (path: string, maximumSize: number): Promise<unknown> => {
  try {
    await lstat(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined
    throw error
  }
  const bytes = await readStableRegularFile({ path, maximumSize, accepts: ownerHeld, refused: () => refused("saved document is unsafe") })
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))
}

export type MachineGrantOwner = Readonly<{
  current(): MachineGrantProjection
  status(homeToken: string): MachineGrantReceipt
  apply(projection: unknown, homeToken: string): Promise<MachineGrantReceipt>
  revoke(deviceId: string): Promise<MachineGrantProjection>
  close(): Promise<void>
}>

export const createMachineGrantOwner = async (options: {
  readonly scope: DaemonScope
  readonly stateDirectory: string
  readonly machineId: string
  readonly installationId: string
  /** Only this hash is installed on the machine; the home keeps the token. */
  readonly capabilityDigest: string
  /** Synchronous, non-throwing live-verifier swap after durable commit. */
  readonly onCommitted?: (projection: MachineGrantProjection) => void
  readonly write: (path: string, text: string) => Promise<void>
}): Promise<MachineGrantOwner> => {
  if (!isRemoteMachineId(options.machineId) || !isHomeId(options.installationId) || !TOKEN.test(options.capabilityDigest)) throw refused("authority identity is invalid")
  const directory = await lstat(options.stateDirectory)
  if (!directory.isDirectory() || directory.isSymbolicLink() || (directory.mode & 0o777) !== 0o700 ||
      (process.getuid !== undefined && directory.uid !== process.getuid())) throw refused("state directory is not owner-held")
  const path = join(options.stateDirectory, FILE)
  const revocationsPath = join(options.stateDirectory, REVOCATIONS_FILE)
  const saved = await readOwnerDocument(path, MACHINE_GRANT_MAX_BYTES)
  const savedRevocations = await readOwnerDocument(revocationsPath, MACHINE_REVOCATION_MAX_BYTES)
  let seeded = saved !== undefined
  const durable = createDurableDocument<MachineGrantProjection>({ scope: options.scope,
    initial: saved === undefined
      ? { version: 1, machineId: options.machineId, installationId: options.installationId, revision: 0, grants: [] }
      : decodeMachineGrantProjection(saved, options),
    save: next => options.write(path, `${JSON.stringify(next)}\n`),
  })
  const revocations = createDurableDocument<MachineRevocations>({ scope: options.scope,
    initial: savedRevocations === undefined
      ? { version: 1, machineId: options.machineId, installationId: options.installationId, revoked: [] }
      : decodeMachineRevocations(savedRevocations, options),
    save: next => options.write(revocationsPath, `${JSON.stringify(next)}\n`),
  })
  const uncertainlyRevoked = new Set<string>()
  const verified = (): MachineGrantProjection => {
    const revoked = new Set([...revocations.current().revoked, ...uncertainlyRevoked])
    const projection = durable.current()
    return { ...projection, grants: projection.grants.filter(grant => !revoked.has(grant.id)) }
  }
  const assertHomeCapability = (homeToken: string): void => {
    if (!TOKEN.test(homeToken)) throw new MachineGrantCapabilityError()
    const actual = createHash("sha256").update(homeToken).digest()
    if (!timingSafeEqual(actual, Buffer.from(options.capabilityDigest, "hex"))) throw new MachineGrantCapabilityError()
  }
  const receipt = (): MachineGrantReceipt => ({ version: 1, revision: durable.current().revision, digest: digestOf(durable.current()) })
  return {
    current: verified,
    status: homeToken => { assertHomeCapability(homeToken); if (!seeded) throw new MachineGrantUnseededError(); return receipt() },
    apply: async (value, homeToken) => {
      assertHomeCapability(homeToken)
      const next = decodeMachineGrantProjection(value, options)
      await durable.update(current => {
        if (next.revision < current.revision) throw refused("stale revision")
        if (next.revision === current.revision) {
          // A fresh owner has no committed revision yet. A legacy home can
          // legitimately begin at zero with already-paired public keys.
          if (!seeded) return next
          if (digestOf(next) !== digestOf(current)) throw refused("conflicting replay")
          return undefined
        }
        return next
      }, () => { seeded = true; options.onCommitted?.(verified()) })
      return receipt()
    },
    revoke: async deviceId => {
      try {
        await revocations.update(current => {
          if (!verified().grants.some(grant => grant.id === deviceId)) throw new Error("No paired phone carries that id.")
          if (current.revoked.length >= MACHINE_REVOCATION_MAX_DEVICES) throw refused("this machine holds its most revocations; revoke the phone at HOME")
          return { ...current, revoked: [...current.revoked, deviceId].sort(compareOrdinalIds) }
        }, () => options.onCommitted?.(verified()))
      } catch (error) {
        if (error instanceof OwnerFileCommitUncertainError) {
          uncertainlyRevoked.add(deviceId)
          options.onCommitted?.(verified())
        }
        throw error
      }
      return verified()
    },
    close: async () => { await Promise.all([durable.close(), revocations.close()]) },
  }
}
