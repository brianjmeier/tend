/**
 * What the desktop, the phone and the daemon say to each other about the
 * phone gateway — the shapes, and the exact decoders both renderers read
 * them through (architecture.md §2: no cast survives the wire).
 *
 * Pure: no node, no I/O. The gateway (`phone-gateway.ts`) speaks these; a
 * page or the shell decodes them; the refusal codes are the words the
 * gateway's door answers with when it says no.
 */

import { decoderWith } from "./decode"
import { decodeConnectionState, type ConnectionState } from "./connection-state"
import { RELAY_DOORS, type RelayDoor } from "./relay-routes"
import { isRecord,
  isIsoStamp,
} from "./wire-vocabulary"

/** The ordinary request limit; machines.upload has its own larger bound. */
export { REQUEST_BODY_BOUND as GATEWAY_REQUEST_BODY_BOUND } from "./request-limits"

/** The two doors a phone comes through: `home` is the arm's private
 *  address, `away` whatever forwards to it from outside. */
export type GatewayDoor = "home" | "away"
export const GATEWAY_DOORS: readonly GatewayDoor[] = ["home", "away"]

export type GatewayAddress = {
  readonly kind: "tailscale" | "lan" | "ipv6"
  readonly address: string
}
export const GATEWAY_ADDRESS_KINDS: readonly GatewayAddress["kind"][] = ["tailscale", "lan", "ipv6"]

/** A LINE: one way a phone's sealed pipe reaches this Mac — its own door
 *  on the LAN or a public IPv6 address, or the relay's pipe door. A phone
 *  tries them nearest first; every one carries the same seal. */
export type GatewayLine = {
  readonly kind: "lan" | "ipv6" | "relay"
  /** `ws://…/pipe` or `wss://…/pipe`. */
  readonly url: string
}
export const GATEWAY_LINE_KINDS: readonly GatewayLine["kind"][] = ["lan", "ipv6", "relay"]

export type PairingCode = {
  readonly code: string
  readonly expiresAt: string
}

export type HomeLinkState = "off" | "connecting" | "connected" | "failed"
export const HOME_LINK_STATES: readonly HomeLinkState[] = ["off", "connecting", "connected", "failed"]

/** The home link as the desktop draws it: where a phone reaches this home
 *  from anywhere while connected, and how the line stands. */
export type HomeLinkStatus = {
  readonly state: HomeLinkState
  /** The typed connection state behind `state` — the same union the desk
   *  reads for a machine (`connection-state.ts`); absent while `off`. */
  readonly connection?: ConnectionState
  /** When the relay last greeted this home. */
  readonly since?: string
  /** Where a phone reaches this home while connected (`https://…/h/<id>`). */
  readonly url: string | null
  readonly relay: string
  /** What the relay said it was in its last hello: its build
   *  (`<version>+<deploy stamp>`) and the doors it offers, from
   *  `RELAY_DOORS`. Absent until a hello, and for a relay too old to say. */
  readonly relayBuild?: string
  readonly relayDoors?: readonly RelayDoor[]
  readonly detail?: string
}

/** A paired phone as the desktop lists it — never its credential. */
export type PairedPhoneView = {
  readonly id: string
  readonly name: string
  readonly pairedAt: string
  readonly connected: boolean
  readonly lastSeenAt?: string
  readonly lastSeenVia?: GatewayDoor
}

export type GatewayStatus = {
  readonly enabled: boolean
  /** Whether a local listener is bound. Relay-only remains false while its
   *  away link is connected. */
  readonly listening: boolean
  readonly port: number
  readonly address: string | null
  readonly url: string | null
  readonly addresses: readonly GatewayAddress[]
  /** The home link; null on a daemon without one. */
  readonly away: HomeLinkStatus | null
  readonly devices: readonly PairedPhoneView[]
  /** Exact durable public-grant ACKs from enrolled machines. A pending
   *  machine may still hold the previous grant while it is offline. */
  readonly grantConvergence?: {
    readonly revision: number
    readonly machines: readonly { readonly machineId: string; readonly state: "pending" | "confirmed" }[]
  }
  /** `url` is what the QR carries: the away link while it is connected —
   *  a phone is never handed a private address — else null. The fragment
   *  carries the code and the seal's fingerprint (`#pair=…&key=…`). */
  readonly code: (PairingCode & { readonly url: string | null }) | null
  /** The seal key's fingerprint — what a phone pins this Mac by. */
  readonly fingerprint: string | null
  /** Where a sealed pipe reaches this Mac right now, nearest first. */
  readonly lines: readonly GatewayLine[]
  /** The relay the person chose, or null for the app's default — the
   *  effective one is `away.relay`. */
  readonly relayUrl: string | null
}

