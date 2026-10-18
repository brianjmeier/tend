/** Stopped-service file custody for first phone activation of an inert managed
 * installation. A pre-existing phone publication is never claimed as ours. */

import { isHomeId } from "../../../../packages/protocol/src/home-id"
import { isRemoteMachineId } from "./machine-id"
import { isRouteId } from "../../../../packages/protocol/src/route-relay-wire"

export const managedPhoneFilesCommand = (input: {
  readonly runtimePath: string
  readonly stateDirectory: string
  readonly ownerUid: string
  readonly action: "prepare" | "restore" | "check"
  readonly gateway: string
  readonly relay: string
  readonly route: string
}): Readonly<{ argv: readonly string[]; stdin: string }> => {
  if (!/^\/[A-Za-z0-9_./-]{1,1023}$/.test(input.stateDirectory) ||
      !/^(0|[1-9][0-9]{0,9})$/.test(input.ownerUid) ||
      input.gateway.length > 1024 * 1024 || input.relay.length > 4096 ||
      (input.route !== "" && !isRouteId(input.route))) {
    throw new Error("The managed phone file custody was refused.")
  }
  return {
    argv: [input.runtimePath, "--managed-phone-maintenance-v1", "phone-files",
      input.stateDirectory, input.ownerUid, input.action],
    stdin: JSON.stringify({ gateway: input.gateway, relay: input.relay, route: input.route }),
  }
}

export const retirePreCutoverPhoneFilesCommand = (input: {
  readonly runtimePath: string
  readonly stateDirectory: string
  readonly ownerUid: string
}): readonly string[] => {
  if (!/^\/[A-Za-z0-9_./-]{1,1023}$/.test(input.stateDirectory) ||
      !/^(0|[1-9][0-9]{0,9})$/.test(input.ownerUid)) {
    throw new Error("The managed phone file custody was refused.")
  }
  return [input.runtimePath, "--managed-phone-maintenance-v1", "retire-pre-cutover-phone-files",
    input.stateDirectory, input.ownerUid]
}

export const activationMarkerStandsCommand = (input: {
  readonly runtimePath: string
  readonly stateDirectory: string
  readonly ownerUid: string
}): readonly string[] => {
  if (!/^\/[A-Za-z0-9_./-]{1,1023}$/.test(input.stateDirectory) ||
      !/^(0|[1-9][0-9]{0,9})$/.test(input.ownerUid)) {
    throw new Error("The managed phone file custody was refused.")
  }
  return [input.runtimePath, "--managed-phone-maintenance-v1", "activation-marker-stands",
    input.stateDirectory, input.ownerUid]
}

export const endpointKeyCommand = (input: {
  readonly runtimePath: string
  readonly stateDirectory: string
  readonly ownerUid: string
  readonly machineId: string
  readonly installationId: string
  readonly action: "mint" | "read"
}): readonly string[] => {
  if (!/^\/[A-Za-z0-9_./-]{1,1023}$/.test(input.stateDirectory) ||
      !/^(0|[1-9][0-9]{0,9})$/.test(input.ownerUid) ||
      !isRemoteMachineId(input.machineId) ||
      !isHomeId(input.installationId)) {
    throw new Error("The machine endpoint key command was refused.")
  }
  return [input.runtimePath, "--managed-phone-maintenance-v1", "endpoint-key",
    input.stateDirectory, input.ownerUid, input.machineId, input.installationId, input.action]
}

const ENDPOINT_KEY_ANSWER = /^endpoint-key-v1 ([^\n]+)\n$/

export const routeFromEndpointKeyAnswer = (stdout: string): string | undefined => {
  const route = ENDPOINT_KEY_ANSWER.exec(stdout)?.[1]
  return route !== undefined && isRouteId(route) ? route : undefined
}

const RETIRED_ENDPOINT_KEY = "endpoint-key-absent-v1\n"

export const recoveryEndpointKeyCommand = (input: {
  readonly runtimePath: string
  readonly stateDirectory: string
  readonly ownerUid: string
  readonly machineId: string
  readonly installationId: string
}): readonly string[] => ["/bin/sh", "-c", String.raw`
set -eu
set -f
[ "$#" -ge 3 ]
state=$1; uid=$2; shift 2
file_uid() { stat -c %u "$1" 2>/dev/null || stat -f %u "$1"; }
file_mode() { stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1"; }
[ -d "$state" ]; [ ! -L "$state" ]
[ "$(file_uid "$state")" = "$uid" ]; [ "$(file_mode "$state")" = 700 ]
key="$state/machine-endpoint-v2.json"
if [ ! -e "$key" ] && [ ! -L "$key" ]; then printf 'endpoint-key-absent-v1\n'; exit 0; fi
exec "$@"
`, "tend-recovery-endpoint-key", input.stateDirectory, input.ownerUid, ...endpointKeyCommand({ ...input, action: "read" })]

export const recoveryEndpointKeyAgrees = (answer: Readonly<{ exitCode: number; stdout: string }>, machineRouteId: string): boolean =>
  answer.exitCode === 0 && (answer.stdout === RETIRED_ENDPOINT_KEY || routeFromEndpointKeyAnswer(answer.stdout) === machineRouteId)
