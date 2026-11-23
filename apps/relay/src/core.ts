import {
  ROUTE_CLAIM_GRACE_MS,
  ROUTE_CLAIM_TIMEOUT_CODE,
  ROUTE_CONTROL_FRAME_BOUND,
  ROUTE_ENDPOINT_AWAY_CODE,
  ROUTE_MALFORMED_CODE,
  ROUTE_NONCE_BYTES,
  ROUTE_PING_INTERVAL_MS,
  ROUTE_PIPE_BACKLOG_BOUND,
  ROUTE_PIPE_BACKLOG_CODE,
  ROUTE_PIPES_FULL_CODE,
  ROUTE_PIPES_PER_ROUTE,
  ROUTE_PONG_GRACE_MS,
  ROUTE_REFUSED_CODE,
  ROUTE_REPLACED_CODE,
  ROUTE_SILENT_CODE,
  ROUTE_UNADMITTED_BYTES_BOUND,
  ROUTE_UNADMITTED_PIPES,
  decodeChunk,
  encodeChunk,
  encodeRouteControl,
  parsePipeAck,
  parseRouteControl,
  parseRoutePath,
  routeBase,
  verifyClaim,
  type RouteControl,
} from "../../../packages/protocol/src/relay"
import { base64UrlOf } from "../../../packages/protocol/src/keys"
import { thrownWords, type Clock, type Cryptography, type Random, type Timers } from "../../../packages/world/src/index"

export type RelayClock = Timers & Pick<Clock, "now">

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

export type RouteSocketFacts = RouteEndpointFacts | RoutePipeFacts | { readonly role: "retired" }

