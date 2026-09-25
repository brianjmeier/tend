/**
 * The relay's mind, without a runtime: authenticating endpoints and carrying
 * sealed pipe frames between an app and its endpoint.
 * `relay.ts` runs it under Bun, `worker.ts` inside a Cloudflare Durable
 * Object; the frames, the refusals, and the bounds are the same on both, so
 * neither a phone nor a home can tell which one answered.
 */

import {
  decodeChunk,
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
import { MACHINE_UPLOAD_REQUEST_BODY_BOUND } from "../../packages/protocol/src/request-limits"
import { readBoundedBody } from "../../packages/protocol/src/bounded-body"
import { realTimers, type Timers } from "../../packages/protocol/src/timers"
import { TEND_BUILD_ID } from "../../packages/protocol/src/wire-vocabulary"
import { createRateWindow, type AsyncRateWindow } from "./rate-window"

import {
  RELAY_DOORS,
  RELAY_HOSTS_PATH,
  RELAY_PATH_PREFIX,
  RELAY_MACHINE_PATH_PREFIX,
  RELAY_PIPE_PATH,
  type RelayDoor,
} from "../../packages/protocol/src/relay-routes"
export {
  RELAY_DOORS,
  RELAY_HOSTS_PATH,
  RELAY_PATH_PREFIX,
  RELAY_MACHINE_PATH_PREFIX,
  RELAY_MACHINE_ENROLL_PATH,
  RELAY_PIPE_PATH,
  type RelayDoor,
} from "../../packages/protocol/src/relay-routes"
/** A deploy's stamp, as `TEND_RELAY_BUILD` carries it: SemVer build
 *  metadata (`git rev-parse --short HEAD`, a date, a tag), short. */
const RELAY_BUILD_STAMP = /^[0-9A-Za-z.-]{1,32}$/
/** The build a relay says in its hello. A deploy stamps itself through
 *  `TEND_RELAY_BUILD` (the Dockerfile's build argument, wrangler's `--var`)
 *  and the hello says `<version>+<stamp>`, so the deploy just pushed is
 *  told from one three weeks old on the same version — which
 *  `TEND_BUILD_ID` alone cannot do (wire-vocabulary.ts). Unstamped, a relay
 *  says the version alone, which tells a version bump apart and nothing
 *  finer. A stamp that is not build metadata is refused where the host
 *  starts, never silently dropped. */
export const relayBuildOf = (stamp: string | undefined): string => {
  const trimmed = stamp?.trim() ?? ""
  if (trimmed.length === 0) return TEND_BUILD_ID
  if (!RELAY_BUILD_STAMP.test(trimmed)) {
    throw new Error(`TEND_RELAY_BUILD must be SemVer build metadata (letters, digits, '.', '-'; at most 32): ${JSON.stringify(stamp)}`)
  }
  return `${TEND_BUILD_ID}+${trimmed}`
}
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
/** Bytes a slow app may leave unread on one sealed pipe before it is dropped. */
export const RELAY_ANSWER_BUFFER_BOUND = 4 * 1024 * 1024
export const RELAY_PING_INTERVAL_MS = 30_000
export const RELAY_PONG_GRACE_MS = 60_000
/** How long a socket on the hosts door may stay silent before the relay
 *  closes it `4401 auth first` — armed by the core itself, so the Bun
 *  relay and the Worker's Durable Object expire one alike. The first
 *  complete, structurally valid auth frame cancels it; only silence pays. */
export const RELAY_AUTH_GRACE_MS = 5_000
/** How long one admitted authentication operation may run after the first
 *  valid auth frame replaced the silent budget — the active budget. A slow
 *  authority is told apart from a silent socket, and the two never add up
 *  to more than fifteen seconds. */
export const RELAY_AUTH_OPERATION_MS = 10_000
/** Admitted authentication operations one relay holds at once. A stuck
 *  authority holds its slot until the operation actually settles, so a
 *  storm of replacements cannot mint unbounded work. */
export const RELAY_AUTH_OPERATIONS_MAX = 64
/** The close code an admitted operation's deadline leaves on the socket:
 *  a timed-out authentication, never the silent `auth first`. */
export const RELAY_AUTH_TIMEOUT_CODE = 4409
/** The close code a socket over the concurrent-operation cap hears; the
 *  daemon reads it as a transient failure and redials on its ladder. */
export const RELAY_AUTH_BUSY_CODE = 4430
/** Text control frames are small JSON envelopes, never streamed payloads. */
export const RELAY_CONTROL_FRAME_BOUND = 64 * 1024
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

/** The generic, secret-free facts of a socket that has not authenticated:
 *  whether it is still silent, or an admitted auth frame is running, and
 *  the absolute time that phase ends. */
export type PendingAuthentication = {
  readonly phase: "silent" | "authenticating"
  readonly deadline: number
}

/** One home's socket as the relay hears it: frames in, the home out. */
export type HomeSession = {
  /** The route endpoint behind this socket once its first frame authenticated it. */
  readonly home: Home | undefined
  readonly authenticated: boolean
  /** The current pending-auth facts, absent once authenticated or ended.
   *  A runtime that hibernates persists these; they carry no secret. */
  readonly pendingAuthentication: PendingAuthentication | undefined
  /** End this socket when its current pending deadline has passed. A stale
   *  call checks the live phase, ended state and authentication first, so
   *  it can never touch an active, authenticated or adopted session. */
  expireAuthentication(now: number): void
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
  /** Explicit atomic ownership authority. Without it, legacy home pipes
   *  stay live-socket-only and all machine doors remain closed. */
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
  /** Internal/runtime override; production keeps RELAY_AUTH_OPERATION_MS. */
  authOperationMs?: number
  /** What the hello says this relay's build is — `relayBuildOf` the
   *  deploy's stamp; a core given none says this tree's version. */
  build?: string
  report?: (message: string) => void
  /** Told when an unauthenticated socket's phase or deadline changes, so a
   *  hibernating runtime can persist it on the socket. Never told for an
   *  adopted socket and never carries a secret. */
  onAuthenticationPending?: (socket: HomeSocket, pending: PendingAuthentication) => void
  /** Told once a socket's first frame named a home — the Durable Object
   *  remembers it on the socket so a nap forgets nothing. */
  onHome?: (home: Home) => void
  /** Machine equivalent of onHome, kept separate so legacy attachments and
   *  installation-scoped machine attachments cannot be confused. */
  onMachine?: (machine: Home) => void
  /** Told when a home's live-code digest changed — remembered the same way. */
  onCode?: (home: Home) => void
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
  ): HomeSession | undefined
  /** A hibernating socket that never authenticated: its phase and absolute
   *  deadline survive the nap and are retained, never restarted. */
  adoptPending(socket: HomeSocket, pending: PendingAuthentication): HomeSession
  connectedHomes(): readonly string[]
  /** Drop homes that fell silent; ping the rest. */
  sweep(): void
  stop(): void
}

