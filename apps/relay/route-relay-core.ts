import { messageOf } from "../../packages/protocol/src/errors"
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
  ROUTE_UNADMITTED_PIPES,
  ROUTE_PIPE_BACKLOG_BOUND,
  parsePipeAck,
  ROUTE_PING_INTERVAL_MS,
  ROUTE_PONG_GRACE_MS,
  ROUTE_REFUSED_CODE,
  ROUTE_REPLACED_CODE,
  ROUTE_UNADMITTED_BYTES_BOUND,
  base64UrlEncode,
  type RouteControl,
} from "../../packages/protocol/src/route-relay-wire"
import type { Clock } from "../../packages/protocol/src/clock"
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
  ping(): void
}

export type EndpointAddress = { readonly origin: string; readonly host: string }

export type RouteEndpointFacts =
  | {
    readonly role: "endpoint"
    readonly route: string
    readonly phase: "challenged"
    readonly nonce: string
    readonly deadline: number
    readonly origin: string
    readonly host: string
  }
  | {
    readonly role: "endpoint"
    readonly route: string
    readonly phase: "claimed"
    readonly generation: string
    readonly nextPipeId: number
    readonly heardAt: number
  }

export type RoutePipeFacts = {
  readonly role: "pipe"
  readonly route: string
  readonly generation: string
  readonly id: number
  readonly admitted: boolean
}

export type RouteRetiredFacts = { readonly role: "retired" }

export type RouteSocketFacts = RouteEndpointFacts | RoutePipeFacts | RouteRetiredFacts

export type RouteRelayCoreOptions = {
  readonly clock: Clock
  readonly random: (count: number) => Uint8Array
  readonly subtle: SubtleCrypto
  readonly build: string
  readonly remember: (socket: RouteSocket, facts: RouteSocketFacts) => void
  readonly report: (line: string) => void
}

export type EndpointSession = {
  text(message: string): Promise<void>
  bytes(message: Uint8Array): void
  heard(): void
  closed(): void
}

export type PipeSession = {
  bytes(message: Uint8Array): void
  text(message: string): void
  closed(): void
}

export type RoutePlace = { kind: "endpoint" | "pipe" | "page"; route: string } | { kind: "elsewhere" }

export type RouteRelayCore = {
  classify(request: Request): RoutePlace
  endpointOpened(socket: RouteSocket, route: string, address: EndpointAddress): EndpointSession
  restoreEndpoint(socket: RouteSocket, facts: RouteEndpointFacts): EndpointSession
  restorePipe(socket: RouteSocket, facts: RoutePipeFacts): PipeSession | { refused: number; reason: string }
  pipeOpened(socket: RouteSocket, route: string): PipeSession | { refused: number; reason: string }
  sweep(): void
  liveRoutes(): readonly string[]
  stop(): void
}

const ROUTE_SILENT_CODE = 4408
const ROUTE_PIPE_CLOSED_CODE = 1000
const ROUTE_STOP_CODE = 1001
const CLOSE_REASON_BYTES = 123
const UNSENDABLE_CLOSE_CODES = new Set([1004, 1005, 1006, 1015])
const RETIRED: RouteRetiredFacts = { role: "retired" }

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

const classifyPath = (pathname: string): RoutePlace => {
  const place = parseRoutePath(pathname)
  return place === undefined ? { kind: "elsewhere" } : { kind: place.door, route: place.route }
}

export const answerRelayHttp = (request: Request, health: () => Record<string, unknown>): Response => {
  const pathname = new URL(request.url).pathname
  const place = classifyPath(pathname)
  if (place.kind === "page") return routeBrowserGuidance(request.method)
  if (place.kind === "endpoint") return new Response("a route endpoint dials this door with a WebSocket", { status: 426 })
  if (place.kind === "pipe") return new Response("a phone opens a route pipe with a WebSocket", { status: 426 })
  if (pathname === "/" || pathname === "/health") return Response.json(health(), { headers: { "cache-control": "no-store" } })
  return new Response(null, { status: 404 })
}

export const hostOfRequest = (request: Request): string => request.headers.get("host") ?? new URL(request.url).host

const encoder = new TextEncoder()

