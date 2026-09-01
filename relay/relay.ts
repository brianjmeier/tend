/**
 * The Tend relay under Bun: how a phone reaches a home from anywhere.
 *
 * A home (a Mac's reading daemon) dials OUT and stays on one socket; a phone
 * speaks plain HTTPS to the relay, which hands each request down that socket
 * and streams the answer back. The relay remembers nothing: a home is known
 * only while it is connected, and its id is the routing key. It reads the
 * bytes it carries (TLS ends here) — the vendors' posture; an end-to-end
 * layer above this wire is the named next arc, and nothing here would
 * change for it.
 *
 * Two doors:
 *   `wss://<relay>/hosts`                  — homes
 *   `https://<relay>/h/<hostId>/…`         — phones (path mode)
 *   `https://<hostId>.<domain>/…`          — phones (subdomain mode, when
 *                                            the deployment has a wildcard)
 *
 * The mind — routing, frames, bounds, refusals — is `relay-core.ts`, shared
 * with the Cloudflare Worker in `worker.ts`.
 */

import {
  createRelayCore,
  RELAY_AUTH_GRACE_MS,
  RELAY_HOSTS_PATH,
  RELAY_LOOKUP_PATH,
  RELAY_MACHINE_ENROLL_PATH,
  RELAY_PING_INTERVAL_MS,
  RELAY_REQUEST_BODY_BOUND,
  type HomeSession,
  type RelayCoreOptions,
} from "./relay-core"

type SocketData = { session?: HomeSession; request?: Request; authTimer?: ReturnType<typeof setTimeout> }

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
  const { hostname, port, authGraceMs, ...coreOptions } = options
  const core = createRelayCore(coreOptions)
  const authenticationGrace =
    authGraceMs !== undefined && Number.isFinite(authGraceMs) && authGraceMs >= 0
      ? authGraceMs
      : RELAY_AUTH_GRACE_MS

  const server = Bun.serve<SocketData>({
    hostname: hostname ?? "0.0.0.0",
    port: port ?? 7430,
    development: false,
    idleTimeout: 0,
    maxRequestBodySize: RELAY_REQUEST_BODY_BOUND,
    fetch(request, bunServer) {
      const url = new URL(request.url)
      if (url.pathname === RELAY_HOSTS_PATH) {
        return bunServer.upgrade(request, { data: { request } satisfies SocketData })
          ? undefined
          : new Response("a home dials this door with a WebSocket", { status: 426 })
      }
      if (url.pathname === "/" || url.pathname === "/health") {
        return Response.json(
          { relay: "tend", homes: core.connectedHomes().length },
          { headers: { "cache-control": "no-store" } },
        )
      }
      const address =
        request.headers.get("fly-client-ip") ??
        bunServer.requestIP(request)?.address ??
        "unknown"
      if (url.pathname === RELAY_LOOKUP_PATH) return core.lookup(request, address)
      if (url.pathname === RELAY_MACHINE_ENROLL_PATH) {
        return core.enrollMachine(request, address)
      }
      const route = core.routeOf(request)
      if (route === undefined) return new Response(null, { status: 404 })
      return core.carry(request, route, address)
    },
    websocket: {
      open(ws) {
        ws.data.session = core.homeOpened(ws, ws.data.request)
        ws.data.authTimer = setTimeout(() => {
          ws.data.session?.expireAuthentication()
        }, authenticationGrace)
      },
      message(ws, message) {
        const session = ws.data.session
        if (session === undefined) return
        if (typeof message === "string") void session.control(message)
        else session.chunk(new Uint8Array(message))
      },
      pong(ws) {
        ws.data.session?.heard()
      },
      close(ws) {
        if (ws.data.authTimer !== undefined) clearTimeout(ws.data.authTimer)
        ws.data.session?.closed()
      },
    },
  })

  /* Keepalive both ways: a home that stops answering pings is dropped, so
     a phone hears home-away instead of hanging. */
  const pinger = setInterval(() => core.sweep(), RELAY_PING_INTERVAL_MS)

  const livePort = server.port ?? port ?? 7430
  return {
    url: `http://${hostname ?? "0.0.0.0"}:${livePort}`,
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
