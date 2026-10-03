
import { REQUEST_FRAME_BOUND } from "../../packages/protocol/src/request-limits"
import { realTimers } from "../../packages/protocol/src/timers"
import {
  createRelayCore,
  RELAY_HOSTS_PATH,
  RELAY_LOOKUP_PATH,
  RELAY_MACHINE_ENROLL_PATH,
  RELAY_PING_INTERVAL_MS,
  relayBrowserGuidance,
  type HomeSession,
  type PipeSession,
  type RelayCoreOptions,
  type Route,
} from "./relay-core"

type SocketData =
  | { kind: "home"; session?: HomeSession; request?: Request }
  | { kind: "pipe"; route: Route; session?: PipeSession }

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

  const server = Bun.serve<SocketData>({
    hostname,
    port,
    development: false,
    idleTimeout: 0,
    fetch(request, bunServer) {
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
      if (url.pathname === RELAY_LOOKUP_PATH) return core.lookup(request, address)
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
        if (ws.data.kind === "home") ws.data.session?.heard()
      },
      close(ws) {
        const data = ws.data
        if (data.kind === "pipe") {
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
      await wait(RELAY_STOP_GOODBYE_MS)
      await Promise.race([server.stop(true), wait(RELAY_STOP_BOUND_MS)])
    },
  }
}
