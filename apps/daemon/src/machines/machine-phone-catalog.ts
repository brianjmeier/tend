/** A home tells a paired key-phone only routes with a durably verified seal
 * pin. A matching live binding confirms it; an offline machine retains the
 * saved pin. Live data alone cannot create or change catalog authority. No
 * relay credential, endpoint secret or grant enters this catalog. */
import type { MachineLine } from "../../../../packages/protocol/src/phone-gateway-wire"
import type { MachineEndpointIntent } from "./machine-endpoint-ledger"
import type { MachineSealBinding } from "./machine-endpoint"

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
  const catalog: MachineLine[] = []
  for (const intent of input.intents) {
    if (!intent.enrolled || intent.phoneActivationPending === true ||
        intent.fingerprint === undefined || !/^[a-z2-7]{32}$/.test(intent.fingerprint) ||
        intent.installationId !== input.installationId || catalog.length >= 32) continue
    let binding: MachineSealBinding | undefined
    try { binding = await input.bindingFor(intent) } catch { /* A verified saved pin still names this route. */ }
    if (binding !== undefined && (binding.version !== 1 || binding.machineId !== intent.machineId || binding.installationId !== input.installationId ||
        binding.machineRouteId !== intent.machineRouteId || !/^[a-z2-7]{32}$/.test(binding.fingerprint))) continue
    if (binding !== undefined && binding.fingerprint !== intent.fingerprint) continue
    const fingerprint = intent.fingerprint
    const line = new URL(relay)
    line.pathname = `/i/${intent.installationId}/m/${intent.machineRouteId}/pipe`
    catalog.push({ machineId: intent.machineId, routeId: intent.machineRouteId, fingerprint, line: line.toString() })
  }
  return catalog
}