const BROWSER_GUIDANCE_CSP =
  "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; style-src 'unsafe-inline'"

export const relayBrowserGuidance = (method: string): Response => {
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Open Tend in the app</title>
  <style>
    :root { color-scheme: light dark; font-family: system-ui, sans-serif; }
    body { min-height: 100vh; margin: 0; display: grid; place-items: center; }
    main { max-width: 24rem; padding: 2rem; text-align: center; }
  </style>
</head>
<body>
  <main>
    <h1>Open Tend in the app</h1>
    <p>Install the Tend app, then scan the pairing QR shown on your computer.</p>
  </main>
</body>
</html>
`
  return new Response(method === "HEAD" ? null : html, {
    status: 200,
    headers: {
      "cache-control": "no-store",
      "content-security-policy": BROWSER_GUIDANCE_CSP,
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
  const authOperationMs =
    options.authOperationMs !== undefined &&
    Number.isFinite(options.authOperationMs) &&
    options.authOperationMs >= 0
      ? options.authOperationMs
      : RELAY_AUTH_OPERATION_MS
  let activeAuthentications = 0
  const report = options.report ?? ((message) => console.error(message))
  const allowedHomes = new Set(options.allowedHomes ?? [])
  const homeFences = options.homeFences
  const machineFences = options.machineFences
  const machineEnrollment = options.machineEnrollment
  const build = options.build ?? TEND_BUILD_ID
  const endpoints = new Map<string, Home>()
  const transitionEpochs = new Map<string, number>()
  const transitioningHomes = new Set<string>()
  const machineTransitionEpochs = new Map<string, number>()
  const transitioningMachines = new Set<string>()
  const enrollmentAttempts = options.machineEnrollmentRateLimit ??
    createRateWindow({
      limit: RELAY_MACHINE_ENROLLMENTS_PER_MINUTE,
      windowMs: 60_000,
      now,
    })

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

  const dropHome = (home: Home, reason: string) => {
    if (endpoints.get(home.key) === home) endpoints.delete(home.key)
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
    /* A live home is not ownership authority after it disconnects. Never
       let an unfenced home mint a durable machine route on a shared relay. */
    if (homeFences === undefined || machineFences === undefined || machineEnrollment === undefined) {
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

  /* What this relay is, said on every hello: its build and the doors it
     offers, so a daemon can verify a pasted relay and show what answered.
     The machine door is usable only when a machine can both enroll
     (`machineEnrollment`, else 503 above) and authenticate (`machineFences`,
     else 4403 below) under durable home ownership (`homeFences`). */
  const doors: readonly RelayDoor[] = RELAY_DOORS.filter(
    (door) => door !== "machine" || (homeFences !== undefined && machineFences !== undefined && machineEnrollment !== undefined),
  )
  const greeting = (home: Home, request: Request | undefined): RelayControl => {
    if (home.identity.kind === "machine") {
      const base = `${RELAY_MACHINE_PATH_PREFIX}${home.identity.installationId}/m/${home.identity.machineRouteId}`
      return { t: "hello", origin: `${publicOrigin(request)}${base}`, base, version: build, doors }
    }
    const origin =
      options.domain === undefined
        ? `${publicOrigin(request)}${RELAY_PATH_PREFIX}${home.id}`
        : `${request === undefined ? "https" : publicOrigin(request).split("://")[0]}://${home.id}.${options.domain}`
    const base = options.domain === undefined ? `${RELAY_PATH_PREFIX}${home.id}` : ""
    return { t: "hello", origin, base, version: build, doors }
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
      pipes: new Map(),
      nextRequest: 1,
      lastHeard: now(),
    }
    endpoints.set(key, home)
    return home
  }

  const session = (
    socket: HomeSocket,
    request: Request | undefined,
    adopted?: Home,
    adoptedPending?: PendingAuthentication,
  ): HomeSession => {
    let home: Home | undefined = adopted
    let ended = false
    /* The one live phase: silent until a valid auth frame is admitted, then
       authenticating until it settles. `handle` is the armed timer; the
       callback compares token identity so an old silent timer can never
       end a session that has since admitted, authenticated or been
       adopted. */
    let pending: { phase: PendingAuthentication["phase"]; deadline: number; handle: unknown } | undefined
    /* Which authority an admitted operation is running, for the timeout's
       reason. Absent on a reconstructed active attachment: that work is
       gone, and its original deadline simply fails. */
    let attempt: "home" | "machine" | undefined
    /* A reconstructed active attachment has no recoverable operation: its
       original deadline is retained, and no second frame may start the
       authority again. */
    let restoredAuthenticationIsLost = false
    /* Frames are heard in order even though a digest is asynchronous. */
    let queue: Promise<void> = Promise.resolve()

    const clearPending = () => {
      if (pending === undefined) return
      timers.clearTimeout(pending.handle)
      pending = undefined
    }

    const notifyPending = (phase: PendingAuthentication["phase"], deadline: number) => {
      if (options.onAuthenticationPending === undefined) return
      options.onAuthenticationPending(socket, { phase, deadline })
    }

    /* A runtime that cannot persist the pending deadline is refused now: a
       transport close alone would let authority work or a hello publish
       before the close event arrives. */
    const endUnpersisted = (error: unknown) => {
      ended = true
      clearPending()
      try {
        report(
          `[tend relay] the pending authentication could not be persisted: ${
            error instanceof Error ? error.message : String(error)
          }`,
        )
      } catch {
        /* reporting cannot revive a refused socket */
      }
      try {
        socket.close(1011, "pending authentication attachment unavailable")
      } catch {
        /* already gone */
      }
    }

    const armPending = (
      phase: PendingAuthentication["phase"],
      deadline: number,
      shouldNotify: boolean,
    ): boolean => {
      if (pending !== undefined) timers.clearTimeout(pending.handle)
      const token = { phase, deadline, handle: undefined as unknown }
      pending = token
      token.handle = timers.setTimeout(() => {
        if (pending !== token) return
        expireAt(token.deadline)
      }, Math.max(0, deadline - now()))
      if (!shouldNotify) return true
      try {
        notifyPending(phase, deadline)
        return true
      } catch (error) {
        endUnpersisted(error)
        return false
      }
    }

    const timeoutReason = () => {
      const what = attempt === undefined ? "authentication" : `${attempt} authentication`
      try {
        report(`[tend relay] ${what} timed out`)
      } catch {
        /* reporting cannot revive a refused socket */
      }
      return `${what} timed out`
    }

    const expireAt = (at: number) => {
      if (ended || home !== undefined) return
      if (pending === undefined) return
      if (at < pending.deadline) return
      const phase = pending.phase
      clearPending()
      ended = true
      if (phase === "silent") {
        try {
          socket.close(4401, "auth first")
        } catch {
          /* already gone */
        }
        return
      }
      const reason = timeoutReason()
      try {
        socket.close(RELAY_AUTH_TIMEOUT_CODE, reason)
      } catch {
        /* already gone */
      }
    }

    const pendingIsOverdue = (): boolean => {
      if (pending === undefined) return false
      return now() >= pending.deadline
    }

    const admit = (): "admitted" | "busy" | "unpersisted" => {
      if (activeAuthentications >= RELAY_AUTH_OPERATIONS_MAX) return "busy"
      activeAuthentications += 1
      if (pending !== undefined && pending.phase === "silent") {
        if (!armPending("authenticating", now() + authOperationMs, true)) {
          release()
          return "unpersisted"
        }
      }
      return "admitted"
    }

    const release = () => {
      activeAuthentications -= 1
    }

    const endOverCap = () => {
      ended = true
      clearPending()
      try {
        report("[tend relay] too many pending authentications")
      } catch {
        /* reporting cannot revive a closed socket */
      }
      try {
        socket.close(RELAY_AUTH_BUSY_CODE, "too many pending authentications")
      } catch {
        /* already gone */
      }
    }

    if (adopted === undefined) {
      if (adoptedPending === undefined) {
        armPending("silent", now() + authGraceMs, true)
      } else {
        restoredAuthenticationIsLost = adoptedPending.phase === "authenticating"
        armPending(adoptedPending.phase, adoptedPending.deadline, false)
      }
    }

    const terminate = (control: RelayControl, code: number, reason: string) => {
      if (ended) return
      ended = true
      clearPending()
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
      if (ended) return
      try {
        report("[tend relay] home authentication authority unavailable")
      } catch {
        /* reporting cannot turn a refusal into a live socket */
      }
      refuse("home authentication unavailable", 1011)
    }

    const machineAuthenticationUnavailable = () => {
      if (ended) return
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
      const admission = admit()
      if (admission === "busy") {
        endOverCap()
        return
      }
      if (admission === "unpersisted") return
      attempt = "home"
      try {
        await runHomeAuthentication(control, generation, authenticationEpoch)
      } finally {
        attempt = undefined
        release()
      }
    }

    const runHomeAuthentication = async (
      control: RelayControl & { t: "auth" },
      generation: number,
      authenticationEpoch: number,
    ) => {
      let secretDigest: string
      try {
        secretDigest = await sha256Hex(control.secret)
      } catch {
        expireAt(now())
        if (ended) return
        authenticationUnavailable()
        return
      }
      expireAt(now())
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
          expireAt(now())
          if (ended) return
          authenticationUnavailable()
          return
        }
        expireAt(now())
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
      expireAt(now())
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
      clearPending()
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
      if (homeFences === undefined || machineFences === undefined) {
        refuse("another machine holds that route", 4403)
        return
      }
      const endpointKey = machineFenceKey(control)
      const authenticationEpoch = machineTransitionEpochs.get(endpointKey) ?? 0
      if (transitioningMachines.has(endpointKey)) {
        refuse("machine ownership is changing", 4403)
        return
      }
      const admission = admit()
      if (admission === "busy") {
        endOverCap()
        return
      }
      if (admission === "unpersisted") return
      attempt = "machine"
      try {
        await runMachineAuthentication(control, machineFences, endpointKey, authenticationEpoch)
      } finally {
        attempt = undefined
        release()
      }
    }

    const runMachineAuthentication = async (
      control: RelayControl & { t: "machine-auth" },
      fences: MachineFenceAuthority,
      endpointKey: string,
      authenticationEpoch: number,
    ) => {
      let secretDigest: string
      try {
        secretDigest = await sha256Hex(control.secret)
      } catch {
        expireAt(now())
        if (ended) return
        machineAuthenticationUnavailable()
        return
      }
      expireAt(now())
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
        authenticated = await fences.authenticateExisting(candidate)
      } catch {
        expireAt(now())
        if (ended) return
        machineAuthenticationUnavailable()
        return
      }
      expireAt(now())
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
      expireAt(now())
      if (ended) return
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
      clearPending()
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
        homeFences === undefined ||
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
      get pendingAuthentication() {
        if (pending === undefined) return undefined
        return { phase: pending.phase, deadline: pending.deadline }
      },
      expireAuthentication: (at) => expireAt(at),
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
            if (pendingIsOverdue()) {
              expireAt(now())
              return
            }
            if (
              restoredAuthenticationIsLost &&
              (control.t === "auth" || control.t === "machine-auth")
            ) {
              return
            }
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
      },
      heard: () => {
        if (home !== undefined) home.lastHeard = now()
      },
      closed: () => {
        ended = true
        clearPending()
        if (home !== undefined) dropHome(home, "the home disconnected")
      },
    }
  }

  return {
    routeOf,
    isPipeRoute,
    pipeOpened,
    adoptPipe,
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
      if (homeFences === undefined || machineFences === undefined) {
        socket.close(4403, "machine home authority unavailable")
        return undefined
      }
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
    adoptPending: (socket, pending) => session(socket, undefined, undefined, pending),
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
