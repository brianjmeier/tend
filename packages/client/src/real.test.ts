import { describe, expect, test } from "bun:test";

import { TendyId } from "../../protocol/src/index";
import { fixture } from "../../view/src/fake";
import { clientContract } from "./contract";
import { wireLines, type Frame, type Scene } from "./fake";
import { refusal, WAITS_STATUS } from "./index";
import { CUT_OFF, realClient } from "./real";

const encoder = new TextEncoder();

const halves = (line: string): readonly Uint8Array[] => {
  const middle = Math.floor(line.length / 2);
  return [
    encoder.encode(line.slice(0, middle)),
    encoder.encode(line.slice(middle)),
  ];
};

const streamOf = (lines: readonly string[], signal: AbortSignal): Response =>
  new Response(
    new ReadableStream<Uint8Array>({
      start: (controller) => {
        lines.flatMap(halves).forEach((chunk) => controller.enqueue(chunk));
        signal.addEventListener("abort", () => controller.close());
      },
    }),
    { headers: { "content-type": "application/x-ndjson" } },
  );

const reply = (frame: Frame): Response => {
  if (frame.kind === "error")
    return Response.json({ error: frame.error }, { status: frame.status });
  if (frame.kind === "waits")
    return Response.json(
      { waits: { id: frame.id, machine: frame.machine } },
      { status: WAITS_STATUS },
    );
  return Response.json(frame.body);
};

type Daemon = { readonly origin: string; readonly stop: () => Promise<void> };

const standIn = (
  fetch: (request: Request) => Response | Promise<Response>,
): Daemon => {
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch });
  return {
    origin: `http://127.0.0.1:${server.port}`,
    stop: () => server.stop(true),
  };
};

const daemonOf = (
  scene: Scene,
  lines: readonly string[],
  asks: unknown[],
): Daemon =>
  standIn(async (request) => {
    const path = new URL(request.url).pathname;
    if (request.method === "GET" && path === "/v1/data/stream")
      return streamOf(lines, request.signal);
    if (request.method === "POST" && path === "/v1/live") {
      asks.push(await request.json());
      return streamOf(
        scene.live.map((line) => `${JSON.stringify(line)}\n`),
        request.signal,
      );
    }
    const name = path.startsWith("/v1/rpc/")
      ? path.slice("/v1/rpc/".length)
      : "";
    const scripted = (
      scene.script as Record<string, ((input: unknown) => Frame) | undefined>
    )[name];
    if (request.method !== "POST" || scripted === undefined)
      return reply({
        kind: "error",
        status: 404,
        error: { kind: "unknown", why: `no procedure ${name}` },
      });
    return reply(scripted(await request.json()));
  });

const lined = (scene: Scene): readonly string[] =>
  wireLines(scene.stream).map((line) => `${line}\n`);

const NOWHERE = "http://127.0.0.1:0";

clientContract("the real client over HTTP", async (scene) => {
  if (!scene.reachable)
    return { client: realClient(NOWHERE), close: async () => {} };
  const daemon = daemonOf(scene, lined(scene), []);
  return { client: realClient(daemon.origin), close: daemon.stop };
});

describe("the stand-in daemon", () => {
  test("it owns its address, so no other server on this machine can answer the client in its place", async () => {
    const daemon = daemonOf(
      { reachable: true, script: {}, stream: [], live: [] },
      [],
      [],
    );
    try {
      expect(() =>
        Bun.serve({
          hostname: "127.0.0.1",
          port: Number(new URL(daemon.origin).port),
          fetch: () => new Response("another server", { status: 401 }),
        }).stop(true),
      ).toThrow();
    } finally {
      await daemon.stop();
    }
  });
});

