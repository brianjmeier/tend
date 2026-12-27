import { bridgeClient } from "../../../packages/client/src/bridge";
import type { Client } from "../../../packages/client/src/index";
import { UNREACHABLE } from "../../../packages/client/src/real";
import { appDaemon } from "../../../tests/acceptance/daemon";
import { askedOf } from "../hot-door";

export const connectedApp = async () => {
  const { app, daemons } = await appDaemon();
  const client = bridgeClient({
    call: async (name, body) => {
      const reply = await app({
        path: `/v1/rpc/${name}`,
        method: "POST",
        headers: [["content-type", "application/json"]],
        body: new TextEncoder().encode(body),
        signal: new AbortController().signal,
      });
      if (reply.kind !== "whole") throw new Error(`${name} returned a stream`);
      return {
        kind: "answered",
        status: reply.status,
        body: new TextDecoder().decode(reply.body),
      };
    },
    stream: async (route, signal, seen) => {
      const { method, path, body } = askedOf(route);
      const reply = await app({
        method,
        path,
        headers: body === null ? [] : [["content-type", "application/json"]],
        body: new TextEncoder().encode(body ?? ""),
        signal,
      });
      const decoder = new TextDecoder();
      if (reply.kind === "whole")
        return {
          kind: "refused",
          status: reply.status,
          body: decoder.decode(reply.body),
        };
      for await (const line of reply.lines) seen(decoder.decode(line));
      return { kind: signal.aborted ? "stopped" : "closed" };
    },
  });
  return { client, daemons };
};

export const cuttable = (client: Client) => {
  let line = new AbortController();
  return {
    client: {
      ...client,
      live: async (ask, signal, seen) => {
        if (line.signal.aborted) throw new Error(UNREACHABLE);
        await client.live(ask, AbortSignal.any([signal, line.signal]), seen);
      },
    } satisfies Client,
    cut: () => line.abort(),
    mend: () => {
      line = new AbortController();
    },
  };
};
