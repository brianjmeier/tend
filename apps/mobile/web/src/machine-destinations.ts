/** A paired phone learns machine routes only from the authenticated home
 * `/v1/lines` answer. This writes no credential: the one device key stays in
 * the existing vault on this installation origin. */
import { decodeLinesAnswer, type LinesAnswer, type MachineLine } from "../../../../packages/protocol/src/phone-gateway-wire"
import { readBoundedResponseText } from "../../../../packages/protocol/src/bounded-response"
import type { FetchLike } from "../../../../packages/renderer/src/shell/pairing"
import { wirePath } from "../../../../packages/renderer/src/shell/wire-path"
import { createDestinationStore } from "../../bootstrap/connection-model.js"
import type { SealedDestination } from "../../bootstrap/connection-model.js"

const CATALOG_KEY = "tend.machine-catalog"

export type HomeMachineCatalog = {
  readonly home: SealedDestination
  readonly machines: readonly MachineLine[]
}

export type MountedDestination = SealedDestination & { readonly baseUrl: string }
export type MountedMachineCatalog = {
  readonly home: MountedDestination
  readonly machines: readonly MountedDestination[]
}

const catalogOf = (answer: LinesAnswer, expectedFingerprint?: string): HomeMachineCatalog | null => {
  if (answer.machines === undefined || answer.fingerprint === null || !/^[a-z2-7]{32}$/.test(answer.fingerprint) ||
      (expectedFingerprint !== undefined && answer.fingerprint !== expectedFingerprint)) return null
  const home = answer.lines.find(line => line.kind === "relay")
  if (home === undefined) return null
  const url = new URL(home.url)
  const installationId = /^\/h\/([a-z2-7]{26})\/pipe$/.exec(url.pathname)?.[1]
  if (installationId === undefined || !["ws:", "wss:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) return null
  if (new Set(answer.machines.map(machine => machine.machineId)).size !== answer.machines.length ||
      answer.machines.some(machine => machine.machineId === "local" || new URL(machine.line).origin !== url.origin || !new URL(machine.line).pathname.startsWith(`/i/${installationId}/m/`))) return null
  return { home: { kind: "sealed", lines: [home.url], fingerprint: answer.fingerprint }, machines: answer.machines }
}

export const readHomeMachineCatalog = (storage: Storage, expectedFingerprint?: string): HomeMachineCatalog | null => {
  try {
    const raw = storage.getItem(CATALOG_KEY)
    return raw === null ? null : catalogOf(decodeLinesAnswer(JSON.parse(raw)), expectedFingerprint)
  } catch { return null }
}

/** Only native-mounted bases on this trusted origin can transport a source. */
export const fetchFromMountedDestination = (fetch: FetchLike, baseUrl: string, trustedOrigin: string): FetchLike => {
  const base = new URL(baseUrl)
  if (base.origin !== trustedOrigin || base.username || base.password || base.search || base.hash ||
      !/^\/_tend\/peers\/[a-f0-9]{64}\/$/.test(base.pathname)) throw new Error("The mounted source has another origin.")
  return async (path, init) => {
    const route = new URL(path, base.origin)
    if (route.origin !== base.origin) throw new Error("The request has another origin.")
    if (!route.pathname.startsWith("/v1/")) throw new Error("The request has no daemon route.")
    return fetch(new URL(`${route.pathname.slice(1)}${route.search}`, base).toString(), init)
  }
}

export const rememberHomeMachineLines = async (input: {
  readonly storage: Storage
  readonly fetch: FetchLike
  readonly syncNative?: (home: SealedDestination, machines: readonly SealedDestination[]) => Promise<void>
  readonly expectedFingerprint?: string
  readonly admits?: () => boolean
  readonly signal?: AbortSignal
}): Promise<boolean> => {
  try {
    const response = await input.fetch(wirePath("/v1/lines"), { credentials: "include", cache: "no-store", signal: input.signal })
    if (!response.ok) return false
    const answer = decodeLinesAnswer(JSON.parse(await readBoundedResponseText(response, 16 * 1024, input.signal)))
    const admitted = catalogOf(answer, input.expectedFingerprint)
    if (admitted === null || input.admits?.() === false) return false
    const relay = new URL(admitted.home.lines[0]!)
    relay.protocol = relay.protocol === "wss:" ? "https:" : "http:"
    relay.pathname = "/"
    const catalog = admitted.machines.map(machine => ({ kind: "sealed" as const, lines: [machine.line], fingerprint: machine.fingerprint }))
    const store = createDestinationStore(input.storage, relay.toString())
    if (input.syncNative !== undefined) await input.syncNative(admitted.home, catalog)
    if (input.admits?.() === false) return false
    store.remember(admitted.home)
    store.rememberMachines(catalog)
    input.storage.setItem(CATALOG_KEY, JSON.stringify(answer))
    return true
  } catch { return false }
}
