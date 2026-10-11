import { isHomeId } from "../../../../packages/protocol/src/home-id"

import type { Stats } from "node:fs"
import { lstat } from "node:fs/promises"
import { join } from "node:path"

import {
  decodeRelayKey,
  routeIdOf,
  type RelayKey,
} from "../../../../packages/protocol/src/route-relay-wire"
import { isRemoteMachineId } from "./machine-id"
import { readStableRegularFile } from "../state/stable-regular-file"
import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"

const DOCUMENT_NAME = "machine-endpoint-v2.json"
const MAXIMUM_DOCUMENT_BYTES = 8 * 1024

export type MachineEndpointKey = Readonly<{
  version: 2
  machineId: string
  installationId: string
  relayKey: RelayKey
}>

type MachineEndpointKeyIdentity = Readonly<{
  machineId: string
  installationId: string
}>

const refused = (): Error => new Error("The machine endpoint key is invalid.")

export const machineEndpointKeyPath = (
  stateDirectory: string,
): string => join(stateDirectory, DOCUMENT_NAME)

export const encodeMachineEndpointKey = (key: MachineEndpointKey): string => {
  const document: MachineEndpointKey = {
    version: 2,
    machineId: key.machineId,
    installationId: key.installationId,
    relayKey: key.relayKey,
  }
  const text = `${JSON.stringify(document)}\n`
  if (Buffer.byteLength(text) > MAXIMUM_DOCUMENT_BYTES) throw refused()
  return text
}

export const decodeMachineEndpointKey = (
  text: string,
  expected: MachineEndpointKeyIdentity,
): MachineEndpointKey => {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw refused()
  }
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["version", "machineId", "installationId", "relayKey"]) ||
    value.version !== 2 ||
    typeof value.machineId !== "string" ||
    !isRemoteMachineId(value.machineId) ||
    value.machineId !== expected.machineId ||
    typeof value.installationId !== "string" ||
    !isHomeId(value.installationId) ||
    value.installationId !== expected.installationId
  ) {
    throw refused()
  }
  const relayKey = decodeRelayKey(value.relayKey)
  if (relayKey === undefined) throw refused()
  return {
    version: 2,
    machineId: value.machineId,
    installationId: value.installationId,
    relayKey,
  }
}

export const routeOfMachineEndpointKey = async (
  subtle: SubtleCrypto,
  key: MachineEndpointKey,
): Promise<string> => routeIdOf(subtle, key.relayKey.publicJwk)

const isPrivateMachineEndpointKeyFile = (
  metadata: Pick<Stats, "mode" | "nlink" | "uid">,
  uid: number,
): boolean =>
  (metadata.mode & 0o777) === 0o600 &&
  metadata.nlink === 1 &&
  metadata.uid === uid

export const readMachineEndpointKey = async (options: {
  readonly stateDirectory: string
  readonly expected: MachineEndpointKeyIdentity
  readonly ownerUid: number | undefined
}): Promise<MachineEndpointKey | undefined> => {
  const ownerUid = options.ownerUid
  if (ownerUid === undefined) throw refused()
  const path = machineEndpointKeyPath(options.stateDirectory)
  try {
    await lstat(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined
    throw refused()
  }
  const bytes = await readStableRegularFile({
    path,
    maximumSize: MAXIMUM_DOCUMENT_BYTES,
    accepts: (metadata) => isPrivateMachineEndpointKeyFile(metadata, ownerUid),
    refused,
  })
  let source: string
  try {
    source = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    throw refused()
  }
  return decodeMachineEndpointKey(source, options.expected)
}
