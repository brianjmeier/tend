import { Effect } from "effect"
import { createSerialWorker } from "../runtime/serial-worker"
import { DaemonStartupInterrupted, type DaemonScope } from "../runtime/daemon-runtime"
import { withDeadline } from "../runtime/deadline"
/**
 * The phone gateway: the reading daemon's network arm, end to end.
 *
 * The Unix socket trusts its holder — no header means the user. A network
 * listener cannot inherit that, so the gateway owns the credential the plan
 * adds (mobile-app-plan.md §3.2) and the door that checks it. Pairing is
 * physical-presence-shaped: the desktop mints a short code, the phone
 * exchanges it for a credential — a secret it keeps, or the public half of
 * a key it made — and the code dies on its first success, its tenth minute,
 * or its fifth wrong guess. From then on the phone proves itself for a
 * session (device-sessions.ts) and rides a cookie, or presents the secret
 * as a bearer; both are asked again per streamed chunk, so a revoke ends a
 * stream at once.
 *
 * One module holds the whole arm: the durable document (`gateway.json`,
 * 0600, replaced whole), the live pairing code, the addresses it may bind,
 * the listener (the private address, and loopback for anything that
 * forwards to it), the door, the pairing and session routes, the phone app
 * it serves at `/`, the bounds a network arm keeps, and the home link — the
 * outbound line to the Tend relay (home-link.ts) that lets a phone reach
 * this home daemon from anywhere. What it does NOT own is the daemon's route table:
 * `open()` is handed the daemon's routes (`ArmRoutes`) and answers every
 * request past the door through them, as a paired phone. The shapes the
 * desktop and the phone read are in `phone-gateway-wire.ts`.
 */

import { mkdir, readFile } from "node:fs/promises"
import { networkInterfaces } from "node:os"
import { join } from "node:path"

import type { BoundedBody } from "../../../../packages/protocol/src/bounded-body"
import { MACHINE_UPLOAD_REQUEST_BODY_BOUND, REQUEST_FRAME_BOUND, requestBodyBound } from "../../../../packages/protocol/src/request-limits"

import type { PairedPhone } from "../transport/caller"
import { createDurableDocument } from "../state/durable-document"
import { errorResponse } from "../transport/daemon-server"
import {
  type DeviceCredentialRecord,
  type LineAudience,
  type SessionLedger,
  createSessionLedger,
  decodePublicKey,
  decodeSessionProof,
  digestSecret,
  sessionCookieLine,
  sessionCookieOf,
} from "./device-sessions"
import { createHomeLink, type HomeLink, type LinkSocket } from "./home-link"
import type { Timers } from "../runtime/timers"
import { writeOwnerFile } from "../state/owner-file"
import type { PhoneAppFiles } from "./phone-app"
import type { PhoneHomePlacement } from "./phone-home-placement"
import {
  mintRelayIdentity,
  secureRandom,
  type RandomSource,
  type RelayIdentity,
} from "./relay-identity"
import { decodeSealKey, mintSealKey, sealFingerprint, type SealKey } from "./seal"
import { openSealedDoor, SEAL_REFUSED_CODE, type SealedDoor } from "./sealed-door"
import {
  DEVICE_UNPAIRED_CODE,
  encodeLineAudience,
  HOME_ROUTE,
  LINE_AUDIENCE_HEADER,
  ORIGIN_REFUSED_CODE,
  PAIR_BURNT_CODE,
  PAIR_REFUSED_CODE,
  SESSION_EXPIRED_CODE,
  SESSION_PROOF_OUTDATED_CODE,
  SESSION_PROOF_OUTDATED_SENTENCE,
  SESSION_REFUSED_CODE,
  type GatewayAddress,
  type GatewayDoor,
  type GatewayLine,
  type GatewayStatus,
  type LinesAnswer,
  type MachineLine,
  type PairingCode,
} from "../../../../packages/protocol/src/phone-gateway-wire"
import { isRecord, PAIRING_CODE_ALPHABET, normalizePairingCode,
  isIsoStamp,
} from "../../../../packages/protocol/src/wire-vocabulary"
import { reporterOf } from "../runtime/report"
import type { RearmReason } from "../../../../packages/protocol/src/connection-state"

export const DEFAULT_GATEWAY_PORT = 7420
export const GATEWAY_DOCUMENT_NAME = "gateway.json"
/** Device tokens are 48 hex — a namespace agent credentials (32 hex) can
 *  never collide with, so the arm can refuse one by shape alone. */
export const DEVICE_TOKEN_PATTERN = /^[0-9a-f]{48}$/
export { PAIRING_CODE_ALPHABET, normalizePairingCode }
export const PAIRING_CODE_TTL_MS = 10 * 60_000
export const PAIRING_CODE_MAX_ATTEMPTS = 5
/** A device's last-seen stamp is written at most this often. */
export const LAST_SEEN_WRITE_INTERVAL_MS = 60_000
/** The network arm's answer bound — `uds.rs`'s, adopted server-side. */
export const GATEWAY_RESPONSE_BOUND = 1024 * 1024
/** The sentence the arm speaks for a phone app that was never built in. */
export const PHONE_APP_MISSING_SENTENCE = "The phone app was not built into this Tend."

export type GatewayDevice = {
  readonly id: string
  readonly name: string
  /** How this device proves itself (device-sessions.ts): a secret's digest
   *  — the raw secret is never stored — or the public half of its key. */
  readonly credential: DeviceCredentialRecord
  readonly pairedAt: string
  readonly lastSeenAt?: string
  /** Which door the device last came through: the private address, or
   *  the away link. */
  readonly lastSeenVia?: GatewayDoor
}

/** Who this home daemon is to the relay: an id phones carry in their URL and a
 *  secret only the relay ever hears — both minted here at first run. */
export type HomeIdentity = RelayIdentity

export type GatewayDocument = {
  readonly enabled: boolean
  readonly port: number
  readonly devices: readonly GatewayDevice[]
  /** Monotonic durable generation of the device grant set, for machine sync. */
  readonly grantRevision?: number
  readonly home?: HomeIdentity
  /** The seal key (seal.ts): what a phone pins this Mac by, minted at
   *  first run beside the home identity — kept until `rekey` replaces it. */
  readonly seal?: SealKey
  /** The relay this home dials, when the person chose one; absent means
   *  the app's default. "Bring your own relay" is this one field. */
  readonly relayUrl?: string
}

/** The home owns the grant revision; managed machines own their durable
 * receipt. This port lets the gateway report the latter without making a
 * network operation part of its synchronous status read. */
export type PhoneGrantConvergence = {
  prepare(installationId: string): Promise<void>
  status(document: GatewayDocument): NonNullable<GatewayStatus["grantConvergence"]>
  changed(): void
}

/** A relay URL a person may set: a WebSocket URL, nothing else. */
export const decodeRelayUrl = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  try {
    const url = new URL(trimmed)
    if (url.protocol !== "ws:" && url.protocol !== "wss:") return undefined
    return trimmed
  } catch {
    return undefined
  }
}

export const DEFAULT_GATEWAY_DOCUMENT: GatewayDocument = {
  enabled: false,
  port: DEFAULT_GATEWAY_PORT,
  devices: [],
}

// ---------------------------------------------------------------------------
// Codes and tokens — pure.
// ---------------------------------------------------------------------------

export type { RandomSource }

const defaultRandom: RandomSource = secureRandom

export const mintDeviceToken = (random: RandomSource = defaultRandom): string =>
  Buffer.from(random(24)).toString("hex")

/** A home id: 26 base32 letters (130 bits) — unguessable, and the only
 *  thing a phone's URL says about its home daemon. */
export const mintHomeIdentity = (
  random: RandomSource = defaultRandom,
): HomeIdentity => mintRelayIdentity(random)

/** `XXXX-XXXX` over the unambiguous alphabet, rejection-sampled so every
 *  letter is equally likely. */
export const mintPairingCode = (random: RandomSource = defaultRandom): string => {
  const letters: string[] = []
  while (letters.length < 8) {
    for (const byte of random(16)) {
      /* 31 letters: bytes ≥ 248 would bias the tail, so they are skipped. */
      if (byte >= 248) continue
      letters.push(PAIRING_CODE_ALPHABET[byte % PAIRING_CODE_ALPHABET.length]!)
      if (letters.length === 8) break
    }
  }
  return `${letters.slice(0, 4).join("")}-${letters.slice(4).join("")}`
}

// ---------------------------------------------------------------------------
// The live pairing code — one code, its clock and its guess budget.
// ---------------------------------------------------------------------------

export type PairingAttempt = "paired" | "refused" | "burnt"

