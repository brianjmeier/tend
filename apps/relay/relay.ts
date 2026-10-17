import type { Clock } from "../../packages/protocol/src/clock"
import { messageOf } from "../../packages/protocol/src/errors"
import { SEALED_FRAME_PAYLOAD_BOUND } from "../../packages/protocol/src/request-limits"
import { ROUTE_MALFORMED_CODE } from "../../packages/protocol/src/route-relay-wire"
import {
  answerRelayHttp,
  createRouteRelayCore,
  hostOfRequest,
  type EndpointAddress,
  type EndpointSession as RouteEndpointSession,
  type PipeSession as RoutePipeSession,
  type RoutePlace,
  type RouteSocket,
} from "./route-relay-core"

type SocketData =
  | { kind: "route-endpoint"; route: string; address: EndpointAddress; session?: RouteEndpointSession }
  | { kind: "route-pipe"; route: string; session?: RoutePipeSession }

export type RelayOptions = {
  readonly hostname: string
  readonly port: number
  readonly clock: Clock
  readonly random: (count: number) => Uint8Array
  readonly subtle: SubtleCrypto
  readonly build: string
  readonly publicUrl: string | null
  readonly wait: (ms: number) => Promise<void>
  readonly report: (line: string) => void
}

const RELAY_STOP_GOODBYE_MS = 20
const RELAY_STOP_BOUND_MS = 1_000

export type Relay = {
  readonly url: string
  readonly port: number
  liveRoutes(): readonly string[]
  stop(): Promise<void>
}

export const endpointAddressOf = (request: Request, publicUrl: string | null): EndpointAddress => {
  if (publicUrl !== null) return { origin: publicUrl.replace(/\/$/, ""), host: new URL(publicUrl).host }
  const url = new URL(request.url)
  const proto = request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "")
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? url.host
  return { origin: `${proto}://${host}`, host: hostOfRequest(request) }
}

const socketDataOf = (request: Request, place: RoutePlace, publicUrl: string | null): SocketData | undefined => {
  if (place.kind === "endpoint") return { kind: "route-endpoint", route: place.route, address: endpointAddressOf(request, publicUrl) }
  if (place.kind === "pipe") return { kind: "route-pipe", route: place.route }
  return undefined
}

export const startRelay = (options: RelayOptions): Relay => {
  const routes = createRouteRelayCore({
    clock: options.clock,
    random: options.random,
    subtle: options.subtle,
    build: options.build,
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
      const data = socketDataOf(request, routes.classify(request), options.publicUrl)
      if (data !== undefined && bunServer.upgrade(request, { data })) return undefined
      return answerRelayHttp(request, () => ({ relay: "tend", routes: routes.liveRoutes().length }))
    },
    websocket: {
      maxPayloadLength: SEALED_FRAME_PAYLOAD_BOUND,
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
        data.session = routes.endpointOpened(routeSocket(ws), data.route, data.address)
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

  const livePort = server.port ?? options.port
  return {
    url: `http://${options.hostname}:${livePort}`,
    port: livePort,
    liveRoutes: () => routes.liveRoutes(),
    stop: async () => {
      routes.stop()
      await options.wait(RELAY_STOP_GOODBYE_MS)
      await Promise.race([server.stop(true), options.wait(RELAY_STOP_BOUND_MS)])
    },
  }
}
