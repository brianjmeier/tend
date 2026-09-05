/**
 * The Tend relay under Bun: how a phone reaches a home from anywhere.
 *
 * A home (a Mac's reading daemon) dials OUT and stays on one socket; a phone
 * speaks plain HTTPS to the relay, which hands each request down that socket
 * and streams the answer back — or opens a PIPE, a WebSocket the relay
 * carries to the home frame for frame and never reads: the seal
 * (src/seal.ts) is inside, and what the relay sees of a sealed line is
 * nothing. The relay remembers nothing: a home is known only while it is
 * connected, and its id is the routing key. On the page doors it reads the
 * bytes it carries (TLS ends here) — the vendors' posture; the pipe is the
 * end-to-end layer above that wire.
 *
 * Three doors:
 *   `wss://<relay>/hosts`                  — homes
 *   `https://<relay>/h/<hostId>/…`         — phones (path mode)
 *   `https://<hostId>.<domain>/…`          — phones (subdomain mode, when
 *                                            the deployment has a wildcard)
 *   `wss://<relay>/h/<hostId>/pipe`        — a phone's sealed line to its
 *                                            home, carried unread
 *
 * The mind — routing, frames, bounds, refusals — is `relay-core.ts`, shared
 * with the Cloudflare Worker in `worker.ts`.
 */

import { REQUEST_FRAME_BOUND } from "../../packages/protocol/src/request-limits"
import {
  createRelayCore,
  RELAY_AUTH_GRACE_MS,
  RELAY_HOSTS_PATH,
  RELAY_LOOKUP_PATH,
  RELAY_MACHINE_ENROLL_PATH,
  RELAY_PING_INTERVAL_MS,
  RELAY_REQUEST_BODY_BOUND,
  type HomeSession,
  type PipeSession,
  type RelayCoreOptions,
  type Route,
} from "./relay-core"

/** A socket on the hosts door (a home) or on a home's pipe door (a phone). */
type SocketData =
  | { kind: "home"; session?: HomeSession; request?: Request; authTimer?: ReturnType<typeof setTimeout> }
  | { kind: "pipe"; route: Route; session?: PipeSession }

export type RelayOptions = RelayCoreOptions & {
  hostname?: string
  port?: number
  /** Internal/runtime override; production keeps RELAY_AUTH_GRACE_MS. */
  authGraceMs?: number
}

export type Relay = {
  readonly url: string
  readonly port: number
  connectedHomes(): readonly string[]
  stop(): Promise<void>
}

export const startRelay = (options: RelayOptions = {}): Relay => {
  const { hostname = "0.0.0.0", port = 7430, authGraceMs, ...coreOptions } = options
  const core = createRelayCore(coreOptions)
  const authenticationGrace =
    authGraceMs !== undefined && Number.isFinite(authGraceMs) && authGraceMs >= 0
      ? authGraceMs
      : RELAY_AUTH_GRACE_MS

  const server = Bun.serve<SocketData>({
    hostname,
    port,
    development: false,
    idleTimeout: 0,
    maxRequestBodySize: RELAY_REQUEST_BODY_BOUND,
    fetch(request, bunServer) {
      const url = new URL(request.url)
      if (url.pathname === RELAY_HOSTS_PATH) {
        return bunServer.upgrade(request, { data: { kind: "home", request } satisfies SocketData })
          ? undefined
          : new Response("a home dials this door with a WebSocket", { status: 426 })
      }
      if (url.pathname === "/" || url.pathname === "/health") {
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
      const route = core.routeOf(request)
      if (route === undefined) return new Response(null, { status: 404 })
      if (core.isPipeRoute(route)) {
        return bunServer.upgrade(request, { data: { kind: "pipe", route } satisfies SocketData })
          ? undefined
          : new Response("a phone opens a pipe with a WebSocket", { status: 426 })
      }
      return core.carry(request, route, address)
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
        data.authTimer = setTimeout(() => {
          data.session?.expireAuthentication()
        }, authenticationGrace)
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
        if (data.authTimer !== undefined) clearTimeout(data.authTimer)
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
