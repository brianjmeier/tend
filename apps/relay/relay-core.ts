/**
 * The relay's mind, without a runtime: which home a phone names, carrying a
 * request down the home's socket as frames, and streaming the answer back.
 * `relay.ts` runs it under Bun, `worker.ts` inside a Cloudflare Durable
 * Object; the frames, the refusals, and the bounds are the same on both, so
 * neither a phone nor a home can tell which one answered.
 */

import {
  decodeChunk,
  encodeBase64,
  encodeChunk,
  HOME_ID_PATTERN,
  parseControl,
  sha256Hex,
  type RelayControl,
} from "../../packages/protocol/src/frames"
import type { HomeFence, HomeFenceAuthentication, HomeFenceStore } from "./home-fence"
import {
  machineFenceKey,
  type MachineFence,
  type MachineFenceAuthentication,
  type MachineFenceAuthority,
  type MachineFenceRegistry,
} from "./machine-fence"
import { MACHINE_UPLOAD_REQUEST_BODY_BOUND, requestBodyBound, uploadDeadlineMs } from "../../packages/protocol/src/request-limits"
import { readBoundedBody } from "../../packages/protocol/src/bounded-body"
import { withDeadline } from "../../packages/protocol/src/deadline"
import { realTimers, type Timers } from "../../packages/protocol/src/timers"
import { createRateWindow, type AsyncRateWindow } from "./rate-window"

import {
  RELAY_HOSTS_PATH,
  RELAY_PATH_PREFIX,
  RELAY_MACHINE_PATH_PREFIX,
  RELAY_PIPE_PATH,
} from "../../packages/protocol/src/relay-routes"
export {
  RELAY_HOSTS_PATH,
  RELAY_PATH_PREFIX,
  RELAY_MACHINE_PATH_PREFIX,
  RELAY_MACHINE_ENROLL_PATH,
  RELAY_PIPE_PATH,
} from "../../packages/protocol/src/relay-routes"
export const RELAY_MACHINE_ENROLL_BODY_BOUND = 4 * 1024
export const RELAY_MACHINE_ENROLLMENTS_PER_MINUTE = 10
/** Under an endpoint's prefix: a phone's PIPE — a WebSocket the relay
 *  carries to the endpoint frame for frame and never reads (the seal is
 *  inside). */
/** Pipes one endpoint holds open at once; the rest are refused at the door. */
export const RELAY_PIPES_PER_HOME = 32
/** The close code a phone's pipe hears when its home is not there. */
export const RELAY_PIPE_HOME_AWAY = 4502
export const RELAY_PIPE_TOO_MANY = 4429
/** A phone's request body beyond this is refused before it is read. */
export const RELAY_REQUEST_BODY_BOUND = MACHINE_UPLOAD_REQUEST_BODY_BOUND
/** Bytes a slow phone may leave unread on one answer before the request is
 *  dropped — one stalled phone never stalls the home's socket for others. */
export const RELAY_ANSWER_BUFFER_BOUND = 4 * 1024 * 1024
export const RELAY_PING_INTERVAL_MS = 30_000
export const RELAY_PONG_GRACE_MS = 60_000
/** How long a socket on the hosts door may stay unauthenticated before
 *  the relay closes it `4401 auth first` — armed by the core itself, so
 *  the Bun relay and the Worker's Durable Object expire one alike. */
export const RELAY_AUTH_GRACE_MS = 5_000
/** How long a phone's request waits for the home's response head before
 *  the relay answers 504 itself and tells the home to stop. A home that is
 *  connected but wedged used to hold the phone forever; a parked wait
 *  (`sessions.await`) names its own longer bound below. */
export const RELAY_HEAD_DEADLINE_MS = 30_000
/** A parked call is answered only when its wait ends: two hours at most on
 *  the daemon (`MAIL_MAX_TIMEOUT_MS`), plus a minute for the hop. */
export const RELAY_PARKED_HEAD_DEADLINE_MS = 2 * 60 * 60_000 + 60_000
/** The head deadline a carried request gets: the parked call its own, an
 *  upload one sized to its body — the home forwards it to the machine under
 *  `uploadDeadlineMs` (sixty seconds plus two per MiB), so the relay waits
 *  that plus the ordinary head deadline for the hop rather than cutting a
 *  large upload off at thirty seconds — and everything else thirty seconds. */
export const relayHeadDeadlineMs = (method: string, path: string, bodyBytes = 0): number => {
  if (method !== "POST") return RELAY_HEAD_DEADLINE_MS
  if (path === "/v1/rpc/sessions.await") return RELAY_PARKED_HEAD_DEADLINE_MS
  if (path === "/v1/rpc/machines.upload") return RELAY_HEAD_DEADLINE_MS + uploadDeadlineMs(bodyBytes)
  return RELAY_HEAD_DEADLINE_MS
}
/** Text control frames are small JSON envelopes, never streamed payloads. */
export const RELAY_CONTROL_FRAME_BOUND = 64 * 1024
/** Pairing attempts one phone address may make per minute. */
export const RELAY_PAIRS_PER_MINUTE = 10
/** Where a launcher asks "whose code is this?" — the one relay route a
 *  phone reaches from another origin, so it answers CORS. */
export const RELAY_LOOKUP_PATH = "/pair-lookup"
/** Code lookups one address may make per ten minutes — a code is one-use
 *  and ten-minute, so five honest tries always suffice. */
export const RELAY_LOOKUPS_PER_10_MIN = 5

/** What the relay needs from a home's socket, whichever runtime holds it. */
export type HomeSocket = {
  send(data: string | Uint8Array): unknown
  close(code?: number, reason?: string): void
  /** A protocol-level ping, where the runtime has one (Bun). */
  ping?(): void
}

type Pending = {
  headOut: (status: number, headers: Record<string, string>) => void
  controller: ReadableStreamDefaultController<Uint8Array> | undefined
  headArrived: boolean
  done: boolean
  ticket?: string
}

/** A phone's end of a pipe, whichever runtime holds it. */
export type PipeSocket = {
  send(data: Uint8Array): unknown
  /** Bytes the phone has not read yet, where the runtime knows (Bun). A
   *  phone that stops reading is cut off before the socket's own limit
   *  can drop or mangle frames. */
  getBufferedAmount?(): number
  close(code?: number, reason?: string): void
}

/** One pipe as the relay hears the phone's side of it. */
export type PipeSession = {
  readonly id: number
  /** The endpoint the pipe is on, as the relay keys it — what a runtime
   *  remembers across a nap to find the same endpoint again. */
  readonly key: string
  readonly hostId: string
  /** Bytes from the phone: down the home's socket, unread. */
  frame(bytes: Uint8Array): void
  closed(): void
}

export type Home = {
  readonly key: string
  readonly identity:
    | { readonly kind: "home"; readonly hostId: string }
    | {
        readonly kind: "machine"
        readonly installationId: string
        readonly machineRouteId: string
      }
  readonly id: string
  readonly generation: number
  readonly secretDigest: string
  readonly socket: HomeSocket
  readonly pending: Map<number, Pending>
  /** The phones piped to this home, by the id the relay gave each. */
  readonly pipes: Map<number, PipeSocket>
  nextRequest: number
  lastHeard: number
  /** The home's live pairing code, as the digest it told — never the code. */
  codeDigest?: string
  codeExpiresAt?: number
}

