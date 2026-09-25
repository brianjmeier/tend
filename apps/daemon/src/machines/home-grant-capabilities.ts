/** A dedicated home-only grant transport capability for each managed machine.
 * The machine receives only its SHA-256 digest, never this token or the home
 * relay identity. Issuance is durable before the token can be sent. */

import { createHash, randomBytes } from "node:crypto"
import { lstat } from "node:fs/promises"
import { join } from "node:path"

import type { DaemonScope } from "../runtime/daemon-runtime"
import { createDurableDocument } from "../state/durable-document"
import { writeOwnerFile } from "../state/owner-file"
import { readStableRegularFile } from "../state/stable-regular-file"
import { isRemoteMachineId } from "./machine-id"
import { compareOrdinalIds } from "./ordinal-id"
import { RELAY_ROUTING_ID_PATTERN } from "../phone/relay-identity"
import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { machineGrantDigest, type MachineGrantProjection, type MachineGrantReceipt } from "./machine-device-grants"

const FILE = "home-machine-grant-capabilities-v1.json"
const MAX_BYTES = 8 * 1024
const MAX_MACHINES = 32
const TOKEN = /^[0-9a-f]{64}$/
type GrantAck = Readonly<{ revision: number; digest: string }>
type Entry = Readonly<{ machineId: string; token: string; ack?: GrantAck }>
type Document = Readonly<{ version: 1; installationId: string; machines: readonly Entry[] }>

const refused = (reason: string): Error => new Error(`The home machine-grant capabilities were refused: ${reason}.`)

const decode = (value: unknown, installationId: string): Document => {
  if (!isRecord(value) || !hasExactKeys(value, ["version", "installationId", "machines"]) || value.version !== 1 ||
      value.installationId !== installationId || !Array.isArray(value.machines) || value.machines.length > MAX_MACHINES) throw refused("installation or document shape")
  let previous = ""
  const machines = value.machines.map((entry: unknown): Entry => {
    if (!isRecord(entry) || !hasExactKeys(entry, entry.ack === undefined ? ["machineId", "token"] : ["machineId", "token", "ack"]) || !isRemoteMachineId(entry.machineId) ||
        compareOrdinalIds(entry.machineId, previous) <= 0 || typeof entry.token !== "string" || !TOKEN.test(entry.token)) throw refused("machine entry")
    if (entry.ack !== undefined && (!isRecord(entry.ack) || !hasExactKeys(entry.ack, ["revision", "digest"]) ||
        !Number.isSafeInteger(entry.ack.revision) || (entry.ack.revision as number) < 0 ||
        typeof entry.ack.digest !== "string" || !TOKEN.test(entry.ack.digest))) throw refused("machine acknowledgment")
    previous = entry.machineId
    return { machineId: entry.machineId, token: entry.token,
      ...(entry.ack === undefined ? {} : { ack: { revision: entry.ack.revision as number, digest: entry.ack.digest as string } }),
    }
  })
  return { version: 1, installationId, machines }
}

export const createHomeGrantCapabilities = async (options: {
  readonly scope: DaemonScope
  readonly stateDirectory: string
  readonly installationId: string
  /** Test seam for a lost or uncertain home ACK-ledger write. */
  readonly save?: (next: Document) => Promise<void>
}) => {
  if (!RELAY_ROUTING_ID_PATTERN.test(options.installationId)) throw refused("installation id")
  const directory = await lstat(options.stateDirectory)
  if (!directory.isDirectory() || directory.isSymbolicLink() || (directory.mode & 0o777) !== 0o700 ||
      (process.getuid !== undefined && directory.uid !== process.getuid())) throw refused("state directory ownership")
  const path = join(options.stateDirectory, FILE)
  let initial: Document = { version: 1, installationId: options.installationId, machines: [] }
  let exists = true
  try { await lstat(path) }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") exists = false; else throw error }
  if (exists) {
    const bytes = await readStableRegularFile({ path, maximumSize: MAX_BYTES,
      accepts: metadata => (metadata.mode & 0o777) === 0o600 && metadata.nlink === 1 && (process.getuid === undefined || metadata.uid === process.getuid()),
      refused: () => refused("saved file is unsafe"),
    })
    initial = decode(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)), options.installationId)
  }
  const durable = createDurableDocument({ scope: options.scope, initial,
    save: options.save ?? (next => writeOwnerFile(path, `${JSON.stringify(next)}\n`, 0o600)),
  })
  const getOrCreate = async (machineId: string): Promise<string> => {
    if (!isRemoteMachineId(machineId)) throw refused("machine id")
    const committed = await durable.update(current => {
      if (current.machines.some(entry => entry.machineId === machineId)) return undefined
      if (current.machines.length >= MAX_MACHINES) throw refused("machine bound")
      const token = randomBytes(32).toString("hex")
      const machines = [...current.machines, { machineId, token }].sort((left, right) => compareOrdinalIds(left.machineId, right.machineId))
      return { ...current, machines }
    })
    return committed.machines.find(entry => entry.machineId === machineId)!.token
  }
  const matches = (projection: MachineGrantProjection, receipt: MachineGrantReceipt): boolean =>
    projection.installationId === options.installationId && receipt.version === 1 &&
    receipt.revision === projection.revision && receipt.digest === machineGrantDigest(projection)
  return {
    getOrCreate,
    machineIds: (): readonly string[] => durable.current().machines.map(entry => entry.machineId),
    pendingFor: (projection: MachineGrantProjection): boolean => {
      if (projection.installationId !== options.installationId) throw refused("installation id")
      const entry = durable.current().machines.find(item => item.machineId === projection.machineId)
      return entry === undefined || entry.ack?.revision !== projection.revision || entry.ack.digest !== machineGrantDigest(projection)
    },
    acknowledge: async (projection: MachineGrantProjection, receipt: MachineGrantReceipt): Promise<boolean> => {
      if (!matches(projection, receipt)) return false
      let admitted = false
      await durable.update(current => {
        const entry = current.machines.find(item => item.machineId === projection.machineId)
        if (entry === undefined || (entry.ack !== undefined && entry.ack.revision > projection.revision)) return undefined
        admitted = true
        if (entry.ack?.revision === receipt.revision && entry.ack.digest === receipt.digest) return undefined
        return { ...current, machines: current.machines.map(item => item === entry
          ? { ...item, ack: { revision: receipt.revision, digest: receipt.digest } }
          : item) }
      })
      return admitted
    },
    close: durable.close,
    digest: (token: string) => createHash("sha256").update(token).digest("hex"),
  }
}