/** `GET /v1/lines`: what a paired phone asks to learn today's doors. */
export type LinesAnswer = {
  /** Null on a door that owns no key: its pipes are refused unopened. */
  readonly fingerprint: string | null
  readonly lines: readonly GatewayLine[]
  /** Home-authored machine routes. A machine door never publishes peers. */
  readonly machines?: readonly MachineLine[]
}

export type MachineLine = {
  readonly machineId: string
  readonly routeId: string
  readonly fingerprint: string
  readonly line: string
}

// ---------------------------------------------------------------------------
// The session proof and its audience (D038, amended by LD-10a).
// ---------------------------------------------------------------------------

/** The route a proof is for: the installation's home, or one machine's
 *  route id. Each gateway door serves exactly one. */
export const HOME_ROUTE = "home"
const MACHINE_ROUTE = /^[a-z2-7]{26}$/
const SEAL_FINGERPRINT = /^[a-z2-7]{32}$/

/** Who a proof is for: a route and that route's seal fingerprint. The
 *  phone learns it from the native door that pinned the line it rides —
 *  never from the gateway answering on that line. */
export type LineAudience = { readonly route: string; readonly fingerprint: string }

/** The header the door stamps on the session nonce's answer, and no other:
 *  `<route>.<fingerprint>`. The door drops whatever a gateway put there. */
export const LINE_AUDIENCE_HEADER = "tend-line-audience"

export const isProofRoute = (value: unknown): value is string =>
  typeof value === "string" && (value === HOME_ROUTE || MACHINE_ROUTE.test(value))
export const isSealFingerprint = (value: unknown): value is string =>
  typeof value === "string" && SEAL_FINGERPRINT.test(value)

export const encodeLineAudience = (audience: LineAudience): string =>
  `${audience.route}.${audience.fingerprint}`

/** The door's word, only whole: anything else is no audience at all. */
export const decodeLineAudience = (value: string | null | undefined): LineAudience | undefined => {
  if (typeof value !== "string") return undefined
  const dot = value.indexOf(".")
  if (dot < 0) return undefined
  const route = value.slice(0, dot)
  const fingerprint = value.slice(dot + 1)
  return isProofRoute(route) && isSealFingerprint(fingerprint) ? { route, fingerprint } : undefined
}

/** The proof format a gateway accepts; the version is signed, too. */
export const SESSION_PROOF_VERSION = 2

/** What a signature covers: the nonce binds it to one challenge, the device
 *  id to one device, the stamp to one moment, and the audience to one route
 *  and the seal that route answered with. The leading version keeps any
 *  signature over an older shape from ever verifying as this one. */
export const sessionProofMessage = (
  nonce: string,
  deviceId: string,
  ts: number,
  audience: LineAudience,
): string =>
  `tend-session/${SESSION_PROOF_VERSION}.${nonce}.${deviceId}.${ts}.${audience.route}.${audience.fingerprint}`

/** The proof a session opens with — what `POST /v1/session` takes. */
export type SessionProof =
  | { readonly kind: "secret"; readonly secret: string }
  | {
      readonly kind: "signature"
      readonly version: typeof SESSION_PROOF_VERSION
      readonly nonce: string
      readonly ts: number
      readonly route: string
      readonly fingerprint: string
      /** base64url of the raw r||s ECDSA signature WebCrypto produces. */
      readonly signature: string
    }

/** `POST /v1/pair`'s answer: `token` only for a secret-holding phone. */
export type PairAnswer = { readonly deviceId: string; readonly token?: string }
/** `POST /v1/session`'s answer; the session itself rides the cookie. */
export type SessionAnswer = { readonly deviceId: string; readonly expiresAt: string }

/** The door's refusal codes — what a page branches on. */
export const DEVICE_UNPAIRED_CODE = "device-unpaired"
export const SESSION_EXPIRED_CODE = "session-expired"
export const SESSION_REFUSED_CODE = "session-refused"
/** A signed proof in a format older than the current one: the phone's Tend
 *  app needs updating. Its key and its pairing stand. */
export const SESSION_PROOF_OUTDATED_CODE = "session-proof-outdated"
/** What the gateway and the phone both say for that refusal. Never "pair
 *  again": the key and the pairing stand. */
export const SESSION_PROOF_OUTDATED_SENTENCE =
  "This phone's Tend app is out of date. Update Tend on this phone, then open it again."
export const PAIR_REFUSED_CODE = "pair-refused"
export const PAIR_BURNT_CODE = "pair-burnt"
export const ORIGIN_REFUSED_CODE = "origin-refused"

const refuse: (why: string) => never = (why) => {
  throw new Error(`The gateway status is not the wire's: ${why}.`)
}

