/**
 * The Tend relay on Cloudflare Workers: the same doors, the same frames,
 * the same refusals as `relay.ts`, held by one Durable Object.
 *
 * One object holds every home's socket through the Hibernation API: while
 * nothing is in flight the object sleeps and pays nothing, the sockets stay
 * connected at Cloudflare's edge, and a phone's next request wakes it. The
 * home a socket belongs to rides the socket itself (`serializeAttachment`),
 * so a nap forgets no home. Pending answers never span a nap — an object
 * with a request in flight is awake by definition.
 *
 * Not carried over from Bun: the relay-initiated protocol ping (the runtime
 * has no `ping()`); a dead home is learnt when its socket closes, and the
 * home redials on its own ladder either way.
 */

import { DurableObject } from "cloudflare:workers"

import {
  createRelayCore,
  RELAY_HOSTS_PATH,
  RELAY_LOOKUP_PATH,
  type Home,
  type HomeSession,
  type RelayCore,
} from "./relay-core"

type Env = {
  RELAY: DurableObjectNamespace
  /** How phones reach this relay (`https://tend-relay.<account>.workers.dev`);
   *  derived from each request when unset. */
  TEND_RELAY_PUBLIC_URL?: string
  TEND_RELAY_DOMAIN?: string
  ALLOWED_HOMES?: string
}

type Remembered = { id: string; secretDigest: string; codeDigest?: string; codeExpiresAt?: number }

/** What a socket must remember for a nap: the home, and its live code. */
const remembered = (home: Home): Remembered => ({
  id: home.id,
  secretDigest: home.secretDigest,
  ...(home.codeDigest === undefined ? {} : { codeDigest: home.codeDigest }),
  ...(home.codeExpiresAt === undefined ? {} : { codeExpiresAt: home.codeExpiresAt }),
})

/** Every home dials the one door, so one object is the whole relay. */
const DOOR = "the-door"
/** The Worker in front names each phone's answer so it can hang it up: a
 *  phone's disconnect does not cross into the object on its own. */
const TICKET_HEADER = "x-tend-relay-ticket"
const HANG_UP_PATH = "/_hang-up"

export class TendRelayDoor extends DurableObject<Env> {
  private readonly core: RelayCore
  private readonly sessions = new Map<WebSocket, HomeSession>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    const allowedHomes = (env.ALLOWED_HOMES ?? "")
      .split(",")
      .map((hostId) => hostId.trim())
      .filter((hostId) => hostId.length > 0)
    this.core = createRelayCore({
      ...(env.TEND_RELAY_PUBLIC_URL === undefined ? {} : { publicUrl: env.TEND_RELAY_PUBLIC_URL }),
      ...(env.TEND_RELAY_DOMAIN === undefined ? {} : { domain: env.TEND_RELAY_DOMAIN }),
      allowedHomes,
      report: (message) => console.error(message),
      streamEnding: "close",
      onHome: (home) => (home.socket as WebSocket).serializeAttachment(remembered(home)),
      onCode: (home) => (home.socket as WebSocket).serializeAttachment(remembered(home)),
    })
    /* Waking from a nap: the sockets survived, the memory of them did not. */
    for (const ws of ctx.getWebSockets()) {
      const remembered = ws.deserializeAttachment() as Remembered | null | undefined
      if (remembered === null || remembered === undefined) {
        ws.close(4401, "auth first")
        continue
      }
      this.sessions.set(ws, this.core.adoptHome(ws, remembered))
    }
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === RELAY_HOSTS_PATH) {
      if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
        return new Response("a home dials this door with a WebSocket", { status: 426 })
      }
      const pair = new WebSocketPair()
      const [client, server] = [pair[0], pair[1]]
      this.ctx.acceptWebSocket(server)
      const session = this.core.homeOpened(server, request)
      this.sessions.set(server, session)
      return new Response(null, { status: 101, webSocket: client })
    }
    if (url.pathname === "/" || url.pathname === "/health") {
      return Response.json(
        { relay: "tend", homes: this.core.connectedHomes().length },
        { headers: { "cache-control": "no-store" } },
      )
    }
    if (url.pathname === HANG_UP_PATH) {
      const ticket = url.searchParams.get("ticket")
      if (ticket !== null) this.core.hangUp(ticket)
      return new Response(null, { status: 204 })
    }
    if (url.pathname === RELAY_LOOKUP_PATH) {
      return this.core.lookup(request, request.headers.get("cf-connecting-ip") ?? "unknown")
    }
    const route = this.core.routeOf(request)
    if (route === undefined) return new Response(null, { status: 404 })
    const address =
      request.headers.get("cf-connecting-ip") ??
      "unknown"
    const ticket = request.headers.get(TICKET_HEADER) ?? undefined
    return this.core.carry(request, route, address, ticket)
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const session = this.sessions.get(ws)
    if (session === undefined) {
      ws.close(4401, "auth first")
      return
    }
    if (typeof message === "string") {
      await session.control(message)
      return
    }
    session.chunk(new Uint8Array(message))
  }

  override webSocketClose(ws: WebSocket): void {
    this.sessions.get(ws)?.closed()
    this.sessions.delete(ws)
  }

  override webSocketError(ws: WebSocket): void {
    this.sessions.get(ws)?.closed()
    this.sessions.delete(ws)
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: { waitUntil(promise: Promise<unknown>): void }): Promise<Response> {
    const door = env.RELAY.get(env.RELAY.idFromName(DOOR))
    const url = new URL(request.url)
    if (url.pathname === HANG_UP_PATH) return new Response(null, { status: 404 })
    if (!url.pathname.startsWith("/h/") && url.pathname !== RELAY_HOSTS_PATH) {
      /* health, the domain door: nothing to hang up */
    }
    if (url.pathname === RELAY_HOSTS_PATH) return door.fetch(request)
    const ticket = crypto.randomUUID()
    const named = new Request(request, { headers: new Headers(request.headers) })
    named.headers.set(TICKET_HEADER, ticket)
    const answer = await door.fetch(named)
    if (answer.body === null) return answer
    /* The phone's side of the stream is the Worker's: when the phone goes,
       the pipe fails here, and the object is told to stop the home. */
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
    ctx.waitUntil(
      answer.body.pipeTo(writable).catch(async () => {
        await door.fetch(new Request(`${url.origin}${HANG_UP_PATH}?ticket=${ticket}`)).catch(() => {})
      }),
    )
    return new Response(readable, { status: answer.status, headers: answer.headers })
  },
}
