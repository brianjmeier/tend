/** Installation-root client for one idempotent relay machine enrollment. */

import { createHash } from "node:crypto"

import { RELAY_MACHINE_ENROLL_PATH } from "../../../../packages/protocol/src/relay-routes"
import type { MachineEndpointIntent } from "./machine-endpoint-ledger"
import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"

export type MachineEnrollmentReceipt = Readonly<{
  installationId: string
  machineRouteId: string
  generation: 0
}>

export const machineEnrollmentUrl = (relayUrl: string): string => {
  const url = new URL(relayUrl)
  if (url.protocol === "ws:") url.protocol = "http:"
  else if (url.protocol === "wss:") url.protocol = "https:"
  else if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("The relay enrollment URL is invalid.")
  }
  url.pathname = RELAY_MACHINE_ENROLL_PATH
  url.search = ""
  url.hash = ""
  return url.toString()
}

export const enrollMachineEndpoint = async (options: {
  readonly relayUrl: string
  readonly home: Readonly<{
    id: string
    secret: string
    generation: number
  }>
  readonly intent: MachineEndpointIntent
  readonly fetch?: typeof globalThis.fetch
}): Promise<MachineEnrollmentReceipt> => {
  if (
    options.home.id !== options.intent.installationId ||
    !Number.isSafeInteger(options.home.generation) ||
    options.home.generation < 0
  ) {
    throw new Error("The machine enrollment was refused.")
  }
  const response = await (options.fetch ?? globalThis.fetch)(
    machineEnrollmentUrl(options.relayUrl),
    {
      method: "POST",
      headers: {
        authorization: `Tend-Home ${options.home.secret}`,
        "content-type": "application/json",
        "x-tend-home-generation": String(options.home.generation),
      },
      body: JSON.stringify({
        installationId: options.intent.installationId,
        machineRouteId: options.intent.machineRouteId,
        generation: options.intent.generation,
        secretDigest: createHash("sha256")
          .update(options.intent.secret)
          .digest("hex"),
      }),
    },
  )
  if (!response.ok) {
    throw new Error(`The relay refused machine enrollment (${response.status}).`)
  }
  let value: unknown
  try {
    value = await response.json()
  } catch {
    throw new Error("The relay returned an invalid machine enrollment receipt.")
  }
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["installationId", "machineRouteId", "generation"]) ||
    value.installationId !== options.intent.installationId ||
    value.machineRouteId !== options.intent.machineRouteId ||
    value.generation !== options.intent.generation
  ) {
    throw new Error("The relay returned an invalid machine enrollment receipt.")
  }
  return {
    installationId: value.installationId,
    machineRouteId: value.machineRouteId,
    generation: value.generation,
  }
}