export type LivePairingCode = {
  mint(): PairingCode
  /** The live code, or null once it expired, paired, or burnt. */
  current(): PairingCode | null
  attempt(typed: string): PairingAttempt
}

export const createLivePairingCode = (options: {
  now?: () => number
  random?: RandomSource
} = {}): LivePairingCode => {
  const now = options.now ?? Date.now
  let live: { code: string; expiresAt: number } | null = null
  let wrongGuesses = 0
  let burnt = false
  const current = (): PairingCode | null => {
    if (live === null || live.expiresAt <= now()) {
      live = null
      return null
    }
    return { code: live.code, expiresAt: new Date(live.expiresAt).toISOString() }
  }
  return {
    mint: () => {
      live = {
        code: mintPairingCode(options.random),
        expiresAt: now() + PAIRING_CODE_TTL_MS,
      }
      wrongGuesses = 0
      burnt = false
      return current()!
    },
    current,
    attempt: (typed) => {
      if (burnt) return "burnt"
      const code = current()
      if (
        code !== null &&
        normalizePairingCode(typed) === normalizePairingCode(code.code)
      ) {
        live = null
        wrongGuesses = 0
        return "paired"
      }
      wrongGuesses += 1
      if (wrongGuesses >= PAIRING_CODE_MAX_ATTEMPTS) {
        burnt = true
        live = null
        return "burnt"
      }
      return "refused"
    },
  }
}

// ---------------------------------------------------------------------------
// The document.
// ---------------------------------------------------------------------------


const isDigest = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{64}$/.test(value)

/** A device's credential as the document spells it — and the shape the
 *  document spelled before sessions existed (`tokenDigest` alone), which
 *  is a secret credential by another name. */
const decodeCredential = (value: Record<string, unknown>): DeviceCredentialRecord | undefined => {
  if (isDigest(value.tokenDigest)) return { kind: "secret", digest: value.tokenDigest }
  const credential = value.credential
  if (!isRecord(credential)) return undefined
  if (credential.kind === "secret" && isDigest(credential.digest)) {
    return { kind: "secret", digest: credential.digest }
  }
  if (credential.kind === "publicKey") {
    const jwk = decodePublicKey(credential.jwk)
    return jwk === undefined ? undefined : { kind: "publicKey", jwk }
  }
  return undefined
}

const decodeDevice = (value: unknown): GatewayDevice | undefined => {
  if (!isRecord(value)) return undefined
  const { id, name, pairedAt, lastSeenAt, lastSeenVia } = value
  const credential = decodeCredential(value)
  if (
    typeof id !== "string" ||
    id.length === 0 ||
    typeof name !== "string" ||
    credential === undefined ||
    !isIsoStamp(pairedAt)
  ) {
    return undefined
  }
  return {
    id,
    name,
    credential,
    pairedAt,
    ...(isIsoStamp(lastSeenAt) ? { lastSeenAt } : {}),
    ...(lastSeenVia === "home" || lastSeenVia === "away" ? { lastSeenVia } : {}),
  }
}

/** Tolerant: a malformed document is the default one, a malformed device
 *  is dropped — the daemon must boot whatever the file holds. */
class InvalidGrantRevision extends Error {
  constructor() { super("The phone grant revision is invalid; the saved grants were left in place.") }
}

export const decodeGatewayDocument = (value: unknown): GatewayDocument => {
  if (!isRecord(value)) return DEFAULT_GATEWAY_DOCUMENT
  const port =
    typeof value.port === "number" &&
    Number.isInteger(value.port) &&
    value.port >= 0 &&
    value.port < 65536
      ? value.port
      : DEFAULT_GATEWAY_PORT
  const devices = Array.isArray(value.devices)
    ? value.devices.flatMap((entry) => {
        const device = decodeDevice(entry)
        return device === undefined ? [] : [device]
      })
    : []
  const home =
    isRecord(value.home) &&
    typeof value.home.id === "string" &&
    /^[a-z2-7]{26}$/.test(value.home.id) &&
    typeof value.home.secret === "string" &&
    value.home.secret.length >= 32
      ? { id: value.home.id, secret: value.home.secret }
      : undefined
  const seal = decodeSealKey(value.seal)
  const relayUrl = decodeRelayUrl(value.relayUrl)
  if (Object.hasOwn(value, "grantRevision") &&
      (typeof value.grantRevision !== "number" || !Number.isSafeInteger(value.grantRevision) || value.grantRevision < 0)) {
    throw new InvalidGrantRevision()
  }
  const grantRevision = value.grantRevision as number | undefined
  return {
    enabled: value.enabled === true,
    port,
    devices,
    ...(grantRevision === undefined ? {} : { grantRevision }),
    ...(home === undefined ? {} : { home }),
    ...(seal === undefined ? {} : { seal }),
    ...(relayUrl === undefined ? {} : { relayUrl }),
  }
}

export const parseGatewayDocument = (text: string): GatewayDocument => {
  try {
    return decodeGatewayDocument(JSON.parse(text))
  } catch (error) {
    if (error instanceof InvalidGrantRevision) throw error
    return DEFAULT_GATEWAY_DOCUMENT
  }
}

/** One canonical private snapshot, shared by the normal owner-file store and
 * the one-time remote maintenance publisher. The input has already crossed
 * the decoder boundary, so unknown on-disk fields never hitch a ride. */
export const encodeGatewayDocument = (document: GatewayDocument): string =>
  `${JSON.stringify(document, null, 2)}\n`

/** The durable `gateway.json`: read whole, replaced whole. */
export type GatewayDocumentFile = {
  load(): Promise<GatewayDocument>
  save(document: GatewayDocument): Promise<void>
}

/** `<stateDirectory>/gateway.json`, private to the user, replaced whole. */
export const gatewayDocumentAt = (stateDirectory: string): GatewayDocumentFile => {
  const path = join(stateDirectory, GATEWAY_DOCUMENT_NAME)
  return {
    load: async () => {
      try {
        return parseGatewayDocument(await readFile(path, "utf8"))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          return DEFAULT_GATEWAY_DOCUMENT
        }
        throw error
      }
    },
    save: async (document) => {
      await mkdir(stateDirectory, { recursive: true })
      /* The digest file is the user's alone whatever the umask says. */
      await writeOwnerFile(path, encodeGatewayDocument(document), 0o600)
    },
  }
}

// ---------------------------------------------------------------------------
// Addresses — where the arm may bind.
// ---------------------------------------------------------------------------

type InterfaceTable = Readonly<
  Record<string, ReadonlyArray<{ family: string | number; internal: boolean; address: string }> | undefined>
>

/** Tailscale (and any CGNAT overlay) hands out 100.64.0.0/10. */
const isCarrierGradeNat = (address: string): boolean => {
  const octets = address.split(".").map(Number)
  return octets[0] === 100 && octets[1]! >= 64 && octets[1]! <= 127
}

const isLinkLocal = (address: string): boolean => address.startsWith("169.254.")

/** Global unicast IPv6 (2000::/3): an address the whole internet can
 *  route to — the one kind of public door a home has without a relay. */
const isGlobalIpv6 = (address: string): boolean => /^[23][0-9a-f]{0,3}:/i.test(address)

/** The overlay address first, then LAN addresses in interface order, then
 *  global IPv6 — never a loopback, never 0.0.0.0. */
export const discoverGatewayAddresses = (
  interfaces: InterfaceTable = networkInterfaces() as InterfaceTable,
): GatewayAddress[] => {
  const found: GatewayAddress[] = []
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.internal) continue
      const ipv4 = entry.family === "IPv4" || entry.family === 4
      const ipv6 = entry.family === "IPv6" || entry.family === 6
      if (ipv4 && !isLinkLocal(entry.address)) {
        found.push({
          kind: isCarrierGradeNat(entry.address) ? "tailscale" : "lan",
          address: entry.address,
        })
      } else if (ipv6 && isGlobalIpv6(entry.address)) {
        found.push({ kind: "ipv6", address: entry.address })
      }
    }
  }
  return [
    ...found.filter((entry) => entry.kind === "tailscale"),
    ...found.filter((entry) => entry.kind === "lan"),
    ...found.filter((entry) => entry.kind === "ipv6"),
  ]
}

/** An explicit bind address for the arm — `TEND_GATEWAY_BIND` — when the
 *  discovered preference is wrong for a machine (a VPN interface, a test
 *  on loopback). Refuses the wildcard: the arm never listens everywhere. */
export const explicitBindAddress = (value: string | undefined): string | undefined => {
  if (value === undefined || value.trim().length === 0) return undefined
  const address = value.trim()
  if (address === "0.0.0.0" || address === "::" || address === "[::]") {
    throw new Error("TEND_GATEWAY_BIND must name one address, never every address.")
  }
  return address
}

