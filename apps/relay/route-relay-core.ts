import { decodeChunk, encodeChunk } from "../../packages/protocol/src/frames"
import {
  encodeRouteControl,
  parseRouteControl,
  parseRoutePath,
  routeBase,
  verifyClaim,
  ROUTE_CLAIM_GRACE_MS,
  ROUTE_CLAIM_TIMEOUT_CODE,
  ROUTE_CONTROL_FRAME_BOUND,
  ROUTE_ENDPOINT_AWAY_CODE,
  ROUTE_MALFORMED_CODE,
  ROUTE_PIPE_BACKLOG_CODE,
  ROUTE_PIPES_FULL_CODE,
  ROUTE_PIPES_PER_ROUTE,
  ROUTE_PIPE_BUFFER_BOUND,
  ROUTE_PONG_GRACE_MS,
  ROUTE_REFUSED_CODE,
  ROUTE_REPLACED_CODE,
  base64UrlEncode,
} from "../../packages/protocol/src/route-relay-wire"
import type { Timers } from "../../packages/protocol/src/timers"
import { BUILD_IDENTITY_MAX, TEND_BUILD_ID, withBuildMetadata } from "../../packages/protocol/src/wire-vocabulary"

const RELAY_BUILD_STAMP = /^[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*$/
const RELAY_BUILD_STAMP_MAX = 32

export const stampRelayBuild = (buildId: string, stamp: string | undefined): string => {
  const trimmed = stamp?.trim() ?? ""
  if (trimmed.length === 0) return buildId
  const room = Math.min(RELAY_BUILD_STAMP_MAX, BUILD_IDENTITY_MAX - buildId.length - 1)
  if (room < 1) {
    throw new Error(`${buildId} is ${buildId.length} characters, so a relay stamp would carry it past ${BUILD_IDENTITY_MAX}: ${JSON.stringify(stamp)}`)
  }
  if (!RELAY_BUILD_STAMP.test(trimmed) || trimmed.length > room) {
    throw new Error(`TEND_RELAY_BUILD must be SemVer build metadata (letters, digits, '.', '-'; at most ${room}): ${JSON.stringify(stamp)}`)
  }
  return withBuildMetadata(buildId, trimmed)
}

export const relayBuildOf = (stamp: string | undefined): string => stampRelayBuild(TEND_BUILD_ID, stamp)

export type RouteSocket = {
  send(data: string | Uint8Array): void
  close(code: number, reason: string): void
  buffered(): number
  ping?(): void
}

export type RouteEndpointFacts =
  | {
    readonly role: "endpoint"
    readonly route: string
    readonly phase: "challenged"
    readonly nonce: string
    readonly deadline: number
    readonly host: string
  }
  | {
    readonly role: "endpoint"
    readonly route: string
    readonly phase: "claimed"
    readonly nextPipeId: number
    readonly heardAt: number
  }

export type RoutePipeFacts = { readonly role: "pipe"; readonly route: string; readonly id: number }

export type RouteRetiredFacts = { readonly role: "retired" }

export type RouteSocketFacts = RouteEndpointFacts | RoutePipeFacts | RouteRetiredFacts

export type RestoredEndpointState =
  | { readonly phase: "challenged"; readonly nonce: string; readonly deadline: number; readonly host: string }
  | { readonly phase: "claimed"; readonly nextPipeId: number; readonly heardAt: number }

export type RouteRelayCoreOptions = {
  readonly now: () => number
  readonly timers: Timers
  readonly random: (count: number) => Uint8Array
  readonly subtle: SubtleCrypto
  readonly build: string
  readonly origin: (request: Request) => string
  readonly claimHost: (request: Request) => string
  readonly remember: (socket: RouteSocket, facts: RouteSocketFacts) => void
}

export type EndpointSession = {
  text(message: string): Promise<void>
  bytes(message: Uint8Array): void
  heard(): void
  closed(): void
}

export type PipeSession = {
  bytes(message: Uint8Array): void
  closed(): void
}

export type RouteRelayCore = {
  classify(request: Request): { kind: "endpoint" | "pipe" | "page"; route: string } | { kind: "elsewhere" }
  endpointOpened(socket: RouteSocket, route: string, request: Request): EndpointSession
  restoreEndpoint(socket: RouteSocket, route: string, state: RestoredEndpointState): EndpointSession
  restorePipe(socket: RouteSocket, route: string, id: number): PipeSession | { refused: number; reason: string }
  pipeOpened(socket: RouteSocket, route: string): PipeSession | { refused: number; reason: string }
  sweep(): void
  liveRoutes(): readonly string[]
  stop(): void
}

const ROUTE_SILENT_CODE = 4408
const ROUTE_PIPE_CLOSED_CODE = 1000
const ROUTE_STOP_CODE = 1001

const BROWSER_GUIDANCE_CSP =
  "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; style-src 'unsafe-inline'"

export const routeBrowserGuidance = (method: string): Response => {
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

export const hostOfRequest = (request: Request): string => request.headers.get("host") ?? new URL(request.url).host

type Endpoint = {
  readonly route: string
  readonly socket: RouteSocket
  readonly pipes: Map<number, RouteSocket>
  nextPipe: number
  lastHeard: number
}

const pipeSession = (endpoint: Endpoint, id: number, socket: RouteSocket): PipeSession => ({
  bytes: (message) => {
    if (endpoint.pipes.get(id) !== socket) return
    try {
      endpoint.socket.send(encodeChunk(id, message))
    } catch {
    }
  },
  closed: () => {
    if (endpoint.pipes.get(id) !== socket) return
    endpoint.pipes.delete(id)
    try {
      endpoint.socket.send(encodeRouteControl({ t: "pipe-close", id, code: ROUTE_PIPE_CLOSED_CODE, reason: "the phone left" }))
    } catch {
    }
  },
})

export const createRouteRelayCore = (options: RouteRelayCoreOptions): RouteRelayCore => {
  const endpoints = new Map<string, Endpoint>()
  const claimTimers = new Set<unknown>()

  const classify: RouteRelayCore["classify"] = (request) => {
    const place = parseRoutePath(new URL(request.url).pathname)
    if (place === undefined) return { kind: "elsewhere" }
    if (place.door === "page") return { kind: "page", route: place.route }
    return { kind: place.door, route: place.route }
  }

  const dropEndpoint = (endpoint: Endpoint) => {
    if (endpoints.get(endpoint.route) === endpoint) endpoints.delete(endpoint.route)
    for (const pipe of endpoint.pipes.values()) {
      try {
        pipe.close(ROUTE_ENDPOINT_AWAY_CODE, "the endpoint left")
      } catch {
      }
    }
    endpoint.pipes.clear()
    options.remember(endpoint.socket, { role: "retired" })
  }

  type EndpointStart =
    | {
      readonly phase: "challenged"
      readonly nonce: string
      readonly deadline: number
      readonly announce: boolean
      readonly host: string
    }
    | { readonly phase: "claimed"; readonly nextPipeId: number; readonly heardAt: number }

  const restoredRequest = (route: string): Request => new Request(`https://route.invalid/r/${route}/endpoint`)

  const buildEndpoint = (
    socket: RouteSocket,
    route: string,
    request: Request,
    start: EndpointStart,
  ): EndpointSession => {
    let pending: { readonly nonce: string; readonly host: string } | undefined
    let endpoint: Endpoint | undefined
    let ended = false
    let queue: Promise<void> = Promise.resolve()
    let handle: unknown
    let hasClaimTimer = false

    const rememberFacts = (facts: RouteSocketFacts) => {
      options.remember(socket, facts)
    }

    const armClaim = (delayMs: number) => {
      handle = options.timers.setTimeout(() => {
        claimTimers.delete(handle)
        hasClaimTimer = false
        if (ended || endpoint !== undefined) return
        ended = true
        try {
          socket.close(ROUTE_CLAIM_TIMEOUT_CODE, "the claim took too long")
        } catch {
        }
      }, delayMs)
      hasClaimTimer = true
      claimTimers.add(handle)
    }

    const clearClaim = () => {
      if (!hasClaimTimer) return
      options.timers.clearTimeout(handle)
      claimTimers.delete(handle)
      hasClaimTimer = false
    }

    if (start.phase === "challenged") {
      pending = { nonce: start.nonce, host: start.host }
      if (start.announce) socket.send(encodeRouteControl({ t: "challenge", nonce: start.nonce }))
      rememberFacts({ role: "endpoint", route, phase: "challenged", nonce: start.nonce, deadline: start.deadline, host: start.host })
      armClaim(Math.max(0, start.deadline - options.now()))
    } else {
      endpoint = { route, socket, pipes: new Map(), nextPipe: start.nextPipeId, lastHeard: start.heardAt }
      endpoints.set(route, endpoint)
      rememberFacts({ role: "endpoint", route, phase: "claimed", nextPipeId: endpoint.nextPipe, heardAt: endpoint.lastHeard })
    }

    const refuse = (reason: string, code: number) => {
      if (ended) return
      ended = true
      clearClaim()
      try {
        socket.send(encodeRouteControl({ t: "refused", reason }))
      } catch {
      }
      try {
        socket.close(code, reason)
      } catch {
      }
    }

    const malformed = (reason: string) => {
      if (ended) return
      ended = true
      clearClaim()
      try {
        socket.close(ROUTE_MALFORMED_CODE, reason)
      } catch {
      }
    }

    const register = () => {
      const standing = endpoints.get(route)
      if (standing !== undefined) {
        try {
          standing.socket.send(encodeRouteControl({ t: "refused", reason: "replaced by a newer claim" }))
        } catch {
        }
        try {
          standing.socket.close(ROUTE_REPLACED_CODE, "replaced by a newer claim")
        } catch {
        }
        dropEndpoint(standing)
      }
      endpoint = { route, socket, pipes: new Map(), nextPipe: 1, lastHeard: options.now() }
      endpoints.set(route, endpoint)
      rememberFacts({ role: "endpoint", route, phase: "claimed", nextPipeId: endpoint.nextPipe, heardAt: endpoint.lastHeard })
    }

    const receiveText = async (message: string): Promise<void> => {
      if (ended) return
      if (message.length > ROUTE_CONTROL_FRAME_BOUND) {
        malformed("a route frame is too large")
        return
      }
      const current = endpoint
      if (current === undefined) {
        const control = parseRouteControl(message)
        if (control === undefined || control.t !== "claim") {
          malformed("the endpoint must claim first")
          return
        }
        const presented = pending
        pending = undefined
        if (presented === undefined) {
          malformed("the endpoint must claim first")
          return
        }
        const owns = await verifyClaim(options.subtle, presented.host, route, presented.nonce, control)
        if (ended) return
        if (!owns) {
          refuse("the claim does not own this route", ROUTE_REFUSED_CODE)
          return
        }
        clearClaim()
        register()
        try {
          socket.send(
            encodeRouteControl({
              t: "hello",
              origin: options.origin(request),
              base: routeBase(route),
              version: options.build,
              doors: ["pipe"],
            }),
          )
        } catch {
        }
        return
      }

      current.lastHeard = options.now()
      const control = parseRouteControl(message)
      if (control === undefined) {
        malformed("a route endpoint speaks controls")
        return
      }
      if (control.t === "ping") {
        rememberFacts({ role: "endpoint", route, phase: "claimed", nextPipeId: current.nextPipe, heardAt: current.lastHeard })
        try {
          socket.send(encodeRouteControl({ t: "pong", nonce: control.nonce }))
        } catch {
        }
        return
      }
      if (control.t === "pipe-close") {
        const pipe = current.pipes.get(control.id)
        if (pipe === undefined) return
        current.pipes.delete(control.id)
        try {
          pipe.close(control.code, control.reason)
        } catch {
        }
        return
      }
      malformed("a route endpoint speaks controls")
    }

    return {
      text: (message) => {
        queue = queue.then(() => receiveText(message))
        return queue
      },
      bytes: (message) => {
        if (ended) return
        const current = endpoint
        if (current === undefined) {
          malformed("the endpoint must claim first")
          return
        }
        current.lastHeard = options.now()
        const chunk = decodeChunk(message)
        if (chunk === undefined) return
        const pipe = current.pipes.get(chunk.id)
        if (pipe === undefined) return
        if (pipe.buffered() > ROUTE_PIPE_BUFFER_BOUND) {
          current.pipes.delete(chunk.id)
          try {
            pipe.close(ROUTE_PIPE_BACKLOG_CODE, "the phone stopped reading")
          } catch {
          }
          try {
            current.socket.send(
              encodeRouteControl({ t: "pipe-close", id: chunk.id, code: ROUTE_PIPE_CLOSED_CODE, reason: "the phone stopped reading" }),
            )
          } catch {
          }
          return
        }
        try {
          pipe.send(chunk.data)
        } catch {
        }
      },
      heard: () => {
        const current = endpoint
        if (current !== undefined) current.lastHeard = options.now()
      },
      closed: () => {
        ended = true
        clearClaim()
        if (endpoint !== undefined) dropEndpoint(endpoint)
        endpoint = undefined
      },
    }
  }

  const endpointOpened: RouteRelayCore["endpointOpened"] = (socket, route, request) => {
    const nonce = base64UrlEncode(options.random(32))
    return buildEndpoint(socket, route, request, {
      phase: "challenged",
      nonce,
      deadline: options.now() + ROUTE_CLAIM_GRACE_MS,
      announce: true,
      host: options.claimHost(request),
    })
  }

  const restoreEndpoint: RouteRelayCore["restoreEndpoint"] = (socket, route, state) => {
    const request = restoredRequest(route)
    if (state.phase === "challenged") {
      return buildEndpoint(socket, route, request, {
        phase: "challenged",
        nonce: state.nonce,
        deadline: state.deadline,
        announce: false,
        host: state.host,
      })
    }
    return buildEndpoint(socket, route, request, { phase: "claimed", nextPipeId: state.nextPipeId, heardAt: state.heardAt })
  }

  const restorePipe: RouteRelayCore["restorePipe"] = (socket, route, id) => {
    const endpoint = endpoints.get(route)
    if (endpoint === undefined) return { refused: ROUTE_ENDPOINT_AWAY_CODE, reason: "no endpoint holds this route" }
    if (endpoint.pipes.has(id) || id >= endpoint.nextPipe) {
      return { refused: ROUTE_ENDPOINT_AWAY_CODE, reason: "that pipe is not this route's" }
    }
    endpoint.pipes.set(id, socket)
    return pipeSession(endpoint, id, socket)
  }

  const pipeOpened: RouteRelayCore["pipeOpened"] = (socket, route) => {
    const endpoint = endpoints.get(route)
    if (endpoint === undefined) return { refused: ROUTE_ENDPOINT_AWAY_CODE, reason: "no endpoint holds this route" }
    if (endpoint.pipes.size >= ROUTE_PIPES_PER_ROUTE) {
      return { refused: ROUTE_PIPES_FULL_CODE, reason: "too many pipes on this route" }
    }
    const id = endpoint.nextPipe
    endpoint.nextPipe += 1
    endpoint.pipes.set(id, socket)
    options.remember(socket, { role: "pipe", route, id })
    options.remember(endpoint.socket, { role: "endpoint", route, phase: "claimed", nextPipeId: endpoint.nextPipe, heardAt: endpoint.lastHeard })
    try {
      endpoint.socket.send(encodeRouteControl({ t: "pipe-open", id }))
    } catch {
    }
    return pipeSession(endpoint, id, socket)
  }

  return {
    classify,
    endpointOpened,
    restoreEndpoint,
    restorePipe,
    pipeOpened,
    sweep: () => {
      const at = options.now()
      for (const endpoint of [...endpoints.values()]) {
        if (at - endpoint.lastHeard > ROUTE_PONG_GRACE_MS) {
          try {
            endpoint.socket.close(ROUTE_SILENT_CODE, "silent")
          } catch {
          }
          dropEndpoint(endpoint)
        } else {
          try {
            endpoint.socket.ping?.()
          } catch {
          }
        }
      }
    },
    liveRoutes: () => [...endpoints.keys()],
    stop: () => {
      for (const handle of claimTimers) options.timers.clearTimeout(handle)
      claimTimers.clear()
      for (const endpoint of [...endpoints.values()]) {
        for (const pipe of endpoint.pipes.values()) {
          try {
            pipe.close(ROUTE_STOP_CODE, "relay stopping")
          } catch {
          }
        }
        endpoint.pipes.clear()
        try {
          endpoint.socket.close(ROUTE_STOP_CODE, "relay stopping")
        } catch {
        }
      }
      endpoints.clear()
    },
  }
}