export type RelayCoreOptions = {
  readonly clock: RelayClock
  readonly random: Random
  readonly crypto: Cryptography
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

export type PipeRefused = { readonly refused: number; readonly reason: string }

export type RelayCore = {
  endpointOpened(socket: RouteSocket, route: string, address: EndpointAddress): EndpointSession
  restoreEndpoint(socket: RouteSocket, facts: RouteEndpointFacts): EndpointSession
  pipeOpened(socket: RouteSocket, route: string): PipeSession | PipeRefused
  restorePipe(socket: RouteSocket, facts: RoutePipeFacts): PipeSession | PipeRefused
  sweep(): void
  liveRoutes(): readonly string[]
  stop(): void
}

const PIPE_CLOSED_CODE = 1000
const STOP_CODE = 1001
const CLOSE_REASON_BYTES = 123
const UNSENDABLE_CLOSE_CODES = new Set([1004, 1005, 1006, 1015])
const RETIRED: RouteSocketFacts = { role: "retired" }

const GUIDANCE_POLICY = "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; style-src 'unsafe-inline'"

const GUIDANCE = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Open Tend on your phone</title>
  <style>
    :root { color-scheme: light dark; font-family: system-ui, sans-serif; }
    body { min-height: 100vh; margin: 0; display: grid; place-items: center; }
    main { max-width: 24rem; padding: 2rem; text-align: center; }
  </style>
</head>
<body>
  <main>
    <h1>Open Tend on your phone</h1>
    <p>This link opens in the Tend app. Install it, then open the link again.</p>
  </main>
</body>
</html>
`

const guidance = (method: string): Response =>
  new Response(method === "HEAD" ? null : GUIDANCE, {
    status: 200,
    headers: {
      "cache-control": "no-store",
      "content-security-policy": GUIDANCE_POLICY,
      "content-type": "text/html; charset=utf-8",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
    },
  })

export const answerRelayHttp = (request: Request, health: () => Record<string, unknown>): Response => {
  const pathname = new URL(request.url).pathname
  const place = parseRoutePath(pathname)
  if (place?.door === "page") return guidance(request.method)
  if (place?.door === "endpoint") return new Response("a daemon dials its route's endpoint with a WebSocket", { status: 426 })
  if (place?.door === "pipe") return new Response("a phone opens a route's pipe with a WebSocket", { status: 426 })
  if (pathname === "/" || pathname === "/health") return Response.json(health(), { headers: { "cache-control": "no-store" } })
  return new Response(null, { status: 404 })
}

const encoder = new TextEncoder()

const sendableCloseCode = (code: number): number => (UNSENDABLE_CLOSE_CODES.has(code) || (code > 1015 && code < 3000) ? PIPE_CLOSED_CODE : code)

const sendableCloseReason = (reason: string): string => {
  let kept = ""
  let used = 0
  for (const letter of reason) {
    used += encoder.encode(letter).length
    if (used > CLOSE_REASON_BYTES) return kept
    kept += letter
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

export const createRelayCore = (options: RelayCoreOptions): RelayCore => {
  const { clock } = options
  const endpoints = new Map<string, Endpoint>()
  const claimTimers = new Set<unknown>()
  let sweepTimer: unknown = null

  const hangUp = (socket: RouteSocket, code: number, reason: string): boolean => {
    try {
      socket.close(code, reason)
      return true
    } catch (error) {
      options.report(`a route socket was already gone when it was closed ${code} (${reason}): ${thrownWords(error)}`)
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
      options.report(`a route socket stopped taking frames: ${thrownWords(error)}`)
      lost()
    }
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

  const loseEndpoint = (endpoint: Endpoint): void => dropEndpoint(endpoint, { code: STOP_CODE, reason: "the endpoint stopped taking frames" })

  const tellEndpoint = (endpoint: Endpoint, control: RouteControl): void => deliver(endpoint.socket, encodeRouteControl(control), () => loseEndpoint(endpoint))

  const releaseUnadmitted = (endpoint: Endpoint, pipe: Pipe): void => {
    endpoint.unadmittedBytes -= pipe.unadmittedBytes
    pipe.unadmittedBytes = 0
  }

  const forgetPipe = (endpoint: Endpoint, id: number, pipe: Pipe): void => {
    endpoint.pipes.delete(id)
    releaseUnadmitted(endpoint, pipe)
  }

  const dropPipe = (endpoint: Endpoint, id: number, pipe: Pipe, code: number, reason: string): void => {
    forgetPipe(endpoint, id, pipe)
    retire(pipe.socket, code, reason)
    tellEndpoint(endpoint, { t: "pipe-close", id, code: PIPE_CLOSED_CODE, reason })
  }

  const phoneLeft = (endpoint: Endpoint, id: number, pipe: Pipe): void => {
    if (endpoint.pipes.get(id) !== pipe) return
    forgetPipe(endpoint, id, pipe)
    tellEndpoint(endpoint, { t: "pipe-close", id, code: PIPE_CLOSED_CODE, reason: "the phone left" })
  }

  const claimedFacts = (endpoint: Endpoint): RouteSocketFacts => ({
    role: "endpoint",
    route: endpoint.route,
    phase: "claimed",
    generation: endpoint.generation,
    nextPipeId: endpoint.nextPipe,
    heardAt: endpoint.lastHeard,
  })

  const pipeFacts = (endpoint: Endpoint, id: number, admitted: boolean): RoutePipeFacts => ({ role: "pipe", route: endpoint.route, generation: endpoint.generation, id, admitted })

  const pipeSession = (endpoint: Endpoint, id: number, pipe: Pipe): PipeSession => ({
    bytes: (message) => {
      if (endpoint.pipes.get(id) !== pipe) return
      if (pipe.toEndpoint + message.length > ROUTE_PIPE_BACKLOG_BOUND) {
        dropPipe(endpoint, id, pipe, ROUTE_PIPE_BACKLOG_CODE, "the endpoint stopped reading")
        return
      }
      if (!pipe.admitted && endpoint.unadmittedBytes + message.length > ROUTE_UNADMITTED_BYTES_BOUND) {
        dropPipe(endpoint, id, pipe, ROUTE_PIPE_BACKLOG_CODE, "the route's waiting pipes carry too much")
        return
      }
      if (!pipe.admitted) {
        pipe.unadmittedBytes += message.length
        endpoint.unadmittedBytes += message.length
      }
      pipe.toEndpoint += message.length
      deliver(endpoint.socket, encodeChunk(id, message), () => loseEndpoint(endpoint))
    },
    text: (message) => {
      if (endpoint.pipes.get(id) !== pipe) return
      const acknowledged = parsePipeAck(message)
      if (acknowledged === null) {
        forgetPipe(endpoint, id, pipe)
        retire(pipe.socket, ROUTE_MALFORMED_CODE, "a route pipe carries bytes and acknowledgements")
        tellEndpoint(endpoint, { t: "pipe-close", id, code: PIPE_CLOSED_CODE, reason: "the phone spoke out of turn" })
        return
      }
      pipe.toPhone = Math.max(0, pipe.toPhone - acknowledged)
      tellEndpoint(endpoint, { t: "pipe-ack", id, bytes: acknowledged })
    },
    closed: () => phoneLeft(endpoint, id, pipe),
  })

  const pingOrLose = (endpoint: Endpoint): void => {
    try {
      endpoint.socket.ping()
    } catch (error) {
      options.report(`a route endpoint could not be pinged: ${thrownWords(error)}`)
      loseEndpoint(endpoint)
    }
  }

  const sweep = (): void => {
    const at = clock.now()
    for (const endpoint of [...endpoints.values()]) {
      if (at - endpoint.lastHeard > ROUTE_PONG_GRACE_MS) dropEndpoint(endpoint, { code: ROUTE_SILENT_CODE, reason: "silent" })
      else pingOrLose(endpoint)
    }
  }

  const keepSweeping = (): void => {
    if (sweepTimer !== null) return
    sweepTimer = clock.setTimeout(() => {
      sweepTimer = null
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

  const buildEndpoint = (socket: RouteSocket, facts: RouteEndpointFacts, announce: boolean): EndpointSession => {
    const route = facts.route
    let pending: { readonly nonce: string; readonly origin: string; readonly host: string } | null = null
    let endpoint: Endpoint | null = null
    let isEnded = false
    let queue: Promise<void> = Promise.resolve()
    let claimTimer: unknown = null

    const clearClaim = (): void => {
      if (claimTimer === null) return
      clock.clearTimeout(claimTimer)
      claimTimers.delete(claimTimer)
      claimTimer = null
    }

    const end = (): boolean => {
      if (isEnded) return false
      isEnded = true
      clearClaim()
      return true
    }

    const malformed = (reason: string): void => {
      if (end()) hangUp(socket, ROUTE_MALFORMED_CODE, reason)
    }

    const refuse = (reason: string): void => {
      if (!end()) return
      deliver(socket, encodeRouteControl({ t: "refused", reason }), () => {})
      hangUp(socket, ROUTE_REFUSED_CODE, reason)
    }

    const armClaim = (delayMs: number): void => {
      const handle = clock.setTimeout(() => {
        claimTimers.delete(handle)
        claimTimer = null
        if (endpoint === null && end()) hangUp(socket, ROUTE_CLAIM_TIMEOUT_CODE, "the claim took too long")
      }, delayMs)
      claimTimer = handle
      claimTimers.add(handle)
    }

    const register = (generation: string): Endpoint => {
      const standing = endpoints.get(route)
      if (standing !== undefined) {
        deliver(standing.socket, encodeRouteControl({ t: "refused", reason: "replaced by a newer claim" }), () => {})
        dropEndpoint(standing, { code: ROUTE_REPLACED_CODE, reason: "replaced by a newer claim" })
      }
      const registered: Endpoint = { route, generation, socket, pipes: new Map(), nextPipe: 1, lastHeard: clock.now(), unadmittedBytes: 0 }
      endpoint = registered
      hold(registered)
      return registered
    }

    const claim = async (message: string): Promise<void> => {
      const control = parseRouteControl(message)
      const presented = pending
      pending = null
      if (control?.t !== "claim" || presented === null) {
        malformed("the endpoint must claim first")
        return
      }
      const owns = await verifyClaim(options.crypto, presented.host, route, presented.nonce, control)
      if (isEnded) return
      if (!owns) {
        refuse("the claim does not own this route")
        return
      }
      clearClaim()
      const registered = register(presented.nonce)
      deliver(socket, encodeRouteControl({ t: "hello", origin: presented.origin, base: routeBase(route) }), () => loseEndpoint(registered))
    }

    const closeFromEndpoint = (current: Endpoint, id: number, code: number, reason: string): void => {
      const pipe = current.pipes.get(id)
      if (pipe !== undefined && retire(pipe.socket, sendableCloseCode(code), sendableCloseReason(reason))) forgetPipe(current, id, pipe)
    }

    const admit = (current: Endpoint, id: number): void => {
      const pipe = current.pipes.get(id)
      if (pipe === undefined || pipe.admitted) return
      pipe.admitted = true
      releaseUnadmitted(current, pipe)
      options.remember(pipe.socket, pipeFacts(current, id, true))
    }

    const acknowledge = (current: Endpoint, id: number, bytes: number): void => {
      const pipe = current.pipes.get(id)
      if (pipe !== undefined) pipe.toEndpoint = Math.max(0, pipe.toEndpoint - bytes)
    }

    const control = (current: Endpoint, message: string): void => {
      current.lastHeard = clock.now()
      const heard = parseRouteControl(message)
      if (heard?.t === "ping") {
        options.remember(socket, claimedFacts(current))
        tellEndpoint(current, { t: "pong", nonce: heard.nonce })
      } else if (heard?.t === "pipe-close") closeFromEndpoint(current, heard.id, heard.code, heard.reason)
      else if (heard?.t === "pipe-admitted") admit(current, heard.id)
      else if (heard?.t === "pipe-ack") acknowledge(current, heard.id, heard.bytes)
      else malformed("a route endpoint speaks controls")
    }

    const receiveText = async (message: string): Promise<void> => {
      if (isEnded) return
      if (message.length > ROUTE_CONTROL_FRAME_BOUND) malformed("a route frame is too large")
      else if (endpoint === null) await claim(message)
      else control(endpoint, message)
    }

    if (facts.phase === "challenged") {
      pending = { nonce: facts.nonce, origin: facts.origin, host: facts.host }
      if (announce) deliver(socket, encodeRouteControl({ t: "challenge", nonce: facts.nonce }), () => malformed("the endpoint stopped taking frames"))
      options.remember(socket, facts)
      armClaim(Math.max(0, facts.deadline - clock.now()))
    } else {
      endpoint = { route, generation: facts.generation, socket, pipes: new Map(), nextPipe: facts.nextPipeId, lastHeard: facts.heardAt, unadmittedBytes: 0 }
      hold(endpoint)
    }

    return {
      text: (message) => {
        queue = queue.then(() => receiveText(message))
        return queue
      },
      bytes: (message) => {
        if (isEnded) return
        const current = endpoint
        if (current === null) {
          malformed("the endpoint must claim first")
          return
        }
        current.lastHeard = clock.now()
        const chunk = decodeChunk(message)
        const pipe = chunk === null ? undefined : current.pipes.get(chunk.id)
        if (chunk === null || pipe === undefined) return
        if (pipe.toPhone + chunk.data.length > ROUTE_PIPE_BACKLOG_BOUND) {
          dropPipe(current, chunk.id, pipe, ROUTE_PIPE_BACKLOG_CODE, "the phone stopped reading")
          return
        }
        pipe.toPhone += chunk.data.length
        deliver(pipe.socket, chunk.data, () => phoneLeft(current, chunk.id, pipe))
      },
      heard: () => {
        if (endpoint !== null) endpoint.lastHeard = clock.now()
      },
      closed: () => {
        isEnded = true
        clearClaim()
        if (endpoint !== null) dropEndpoint(endpoint, "already-closed")
        endpoint = null
      },
    }
  }

  const nonce = (): string => {
    const drawn = new Uint8Array(ROUTE_NONCE_BYTES)
    options.random.fill(drawn)
    return base64UrlOf(drawn)
  }

  return {
    endpointOpened: (socket, route, address) =>
      buildEndpoint(socket, { role: "endpoint", route, phase: "challenged", nonce: nonce(), deadline: clock.now() + ROUTE_CLAIM_GRACE_MS, origin: address.origin, host: address.host }, true),
    restoreEndpoint: (socket, facts) => buildEndpoint(socket, facts, false),
    pipeOpened: (socket, route) => {
      const endpoint = endpoints.get(route)
      if (endpoint === undefined) return { refused: ROUTE_ENDPOINT_AWAY_CODE, reason: "no endpoint holds this route" }
      const waiting = [...endpoint.pipes].filter(([, pipe]) => !pipe.admitted)
      const oldest = waiting[0]
      if (oldest !== undefined && waiting.length >= ROUTE_UNADMITTED_PIPES) dropPipe(endpoint, oldest[0], oldest[1], ROUTE_PIPES_FULL_CODE, "a newer pipe is waiting to be admitted")
      if (endpoint.pipes.size >= ROUTE_PIPES_PER_ROUTE) return { refused: ROUTE_PIPES_FULL_CODE, reason: "too many pipes on this route" }
      const id = endpoint.nextPipe
      endpoint.nextPipe += 1
      const pipe: Pipe = { socket, toPhone: 0, toEndpoint: 0, admitted: false, unadmittedBytes: 0 }
      endpoint.pipes.set(id, pipe)
      options.remember(socket, pipeFacts(endpoint, id, false))
      options.remember(endpoint.socket, claimedFacts(endpoint))
      tellEndpoint(endpoint, { t: "pipe-open", id })
      return pipeSession(endpoint, id, pipe)
    },
    restorePipe: (socket, facts) => {
      const endpoint = endpoints.get(facts.route)
      if (endpoint === undefined) return { refused: ROUTE_ENDPOINT_AWAY_CODE, reason: "no endpoint holds this route" }
      if (endpoint.generation !== facts.generation || endpoint.pipes.has(facts.id) || facts.id >= endpoint.nextPipe) {
        return { refused: ROUTE_ENDPOINT_AWAY_CODE, reason: "that pipe is not this route's" }
      }
      const pipe: Pipe = { socket, toPhone: 0, toEndpoint: 0, admitted: facts.admitted, unadmittedBytes: 0 }
      endpoint.pipes.set(facts.id, pipe)
      return pipeSession(endpoint, facts.id, pipe)
    },
    sweep,
    liveRoutes: () => [...endpoints.keys()],
    stop: () => {
      if (sweepTimer !== null) clock.clearTimeout(sweepTimer)
      sweepTimer = null
      for (const handle of claimTimers) clock.clearTimeout(handle)
      claimTimers.clear()
      for (const endpoint of endpoints.values()) {
        for (const pipe of endpoint.pipes.values()) hangUp(pipe.socket, STOP_CODE, "relay stopping")
        endpoint.pipes.clear()
        hangUp(endpoint.socket, STOP_CODE, "relay stopping")
      }
      endpoints.clear()
    },
  }
}