export type Route =
  | {
      readonly kind: "home"
      readonly key: string
      readonly hostId: string
      readonly path: string
      readonly base: string
    }
  | {
      readonly kind: "machine"
      readonly key: string
      readonly installationId: string
      readonly machineRouteId: string
      readonly path: string
      readonly base: string
    }

/** One home's socket as the relay hears it: frames in, the home out. */
export type HomeSession = {
  /** The route endpoint behind this socket once its first frame authenticated it. */
  readonly home: Home | undefined
  readonly authenticated: boolean
  /** Atomically make an unauthenticated session terminal before its runtime
   *  closes the underlying socket. */
  expireAuthentication(): void
  control(text: string): Promise<void>
  chunk(frame: Uint8Array): void
  heard(): void
  closed(): void
}

export type RelayCoreOptions = {
  /** The relay as phones reach it (`https://tend-relay.fly.dev`). Derived
   *  from the request when absent — fine behind one hostname. */
  publicUrl?: string
  /** Subdomain mode: phones reach `https://<hostId>.<domain>`. */
  domain?: string
  /** Home ids this relay accepts. Empty or absent accepts any home. */
  allowedHomes?: readonly string[]
  /** Explicit atomic ownership authority. Absent preserves the current
   *  live-socket-only relay until durable, bounded admission ships. */
  homeFences?: HomeFenceStore
  /** Pre-enrolled machine ownership. Unlike legacy home auth, this authority
   *  never creates a missing route during socket authentication. */
  machineFences?: MachineFenceAuthority
  /** The least additional authority needed by confirmed activation. Socket
   *  authentication receives only `machineFences`, never this enrollment port. */
  machineEnrollment?: Pick<MachineFenceRegistry, "enroll">
  /** Runtime-owned attempt authority. Workers persist it across hibernation;
   *  the Bun process uses the default in-memory window. */
  machineEnrollmentRateLimit?: AsyncRateWindow
  now?: () => number
  /** The clock the head deadline and the authentication grace run on; the
   *  runtime's own by default. */
  timers?: Timers
  /** Internal/runtime override; production keeps RELAY_AUTH_GRACE_MS. */
  authGraceMs?: number
  report?: (message: string) => void
  /** Told once a socket's first frame named a home — the Durable Object
   *  remembers it on the socket so a nap forgets nothing. */
  onHome?: (home: Home) => void
  /** Machine equivalent of onHome, kept separate so legacy attachments and
   *  installation-scoped machine attachments cannot be confused. */
  onMachine?: (machine: Home) => void
  /** Told when a home's live-code digest changed — remembered the same way. */
  onCode?: (home: Home) => void
  /** How a phone's stream ends when the home leaves or aborts mid-answer:
   *  `error` (Bun — the phone's read rejects) or `close` (the Worker — an
   *  errored stream inside a Durable Object is an uncaught error that
   *  resets the object; a clean end says the same thing to a phone, whose
   *  client reopens on any end). */
  streamEnding?: "error" | "close"
}

export type RelayCore = {
  routeOf(request: Request): Route | undefined
  /** Whether a route is a phone asking for a pipe rather than a page. */
  isPipeRoute(route: Route): boolean
  /** A phone's socket just opened on a home's pipe door: the home hears
   *  `pipe-open`, and from then on the two exchange frames through the
   *  relay unread. Refused — with the close code to say so — when the
   *  home is away or full. */
  pipeOpened(socket: PipeSocket, route: Route): PipeSession | { refused: number; reason: string }
  /** A phone's socket the runtime kept across a nap, already piped;
   *  undefined when its home did not survive the nap. */
  adoptPipe(socket: PipeSocket, known: { key: string; id: number }): PipeSession | undefined
  /** A phone's request, carried down the home's socket and answered as a
   *  streamed Response. `ticket` names the answer for `hangUp` where the
   *  runtime cannot cancel the stream itself. */
  carry(request: Request, route: Route, address: string, ticket?: string): Promise<Response>
  /** The phone behind `ticket` went away: the home stops answering. */
  hangUp(ticket: string): void
  /** A launcher's "whose code is this?" — `{home}` or a refusal; the one
   *  route answered with CORS (the launcher is another origin). */
  lookup(request: Request, address: string): Promise<Response>
  /** Enroll one machine through the exact currently connected legacy home. */
  enrollMachine(request: Request, address: string): Promise<Response>
  /** A socket that just opened on the hosts door. */
  homeOpened(socket: HomeSocket, request?: Request): HomeSession
  /** A socket the runtime kept across a nap, already authenticated. */
  adoptHome(
    socket: HomeSocket,
    home: {
      id: string
      generation?: number
      secretDigest: string
      codeDigest?: string
      codeExpiresAt?: number
    },
    replaceExisting?: boolean,
  ): HomeSession
  /** A hibernating machine socket already revalidated against its exact
   *  durable tuple fence. */
  adoptMachine(
    socket: HomeSocket,
    machine: {
      installationId: string
      machineRouteId: string
      generation: number
      secretDigest: string
    },
    replaceExisting?: boolean,
  ): HomeSession
  connectedHomes(): readonly string[]
  /** Drop homes that fell silent; ping the rest. */
  sweep(): void
  stop(): void
}

const HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
  "x-forwarded-proto",
  "x-forwarded-host",
  "x-forwarded-for",
  "x-tend-base",
])

const jsonError = (status: number, code: string, message: string): Response =>
  Response.json({ error: { code, message } }, { status, headers: { "cache-control": "no-store" } })

const OFFLINE_DOCUMENT_CSP =
  "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; style-src 'unsafe-inline'"

