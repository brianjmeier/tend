import { isHomeId } from "../../../../packages/protocol/src/home-id"
import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { isDaemonInstanceId } from "../../../../packages/protocol/src/daemon-identity"
import { isRemoteMachineId } from "./machine-id"
import { isRouteId } from "../../../../packages/protocol/src/route-relay-wire"
import type { DaemonScope } from "../runtime/daemon-runtime"
import type { Clock } from "../runtime/timers"

import {
  routeOfMachineEndpointKey,
  type MachineEndpointKey,
} from "./machine-endpoint-key"
import { createRouteLink, type LinkSocket, type RelayLink, type RelayLinkLog, type SealedPipeFactory } from "../phone/relay-link"

export type MachineEndpoint = Pick<RelayLink, "status" | "stop">

export const openMachineEndpoint = async (options: {
  readonly scope: DaemonScope
  readonly clock: Clock
  readonly relayUrl: string
  readonly dial: (url: string) => LinkSocket
  readonly log: RelayLinkLog
  readonly answer: (request: Request, admit: () => void) => Promise<Response>
  readonly openSealedPipe: SealedPipeFactory
  readonly key: MachineEndpointKey
  readonly subtle: SubtleCrypto
}): Promise<MachineEndpoint | undefined> => {
  const key = options.key

  const link = createRouteLink({
    timers: options.clock,
    now: options.clock.now,
    scope: options.scope,
    relayUrl: options.relayUrl,
    key: key.relayKey,
    route: await routeOfMachineEndpointKey(options.subtle, key),
    subtle: options.subtle,
    endpointKind: "machine",
    answer: options.answer,
    openSealedPipe: options.openSealedPipe,
    dial: options.dial,
    log: options.log,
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
      typeof value.machineRouteId !== "string" || !isRouteId(value.machineRouteId)) return undefined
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
