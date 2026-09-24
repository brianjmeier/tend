/** The machine's public verifier for one home-issued grant transport token.
 * It carries no home relay identity, token, device secret or pairing power. */

import { lstat } from "node:fs/promises"
import { join } from "node:path"

import { readStableRegularFile } from "../state/stable-regular-file"
import { isRemoteMachineId } from "./machine-id"
import { RELAY_ROUTING_ID_PATTERN } from "../phone/relay-identity"
import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"

const FILE = "machine-grant-authority-v1.json"
const MAX_BYTES = 4 * 1024
export type MachineGrantAuthority = Readonly<{ version: 1; machineId: string; installationId: string; capabilityDigest: string }>
const refused = (): Error => new Error("The machine grant authority is invalid.")

export const machineGrantAuthorityPath = (installationRoot: string): string => join(installationRoot, FILE)

export const decodeMachineGrantAuthority = (value: unknown, expectedMachineId: string): MachineGrantAuthority => {
  if (!isRecord(value) || !hasExactKeys(value, ["version", "machineId", "installationId", "capabilityDigest"]) || value.version !== 1 ||
      value.machineId !== expectedMachineId || !isRemoteMachineId(value.machineId) ||
      typeof value.installationId !== "string" || !RELAY_ROUTING_ID_PATTERN.test(value.installationId) ||
      typeof value.capabilityDigest !== "string" || !/^[0-9a-f]{64}$/.test(value.capabilityDigest)) throw refused()
  return { version: 1, machineId: value.machineId, installationId: value.installationId, capabilityDigest: value.capabilityDigest }
}

export const encodeMachineGrantAuthority = (authority: MachineGrantAuthority): string => {
  const admitted = decodeMachineGrantAuthority(authority, authority.machineId)
  const text = `${JSON.stringify(admitted)}\n`
  if (Buffer.byteLength(text) > MAX_BYTES) throw refused()
  return text
}

export const loadMachineGrantAuthority = async (options: {
  readonly installationRoot: string
  readonly expectedMachineId: string
}): Promise<MachineGrantAuthority | undefined> => {
  if (!isRemoteMachineId(options.expectedMachineId)) throw refused()
  const directory = await lstat(options.installationRoot)
  if (!directory.isDirectory() || directory.isSymbolicLink() || (directory.mode & 0o777) !== 0o700 ||
      (process.getuid !== undefined && directory.uid !== process.getuid())) throw refused()
  const path = machineGrantAuthorityPath(options.installationRoot)
  try { await lstat(path) }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined; throw refused() }
  const bytes = await readStableRegularFile({ path, maximumSize: MAX_BYTES,
    accepts: metadata => (metadata.mode & 0o777) === 0o600 && metadata.nlink === 1 && (process.getuid === undefined || metadata.uid === process.getuid()),
    refused,
  })
  let value: unknown
  try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) }
  catch { throw refused() }
  return decodeMachineGrantAuthority(value, options.expectedMachineId)
}
