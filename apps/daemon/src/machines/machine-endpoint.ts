import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { isDaemonInstanceId } from "../../../../packages/protocol/src/daemon-identity"
import { isRemoteMachineId } from "./machine-id"
import { RELAY_ROUTING_ID_PATTERN } from "../phone/relay-identity"
import type { DaemonScope } from "../runtime/daemon-runtime"
/** A remote daemon's outbound, machine-scoped relay endpoint. */

import {
  loadMachineEndpointCredential,
  type MachineEndpointCredential,
} from "./machine-endpoint-credential"
import { createMachineLink, type MachineLink, type SealedPipeFactory } from "../phone/relay-link"

export type MachineEndpoint = Pick<MachineLink, "status" | "stop">

export const openMachineEndpoint = async (options: {
  readonly scope: DaemonScope
  readonly stateDirectory: string
  readonly machineId: string
  readonly relayUrl: string
  /** The existing phone door remains the device/session authority. The
   *  machine credential authenticates only this outbound relay carrier. */
  readonly answer: (request: Request) => Promise<Response>
  readonly openSealedPipe: SealedPipeFactory
  readonly credential?: MachineEndpointCredential
}): Promise<MachineEndpoint | undefined> => {
  const credential =
    options.credential ??
    (await loadMachineEndpointCredential({
      stateDirectory: options.stateDirectory,
      expectedMachineId: options.machineId,
    }))
  if (credential === undefined) return undefined

  const link = createMachineLink({
    scope: options.scope,
    relayUrl: options.relayUrl,
    identity: credential,
    answer: options.answer,
    openSealedPipe: options.openSealedPipe,
  })
  link.connect()
  return link
}

/** Private managed-control read. These fields never convey a device grant. */
export type MachineSealBindingRequest = Readonly<{ version: 1; machineId: string; installationId: string; machineRouteId: string }>
export type MachineSealBinding = MachineSealBindingRequest & Readonly<{ fingerprint: string; daemonInstanceId: string }>
export const MACHINE_SEAL_BINDING_PATH = "/v1/machines/seal-binding"
export const MACHINE_SEAL_BINDING_MAX_BYTES = 2 * 1024

export const decodeMachineSealBindingRequest = (value: unknown): MachineSealBindingRequest | undefined => {
  if (!isRecord(value) || !hasExactKeys(value, ["version", "machineId", "installationId", "machineRouteId"]) ||
      value.version !== 1 || !isRemoteMachineId(value.machineId) ||
      typeof value.installationId !== "string" || !RELAY_ROUTING_ID_PATTERN.test(value.installationId) ||
      typeof value.machineRouteId !== "string" || !RELAY_ROUTING_ID_PATTERN.test(value.machineRouteId)) return undefined
  return { version: 1, machineId: value.machineId, installationId: value.installationId, machineRouteId: value.machineRouteId }
}
export const decodeMachineSealBinding = (value: unknown, expected: MachineSealBindingRequest): MachineSealBinding | undefined => {
  if (!isRecord(value) || !hasExactKeys(value, ["version", "machineId", "installationId", "machineRouteId", "fingerprint", "daemonInstanceId"])) return undefined
  const { fingerprint, daemonInstanceId, ...identity } = value
  const decoded = decodeMachineSealBindingRequest(identity)
  if (decoded === undefined || decoded.machineId !== expected.machineId || decoded.installationId !== expected.installationId ||
      decoded.machineRouteId !== expected.machineRouteId || typeof fingerprint !== "string" || !/^[a-z2-7]{32}$/.test(fingerprint) ||
      !isDaemonInstanceId(daemonInstanceId)) return undefined
  return { ...decoded, fingerprint, daemonInstanceId }
}
