import { expect, test } from "bun:test";
import { resolve } from "node:path";

import {
  ROUTE_ENDPOINT_AWAY_CODE,
  ROUTE_REFUSED_CODE,
  decodeChunk,
  encodeChunk,
  encodeRouteControl,
  routeIdOf,
  signClaim,
} from "../../../packages/protocol/src/relay";
import {
  command,
  within,
  type KeyPair,
} from "../../../packages/world/src/index";
import { realWorld } from "../../../packages/world/src/real";
import {
  endpointAddressOf,
  relayArgsOf,
  routeSocketOf,
  startRelay,
  type RunningRelay,
} from "./program";

const world = realWorld();
const { crypto, clock } = world;
const WAIT_MS = 3_000;
const MAIN = resolve(import.meta.dir, "main.ts");

const started = (publicUrl: string | null): RunningRelay =>
  startRelay({
    hostname: "127.0.0.1",
    port: 0,
    clock,
    random: world.random,
    crypto,
    publicUrl,
    report: () => {},
  });

const keyed = async (): Promise<{
  readonly key: KeyPair;
  readonly route: string;
}> => {
  const key = await crypto.mint("sign");
  const route = await routeIdOf(crypto, key.public);
  if (route === null) throw new Error("a minted key has no route");
  return { key, route };
};

const heard = <T>(
  socket: WebSocket,
  what: string,
  pick: (data: unknown) => T | null,
): Promise<T> =>
  within(
    clock,
    WAIT_MS,
    new Promise<T>((done, failed) => {
      const onMessage = (event: MessageEvent): void => {
        const picked = pick(event.data);
        if (picked === null) return;
        socket.removeEventListener("message", onMessage);
        done(picked);
      };
      socket.addEventListener("message", onMessage);
      socket.addEventListener("close", (event) =>
        failed(new Error(`closed ${event.code} before ${what}`)),
      );
    }),
    () => {
      throw new Error(`no ${what} arrived`);
    },
  );

const control = (
  socket: WebSocket,
  t: string,
): Promise<Record<string, unknown>> =>
  heard(socket, t, (data) => {
    if (typeof data !== "string") return null;
    const parsed = JSON.parse(data) as Record<string, unknown>;
    return parsed.t === t ? parsed : null;
  });

const binary = (socket: WebSocket): Promise<Uint8Array> =>
  heard(socket, "bytes", (data) =>
    data instanceof ArrayBuffer ? new Uint8Array(data) : null,
  );

const closedCode = (socket: WebSocket): Promise<number> =>
  within(
    clock,
    WAIT_MS,
    new Promise<number>((done) =>
      socket.addEventListener("close", (event) => done(event.code)),
    ),
    () => -1,
  );

const isOpen = (socket: WebSocket): Promise<boolean> =>
  socket.readyState === WebSocket.OPEN
    ? Promise.resolve(true)
    : within(
        clock,
        WAIT_MS,
        new Promise<boolean>((done) =>
          socket.addEventListener("open", () => done(true)),
        ),
        () => false,
      );

const dial = (url: string, headers: Record<string, string> = {}): WebSocket => {
  const socket = new WebSocket(url, { headers } as unknown as string[]);
  socket.binaryType = "arraybuffer";
  return socket;
};

const claimed = async (
  relay: RunningRelay,
  key: KeyPair,
  route: string,
  host: string,
  headers: Record<string, string> = {},
): Promise<WebSocket> => {
  const endpoint = dial(
    `ws://127.0.0.1:${relay.port}/r/${route}/endpoint`,
    headers,
  );
  const challenge = await control(endpoint, "challenge");
  endpoint.send(
    encodeRouteControl(
      await signClaim(crypto, key, host, String(challenge.nonce), route),
    ),
  );
  return endpoint;
};

test("over the program, a daemon claims its route and a phone's bytes reach it and come back", async () => {
  const relay = started(null);
  try {
    const { key, route } = await keyed();
    const endpoint = await claimed(
      relay,
      key,
      route,
      `127.0.0.1:${relay.port}`,
    );
    expect(await control(endpoint, "hello")).toEqual({
      t: "hello",
      origin: `http://127.0.0.1:${relay.port}`,
      base: `/r/${route}`,
    });
    expect(relay.liveRoutes()).toEqual([route]);

    const opening = control(endpoint, "pipe-open");
    const phone = dial(`ws://127.0.0.1:${relay.port}/r/${route}/pipe`);
    const id = Number((await opening).id);
    expect(await isOpen(phone)).toBe(true);
    phone.send(new Uint8Array([11, 22, 33]));
    expect(decodeChunk(await binary(endpoint))).toEqual({
      id,
      data: new Uint8Array([11, 22, 33]),
    });
    endpoint.send(encodeChunk(id, new Uint8Array([44, 55])));
    expect(await binary(phone)).toEqual(new Uint8Array([44, 55]));
    phone.close();
    endpoint.close();
  } finally {
    await relay.stop();
  }
});

