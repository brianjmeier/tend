import {
  ROUTE_CHUNK_HEADER_BYTES,
  ROUTE_FRAME_BOUND,
  parseRoutePath,
} from "../../../packages/protocol/src/relay";
import { systemRandom } from "../../../packages/world/src/crypto";
import { systemCryptography } from "../../../packages/world/src/post-quantum";
import { thrownWords } from "../../../packages/world/src/index";
import { alarmTimers, type AlarmStorage, type AlarmTimers } from "./alarm";
import {
  answerRelayHttp,
  createRelayCore,
  type EndpointSession,
  type PipeSession,
  type RelayCore,
  type RouteEndpointFacts,
  type RoutePipeFacts,
  type RouteSocket,
  type RouteSocketFacts,
} from "./core";

type WorkerSocket = {
  send(data: string | Uint8Array): void;
  close(code: number, reason: string): void;
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
};

type RouteDoorState = {
  acceptWebSocket(socket: WorkerSocket): void;
  getWebSockets(): WorkerSocket[];
  readonly storage: AlarmStorage;
};

type RouteDoorStub = { fetch(request: Request): Promise<Response> };

type Env = {
  readonly ROUTES: {
    idFromName(name: string): unknown;
    get(id: unknown): RouteDoorStub;
  };
};

type SocketPair = new () => {
  readonly 0: WorkerSocket;
  readonly 1: WorkerSocket;
};

const HEALTH = { relay: "tend" };

const TOO_LARGE_CODE = 1009;

const report = (line: string): void => {
  console.error(`tend relay: ${line}`);
};

const isRouteFacts = (
  value: unknown,
): value is RouteEndpointFacts | RoutePipeFacts =>
  typeof value === "object" &&
  value !== null &&
  ["endpoint", "pipe"].includes(
    (value as { readonly role?: unknown }).role as string,
  );

export class RouteDoor {
  private readonly core: RelayCore;
  private readonly timers: AlarmTimers;
  private readonly state: RouteDoorState;
  private readonly endpoints = new Map<WorkerSocket, EndpointSession>();
  private readonly pipes = new Map<WorkerSocket, PipeSession>();
  private readonly routeSockets = new Map<WorkerSocket, RouteSocket>();
  private readonly raws = new Map<RouteSocket, WorkerSocket>();

  constructor(state: RouteDoorState) {
    this.state = state;
    this.timers = alarmTimers(
      state.storage,
      () => Date.now(),
      () => this.core.sweep(),
      (error) =>
        report(`the route's alarm could not be set: ${thrownWords(error)}`),
    );
    this.core = createRelayCore({
      clock: this.timers,
      random: systemRandom,
      crypto: systemCryptography,
      remember: (socket, facts) => this.remember(socket, facts),
      report,
    });
    this.restore();
  }

  private remember(socket: RouteSocket, facts: RouteSocketFacts): void {
    try {
      this.raws.get(socket)?.serializeAttachment(facts);
    } catch (error) {
      report(
        `a route socket's ${facts.role} facts could not be kept: ${thrownWords(error)}`,
      );
    }
  }

  private routeSocketOf(ws: WorkerSocket): RouteSocket {
    const socket: RouteSocket = {
      send: (data) => ws.send(data),
      close: (code, reason) => ws.close(code, reason),
      ping: () => {},
    };
    this.raws.set(socket, ws);
    this.routeSockets.set(ws, socket);
    return socket;
  }

  private holdPipe(
    ws: WorkerSocket,
    opened: PipeSession | { readonly refused: number; readonly reason: string },
  ): void {
    if ("refused" in opened) ws.close(opened.refused, opened.reason);
    else this.pipes.set(ws, opened);
  }

  private restore(): void {
    const held = this.state.getWebSockets().flatMap((ws) => {
      const facts = ws.deserializeAttachment();
      return isRouteFacts(facts) ? [{ ws, facts }] : [];
    });
    for (const { ws, facts } of held) {
      if (facts.role === "endpoint")
        this.endpoints.set(
          ws,
          this.core.restoreEndpoint(this.routeSocketOf(ws), facts),
        );
    }
    for (const { ws, facts } of held) {
      if (facts.role === "pipe")
        this.holdPipe(ws, this.core.restorePipe(this.routeSocketOf(ws), facts));
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const place = parseRoutePath(url.pathname);
    if (
      place === null ||
      place.door === "page" ||
      request.headers.get("upgrade")?.toLowerCase() !== "websocket"
    )
      return answerRelayHttp(request, () => HEALTH);
    const { WebSocketPair } = globalThis as unknown as {
      readonly WebSocketPair: SocketPair;
    };
    const pair = new WebSocketPair();
    const server = pair[1];
    this.state.acceptWebSocket(server);
    if (place.door === "endpoint")
      this.endpoints.set(
        server,
        this.core.endpointOpened(this.routeSocketOf(server), place.route, {
          origin: url.origin,
          host: url.host,
        }),
      );
    else
      this.holdPipe(
        server,
        this.core.pipeOpened(this.routeSocketOf(server), place.route),
      );
    return new Response(null, {
      status: 101,
      webSocket: pair[0],
    } as ResponseInit);
  }

  async webSocketMessage(
    ws: WorkerSocket,
    message: string | ArrayBuffer,
  ): Promise<void> {
    if (typeof message === "string") {
      this.pipes.get(ws)?.text(message);
      await this.endpoints.get(ws)?.text(message);
      return;
    }
    if (message.byteLength > ROUTE_FRAME_BOUND + ROUTE_CHUNK_HEADER_BYTES) {
      ws.close(TOO_LARGE_CODE, "a frame past the relay's bound");
      this.forget(ws);
      return;
    }
    this.pipes.get(ws)?.bytes(new Uint8Array(message));
    this.endpoints.get(ws)?.bytes(new Uint8Array(message));
  }

  async alarm(): Promise<void> {
    await this.timers.alarm();
  }

  webSocketClose(ws: WorkerSocket): void {
    this.forget(ws);
  }

  webSocketError(ws: WorkerSocket): void {
    this.forget(ws);
  }

  private forget(ws: WorkerSocket): void {
    const socket = this.routeSockets.get(ws);
    if (socket !== undefined) this.raws.delete(socket);
    this.routeSockets.delete(ws);
    this.pipes.get(ws)?.closed();
    this.pipes.delete(ws);
    this.endpoints.get(ws)?.closed();
    this.endpoints.delete(ws);
  }
}

export default {
  fetch: (request: Request, env: Env): Promise<Response> | Response => {
    const place = parseRoutePath(new URL(request.url).pathname);
    return place === null
      ? answerRelayHttp(request, () => HEALTH)
      : env.ROUTES.get(env.ROUTES.idFromName(place.route)).fetch(request);
  },
};
