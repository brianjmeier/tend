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

const FILE = "home-machine-grant-capabilities-v1.json"
const MAX_BYTES = 8 * 1024
const MAX_MACHINES = 32
const TOKEN = /^[0-9a-f]{64}$/
type Entry = Readonly<{ machineId: string; token: string }>
type Document = Readonly<{ version: 1; installationId: string; machines: readonly Entry[] }>

const refused = (reason: string): Error => new Error(`The home machine-grant capabilities were refused: ${reason}.`)

const decode = (value: unknown, installationId: string): Document => {
  if (!isRecord(value) || !hasExactKeys(value, ["version", "installationId", "machines"]) || value.version !== 1 ||
      value.installationId !== installationId || !Array.isArray(value.machines) || value.machines.length > MAX_MACHINES) throw refused("installation or document shape")
  let previous = ""
  const machines = value.machines.map((entry: unknown): Entry => {
    if (!isRecord(entry) || !hasExactKeys(entry, ["machineId", "token"]) || !isRemoteMachineId(entry.machineId) ||
        compareOrdinalIds(entry.machineId, previous) <= 0 || typeof entry.token !== "string" || !TOKEN.test(entry.token)) throw refused("machine entry")
    previous = entry.machineId
    return { machineId: entry.machineId, token: entry.token }
  })
  return { version: 1, installationId, machines }
}

export const createHomeGrantCapabilities = async (options: {
  readonly scope: DaemonScope
  readonly stateDirectory: string
  readonly installationId: string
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
    save: next => writeOwnerFile(path, `${JSON.stringify(next)}\n`, 0o600),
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
  return { getOrCreate, close: durable.close, digest: (token: string) => createHash("sha256").update(token).digest("hex") }
}
