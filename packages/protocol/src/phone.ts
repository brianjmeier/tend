import { at, decodeWith, flag, list, nullable, refined, struct, text, union, whole, words, type At, type Decoder } from "./decode"
import { isRouteId, isRouteNonce, ROUTE_PIPE_BACKLOG_BOUND } from "./relay"
import { isBase64UrlOf } from "./keys"
import { SIGNATURE_BYTES, SIGN_PUBLIC_BYTES } from "../../world/src/index"
import { relayHere, type RelayHere } from "./relay-here"
import { encodePlainChunk, encodePlainControl, SEAL_FINGERPRINT, SEAL_FRAME_BOUND, SEAL_MARK_BYTES } from "./seal"
import type { ProcedureName } from "./procedures"

export const LINE_CHUNK_HEADER_BYTES = 5
export const LINE_PIECE_BYTES = 1024 * 1024
export const LINE_REQUEST_BYTES_BOUND = ROUTE_PIPE_BACKLOG_BOUND - LINE_PIECE_BYTES
export const LINE_ID_LIMIT = 2 ** 32
export const LINE_PATH_BOUND = 2048
export const DOOR_REQUESTS = 16
export const PROVE_MS = 30_000

export const DEVICE_NAME_BOUND = 64
export const PAIRING_CODE_LETTERS = 8
export const PAIRING_MINUTES = 10
export const PAIRING_CODE = /^[A-Z2-7]{8}$/
export const DEVICE_NAME_WORDS = "a phone's name holds no control or direction characters: name the phone again in letters, digits and spaces"

export type LineMethod = "GET" | "POST"

const MAY_NOT_CALL = " is not one a phone may call"

export const mayNotCall = (name: string): string => `${name}${MAY_NOT_CALL}`

export const refusedAtTheDoor = (why: string): boolean => why.length > MAY_NOT_CALL.length && why === mayNotCall(why.slice(0, why.length - MAY_NOT_CALL.length))

export const PHONE_UNPAIRED = "it has not been paired with the computer"
export const PHONE_REVOKED = "this pairing was revoked"
export const PHONE_NOT_PAIRED = "this pairing was revoked or never made"

export const notPairedHere = (why: string): boolean => why === PHONE_UNPAIRED || why === PHONE_REVOKED || why === PHONE_NOT_PAIRED

export const PHONE_CALLS_BEFORE_PICKER: ReadonlySet<ProcedureName> = new Set<ProcedureName>([
  "tendies.list",
  "tendies.state",
  "boards.phonePage",
  "tendies.transcript",
  "tendies.above",
  "tendies.whole",
  "tendies.draft",
  "tendies.sent",
  "asks.list",
  "tendies.say",
  "tendies.steer",
  "tendies.keepDraft",
  "asks.answer",
  "asks.dismiss",
  "comments.send",
  "comments.reply",
  "comments.resolve",
  "comments.delete",
  "comments.clear",
  "phone.push",
  "person.activity",
  "shares.receive",
  "shares.begin",
  "shares.append",
  "shares.complete",
  "shares.media",
  "phone.unpair",
  "stored.read",
  "stored.write",
  "stored.next",
])

export const PHONE_CALLS: ReadonlySet<ProcedureName> = new Set<ProcedureName>([
  ...PHONE_CALLS_BEFORE_PICKER,
  "tendies.hosting",
  "tendies.picks",
  "tendies.pin",
  "tendies.unpin",
  "models.recents",
  "models.recent",
  "models.askAgain",
  "gardens.press",
])

export const PHONE_STREAMS: readonly (readonly [LineMethod, string])[] = [
  ["GET", "/v1/data/stream"],
  ["POST", "/v1/live"],
]

export type DeviceKey = string

export type LineAsk =
  | { readonly kind: "request"; readonly id: number; readonly method: LineMethod; readonly path: string; readonly bytes: number }
  | { readonly kind: "abort"; readonly id: number }
  | { readonly kind: "pair"; readonly code: string; readonly key: DeviceKey; readonly name: string; readonly signature: string }
  | { readonly kind: "prove"; readonly key: DeviceKey; readonly signature: string }

export type LineTold =
  | { readonly kind: "answer"; readonly id: number; readonly status: number }
  | { readonly kind: "end"; readonly id: number }
  | { readonly kind: "cut"; readonly id: number; readonly why: string }
  | { readonly kind: "challenge"; readonly nonce: string }
  | { readonly kind: "admitted"; readonly device: string; readonly name: string }
  | { readonly kind: "denied"; readonly why: string }

