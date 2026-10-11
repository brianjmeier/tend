/** A home tells a paired key-phone only routes with a durably verified seal
 * pin. A matching live binding confirms it; an offline machine retains the
 * saved pin. Live data alone cannot create or change catalog authority. No
 * relay credential, endpoint secret or grant enters this catalog. */
import type { MachineLine } from "../../../../packages/protocol/src/phone-gateway-wire"
import { routePath } from "../../../../packages/protocol/src/route-relay-wire"
import type { MachineEndpointIntent } from "./machine-endpoint-ledger"
import type { MachineSealBinding } from "./machine-endpoint"

const FINGERPRINT = /^[a-z2-7]{32}$/

export const machinePhoneCatalog = async (input: {
  readonly installationId: string
  readonly relayUrl: string
  readonly intents: readonly MachineEndpointIntent[]
  readonly bindingFor: (intent: MachineEndpointIntent) => Promise<MachineSealBinding | undefined>
}): Promise<MachineLine[]> => {
  const relay = new URL(input.relayUrl)
  if (!(["ws:", "wss:"].includes(relay.protocol)) || relay.username || relay.password || relay.search || relay.hash) {
    throw new Error("The relay URL for machine phone routes is invalid.")
  }
  const lineFor = async (intent: MachineEndpointIntent): Promise<MachineLine | undefined> => {
    if (intent.route.kind !== "recorded" || intent.route.phoneActivationPending === true ||
        intent.route.fingerprint === undefined || !FINGERPRINT.test(intent.route.fingerprint) ||
        intent.installationId !== input.installationId) return undefined
    const route = intent.route
    const fingerprint = intent.route.fingerprint
    let binding: MachineSealBinding | undefined
    try { binding = await input.bindingFor(intent) } catch { binding = undefined }
    if (binding !== undefined && (binding.version !== 1 || binding.machineId !== intent.machineId ||
        binding.installationId !== input.installationId || binding.machineRouteId !== route.machineRouteId ||
        !FINGERPRINT.test(binding.fingerprint))) return undefined
    if (binding !== undefined && binding.fingerprint !== fingerprint) return undefined
    const line = new URL(relay)
    line.pathname = routePath(route.machineRouteId, "pipe")
    return { machineId: intent.machineId, routeId: route.machineRouteId, fingerprint, line: line.toString() }
  }
  const catalog: MachineLine[] = []
  for (const intent of input.intents) {
    if (catalog.length >= 32) break
    const line = await lineFor(intent)
    if (line !== undefined) catalog.push(line)
  }
  return catalog
}
