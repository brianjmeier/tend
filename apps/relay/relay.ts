/**
 * The Tend relay under Bun: how an app reaches an endpoint from anywhere.
 *
 * A home (a Mac's reading daemon) dials OUT and stays on one socket; a phone
 * opens a PIPE, a WebSocket the relay carries to the endpoint frame for frame
 * and never reads. The seal is inside that pipe.
 *
 * Doors:
 *   `wss://<relay>/hosts`                  — homes
 *   `wss://<relay>/h/<hostId>/pipe`        — a phone's sealed line to its
 *                                            home, carried unread
 *
 * The mind — routing, frames, bounds, refusals — is `relay-core.ts`, shared
 * with the Cloudflare Worker in `worker.ts`.
 */

import { REQUEST_FRAME_BOUND } from "../../packages/protocol/src/request-limits"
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

/** A socket on the hosts door (a home) or on a home's pipe door (a phone). */
type SocketData =
  | { kind: "home"; session?: HomeSession; request?: Request }
  | { kind: "pipe"; route: Route; session?: PipeSession }

export type RelayOptions = RelayCoreOptions & {
  hostname?: string
  port?: number
}

export type Relay = {
  readonly url: string
  readonly port: number
  connectedHomes(): readonly string[]
  stop(): Promise<void>
}

export const startRelay = (options: RelayOptions = {}): Relay => {
  const { hostname = "0.0.0.0", port = 7430, ...coreOptions } = options
  /* The core arms the authentication grace itself, for this runtime and
     the Worker alike. */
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
      // A sealed upload control, AEAD tag, and relay request-id prefix.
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
          /* A pipe carries binary only; a text frame is not the seal's. */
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

  /* Keepalive both ways: a home that stops answering pings is dropped, so
     a phone hears home-away instead of hanging. */
  const pinger = setInterval(() => core.sweep(), RELAY_PING_INTERVAL_MS)

  const livePort = server.port ?? port
  return {
    url: `http://${hostname}:${livePort}`,
    port: livePort,
    connectedHomes: () => core.connectedHomes(),
    stop: async () => {
      clearInterval(pinger)
      core.stop()
      /* Bun 1.3's stop(true) does not settle while a WebSocket it just
         closed is still winding down; the sockets are told first, and the
         wait is bounded — a stopping relay owes nobody a long goodbye. */
      await Bun.sleep(20)
      await Promise.race([server.stop(true), Bun.sleep(1_000)])
    },
  }
}
