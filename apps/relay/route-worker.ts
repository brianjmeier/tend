import { DurableObject } from "cloudflare:workers"

import { messageOf } from "../../packages/protocol/src/errors"
import { parseRoutePath } from "../../packages/protocol/src/route-relay-wire"
import { realClock } from "../../packages/protocol/src/timers"
import { AlarmTimers } from "./route-alarm"
import {
  answerRelayHttp,
  createRouteRelayCore,
  hostOfRequest,
  relayBuildOf,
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

const report = (line: string): void => {
  console.error(`[tend relay] ${line}`)
}

const WORKER_HEALTH = { relay: "tend" }

export class TendRouteDoor extends DurableObject<Env> {
  private readonly core: RouteRelayCore
  private readonly timers: AlarmTimers
  private readonly publicUrl: string
  private readonly sessions = new Map<WebSocket, EndpointSession>()
  private readonly pipes = new Map<WebSocket, PipeSession>()
  private readonly raws = new Map<RouteSocket, WebSocket>()
  private readonly routeSockets = new Map<WebSocket, RouteSocket>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    const publicUrl = env.TEND_RELAY_PUBLIC_URL
    if (publicUrl === undefined) {
      throw new Error("TEND_RELAY_PUBLIC_URL must name this relay's public origin")
    }
    this.publicUrl = publicUrl
    this.timers = new AlarmTimers(ctx.storage, realClock.now, () => { this.core.sweep() }, (error) => {
      report(`the route's alarm could not be scheduled: ${messageOf(error)}`)
    })
    this.core = createRouteRelayCore({
      clock: this.timers,
      random: (count) => crypto.getRandomValues(new Uint8Array(count)),
      subtle: crypto.subtle,
      build: relayBuildOf(env.TEND_RELAY_BUILD),
      remember: (socket, facts) => {
        this.remembered(socket, facts)
      },
      report,
    })
    this.restore(ctx)
  }

  private remembered(socket: RouteSocket, facts: RouteSocketFacts): void {
    const ws = this.raws.get(socket)
    if (ws === undefined) return
    try {
      ws.serializeAttachment(facts)
    } catch (error) {
      report(`a route socket's ${facts.role} facts could not be kept: ${messageOf(error)}`)
    }
  }

  private routeSocket(ws: WebSocket): RouteSocket {
    const socket: RouteSocket = {
      send: (data) => {
        ws.send(data)
      },
      close: (code, reason) => {
        ws.close(code, reason)
      },
      ping: () => {
      },
    }
    this.raws.set(socket, ws)
    this.routeSockets.set(ws, socket)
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
      this.sessions.set(held.ws, this.core.restoreEndpoint(this.routeSocket(held.ws), held.facts))
    }
    for (const held of pipes) {
      const session = this.core.restorePipe(this.routeSocket(held.ws), held.facts)
      if ("refused" in session) {
        held.ws.close(session.refused, session.reason)
      } else {
        this.pipes.set(held.ws, session)
      }
    }
  }

  override async fetch(request: Request): Promise<Response> {
    const place = parseRoutePath(new URL(request.url).pathname)
    if (place === undefined || place.door === "page" || request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return answerRelayHttp(request, () => WORKER_HEALTH)
    }
    const pair = new WebSocketPair()
    const server = pair[1]
    this.ctx.acceptWebSocket(server)
    if (place.door === "endpoint") {
      const session = this.core.endpointOpened(this.routeSocket(server), place.route, {
        origin: this.publicUrl,
        host: hostOfRequest(request),
      })
      this.sessions.set(server, session)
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
      if (typeof message === "string") pipe.text(message)
      else pipe.bytes(new Uint8Array(message))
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
    await this.timers.alarm()
  }

  override webSocketClose(ws: WebSocket): void {
    this.forget(ws)
  }

  override webSocketError(ws: WebSocket): void {
    this.forget(ws)
  }

  private forget(ws: WebSocket): void {
    const socket = this.routeSockets.get(ws)
    if (socket !== undefined) this.raws.delete(socket)
    this.routeSockets.delete(ws)
    this.pipes.get(ws)?.closed()
    this.pipes.delete(ws)
    this.sessions.get(ws)?.closed()
    this.sessions.delete(ws)
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const place = parseRoutePath(new URL(request.url).pathname)
    if (place !== undefined) {
      return env.ROUTES.get(env.ROUTES.idFromName(place.route)).fetch(request)
    }
    return answerRelayHttp(request, () => WORKER_HEALTH)
  },
}