test("a phone on a route no daemon holds is closed 4502", async () => {
  const relay = started(null);
  try {
    const { route } = await keyed();
    expect(
      await closedCode(dial(`ws://127.0.0.1:${relay.port}/r/${route}/pipe`)),
    ).toBe(ROUTE_ENDPOINT_AWAY_CODE);
  } finally {
    await relay.stop();
  }
});

test("the program answers its health and a route's page, and nothing else", async () => {
  const relay = started(null);
  try {
    expect(await (await fetch(`${relay.url}/health`)).json()).toEqual({
      relay: "tend",
      routes: 0,
    });
    expect(
      (await fetch(`${relay.url}/r/${"a".repeat(26)}`)).headers.get(
        "content-type",
      ),
    ).toBe("text/html; charset=utf-8");
    for (const path of ["/hosts", `/h/${"a".repeat(26)}/pipe`, "/v1/lines"])
      expect((await fetch(`${relay.url}${path}`)).status).toBe(404);
  } finally {
    await relay.stop();
  }
});

test("a program with a public URL binds claims to that URL's host, whatever Host says", async () => {
  const relay = started("https://relay.example");
  try {
    const { key, route } = await keyed();
    const refused = await claimed(relay, key, route, `127.0.0.1:${relay.port}`);
    expect(await closedCode(refused)).toBe(ROUTE_REFUSED_CODE);
    const accepted = await claimed(relay, key, route, "relay.example");
    expect(await control(accepted, "hello")).toEqual({
      t: "hello",
      origin: "https://relay.example",
      base: `/r/${route}`,
    });
    accepted.close();
  } finally {
    await relay.stop();
  }
});

test("a daemon's address is the public URL when there is one and the address the relay listens on when there is not, never what a request's headers say", () => {
  expect(
    endpointAddressOf("https://relay.example/", {
      hostname: "0.0.0.0",
      port: 7430,
    }),
  ).toEqual({ origin: "https://relay.example", host: "relay.example" });
  expect(
    endpointAddressOf(null, { hostname: "127.0.0.1", port: 7430 }),
  ).toEqual({ origin: "http://127.0.0.1:7430", host: "127.0.0.1:7430" });
  expect(endpointAddressOf(null, { hostname: "::1", port: 7430 })).toEqual({
    origin: "http://[::1]:7430",
    host: "[::1]:7430",
  });
});

test("a claim signed for the host a caller names in its own headers is refused: the relay binds a claim to the address it listens on", async () => {
  const relay = started(null);
  try {
    const { key, route } = await keyed();
    const named = await claimed(relay, key, route, "other-relay.example", {
      host: "other-relay.example",
      "x-forwarded-host": "other-relay.example",
      "x-forwarded-proto": "https",
    });
    expect(await closedCode(named)).toBe(ROUTE_REFUSED_CODE);
    const own = await claimed(relay, key, route, `127.0.0.1:${relay.port}`, {
      host: "other-relay.example",
      "x-forwarded-host": "other-relay.example",
    });
    expect(await control(own, "hello")).toEqual({
      t: "hello",
      origin: `http://127.0.0.1:${relay.port}`,
      base: `/r/${route}`,
    });
    own.close();
  } finally {
    await relay.stop();
  }
});

test("the program's words: a port, and a host and a public URL only when told", () => {
  expect(relayArgsOf(["--port", "7430"])).toEqual({
    kind: "args",
    hostname: "127.0.0.1",
    port: 7430,
    publicUrl: null,
    endsWithParent: false,
  });
  expect(
    relayArgsOf([
      "--port",
      "7430",
      "--ends-with-parent",
      "--public-url",
      "https://relay.example",
    ]),
  ).toEqual({
    kind: "args",
    hostname: "127.0.0.1",
    port: 7430,
    publicUrl: "https://relay.example",
    endsWithParent: true,
  });
  expect(
    relayArgsOf([
      "--port",
      "0",
      "--host",
      "0.0.0.0",
      "--public-url",
      "https://relay.example",
    ]),
  ).toEqual({
    kind: "args",
    hostname: "0.0.0.0",
    port: 0,
    publicUrl: "https://relay.example",
    endsWithParent: false,
  });
  expect(relayArgsOf(["--port", "1", "--host", "0.0.0.0"])).toEqual({
    kind: "refused",
    why: "a relay that listens beyond this machine is told its public address with --public-url: a daemon's claim is signed for that address, and the relay does not take it from a caller",
  });
  for (const here of ["127.0.0.1", "::1", "localhost"])
    expect(relayArgsOf(["--port", "1", "--host", here]).kind).toBe("args");
  expect(relayArgsOf([])).toEqual({
    kind: "refused",
    why: "say which port to listen on with --port",
  });
  for (const port of ["x", "-1", "65536", "1.5"])
    expect(relayArgsOf(["--port", port])).toEqual({
      kind: "refused",
      why: `${port} is not a port`,
    });
  expect(relayArgsOf(["--port", "1", "--public-url", "relay.example"])).toEqual(
    { kind: "refused", why: "relay.example is not an http or https address" },
  );
  expect(relayArgsOf(["--port", "1", "--color"])).toEqual({
    kind: "refused",
    why: "--color is not a word the relay knows",
  });
  expect(relayArgsOf(["--port"])).toEqual({
    kind: "refused",
    why: "--port needs a value",
  });
});

