
import { DurableObject } from "cloudflare:workers"

import {
  RELAY_HOSTS_PATH,
  RELAY_MACHINE_ENROLL_PATH,
  relayBuildOf,
  relayBrowserGuidance,
  type HomeSession,
  type PipeSession,
  type RelayCore,
} from "./relay-core"
import { createWorkerDoorState, rememberWorkerPipe, type WorkerDoorState } from "./worker-door-state"
import { initializeWorkerHomeFenceMigration } from "./worker-home-fence"

type Env = {
  RELAY: DurableObjectNamespace
  TEND_RELAY_PUBLIC_URL?: string
  TEND_RELAY_DOMAIN?: string
  ALLOWED_HOMES?: string
  TEND_RELAY_HOME_FENCES?: string
  TEND_RELAY_HOME_FENCE_MIGRATION?: string
  TEND_RELAY_BUILD?: string
  TEND_RELAY_AUTH_GRACE_MS?: string
}

const DOOR = "the-door"
export class TendRelayDoor extends DurableObject<Env> {
  private readonly core: RelayCore
  private readonly sessions: Map<WebSocket, HomeSession>
  private readonly pipes: Map<WebSocket, PipeSession>
  private readonly door: WorkerDoorState<WebSocket>

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    const allowedHomes = env.TEND_RELAY_HOME_FENCE_MIGRATION === undefined ? env.ALLOWED_HOMES
      : initializeWorkerHomeFenceMigration(ctx.storage, env.TEND_RELAY_HOME_FENCES, env.TEND_RELAY_HOME_FENCE_MIGRATION, env.ALLOWED_HOMES)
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
      ...(allowedHomes === undefined
        ? {}
        : { allowedHomes }),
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
