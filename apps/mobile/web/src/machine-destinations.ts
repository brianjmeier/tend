/** A paired phone learns machine routes only from the authenticated home
 * `/v1/lines` answer. This writes no credential: the one device key stays in
 * the existing vault on this installation origin. */
import { isRouteId } from "../../../../packages/protocol/src/route-relay-wire"
import { decodeLinesAnswer, isSealFingerprint, type LinesAnswer, type MachineLine } from "../../../../packages/protocol/src/phone-gateway-wire"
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

const sealedUrl = (line: string): URL | null => {
  try { return new URL(line) } catch { return null }
}

const routeOf = (url: URL): string | null => {
  const route = /^\/r\/([a-z2-7]{26})\/pipe$/.exec(url.pathname)?.[1]
  return isRouteId(route) ? route : null
}

const isSealedLine = (url: URL): boolean =>
  (url.protocol === "ws:" || url.protocol === "wss:") && !url.username && !url.password && !url.search && !url.hash

const catalogOf = (answer: LinesAnswer, expectedFingerprint?: string): HomeMachineCatalog | null => {
  if (answer.machines === undefined || answer.fingerprint === null || !isSealFingerprint(answer.fingerprint) ||
      (expectedFingerprint !== undefined && answer.fingerprint !== expectedFingerprint)) return null
  const home = answer.lines.find(line => line.kind === "relay")
  if (home === undefined) return null
  const homeUrl = sealedUrl(home.url)
  const homeRoute = homeUrl === null ? null : routeOf(homeUrl)
  if (homeUrl === null || homeRoute === null || !isSealedLine(homeUrl)) return null
  const parsed = answer.machines.map(machine => ({ machine, url: sealedUrl(machine.line) }))
  const isRefused = parsed.some(({ machine, url }) =>
    url === null || !isSealedLine(url) || url.origin !== homeUrl.origin ||
    routeOf(url) !== machine.routeId || machine.routeId === homeRoute || machine.machineId === "local")
  if (isRefused) return null
  if (new Set(answer.machines.map(machine => machine.machineId)).size !== answer.machines.length) return null
  if (new Set(answer.machines.map(machine => machine.routeId)).size !== answer.machines.length) return null
  return { home: { kind: "sealed", lines: [home.url], fingerprint: answer.fingerprint, audience: "home" }, machines: answer.machines }
}

export const readHomeMachineCatalog = (storage: Storage, expectedFingerprint?: string): HomeMachineCatalog | null => {
  try {
    const raw = storage.getItem(CATALOG_KEY)
    return raw === null ? null : catalogOf(decodeLinesAnswer(JSON.parse(raw)), expectedFingerprint)
  } catch { return null }
}

export const forgetHomeMachineCatalog = (storage: Storage): void => {
  try { storage.removeItem(CATALOG_KEY) } catch { }
}

const nativeApiBase = (baseUrl: string, trustedOrigin: string): URL => {
  const refused = () => new Error("The native machine API origin was refused.")
  try {
    const root = new URL(trustedOrigin), base = new URL(baseUrl)
    const loopback = (url: URL) => url.protocol === "http:" && url.hostname === "127.0.0.1" &&
      Number(url.port) >= 1024 && Number(url.port) <= 65_535 && !url.username && !url.password && !url.search && !url.hash
    if (!loopback(root) || root.origin !== trustedOrigin || !loopback(base) || base.href !== baseUrl ||
        base.origin === root.origin || !/^\/_tend\/peers\/[a-f0-9]{64}\/$/.test(base.pathname)) throw refused()
    return base
  } catch { throw refused() }
}

/** Decode only the authenticated native mount command's answer. API-only
 * ports hold no UI or key storage; the installation app keeps its one origin. */
