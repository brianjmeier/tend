import { hasExactKeys, isRecord } from "./wire-vocabulary"
import { REQUEST_FRAME_BOUND } from "./request-limits"

export const ROUTE_ID_PATTERN = /^[a-z2-7]{26}$/
export const ROUTE_NONCE_PATTERN = /^[A-Za-z0-9_-]{43}$/
export const ROUTE_CLAIM_GRACE_MS = 5_000
export const ROUTE_REFUSED_CODE = 4403
export const ROUTE_MALFORMED_CODE = 4400
export const ROUTE_CLAIM_TIMEOUT_CODE = 4409
export const ROUTE_REPLACED_CODE = 4410
export const ROUTE_ENDPOINT_AWAY_CODE = 4502
export const ROUTE_PIPES_FULL_CODE = 4429
export const ROUTE_PIPE_BACKLOG_CODE = 4413
export const ROUTE_PIPES_PER_ROUTE = 32
export const ROUTE_UNADMITTED_PIPES = 8
export const ROUTE_PIPE_BACKLOG_BOUND = 2 * REQUEST_FRAME_BOUND
export const ROUTE_PIPE_ACK_BYTES = 64 * 1024
export const ROUTE_PING_INTERVAL_MS = 30_000
export const ROUTE_PONG_GRACE_MS = 60_000
export const ROUTE_CONTROL_FRAME_BOUND = 64 * 1024

export const isRouteId = (value: unknown): value is string => typeof value === "string" && ROUTE_ID_PATTERN.test(value)

export const isRouteNonce = (value: unknown): value is string =>
  typeof value === "string" && ROUTE_NONCE_PATTERN.test(value)

export type RouteDoor = "endpoint" | "pipe"

export type RoutePlace =
  | { readonly route: string; readonly door: RouteDoor }
  | { readonly door: "page"; readonly route: string }

const ROUTE_PREFIX = "/r/"
const ROUTE_DOOR_PATTERN = /^\/r\/([a-z2-7]{26})\/(endpoint|pipe)$/
const ROUTE_PAGE_PATTERN = /^\/r\/([a-z2-7]{26})\/?$/

export const routePath = (route: string, door: RouteDoor): string => `${ROUTE_PREFIX}${route}/${door}`
export const routeBase = (route: string): string => `${ROUTE_PREFIX}${route}`

export const parseRoutePath = (pathname: string): RoutePlace | undefined => {
  const door = ROUTE_DOOR_PATTERN.exec(pathname)
  if (door !== null) return { route: door[1], door: door[2] === "endpoint" ? "endpoint" : "pipe" }
  const page = ROUTE_PAGE_PATTERN.exec(pathname)
  if (page !== null) return { door: "page", route: page[1] }
  return undefined
}

export type RelayKey = {
  readonly privateJwk: JsonWebKey
  readonly publicJwk: JsonWebKey
}

export type RoutePublicKey = { kty: "EC"; crv: "P-256"; x: string; y: string }

export type RouteClaim = { t: "claim"; publicKey: RoutePublicKey; signature: string }

export type RouteControl =
  | { t: "challenge"; nonce: string }
  | RouteClaim
  | { t: "hello"; origin: string; base: string; version: string; doors: readonly ["pipe"] }
  | { t: "ping"; nonce: number }
  | { t: "pong"; nonce: number }
  | { t: "pipe-open"; id: number }
  | { t: "pipe-close"; id: number; code: number; reason: string }
  | { t: "pipe-ack"; id: number; bytes: number }
  | { t: "pipe-admitted"; id: number }
  | { t: "refused"; reason: string }

const ECDSA = { name: "ECDSA", namedCurve: "P-256" } as const
const ECDSA_SIGN = { name: "ECDSA", hash: "SHA-256" } as const
const BASE32 = "abcdefghijklmnopqrstuvwxyz234567"
const ROUTE_DOMAIN = "tend relay route v1\0"
const ROUTE_ID_LENGTH = 26
const CONTROL_STRING_BOUND = 4096
const PIPE_ID_LIMIT = 2 ** 32

