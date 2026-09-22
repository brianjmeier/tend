/**
 * The Tend relay on Cloudflare Workers: the same doors, the same frames,
 * the same refusals as `relay.ts`, held by one Durable Object.
 *
 * One object holds every home's socket through the Hibernation API: while
 * nothing is in flight the object sleeps and pays nothing, the sockets stay
 * connected at Cloudflare's edge, and a phone pipe wakes it. The
 * home a socket belongs to rides the socket itself (`serializeAttachment`),
 * so a nap forgets no home — and a phone's pipe rides its own socket the
 * same way, so a nap forgets no pipe either.
 *
 * Not carried over from Bun: the relay-initiated protocol ping (the runtime
 * has no `ping()`); a dead home is learnt when its socket closes, and the
 * home redials on its own ladder either way.
 */

import { DurableObject } from "cloudflare:workers"

import {
  RELAY_HOSTS_PATH,
  RELAY_LOOKUP_PATH,
  RELAY_MACHINE_ENROLL_PATH,
  relayBuildOf,
  relayBrowserGuidance,
  type HomeSession,
  type PipeSession,
  type RelayCore,
} from "./relay-core"
import { createWorkerDoorState, rememberWorkerPipe, type WorkerDoorState } from "./worker-door-state"

type Env = {
  RELAY: DurableObjectNamespace
  /** How phones reach this relay (`https://tend-relay.<account>.workers.dev`);
   *  derived from each request when unset. */
  TEND_RELAY_PUBLIC_URL?: string
  TEND_RELAY_DOMAIN?: string
  ALLOWED_HOMES?: string
  TEND_RELAY_HOME_FENCES?: string
  /** The deploy's stamp (`wrangler deploy --var TEND_RELAY_BUILD:<commit>`),
   *  said in every hello as `<version>+<stamp>`. */
  TEND_RELAY_BUILD?: string
  /** A test runtime's shorter unauthenticated-socket grace (milliseconds);
   *  a deploy leaves it unset and keeps `RELAY_AUTH_GRACE_MS`. */
  TEND_RELAY_AUTH_GRACE_MS?: string
}

/** Every home dials the one door, so one object is the whole relay. */
const DOOR = "the-door"
export class TendRelayDoor extends DurableObject<Env> {
  private readonly core: RelayCore
  private readonly sessions: Map<WebSocket, HomeSession>
  /** The phones piped through this object, by their socket — restored
   *  after a nap the same way the endpoints are. */
  private readonly pipes: Map<WebSocket, PipeSession>
  /** Pending auth deadlines and the alarm that wakes for the earliest. */
  private readonly door: WorkerDoorState<WebSocket>

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    const state = createWorkerDoorState({
      storage: ctx.storage,
      getWebSockets: () => ctx.getWebSockets(),
      alarm: {
        setAlarm: (scheduledTime) => ctx.storage.setAlarm(scheduledTime),
        deleteAlarm: () => ctx.storage.deleteAlarm(),
      },
    }, {
      ...(env.TEND_RELAY_PUBLIC_URL === undefined
        ? {}
        : { publicUrl: env.TEND_RELAY_PUBLIC_URL }),
      ...(env.TEND_RELAY_DOMAIN === undefined
        ? {}
        : { domain: env.TEND_RELAY_DOMAIN }),
      ...(env.ALLOWED_HOMES === undefined
        ? {}
        : { allowedHomes: env.ALLOWED_HOMES }),
      ...(env.TEND_RELAY_HOME_FENCES === undefined
        ? {}
        : { homeFenceMode: env.TEND_RELAY_HOME_FENCES }),
      build: relayBuildOf(env.TEND_RELAY_BUILD),
      ...(env.TEND_RELAY_AUTH_GRACE_MS === undefined
        ? {}
        : { authGraceMs: Number(env.TEND_RELAY_AUTH_GRACE_MS) }),
    })
    this.door = state
    this.core = state.core
    this.sessions = state.sessions
    this.pipes = state.pipes
  }

  /** A door only a WebSocket may enter: the object keeps the server half
   *  (so it survives a nap) and the client half goes back with the 101. */
  private upgrade(request: Request, refusal: string, opened: (server: WebSocket) => void): Response {
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return new Response(refusal, { status: 426 })
    }
    const pair = new WebSocketPair()
    this.ctx.acceptWebSocket(pair[1])
    opened(pair[1])
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === RELAY_HOSTS_PATH) {
      return this.upgrade(request, "a home dials this door with a WebSocket", (server) => {
        this.sessions.set(server, this.core.homeOpened(server, request))
      })
    }
    const route = this.core.routeOf(request)
    if (route === undefined && (url.pathname === "/" || url.pathname === "/health")) {
      return Response.json(
        { relay: "tend", homes: this.core.connectedHomes().length },
        { headers: { "cache-control": "no-store" } },
      )
    }
    if (url.pathname === RELAY_LOOKUP_PATH) {
      return this.core.lookup(request, request.headers.get("cf-connecting-ip") ?? "unknown")
    }
    if (url.pathname === RELAY_MACHINE_ENROLL_PATH) {
      return this.core.enrollMachine(
        request,
        request.headers.get("cf-connecting-ip") ?? "unknown",
      )
    }
    if (route === undefined) return new Response(null, { status: 404 })
    if (this.core.isPipeRoute(route)) {
      return this.upgrade(request, "a phone opens a pipe with a WebSocket", (server) => {
        const pipe = this.core.pipeOpened(server, route)
        if ("refused" in pipe) {
          server.close(pipe.refused, pipe.reason)
          return
        }
        rememberWorkerPipe(server, pipe)
        this.pipes.set(server, pipe)
      })
    }
    if (request.method === "GET" || request.method === "HEAD") {
      return relayBrowserGuidance(request.method)
    }
    return new Response(null, { status: 404 })
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const pipe = this.pipes.get(ws)
    if (pipe !== undefined) {
      if (typeof message === "string") ws.close(4400, "a pipe carries bytes")
      else pipe.frame(new Uint8Array(message))
      return
    }
    const held = this.sessions.get(ws)
    if (held === undefined) {
      ws.close(4401, "auth first")
      return
    }
    if (typeof message === "string") {
      await held.control(message)
      return
    }
    held.chunk(new Uint8Array(message))
  }

  /** The one alarm: expire only due pending sockets, then rearm for the
   *  earliest survivor. A rearm failure propagates so the runtime retries
   *  the alarm; an adopted or authenticated socket is never due. No
   *  `waitUntil` is needed — it has no effect in a Durable Object, which
   *  stays active while a storage write is pending. */
  override async alarm(): Promise<void> {
    await this.door.expireDue(Date.now())
  }

  override webSocketClose(ws: WebSocket): void {
    this.pipes.get(ws)?.closed()
    this.pipes.delete(ws)
    this.sessions.get(ws)?.closed()
    this.sessions.delete(ws)
    this.door.forgotten(ws)
  }

  override webSocketError(ws: WebSocket): void {
    this.pipes.get(ws)?.closed()
    this.pipes.delete(ws)
    this.sessions.get(ws)?.closed()
    this.sessions.delete(ws)
    this.door.forgotten(ws)
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const door = env.RELAY.get(env.RELAY.idFromName(DOOR))
    return door.fetch(request)
  },
}
