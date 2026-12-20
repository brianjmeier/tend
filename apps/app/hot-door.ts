import { request, type IncomingMessage } from "node:http";

import type { Bridge, Ended, Route } from "../../packages/client/src/bridge";
import {
  callFrame,
  HOT,
  stopFrame,
  streamFrame,
} from "../../packages/client/src/hot";
import { decodeWith, type Decoder } from "../../packages/protocol/src/index";
import { bearerOf } from "./proxy";

export const LINE_BOUND = 64 * 1024 * 1024;

export type HotClient = {
  readonly send: (event: string, data: unknown) => void;
};

export type HotServer = {
  readonly on: (
    event: string,
    heard: (data: unknown, client: HotClient) => void,
  ) => void;
};

const CLIENT_GONE = "vite:client:disconnect";

const PLAIN_NAME = /^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/;

const heardAs =
  <T>(decoder: Decoder<T>, act: (frame: T, client: HotClient) => void) =>
  (data: unknown, client: HotClient): void => {
    const frame = decodeWith(decoder, data);
    if (frame.kind === "decoded") act(frame.value, client);
  };

export const servedOver = (hot: HotServer, door: Bridge): void => {
  const streams = new Map<HotClient, Map<number, AbortController>>();

  hot.on(
    HOT.call,
    heardAs(callFrame, ({ id, name, body }, client) => {
      void door
        .call(name, body)
        .then((called) => client.send(HOT.called, { id, called }));
    }),
  );
  hot.on(
    HOT.stream,
    heardAs(streamFrame, ({ id, route }, client) => {
      const own = new AbortController();
      const mine = streams.get(client) ?? new Map<number, AbortController>();
      streams.set(client, mine);
      mine.set(id, own);
      void door
        .stream(route, own.signal, (text) =>
          client.send(HOT.line, { id, text }),
        )
        .then((ended) => {
          mine.delete(id);
          if (!own.signal.aborted) client.send(HOT.ended, { id, ended });
        });
    }),
  );
  hot.on(
    HOT.stop,
    heardAs(stopFrame, ({ id }, client) =>
      streams.get(client)?.get(id)?.abort(),
    ),
  );
  hot.on(CLIENT_GONE, (_data, client) => {
    streams.get(client)?.forEach((own) => own.abort());
    streams.delete(client);
  });
};

type Asked = {
  readonly method: "GET" | "POST";
  readonly path: string;
  readonly body: string | null;
};

export const askedOf = (route: Route): Asked => {
  if (route.kind === "data")
    return { method: "GET", path: "/v1/data/stream", body: null };
  if (route.kind === "live")
    return { method: "POST", path: "/v1/live", body: route.ask };
  return { method: "POST", path: "/v1/terminals/stream", body: route.ask };
};

const whole = (answer: IncomingMessage): Promise<string | null> =>
  new Promise((resolve) => {
    const chunks: Buffer[] = [];
    answer.on("data", (chunk: Buffer) => chunks.push(chunk));
    answer.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    answer.on("error", () => resolve(null));
  });

const linesOf = (
  answer: IncomingMessage,
  signal: AbortSignal,
  seen: (line: string) => void,
): Promise<Ended> =>
  new Promise((resolve) => {
    let held = "";
    const over = (ended: Ended): void => {
      answer.destroy();
      resolve(ended);
    };
    answer.setEncoding("utf8");
    answer.on("data", (chunk: string) => {
      const lines = (held + chunk).split("\n");
      held = lines.pop()!;
      if (
        held.length > LINE_BOUND ||
        lines.some((line) => line.length > LINE_BOUND)
      )
        return over({ kind: "too-long", bound: LINE_BOUND });
      lines.filter((line) => line.trim().length > 0).forEach(seen);
    });
    answer.on("end", () =>
      resolve(signal.aborted ? { kind: "stopped" } : { kind: "closed" }),
    );
    answer.on("error", () =>
      resolve(signal.aborted ? { kind: "stopped" } : { kind: "closed" }),
    );
  });

export const doorOver = (
  socket: string,
  credential: () => string | null,
): Bridge => {
  const sent = (
    asked: Asked,
    signal: AbortSignal,
  ): Promise<IncomingMessage | null> =>
    new Promise((resolve) => {
      const held = credential();
      if (held === null || held.trim().length === 0) return resolve(null);
      const headers = {
        host: "tend.local",
        authorization: bearerOf(held),
        ...(asked.body === null ? {} : { "content-type": "application/json" }),
      };
      const out = request(
        {
          socketPath: socket,
          path: asked.path,
          method: asked.method,
          headers,
          signal,
        },
        resolve,
      );
      out.on("error", () => resolve(null));
      out.end(asked.body ?? undefined);
    });

  return {
    call: async (name, body) => {
      if (!PLAIN_NAME.test(name))
        return {
          kind: "refused",
          why: `${JSON.stringify(name)} is not the name of a procedure, so nothing was sent to the daemon`,
        };
      const answer = await sent(
        { method: "POST", path: `/v1/rpc/${name}`, body },
        new AbortController().signal,
      );
      if (answer === null) return { kind: "unreachable" };
      const read = await whole(answer);
      return read === null
        ? { kind: "unreachable" }
        : { kind: "answered", status: answer.statusCode!, body: read };
    },
    stream: async (route, signal, seen) => {
      const answer = await sent(askedOf(route), signal);
      if (signal.aborted) return { kind: "stopped" };
      if (answer === null) return { kind: "unreachable" };
      if (answer.statusCode !== 200) {
        const read = await whole(answer);
        return {
          kind: "refused",
          status: answer.statusCode!,
          body: read ?? "",
        };
      }
      return linesOf(answer, signal, seen);
    },
  };
};