const base32Encode = (bytes: Uint8Array): string => {
  let bits = 0
  let held = 0
  let out = ""
  for (const byte of bytes) {
    held = ((held << 8) | byte) >>> 0
    bits += 8
    while (bits >= 5) {
      out += BASE32[(held >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += BASE32[(held << (5 - bits)) & 31]
  return out
}

export const base64UrlEncode = (bytes: Uint8Array): string => {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")
}

const BASE64_URL_PATTERN = /^[A-Za-z0-9_-]*$/

const base64UrlDecode = (text: string): Uint8Array<ArrayBuffer> | undefined => {
  if (!BASE64_URL_PATTERN.test(text)) return undefined
  const padded = text.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (text.length % 4)) % 4)
  try {
    const binary = atob(padded)
    const bytes = new Uint8Array(binary.length)
    for (let at = 0; at < binary.length; at += 1) bytes[at] = binary.charCodeAt(at)
    return bytes
  } catch {
    return undefined
  }
}

const isBoundedString = (value: unknown): value is string =>
  typeof value === "string" && value.length <= CONTROL_STRING_BOUND

const isSafeInteger = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value)

const isPipeId = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value < PIPE_ID_LIMIT

const isAckBytes = (value: unknown): value is number => isSafeInteger(value) && value > 0 && value <= ROUTE_PIPE_BACKLOG_BOUND

const isCloseCode = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 1000 && value <= 4999

const isPipeDoors = (value: unknown): value is readonly ["pipe"] =>
  Array.isArray(value) && value.length === 1 && value[0] === "pipe"

export const isRoutePublicKey = (value: unknown): value is RoutePublicKey => {
  if (!isRecord(value)) return false
  if (!hasExactKeys(value, ["kty", "crv", "x", "y"])) return false
  if (value.kty !== "EC" || value.crv !== "P-256") return false
  return isBoundedString(value.x) && isBoundedString(value.y)
}

const isEcJwk = (jwk: unknown, isPrivate: boolean): jwk is JsonWebKey => {
  if (!isRecord(jwk)) return false
  const hasCoordinates =
    jwk.kty === "EC" && jwk.crv === "P-256" && typeof jwk.x === "string" && typeof jwk.y === "string"
  if (!hasCoordinates) return false
  return isPrivate ? typeof jwk.d === "string" : !("d" in jwk)
}

export const mintRelayKey = async (subtle: SubtleCrypto): Promise<RelayKey> => {
  const pair = await subtle.generateKey(ECDSA, true, ["sign", "verify"])
  return {
    privateJwk: await subtle.exportKey("jwk", pair.privateKey),
    publicJwk: await subtle.exportKey("jwk", pair.publicKey),
  }
}

export const decodeRelayKey = (value: unknown): RelayKey | undefined => {
  if (!isRecord(value)) return undefined
  const privateJwk = value.privateJwk
  const publicJwk = value.publicJwk
  if (!isEcJwk(privateJwk, true) || !isEcJwk(publicJwk, false)) return undefined
  if (privateJwk.x !== publicJwk.x || privateJwk.y !== publicJwk.y) return undefined
  return { privateJwk, publicJwk }
}

export const routeIdOf = async (subtle: SubtleCrypto, publicJwk: JsonWebKey): Promise<string> =>
  routeIdOfKey(subtle, await subtle.importKey("jwk", publicJwk, ECDSA, true, ["verify"]))

const routeIdOfKey = async (subtle: SubtleCrypto, key: CryptoKey): Promise<string> => {
  const point = new Uint8Array(await subtle.exportKey("raw", key))
  const domain = new TextEncoder().encode(ROUTE_DOMAIN)
  const material = new Uint8Array(domain.byteLength + point.byteLength)
  material.set(domain, 0)
  material.set(point, domain.byteLength)
  const digest = new Uint8Array(await subtle.digest("SHA-256", material))
  return base32Encode(digest).slice(0, ROUTE_ID_LENGTH)
}

const isClaimHost = (host: string): boolean => host.length > 0 && !host.includes("/")

export const claimMessage = (host: string, nonce: string, route: string): string =>
  `tend-route-claim/2.${host}.${nonce}.${route}`

export const signClaim = async (
  subtle: SubtleCrypto,
  key: RelayKey,
  host: string,
  nonce: string,
  route: string,
): Promise<RouteClaim> => {
  if (!isRouteNonce(nonce)) throw new Error("A route claim needs a nonce of the relay's shape.")
  const { x, y } = key.publicJwk
  if (x === undefined || y === undefined) throw new Error("A route key needs its public x and y coordinates.")
  const signing = await subtle.importKey("jwk", key.privateJwk, ECDSA, false, ["sign"])
  const message = new TextEncoder().encode(claimMessage(host, nonce, route))
  const signature = new Uint8Array(await subtle.sign(ECDSA_SIGN, signing, message))
  return {
    t: "claim",
    publicKey: { kty: "EC", crv: "P-256", x, y },
    signature: base64UrlEncode(signature),
  }
}

export const verifyClaim = async (
  subtle: SubtleCrypto,
  host: string,
  route: string,
  nonce: string,
  claim: RouteClaim,
): Promise<boolean> => {
  try {
    if (!isClaimHost(host)) return false
    if (!isRouteNonce(nonce)) return false
    if (!isRoutePublicKey(claim.publicKey)) return false
    if (typeof claim.signature !== "string") return false
    const key = await subtle.importKey("jwk", claim.publicKey, ECDSA, true, ["verify"])
    if ((await routeIdOfKey(subtle, key)) !== route) return false
    const signature = base64UrlDecode(claim.signature)
    if (signature === undefined) return false
    const message = new TextEncoder().encode(claimMessage(host, nonce, route))
    return await subtle.verify(ECDSA_SIGN, key, signature, message)
  } catch {
    return false
  }
}

export const encodeRouteControl = (control: RouteControl): string => JSON.stringify(control)

export const parseRouteControl = (text: string): RouteControl | undefined => {
  if (text.length > ROUTE_CONTROL_FRAME_BOUND) return undefined
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return undefined
  }
  if (!isRecord(value)) return undefined
  const control = value
  if (typeof control.t !== "string") return undefined
  switch (control.t) {
    case "challenge":
      if (!hasExactKeys(control, ["t", "nonce"])) return undefined
      if (!isRouteNonce(control.nonce)) return undefined
      return { t: "challenge", nonce: control.nonce }
    case "claim":
      if (!hasExactKeys(control, ["t", "publicKey", "signature"])) return undefined
      if (!isRoutePublicKey(control.publicKey)) return undefined
      if (!isBoundedString(control.signature)) return undefined
      return { t: "claim", publicKey: control.publicKey, signature: control.signature }
    case "hello":
      if (!hasExactKeys(control, ["t", "origin", "base", "version", "doors"])) return undefined
      if (!isBoundedString(control.origin)) return undefined
      if (!isBoundedString(control.base)) return undefined
      if (!isBoundedString(control.version)) return undefined
      if (!isPipeDoors(control.doors)) return undefined
      return {
        t: "hello",
        origin: control.origin,
        base: control.base,
        version: control.version,
        doors: ["pipe"] as const,
      }
    case "ping":
      if (!hasExactKeys(control, ["t", "nonce"])) return undefined
      if (!isSafeInteger(control.nonce)) return undefined
      return { t: "ping", nonce: control.nonce }
    case "pong":
      if (!hasExactKeys(control, ["t", "nonce"])) return undefined
      if (!isSafeInteger(control.nonce)) return undefined
      return { t: "pong", nonce: control.nonce }
    case "pipe-open":
      if (!hasExactKeys(control, ["t", "id"])) return undefined
      if (!isPipeId(control.id)) return undefined
      return { t: "pipe-open", id: control.id }
    case "pipe-close":
      if (!hasExactKeys(control, ["t", "id", "code", "reason"])) return undefined
      if (!isPipeId(control.id)) return undefined
      if (!isCloseCode(control.code)) return undefined
      if (!isBoundedString(control.reason)) return undefined
      return { t: "pipe-close", id: control.id, code: control.code, reason: control.reason }
    case "pipe-ack":
      if (!hasExactKeys(control, ["t", "id", "bytes"])) return undefined
      if (!isPipeId(control.id)) return undefined
      if (!isAckBytes(control.bytes)) return undefined
      return { t: "pipe-ack", id: control.id, bytes: control.bytes }
    case "pipe-admitted":
      if (!hasExactKeys(control, ["t", "id"])) return undefined
      if (!isPipeId(control.id)) return undefined
      return { t: "pipe-admitted", id: control.id }
    case "refused":
      if (!hasExactKeys(control, ["t", "reason"])) return undefined
      if (!isBoundedString(control.reason)) return undefined
      return { t: "refused", reason: control.reason }
    default:
      return undefined
  }
}

export const encodePipeAck = (bytes: number): string => JSON.stringify({ t: "ack", bytes })

export const parsePipeAck = (text: string): number | undefined => {
  if (text.length > ROUTE_CONTROL_FRAME_BOUND) return undefined
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return undefined
  }
  if (!isRecord(value) || !hasExactKeys(value, ["t", "bytes"]) || value.t !== "ack" || !isAckBytes(value.bytes)) return undefined
  return value.bytes
}

export const createAckBatcher = (acknowledge: (bytes: number) => void): ((bytes: number) => void) => {
  let unacknowledged = 0
  return (bytes) => {
    unacknowledged += bytes
    if (unacknowledged < ROUTE_PIPE_ACK_BYTES) return
    acknowledge(unacknowledged)
    unacknowledged = 0
  }
}