const decode = decoderWith(refuse)
const expectText = decode.expectString
const expectNullableText = decode.expectNullableString
const expectFlag = decode.expectBoolean
const expectKind = decode.expectOneOf
const expectKeys = (value: Record<string, unknown>, known: readonly string[], where: string) =>
  decode.expectKeys(value, [], known, where)
const expectDoors = (value: unknown, where: string): readonly RelayDoor[] => {
  if (!Array.isArray(value)) refuse(`${where} must be an array`)
  return value.map((item, index) => expectKind(item, RELAY_DOORS, `${where}[${index}]`))
}

const decodeAddress = (value: unknown, where: string): GatewayAddress => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, ["kind", "address"], where)
  return {
    kind: expectKind(value.kind, GATEWAY_ADDRESS_KINDS, `${where}.kind`),
    address: expectText(value.address, `${where}.address`),
  }
}

const decodeLine = (value: unknown, where: string): GatewayLine => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, ["kind", "url"], where)
  return {
    kind: expectKind(value.kind, GATEWAY_LINE_KINDS, `${where}.kind`),
    url: expectText(value.url, `${where}.url`),
  }
}

export const decodeLinesAnswer = (value: unknown): LinesAnswer => {
  if (!isRecord(value)) refuse("the lines answer must be an object")
  expectKeys(value, ["fingerprint", "lines", "machines"], "lines")
  if (!Array.isArray(value.lines)) refuse("lines.lines must be a list")
  let machines: MachineLine[] | undefined
  if (value.machines !== undefined) {
    if (!Array.isArray(value.machines) || value.machines.length > 32) refuse("lines.machines must be a bounded list")
    machines = value.machines.map((entry: unknown, index: number): MachineLine => {
      const where = `machines[${index}]`
      if (!isRecord(entry)) refuse(`${where} must be an object`)
      expectKeys(entry, ["machineId", "routeId", "fingerprint", "line"], where)
      if (typeof entry.machineId !== "string" || entry.machineId.length === 0 || entry.machineId.length > 512 ||
          typeof entry.routeId !== "string" || !MACHINE_ROUTE.test(entry.routeId) ||
          !isSealFingerprint(entry.fingerprint) || typeof entry.line !== "string") refuse(`${where} is invalid`)
      let url: URL
      try { url = new URL(entry.line) } catch { return refuse(`${where} has an invalid line`) }
      const route = /^\/i\/[a-z2-7]{26}\/m\/([a-z2-7]{26})\/pipe$/.exec(url.pathname)?.[1]
      if (!(["ws:", "wss:"].includes(url.protocol)) || url.username || url.password || url.search || url.hash || route !== entry.routeId) refuse(`${where} names another route`)
      return { machineId: entry.machineId, routeId: entry.routeId, fingerprint: entry.fingerprint, line: entry.line }
    })
    if (new Set(machines.map(machine => machine.routeId)).size !== machines.length) refuse("lines.machines repeats a route")
  }
  return {
    fingerprint: expectNullableText(value.fingerprint, "lines.fingerprint"),
    lines: value.lines.map((entry, index) => decodeLine(entry, `lines[${index}]`)),
    ...(machines === undefined ? {} : { machines }),
  }
}

const decodePhoneView = (value: unknown, where: string): PairedPhoneView => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, ["id", "name", "pairedAt", "connected", "lastSeenAt", "lastSeenVia"], where)
  const id = expectText(value.id, `${where}.id`)
  const name = expectText(value.name, `${where}.name`)
  if (!isIsoStamp(value.pairedAt)) refuse(`${where}.pairedAt must be a timestamp`)
  const view: PairedPhoneView = {
    id,
    name,
    pairedAt: value.pairedAt,
    connected: expectFlag(value.connected, `${where}.connected`),
  }
  const seen = value.lastSeenAt === undefined ? {} : { lastSeenAt: expectText(value.lastSeenAt, `${where}.lastSeenAt`) }
  if (value.lastSeenVia !== undefined && !(GATEWAY_DOORS as readonly unknown[]).includes(value.lastSeenVia)) {
    refuse(`${where}.lastSeenVia is not a door`)
  }
  const via = value.lastSeenVia === undefined ? {} : { lastSeenVia: value.lastSeenVia as GatewayDoor }
  return { ...view, ...seen, ...via }
}

