import { isHomeId } from "../../../../packages/protocol/src/home-id"
import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { isDaemonInstanceId } from "../../../../packages/protocol/src/daemon-identity"
import { isRemoteMachineId } from "./machine-id"
import { RELAY_ROUTING_ID_PATTERN } from "../phone/relay-identity"
import type { DaemonScope } from "../runtime/daemon-runtime"
import type { Clock } from "../runtime/timers"

import {
  readMachineEndpointKey,
  routeOfMachineEndpointKey,
  type MachineEndpointKey,
} from "./machine-endpoint-key"
import { createRouteLink, type RelayLink, type SealedPipeFactory } from "../phone/relay-link"

export type MachineEndpoint = Pick<RelayLink, "status" | "stop">

export const openMachineEndpoint = async (options: {
  readonly scope: DaemonScope
  readonly clock: Clock
  readonly stateDirectory: string
  readonly machineId: string
  readonly installationId: string
  readonly relayUrl: string
  readonly answer: (request: Request) => Promise<Response>
  readonly openSealedPipe: SealedPipeFactory
  readonly key?: MachineEndpointKey
}): Promise<MachineEndpoint | undefined> => {
  const key =
    options.key ??
    (await readMachineEndpointKey({
      stateDirectory: options.stateDirectory,
      expected: { machineId: options.machineId, installationId: options.installationId },
    }))
  if (key === undefined) return undefined

  const link = createRouteLink({
    timers: options.clock,
    now: options.clock.now,
    scope: options.scope,
    relayUrl: options.relayUrl,
    key: key.relayKey,
    route: await routeOfMachineEndpointKey(crypto.subtle, key),
    endpointKind: "machine",
    answer: options.answer,
    openSealedPipe: options.openSealedPipe,
  })
  link.connect()
  return link
}

export type MachineSealBindingRequest = Readonly<{ version: 1; machineId: string; installationId: string; machineRouteId: string }>
export type MachineSealBinding = MachineSealBindingRequest & Readonly<{ fingerprint: string; daemonInstanceId: string }>
export const MACHINE_SEAL_BINDING_PATH = "/v1/machines/seal-binding"
export const MACHINE_SEAL_BINDING_MAX_BYTES = 2 * 1024

export const decodeMachineSealBindingRequest = (value: unknown): MachineSealBindingRequest | undefined => {
  if (!isRecord(value) || !hasExactKeys(value, ["version", "machineId", "installationId", "machineRouteId"]) ||
      value.version !== 1 || !isRemoteMachineId(value.machineId) ||
      typeof value.installationId !== "string" || !isHomeId(value.installationId) ||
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
