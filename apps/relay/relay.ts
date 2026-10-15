import { messageOf } from "../../packages/protocol/src/errors"
import { REQUEST_FRAME_BOUND } from "../../packages/protocol/src/request-limits"
import { ROUTE_MALFORMED_CODE, ROUTE_PING_INTERVAL_MS } from "../../packages/protocol/src/route-relay-wire"
import type { Timers } from "../../packages/protocol/src/timers"
import {
  createRouteRelayCore,
  hostOfRequest,
  routeBrowserGuidance,
  type EndpointSession as RouteEndpointSession,
  type PipeSession as RoutePipeSession,
  type RouteSocket,
} from "./route-relay-core"

type SocketData =
  | { kind: "route-endpoint"; route: string; request: Request; session?: RouteEndpointSession }
  | { kind: "route-pipe"; route: string; session?: RoutePipeSession }

export type RelayOptions = {
  readonly hostname: string
  readonly port: number
  readonly now: () => number
  readonly timers: Timers
  readonly random: (count: number) => Uint8Array
  readonly build: string
  readonly publicUrl: string | null
  readonly wait: (ms: number) => Promise<void>
  readonly report: (line: string) => void
}

export const RELAY_STOP_GOODBYE_MS = 20
export const RELAY_STOP_BOUND_MS = 1_000

export type Relay = {
  readonly url: string
  readonly port: number
  liveRoutes(): readonly string[]
  stop(): Promise<void>
}

const originOf = (request: Request, publicUrl: string | null): string => {
  if (publicUrl !== null) return publicUrl.replace(/\/$/, "")
  const url = new URL(request.url)
  const proto = request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "")
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? url.host
  return `${proto}://${host}`
}

export const startRelay = (options: RelayOptions): Relay => {
  const publicHost = options.publicUrl === null ? null : new URL(options.publicUrl).host
  const routes = createRouteRelayCore({
    now: options.now,
    timers: options.timers,
    random: options.random,
    subtle: crypto.subtle,
    build: options.build,
    origin: (request) => originOf(request, options.publicUrl),
    claimHost: (request) => publicHost === null ? hostOfRequest(request) : publicHost,
    remember: () => {
    },
    report: options.report,
  })
  const routeSocket = (ws: Bun.ServerWebSocket<SocketData>): RouteSocket => ({
    send: (data) => {
      ws.send(data)
    },
    close: (code, reason) => {
      ws.close(code, reason)
    },
    ping: () => {
      ws.ping()
    },
  })

  const server = Bun.serve<SocketData>({
    hostname: options.hostname,
    port: options.port,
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
      const pathname = new URL(request.url).pathname
      if (pathname === "/" || pathname === "/health") {
        return Response.json(
          { relay: "tend", routes: routes.liveRoutes().length },
          { headers: { "cache-control": "no-store" } },
        )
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
        data.session = routes.endpointOpened(routeSocket(ws), data.route, data.request)
      },
      message(ws, message) {
        const data = ws.data
        if (data.kind === "route-pipe") {
          if (typeof message === "string") data.session?.text(message)
          else data.session?.bytes(new Uint8Array(message))
          return
        }
        const session = data.session
        if (session === undefined) return
        if (typeof message === "string") {
          session.text(message).catch((error: unknown) => {
            options.report(`a route endpoint's control could not be read: ${messageOf(error)}`)
            ws.close(ROUTE_MALFORMED_CODE, "the relay could not read that control")
          })
        } else session.bytes(new Uint8Array(message))
      },
      pong(ws) {
        const data = ws.data
        if (data.kind === "route-endpoint") data.session?.heard()
      },
      close(ws) {
        ws.data.session?.closed()
      },
    },
  })

  let pinger: unknown
  const armPinger = () => {
    pinger = options.timers.setTimeout(() => {
      try {
        routes.sweep()
      } finally {
        armPinger()
      }
    }, ROUTE_PING_INTERVAL_MS)
  }
  armPinger()

  const livePort = server.port ?? options.port
  return {
    url: `http://${options.hostname}:${livePort}`,
    port: livePort,
    liveRoutes: () => routes.liveRoutes(),
    stop: async () => {
      options.timers.clearTimeout(pinger)
      routes.stop()
      await options.wait(RELAY_STOP_GOODBYE_MS)
      await Promise.race([server.stop(true), options.wait(RELAY_STOP_BOUND_MS)])
    },
  }
}
