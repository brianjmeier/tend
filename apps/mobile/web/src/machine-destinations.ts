/** A paired phone learns machine routes only from the authenticated home
 * `/v1/lines` answer. This writes no credential: the one device key stays in
 * the existing vault on this installation origin. */
import { decodeLinesAnswer } from "../../../../packages/protocol/src/phone-gateway-wire"
import { readBoundedResponseText } from "../../../../packages/protocol/src/bounded-response"
import type { FetchLike } from "../../../../packages/renderer/src/shell/pairing"
import { wirePath } from "../../../../packages/renderer/src/shell/wire-path"
import { createDestinationStore } from "../../bootstrap/connection-model.js"
import type { SealedDestination } from "../../bootstrap/connection-model.js"

export const rememberHomeMachineLines = async (input: {
  readonly storage: Storage
  readonly fetch: FetchLike
  readonly syncNative?: (home: SealedDestination, machines: readonly SealedDestination[]) => Promise<void>
}): Promise<boolean> => {
  try {
    const response = await input.fetch(wirePath("/v1/lines"), { credentials: "include", cache: "no-store" })
    if (!response.ok) return false
    const answer = decodeLinesAnswer(JSON.parse(await readBoundedResponseText(response, 16 * 1024)))
    if (answer.machines === undefined || answer.fingerprint === null || !/^[a-z2-7]{32}$/.test(answer.fingerprint)) return false
    const home = answer.lines.find(line => line.kind === "relay")
    if (home === undefined) return false
    const url = new URL(home.url)
    const installationId = /^\/h\/([a-z2-7]{26})\/pipe$/.exec(url.pathname)?.[1]
    if (installationId === undefined || !["ws:", "wss:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) return false
    const relay = new URL(url)
    relay.protocol = url.protocol === "wss:" ? "https:" : "http:"
    relay.pathname = "/"
    const catalog = answer.machines.map(machine => ({ kind: "sealed" as const, lines: [machine.line], fingerprint: machine.fingerprint }))
    if (answer.machines.some(machine => {
      try {
        const line = new URL(machine.line)
        return line.origin !== url.origin || !line.pathname.startsWith(`/i/${installationId}/m/`)
      } catch { return true }
    })) return false
    const store = createDestinationStore(input.storage, relay.toString())
    const homeDestination = { kind: "sealed" as const, lines: [home.url], fingerprint: answer.fingerprint }
    if (input.syncNative !== undefined) await input.syncNative(homeDestination, catalog)
    store.remember(homeDestination)
    store.rememberMachines(catalog)
    return true
  } catch { return false }
}
