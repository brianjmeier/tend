import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

import type {
  Bridge,
  Bridged,
  Ended,
  Route,
} from "../../packages/client/src/bridge";
import { hotBridge, type HotLink } from "../../packages/client/src/hot";
import {
  doorOver,
  servedOver,
  type HotClient,
  type HotServer,
} from "./hot-door";

type Linked = {
  readonly page: HotLink;
  readonly server: HotServer;
  readonly gone: () => void;
};

const linked = (): Linked => {
  const toServer = new Map<
    string,
    (data: unknown, client: HotClient) => void
  >();
  const toPage = new Map<string, (data: unknown) => void>();
  const client: HotClient = {
    send: (event, data) =>
      queueMicrotask(() => toPage.get(event)?.(structuredClone(data))),
  };
  return {
    page: {
      send: (event, data) =>
        queueMicrotask(() =>
          toServer.get(event)?.(structuredClone(data), client),
        ),
      on: (event, heard) => void toPage.set(event, heard),
    },
    server: { on: (event, heard) => void toServer.set(event, heard) },
    gone: () => {
      toServer.get("vite:client:disconnect")?.(undefined, client);
      toPage.get("vite:ws:disconnect")?.(undefined);
    },
  };
};

type Held = {
  readonly route: Route;
  readonly signal: AbortSignal;
  readonly seen: (line: string) => void;
  readonly ended: Promise<Ended>;
};

const heldDoor = (): Bridge & { readonly held: Held[] } => {
  const held: Held[] = [];
  return {
    held,
    call: async (name, body): Promise<Bridged> => ({
      kind: "answered",
      status: 200,
      body: JSON.stringify({ name, body }),
    }),
    stream: (route, signal, seen) => {
      const ended = new Promise<Ended>((resolve) =>
        signal.addEventListener("abort", () => resolve({ kind: "stopped" }), {
          once: true,
        }),
      );
      held.push({ route, signal, seen, ended });
      return ended;
    },
  };
};

const LIVE: Route = {
  kind: "live",
  ask: JSON.stringify({ tendy: "t-fern", since: null }),
};

const settled = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

describe("the dev page's bridge over the dev server's own socket", () => {
  test("a call is answered while six lines are held open", async () => {
    const link = linked();
    const door = heldDoor();
    servedOver(link.server, door);
    const page = hotBridge(link.page);
    const own = new AbortController();
    for (const route of [
      { kind: "data" } as const,
      { kind: "data" } as const,
      LIVE,
      LIVE,
      LIVE,
      LIVE,
    ])
      void page.stream(route, own.signal, () => {});
    const called = await page.call(
      "tendies.stop",
      JSON.stringify({ tendy: "t-fern" }),
    );
    expect(called).toEqual({
      kind: "answered",
      status: 200,
      body: JSON.stringify({
        name: "tendies.stop",
        body: JSON.stringify({ tendy: "t-fern" }),
      }),
    });
    expect(door.held.map((one) => one.route.kind)).toEqual([
      "data",
      "data",
      "live",
      "live",
      "live",
      "live",
    ]);
    own.abort();
  }, 500);

  test("a line reaches the page, and stopping the line stops it at the door", async () => {
    const link = linked();
    const door = heldDoor();
    servedOver(link.server, door);
    const lines: string[] = [];
    const own = new AbortController();
    const ended = hotBridge(link.page).stream(LIVE, own.signal, (line) =>
      lines.push(line),
    );
    await settled();
    door.held[0]!.seen('{"kind":"stand"}');
    await settled();
    expect(lines).toEqual(['{"kind":"stand"}']);
    own.abort();
    expect(await ended).toEqual({ kind: "stopped" });
    expect(await door.held[0]!.ended).toEqual({ kind: "stopped" });
  }, 500);

  test("when the dev server goes, what waits on it ends unreachable and its lines stop at the door", async () => {
    const link = linked();
    const door = { ...heldDoor(), call: () => new Promise<Bridged>(() => {}) };
    servedOver(link.server, door);
    const page = hotBridge(link.page);
    const called = page.call("tendies.stop", "{}");
    const ended = page.stream(LIVE, new AbortController().signal, () => {});
    await settled();
    link.gone();
    expect(await called).toEqual({ kind: "unreachable" });
    expect(await ended).toEqual({ kind: "unreachable" });
    expect(await door.held[0]!.ended).toEqual({ kind: "stopped" });
  }, 500);
});

describe("the dev server's door to the daemon's socket", () => {
  const folders: string[] = [];
  afterEach(() =>
    folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true })),
  );

  const daemonAt = (
    answer: (request: Request) => Response,
  ): { readonly socket: string; readonly stop: () => void } => {
    const folder = mkdtempSync(`${tmpdir()}/hot-door-`);
    folders.push(folder);
    const socket = `${folder}/daemon.sock`;
    const served = Bun.serve({ unix: socket, fetch: answer });
    return { socket, stop: () => void served.stop(true) };
  };

  test("a call carries the credential and brings the daemon's answer back whole", async () => {
    const daemon = daemonAt(
      (request) =>
        new Response(
          JSON.stringify({
            path: new URL(request.url).pathname,
            bearer: request.headers.get("authorization"),
          }),
          { status: 200 },
        ),
    );
    const called = await doorOver(
      daemon.socket,
      () => "fern-credential\n",
    ).call("tendies.stop", "{}");
    daemon.stop();
    expect(called).toEqual({
      kind: "answered",
      status: 200,
      body: JSON.stringify({
        path: "/v1/rpc/tendies.stop",
        bearer: "Bearer fern-credential",
      }),
    });
  }, 1000);

  test("a name that is not a procedure's is refused before anything is sent", async () => {
    expect(
      await doorOver("/nowhere.sock", () => "fern-credential").call(
        "../data/stream",
        "{}",
      ),
    ).toEqual({
      kind: "refused",
      why: '"../data/stream" is not the name of a procedure, so nothing was sent to the daemon',
    });
  });

  test("a line of changes comes line by line, and a refused one brings its status", async () => {
    const daemon = daemonAt((request) =>
      new URL(request.url).pathname === "/v1/live"
        ? new Response('{"n":1}\n\n{"n":2}\n', { status: 200 })
        : new Response("no", { status: 403 }),
    );
    const door = doorOver(daemon.socket, () => "fern-credential");
    const lines: string[] = [];
    const ended = await door.stream(
      LIVE,
      new AbortController().signal,
      (line) => lines.push(line),
    );
    const refused = await door.stream(
      { kind: "data" },
      new AbortController().signal,
      () => {},
    );
    daemon.stop();
    expect(lines).toEqual(['{"n":1}', '{"n":2}']);
    expect(ended).toEqual({ kind: "closed" });
    expect(refused).toEqual({ kind: "refused", status: 403, body: "no" });
  }, 1000);

  test("a daemon that is not there is unreachable", async () => {
    expect(
      await doorOver("/nowhere/daemon.sock", () => "fern-credential").call(
        "tendies.stop",
        "{}",
      ),
    ).toEqual({ kind: "unreachable" });
  });
});
