import type { DaemonScope } from "../runtime/daemon-runtime"
/** A remote daemon's outbound, machine-scoped relay endpoint. */

import {
  loadMachineEndpointCredential,
  type MachineEndpointCredential,
} from "./machine-endpoint-credential"
import { createMachineLink, type MachineLink } from "../phone/relay-link"

export type MachineEndpoint = Pick<MachineLink, "status" | "stop">

export const openMachineEndpoint = async (options: {
  readonly scope: DaemonScope
  readonly stateDirectory: string
  readonly machineId: string
  readonly relayUrl: string
  /** The existing phone door remains the device/session authority. The
   *  machine credential authenticates only this outbound relay carrier. */
  readonly answer: (request: Request) => Promise<Response>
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
  })
  link.connect()
  return link
}