const sendableCloseCode = (code: number): number =>
  UNSENDABLE_CLOSE_CODES.has(code) || (code > 1015 && code < 3000) ? ROUTE_PIPE_CLOSED_CODE : code

const sendableCloseReason = (reason: string): string => {
  if (encoder.encode(reason).byteLength <= CLOSE_REASON_BYTES) return reason
  let kept = ""
  let used = 0
  for (const letter of reason) {
    const size = encoder.encode(letter).byteLength
    if (used + size > CLOSE_REASON_BYTES) return kept
    kept += letter
    used += size
  }
  return kept
}

type Pipe = {
  readonly socket: RouteSocket
  toPhone: number
  toEndpoint: number
  admitted: boolean
  unadmittedBytes: number
}

type Endpoint = {
  readonly route: string
  readonly generation: string
  readonly socket: RouteSocket
  readonly pipes: Map<number, Pipe>
  nextPipe: number
  lastHeard: number
  unadmittedBytes: number
}

type Closing = { readonly code: number; readonly reason: string } | "already-closed"

export const createRouteRelayCore = (options: RouteRelayCoreOptions): RouteRelayCore => {
  const { clock } = options
  const endpoints = new Map<string, Endpoint>()
  const claimTimers = new Set<unknown>()
  let sweepTimer: unknown

  const hangUp = (socket: RouteSocket, code: number, reason: string): boolean => {
    try {
      socket.close(code, reason)
      return true
    } catch (error) {
      options.report(`a route socket was already gone when it was closed ${code} (${reason}): ${messageOf(error)}`)
      return false
    }
  }

  const retire = (socket: RouteSocket, code: number, reason: string): boolean => {
    options.remember(socket, RETIRED)
    return hangUp(socket, code, reason)
  }

  const deliver = (socket: RouteSocket, frame: string | Uint8Array, lost: () => void): void => {
    try {
      socket.send(frame)
    } catch (error) {
      options.report(`a route socket stopped taking frames: ${messageOf(error)}`)
      lost()
    }
  }

  const loseEndpoint = (endpoint: Endpoint): void => {
    dropEndpoint(endpoint, { code: ROUTE_STOP_CODE, reason: "the endpoint stopped taking frames" })
  }

  const tellEndpoint = (endpoint: Endpoint, control: RouteControl): void => {
    deliver(endpoint.socket, encodeRouteControl(control), () => loseEndpoint(endpoint))
  }

  const releaseUnadmitted = (endpoint: Endpoint, pipe: Pipe): void => {
    endpoint.unadmittedBytes -= pipe.unadmittedBytes
    pipe.unadmittedBytes = 0
  }

  const forgetPipe = (endpoint: Endpoint, id: number, pipe: Pipe): void => {
    endpoint.pipes.delete(id)
    releaseUnadmitted(endpoint, pipe)
  }

  const dropPipe = (endpoint: Endpoint, id: number, pipe: Pipe, code: number, reason: string, endpointReason: string): void => {
    forgetPipe(endpoint, id, pipe)
    retire(pipe.socket, code, reason)
    tellEndpoint(endpoint, { t: "pipe-close", id, code: ROUTE_PIPE_CLOSED_CODE, reason: endpointReason })
  }

  const phoneLeft = (endpoint: Endpoint, id: number, pipe: Pipe): void => {
    if (endpoint.pipes.get(id) !== pipe) return
    forgetPipe(endpoint, id, pipe)
    tellEndpoint(endpoint, { t: "pipe-close", id, code: ROUTE_PIPE_CLOSED_CODE, reason: "the phone left" })
  }

  const claimedFacts = (endpoint: Endpoint): RouteSocketFacts => ({
    role: "endpoint",
    route: endpoint.route,
    phase: "claimed",
    generation: endpoint.generation,
    nextPipeId: endpoint.nextPipe,
    heardAt: endpoint.lastHeard,
  })

  const pipeFacts = (endpoint: Endpoint, id: number, admitted: boolean): RoutePipeFacts =>
    ({ role: "pipe", route: endpoint.route, generation: endpoint.generation, id, admitted })

  const pipeSession = (endpoint: Endpoint, id: number, pipe: Pipe): PipeSession => ({
    bytes: (message) => {
      if (endpoint.pipes.get(id) !== pipe) return
      if (pipe.toEndpoint + message.byteLength > ROUTE_PIPE_BACKLOG_BOUND) {
        dropPipe(endpoint, id, pipe, ROUTE_PIPE_BACKLOG_CODE, "the endpoint stopped reading", "the endpoint stopped reading")
        return
      }
      if (!pipe.admitted) {
        if (endpoint.unadmittedBytes + message.byteLength > ROUTE_UNADMITTED_BYTES_BOUND) {
          dropPipe(endpoint, id, pipe, ROUTE_PIPE_BACKLOG_CODE, "the route's waiting pipes carry too much", "the route's waiting pipes carry too much")
          return
        }
        pipe.unadmittedBytes += message.byteLength
        endpoint.unadmittedBytes += message.byteLength
      }
      pipe.toEndpoint += message.byteLength
      deliver(endpoint.socket, encodeChunk(id, message), () => loseEndpoint(endpoint))
    },
    text: (message) => {
      if (endpoint.pipes.get(id) !== pipe) return
      const acknowledged = parsePipeAck(message)
      if (acknowledged === undefined) {
        dropPipe(endpoint, id, pipe, ROUTE_MALFORMED_CODE, "a route pipe carries bytes and acknowledgements", "the phone spoke out of turn")
        return
      }
      pipe.toPhone = Math.max(0, pipe.toPhone - acknowledged)
      tellEndpoint(endpoint, { t: "pipe-ack", id, bytes: acknowledged })
    },
    closed: () => phoneLeft(endpoint, id, pipe),
  })

  const sweep = (): void => {
    const at = clock.now()
    for (const endpoint of [...endpoints.values()]) {
      if (at - endpoint.lastHeard > ROUTE_PONG_GRACE_MS) {
        dropEndpoint(endpoint, { code: ROUTE_SILENT_CODE, reason: "silent" })
      } else {
        try {
          endpoint.socket.ping()
        } catch (error) {
          options.report(`a route endpoint could not be pinged: ${messageOf(error)}`)
          loseEndpoint(endpoint)
        }
      }
    }
  }

  const keepSweeping = (): void => {
    if (sweepTimer !== undefined) return
    sweepTimer = clock.setTimeout(() => {
      sweepTimer = undefined
      try {
        sweep()
      } finally {
        if (endpoints.size > 0) keepSweeping()
      }
    }, ROUTE_PING_INTERVAL_MS)
  }

  const hold = (endpoint: Endpoint): void => {
    endpoints.set(endpoint.route, endpoint)
    options.remember(endpoint.socket, claimedFacts(endpoint))
    keepSweeping()
  }

  const dropEndpoint = (endpoint: Endpoint, closing: Closing): void => {
    if (endpoints.get(endpoint.route) === endpoint) endpoints.delete(endpoint.route)
    if (closing === "already-closed") options.remember(endpoint.socket, RETIRED)
    else retire(endpoint.socket, closing.code, closing.reason)
    const pipes = [...endpoint.pipes.values()]
    endpoint.pipes.clear()
    endpoint.unadmittedBytes = 0
    for (const pipe of pipes) retire(pipe.socket, ROUTE_ENDPOINT_AWAY_CODE, "the endpoint left")
  }

  const buildEndpoint = (socket: RouteSocket, facts: RouteEndpointFacts, announce: boolean): EndpointSession => {
    const route = facts.route
    let pending: { readonly nonce: string; readonly origin: string; readonly host: string } | undefined
    let endpoint: Endpoint | undefined
    let isEnded = false
    let queue: Promise<void> = Promise.resolve()
    let claimTimer: unknown

    const armClaim = (delayMs: number) => {
      const handle = clock.setTimeout(() => {
        claimTimers.delete(handle)
        claimTimer = undefined
        if (isEnded || endpoint !== undefined) return
        isEnded = true
        hangUp(socket, ROUTE_CLAIM_TIMEOUT_CODE, "the claim took too long")
      }, delayMs)
      claimTimer = handle
      claimTimers.add(handle)
    }

    const clearClaim = () => {
      if (claimTimer === undefined) return
      clock.clearTimeout(claimTimer)
      claimTimers.delete(claimTimer)
      claimTimer = undefined
    }

    if (facts.phase === "challenged") {
      pending = { nonce: facts.nonce, origin: facts.origin, host: facts.host }
      if (announce) deliver(socket, encodeRouteControl({ t: "challenge", nonce: facts.nonce }), () => malformed("the endpoint stopped taking frames"))
      options.remember(socket, facts)
      armClaim(Math.max(0, facts.deadline - clock.now()))
    } else {
      endpoint = {
        route,
        generation: facts.generation,
        socket,
        pipes: new Map(),
        nextPipe: facts.nextPipeId,
        lastHeard: facts.heardAt,
        unadmittedBytes: 0,
      }
      hold(endpoint)
    }

    const refuse = (reason: string, code: number) => {
      if (isEnded) return
      isEnded = true
      clearClaim()
      deliver(socket, encodeRouteControl({ t: "refused", reason }), () => {})
      hangUp(socket, code, reason)
    }

    function malformed(reason: string): void {
      if (isEnded) return
      isEnded = true
      clearClaim()
      hangUp(socket, ROUTE_MALFORMED_CODE, reason)
    }

    const register = (generation: string) => {
      const standing = endpoints.get(route)
      if (standing !== undefined) {
        deliver(standing.socket, encodeRouteControl({ t: "refused", reason: "replaced by a newer claim" }), () => {})
        dropEndpoint(standing, { code: ROUTE_REPLACED_CODE, reason: "replaced by a newer claim" })
      }
      const registered: Endpoint = {
        route,
        generation,
        socket,
        pipes: new Map(),
        nextPipe: 1,
        lastHeard: clock.now(),
        unadmittedBytes: 0,
      }
      endpoint = registered
      hold(registered)
      return registered
    }

    const closeFromEndpoint = (current: Endpoint, id: number, code: number, reason: string): void => {
      const pipe = current.pipes.get(id)
      if (pipe === undefined) return
      if (retire(pipe.socket, sendableCloseCode(code), sendableCloseReason(reason))) forgetPipe(current, id, pipe)
    }

    const receiveText = async (message: string): Promise<void> => {
      if (isEnded) return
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
        const isOwner = await verifyClaim(options.subtle, presented.host, route, presented.nonce, control)
        if (isEnded) return
        if (!isOwner) {
          refuse("the claim does not own this route", ROUTE_REFUSED_CODE)
          return
        }
        clearClaim()
        const registered = register(presented.nonce)
        deliver(socket, encodeRouteControl({
          t: "hello",
          origin: presented.origin,
          base: routeBase(route),
          version: options.build,
          doors: ["pipe"],
        }), () => loseEndpoint(registered))
        return
      }

      current.lastHeard = clock.now()
      const control = parseRouteControl(message)
      if (control === undefined) {
        malformed("a route endpoint speaks controls")
        return
      }
      if (control.t === "ping") {
        options.remember(socket, claimedFacts(current))
        tellEndpoint(current, { t: "pong", nonce: control.nonce })
        return
      }
      if (control.t === "pipe-close") {
        closeFromEndpoint(current, control.id, control.code, control.reason)
        return
      }
      if (control.t === "pipe-admitted") {
        const pipe = current.pipes.get(control.id)
        if (pipe === undefined || pipe.admitted) return
        pipe.admitted = true
        releaseUnadmitted(current, pipe)
        options.remember(pipe.socket, pipeFacts(current, control.id, true))
        return
      }
      if (control.t === "pipe-ack") {
        const pipe = current.pipes.get(control.id)
        if (pipe !== undefined) pipe.toEndpoint = Math.max(0, pipe.toEndpoint - control.bytes)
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
        if (isEnded) return
        const current = endpoint
        if (current === undefined) {
          malformed("the endpoint must claim first")
          return
        }
        current.lastHeard = clock.now()
        const chunk = decodeChunk(message)
        if (chunk === undefined) return
        const pipe = current.pipes.get(chunk.id)
        if (pipe === undefined) return
        if (pipe.toPhone + chunk.data.byteLength > ROUTE_PIPE_BACKLOG_BOUND) {
          dropPipe(current, chunk.id, pipe, ROUTE_PIPE_BACKLOG_CODE, "the phone stopped reading", "the phone stopped reading")
          return
        }
        pipe.toPhone += chunk.data.byteLength
        deliver(pipe.socket, chunk.data, () => phoneLeft(current, chunk.id, pipe))
      },
      heard: () => {
        const current = endpoint
        if (current !== undefined) current.lastHeard = clock.now()
      },
      closed: () => {
        isEnded = true
        clearClaim()
        if (endpoint !== undefined) dropEndpoint(endpoint, "already-closed")
        endpoint = undefined
      },
    }
  }

  const endpointOpened: RouteRelayCore["endpointOpened"] = (socket, route, address) =>
    buildEndpoint(socket, {
      role: "endpoint",
      route,
      phase: "challenged",
      nonce: base64UrlEncode(options.random(32)),
      deadline: clock.now() + ROUTE_CLAIM_GRACE_MS,
      origin: address.origin,
      host: address.host,
    }, true)

  const restoreEndpoint: RouteRelayCore["restoreEndpoint"] = (socket, facts) => buildEndpoint(socket, facts, false)

  const restorePipe: RouteRelayCore["restorePipe"] = (socket, facts) => {
    const endpoint = endpoints.get(facts.route)
    if (endpoint === undefined) return { refused: ROUTE_ENDPOINT_AWAY_CODE, reason: "no endpoint holds this route" }
    if (endpoint.generation !== facts.generation || endpoint.pipes.has(facts.id) || facts.id >= endpoint.nextPipe) {
      return { refused: ROUTE_ENDPOINT_AWAY_CODE, reason: "that pipe is not this route's" }
    }
    const pipe: Pipe = { socket, toPhone: 0, toEndpoint: 0, admitted: facts.admitted, unadmittedBytes: 0 }
    endpoint.pipes.set(facts.id, pipe)
    return pipeSession(endpoint, facts.id, pipe)
  }

  const pipeOpened: RouteRelayCore["pipeOpened"] = (socket, route) => {
    const endpoint = endpoints.get(route)
    if (endpoint === undefined) return { refused: ROUTE_ENDPOINT_AWAY_CODE, reason: "no endpoint holds this route" }
    let waiting = 0
    let oldest: [number, Pipe] | undefined
    for (const entry of endpoint.pipes) {
      if (!entry[1].admitted) {
        waiting += 1
        oldest ??= entry
      }
    }
    if (oldest !== undefined && waiting >= ROUTE_UNADMITTED_PIPES) {
      dropPipe(endpoint, oldest[0], oldest[1], ROUTE_PIPES_FULL_CODE, "a newer pipe is waiting to be admitted", "a newer pipe is waiting to be admitted")
    }
    if (endpoint.pipes.size >= ROUTE_PIPES_PER_ROUTE) {
      return { refused: ROUTE_PIPES_FULL_CODE, reason: "too many pipes on this route" }
    }
    const id = endpoint.nextPipe
    endpoint.nextPipe += 1
    const pipe: Pipe = { socket, toPhone: 0, toEndpoint: 0, admitted: false, unadmittedBytes: 0 }
    endpoint.pipes.set(id, pipe)
    options.remember(socket, pipeFacts(endpoint, id, false))
    options.remember(endpoint.socket, claimedFacts(endpoint))
    tellEndpoint(endpoint, { t: "pipe-open", id })
    return pipeSession(endpoint, id, pipe)
  }

  return {
    classify: (request) => classifyPath(new URL(request.url).pathname),
    endpointOpened,
    restoreEndpoint,
    restorePipe,
    pipeOpened,
    sweep,
    liveRoutes: () => [...endpoints.keys()],
    stop: () => {
      if (sweepTimer !== undefined) clock.clearTimeout(sweepTimer)
      sweepTimer = undefined
      for (const handle of claimTimers) clock.clearTimeout(handle)
      claimTimers.clear()
      for (const endpoint of [...endpoints.values()]) {
        for (const pipe of endpoint.pipes.values()) hangUp(pipe.socket, ROUTE_STOP_CODE, "relay stopping")
        endpoint.pipes.clear()
        hangUp(endpoint.socket, ROUTE_STOP_CODE, "relay stopping")
      }
      endpoints.clear()
    },
  }
}
