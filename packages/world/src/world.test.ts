import { afterAll, describe, expect, test } from "bun:test";
import {
  chmod,
  link,
  mkdir,
  mkdtemp,
  readlink,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  LINE_ECHO_CLOSE,
  LINE_ECHO_CODE,
  LINE_ECHO_REASON,
  NOISY,
  cryptographyContract,
  databasesContract,
  envContract,
  filesContract,
  gaugesContract,
  get,
  httpContract,
  idsContract,
  linesContract,
  processesContract,
  randomContract,
  socketsContract,
  timeContract,
  type Programs,
} from "./contract";
import {
  fakeEnv,
  fakeGauges,
  fakeHttp,
  fakeLines,
  fakeProcesses,
  fakeWorld,
  FAKE_START,
  manualClock,
  memFiles,
  seededRandom,
  seqIds,
  type FarEnd,
} from "./fake";
import { command, sleep, type Command } from "./index";
import { installUnder } from "./install";
import { realWorld } from "./real";
import { realLines } from "./real-line";

const encoded = (words: string): Uint8Array => new TextEncoder().encode(words);
const ended = (stdout: string) =>
  ({
    kind: "ends",
    output: {
      exit: { kind: "code", code: 0 },
      stdout: encoded(stdout),
      stderr: new Uint8Array(),
    },
  }) as const;

const FAKE_PROGRAMS: Programs = {
  echo: "/bin/echo",
  env: "/usr/bin/env",
  sleep: "/bin/sleep",
  cat: "/bin/cat",
  sh: "/bin/sh",
  missing: "/no/such/program",
};

const REAL_PROGRAMS: Programs = {
  echo: Bun.which("echo") ?? "/bin/echo",
  env: Bun.which("env") ?? "/usr/bin/env",
  sleep: Bun.which("sleep") ?? "/bin/sleep",
  cat: Bun.which("cat") ?? "/bin/cat",
  sh: Bun.which("sh") ?? "/bin/sh",
  missing: "/no/such/program",
};

timeContract("fake", () => {
  const clock = manualClock(FAKE_START);
  return {
    clock,
    pass: async (ms) => {
      clock.advance(ms);
    },
  };
});
idsContract("fake", seqIds);
gaugesContract("fake", fakeGauges);
randomContract("fake", () => seededRandom(0n));
cryptographyContract("fake", () => fakeWorld(FAKE_START).world.crypto);
envContract("fake", () => {
  const env = fakeEnv();
  env.set("TEND_WORLD_SET", "set");
  return { env, set: ["TEND_WORLD_SET", "set"], unset: "TEND_WORLD_UNSET" };
});
processesContract("fake", async () => {
  const processes = fakeProcesses();
  processes.scriptArgs(FAKE_PROGRAMS.echo, ["hello"], ended("hello\n"));
  processes.script(FAKE_PROGRAMS.env, ended("TEND_ONLY=this\n"));
  processes.script(FAKE_PROGRAMS.sleep, { kind: "runs" });
  processes.script(FAKE_PROGRAMS.cat, { kind: "runs" });
  processes.scriptArgs(FAKE_PROGRAMS.sh, ["-c", NOISY], {
    kind: "ends",
    output: {
      exit: { kind: "code", code: 0 },
      stdout: encoded("done\n"),
      stderr: encoded(`${"e".repeat(70_000)}last words`),
    },
  });
  const playCat = async (): Promise<void> => {
    const cat = await processes.piped();
    await cat.says.write(await new Response(cat.sent).bytes());
    await cat.says.close();
    processes.end(cat.group, { kind: "code", code: 0 });
    await playCat();
  };
  void playCat();
  return { processes, cwd: "/fake", programs: FAKE_PROGRAMS };
});
filesContract("fake", async () => {
  const files = memFiles();
  await files.createDirAll("/fake/root");
  return { files, root: "/fake/root" };
});
databasesContract("fake", async () => {
  const fake = fakeWorld(FAKE_START);
  await fake.files.createDirAll("/fake/root");
  return {
    databases: fake.world.databases,
    files: fake.files,
    root: "/fake/root",
  };
});
httpContract("fake", () => {
  const http = fakeHttp();
  const base = "http://fake.test";
  http.respond("GET", `${base}/ping`, {
    kind: "response",
    status: 200,
    headers: [],
    body: encoded("pong"),
  });
  http.respond("POST", `${base}/echo`, {
    kind: "response",
    status: 200,
    headers: [],
    body: encoded("hi"),
  });
  http.respondNever("GET", `${base}/stall`);
  http.respondStreamed("GET", `${base}/trickle`, {
    kind: "response",
    status: 200,
    headers: [],
    body: new ReadableStream({
      start: (controller) => controller.enqueue(encoded("part").slice()),
    }),
  });
  const moved = {
    kind: "response" as const,
    status: 302,
    headers: [["location", "/ping"] as const],
    body: new Uint8Array(),
  };
  http.respond("GET", `${base}/moved`, moved);
  http.respond("GET", `${base}/moved`, moved);
  return { http, base, unreachable: "http://127.0.0.1:1" };
});

