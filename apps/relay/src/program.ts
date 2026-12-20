import {
  ROUTE_CHUNK_HEADER_BYTES,
  ROUTE_FRAME_BOUND,
  ROUTE_MALFORMED_CODE,
  parseRoutePath,
} from "../../../packages/protocol/src/relay";
import {
  sleep,
  thrownWords,
  within,
  type Verifying,
  type Random,
} from "../../../packages/world/src/index";
import {
  answerRelayHttp,
  createRelayCore,
  type EndpointAddress,
  type EndpointSession,
  type PipeSession,
  type RelayClock,
  type RouteSocket,
} from "./core";
import { ENDS_WITH_PARENT } from "../../../packages/protocol/src/relay-here";

type SocketData =
  | {
      readonly kind: "endpoint";
      readonly route: string;
      readonly address: EndpointAddress;
      session: EndpointSession | null;
    }
  | {
      readonly kind: "pipe";
      readonly route: string;
      session: PipeSession | null;
    };

export type RelayProgramOptions = {
  readonly hostname: string;
  readonly port: number;
  readonly clock: RelayClock;
  readonly random: Random;
  readonly crypto: Verifying;
  readonly publicUrl: string | null;
  readonly report: (line: string) => void;
};

export type RunningRelay = {
  readonly url: string;
  readonly port: number;
  liveRoutes(): readonly string[];
  stop(): Promise<void>;
};

export type RelayArgs =
  | {
      readonly kind: "args";
      readonly hostname: string;
      readonly port: number;
      readonly publicUrl: string | null;
      readonly endsWithParent: boolean;
    }
  | { readonly kind: "refused"; readonly why: string };

const GOODBYE_MS = 20;
const STOP_BOUND_MS = 1_000;
const LOOPBACK = "127.0.0.1";
const THIS_MACHINE: readonly string[] = [LOOPBACK, "::1", "localhost"];

export type Listening = { readonly hostname: string; readonly port: number };

const refused = (why: string): RelayArgs => ({ kind: "refused", why });

const isWebAddress = (text: string): boolean => {
  try {
    return ["http:", "https:"].includes(new URL(text).protocol);
  } catch {
    return false;
  }
};

const portOf = (text: string): number | null => {
  const port = Number(text);
  return /^\d+$/.test(text) && port <= 65_535 ? port : null;
};

export const relayArgsOf = (words: readonly string[]): RelayArgs => {
  const said = new Map<string, string>();
  const endsWithParent = words.includes(ENDS_WITH_PARENT);
  const valued = words.filter((word) => word !== ENDS_WITH_PARENT);
  for (let at = 0; at < valued.length; at += 2) {
    const name = valued[at]!;
    const value = valued[at + 1];
    if (!["--port", "--host", "--public-url"].includes(name))
      return refused(`${name} is not a word the relay knows`);
    if (value === undefined) return refused(`${name} needs a value`);
    said.set(name, value);
  }
  const port = said.get("--port");
  if (port === undefined)
    return refused("say which port to listen on with --port");
  const listening = portOf(port);
  if (listening === null) return refused(`${port} is not a port`);
  const publicUrl = said.get("--public-url") ?? null;
  if (publicUrl !== null && !isWebAddress(publicUrl))
    return refused(`${publicUrl} is not an http or https address`);
  const hostname = said.get("--host") ?? LOOPBACK;
  if (publicUrl === null && !THIS_MACHINE.includes(hostname))
    return refused(
      "a relay that listens beyond this machine is told its public address with --public-url: a daemon's claim is signed for that address, and the relay does not take it from a caller",
    );
  return { kind: "args", hostname, port: listening, publicUrl, endsWithParent };
};

export const endpointAddressOf = (
  publicUrl: string | null,
  listening: Listening,
): EndpointAddress => {
  if (publicUrl !== null)
    return {
      origin: publicUrl.replace(/\/$/, ""),
      host: new URL(publicUrl).host,
    };
  const host = `${listening.hostname.includes(":") ? `[${listening.hostname}]` : listening.hostname}:${listening.port}`;
  return { origin: `http://${host}`, host };
};

const socketDataOf = (
  request: Request,
  address: EndpointAddress,
): SocketData | null => {
  const place = parseRoutePath(new URL(request.url).pathname);
  if (place?.door === "endpoint")
    return { kind: "endpoint", route: place.route, address, session: null };
  if (place?.door === "pipe")
    return { kind: "pipe", route: place.route, session: null };
  return null;
};

const DROPPED = 0;

const OVERRUN_CODE = 1013;

export const routeSocketOf = (
  ws: Pick<Bun.ServerWebSocket<SocketData>, "send" | "close" | "ping">,
): RouteSocket => ({
  send: (data) => {
    if (ws.send(data) === DROPPED)
      ws.close(OVERRUN_CODE, "the line could not take the bytes sent to it");
  },
  close: (code, reason) => {
    ws.close(code, reason);
  },
  ping: () => {
    ws.ping();
  },
});

export const startRelay = (options: RelayProgramOptions): RunningRelay => {
  const routes = createRelayCore({
    clock: options.clock,
    random: options.random,
    crypto: options.crypto,
    remember: () => {},
    report: options.report,
  });

  const opened = (ws: Bun.ServerWebSocket<SocketData>): void => {
    const data = ws.data;
    if (data.kind === "endpoint") {
      data.session = routes.endpointOpened(
        routeSocketOf(ws),
        data.route,
        data.address,
      );
      return;
    }
    const pipe = routes.pipeOpened(routeSocketOf(ws), data.route);
    if ("refused" in pipe) ws.close(pipe.refused, pipe.reason);
    else data.session = pipe;
  };

  const heard = (
    ws: Bun.ServerWebSocket<SocketData>,
    message: string | Buffer,
  ): void => {
    const data = ws.data;
    if (data.kind === "pipe") {
      if (typeof message === "string") data.session?.text(message);
      else data.session?.bytes(new Uint8Array(message));
      return;
    }
    if (typeof message !== "string") {
      data.session?.bytes(new Uint8Array(message));
      return;
    }
    data.session?.text(message).catch((error: unknown) => {
      options.report(
        `a route endpoint's control could not be read: ${thrownWords(error)}`,
      );
      ws.close(ROUTE_MALFORMED_CODE, "the relay could not read that control");
    });
  };

  const server = Bun.serve<SocketData>({
    hostname: options.hostname,
    port: options.port,
    development: false,
    idleTimeout: 0,
    fetch: (request, served) => {
      const data = socketDataOf(
        request,
        endpointAddressOf(options.publicUrl, {
          hostname: options.hostname,
          port: served.port ?? options.port,
        }),
      );
      if (data !== null && served.upgrade(request, { data })) return undefined;
      return answerRelayHttp(request, () => ({
        relay: "tend",
        routes: routes.liveRoutes().length,
      }));
    },
    websocket: {
      maxPayloadLength: ROUTE_FRAME_BOUND + ROUTE_CHUNK_HEADER_BYTES,
      open: opened,
      message: heard,
      pong: (ws) => {
        if (ws.data.kind === "endpoint") ws.data.session?.heard();
      },
      close: (ws) => {
        ws.data.session?.closed();
      },
    },
  });

  const port = server.port ?? options.port;
  return {
    url: `http://${options.hostname}:${port}`,
    port,
    liveRoutes: () => routes.liveRoutes(),
    stop: async () => {
      routes.stop();
      await sleep(options.clock, GOODBYE_MS, null);
      await within(
        options.clock,
        STOP_BOUND_MS,
        server.stop(true),
        () => undefined,
      );
    },
  };
};
