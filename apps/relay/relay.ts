
import { REQUEST_FRAME_BOUND } from "../../packages/protocol/src/request-limits"
import { ROUTE_MALFORMED_CODE } from "../../packages/protocol/src/route-relay-wire"
import { realTimers } from "../../packages/protocol/src/timers"
import { TEND_BUILD_ID } from "../../packages/protocol/src/wire-vocabulary"
import {
  createRelayCore,
  RELAY_HOSTS_PATH,
  RELAY_MACHINE_ENROLL_PATH,
  RELAY_PING_INTERVAL_MS,
  relayBrowserGuidance,
  type HomeSession,
  type PipeSession,
  type RelayCoreOptions,
  type Route,
} from "./relay-core"
import {
  createRouteRelayCore,
  routeBrowserGuidance,
  type EndpointSession as RouteEndpointSession,
  type PipeSession as RoutePipeSession,
  type RouteSocket,
} from "./route-relay-core"

type SocketData =
  | { kind: "home"; session?: HomeSession; request?: Request }
  | { kind: "pipe"; route: Route; session?: PipeSession }
  | { kind: "route-endpoint"; route: string; request: Request; session?: RouteEndpointSession }
  | { kind: "route-pipe"; route: string; session?: RoutePipeSession }

export type RelayOptions = RelayCoreOptions & {
  hostname?: string
  port?: number
  wait?: (ms: number) => Promise<void>
}

export const RELAY_STOP_GOODBYE_MS = 20
export const RELAY_STOP_BOUND_MS = 1_000

export type Relay = {
  readonly url: string
  readonly port: number
  connectedHomes(): readonly string[]
  stop(): Promise<void>
}

