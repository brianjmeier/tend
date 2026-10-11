import { DurableObject } from "cloudflare:workers"

import {
  parseRoutePath,
  ROUTE_MALFORMED_CODE,
  ROUTE_PING_INTERVAL_MS,
} from "../../packages/protocol/src/route-relay-wire"
import type { Timers } from "../../packages/protocol/src/timers"
import {
  createRouteRelayCore,
  hostOfRequest,
  relayBuildOf,
  routeBrowserGuidance,
  type EndpointSession,
  type PipeSession,
  type RouteEndpointFacts,
  type RoutePipeFacts,
  type RouteRelayCore,
  type RouteSocket,
  type RouteSocketFacts,
} from "./route-relay-core"

type Env = {
  ROUTES: DurableObjectNamespace
  TEND_RELAY_PUBLIC_URL?: string
  TEND_RELAY_BUILD?: string
}

type AttachedSocket = WebSocket & { readonly bufferedAmount?: number }

type Scheduled = { readonly at: number; run: () => void }

class AlarmTimers implements Timers {
  private nextId = 1
  private readonly scheduled = new Map<number, Scheduled>()

  constructor(
    private readonly storage: DurableObjectStorage,
    private readonly now: () => number,
  ) {}

  setTimeout(callback: () => void, delayMs: number): unknown {
    const id = this.nextId
    this.nextId += 1
    this.scheduled.set(id, { at: this.now() + delayMs, run: callback })
    this.arm()
    return id
  }

  clearTimeout(handle: unknown): void {
    if (typeof handle === "number") this.scheduled.delete(handle)
    this.arm()
  }

  async fire(): Promise<void> {
    const at = this.now()
    const due = [...this.scheduled.entries()].filter(([, entry]) => entry.at <= at)
    for (const [id, entry] of due) {
      this.scheduled.delete(id)
      entry.run()
    }
    this.arm()
  }

  private arm(): void {
    let earliest: number | undefined
    for (const entry of this.scheduled.values()) {
      if (earliest === undefined || entry.at < earliest) earliest = entry.at
    }
    if (earliest === undefined) {
      void this.storage.deleteAlarm()
      return
    }
    void this.storage.setAlarm(earliest)
  }
}