// ---------------------------------------------------------------------------
// The gateway — what the daemon holds.
// ---------------------------------------------------------------------------

export type PairingOutcome =
  /** `token` is present only for a secret-credential pairing: the one
   *  time the raw secret exists outside the phone. */
  | { readonly kind: "paired"; readonly deviceId: string; readonly token?: string }
  | { readonly kind: "refused" }
  | { readonly kind: "burnt" }

/** The daemon's routes as the arm answers them: every request past the
 *  door goes through `wire` as the phone the door resolved; `health` is
 *  the open probe. Handed to `open()` by the daemon server. */
export type ArmRoutes = {
  wire(request: Request, pathname: string, phone: PairedPhone): Promise<Response>
  health(): Response
}

/** How the arm listens — one bound socket; Bun's by default, a fake under
 *  test. Port 0 asks for an ephemeral one; `port` answers what was bound. */
export type ArmSocket = { readonly port: number; stop(): Promise<void> }
/** A phone's sealed pipe on the arm's own `/pipe`: the listener hands the
 *  socket's two verbs in, and gets the door's two back. */
export type ArmPipe = (socket: {
  send(bytes: Uint8Array): boolean
  close(code: number, reason: string): void
  /** Bytes the phone has not read yet — the door paces itself by it, so
   *  a slow phone never fills the socket past what it can carry. */
  buffered(): number | undefined
}) => { receive(bytes: Uint8Array): void; close(): void }
export type ArmListen = (binding: {
  hostname: string
  port: number
  fetch: (request: Request) => Promise<Response>
  /** Present when this arm opens sealed pipes at `/pipe`. */
  pipe?: ArmPipe
}) => ArmSocket

export const ARM_PIPE_PATH = "/pipe"

const bunListen: ArmListen = ({ hostname, port, fetch, pipe }) => {
  type Data = { door?: ReturnType<ArmPipe>; closedHere?: true }
  const sockets = new Set<Bun.ServerWebSocket<Data>>()
  /* Pipes this listener closed itself — a refusal, a stringy frame, the
     goodbye at stop. Bun 1.3.x never counts one of those down again: its
     close callback fires, the phone hears the close and the descriptor is
     gone, yet `server.pendingWebSockets` keeps it, so `server.stop(true)`
     waits on that stale count forever. A pipe the phone closed, or one
     `stop(true)` closes itself, is counted down properly. This ledger is
     what lets the listener tell a retired server from one still owing a
     pipe without loosening its close bound. */
  let closedHere = 0
  let retired: (() => void) | undefined
  const closeHere = (ws: Bun.ServerWebSocket<Data>, code: number, reason: string) => {
    if (!sockets.has(ws)) return
    ws.data.closedHere = true
    ws.close(code, reason)
  }
  const server = Bun.serve<Data>({
    hostname,
    port,
    development: false,
    idleTimeout: 0,
    maxRequestBodySize: MACHINE_UPLOAD_REQUEST_BODY_BOUND,
    fetch: (request, bunServer) => {
      if (pipe !== undefined && new URL(request.url).pathname === ARM_PIPE_PATH) {
        return bunServer.upgrade(request, { data: {} })
          ? undefined
          : new Response("a phone opens a pipe with a WebSocket", { status: 426 })
      }
      return fetch(request)
    },
    websocket: {
      // A sealed upload control, AEAD tag, and relay request-id prefix.
      maxPayloadLength: REQUEST_FRAME_BOUND + 16 + 4,
      open(ws) {
        sockets.add(ws)
        ws.data.door = pipe?.({
          send: (bytes) => {
            if (ws.readyState !== 1) return false
            ws.send(bytes)
            return true
          },
          close: (code, reason) => closeHere(ws, code, reason),
          buffered: () => ws.getBufferedAmount(),
        })
      },
      message(ws, message) {
        if (typeof message === "string") {
          closeHere(ws, 4400, "a pipe carries bytes")
          return
        }
        ws.data.door?.receive(new Uint8Array(message))
      },
      close(ws) {
        sockets.delete(ws)
        if (ws.data.closedHere) closedHere++
        ws.data.door?.close()
        settleIfRetired()
      },
    },
  })
  /* Retired: every accepted pipe has said its close, nothing is in flight,
     and what Bun still counts is only pipes this listener closed itself. */
  const isRetired = () =>
    sockets.size === 0 && server.pendingRequests === 0 && server.pendingWebSockets <= closedHere
  const settleIfRetired = () => { if (retired !== undefined && isRetired()) retired() }
  return {
    port: server.port ?? port,
    stop: async () => {
      try {
        /* The goodbye first, so a phone hears why rather than a bare hangup;
           each close callback fires as the frame goes out, and one turn of
           the loop lets a peer on this same loop read it before the hangup.
           `stop(true)` then closes the listening socket, aborts anything in
           flight and hangs up any pipe left, all before it returns — only
           its promise waits. */
        if (sockets.size > 0) {
          for (const socket of sockets) closeHere(socket, 1001, "the daemon is stopping")
          await Bun.sleep(0)
        }
        const stopped = server.stop(true)
        await withDeadline(Promise.race([
          stopped,
          new Promise<void>((resolve) => {
            retired = resolve
            settleIfRetired()
          }),
        ]), { ms: 1_000, expired: () => { throw new Error("The phone listener did not retire within its close bound.") } })
      } finally {
        retired = undefined
      }
    },
  }
}

/** The door a request came in by, as the gateway labels it out of band:
 *  the route a signed proof must name there (none: no signed session opens),
 *  whether it is the arm's own plain listener, and whether a device secret
 *  opens anything there at all. */
type DoorLabel = { readonly route: string | undefined; readonly direct: boolean; readonly secrets: boolean }

/** The SSH activation adapter takes only this port, not the gateway's phone
 * routes. It must run its final recheck, credential/pin publication and any
 * rollback in the callback. On shutdown the signal aborts; the callback must
 * cancel and join its remote work before settling. It must not call a gateway
 * write, which would wait behind its own lease. */
export type HomeGrantLease = <T>(expected: GatewayDocument, publish: (signal: AbortSignal) => Promise<T>) => Promise<T>

export type PhoneGateway = {
  /** Replace a machine's live key verifier after its grant owner commits. */
  replaceMachineGrantVerifier(projection: import("../machines/machine-device-grants").MachineGrantProjection): void
  /** Hold the exact home gateway snapshot while the adapter publishes it.
   * Every home document write waits for this callback to settle. */
  withHomeGrantLease: HomeGrantLease
  /** The gateway keeps the key and owns sealed answers; a carrier supplies bytes only. */
  openSealedPipe: import("./relay-link").SealedPipeFactory
  status(): GatewayStatus
  setEnabled(enabled: boolean): Promise<GatewayStatus>
  mintCode(): GatewayStatus
  revoke(deviceId: string): Promise<GatewayStatus>
  /** Dial another relay from now on (null: the app's default). The link
   *  is redialed at once; a URL that is not a WebSocket's is refused. */
  setRelayUrl(url: string | null): Promise<GatewayStatus>
  /** A new seal key: every phone that pinned the old one is unpaired and
   *  must scan again, so every device leaves with it and a fresh code is
   *  minted while the gateway is on. */
  rekey(): Promise<GatewayStatus>
  /** The home link's redial started over — a wake, a network path. */
  rearm(reason: RearmReason): void
  /** Who this home daemon is to the relay — minted once, kept forever. */
  home(): HomeIdentity
  /** The device this bearer names, or undefined — never throws. */
  authorizeDevice(token: string): GatewayDevice | undefined
  /** Stamp a device seen through a door; written at most once a minute. */
  touch(deviceId: string, via?: GatewayDoor): Promise<void>
  /** A code and a name pair a device; a public key makes it a key-holding
   *  device, its absence a secret-holding one (the raw secret comes back). */
  pair(typed: string, name: string, publicKey?: JsonWebKey): Promise<PairingOutcome>
  /** The arm's door, in process, for a request something forwarded here —
   *  the home link's sealed door — after decrypting and authenticating its frames. */
  answerFromAway(request: Request): Promise<Response>
  /** Answer the daemon's routes on the arm from now on: binds when the
   *  document says enabled (a refused port is spoken, never fatal) and
   *  dials the relay. */
  open(routes: ArmRoutes): Promise<void>
  stop(): Promise<void>
}