const lineId: Decoder<number> = refined(whole, (id) => (id < LINE_ID_LIMIT ? null : "an id of a line is below 2^32"))

const path: Decoder<string> = refined(text, (said) => (said.startsWith("/") && said.length <= LINE_PATH_BOUND ? null : "a path starts with / and is at most 2048 characters"))

const requestBytes: Decoder<number> = refined(whole, (bytes) => (bytes <= LINE_REQUEST_BYTES_BOUND ? null : `a request carries at most ${LINE_REQUEST_BYTES_BOUND} bytes`))

const status: Decoder<number> = refined(whole, (code) => (code >= 100 && code <= 599 ? null : "a status is between 100 and 599"))

export const deviceKey: Decoder<DeviceKey> = refined(text, (said) => (isBase64UrlOf(said, SIGN_PUBLIC_BYTES) ? null : `a phone's key is ${SIGN_PUBLIC_BYTES} bytes in base64url`))

const signature: Decoder<string> = refined(text, (said) => (isBase64UrlOf(said, SIGNATURE_BYTES) ? null : `a signature is ${SIGNATURE_BYTES} bytes in base64url`))

const deviceName: Decoder<string> = refined(text, (said) => (said.trim() !== "" && said.length <= DEVICE_NAME_BOUND ? null : `a phone's name is 1 to ${DEVICE_NAME_BOUND} characters`))

export const deviceNameRefusal = (name: string): string | null => (/\p{C}/u.test(name) ? DEVICE_NAME_WORDS : null)

const pairingCode: Decoder<string> = refined(text, (said) => (said.length <= 64 ? null : "a pairing code is short"))

const nonce: Decoder<string> = refined(text, (said) => (isRouteNonce(said) ? null : "a nonce is 43 base64url letters"))

export const lineAsk = union<LineAsk>({
  request: { id: lineId, method: words<LineMethod>(["GET", "POST"]), path, bytes: requestBytes },
  abort: { id: lineId },
  pair: { code: pairingCode, key: deviceKey, name: deviceName, signature },
  prove: { key: deviceKey, signature },
})

export const lineTold = union<LineTold>({
  answer: { id: lineId, status },
  end: { id: lineId },
  cut: { id: lineId, why: text },
  challenge: { nonce },
  admitted: { device: text, name: text },
  denied: { why: text },
})

export const pairMessage = (fingerprint: string, session: string, code: string, challenge: string): Uint8Array => new TextEncoder().encode(`tend-phone-pair/3.${fingerprint}.${session}.${code}.${challenge}`)

export const proveMessage = (fingerprint: string, session: string, challenge: string): Uint8Array => new TextEncoder().encode(`tend-phone-line/3.${fingerprint}.${session}.${challenge}`)

export const PAIR_SCHEME = "tend:"

export type PairingLink = { readonly relay: string; readonly route: string; readonly code: string; readonly seal: string }

export const pairingLinkOf = (link: PairingLink): string => {
  const query = new URLSearchParams({ relay: link.relay, route: link.route, code: link.code, seal: link.seal })
  return `${PAIR_SCHEME}//pair?${query.toString()}`
}

export const RELAY_IN_THE_CLEAR = "plain http would carry the line in the clear, so it is taken only for a relay on this machine (127.0.0.1, ::1 or localhost): write the relay's https address instead, such as https://relay.example"

export const RELAY_WORDS = "the relay's address is an http or https address with no path, such as https://relay.example"

const ON_THIS_MACHINE = ["127.0.0.1", "[::1]", "localhost"]

export const relayOriginRefusal = (value: unknown): string | null => {
  if (typeof value !== "string" || !URL.canParse(value)) return RELAY_WORDS
  const url = new URL(value)
  if (!["http:", "https:"].includes(url.protocol) || url.pathname !== "/" || url.search !== "" || url.hash !== "") return RELAY_WORDS
  return url.protocol === "http:" && !ON_THIS_MACHINE.includes(url.hostname) ? RELAY_IN_THE_CLEAR : null
}

const isRelayOrigin = (said: string): boolean => relayOriginRefusal(said) === null && new URL(said).origin === said

export type PairingPlace = Pick<PairingLink, "relay" | "route" | "seal">