export class TendRouteDoor extends DurableObject<Env> {
  private readonly core: RouteRelayCore
  private readonly timers: AlarmTimers
  private readonly sessions = new Map<WebSocket, EndpointSession>()
  private readonly pipes = new Map<WebSocket, PipeSession>()
  private readonly raws = new Map<RouteSocket, WebSocket>()
  private pingScheduled = false

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    const publicUrl = env.TEND_RELAY_PUBLIC_URL
    if (publicUrl === undefined) {
      throw new Error("TEND_RELAY_PUBLIC_URL must name this relay's public origin")
    }
    const now = (): number => Date.now()
    this.timers = new AlarmTimers(ctx.storage, now)
    this.core = createRouteRelayCore({
      now,
      timers: this.timers,
      random: (count) => crypto.getRandomValues(new Uint8Array(count)),
      subtle: crypto.subtle,
      build: relayBuildOf(env.TEND_RELAY_BUILD),
      origin: () => publicUrl,
      claimHost: hostOfRequest,
      remember: (socket, facts) => {
        this.remembered(socket, facts)
      },
    })
    this.restore(ctx)
    this.schedulePing()
  }

  private remembered(socket: RouteSocket, facts: RouteSocketFacts): void {
    const ws = this.raws.get(socket)
    if (ws !== undefined) {
      try {
        ws.serializeAttachment(facts)
      } catch {
      }
    }
    if (facts.role === "endpoint") this.schedulePing()
  }

  private routeSocket(ws: WebSocket): RouteSocket {
    const socket: RouteSocket = {
      send: (data) => {
        ws.send(data)
      },
      close: (code, reason) => {
        ws.close(code, reason)
      },
      buffered: () => {
        const amount = (ws as AttachedSocket).bufferedAmount
        return typeof amount === "number" ? amount : 0
      },
    }
    this.raws.set(socket, ws)
    return socket
  }

  private restore(ctx: DurableObjectState): void {
    const endpoints: Array<{ ws: WebSocket; facts: RouteEndpointFacts }> = []
    const pipes: Array<{ ws: WebSocket; facts: RoutePipeFacts }> = []
    for (const ws of ctx.getWebSockets()) {
      const facts = ws.deserializeAttachment() as RouteSocketFacts | undefined
      if (facts !== undefined && facts.role === "endpoint") {
        endpoints.push({ ws, facts })
      } else if (facts !== undefined && facts.role === "pipe") {
        pipes.push({ ws, facts })
      }
    }
    for (const held of endpoints) {
      const state = held.facts.phase === "challenged"
        ? { phase: "challenged" as const, nonce: held.facts.nonce, deadline: held.facts.deadline, host: held.facts.host }
        : { phase: "claimed" as const, nextPipeId: held.facts.nextPipeId }
      this.sessions.set(held.ws, this.core.restoreEndpoint(this.routeSocket(held.ws), held.facts.route, state))
    }
    for (const held of pipes) {
      const session = this.core.restorePipe(this.routeSocket(held.ws), held.facts.route, held.facts.id)
      if ("refused" in session) {
        held.ws.close(session.refused, session.reason)
      } else {
        this.pipes.set(held.ws, session)
      }
    }
  }

  private schedulePing(): void {
    if (this.pingScheduled) return
    if (this.sessions.size === 0) return
    this.pingScheduled = true
    this.timers.setTimeout(() => {
      this.pingScheduled = false
      this.core.sweep()
      this.schedulePing()
    }, ROUTE_PING_INTERVAL_MS)
  }

  override async fetch(request: Request): Promise<Response> {
    const place = parseRoutePath(new URL(request.url).pathname)
    if (place === undefined) return new Response(null, { status: 404 })
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      if (place.door === "page") return routeBrowserGuidance(request.method)
      return new Response(null, { status: 426 })
    }
    const pair = new WebSocketPair()
    const server = pair[1]
    this.ctx.acceptWebSocket(server)
    if (place.door === "endpoint") {
      const session = this.core.endpointOpened(this.routeSocket(server), place.route, request)
      this.sessions.set(server, session)
      this.schedulePing()
    } else {
      const opened = this.core.pipeOpened(this.routeSocket(server), place.route)
      if ("refused" in opened) {
        server.close(opened.refused, opened.reason)
      } else {
        this.pipes.set(server, opened)
      }
    }
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const pipe = this.pipes.get(ws)
    if (pipe !== undefined) {
      if (typeof message === "string") {
        ws.close(ROUTE_MALFORMED_CODE, "a route pipe carries bytes")
        return
      }
      pipe.bytes(new Uint8Array(message))
      return
    }
    const session = this.sessions.get(ws)
    if (session === undefined) return
    if (typeof message === "string") {
      await session.text(message)
      return
    }
    session.bytes(new Uint8Array(message))
  }

  override async alarm(): Promise<void> {
    await this.timers.fire()
  }

  override webSocketClose(ws: WebSocket): void {
    this.forget(ws)
  }

  override webSocketError(ws: WebSocket): void {
    this.forget(ws)
  }

  private forget(ws: WebSocket): void {
    this.pipes.get(ws)?.closed()
    this.pipes.delete(ws)
    this.sessions.get(ws)?.closed()
    this.sessions.delete(ws)
    for (const [socket, raw] of this.raws) {
      if (raw === ws) this.raws.delete(socket)
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const place = parseRoutePath(url.pathname)
    if (place !== undefined) {
      return env.ROUTES.get(env.ROUTES.idFromName(place.route)).fetch(request)
    }
    if (url.pathname === "/" || url.pathname === "/health") {
      return Response.json({ relay: "tend" }, { headers: { "cache-control": "no-store" } })
    }
    return new Response(null, { status: 404 })
  },
}