export const startRelay = (options: RelayOptions = {}): Relay => {
  const { hostname = "0.0.0.0", port = 7430, wait = Bun.sleep, ...coreOptions } = options
  const timers = coreOptions.timers ?? realTimers
  const core = createRelayCore(coreOptions)
  const routes = createRouteRelayCore({
    now: coreOptions.now ?? Date.now,
    timers,
    random: (count) => crypto.getRandomValues(new Uint8Array(count)),
    subtle: crypto.subtle,
    build: coreOptions.build ?? TEND_BUILD_ID,
    origin: (request) => {
      if (options.publicUrl !== undefined) return options.publicUrl.replace(/\/$/, "")
      const url = new URL(request.url)
      const proto = request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "")
      const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? url.host
      return `${proto}://${host}`
    },
    remember: () => {
    },
  })
  const routeSocket = (ws: Bun.ServerWebSocket<SocketData>): RouteSocket => ({
    send: (data) => {
      ws.send(data)
    },
    close: (code, reason) => {
      ws.close(code, reason)
    },
    buffered: () => ws.getBufferedAmount(),
    ping: () => {
      ws.ping()
    },
  })

  const server = Bun.serve<SocketData>({
    hostname,
    port,
    development: false,
    idleTimeout: 0,
    fetch(request, bunServer) {
      const place = routes.classify(request)
      if (place.kind === "endpoint") {
        return bunServer.upgrade(request, { data: { kind: "route-endpoint", route: place.route, request } satisfies SocketData })
          ? undefined
          : new Response("a route endpoint dials this door with a WebSocket", { status: 426 })
      }
      if (place.kind === "pipe") {
        return bunServer.upgrade(request, { data: { kind: "route-pipe", route: place.route } satisfies SocketData })
          ? undefined
          : new Response("a phone opens a route pipe with a WebSocket", { status: 426 })
      }
      if (place.kind === "page") return routeBrowserGuidance(request.method)
      const url = new URL(request.url)
      if (url.pathname === RELAY_HOSTS_PATH) {
        return bunServer.upgrade(request, { data: { kind: "home", request } satisfies SocketData })
          ? undefined
          : new Response("a home dials this door with a WebSocket", { status: 426 })
      }
      const route = core.routeOf(request)
      if (route === undefined && (url.pathname === "/" || url.pathname === "/health")) {
        return Response.json(
          { relay: "tend", homes: core.connectedHomes().length },
          { headers: { "cache-control": "no-store" } },
        )
      }
      const address = request.headers.get("fly-client-ip") ?? bunServer.requestIP(request)?.address ?? "unknown"
      if (url.pathname === RELAY_MACHINE_ENROLL_PATH) {
        return core.enrollMachine(request, address)
      }
      if (route === undefined) return new Response(null, { status: 404 })
      if (core.isPipeRoute(route)) {
        return bunServer.upgrade(request, { data: { kind: "pipe", route } satisfies SocketData })
          ? undefined
          : new Response("a phone opens a pipe with a WebSocket", { status: 426 })
      }
      if (request.method === "GET" || request.method === "HEAD") {
        return relayBrowserGuidance(request.method)
      }
      return new Response(null, { status: 404 })
    },
    websocket: {
      maxPayloadLength: REQUEST_FRAME_BOUND + 16 + 4,
      open(ws) {
        const data = ws.data
        if (data.kind === "route-pipe") {
          const opened = routes.pipeOpened(routeSocket(ws), data.route)
          if ("refused" in opened) {
            ws.close(opened.refused, opened.reason)
            return
          }
          data.session = opened
          return
        }
        if (data.kind === "route-endpoint") {
          data.session = routes.endpointOpened(routeSocket(ws), data.route, data.request)
          return
        }
        if (data.kind === "pipe") {
          const opened = core.pipeOpened(ws, data.route)
          if ("refused" in opened) {
            ws.close(opened.refused, opened.reason)
            return
          }
          data.session = opened
          return
        }
        data.session = core.homeOpened(ws, data.request)
      },
      message(ws, message) {
        const data = ws.data
        if (data.kind === "route-pipe") {
          if (typeof message === "string") ws.close(ROUTE_MALFORMED_CODE, "a route pipe carries bytes")
          else data.session?.bytes(new Uint8Array(message))
          return
        }
        if (data.kind === "route-endpoint") {
          const session = data.session
          if (session === undefined) return
          if (typeof message === "string") void session.text(message)
          else session.bytes(new Uint8Array(message))
          return
        }
        if (data.kind === "pipe") {
          if (typeof message === "string") ws.close(4400, "a pipe carries bytes")
          else data.session?.frame(new Uint8Array(message))
          return
        }
        const session = data.session
        if (session === undefined) return
        if (typeof message === "string") void session.control(message)
        else session.chunk(new Uint8Array(message))
      },
      pong(ws) {
        const data = ws.data
        if (data.kind === "home") {
          data.session?.heard()
          return
        }
        if (data.kind === "route-endpoint") data.session?.heard()
      },
      close(ws) {
        const data = ws.data
        if (data.kind === "pipe") {
          data.session?.closed()
          return
        }
        if (data.kind === "route-pipe") {
          data.session?.closed()
          return
        }
        if (data.kind === "route-endpoint") {
          data.session?.closed()
          return
        }
        data.session?.closed()
      },
    },
  })

  let pinger: unknown
  const armPinger = () => {
    pinger = timers.setTimeout(() => {
      try {
        core.sweep()
        routes.sweep()
      } finally {
        armPinger()
      }
    }, RELAY_PING_INTERVAL_MS)
  }
  armPinger()

  const livePort = server.port ?? port
  return {
    url: `http://${hostname}:${livePort}`,
    port: livePort,
    connectedHomes: () => core.connectedHomes(),
    stop: async () => {
      timers.clearTimeout(pinger)
      core.stop()
      routes.stop()
      await wait(RELAY_STOP_GOODBYE_MS)
      await Promise.race([server.stop(true), wait(RELAY_STOP_BOUND_MS)])
    },
  }
}