export const decodeMountedMachineCatalog = (value: unknown, trustedOrigin: string): MountedMachineCatalog | null => {
  if (value === null) return null
  const refused = () => new Error("The native machine catalog was refused.")
  const object = (candidate: unknown): candidate is Record<string, unknown> => typeof candidate === "object" && candidate !== null && !Array.isArray(candidate)
  if (!object(value) || Object.keys(value).sort().join(",") !== "home,machines" || !Array.isArray(value.machines) || value.machines.length > 32) throw refused()
  const destination = (candidate: unknown, maximumLines: number): { lines: string[]; fingerprint: string; baseUrl: string; audience: unknown } => {
    if (!object(candidate) || Object.keys(candidate).some(key => !["kind", "lines", "fingerprint", "baseUrl", "audience"].includes(key)) ||
        (candidate.kind !== undefined && candidate.kind !== "sealed") || !Array.isArray(candidate.lines) || candidate.lines.length === 0 || candidate.lines.length > maximumLines ||
        candidate.lines.some(line => typeof line !== "string" || line.length > 2048) || typeof candidate.fingerprint !== "string" ||
        !isSealFingerprint(candidate.fingerprint) || typeof candidate.baseUrl !== "string" ||
        (candidate.audience !== undefined && typeof candidate.audience !== "string")) throw refused()
    nativeApiBase(candidate.baseUrl, trustedOrigin)
    return { lines: [...candidate.lines] as string[], fingerprint: candidate.fingerprint, baseUrl: candidate.baseUrl, audience: candidate.audience }
  }
  const home = destination(value.home, 16), machines = value.machines.map(machine => destination(machine, 1))
  if (home.audience !== undefined && home.audience !== "home") throw refused()
  if (new Set([home, ...machines].map(item => new URL(item.baseUrl).origin)).size !== machines.length + 1) throw new Error("The native machine API origins must be independent.")
  try {
    let relay: { origin: string; route: string } | undefined
    for (const alternative of home.lines) {
      const line = new URL(alternative)
      if (!isSealedLine(line)) throw refused()
      if (line.pathname !== "/pipe") {
        const route = routeOf(line)
        if (route === null || (relay !== undefined && (relay.route !== route || relay.origin !== line.origin))) throw refused()
        relay = { origin: line.origin, route }
      }
    }
    if (machines.length > 0 && relay === undefined) throw refused()
    const routes = new Set<string>()
    const machineDestinations: MountedDestination[] = machines.map(machine => {
      const line = new URL(machine.lines[0]!)
      const route = routeOf(line)
      if (!isSealedLine(line) || route === null || line.origin !== relay!.origin || route === relay!.route || routes.has(route) ||
          (machine.audience !== undefined && machine.audience !== route)) throw refused()
      routes.add(route)
      return { kind: "sealed", lines: machine.lines, fingerprint: machine.fingerprint, baseUrl: machine.baseUrl, audience: route }
    })
    const homeDestination: MountedDestination = { kind: "sealed", lines: home.lines, fingerprint: home.fingerprint, baseUrl: home.baseUrl, audience: "home" }
    return { home: homeDestination, machines: machineDestinations }
  } catch { throw refused() }
}

/** Bases come exclusively from authenticated native IPC, never /v1/lines.
 * The native API listener also binds CORS to this exact trusted app origin. */
export const fetchFromMountedDestination = (fetch: FetchLike, baseUrl: string, trustedOrigin: string): FetchLike => {
  const base = nativeApiBase(baseUrl, trustedOrigin)
  return async (path, init) => {
    const route = new URL(path, base.origin)
    if (route.origin !== base.origin) throw new Error("The request has another origin.")
    const pathname = path.split("?")[0]!
    if (!pathname.startsWith("/v1/") || route.hash || /[%\\\x00-\x20\x7f-\uffff]/.test(pathname) || pathname.includes("//") ||
        pathname.split("/").some(part => part === "." || part === "..")) throw new Error("The request has no plain daemon route.")
    return fetch(new URL(`${route.pathname.slice(1)}${route.search}`, base).toString(), { ...init, credentials: "include", mode: "cors", redirect: "error" })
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
    const catalog = admitted.machines.map(machine => ({ kind: "sealed" as const, lines: [machine.line], fingerprint: machine.fingerprint, audience: machine.routeId }))
    const store = createDestinationStore(input.storage, relay.toString())
    if (input.syncNative !== undefined) await input.syncNative(admitted.home, catalog)
    if (input.admits?.() === false) return false
    store.remember(admitted.home)
    store.rememberMachines(catalog)
    input.storage.setItem(CATALOG_KEY, JSON.stringify(answer))
    return true
  } catch { return false }
}
