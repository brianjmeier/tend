import { randomBytes, randomUUID } from "node:crypto"
import { mkdir } from "node:fs/promises"
import type { DaemonScope } from "../../../apps/daemon/src/runtime/daemon-runtime"
import { realTimers } from "../../../apps/daemon/src/runtime/timers"
import { createPhoneGateway, gatewayDocumentAt } from "../../../apps/daemon/src/phone/phone-gateway"

export async function createOwnedGateway(scope: DaemonScope, directory: string) {
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const document = gatewayDocumentAt(directory)
  if (!await Bun.file(directory + "/gateway.json").exists()) await document.save({ enabled: false, port: 0, devices: [] })
  const gateway = await createPhoneGateway({ subtle: crypto.subtle, scope, lan: "off", timers: realTimers, now: Date.now, random: bytes => randomBytes(bytes), randomId: randomUUID, document, bind: "127.0.0.1", addresses: () => [] })
  await gateway.open({ health: () => Response.json({ status: "ready", boundary: "Owned QA gateway; device/application routes are unavailable" }), wire: async () => Response.json({ error: { message: "Device/application routes are outside this QA fixture." } }, { status: 503 }) })
  return gateway
}