socketsContract("fake", async () => {
  const fake = fakeWorld(FAKE_START);
  return {
    sockets: fake.world.sockets,
    http: fake.world.http,
    folder: "/fake/sockets",
  };
});

const echoing = (far: FarEnd) => ({
  text: (message: string) =>
    message === LINE_ECHO_CLOSE
      ? far.close(LINE_ECHO_CODE, LINE_ECHO_REASON)
      : far.send(message),
  bytes: (message: Uint8Array) => far.send(message),
  closed: () => {},
});

linesContract("fake", async () => {
  const lines = fakeLines();
  lines.answer("ws://echo.test", (_url, far) => echoing(far));
  return {
    lines,
    echo: "ws://echo.test/r/line",
    nothing: "ws://nothing.test/r/line",
  };
});

const real = realWorld();
const folders: string[] = [];
const scratch = async (): Promise<string> => {
  const folder = await mkdtemp(join(tmpdir(), "tend-world-"));
  folders.push(folder);
  return folder;
};

const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: async (request) => {
    const path = new URL(request.url).pathname;
    if (path === "/ping") return new Response("pong");
    if (path === "/echo") return new Response(await request.arrayBuffer());
    if (path === "/stall") return new Promise<Response>(() => {});
    if (path === "/trickle")
      return new Response(
        new ReadableStream({
          start: (controller) => controller.enqueue(encoded("part")),
        }),
      );
    if (path === "/moved")
      return new Response(null, {
        status: 302,
        headers: { location: "/ping" },
      });
    if (path === "/to") {
      const { searchParams } = new URL(request.url);
      return new Response(null, {
        status: Number(searchParams.get("status")),
        headers: { location: searchParams.get("at")! },
      });
    }
    if (path === "/loop")
      return new Response(null, {
        status: 302,
        headers: { location: "/loop" },
      });
    if (path === "/told")
      return Response.json({
        method: request.method,
        body: await request.text(),
        type: request.headers.get("content-type"),
        authorization: request.headers.get("authorization"),
        cookie: request.headers.get("cookie"),
        kept: request.headers.get("x-tend"),
      });
    return new Response("not here", { status: 404 });
  },
});

const echoServer = Bun.serve<null>({
  port: 0,
  hostname: "127.0.0.1",
  fetch: (request, served) =>
    served.upgrade(request, { data: null })
      ? undefined
      : new Response("a line", { status: 426 }),
  websocket: {
    message: (ws, message) => {
      if (message === LINE_ECHO_CLOSE)
        ws.close(LINE_ECHO_CODE, LINE_ECHO_REASON);
      else ws.send(message);
    },
  },
});

