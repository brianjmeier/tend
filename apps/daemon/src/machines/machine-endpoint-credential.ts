/** One private, machine-bound relay credential installed on a remote machine. */

import type { Stats } from "node:fs"
import { lstat } from "node:fs/promises"
import { join } from "node:path"

import { isRemoteMachineId } from "./machine-id"
import type { MachineEndpointIntent } from "./machine-endpoint-ledger"
import {
  RELAY_ROUTING_ID_PATTERN,
  RELAY_SECRET_PATTERN,
} from "../phone/relay-identity"
import { readStableRegularFile } from "../state/stable-regular-file"
import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"

const DOCUMENT_NAME = "machine-endpoint-v1.json"
const MAXIMUM_DOCUMENT_BYTES = 4 * 1024

export type MachineEndpointCredential = Readonly<{
  version: 1
  machineId: string
  installationId: string
  machineRouteId: string
  generation: 0
  secret: string
}>

const refused = (): Error =>
  new Error("The machine endpoint credential is invalid.")

export const machineEndpointCredentialPath = (
  stateDirectory: string,
): string => join(stateDirectory, DOCUMENT_NAME)

const decodeMachineEndpointCredential = (
  source: string,
  expectedMachineId: string,
): MachineEndpointCredential => {
  let value: unknown
  try {
    value = JSON.parse(source)
  } catch {
    throw refused()
  }
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "version",
      "machineId",
      "installationId",
      "machineRouteId",
      "generation",
      "secret",
    ]) ||
    value.version !== 1 ||
    value.machineId !== expectedMachineId ||
    !isRemoteMachineId(value.machineId) ||
    typeof value.installationId !== "string" ||
    !RELAY_ROUTING_ID_PATTERN.test(value.installationId) ||
    typeof value.machineRouteId !== "string" ||
    !RELAY_ROUTING_ID_PATTERN.test(value.machineRouteId) ||
    value.generation !== 0 ||
    typeof value.secret !== "string" ||
    !RELAY_SECRET_PATTERN.test(value.secret)
  ) {
    throw refused()
  }
  return {
    version: 1,
    machineId: value.machineId,
    installationId: value.installationId,
    machineRouteId: value.machineRouteId,
    generation: 0,
    secret: value.secret,
  }
}

export const encodeMachineEndpointCredential = (
  intent: MachineEndpointIntent,
): string => {
  const credential: MachineEndpointCredential = {
    version: 1,
    machineId: intent.machineId,
    installationId: intent.installationId,
    machineRouteId: intent.machineRouteId,
    generation: intent.generation,
    secret: intent.secret,
  }
  const text = `${JSON.stringify(credential)}\n`
  if (Buffer.byteLength(text) > MAXIMUM_DOCUMENT_BYTES) throw refused()
  decodeMachineEndpointCredential(text, intent.machineId)
  return text
}

type ReadMachineEndpointCredentialOptions = {
  readonly stateDirectory: string
  readonly expectedMachineId: string
  /** Test seam for proving owner mismatch; production always uses getuid. */
  readonly currentUid?: () => number | undefined
}

export const isPrivateMachineEndpointCredentialFile = (
  metadata: Pick<Stats, "mode" | "nlink" | "uid">,
  uid: number | undefined,
): boolean =>
  (metadata.mode & 0o777) === 0o600 &&
  metadata.nlink === 1 &&
  (uid === undefined || metadata.uid === uid)

export const loadMachineEndpointCredential = async (
  options: ReadMachineEndpointCredentialOptions,
): Promise<MachineEndpointCredential | undefined> => {
  if (!isRemoteMachineId(options.expectedMachineId)) throw refused()
  const uid =
    options.currentUid === undefined
      ? process.getuid?.()
      : options.currentUid()
  let directoryMetadata: Awaited<ReturnType<typeof lstat>>
  try {
    directoryMetadata = await lstat(options.stateDirectory)
  } catch {
    throw refused()
  }
  if (
    !directoryMetadata.isDirectory() ||
    directoryMetadata.isSymbolicLink() ||
    (directoryMetadata.mode & 0o777) !== 0o700 ||
    (uid !== undefined && directoryMetadata.uid !== uid)
  ) {
    throw refused()
  }
  const path = machineEndpointCredentialPath(options.stateDirectory)
  try {
    await lstat(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined
    throw refused()
  }
  const bytes = await readStableRegularFile({
    path,
    maximumSize: MAXIMUM_DOCUMENT_BYTES,
    accepts: (metadata) =>
      isPrivateMachineEndpointCredentialFile(metadata, uid),
    refused,
  })
  let source: string
  try {
    source = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    throw refused()
  }
  return decodeMachineEndpointCredential(source, options.expectedMachineId)
}

export const readMachineEndpointCredential = async (
  options: ReadMachineEndpointCredentialOptions,
): Promise<MachineEndpointCredential> => {
  const credential = await loadMachineEndpointCredential(options)
  if (credential === undefined) throw refused()
  return credential
}