export const isPairingPlace = (place: PairingPlace): boolean => isRelayOrigin(place.relay) && isRouteId(place.route) && SEAL_FINGERPRINT.test(place.seal)

type ParsedPairingUrl = Pick<URL, "protocol" | "host" | "pathname" | "searchParams">

const isPairAddress = (url: ParsedPairingUrl): boolean => {
  if (url.protocol !== PAIR_SCHEME) return false
  if (url.host === "pair") return url.pathname === "" || url.pathname === "/"
  return url.host === "" && (url.pathname === "//pair" || url.pathname === "//pair/")
}

export const readPairingUrl = (url: ParsedPairingUrl): PairingLink | null => {
  if (!isPairAddress(url)) return null
  const read = (name: string): string => url.searchParams.get(name) ?? ""
  const link: PairingLink = { relay: read("relay"), route: read("route"), code: read("code"), seal: read("seal") }
  return isPairingPlace(link) && PAIRING_CODE.test(link.code) ? link : null
}

export const readPairingLink = (said: string): PairingLink | null => {
  let url: URL
  try {
    url = new URL(said)
  } catch {
    return null
  }
  return readPairingUrl(url)
}

export const PHONE_ON_SETTING = "phone.on"
export const PHONE_RELAY_SETTING = "phone.relay"

export type PhoneOn = { readonly machine: string }
export const phoneOn = struct<PhoneOn>({ machine: text })

export type DeviceOn = { readonly machine: string; readonly device: string }
export const deviceOn = struct<DeviceOn>({ machine: text, device: text })

export type PhoneLine =
  | { readonly kind: "off" }
  | { readonly kind: "no-relay" }
  | { readonly kind: "unusable-relay"; readonly why: string }
  | { readonly kind: "dialling"; readonly attempt: number; readonly why: string | null }
  | { readonly kind: "refused"; readonly why: string }
  | { readonly kind: "taken" }
  | { readonly kind: "failed"; readonly why: string }
  | { readonly kind: "up" }

export const phoneLine = union<PhoneLine>({
  off: {},
  "no-relay": {},
  "unusable-relay": { why: text },
  dialling: { attempt: whole, why: nullable(text) },
  refused: { why: text },
  taken: {},
  failed: { why: text },
  up: {},
})

export type PhoneDevice = { readonly id: string; readonly name: string; readonly paired: At; readonly seen: At }
export const phoneDevice = struct<PhoneDevice>({ id: text, name: text, paired: at, seen: at })

export type Pairing = { readonly code: string; readonly link: string; readonly ends: At }
export const pairing = struct<Pairing>({ code: text, link: text, ends: at })

export type CodeEnded = { readonly kind: "used"; readonly device: string } | { readonly kind: "spent"; readonly tries: number } | { readonly kind: "expired" }
export const codeEnded = union<CodeEnded>({ used: { device: text }, spent: { tries: whole }, expired: {} })

export type PhoneShown = { readonly on: boolean; readonly relay: string; readonly line: PhoneLine; readonly devices: readonly PhoneDevice[]; readonly pairing: Pairing | null; readonly ended: CodeEnded | null; readonly relayHere: RelayHere }
export const phoneShown = struct<PhoneShown>({ on: flag, relay: text, line: phoneLine, devices: list(phoneDevice), pairing: nullable(pairing), ended: nullable(codeEnded), relayHere })

const readJson = (said: string): unknown => {
  try {
    return JSON.parse(said)
  } catch {
    return undefined
  }
}

export const readLineAsk = (said: string): LineAsk | null => {
  const read = decodeWith(lineAsk, readJson(said))
  return read.kind === "decoded" ? read.value : null
}

export const readLineTold = (said: string): LineTold | null => {
  const read = decodeWith(lineTold, readJson(said))
  return read.kind === "decoded" ? read.value : null
}

export const lineControl = (said: LineAsk | LineTold): Uint8Array => encodePlainControl(JSON.stringify(said))

export const linePieces = (id: number, bytes: Uint8Array): readonly Uint8Array[] => {
  const room = Math.min(LINE_PIECE_BYTES - SEAL_MARK_BYTES, SEAL_FRAME_BOUND) - LINE_CHUNK_HEADER_BYTES
  const pieces: Uint8Array[] = []
  for (let at = 0; at < bytes.length; at += room) pieces.push(encodePlainChunk(id, bytes.subarray(at, at + room)))
  return pieces
}