export const createPhoneGateway = async (options: {
  scope: DaemonScope
  /** Which live phone-home doors this daemon owns. `off` has no gateway. */
  placement?: Exclude<PhoneHomePlacement, "off">
  document: GatewayDocumentFile
  addresses?: () => readonly GatewayAddress[]
  /** Overrides the discovered preference; drawn in the status as the address. */
  bind?: string
  /** The phone app served at `/`; absent answers a sentence. */
  phoneApp?: PhoneAppFiles
  /** The Tend relay the home link dials; absent, the gateway has no away link. */
  relay?: { url: string; dial?: (url: string) => LinkSocket; timers?: Timers }
  /** The machine route id a machine link carries to `openSealedPipe` — the
   *  route a signed proof must name there. It comes from the machine's own
   *  credential; absent, a carried pipe opens no signed session. */
  machineRoute?: string
  /** The home-authored routes and seals of enrolled machines. A machine door
   *  and a secret-holding device receive none of this catalog. */
  machineLines?: () => Promise<readonly MachineLine[]>
  /** Home-only grant convergence over the private managed machine channel. */
  grantConvergence?: PhoneGrantConvergence
  listen?: ArmListen
  now?: () => number
  random?: RandomSource
  /** Where a boot-time bind failure is spoken; the daemon's stderr. */
  report?: (message: string, error: unknown) => void
}): Promise<PhoneGateway> => {
  let acceptingTransitions = true
  let acceptingAnswers = true
  const leaseAbort = new AbortController()
  const initialized = Promise.withResolvers<void>()
  let shutdown = async () => {}
  let closePublishers = () => {}
  const report = reporterOf(options.report)
  const scope = options.scope.child(() => {
    acceptingTransitions = false
    acceptingAnswers = false
    leaseAbort.abort(new Error("The phone gateway has stopped."))
    closePublishers()
  }, async () => {
    await initialized.promise
    await shutdown()
  })
  const answers = scope.child()
  const sealedDoors = scope.child()
  const transitions = scope.child()
  const durableScope = scope.child()
  const transitionWorker = createSerialWorker({ parent: transitions, closedMessage: "The phone gateway has stopped." })
  const grantWorker = createSerialWorker({ parent: transitions, closedMessage: "The phone gateway has stopped." })
  closePublishers = () => {
    void transitionWorker.close().catch((error: unknown) => report("[tend] the phone gateway's transition worker did not close cleanly:", error))
    void answers.close().catch((error: unknown) => report("[tend] the phone gateway's answers did not close cleanly:", error))
    void sealedDoors.close().catch((error: unknown) => report("[tend] the phone gateway's sealed doors did not close cleanly:", error))
  }
  const bootAwait = async <T>(work: Promise<T>): Promise<T> => {
    const result = await work
    if (!scope.accepting) throw new DaemonStartupInterrupted()
    return result
  }
  try {
  const placement = options.placement ?? "local-and-relay"
  const now = options.now ?? Date.now
  const addresses = options.addresses ?? (() => discoverGatewayAddresses())
  const listen = options.listen ?? bunListen
  const code = createLivePairingCode({ now, ...(options.random === undefined ? {} : { random: options.random }) })
  const sessions: SessionLedger = createSessionLedger({
    scope,
    now,
    ...(options.random === undefined ? {} : { random: options.random }),
  })
  /* Which door a request came in by, told to `answer` out of band — never
     read from the request. `route` is what a signed proof must name at that
     door; `direct` is the arm's own plain listener, whose page lives on the
     arm's own origin, so the arm is that page's door and names its
     audience itself. Every sealed line has a native door in front of it
     that names the audience; the gateway never does there. */
  const homeDoor: DoorLabel = { route: HOME_ROUTE, direct: false, secrets: true }
  const directArm: DoorLabel = { route: HOME_ROUTE, direct: true, secrets: true }
  /* A secret names no audience: it is a LAN page's bearer, and a machine is
     reached only through a native door, which always holds a key. So a
     secret opens nothing on a machine's route — a LAN phone's secret, copied
     with the Mac's devices, never becomes a key to every machine. */
  const machineDoor: DoorLabel = { route: options.machineRoute, direct: false, secrets: false }
  let document = await bootAwait(options.document.load())
  if (document.home === undefined) {
    if (placement === "relay-only" && options.relay !== undefined) {
      throw new Error(
        "A relay-only phone home needs its staged gateway identity.",
      )
    }
    if (placement !== "relay-only") {
      /* First local run: the home's relay identity, kept with the devices.
         A machine-carried gateway has no home link and deliberately owns no
         home secret; its separately fenced machine credential is the carrier. */
      document = { ...document, home: mintHomeIdentity(options.random) }
      await bootAwait(options.document.save(document))
    }
  }
  if (document.seal === undefined) {
    // Every gateway, including a machine-carried one, owns its own durable seal.
    // The relay credential authenticates its carrier and never supplies this key.
    document = { ...document, seal: await bootAwait(mintSealKey(crypto.subtle)) }
    await bootAwait(options.document.save(document))
  }
  if (document.home !== undefined && options.grantConvergence !== undefined) {
    await bootAwait(options.grantConvergence.prepare(document.home.id))
  }
  let sealKey = document.seal
  let fingerprint =
    sealKey === undefined ? null : await bootAwait(sealFingerprint(crypto.subtle, sealKey.publicJwk))
  let routes: ArmRoutes | undefined
  let link: HomeLink | undefined
  /** The link the document asks for: the person's relay, else the app's. */
  const buildLink = (): HomeLink | undefined => {
    const relay = options.relay
    const url = document.relayUrl ?? relay?.url
    if (relay === undefined || url === undefined) return undefined
    return createHomeLink({
      scope,
      relayUrl: url,
      identity: document.home!,
      ...(sealKey === undefined ? {} : { sealKey }),
      answer: (request) => answer(request, homeDoor),
      ...(relay.dial === undefined ? {} : { dial: relay.dial }),
      ...(relay.timers === undefined ? {} : { timers: relay.timers }),
      now,
    })
  }
  /* The arm has two doors on one port: the private address the phone
     types at home, and loopback — where anything that forwards to the arm
     speaks to, so a Wi-Fi change never moves it. */
  let door: ArmSocket | undefined
  let loopbackDoor: ArmSocket | undefined
  /** The same arm on a global IPv6 address, when the Mac has one: the
   *  one public door a home has without a relay. */
  let ipv6Door: { socket: ArmSocket; address: string } | undefined
  let liveAddress: string | undefined
  let lastSeenWritten = new Map<string, number>()
  const durable = createDurableDocument({
    scope: durableScope,
    initial: document,
    save: (next) => options.document.save(next),
  })
  const persistWithGrantHeld = (revise: (current: GatewayDocument) => GatewayDocument): Promise<void> =>
    durable.update(revise, (next) => { document = next }).then(() => {})
  const persist = (revise: (current: GatewayDocument) => GatewayDocument): Promise<void> =>
    grantWorker.serialize(() => persistWithGrantHeld(revise))
  /** The decoder gives an identical field order to equivalent documents;
   * this check includes public grants, their revision, the home identity,
   * seal, relay choice and enabled bit. Last-seen writes also wait on the
   * lease, so the adapter's exact projection cannot move under publication. */
  const grantSnapshot = (value: GatewayDocument): string =>
    encodeGatewayDocument(decodeGatewayDocument(value))
  const withHomeGrantLease: PhoneGateway["withHomeGrantLease"] = (expected, publish) => {
    if (options.machineRoute !== undefined) return Promise.reject(new Error("A machine is not home phone grant authority."))
    if (!acceptingTransitions) return Promise.reject(new Error("The phone gateway has stopped."))
    const expectedSnapshot = grantSnapshot(expected)
    return grantWorker.serialize(async () => {
      if (leaseAbort.signal.aborted) throw new Error("The phone gateway has stopped.")
      const latest = await options.document.load()
      if (!document.enabled || document.home === undefined ||
          grantSnapshot(document) !== expectedSnapshot || grantSnapshot(latest) !== expectedSnapshot) {
        throw new Error("The installation phone grants changed during machine activation.")
      }
      const result = await publish(leaseAbort.signal)
      if (leaseAbort.signal.aborted) throw new Error("The phone gateway has stopped.")
      return result
    })
  }
  const nextGrantRevision = (current: GatewayDocument): number => {
    const revision = current.grantRevision ?? 0
    if (revision >= Number.MAX_SAFE_INTEGER) throw new Error("The phone grant revision is exhausted.")
    return revision + 1
  }
  /* Enable/disable run one at a time: a switch flipped twice never leaves
     the document saying off under a live listener. */
  const serialized = <T>(work: () => Promise<T>): Promise<T> => {
    if (!acceptingTransitions) return Promise.reject(new Error("The phone gateway has stopped."))
    return transitionWorker.serialize(work)
  }

  const preferredOf = (known: readonly GatewayAddress[]): GatewayAddress | undefined =>
    options.bind === undefined
      ? known[0]
      : { kind: isCarrierGradeNat(options.bind) ? "tailscale" : "lan", address: options.bind }

  const bindAddress = (): string => preferredOf(addresses())?.address ?? "127.0.0.1"

  const authorizeDigest = (digest: string): GatewayDevice | undefined =>
    document.devices.find(
      (device) => device.credential.kind === "secret" && device.credential.digest === digest,
    )
  const deviceById = (deviceId: string): GatewayDevice | undefined =>
    document.devices.find((device) => device.id === deviceId)
  const authorizeSession = (sessionId: string): GatewayDevice | undefined => {
    const deviceId = sessions.deviceOf(sessionId)
    if (deviceId === undefined) return undefined
    const device = deviceById(deviceId)
    /* A revoked device's session is ended the moment it is asked about. */
    if (device === undefined) sessions.end(sessionId)
    return device
  }

  const status = (): GatewayStatus => {
    /* Listening: the address the listener actually holds, not today's
       preference — the QR must name a door that is open. One interface
       walk answers both the preference and the list. */
    const known = placement === "relay-only" ? [] : addresses()
    const address = (door === undefined ? preferredOf(known)?.address : liveAddress) ?? null
    const port = door?.port ?? document.port
    const url = address === null || door === undefined ? null : `http://${address}:${port}`
    const live = code.current()
    const away = link?.status() ?? null
    /* The QR carries the away link or nothing: a phone is never handed the
       private address (that door is the daemon's, for scripts). Beside the
       code rides the fingerprint — the phone pins this Mac by it from then
       on, whichever line it comes in on. */
    const codeUrl =
      away?.url === undefined || away.url === null
        ? null
        : `${away.url}/#pair=${live?.code ?? ""}${fingerprint === null ? "" : `&key=${fingerprint}`}`
    const reachableCode = url !== null || codeUrl !== null
    return {
      enabled: document.enabled,
      listening: door !== undefined,
      port,
      address,
      url,
      addresses: known,
      away,
      devices: document.devices.map(({ credential: _credential, ...device }) => ({
        ...device,
        connected: sessions.connected(device.id),
      })),
      ...(document.home === undefined || options.grantConvergence === undefined ? {} :
        { grantConvergence: options.grantConvergence.status(document) }),
      code:
        live === null || !reachableCode ? null : { ...live, url: codeUrl },
      fingerprint,
      lines: lines(),
      relayUrl: document.relayUrl ?? null,
    }
  }

  /** Hang up the link and dial again with what the document says now —
   *  another relay, or another key behind the same relay. */
  const restartLink = async (): Promise<void> => {
    const old = link
    link = undefined
    await old?.stop()
    if (!acceptingTransitions || routes === undefined) return
    link = buildLink()
    if (link !== undefined && document.enabled) {
      link.connect()
    }
  }

  /** Where a sealed pipe reaches this Mac right now, nearest first: the
   *  arm's own door on the LAN, on a global IPv6 address, then the relay. */
  const lines = (): GatewayLine[] => {
    const found: GatewayLine[] = []
    if (door !== undefined && liveAddress !== undefined) {
      found.push({ kind: "lan", url: `ws://${liveAddress}:${door.port}${ARM_PIPE_PATH}` })
    }
    if (ipv6Door !== undefined) {
      found.push({ kind: "ipv6", url: `ws://[${ipv6Door.address}]:${ipv6Door.socket.port}${ARM_PIPE_PATH}` })
    }
    const away = link?.status()
    if (away?.url !== undefined && away.url !== null) {
      found.push({ kind: "relay", url: `${away.url.replace(/^http/, "ws")}${ARM_PIPE_PATH}` })
    }
    return found
  }

  const carriedDoors = new Map<SealedDoor, (code: number, reason: string) => void>()
  let acceptingPipes = true
  const closeCarriedDoors = async () => {
    const entries = [...carriedDoors]; carriedDoors.clear()
    const outcomes = await Promise.allSettled(entries.map(async ([door, close]) => {
      const outcomes = await Promise.allSettled([
        Promise.resolve().then(() => close(1001, "the gateway seal is retiring")),
        door.close(),
      ])
      const failures = outcomes.filter((outcome): outcome is PromiseRejectedResult => outcome.status === "rejected")
      if (failures.length > 0) throw new AggregateError(failures.map(outcome => outcome.reason), "The carried door did not close cleanly.")
    }))
    const failures = outcomes.filter((outcome): outcome is PromiseRejectedResult => outcome.status === "rejected")
    if (failures.length > 0) throw new AggregateError(failures.map(outcome => outcome.reason), "The gateway pipes did not close cleanly.")
  }
  scope.own(closeCarriedDoors)

  /** The arm's own sealed door: a phone on the LAN or on the IPv6 door
   *  opens a pipe here, and nothing between them reads a byte. */
  const armPipe: ArmPipe = (socket) => {
    if (!acceptingAnswers || !sealedDoors.accepting) {
      socket.close(1001, "the daemon is stopping")
      return { receive() {}, close() {} }
    }
    if (sealKey === undefined) {
      /* A door with no key of its own: the pipe is refused unopened. */
      socket.close(SEAL_REFUSED_CODE, "this door has no key")
      return { receive: () => {}, close: () => {}, sealed: false }
    }
    return openSealedDoor({
      scope: sealedDoors,
      key: sealKey,
      answer: (request) => answer(request, homeDoor),
      send: socket.send,
      close: socket.close,
      buffered: socket.buffered,
      now,
    })
  }

  // --- the door and the routes -------------------------------------------

  const servePhoneApp = async (pathname: string): Promise<Response> => {
    const file = await options.phoneApp?.file(pathname)
    if (file === undefined) {
      return options.phoneApp === undefined
        ? new Response(PHONE_APP_MISSING_SENTENCE, {
            status: 503,
            headers: { "content-type": "text/plain; charset=utf-8" },
          })
        : new Response(null, { status: 404 })
    }
    return new Response(file.body, {
      headers: {
        "content-type": file.contentType,
        "cache-control": file.cacheControl,
      },
    })
  }


  /** Where the phone came in from: https when a TLS terminator in front
   *  says so, plain http on the LAN. The session cookie is marked Secure
   *  exactly then. */
  const arrivedOverHttps = (request: Request): boolean =>
    (request.headers.get("x-forwarded-proto") ?? "").toLowerCase().startsWith("https") ||
    new URL(request.url).protocol === "https:"

  /** The sealed relay door names its public host; direct LAN requests do not. */
  const doorOf = (request: Request): GatewayDoor =>
    request.headers.has("x-forwarded-host") ? "away" : "home"

  /** A page that is not this daemon's must not ride a phone's cookie: any
   *  request naming an Origin must name the served one. Scripts without an
   *  Origin (curl, bun) pass — they hold no cookie jar to abuse. */
  const originAllowed = (request: Request): boolean => {
    const origin = request.headers.get("origin")
    if (origin === null) return true
    const host = request.headers.get("host") ?? new URL(request.url).host
    const forwardedHost = request.headers.get("x-forwarded-host") ?? host
    const protocol = arrivedOverHttps(request) ? "https" : "http"
    return origin === `${protocol}://${host}` || origin === `${protocol}://${forwardedHost}`
  }

  const readJsonBody = async (request: Request): Promise<Record<string, unknown> | Response> => {
    if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
      return errorResponse("The phone gateway speaks JSON.", { status: 415, code: PAIR_REFUSED_CODE })
    }
    let body: unknown
    try {
      body = await request.json()
    } catch {
      return errorResponse("The request body is not valid JSON.")
    }
    return isRecord(body) ? body : errorResponse("The request body must be a JSON object.")
  }

  const pair: PhoneGateway["pair"] = async (typed, name, publicKey) => {
    if (options.machineRoute !== undefined) throw new Error("A machine is not pairing authority.")
    if (!acceptingAnswers) throw new Error("The phone gateway has stopped.")
    return grantWorker.serialize(async () => {
      /* Spending the code belongs to the grant write. A pairing that waits
       * behind a machine publication cannot consume its code early. */
      const attempt = code.attempt(typed)
      if (attempt !== "paired") return { kind: attempt }
      const token = publicKey === undefined ? mintDeviceToken(options.random) : undefined
      const device: GatewayDevice = {
        id: crypto.randomUUID(),
        name,
        credential:
          publicKey === undefined
            ? { kind: "secret", digest: digestSecret(token!) }
            : { kind: "publicKey", jwk: publicKey },
        pairedAt: new Date(now()).toISOString(),
      }
      await persistWithGrantHeld((current) => ({ ...current, devices: [...current.devices, device], grantRevision: nextGrantRevision(current) }))
      options.grantConvergence?.changed()
      return { kind: "paired", deviceId: device.id, ...(token === undefined ? {} : { token }) }
    })
  }

  const servePair = async (request: Request, via: DoorLabel): Promise<Response> => {
    const body = await readJsonBody(request)
    if (body instanceof Response) return body
    if (
      typeof body.code !== "string" ||
      typeof body.name !== "string" ||
      body.name.trim().length === 0
    ) {
      return errorResponse("Pairing takes a code and the phone's name.")
    }
    const publicKey = body.publicKey === undefined ? undefined : decodePublicKey(body.publicKey)
    if (body.publicKey !== undefined && publicKey === undefined) {
      return errorResponse("Pairing takes a P-256 public key, or none.")
    }
    /* A new device on the sealed home door must carry its own key. Keep the
       direct HTTP arm's LAN bearer compatibility;
       a keyless sealed request cannot spend a live pairing code. */
    if (!via.direct && publicKey === undefined) {
      return errorResponse("A secure phone connection requires a P-256 public key.", {
        status: 403,
        code: PAIR_REFUSED_CODE,
      })
    }
    const outcome = await pair(body.code, body.name.trim().slice(0, 80), publicKey)
    switch (outcome.kind) {
      case "paired":
        return Response.json({
          deviceId: outcome.deviceId,
          ...(outcome.token === undefined ? {} : { token: outcome.token }),
        })
      case "burnt":
        return errorResponse("Too many wrong codes — make a new one on the desktop.", {
          status: 429,
          code: PAIR_BURNT_CODE,
        })
      case "refused":
        return errorResponse("That code did not pair.", { status: 403, code: PAIR_REFUSED_CODE })
    }
  }

  /** Who a signed proof must name at this door: its route and this
   *  gateway's seal as it stands now (a rekey moves it). */
  const audienceAt = (via: DoorLabel): LineAudience | undefined =>
    via.route === undefined || fingerprint === null ? undefined : { route: via.route, fingerprint }

  const unpairedResponse = (): Response =>
    errorResponse("This phone is not paired with Tend.", { status: 401, code: DEVICE_UNPAIRED_CODE })
  const refusedResponse = (): Response =>
    errorResponse("That proof did not open a session.", { status: 403, code: SESSION_REFUSED_CODE })

  const serveSession = async (request: Request, via: DoorLabel): Promise<Response> => {
    const body = await readJsonBody(request)
    if (body instanceof Response) return body
    const proof = decodeSessionProof(body.proof)
    if (typeof body.deviceId !== "string" || proof === undefined) {
      return errorResponse("A session takes a device id and a proof.")
    }
    const device = deviceById(body.deviceId)
    if (device === undefined) return unpairedResponse()
    if (proof.kind === "secret" && !via.secrets) return refusedResponse()
    if (proof.kind === "outdated") {
      /* 426, never 401 or 403: a page from before the audience reads those
         as a device to forget, and this one keeps its key and its pairing. */
      return errorResponse(SESSION_PROOF_OUTDATED_SENTENCE, {
        status: 426,
        code: SESSION_PROOF_OUTDATED_CODE,
      })
    }
    const outcome = await sessions.open(device, proof, audienceAt(via))
    if (outcome.kind === "refused") return refusedResponse()
    /* The phone's previous session, if it still carried one, is over. */
    const previous = sessionCookieOf(request.headers.get("cookie"))
    if (previous !== undefined) sessions.end(previous)
    return new Response(
      JSON.stringify({ deviceId: body.deviceId, expiresAt: new Date(outcome.expiresAt).toISOString() }),
      {
        headers: {
          "content-type": "application/json",
          "cache-control": "no-store",
          "set-cookie": sessionCookieLine(outcome.sessionId, arrivedOverHttps(request)),
        },
      },
    )
  }

  const touch: PhoneGateway["touch"] = async (deviceId, via) => {
    if (!acceptingAnswers) return
    const at = now()
    const written = lastSeenWritten.get(deviceId)
    const known = document.devices.find((device) => device.id === deviceId)
    if (known === undefined) return
    /* A door change is worth a write at once; the same door waits a minute. */
    if (
      written !== undefined &&
      at - written < LAST_SEEN_WRITE_INTERVAL_MS &&
      (via === undefined || via === known.lastSeenVia)
    ) {
      return
    }
    lastSeenWritten.set(deviceId, at)
    await persist((current) => ({
      ...current,
      devices: current.devices.map((device) =>
        device.id === deviceId
          ? {
              ...device,
              lastSeenAt: new Date(at).toISOString(),
              ...(via === undefined ? {} : { lastSeenVia: via }),
            }
          : device,
      ),
    })).catch((error) => {
      if (lastSeenWritten.get(deviceId) === at) lastSeenWritten.delete(deviceId)
      throw error
    })
  }

  /* The door (mobile-app-plan.md §3.1): the same routes on a network
     address, behind a device. The socket's rule — no header is the user —
     is inverted here: no device, no answer. The open doors are the health
     probe, the pairing exchange, and the session handshake. */
  const routeAnswer = async (
    request: Request,
    via: DoorLabel,
    signal: AbortSignal,
    readInput: (bound: number) => Promise<BoundedBody>,
    authorized: (deviceId: string, paired: () => boolean, boundJson?: boolean) => void,
  ): Promise<Response> => {
    const daemon = routes
    if (daemon === undefined) return new Response(null, { status: 404 })
    const { pathname } = new URL(request.url)
    if (!pathname.startsWith("/v1/")) {
      if (request.method !== "GET") return new Response(null, { status: 405 })
      return servePhoneApp(pathname)
    }
    if (!originAllowed(request)) {
      return errorResponse("That page is not this Tend's.", { status: 403, code: ORIGIN_REFUSED_CODE })
    }
    if (request.body !== null) {
      const bound = requestBodyBound(request.method, pathname)
      if (Number(request.headers.get("content-length") ?? "0") > bound) {
        return errorResponse("The request is larger than the phone gateway carries.", { status: 413, code: "too-large" })
      }
      const read = await readInput(bound)
      if (read.kind === "too-large") return errorResponse("The request is larger than the phone gateway carries.", { status: 413, code: "too-large" })
      if (read.kind === "unreadable") return errorResponse("The request body could not be read.")
      request = new Request(request.url, { method: request.method, headers: request.headers, body: read.bytes as unknown as BodyInit, signal })
    }
    if (request.body === null) request = new Request(request, { signal })
    if (request.method === "GET" && pathname === "/v1/health") return daemon.health()
    if (document.home === undefined && pathname === "/v1/pair") {
      return new Response(null, { status: 404 })
    }
    if (request.method === "POST" && pathname === "/v1/pair") return servePair(request, via)
    if (request.method === "GET" && pathname === "/v1/session/nonce") {
      const audience = via.direct ? audienceAt(via) : undefined
      return Response.json({ nonce: sessions.nonce() }, {
        headers: {
          "cache-control": "no-store",
          ...(audience === undefined ? {} : { [LINE_AUDIENCE_HEADER]: encodeLineAudience(audience) }),
        },
      })
    }
    if (request.method === "POST" && pathname === "/v1/session") return serveSession(request, via)

    /* A session cookie, or — the secret's own proof, the posture a
       plain-http page already has — the secret as a bearer. Both are asked
       again per streamed chunk so a revoke ends a stream at once. */
    const sessionId = sessionCookieOf(request.headers.get("cookie"))
    const bearer = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")
    const digest =
      via.secrets && bearer !== null && DEVICE_TOKEN_PATTERN.test(bearer[1]!) ? digestSecret(bearer[1]!) : undefined
    const stillPaired = (): GatewayDevice | undefined =>
      sessionId !== undefined
        ? authorizeSession(sessionId)
        : digest !== undefined
          ? authorizeDigest(digest)
          : undefined
    const device = stillPaired()
    if (device === undefined) {
      /* A cookie the daemon no longer knows — expired, or a daemon that
         restarted — is a session to renew, not a device to pair again. */
      return sessionId !== undefined && digest === undefined
        ? errorResponse("This session has ended.", { status: 401, code: SESSION_EXPIRED_CODE })
        : unpairedResponse()
    }
    authorized(device.id, () => stillPaired() !== undefined)
    if (sessionId !== undefined) sessions.heartbeat(sessionId)
    await touch(device.id, doorOf(request)).catch(() => {})
    if (request.method === "POST" && pathname === "/v1/session/heartbeat") {
      return new Response(null, { status: 204 })
    }
    if (request.method === "GET" && pathname === "/v1/lines") {
      /* Today's doors, for the phone to try nearest first next time. */
      const machines = via.route === HOME_ROUTE && device.credential.kind === "publicKey"
        ? await options.machineLines?.().catch(() => undefined)
        : undefined
      return Response.json({ fingerprint, lines: lines(), ...(machines === undefined ? {} : { machines }) } satisfies LinesAnswer, {
        headers: { "cache-control": "no-store" },
      })
    }
    authorized(device.id, () => stillPaired() !== undefined, true)
    return daemon.wire(request, pathname, { deviceId: device.id, name: device.name })
  }

  const deviceAnswers = new Map<Request, { deviceId?: string; paired?: () => boolean; boundJson?: boolean; close(): Promise<void> }>()
  const answer = (request: Request, via: DoorLabel): Promise<Response> => {
    if (!acceptingAnswers || !answers.accepting) return Promise.resolve(new Response(null, { status: 503 }))
    let inputReader: ReadableStreamDefaultReader<Uint8Array> | undefined
    try { inputReader = request.body?.getReader() }
    catch { return Promise.resolve(errorResponse("The request body could not be read.")) }
    const reply = Promise.withResolvers<Response>()
    const settled = Promise.withResolvers<void>()
    const bodyDone = Promise.withResolvers<void>()
    const abort = new AbortController()
    let retired = false
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
    let reading: ReturnType<ReadableStreamDefaultReader<Uint8Array>["read"]> | undefined
    let output: ReadableStreamDefaultController<Uint8Array> | undefined
    let cleanup: Promise<void> | undefined
    let primaryFailure: { error: unknown } | undefined
    let cleanupFailure: { error: unknown } | undefined
    const finish = (reason?: unknown): Promise<void> => {
      if (cleanup !== undefined) return cleanup
      retired = true
      try { output?.close() } catch { /* The consumer already cancelled or errored. */ }
      cleanup = (async () => {
        try { await reader?.cancel(reason) }
        catch (error) {
          if (primaryFailure === undefined || primaryFailure.error !== error) {
            cleanupFailure = { error }
            throw error
          }
        } finally {
          await reading?.catch(() => undefined)
          reader?.releaseLock()
          reader = undefined
          bodyDone.resolve()
        }
      })()
      void cleanup.catch(() => undefined)
      return cleanup
    }
    let inputReading: ReturnType<ReadableStreamDefaultReader<Uint8Array>["read"]> | undefined
    let inputCleanup: Promise<void> | undefined
    let inputFailure: { error: unknown } | undefined
    const cancelInput = (): Promise<void> => {
      if (inputCleanup !== undefined) return inputCleanup
      inputCleanup = (async () => {
        try { await inputReader?.cancel() }
        catch (error) {
          if (inputFailure === undefined || inputFailure.error !== error) {
            cleanupFailure = { error }
            throw error
          }
        } finally {
          await inputReading?.catch(() => undefined)
          inputReader?.releaseLock()
          inputReader = undefined
        }
      })()
      void inputCleanup.catch(() => undefined)
      return inputCleanup
    }
    const readInput = async (bound: number): Promise<BoundedBody> => {
      const chunks: Uint8Array[] = []
      let length = 0
      try {
        while (inputReader !== undefined && !retired) {
          inputReading = inputReader.read()
          const next = await inputReading
          if (next.done) break
          if (!(next.value instanceof Uint8Array)) return { kind: "unreadable" }
          length += next.value.byteLength
          if (length > bound) return { kind: "too-large" }
          chunks.push(next.value)
        }
        if (retired) return { kind: "unreadable" }
        return { kind: "read", bytes: new Uint8Array(Buffer.concat(chunks, length)) }
      } catch (error) {
        inputFailure = { error }
        return { kind: "unreadable" }
      } finally { await cancelInput() }
    }
    const retire = () => {
      retired = true
      abort.abort()
      void cancelInput().catch(() => undefined)
      if (reader !== undefined) void finish().catch(() => undefined)
    }
    const owner = answers.child(retire)
    const authorization: { deviceId?: string; paired?: () => boolean; boundJson?: boolean; close(): Promise<void> } = { close: () => owner.close() }
    deviceAnswers.set(request, authorization)
    const reportClose = (error: unknown) => report("[tend] a phone request's owner did not close cleanly:", error)
    const onAbort = () => { void owner.close().catch(reportClose) }
    request.signal.addEventListener("abort", onAbort, { once: true })
    owner.runFork(Effect.promise(async () => {
      try {
        const response = await routeAnswer(request, via, abort.signal, readInput, (deviceId, paired, boundJson) => { authorization.deviceId = deviceId; authorization.paired = paired; authorization.boundJson = boundJson })
        reader = response.body?.getReader()
        await cancelInput()
        if (retired) {
          await finish()
          reply.resolve(new Response(null, { status: 503 }))
          return
        }
        if (reader === undefined) { reply.resolve(response); return }
        if (authorization.boundJson && (response.headers.get("content-type") ?? "").startsWith("application/json")) {
          const chunks: Uint8Array[] = []
          let length = 0
          for (;;) {
            reading = reader.read()
            const next = await reading
            if (next.done || retired) break
            chunks.push(next.value)
            length += next.value.byteLength
            if (length > GATEWAY_RESPONSE_BOUND) break
          }
          await finish()
          if (abort.signal.aborted) reply.resolve(new Response(null, { status: 503 }))
          else if (length > GATEWAY_RESPONSE_BOUND) reply.resolve(errorResponse("The answer is larger than the phone gateway carries."))
          else {
            const bytes = new Uint8Array(length)
            let offset = 0
            for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
            reply.resolve(new Response(bytes, { status: response.status, headers: response.headers }))
          }
          return
        }
        const body = new ReadableStream<Uint8Array>({
          start(controller) { output = controller },
          async pull(controller) {
            if (retired || reader === undefined) return
            try {
              reading = reader.read()
              const next = await reading
              if (retired) return
              if (next.done) await finish()
              else if (authorization.paired?.() === false && (response.headers.get("content-type") ?? "").startsWith("application/x-ndjson")) {
                const error = new Error("This phone is no longer paired with Tend.")
                controller.error(error)
                await finish(error)
              } else controller.enqueue(next.value)
            } catch (error) {
              primaryFailure = { error }
              if (!retired) controller.error(error)
              await finish(error)
            }
          },
          cancel: reason => finish(reason),
        })
        reply.resolve(new Response(body, { status: response.status, headers: response.headers }))
        await bodyDone.promise
        await cleanup
      } catch (error) {
        primaryFailure ??= { error }
        reply.reject(error)
        if (cleanupFailure?.error === error) throw error
      } finally {
        try {
          const results = await Promise.allSettled([cancelInput(), reader === undefined ? Promise.resolve() : finish()])
          const errors = results.flatMap(result => result.status === "rejected" ? [result.reason] : [])
          if (errors.length > 0) throw errors.length === 1 ? errors[0] : new AggregateError(errors, "Phone request cleanup failed.")
        } finally {
          request.signal.removeEventListener("abort", onAbort)
          deviceAnswers.delete(request)
          settled.resolve()
        }
      }
    }).pipe(Effect.uninterruptible))
    void settled.promise.then(() => owner.close()).catch(reportClose)
    if (request.signal.aborted) onAbort()
    return reply.promise
  }

  // --- the listener and the link -----------------------------------------

  const startListening = async (): Promise<void> => {
    if (
      placement === "relay-only" ||
      routes === undefined ||
      door !== undefined
    ) {
      return
    }
    const hostname = bindAddress()
    const answerDirect = (request: Request) => answer(request, directArm)
    const opened = listen({ hostname, port: document.port, fetch: answerDirect, pipe: armPipe })
    if (hostname !== "127.0.0.1" && hostname !== "localhost") {
      try {
        loopbackDoor = listen({ hostname: "127.0.0.1", port: opened.port, fetch: answerDirect, pipe: armPipe })
      } catch (error) {
        await opened.stop()
        throw new Error(
          `the loopback door 127.0.0.1:${opened.port} refused — ${
            error instanceof Error ? error.message : String(error)
          }`,
        )
      }
    }
    door = opened
    liveAddress = hostname
    /* A global IPv6 address is a door the internet can reach without a
       relay; one that refuses is no door, never a failed gateway. */
    const ipv6 = addresses().find((entry) => entry.kind === "ipv6")
    if (ipv6 !== undefined && options.bind === undefined) {
      try {
        ipv6Door = {
          socket: listen({ hostname: ipv6.address, port: opened.port, fetch: answerDirect, pipe: armPipe }),
          address: ipv6.address,
        }
      } catch (error) {
        report(`[tend] The phone gateway has no IPv6 door on [${ipv6.address}]:${opened.port}:`, error)
      }
    }
  }

  const stopListening = async (): Promise<void> => {
    const closing = [door, loopbackDoor, ipv6Door?.socket]
    door = undefined
    loopbackDoor = undefined
    ipv6Door = undefined
    liveAddress = undefined
    const results = await Promise.allSettled(closing.map((socket) => socket?.stop()))
    const errors = results.flatMap(result => result.status === "rejected" ? [result.reason] : [])
    if (errors.length > 0) throw new AggregateError(errors, "Phone listeners did not stop cleanly.")
  }

  const setEnabled: PhoneGateway["setEnabled"] = (enabled) =>
    serialized(async () => {
      if (enabled === document.enabled) {
        /* Already on: make sure it listens, and hand the desktop a fresh
           code either way — the switch is where pairing starts. */
        if (enabled) {
          await startListening()
          if (options.machineRoute === undefined) code.mint()
          link?.connect()
        }
        return status()
      }
      if (enabled) {
        /* Bind first: an address already taken must refuse here, with the
           document still saying off. */
        await persist((current) => ({ ...current, enabled: true }))
        try {
          await startListening()
        } catch (error) {
          await persist((current) => ({ ...current, enabled: false }))
          throw new Error(
            `The phone gateway could not listen on ${bindAddress()}:${document.port} — ${
              error instanceof Error ? error.message : String(error)
            }`,
          )
        }
        /* On means pairable: the switch shows a code at once. */
        if (options.machineRoute === undefined) code.mint()
        link?.connect()
      } else {
        link?.setCode(null)
        link?.disconnect()
        await persist((current) => ({ ...current, enabled: false }))
        const outcomes = await Promise.allSettled([stopListening(), closeCarriedDoors()])
        const failures = outcomes.filter((outcome): outcome is PromiseRejectedResult => outcome.status === "rejected")
        if (failures.length > 0) throw new AggregateError(failures.map(outcome => outcome.reason), "The disabled gateway did not close cleanly.")
      }
      return status()
    })

  shutdown = async () => {
    const errors: unknown[] = []
    const drain = async (work: readonly (() => void | Promise<void>)[]) => {
      const results = await Promise.allSettled(work.map(run => Promise.resolve().then(run)))
      for (const result of results) if (result.status === "rejected") errors.push(result.reason)
    }
    /* An admitted switch or rekey may still enqueue its document save.
     * Drain that producer before closing the grant worker; shutdown has
     * already aborted an active publication through leaseAbort. */
    await drain([() => transitionWorker.close()])
    await drain([() => grantWorker.close()])
    await drain([() => link?.stop(), () => stopListening(), () => answers.close()])
    await drain([() => sessions.stop(), () => durable.close()])
    lastSeenWritten.clear()
    if (errors.length > 0) throw new AggregateError(errors, "Phone gateway did not stop cleanly.")
  }

  return {
    withHomeGrantLease,
    replaceMachineGrantVerifier: (projection) => {
      if (options.machineRoute === undefined) throw new Error("Only a machine gateway accepts projected device grants.")
      if (!acceptingTransitions) return
      const nextIds = new Set(projection.grants.map(grant => grant.id))
      for (const device of document.devices) {
        if (nextIds.has(device.id)) continue
        sessions.endAllOf(device.id)
        lastSeenWritten.delete(device.id)
        for (const answer of deviceAnswers.values()) if (answer.deviceId === device.id) void answer.close().catch(error => report("[tend] a revoked machine device answer did not close cleanly:", error))
      }
      document = {
        ...document,
        grantRevision: projection.revision,
        devices: projection.grants.map(grant => ({
          id: grant.id, name: grant.name, pairedAt: grant.pairedAt,
          credential: { kind: "publicKey" as const, jwk: grant.jwk },
        })),
      }
    },
    status,
    setEnabled,
    mintCode: () => {
      if (options.machineRoute !== undefined) throw new Error("A machine is not pairing authority.")
      if (!acceptingTransitions) throw new Error("The phone gateway has stopped.")
      if (!document.enabled) throw new Error("Turn the phone gateway on first.")
      code.mint()
      return status()
    },
    revoke: async (deviceId) => {
      if (!acceptingTransitions) throw new Error("The phone gateway has stopped.")
      await grantWorker.serialize(async () => {
        if (!document.devices.some((device) => device.id === deviceId)) {
          throw new Error("No paired phone carries that id.")
        }
        /* The home grant is the authority. A failed or uncertain save cannot
         * return success or invite a machine to claim the new set. */
        await persistWithGrantHeld((current) => ({ ...current, devices: current.devices.filter((device) => device.id !== deviceId), grantRevision: nextGrantRevision(current) }))
        lastSeenWritten.delete(deviceId)
        sessions.endAllOf(deviceId)
        options.grantConvergence?.changed()
      })
      const retiring = [...deviceAnswers.values()].filter(answer => answer.deviceId === deviceId).map(answer => answer.close())
      const outcomes = await Promise.allSettled(retiring)
      const errors = outcomes.flatMap(outcome => outcome.status === "rejected" ? [outcome.reason] : [])
      if (errors.length > 0) throw new AggregateError(errors, "Phone revocation did not finish cleanly.")
      return status()
    },
    rearm: (reason) => {
      if (link === undefined) return
      report(`[tend] the home link re-armed (${reason}).`)
      link.rearm()
    },
    home: () => {
      if (document.home === undefined) {
        throw new Error("This phone gateway does not own a home identity.")
      }
      return document.home
    },
    setRelayUrl: (url) =>
      serialized(async () => {
        const typed = url === null ? "" : url.trim()
        const chosen = typed.length === 0 ? undefined : decodeRelayUrl(typed)
        if (typed.length > 0 && chosen === undefined) {
          throw new Error("A relay is a WebSocket URL — wss://host/hosts.")
        }
        if (chosen === document.relayUrl) return status()
        await persist(({ relayUrl: _old, ...current }) => ({
          ...current,
          ...(chosen === undefined ? {} : { relayUrl: chosen }),
        }))
        await restartLink()
        return status()
      }),
    rekey: () =>
      serialized(async () => {
        const fresh = await mintSealKey(crypto.subtle)
        acceptingPipes = false
        try {
        for (const device of document.devices) {
          sessions.endAllOf(device.id)
          lastSeenWritten.delete(device.id)
        }
        await persist((current) => ({ ...current, seal: fresh, devices: [], grantRevision: nextGrantRevision(current) }))
        options.grantConvergence?.changed()
        sealKey = fresh
        fingerprint = await sealFingerprint(crypto.subtle, fresh.publicJwk)
        await closeCarriedDoors()
        if (document.enabled && options.machineRoute === undefined) code.mint()
        await restartLink()
        return status()
        } finally { acceptingPipes = true }
      }),
    authorizeDevice: (token) =>
      DEVICE_TOKEN_PATTERN.test(token) ? authorizeDigest(digestSecret(token)) : undefined,
    touch,
    pair,
    openSealedPipe: (carrier) => {
      if (!document.enabled || routes === undefined || !acceptingPipes || !acceptingAnswers || !sealedDoors.accepting || sealKey === undefined) {
        carrier.close(1001, "the daemon is stopping")
        return { receive() {}, close: async () => {}, sealed: false }
      }
      let door: SealedDoor
      door = openSealedDoor({ scope: sealedDoors, key: sealKey, answer: (request) => answer(request, machineDoor), ...carrier, now,
        close: (code, reason) => { carriedDoors.delete(door); carrier.close(code, reason) },
      })
      carriedDoors.set(door, carrier.close)
      return { receive: bytes => door.receive(bytes), get sealed() { return door.sealed }, close: async () => {
        try { await door.close() } finally { carriedDoors.delete(door) }
      } }
    },
    answerFromAway: (request) => answer(request, homeDoor),
    open: async (daemon) => {
      if (!acceptingTransitions) throw new Error("The phone gateway has stopped.")
      routes = daemon
      if (link === undefined) {
        /* buildLink answers undefined without a relay option — a
           machine-carried door has no home link of its own. */
        link = buildLink()
      }
      if (!document.enabled) return
      try {
        await startListening()
        link?.connect()
      } catch (error) {
        /* A boot must not die for a port: the gateway stays enabled in
           the document, off in fact, and the desktop's switch shows it. */
        report(`[tend] The phone gateway could not listen on ${bindAddress()}:${document.port}:`, error)
      }
    },
    stop: () => scope.close(),
  }
  } catch (error) {
    initialized.resolve()
    try { await scope.close() }
    catch (cleanup) { throw new AggregateError([error, cleanup], "Phone gateway startup and cleanup failed.") }
    throw error
  } finally { initialized.resolve() }
}