test("the program on this machine listens on 127.0.0.1 at the port it is given, answers, and stops", async () => {
  const spawned = await world.processes.pipe(
    command(process.execPath, [MAIN, "--port", "0"], import.meta.dir),
  );
  if (spawned.kind !== "started")
    throw new Error(`the relay did not start: ${JSON.stringify(spawned)}`);
  const { piped } = spawned;
  try {
    const reader = piped.output.getReader();
    const first = await within(clock, WAIT_MS, reader.read(), () => ({
      done: true as const,
      value: undefined,
    }));
    const said = new TextDecoder().decode(first.value);
    const url = /listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(said)?.[1];
    if (url === undefined)
      throw new Error(`the relay said ${JSON.stringify(said)}`);
    expect(await (await fetch(`${url}/health`)).json()).toEqual({
      relay: "tend",
      routes: 0,
    });
    reader.releaseLock();
  } finally {
    await piped.group.kill();
  }
});

test("a line that drops what is sent to it is closed, so its bytes are never lost in silence; one that takes them or queues them stays", () => {
  const lineThat = (answers: number) => {
    const closes: number[] = [];
    const line = routeSocketOf({
      send: () => answers,
      close: (code) => closes.push(code ?? 0),
      ping: () => 0,
    });
    line.send(new Uint8Array([1]));
    return closes;
  };
  expect([lineThat(0), lineThat(-1), lineThat(1)]).toEqual([[1013], [], []]);
});

test("told to end with its parent, the relay stops listening once the program that started it is gone", async () => {
  const parent = `const child = Bun.spawn([process.execPath, ${JSON.stringify(MAIN)}, "--port", "0", "--ends-with-parent"], { stdout: "pipe", stderr: "inherit", detached: true })
const reader = child.stdout.getReader()
process.stdout.write(new TextDecoder().decode((await reader.read()).value))
process.exit(0)`;
  const spawned = await world.processes.pipe(
    command(process.execPath, ["-e", parent], import.meta.dir),
  );
  if (spawned.kind !== "started")
    throw new Error(`the parent did not start: ${JSON.stringify(spawned)}`);
  const said = new TextDecoder().decode(
    (
      await within(
        clock,
        WAIT_MS,
        spawned.piped.output.getReader().read(),
        () => ({ done: true as const, value: undefined }),
      )
    ).value,
  );
  const url = /listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(said)?.[1];
  if (url === undefined)
    throw new Error(`the relay said ${JSON.stringify(said)}`);
  await spawned.piped.group.wait();
  const answers = async (): Promise<boolean> =>
    fetch(`${url}/health`).then(
      () => true,
      () => false,
    );
  const started = clock.monotonic();
  while ((await answers()) && clock.monotonic() - started < WAIT_MS)
    await Bun.sleep(50);
  expect(await answers()).toBe(false);
});

test("the relay observes a parent lost at the instant it announces its address", async () => {
  const child = `
    process.argv = [process.execPath, ${JSON.stringify(MAIN)}, "--port", "0", "--ends-with-parent"]
    let parent = process.ppid
    Object.defineProperty(process, "ppid", { get: () => parent })
    const announce = process.stdout.write.bind(process.stdout)
    process.stdout.write = (line) => {
      const sent = announce(line)
      parent = 1
      return sent
    }
    await import(${JSON.stringify(MAIN)})
  `;
  const spawned = await world.processes.pipe(
    command(process.execPath, ["-e", child], import.meta.dir),
  );
  if (spawned.kind !== "started")
    throw new Error("The relay could not be started");
  const { piped } = spawned;
  try {
    const ended = await within(clock, WAIT_MS, piped.group.wait(), () => null);
    expect(ended).toEqual({ kind: "code", code: 0 });
    expect(
      new TextDecoder().decode((await piped.output.getReader().read()).value),
    ).toContain("listening on http://127.0.0.1:");
  } finally {
    await piped.group.kill();
  }
});