afterAll(async () => {
  await echoServer.stop(true);
  await server.stop(true);
  await Promise.all(
    folders.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

process.env.TEND_WORLD_SET = "set";
delete process.env.TEND_WORLD_UNSET;

timeContract("real", () => ({
  clock: real.clock,
  pass: (ms) => sleep(real.clock, ms + 2, null),
}));
idsContract("real", () => real.ids);
gaugesContract("real", () => real.gauges);
randomContract("real", () => real.random);
cryptographyContract("real", () => real.crypto);
envContract("real", () => ({
  env: real.env,
  set: ["TEND_WORLD_SET", "set"],
  unset: "TEND_WORLD_UNSET",
}));
processesContract("real", async () => {
  const cwd = await scratch();
  return {
    processes: real.processes,
    cwd,
    programs: { ...REAL_PROGRAMS, missing: join(cwd, "no-such-program") },
  };
});
filesContract("real", async () => ({
  files: real.files,
  root: await scratch(),
}));
test("a FIFO is refused without waiting on it, and a file with a second name is refused", async () => {
  const root = await real.files.canonicalize(await scratch());
  const fifo = join(root, "pipe.html");
  expect(Bun.spawnSync(["mkfifo", fifo]).exitCode).toBe(0);
  await writeFile(join(root, "page.html"), "<p>Juniper</p>");
  await link(join(root, "page.html"), join(root, "also.html"));
  expect([
    await real.files.readRegular(fifo, 1024),
    await real.files.readRegular(join(root, "page.html"), 1024),
  ]).toEqual([{ kind: "special" }, { kind: "named twice" }]);
});

databasesContract("real", async () => ({
  databases: real.databases,
  files: real.files,
  root: await scratch(),
}));
httpContract("real", () => ({
  http: real.http,
  base: `http://127.0.0.1:${server.port}`,
  unreachable: "http://127.0.0.1:1",
}));

const movedTo = (at: string, status: number): string =>
  `http://127.0.0.1:${server.port}/to?status=${status}&at=${encodeURIComponent(at)}`;

test("with a proxy set, a request to this computer goes around it, and one that leaves it does not", async () => {
  const proxy = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => new Response("proxy"),
  });
  const before = { ...process.env };
  process.env.HTTP_PROXY = process.env.http_proxy = proxy.url.href;
  delete process.env.NO_PROXY;
  delete process.env.no_proxy;
  const saidAt = async (url: string) => {
    const answer = await real.http.send(get(url), null);
    return answer.kind === "response"
      ? new TextDecoder().decode(answer.body)
      : answer.kind;
  };
  try {
    expect([
      await saidAt(`http://127.0.0.1:${server.port}/ping`),
      await saidAt(`http://localhost:${server.port}/ping`),
      await saidAt("http://127.0.0.1:1/"),
      await saidAt("http://[::1]:1/"),
      await saidAt("http://outside.invalid/"),
      await saidAt(movedTo("http://outside.invalid/", 302)),
      await saidAt(
        movedTo(movedTo(`http://localhost:${server.port}/ping`, 307), 302),
      ),
    ]).toEqual([
      "pong",
      "pong",
      "unreachable",
      "unreachable",
      "proxy",
      "proxy",
      "pong",
    ]);
  } finally {
    for (const name of ["HTTP_PROXY", "http_proxy", "NO_PROXY", "no_proxy"])
      if (before[name] === undefined) delete process.env[name];
      else process.env[name] = before[name];
    await proxy.stop(true);
  }
});

test("a redirect from this computer keeps the method and body only where its status says so, and takes no credentials to another origin", async () => {
  const other = `http://localhost:${server.port}/told`;
  const toldAt = async (at: string, status: number) => {
    const answer = await real.http.send(
      {
        ...get(movedTo(at, status)),
        method: "POST",
        headers: [
          ["content-type", "text/plain"],
          ["authorization", "Bearer made-up"],
          ["cookie", "made=up"],
          ["x-tend", "1"],
        ],
        body: new TextEncoder().encode("hi"),
      },
      null,
    );
    return answer.kind === "response"
      ? JSON.parse(new TextDecoder().decode(answer.body))
      : answer;
  };
  const posted = { method: "POST", body: "hi", type: "text/plain" };
  const got = { method: "GET", body: "", type: null };
  const known = { authorization: "Bearer made-up", cookie: "made=up" };
  const stranger = { authorization: null, cookie: null };
  expect([
    await toldAt("/told", 307),
    await toldAt("/told", 308),
    await toldAt("/told", 301),
    await toldAt("/told", 302),
    await toldAt("/told", 303),
    await toldAt(other, 307),
  ]).toEqual([
    { ...posted, ...known, kept: "1" },
    { ...posted, ...known, kept: "1" },
    { ...got, ...known, kept: "1" },
    { ...got, ...known, kept: "1" },
    { ...got, ...known, kept: "1" },
    { ...posted, ...stranger, kept: "1" },
  ]);
});

test("a redirect from this computer that never ends, or leads to a file, is broken", async () => {
  const file = join(await scratch(), "secret");
  await writeFile(file, "made-up secret");
  const loop = `http://127.0.0.1:${server.port}/loop`;
  const answers = [
    await real.http.send(get(loop), null),
    await real.http.send(get(movedTo(`file://${file}`, 302)), null),
  ];
  expect(answers.map(({ kind }) => kind)).toEqual(["broken", "broken"]);
});

socketsContract("real", async () => ({
  sockets: real.sockets,
  http: real.http,
  folder: await scratch(),
}));
linesContract("real", async () => ({
  lines: realLines,
  echo: `ws://127.0.0.1:${echoServer.port}/r/line`,
  nothing: "ws://127.0.0.1:1/r/line",
}));

test("a real dial nobody answers is let go when it is stopped: the far end sees it close", async () => {
  const reached = Promise.withResolvers<void>();
  const left = Promise.withResolvers<void>();
  const silent = Bun.listen({
    hostname: "127.0.0.1",
    port: 0,
    socket: {
      data: () => reached.resolve(),
      close: () => left.resolve(),
    },
  });
  try {
    const stop = new AbortController();
    const dialing = realLines.dialUntil(
      `ws://127.0.0.1:${silent.port}/r/line`,
      { text: () => {}, bytes: () => {}, closed: () => {} },
      stop.signal,
    );
    await reached.promise;
    stop.abort();
    expect((await dialing).kind).toBe("unreachable");
    await left.promise;
  } finally {
    silent.stop(true);
  }
});

const HOLDER = join(import.meta.dir, "real.ts");

const holdingChild = (lockFile: string, cwd: string): Command => ({
  ...command(
    process.execPath,
    [
      "-e",
      [
        `const { realWorld } = await import(${JSON.stringify(HOLDER)})`,
        `const taken = await realWorld().files.lock(${JSON.stringify(lockFile)}, "the child")`,
        `console.log(taken.kind)`,
        `setInterval(() => {}, 1000)`,
      ].join("\n"),
    ],
    cwd,
  ),
  env: [
    ["PATH", real.env.var("PATH") ?? ""],
    ["HOME", real.env.var("HOME") ?? cwd],
  ],
});

describe("the real heap gauge reads in constant time (R-708)", () => {
  test("it is the heap in use that process.memoryUsage reports", () => {
    const read = real.gauges.heapBytes();
    const after = process.memoryUsage().heapUsed;
    expect(
      read === null ? null : Math.abs(read - after) < 64 * 1024 * 1024,
    ).toBe(true);
  });
});

describe("real adapters, beyond the shared contract", () => {
  test("a lock holds against another process and ends with its holder's process", async () => {
    const root = await scratch();
    const lockFile = `${root}/held.lock`;
    const started = await real.processes.pipe(holdingChild(lockFile, root));
    if (started.kind !== "started")
      throw new Error(`the holding child did not start: ${started.kind}`);
    const reader = started.piped.output.getReader();
    const said = await reader.read();
    expect(new TextDecoder().decode(said.value)).toBe("locked\n");
    expect(await real.files.lock(lockFile, "this process")).toEqual({
      kind: "held",
      by: "the child",
    });
    await started.piped.group.kill();
    const taken = await real.files.lock(lockFile, "this process");
    expect(taken.kind).toBe("locked");
    if (taken.kind === "locked") await taken.lock.release();
  });

  test("a lock nobody kept a hold of still holds until it is released", async () => {
    const root = await scratch();
    const lockFile = JSON.stringify(`${root}/dropped.lock`);
    const dropping = await real.processes.run(
      {
        ...command(
          process.execPath,
          [
            "-e",
            [
              `const { realWorld } = await import(${JSON.stringify(HOLDER)})`,
              `const { sleep } = await import(${JSON.stringify(join(import.meta.dir, "index.ts"))})`,
              `const world = realWorld()`,
              `const dropped = async () => (await world.files.lock(${lockFile}, "the first")).kind`,
              `const first = await dropped()`,
              `Bun.gc(true)`,
              `for (let pass = 0; pass < 5; pass += 1) await sleep(world.clock, 5, null)`,
              `console.log(JSON.stringify([first, await world.files.lock(${lockFile}, "the second")]))`,
            ].join("\n"),
          ],
          root,
        ),
        env: [
          ["PATH", real.env.var("PATH") ?? ""],
          ["HOME", real.env.var("HOME") ?? root],
        ],
      },
      null,
    );
    expect([dropping.exit, new TextDecoder().decode(dropping.stdout)]).toEqual([
      { kind: "code", code: 0 },
      `["locked",{"kind":"held","by":"the first"}]\n`,
    ]);
  });

  test("the real clock reads the zone its process runs in: the machine's own when no TZ is set, never UTC for want of one", async () => {
    const root = await scratch();
    const zoneIn = async (
      env: readonly (readonly [string, string])[],
    ): Promise<string> => {
      const ran = await real.processes.run(
        {
          ...command(
            process.execPath,
            [
              "-e",
              [
                `const { realWorld } = await import(${JSON.stringify(HOLDER)})`,
                `console.log(JSON.stringify([realWorld().clock.zone(), new Intl.DateTimeFormat().resolvedOptions().timeZone]))`,
              ].join("\n"),
            ],
            root,
          ),
          env: [
            ["PATH", real.env.var("PATH") ?? ""],
            ["HOME", real.env.var("HOME") ?? root],
            ...env,
          ],
        },
        null,
      );
      const [zone, machine] = JSON.parse(
        new TextDecoder().decode(ran.stdout),
      ) as [string, string];
      return zone === machine
        ? zone
        : `${zone} but the process runs in ${machine}`;
    };
    const offsets = (zone: string): readonly string[] =>
      [Date.UTC(2026, 0, 1), Date.UTC(2026, 6, 1)].map((ms) =>
        new Intl.DateTimeFormat("en-US", {
          timeZone: zone,
          timeZoneName: "longOffset",
        }).format(ms),
      );
    expect([
      offsets(await zoneIn([])),
      await zoneIn([["TZ", "Asia/Tokyo"]]),
    ]).toEqual([
      offsets((await readlink("/etc/localtime")).split("zoneinfo/")[1]!),
      "Asia/Tokyo",
    ]);
  });

  test("a lock file is private to its owner, and so is a folder the lock had to make", async () => {
    const folder = `${await scratch()}/made`;
    const taken = await real.files.lock(
      `${folder}/writer.lock`,
      "this process",
    );
    if (taken.kind !== "locked") throw new Error("the lock was not taken");
    const modes = [
      (await stat(folder)).mode & 0o777,
      (await stat(`${folder}/writer.lock`)).mode & 0o777,
    ];
    await taken.lock.release();
    expect(modes).toEqual([0o700, 0o600]);
  });

  test("a run hands its program the input it was given", async () => {
    const cwd = await scratch();
    const fed = await real.processes.run(
      { ...command(REAL_PROGRAMS.cat, [], cwd), stdin: encoded("fed\n") },
      null,
    );
    expect(new TextDecoder().decode(fed.stdout)).toBe("fed\n");
  });

  test("a run keeps what its program says on its error stream apart from what it prints", async () => {
    const cwd = await scratch();
    const both = await real.processes.run(
      command("/bin/sh", ["-c", "echo out; echo err >&2; exit 3"], cwd),
      null,
    );
    expect([
      both.exit,
      new TextDecoder().decode(both.stdout),
      new TextDecoder().decode(both.stderr),
    ]).toEqual([{ kind: "code", code: 3 }, "out\n", "err\n"]);
  });

  test("a socket is readable only by its owner, inside a folder only its owner opens, and gone once closed", async () => {
    const root = await scratch();
    const socket = installUnder(`${root}/own`).socket;
    const listening = await real.sockets.listen(socket, async () => ({
      kind: "whole",
      status: 200,
      headers: [],
      body: new Uint8Array(),
    }));
    if (listening.kind !== "listening") throw new Error(listening.why);
    const modes = [
      (await stat(`${root}/own`)).mode & 0o777,
      (await stat(socket)).mode & 0o777,
    ];
    await listening.listener.close();
    expect([modes, await real.files.kind(socket)]).toEqual([
      [0o700, 0o600],
      { kind: "missing" },
    ]);
  });

  test("a socket is refused in a folder others may open, and over a file that is not a socket", async () => {
    const root = await scratch();
    await mkdir(`${root}/open`);
    await chmod(`${root}/open`, 0o755);
    await writeFile(`${root}/plain`, "not a socket");
    const serve = async () =>
      ({
        kind: "whole",
        status: 200,
        headers: [],
        body: new Uint8Array(),
      }) as const;
    const open = await real.sockets.listen(
      installUnder(`${root}/open`).socket,
      serve,
    );
    const over = await real.sockets.listen(`${root}/plain`, serve);
    expect([open.kind, over.kind]).toEqual(["refused", "refused"]);
  });

  test("a stream that says nothing for longer than Bun's ten idle seconds is still open when its next line comes", async () => {
    const root = await scratch();
    const socket = `${root}/quiet.sock`;
    const later = Promise.withResolvers<void>();
    const quiet = async function* (): AsyncGenerator<Uint8Array> {
      yield encoded("first\n");
      await later.promise;
      yield encoded("second\n");
    };
    const listening = await real.sockets.listen(socket, async () => ({
      kind: "lines",
      status: 200,
      headers: [],
      lines: quiet(),
    }));
    if (listening.kind !== "listening") throw new Error(listening.why);
    const response = await fetch("http://tend/", { unix: socket });
    const reading = (async () => {
      const got: string[] = [];
      for await (const chunk of response.body!)
        got.push(new TextDecoder().decode(chunk).trim());
      return got;
    })().catch((error: unknown) => [`broke: ${String(error)}`]);
    await Bun.sleep(11_000);
    later.resolve();
    const got = await reading;
    await listening.listener.close();
    expect(got).toEqual(["first", "second"]);
  }, 25_000);

  test("a socket left by a process that is gone is taken over", async () => {
    const root = await scratch();
    const socket = `${root}/left.sock`;
    const leaving = command(
      process.execPath,
      [
        "-e",
        `require("node:net").createServer().listen(${JSON.stringify(socket)}, () => console.log("up"))`,
      ],
      root,
    );
    const started = await real.processes.pipe({
      ...leaving,
      env: [["PATH", real.env.var("PATH") ?? ""]],
    });
    if (started.kind !== "started")
      throw new Error(`the leaving child did not start: ${started.kind}`);
    await started.piped.output.getReader().read();
    await started.piped.group.kill();
    const left = (await stat(socket)).isSocket();
    const listening = await real.sockets.listen(socket, async () => ({
      kind: "whole",
      status: 200,
      headers: [],
      body: encoded("taken"),
    }));
    if (listening.kind !== "listening") throw new Error(listening.why);
    const answer = await real.http.send(
      {
        method: "GET",
        url: "http://tend/",
        socket,
        redirects: "follow",
        headers: [],
        body: new Uint8Array(),
      },
      null,
    );
    await listening.listener.close();
    expect([
      left,
      answer.kind === "response"
        ? new TextDecoder().decode(answer.body)
        : answer.kind,
    ]).toEqual([true, "taken"]);
  });

  test("an accepted socket is readable only by its owner, inside a folder only its owner opens, refused in a folder others may open, and gone once closed", async () => {
    const root = await scratch();
    await mkdir(`${root}/open`);
    await chmod(`${root}/open`, 0o755);
    const socket = `${root}/own/far.sock`;
    const accepting = await real.sockets.accept(socket);
    if (accepting.kind !== "accepting") throw new Error(accepting.why);
    const modes = [
      (await stat(`${root}/own`)).mode & 0o777,
      (await stat(socket)).mode & 0o777,
    ];
    await accepting.close();
    const open = await real.sockets.accept(`${root}/open/far.sock`);
    expect([modes, await real.files.kind(socket), open.kind]).toEqual([
      [0o700, 0o600],
      { kind: "missing" },
      "refused",
    ]);
  });

  test("many writes waiting on one slow reader warn of no leak, and each answers that it was not written once the connection goes", async () => {
    const root = await scratch();
    const accepting = await real.sockets.accept(`${root}/slow.sock`);
    if (accepting.kind !== "accepting") throw new Error(accepting.why);
    const dialed = await real.sockets.dial(`${root}/slow.sock`);
    if (dialed.kind !== "dialed") throw new Error(dialed.kind);
    const warned: string[] = [];
    const heard = (warning: Error): void => {
      warned.push(warning.name);
    };
    process.on("warning", heard);
    const writes = Array.from({ length: 24 }, () =>
      dialed.wire.write(new Uint8Array(1024 * 1024)),
    );
    await dialed.wire.incoming.cancel();
    const written = await Promise.all(writes);
    await new Promise<void>((resolve) => setImmediate(resolve));
    process.off("warning", heard);
    await accepting.close();
    expect([warned, written.at(-1)]).toEqual([[], false]);
  });

  test("an accepted socket left by a process that is gone is taken over, and a listened one is refused", async () => {
    const root = await scratch();
    const socket = `${root}/left.sock`;
    const leaving = command(
      process.execPath,
      [
        "-e",
        `require("node:net").createServer().listen(${JSON.stringify(socket)}, () => console.log("up"))`,
      ],
      root,
    );
    const started = await real.processes.pipe({
      ...leaving,
      env: [["PATH", real.env.var("PATH") ?? ""]],
    });
    if (started.kind !== "started")
      throw new Error(`the leaving child did not start: ${started.kind}`);
    await started.piped.output.getReader().read();
    const whileHeld = await real.sockets.accept(socket);
    await started.piped.group.kill();
    const taken = await real.sockets.accept(socket);
    if (taken.kind === "accepting") await taken.close();
    expect([whileHeld.kind, taken.kind]).toEqual(["refused", "accepting"]);
  });

  test("a private write is readable only by its owner, inside a folder only its owner opens", async () => {
    const root = await scratch();
    await real.files.writePrivate(`${root}/own/secret`, encoded("secret"));
    expect([
      (await stat(`${root}/own`)).mode & 0o777,
      (await stat(`${root}/own/secret`)).mode & 0o777,
    ]).toEqual([0o700, 0o600]);
  });
});