describe("the real client's streams", () => {
  const scene: Scene = { reachable: true, script: {}, stream: [], live: [] };

  test("aborting at one line leaves the rest of the same response unread", async () => {
    const first = { kind: "output", chunks: ["🌿"] };
    const daemon = standIn(
      () => new Response(` \n${JSON.stringify(first)}\r\n{"kind":"closed"}\n`),
    );
    const stop = new AbortController();
    const seen: unknown[] = [];
    try {
      await realClient(daemon.origin).terminal(
        { tendy: TendyId.spelled("t-moss"), lease: "one" },
        stop.signal,
        (line) => {
          seen.push(line);
          stop.abort();
        },
      );
      expect(seen).toEqual([first]);
    } finally {
      await daemon.stop();
    }
  });

  test("EOF does not complete a data line, even when the JSON is whole", async () => {
    const daemon = standIn(() => new Response(wireLines([fixture()])[0]));
    const seen: unknown[] = [];
    try {
      await expect(
        realClient(daemon.origin).data(new AbortController().signal, (data) =>
          seen.push(data),
        ),
      ).rejects.toThrow("the daemon ended the data stream");
      expect(seen).toEqual([]);
    } finally {
      await daemon.stop();
    }
  });

  test("a line that does not decode closes the subscription and reports why", async () => {
    const good = `${wireLines([fixture()])[0]}\n`;
    const bad = `${JSON.stringify({ sequence: 1, data: { roles: "none" } })}\n`;
    const closed = Promise.withResolvers<void>();
    const daemon = standIn((request) => {
      request.signal.addEventListener("abort", () => closed.resolve());
      return streamOf([good, bad], request.signal);
    });
    const seen: unknown[] = [];
    try {
      await expect(
        realClient(daemon.origin).data(new AbortController().signal, (data) =>
          seen.push(data),
        ),
      ).rejects.toThrow("does not decode");
      await closed.promise;
      expect(seen).toHaveLength(1);
    } finally {
      await daemon.stop();
    }
  });

  test("a stream the daemon ends unasked fails, so the page can say the daemon went away", async () => {
    const daemon = daemonOf(scene, [], []);
    const client = realClient(daemon.origin);
    const followed = client.data(new AbortController().signal, () => {});
    await daemon.stop();
    await expect(followed).rejects.toBeInstanceOf(Error);
  });
});

describe("the real client's line of changes", () => {
  test("it asks for the Tendy and where it left off, and a line that does not decode ends it with why", async () => {
    const asks: unknown[] = [];
    const stand = {
      kind: "stand",
      epoch: "e-1",
      n: 0,
      page: { rows: [], older: null, newer: null },
      open: [],
      queued: [],
    } as const;
    const scene: Scene = {
      reachable: true,
      script: {},
      stream: [],
      live: [
        stand,
        { kind: "change", n: 1, change: { kind: "shout" } } as never,
      ],
    };
    const daemon = daemonOf(scene, [], asks);
    const seen: unknown[] = [];
    try {
      const since = { epoch: "e-0", n: 9 };
      await expect(
        realClient(daemon.origin).live(
          { tendy: TendyId.spelled("t-moss"), since },
          new AbortController().signal,
          (line) => seen.push(line),
        ),
      ).rejects.toThrow("does not decode");
      expect([seen, asks]).toEqual([[stand], [{ tendy: "t-moss", since }]]);
    } finally {
      await daemon.stop();
    }
  });

  test("a line the daemon refuses fails with the daemon's why", async () => {
    const daemon = standIn(() =>
      Response.json(
        {
          error: {
            kind: "unauthorized",
            why: "a Tendy's line of changes is the app's, with its own credential",
          },
        },
        { status: 401 },
      ),
    );
    try {
      await expect(
        realClient(daemon.origin).live(
          { tendy: TendyId.spelled("t-moss"), since: null },
          new AbortController().signal,
          () => {},
        ),
      ).rejects.toThrow(
        "the line of changes was refused: a Tendy's line of changes is the app's, with its own credential",
      );
    } finally {
      await daemon.stop();
    }
  });
});

test("an answer cut off partway is a refusal that says so, never a throw", async () => {
  const cut = Bun.listen({
    hostname: "127.0.0.1",
    port: 0,
    socket: {
      data: (socket) => {
        socket.write('HTTP/1.1 200 OK\r\ncontent-length: 900\r\n\r\n[{"id":');
        socket.end();
      },
    },
  });
  try {
    expect(
      await realClient(`http://127.0.0.1:${cut.port}`).call(
        "settings.list",
        {},
      ),
    ).toEqual(refusal("unreachable", CUT_OFF));
  } finally {
    cut.stop(true);
  }
});