const offlineDocument = (method: string): Response => {
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="refresh" content="5">
  <title>Tend is reconnecting</title>
  <style>
    :root { color-scheme: light dark; font-family: system-ui, sans-serif; }
    body { min-height: 100vh; margin: 0; display: grid; place-items: center; }
    main { max-width: 24rem; padding: 2rem; text-align: center; }
  </style>
</head>
<body>
  <main>
    <h1>Tend is reconnecting</h1>
    <p>The computer hosting this Tend is not connected yet. This page will try again.</p>
  </main>
</body>
</html>
`
  return new Response(method === "HEAD" ? null : html, {
    status: 503,
    headers: {
      "cache-control": "no-store",
      "content-security-policy": OFFLINE_DOCUMENT_CSP,
      "content-type": "text/html; charset=utf-8",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
    },
  })
}

export const createRelayCore = (options: RelayCoreOptions = {}): RelayCore => {
  const now = options.now ?? Date.now
  const timers = options.timers ?? realTimers
  const authGraceMs =
    options.authGraceMs !== undefined && Number.isFinite(options.authGraceMs) && options.authGraceMs >= 0
      ? options.authGraceMs
      : RELAY_AUTH_GRACE_MS
  const report = options.report ?? ((message) => console.error(message))
  const allowedHomes = new Set(options.allowedHomes ?? [])
  const homeFences = options.homeFences
  const machineFences = options.machineFences
  const machineEnrollment = options.machineEnrollment
  const endpoints = new Map<string, Home>()
  const transitionEpochs = new Map<string, number>()
  const transitioningHomes = new Set<string>()
  const machineTransitionEpochs = new Map<string, number>()
  const transitioningMachines = new Set<string>()
  const pairAttempts = createRateWindow({
    limit: RELAY_PAIRS_PER_MINUTE,
    windowMs: 60_000,
    now,
  })
  const enrollmentAttempts = options.machineEnrollmentRateLimit ??
    createRateWindow({
      limit: RELAY_MACHINE_ENROLLMENTS_PER_MINUTE,
      windowMs: 60_000,
      now,
    })
  const tickets = new Map<string, () => void>()
  const endStream = (controller: ReadableStreamDefaultController<Uint8Array> | undefined, reason: string) => {
    try {
      if (options.streamEnding === "close") controller?.close()
      else controller?.error(new Error(reason))
    } catch {
      /* already closed */
    }
  }

  const publicOrigin = (request: Request | undefined): string => {
    if (options.publicUrl !== undefined) return options.publicUrl.replace(/\/$/, "")
    if (request === undefined) return ""
    const url = new URL(request.url)
    const proto = request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "")
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? url.host
    return `${proto}://${host}`
  }

  const routeOf = (request: Request): Route | undefined => {
    const url = new URL(request.url)
    const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? url.host).toLowerCase()
    if (options.domain !== undefined && host.endsWith(`.${options.domain.toLowerCase()}`)) {
      const label = host.slice(0, host.length - options.domain.length - 1)
      if (HOME_ID_PATTERN.test(label)) {
        return {
          kind: "home",
          key: `home:${label}`,
          hostId: label,
          path: url.pathname,
          base: "",
        }
      }
    }
    if (url.pathname.startsWith(RELAY_PATH_PREFIX)) {
      const rest = url.pathname.slice(RELAY_PATH_PREFIX.length)
      const slash = rest.indexOf("/")
      const hostId = slash === -1 ? rest : rest.slice(0, slash)
      if (!HOME_ID_PATTERN.test(hostId)) return undefined
      const base = `${RELAY_PATH_PREFIX}${hostId}`
      return {
        kind: "home",
        key: `home:${hostId}`,
        hostId,
        path: slash === -1 ? "/" : rest.slice(slash),
        base,
      }
    }
    if (url.pathname.startsWith(RELAY_MACHINE_PATH_PREFIX)) {
      const match = url.pathname.match(
        /^\/i\/([a-z2-7]{26})\/m\/([a-z2-7]{26})(?:\/|$)/,
      )
      if (match === null) return undefined
      const [, installationId, machineRouteId] = match
      if (installationId === undefined || machineRouteId === undefined) {
        return undefined
      }
      const base = `${RELAY_MACHINE_PATH_PREFIX}${installationId}/m/${machineRouteId}`
      return {
        kind: "machine",
        key: machineFenceKey({ installationId, machineRouteId }),
        installationId,
        machineRouteId,
        path: url.pathname.length === base.length
          ? "/"
          : url.pathname.slice(base.length),
        base,
      }
    }
    return undefined
  }

  /** This answer is over: it leaves the home, its ticket is forgotten, and
   *  a phone still waiting for the head hears 502. Undefined when the
   *  answer was already over — every ending lands exactly once; the caller
   *  says what becomes of the stream. */
  const finishPending = (home: Home, id: number): Pending | undefined => {
    const pending = home.pending.get(id)
    if (pending === undefined) return undefined
    home.pending.delete(id)
    if (pending.ticket !== undefined) tickets.delete(pending.ticket)
    if (pending.done) return undefined
    pending.done = true
    if (!pending.headArrived) pending.headOut(502, {})
    return pending
  }

  const failPending = (home: Home, reason: string) => {
    for (const [id] of home.pending) {
      const pending = finishPending(home, id)
      if (pending !== undefined) endStream(pending.controller, reason)
    }
    home.pending.clear()
  }

  const dropHome = (home: Home, reason: string) => {
    if (endpoints.get(home.key) === home) endpoints.delete(home.key)
    failPending(home, reason)
    for (const [, phone] of home.pipes) {
      try {
        phone.close(RELAY_PIPE_HOME_AWAY, "home-away")
      } catch {
        /* already gone */
      }
    }
    home.pipes.clear()
  }

  const isPipeRoute = (route: Route): boolean => route.path === RELAY_PIPE_PATH

  const pipeSession = (home: Home, id: number, socket: PipeSocket): PipeSession => ({
    id,
    key: home.key,
    hostId: home.id,
    frame: (bytes) => {
      if (home.pipes.get(id) !== socket) return
      try {
        home.socket.send(encodeChunk(id, bytes))
      } catch {
        /* the home's socket is closing; its close drops the pipe */
      }
    },
    closed: () => {
      if (home.pipes.get(id) !== socket) return
      home.pipes.delete(id)
      try {
        home.socket.send(JSON.stringify({ t: "pipe-close", id } satisfies RelayControl))
      } catch {
        /* closing */
      }
    },
  })

  const pipeOpened: RelayCore["pipeOpened"] = (socket, route) => {
    const home = endpoints.get(route.key)
    if (home === undefined) return { refused: RELAY_PIPE_HOME_AWAY, reason: "home-away" }
    if (home.pipes.size >= RELAY_PIPES_PER_HOME) {
      return { refused: RELAY_PIPE_TOO_MANY, reason: "too many pipes" }
    }
    const id = home.nextRequest++
    home.pipes.set(id, socket)
    home.socket.send(JSON.stringify({ t: "pipe-open", id } satisfies RelayControl))
    return pipeSession(home, id, socket)
  }

  const adoptPipe: RelayCore["adoptPipe"] = (socket, known) => {
    const home = endpoints.get(known.key)
    if (home === undefined) return undefined
    home.pipes.set(known.id, socket)
    return pipeSession(home, known.id, socket)
  }

  const lookupAttempts = createRateWindow({
    limit: RELAY_LOOKUPS_PER_10_MIN,
    windowMs: 600_000,
    now,
  })

  /** The launcher lives on another origin (the shell's own page); the one
   *  lookup route says so out loud. Nothing rides it but a code. */
  const corsHeaders = {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "cache-control": "no-store",
  }

  const lookup = async (request: Request, address: string): Promise<Response> => {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders })
    if (request.method !== "POST") return new Response(null, { status: 405, headers: corsHeaders })
    let body: unknown
    try {
      body = await request.json()
    } catch {
      body = undefined
    }
    const typed = (body as { code?: unknown } | undefined)?.code
    const normalized = typeof typed === "string" ? typed.toUpperCase().replace(/[^A-Z0-9]/g, "") : ""
    if (normalized.length !== 8) {
      return Response.json(
        { error: { code: "code-unknown", message: "That is not a Tend code." } },
        { status: 404, headers: corsHeaders },
      )
    }
    if (lookupAttempts.consume(address)) {
      return Response.json(
        { error: { code: "pair-burnt", message: "Too many code lookups from this address." } },
        { status: 429, headers: corsHeaders },
      )
    }
    const digest = await sha256Hex(normalized)
    const at = now()
    for (const home of endpoints.values()) {
      if (
        home.identity.kind === "home" &&
        home.codeDigest === digest &&
        (home.codeExpiresAt === undefined || home.codeExpiresAt > at)
      ) {
        return Response.json({ home: home.id }, { headers: corsHeaders })
      }
    }
    return Response.json(
      { error: { code: "code-unknown", message: "No Tend is showing that code." } },
      { status: 404, headers: corsHeaders },
    )
  }

  const enrollmentHeaders = { "cache-control": "no-store" }
  const enrollmentError = (
    status: number,
    code: string,
    message: string,
  ): Response =>
    Response.json(
      { error: { code, message } },
      { status, headers: enrollmentHeaders },
    )

  const enrollMachine = async (
    request: Request,
    address: string,
  ): Promise<Response> => {
    if (request.headers.has("origin")) {
      return enrollmentError(
        403,
        "origin-refused",
        "A browser cannot enroll a Tend machine.",
      )
    }
    if (request.method !== "POST") {
      const response = enrollmentError(
        405,
        "method-refused",
        "Machine enrollment uses POST.",
      )
      response.headers.set("allow", "POST")
      return response
    }
    let enrollmentBurnt: boolean
    try {
      enrollmentBurnt = await enrollmentAttempts.consume(address)
    } catch {
      return enrollmentError(
        503,
        "enrollment-unavailable",
        "Machine enrollment is unavailable.",
      )
    }
    if (enrollmentBurnt) {
      return enrollmentError(
        429,
        "enrollment-burnt",
        "Too many machine enrollment attempts from this address.",
      )
    }
    if (machineEnrollment === undefined) {
      return enrollmentError(
        503,
        "enrollment-unavailable",
        "Machine enrollment is unavailable.",
      )
    }
    if (
      (request.headers.get("content-type") ?? "")
        .split(";", 1)[0]
        ?.trim()
        .toLowerCase() !== "application/json"
    ) {
      return enrollmentError(
        415,
        "content-type-refused",
        "Machine enrollment speaks JSON.",
      )
    }
    const declaredLength = Number(request.headers.get("content-length") ?? "0")
    if (
      !Number.isFinite(declaredLength) ||
      declaredLength < 0 ||
      declaredLength > RELAY_MACHINE_ENROLL_BODY_BOUND
    ) {
      return enrollmentError(
        413,
        "too-large",
        "The machine enrollment is too large.",
      )
    }
    const body = await readBoundedBody(request, RELAY_MACHINE_ENROLL_BODY_BOUND)
    if (body.kind === "too-large") {
      return enrollmentError(
        413,
        "too-large",
        "The machine enrollment is too large.",
      )
    }
    if (body.kind === "unreadable") {
      return enrollmentError(400, "malformed-enrollment", "Invalid machine enrollment.")
    }
    const bytes = body.bytes
    let decoded: unknown
    try {
      decoded = JSON.parse(new TextDecoder().decode(bytes))
    } catch {
      return enrollmentError(400, "malformed-enrollment", "Invalid machine enrollment.")
    }
    if (typeof decoded !== "object" || decoded === null || Array.isArray(decoded)) {
      return enrollmentError(400, "malformed-enrollment", "Invalid machine enrollment.")
    }
    const value = decoded as Record<string, unknown>
    const keys = [
      "installationId",
      "machineRouteId",
      "generation",
      "secretDigest",
    ] as const
    if (
      Object.keys(value).length !== keys.length ||
      keys.some((key) => !Object.hasOwn(value, key)) ||
      typeof value.installationId !== "string" ||
      !HOME_ID_PATTERN.test(value.installationId) ||
      typeof value.machineRouteId !== "string" ||
      !HOME_ID_PATTERN.test(value.machineRouteId) ||
      value.generation !== 0 ||
      typeof value.secretDigest !== "string" ||
      !/^[0-9a-f]{64}$/.test(value.secretDigest)
    ) {
      return enrollmentError(400, "malformed-enrollment", "Invalid machine enrollment.")
    }
    const authorization = /^Tend-Home (\S{16,4096})$/.exec(
      request.headers.get("authorization") ?? "",
    )
    const homeGenerationText = request.headers.get("x-tend-home-generation") ?? ""
    const homeGeneration = Number(homeGenerationText)
    if (
      authorization === null ||
      !Number.isSafeInteger(homeGeneration) ||
      homeGeneration < 0 ||
      String(homeGeneration) !== homeGenerationText
    ) {
      return enrollmentError(401, "home-refused", "The installation home refused enrollment.")
    }
    const home = endpoints.get(`home:${value.installationId}`)
    const homeEpoch = transitionEpochs.get(value.installationId) ?? 0
    if (
      home === undefined ||
      home.identity.kind !== "home" ||
      home.generation !== homeGeneration ||
      transitioningHomes.has(value.installationId)
    ) {
      return enrollmentError(401, "home-refused", "The installation home refused enrollment.")
    }
    let homeSecretDigest: string
    try {
      homeSecretDigest = await sha256Hex(authorization[1]!)
    } catch {
      return enrollmentError(
        503,
        "enrollment-unavailable",
        "Machine enrollment is unavailable.",
      )
    }
    if (
      endpoints.get(home.key) !== home ||
      home.secretDigest !== homeSecretDigest ||
      transitioningHomes.has(value.installationId) ||
      (transitionEpochs.get(value.installationId) ?? 0) !== homeEpoch
    ) {
      return enrollmentError(401, "home-refused", "The installation home refused enrollment.")
    }
    const candidate: MachineFence = {
      installationId: value.installationId,
      machineRouteId: value.machineRouteId,
      generation: 0,
      secretDigest: value.secretDigest,
    }
    let enrolled: MachineFenceAuthentication
    try {
      enrolled = await machineEnrollment.enroll(candidate)
    } catch {
      return enrollmentError(
        503,
        "enrollment-unavailable",
        "Machine enrollment is unavailable.",
      )
    }
    if (enrolled.kind === "refused") {
      return enrollmentError(
        409,
        "machine-conflict",
        "Another credential owns that machine route.",
      )
    }
    if (
      machineFenceKey(enrolled.fence) !== machineFenceKey(candidate) ||
      enrolled.fence.generation !== candidate.generation ||
      enrolled.fence.secretDigest !== candidate.secretDigest
    ) {
      return enrollmentError(
        503,
        "enrollment-unavailable",
        "Machine enrollment is unavailable.",
      )
    }
    return Response.json(
      {
        installationId: enrolled.fence.installationId,
        machineRouteId: enrolled.fence.machineRouteId,
        generation: enrolled.fence.generation,
      },
      { headers: enrollmentHeaders },
    )
  }

  const carry = async (request: Request, route: Route, address: string, ticket?: string): Promise<Response> => {
    if (
      route.kind === "machine" &&
      route.path === "/v1/pair"
    ) {
      return new Response(null, { status: 404 })
    }
    const home = endpoints.get(route.key)
    if (home === undefined) {
      if (
        route.path === "/" &&
        (request.method === "GET" || request.method === "HEAD") &&
        (request.headers.get("accept") ?? "").includes("text/html")
      ) {
        return offlineDocument(request.method)
      }
      return jsonError(502, "home-away", "Tend at home is not connected.")
    }
    const url = new URL(request.url)
    if (route.path.startsWith("/v1/")) {
      if (route.base !== "") {
        /* In path mode every home shares the relay's origin; a page of one
           home must prove it is driving that same home's daemon. */
        const fetchMetadataProvesOrigin = request.headers.get("sec-fetch-site") === "same-origin"
        let refererProvesOrigin = false
        const referer = request.headers.get("referer")
        if (referer !== null) {
          try {
            refererProvesOrigin = new URL(referer).pathname.startsWith(`${route.base}/`)
          } catch {
            refererProvesOrigin = false
          }
        }
        if (!fetchMetadataProvesOrigin && !refererProvesOrigin) {
          return jsonError(403, "origin-refused", "That page is not this Tend's.")
        }
      }
      if (route.path === "/v1/pair" && pairAttempts.consume(address)) {
        return jsonError(429, "pair-burnt", "Too many pairing attempts from this address.")
      }
    }
    const bound = requestBodyBound(request.method, route.path)
    const length = Number(request.headers.get("content-length") ?? "0")
    if (length > bound) {
      return jsonError(413, "too-large", "The request is larger than the relay carries.")
    }
    let body: Uint8Array | undefined
    if (request.method !== "GET" && request.method !== "HEAD") {
      const read = await readBoundedBody(request, bound)
      if (read.kind === "too-large") {
        return jsonError(413, "too-large", "The request is larger than the relay carries.")
      }
      if (read.kind === "unreadable") return jsonError(400, "unreadable", "The request body could not be read.")
      body = read.bytes
    }
    const headers: Record<string, string> = {}
    request.headers.forEach((value, key) => {
      if (!HOP_HEADERS.has(key.toLowerCase())) headers[key.toLowerCase()] = value
    })
    const origin = publicOrigin(request)
    headers["x-forwarded-proto"] = origin.startsWith("https") ? "https" : "http"
    headers["x-forwarded-host"] = new URL(origin).host
    headers["x-forwarded-for"] = address
    headers["x-tend-base"] = route.base

    if (endpoints.get(route.key) !== home) {
      return jsonError(502, "home-away", "Tend at home reconnected mid-request.")
    }
    const id = home.nextRequest++
    let resolveHead!: (value: { status: number; headers: Record<string, string> }) => void
    const head = new Promise<{ status: number; headers: Record<string, string> }>((resolve) => {
      resolveHead = resolve
    })
    const pending: Pending = {
      headOut: (status, responseHeaders) => resolveHead({ status, headers: responseHeaders }),
      controller: undefined,
      headArrived: false,
      done: false,
      ...(ticket === undefined ? {} : { ticket }),
    }
    home.pending.set(id, pending)
    const hangUp = () => {
      /* The phone hung up: the home stops answering this one. */
      if (ticket !== undefined) tickets.delete(ticket)
      if (finishPending(home, id) === undefined) return
      home.socket.send(JSON.stringify({ t: "abort", id } satisfies RelayControl))
      endStream(pending.controller, "the phone hung up")
    }
    if (ticket !== undefined) tickets.set(ticket, hangUp)
    const stream = new ReadableStream<Uint8Array>(
      {
        start(controller) {
          pending.controller = controller
        },
        cancel() {
          hangUp()
        },
      },
      new ByteLengthQueuingStrategy({ highWaterMark: RELAY_ANSWER_BUFFER_BOUND }),
    )
    const frame: RelayControl = {
      t: "req",
      id,
      method: request.method,
      path: `${route.path}${url.search}`,
      headers,
      ...(body === undefined ? {} : { body: encodeBase64(body) }),
    }
    home.socket.send(JSON.stringify(frame))
    request.signal.addEventListener("abort", () => {
      void stream.cancel().catch(() => {})
    })
    /* The home has a deadline for its head: past it the phone hears 504 and
       the home is told to stop, so a wedged home never parks a phone. */
    let timedOut = false
    const answered = await withDeadline<{ status: number; headers: Record<string, string> }>(head, {
      ms: relayHeadDeadlineMs(request.method, route.path, body?.byteLength ?? 0),
      timers,
      expired: () => {
        if (pending.headArrived || pending.done) return head
        timedOut = true
        hangUp()
        return { status: 504, headers: {} }
      },
    })
    if (timedOut) {
      return jsonError(504, "home-timeout", "Tend at home did not answer in time.")
    }
    if (answered.status === 502 && !pending.headArrived) {
      return jsonError(502, "home-away", "Tend at home went away mid-answer.")
    }
    const responseHeaders = new Headers()
    for (const [key, value] of Object.entries(answered.headers)) {
      const lower = key.toLowerCase()
      if (
        lower === "content-length" ||
        (route.base !== "" && (
          lower === "service-worker-allowed" ||
          lower === "clear-site-data"
        ))
      ) continue
      responseHeaders.append(key, value)
    }
    responseHeaders.set("cache-control", responseHeaders.get("cache-control") ?? "no-store")
    // These responses have no body by HTTP contract. In particular, workerd
    // rejects a stream-backed 204 heartbeat. Retire the upstream flight now:
    // no browser will consume this stream or propagate its cancellation.
    if (request.method === "HEAD" || [204, 205, 304].includes(answered.status)) {
      await stream.cancel()
      return new Response(null, { status: answered.status, headers: responseHeaders })
    }
    return new Response(stream, { status: answered.status, headers: responseHeaders })
  }

  const greeting = (home: Home, request: Request | undefined): RelayControl => {
    if (home.identity.kind === "machine") {
      const base = `${RELAY_MACHINE_PATH_PREFIX}${home.identity.installationId}/m/${home.identity.machineRouteId}`
      return { t: "hello", origin: `${publicOrigin(request)}${base}`, base }
    }
    const origin =
      options.domain === undefined
        ? `${publicOrigin(request)}${RELAY_PATH_PREFIX}${home.id}`
        : `${request === undefined ? "https" : publicOrigin(request).split("://")[0]}://${home.id}.${options.domain}`
    const base = options.domain === undefined ? `${RELAY_PATH_PREFIX}${home.id}` : ""
    return { t: "hello", origin, base }
  }

  const register = (
    socket: HomeSocket,
    identity: Home["identity"],
    generation: number,
    secretDigest: string,
  ): Home => {
    const key = identity.kind === "home"
      ? `home:${identity.hostId}`
      : machineFenceKey(identity)
    const id = identity.kind === "home"
      ? identity.hostId
      : identity.machineRouteId
    const home: Home = {
      key,
      identity,
      id,
      generation,
      secretDigest,
      socket,
      pending: new Map(),
      pipes: new Map(),
      nextRequest: 1,
      lastHeard: now(),
    }
    endpoints.set(key, home)
    return home
  }

  const session = (socket: HomeSocket, request: Request | undefined, adopted?: Home): HomeSession => {
    let home: Home | undefined = adopted
    let ended = false
    /* Frames are heard in order even though a digest is asynchronous. */
    let queue: Promise<void> = Promise.resolve()
    /* A socket that never authenticates is closed at the grace, whichever
       runtime opened it; an adopted socket already did. */
    let authGrace: unknown = adopted === undefined
      ? timers.setTimeout(() => { authGrace = undefined; expireAuthentication() }, authGraceMs)
      : undefined
    const clearAuthGrace = () => {
      if (authGrace === undefined) return
      timers.clearTimeout(authGrace)
      authGrace = undefined
    }
    const expireAuthentication = () => {
      if (ended || home !== undefined) return
      ended = true
      try {
        socket.close(4401, "auth first")
      } catch {
        /* already gone */
      }
    }

    const terminate = (control: RelayControl, code: number, reason: string) => {
      if (ended) return
      ended = true
      try {
        socket.send(JSON.stringify(control))
      } catch {
        /* the durable result, not delivery of its receipt, is authoritative */
      }
      try {
        socket.close(code, reason)
      } catch {
        /* already gone */
      }
    }

    const refuse = (reason: string, code: number) => {
      terminate({ t: "refused", reason }, code, reason)
    }

    const removeHome = (reason: string) => {
      if (home === undefined) return
      dropHome(home, reason)
      home = undefined
    }

    const authenticationUnavailable = () => {
      try {
        report("[tend relay] home authentication authority unavailable")
      } catch {
        /* reporting cannot turn a refusal into a live socket */
      }
      refuse("home authentication unavailable", 1011)
    }

    const machineAuthenticationUnavailable = () => {
      try {
        report("[tend relay] machine authentication authority unavailable")
      } catch {
        /* reporting cannot turn a refusal into a live socket */
      }
      refuse("machine authentication unavailable", 1011)
    }

    const authenticate = async (control: RelayControl & { t: "auth" }) => {
      const generation = control.generation === undefined ? 0 : control.generation
      const authenticationEpoch = transitionEpochs.get(control.hostId) ?? 0
      if (
        !HOME_ID_PATTERN.test(control.hostId) ||
        typeof control.secret !== "string" ||
        control.secret.length < 16 ||
        control.secret.length > 4096 ||
        !Number.isSafeInteger(generation) ||
        generation < 0
      ) {
        refuse("malformed home", 4400)
        return
      }
      if (allowedHomes.size > 0 && !allowedHomes.has(control.hostId)) {
        refuse("home not allowed", 4403)
        return
      }
      if (homeFences === undefined && generation !== 0) {
        refuse("another home holds that id", 4403)
        return
      }
      if (transitioningHomes.has(control.hostId)) {
        refuse("home ownership is changing", 4403)
        return
      }
      let secretDigest: string
      try {
        secretDigest = await sha256Hex(control.secret)
      } catch {
        authenticationUnavailable()
        return
      }
      if (ended) return
      if (
        transitioningHomes.has(control.hostId) ||
        (transitionEpochs.get(control.hostId) ?? 0) !== authenticationEpoch
      ) {
        refuse("home ownership changed", 4403)
        return
      }
      const endpointKey = `home:${control.hostId}`
      let standing = endpoints.get(endpointKey)
      if (
        standing !== undefined &&
        (standing.generation !== generation || standing.secretDigest !== secretDigest)
      ) {
        refuse("another home holds that id", 4403)
        return
      }
      let authenticatedFence: HomeFence = { homeId: control.hostId, generation, secretDigest }
      if (homeFences !== undefined) {
        let authenticated: HomeFenceAuthentication
        try {
          authenticated = await homeFences.authenticateOrRegister({
            homeId: control.hostId,
            generation,
            secretDigest,
          })
        } catch {
          authenticationUnavailable()
          return
        }
        if (ended) return
        if (
          transitioningHomes.has(control.hostId) ||
          (transitionEpochs.get(control.hostId) ?? 0) !== authenticationEpoch
        ) {
          refuse("home ownership changed", 4403)
          return
        }
        if (authenticated.kind === "refused") {
          refuse("another home holds that id", 4403)
          return
        }
        if (
          authenticated.fence.homeId !== control.hostId ||
          authenticated.fence.generation !== generation ||
          authenticated.fence.secretDigest !== secretDigest
        ) {
          authenticationUnavailable()
          return
        }
        authenticatedFence = authenticated.fence
      }
      if (ended) return
      standing = endpoints.get(endpointKey)
      if (
        standing !== undefined &&
        (standing.generation !== generation || standing.secretDigest !== secretDigest)
      ) {
        refuse("another home holds that id", 4403)
        return
      }
      if (standing !== undefined) {
        /* The same home, dialing again: the older socket is the stale one. */
        dropHome(standing, "the home reconnected")
        standing.socket.close(4000, "replaced")
      }
      clearAuthGrace()
      home = register(
        socket,
        { kind: "home", hostId: authenticatedFence.homeId },
        authenticatedFence.generation,
        authenticatedFence.secretDigest,
      )
      try {
        options.onHome?.(home)
      } catch {
        removeHome("home attachment unavailable")
        authenticationUnavailable()
        return
      }
      socket.send(JSON.stringify(greeting(home, request)))
    }

    const authenticateMachine = async (
      control: RelayControl & { t: "machine-auth" },
    ) => {
      if (
        !HOME_ID_PATTERN.test(control.installationId) ||
        !HOME_ID_PATTERN.test(control.machineRouteId) ||
        typeof control.secret !== "string" ||
        control.secret.length < 16 ||
        control.secret.length > 4096 ||
        !Number.isSafeInteger(control.generation) ||
        control.generation < 0
      ) {
        refuse("malformed machine", 4400)
        return
      }
      if (machineFences === undefined) {
        refuse("another machine holds that route", 4403)
        return
      }
      const endpointKey = machineFenceKey(control)
      const authenticationEpoch = machineTransitionEpochs.get(endpointKey) ?? 0
      if (transitioningMachines.has(endpointKey)) {
        refuse("machine ownership is changing", 4403)
        return
      }
      let secretDigest: string
      try {
        secretDigest = await sha256Hex(control.secret)
      } catch {
        machineAuthenticationUnavailable()
        return
      }
      if (ended) return
      if (
        transitioningMachines.has(endpointKey) ||
        (machineTransitionEpochs.get(endpointKey) ?? 0) !== authenticationEpoch
      ) {
        refuse("machine ownership changed", 4403)
        return
      }
      const candidate: MachineFence = {
        installationId: control.installationId,
        machineRouteId: control.machineRouteId,
        generation: control.generation,
        secretDigest,
      }
      let standing = endpoints.get(endpointKey)
      if (
        standing !== undefined &&
        (standing.generation !== candidate.generation ||
          standing.secretDigest !== candidate.secretDigest)
      ) {
        refuse("another machine holds that route", 4403)
        return
      }
      let authenticated: MachineFenceAuthentication
      try {
        authenticated = await machineFences.authenticateExisting(candidate)
      } catch {
        machineAuthenticationUnavailable()
        return
      }
      if (ended) return
      if (
        transitioningMachines.has(endpointKey) ||
        (machineTransitionEpochs.get(endpointKey) ?? 0) !== authenticationEpoch
      ) {
        refuse("machine ownership changed", 4403)
        return
      }
      if (authenticated.kind === "refused") {
        refuse("another machine holds that route", 4403)
        return
      }
      if (
        authenticated.fence.installationId !== candidate.installationId ||
        authenticated.fence.machineRouteId !== candidate.machineRouteId ||
        authenticated.fence.generation !== candidate.generation ||
        authenticated.fence.secretDigest !== candidate.secretDigest
      ) {
        machineAuthenticationUnavailable()
        return
      }
      standing = endpoints.get(endpointKey)
      if (
        transitioningMachines.has(endpointKey) ||
        (machineTransitionEpochs.get(endpointKey) ?? 0) !== authenticationEpoch
      ) {
        refuse("machine ownership changed", 4403)
        return
      }
      if (
        standing !== undefined &&
        (standing.generation !== candidate.generation ||
          standing.secretDigest !== candidate.secretDigest)
      ) {
        refuse("another machine holds that route", 4403)
        return
      }
      if (standing !== undefined) {
        dropHome(standing, "the machine reconnected")
        standing.socket.close(4000, "replaced")
      }
      clearAuthGrace()
      home = register(
        socket,
        {
          kind: "machine",
          installationId: authenticated.fence.installationId,
          machineRouteId: authenticated.fence.machineRouteId,
        },
        authenticated.fence.generation,
        authenticated.fence.secretDigest,
      )
      try {
        options.onMachine?.(home)
      } catch {
        removeHome("machine attachment unavailable")
        machineAuthenticationUnavailable()
        return
      }
      socket.send(JSON.stringify(greeting(home, request)))
    }

    const rotateMachine = async (control: RelayControl & { t: "rotate" }) => {
      const current = home
      if (current === undefined) return
      if (
        current.identity.kind !== "machine" ||
        endpoints.get(current.key) !== current ||
        machineFences === undefined ||
        typeof control.secret !== "string" ||
        control.secret.length < 16 ||
        control.secret.length > 4096 ||
        !Number.isSafeInteger(control.generation) ||
        current.generation >= Number.MAX_SAFE_INTEGER ||
        control.generation !== current.generation + 1 ||
        transitioningMachines.has(current.key)
      ) {
        removeHome("machine rotation refused")
        refuse("machine rotation refused", 4403)
        return
      }

      transitioningMachines.add(current.key)
      machineTransitionEpochs.set(
        current.key,
        (machineTransitionEpochs.get(current.key) ?? 0) + 1,
      )
      removeHome("machine ownership changing")
      try {
        let successorDigest: string
        try {
          successorDigest = await sha256Hex(control.secret)
        } catch {
          machineAuthenticationUnavailable()
          return
        }
        if (successorDigest === current.secretDigest) {
          refuse("machine rotation refused", 4403)
          return
        }
        const predecessor: MachineFence = {
          installationId: current.identity.installationId,
          machineRouteId: current.identity.machineRouteId,
          generation: current.generation,
          secretDigest: current.secretDigest,
        }
        const successor: MachineFence = {
          ...predecessor,
          generation: control.generation,
          secretDigest: successorDigest,
        }
        let rotated: MachineFenceAuthentication
        try {
          rotated = await machineFences.rotate(predecessor, successor)
        } catch {
          machineAuthenticationUnavailable()
          return
        }
        if (rotated.kind === "refused") {
          refuse("another machine holds that route", 4403)
          return
        }
        if (
          rotated.fence.installationId !== successor.installationId ||
          rotated.fence.machineRouteId !== successor.machineRouteId ||
          rotated.fence.generation !== successor.generation ||
          rotated.fence.secretDigest !== successor.secretDigest
        ) {
          machineAuthenticationUnavailable()
          return
        }
        terminate(
          { t: "rotated", generation: successor.generation },
          4001,
          "rotated",
        )
      } finally {
        transitioningMachines.delete(current.key)
      }
    }

    const malformedHomeFrame = () => {
      removeHome("malformed home frame")
      refuse("malformed home frame", 4400)
    }

    const rotateHome = async (control: RelayControl & { t: "rotate" }) => {
      const current = home
      if (current === undefined) return
      if (
        current.identity.kind !== "home" ||
        endpoints.get(current.key) !== current ||
        homeFences === undefined ||
        typeof control.secret !== "string" ||
        control.secret.length < 16 ||
        control.secret.length > 4096 ||
        !Number.isSafeInteger(control.generation) ||
        current.generation >= Number.MAX_SAFE_INTEGER ||
        control.generation !== current.generation + 1 ||
        transitioningHomes.has(current.id)
      ) {
        removeHome("home rotation refused")
        refuse("home rotation refused", 4403)
        return
      }

      transitioningHomes.add(current.id)
      transitionEpochs.set(current.id, (transitionEpochs.get(current.id) ?? 0) + 1)
      removeHome("home ownership changing")
      try {
        let successorDigest: string
        try {
          successorDigest = await sha256Hex(control.secret)
        } catch {
          removeHome("home rotation authority unavailable")
          authenticationUnavailable()
          return
        }
        if (successorDigest === current.secretDigest) {
          removeHome("home rotation refused")
          refuse("home rotation refused", 4403)
          return
        }
        const successor: HomeFence = {
          homeId: current.id,
          generation: control.generation,
          secretDigest: successorDigest,
        }
        let rotated: HomeFenceAuthentication
        try {
          rotated = await homeFences.rotate({
            homeId: current.id,
            generation: current.generation,
            secretDigest: current.secretDigest,
          }, successor)
        } catch {
          removeHome("home rotation authority unavailable")
          authenticationUnavailable()
          return
        }
        if (rotated.kind === "refused") {
          removeHome("home ownership changed")
          refuse("another home holds that id", 4403)
          return
        }
        if (
          rotated.fence.homeId !== successor.homeId ||
          rotated.fence.generation !== successor.generation ||
          rotated.fence.secretDigest !== successor.secretDigest
        ) {
          removeHome("home rotation authority unavailable")
          authenticationUnavailable()
          return
        }
        removeHome("home ownership rotated")
        terminate({ t: "rotated", generation: successor.generation }, 4001, "rotated")
      } finally {
        transitioningHomes.delete(current.id)
      }
    }

    const hear = (control: RelayControl) => {
      if (home === undefined) return
      home.lastHeard = now()
      switch (control.t) {
        case "ping": {
          if (!Number.isSafeInteger(control.nonce) || control.nonce < 0) {
            malformedHomeFrame()
            return
          }
          try {
            home.socket.send(JSON.stringify({ t: "pong", nonce: control.nonce } satisfies RelayControl))
          } catch {
            /* The socket's close callback owns removal and request cleanup. */
          }
          return
        }
        case "code": {
          if (home.identity.kind === "machine") {
            removeHome("machine pairing authority refused")
            refuse("machine pairing authority refused", 4403)
            return
          }
          if (
            (control.digest !== null && typeof control.digest !== "string") ||
            (control.expiresAt !== undefined && typeof control.expiresAt !== "number")
          ) {
            malformedHomeFrame()
            return
          }
          if (control.digest === null) {
            delete home.codeDigest
            delete home.codeExpiresAt
          } else {
            home.codeDigest = control.digest
            if (control.expiresAt === undefined) delete home.codeExpiresAt
            else home.codeExpiresAt = control.expiresAt
          }
          try {
            options.onCode?.(home)
          } catch {
            removeHome("home attachment unavailable")
            terminate(
              { t: "refused", reason: "home attachment unavailable" },
              1011,
              "home attachment unavailable",
            )
          }
          return
        }
        case "res": {
          if (
            typeof control.id !== "number" ||
            typeof control.status !== "number" ||
            typeof control.headers !== "object" ||
            control.headers === null
          ) {
            malformedHomeFrame()
            return
          }
          const pending = home.pending.get(control.id)
          if (pending === undefined || pending.done) return
          pending.headArrived = true
          pending.headOut(control.status, control.headers)
          return
        }
        case "end": {
          if (typeof control.id !== "number") {
            malformedHomeFrame()
            return
          }
          const pending = finishPending(home, control.id)
          try {
            pending?.controller?.close()
          } catch {
            /* the phone left first */
          }
          return
        }
        case "abort": {
          if (typeof control.id !== "number") {
            malformedHomeFrame()
            return
          }
          const pending = finishPending(home, control.id)
          if (pending !== undefined) endStream(pending.controller, "the home aborted the answer")
          return
        }
        case "pipe-close": {
          if (typeof control.id !== "number") {
            malformedHomeFrame()
            return
          }
          const phone = home.pipes.get(control.id)
          if (phone === undefined) return
          home.pipes.delete(control.id)
          const code =
            typeof control.code === "number" && Number.isInteger(control.code) && control.code >= 1000 && control.code <= 4999
              ? control.code
              : 1000
          const reason =
            typeof control.reason === "string" && control.reason.length <= 123 ? control.reason : "the home closed the pipe"
          try {
            phone.close(code, reason)
          } catch {
            /* already gone */
          }
          return
        }
        default:
          return
      }
    }

    return {
      get home() {
        return home
      },
      get authenticated() {
        return !ended && home !== undefined
      },
      expireAuthentication,
      control: (text) => {
        queue = queue.then(async () => {
          if (ended) return
          if (text.length > RELAY_CONTROL_FRAME_BOUND) {
            if (home === undefined) refuse("malformed home", 4400)
            return
          }
          const control = parseControl(text)
          if (control === undefined) return
          if (home === undefined) {
            if (control.t === "auth") {
              await authenticate(control)
              return
            }
            if (control.t === "machine-auth") {
              await authenticateMachine(control)
              return
            }
            refuse("auth first", 4401)
            return
          }
          if (control.t === "rotate") {
            if (home.identity.kind === "machine") {
              await rotateMachine(control)
              return
            }
            await rotateHome(control)
            return
          }
          hear(control)
        })
        return queue
      },
      chunk: (frame) => {
        if (home === undefined) return
        home.lastHeard = now()
        const chunk = decodeChunk(frame)
        if (chunk === undefined) return
        const phone = home.pipes.get(chunk.id)
        if (phone !== undefined) {
          if ((phone.getBufferedAmount?.() ?? 0) > RELAY_ANSWER_BUFFER_BOUND) {
            /* The phone is not reading: this pipe is dropped, the home's
               socket stays free for its other phones. */
            home.pipes.delete(chunk.id)
            try {
              phone.close(4413, "the phone stopped reading")
            } catch {
              /* already gone */
            }
            try {
              home.socket.send(JSON.stringify({ t: "pipe-close", id: chunk.id } satisfies RelayControl))
            } catch {
              /* closing */
            }
            return
          }
          /* A pipe's frame: to the phone, unread. */
          try {
            phone.send(chunk.data)
          } catch {
            /* the phone's close drops the pipe */
          }
          return
        }
        const pending = home.pending.get(chunk.id)
        if (pending === undefined || pending.done || pending.controller === undefined) return
        try {
          pending.controller.enqueue(chunk.data)
        } catch {
          return
        }
        if ((pending.controller.desiredSize ?? 0) < 0) {
          /* The phone is not reading: this answer is dropped, the socket
             stays free for the home's other phones. */
          finishPending(home, chunk.id)
          home.socket.send(JSON.stringify({ t: "abort", id: chunk.id } satisfies RelayControl))
          endStream(pending.controller, "the phone stopped reading")
        }
      },
      heard: () => {
        if (home !== undefined) home.lastHeard = now()
      },
      closed: () => {
        ended = true
        clearAuthGrace()
        if (home !== undefined) dropHome(home, "the home disconnected")
      },
    }
  }

  return {
    routeOf,
    isPipeRoute,
    pipeOpened,
    adoptPipe,
    carry,
    hangUp: (ticket) => {
      const hang = tickets.get(ticket)
      tickets.delete(ticket)
      hang?.()
    },
    lookup,
    enrollMachine,
    homeOpened: (socket, request) => session(socket, request),
    adoptHome: (socket, known, replaceExisting = false) => {
      const key = `home:${known.id}`
      if (replaceExisting) {
        const standing = endpoints.get(key)
        if (standing !== undefined) {
          dropHome(standing, "the home was reconstructed twice")
          standing.socket.close(4000, "replaced")
        }
      }
      const home = register(
        socket,
        { kind: "home", hostId: known.id },
        known.generation ?? 0,
        known.secretDigest,
      )
      if (known.codeDigest !== undefined) {
        home.codeDigest = known.codeDigest
        if (known.codeExpiresAt !== undefined) home.codeExpiresAt = known.codeExpiresAt
      }
      return session(socket, undefined, home)
    },
    adoptMachine: (socket, known, replaceExisting = false) => {
      const identity = {
        kind: "machine" as const,
        installationId: known.installationId,
        machineRouteId: known.machineRouteId,
      }
      const key = machineFenceKey(identity)
      if (replaceExisting) {
        const standing = endpoints.get(key)
        if (standing !== undefined) {
          dropHome(standing, "the machine was reconstructed twice")
          standing.socket.close(4000, "replaced")
        }
      }
      const machine = register(
        socket,
        identity,
        known.generation,
        known.secretDigest,
      )
      return session(socket, undefined, machine)
    },
    connectedHomes: () => [...endpoints.values()]
      .filter((endpoint) => endpoint.identity.kind === "home")
      .map((endpoint) => endpoint.id),
    sweep: () => {
      const at = now()
      for (const home of [...endpoints.values()]) {
        if (at - home.lastHeard > RELAY_PONG_GRACE_MS) {
          report(`[tend relay] home ${home.id} fell silent; dropping`)
          home.socket.close(4408, "silent")
          dropHome(home, "the home fell silent")
          continue
        }
        try {
          home.socket.ping?.()
        } catch {
          /* closing */
        }
      }
    },
    stop: () => {
      for (const home of [...endpoints.values()]) {
        dropHome(home, "the relay stopped")
        try {
          home.socket.close(1001, "relay stopping")
        } catch {
          /* already gone */
        }
      }
    },
  }
}