export const decodeHomeLinkStatus = (value: unknown, where = "away"): HomeLinkStatus => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, ["state", "connection", "since", "url", "relay", "relayBuild", "relayDoors", "detail"], where)
  if (!(HOME_LINK_STATES as readonly unknown[]).includes(value.state)) refuse(`${where}.state is unknown`)
  return {
    state: value.state as HomeLinkState,
    ...(value.connection === undefined ? {} : { connection: decodeConnectionState(value.connection, refuse) }),
    ...(value.since === undefined ? {} : { since: expectText(value.since, `${where}.since`) }),
    url: expectNullableText(value.url, `${where}.url`),
    relay: expectText(value.relay, `${where}.relay`),
    ...(value.relayBuild === undefined ? {} : { relayBuild: expectText(value.relayBuild, `${where}.relayBuild`) }),
    ...(value.relayDoors === undefined ? {} : { relayDoors: expectDoors(value.relayDoors, `${where}.relayDoors`) }),
    ...(value.detail === undefined ? {} : { detail: expectText(value.detail, `${where}.detail`) }),
  }
}

export const decodeGatewayStatus = (value: unknown): GatewayStatus => {
  if (!isRecord(value)) refuse("it must be an object")
  expectKeys(
    value,
    ["enabled", "listening", "port", "address", "url", "addresses", "away", "devices", "code", "fingerprint", "lines", "relayUrl", "grantConvergence"],
    "status",
  )
  if (typeof value.port !== "number" || !Number.isInteger(value.port)) refuse("port must be an integer")
  if (!Array.isArray(value.addresses)) refuse("addresses must be a list")
  if (!Array.isArray(value.devices)) refuse("devices must be a list")
  if (!Array.isArray(value.lines)) refuse("lines must be a list")
  let grantConvergence: GatewayStatus["grantConvergence"]
  if (value.grantConvergence !== undefined) {
    const grants = value.grantConvergence
    if (!isRecord(grants)) refuse("grantConvergence must be an object")
    expectKeys(grants, ["revision", "machines"], "grantConvergence")
    /* The endpoint ledger admits 1,024 legacy entries and the managed
     * capability owner admits 32, which need not be the same machines. */
    if (!Number.isSafeInteger(grants.revision) || (grants.revision as number) < 0 || !Array.isArray(grants.machines) || grants.machines.length > 1056) refuse("grantConvergence is invalid")
    const machines = grants.machines.map((item: unknown, index: number): { machineId: string; state: "pending" | "confirmed" } => {
      if (!isRecord(item)) return refuse(`grantConvergence.machines[${index}] must be an object`)
      expectKeys(item, ["machineId", "state"], `grantConvergence.machines[${index}]`)
      if (typeof item.machineId !== "string" || item.machineId.length === 0 || item.machineId.length > 512 ||
          (item.state !== "pending" && item.state !== "confirmed")) return refuse(`grantConvergence.machines[${index}] is invalid`)
      return { machineId: item.machineId, state: item.state }
    })
    if (new Set(machines.map(item => item.machineId)).size !== machines.length) refuse("grantConvergence repeats a machine")
    grantConvergence = { revision: grants.revision as number, machines }
  }
  let code: GatewayStatus["code"] = null
  if (value.code !== null) {
    if (!isRecord(value.code)) refuse("code must be an object or null")
    expectKeys(value.code, ["code", "expiresAt", "url"], "code")
    code = {
      code: expectText(value.code.code, "code.code"),
      expiresAt: expectText(value.code.expiresAt, "code.expiresAt"),
      url: expectNullableText(value.code.url, "code.url"),
    }
  }
  return {
    enabled: expectFlag(value.enabled, "enabled"),
    listening: expectFlag(value.listening, "listening"),
    port: value.port,
    address: expectNullableText(value.address, "address"),
    url: expectNullableText(value.url, "url"),
    addresses: value.addresses.map((entry, index) => decodeAddress(entry, `addresses[${index}]`)),
    away: value.away === null ? null : decodeHomeLinkStatus(value.away),
    devices: value.devices.map((entry, index) => decodePhoneView(entry, `devices[${index}]`)),
    ...(grantConvergence === undefined ? {} : { grantConvergence }),
    code,
    fingerprint: expectNullableText(value.fingerprint, "fingerprint"),
    lines: value.lines.map((entry, index) => decodeLine(entry, `lines[${index}]`)),
    relayUrl: expectNullableText(value.relayUrl, "relayUrl"),
  }
}

export const decodePairAnswer = (value: unknown): PairAnswer => {
  if (!isRecord(value)) refuse("the pair answer must be an object")
  expectKeys(value, ["deviceId", "token"], "pair")
  return {
    deviceId: expectText(value.deviceId, "pair.deviceId"),
    ...(value.token === undefined ? {} : { token: expectText(value.token, "pair.token") }),
  }
}

export const decodeSessionAnswer = (value: unknown): SessionAnswer => {
  if (!isRecord(value)) refuse("the session answer must be an object")
  expectKeys(value, ["deviceId", "expiresAt"], "session")
  return {
    deviceId: expectText(value.deviceId, "session.deviceId"),
    expiresAt: expectText(value.expiresAt, "session.expiresAt"),
  }
}
