import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmod,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";

import { lines } from "../../packages/programs/src/lines";
import {
  PLANT_WORDS,
  RoleId,
  startedBy,
  type Answer,
  type TendyLine,
  type TranscriptPage,
  type TranscriptRow,
  SayId,
} from "../../packages/protocol/src/index";
import {
  CODE,
  DAEMON_ENV,
  MAIN,
  PROGRAM,
  programmed,
  sender,
  standingIn,
  type Sent,
  waiting,
  type Waiting,
} from "./daemon";
import { installUnder } from "../../packages/world/src/install";

type Seen = {
  readonly put: Sent;
  readonly firstExit: number;
  readonly second: {
    readonly exit: number;
    readonly said: string;
    readonly pid: number;
  };
  readonly peek: Sent;
  readonly stillServes: Sent;
  readonly secondBuilder: string;
  readonly firstBuilder: string;
  readonly before: readonly TranscriptRow[];
  readonly after: Sent;
  readonly kept: {
    readonly listed: readonly TendyLine[];
    readonly before: readonly TendyLine[];
    readonly said: Sent;
    readonly rows: readonly TranscriptRow[];
    readonly conversations: readonly string[];
    readonly args: string;
  };
};

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

type Running = {
  readonly daemon: Bun.Subprocess<"ignore", "pipe", "pipe">;
  readonly send: ReturnType<typeof sender>;
  readonly app: string;
  readonly waits: Waiting;
};

const daemonOn = async (under: string, program: string): Promise<Running> => {
  const socket = installUnder(under).socket;
  const daemon = Bun.spawn(
    [
      process.execPath,
      MAIN,
      "--under",
      under,
      "--code",
      CODE,
      "--build",
      "tracer",
    ],
    { env: DAEMON_ENV, stdin: "ignore", stdout: "pipe", stderr: "pipe" },
  );
  const first = await lines(daemon.stdout).next();
  if (first.done || !first.value.includes(socket))
    throw new Error(
      `the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`,
    );
  const app = await readFile(`${under}/credentials/app`, "utf8");
  await programmed(socket, app, standingIn(program, ["local"]));
  return {
    daemon,
    send: sender(socket),
    app,
    waits: await waiting(socket, app, AbortSignal.timeout(25_000)),
  };
};

const builderOf = async (
  running: Running,
  under: string,
): Promise<{ readonly id: string; readonly token: string }> => {
  const roster = (
    await running.send("POST", "/v1/rpc/tendies.list", running.app, {})
  ).body as readonly TendyLine[];
  const home = roster.find((tendy) => tendy.parent === null)!;
  await running.send("POST", "/v1/rpc/settings.write", running.app, {
    tendy: home.id,
    id: "gate.safety",
    path: [],
    value: "yolo",
    typed: "let every call through",
  });
  const answer = (
    await running.send("POST", "/v1/rpc/tendies.start", running.app, {
      role: RoleId.spelled("builder"),
      parent: home.id,
      name: null,
      brief: "",
      machine: "local",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    })
  ).body as Answer;
  const started = startedBy(answer);
  if (started === null)
    throw new Error(
      `tendies.start did not start a Builder: ${JSON.stringify(answer)}`,
    );
  const tokenFile = `${under}/work/${started}/token`;
  await running.waits.until(
    tokenFile,
    () => exists(tokenFile),
    (there) => there,
  );
  return { id: started, token: await readFile(tokenFile, "utf8") };
};

const rowsOf = async (
  running: Running,
  tendy: string,
): Promise<readonly TranscriptRow[]> =>
  (
    (
      await running.send("POST", "/v1/rpc/tendies.transcript", running.app, {
        tendy,
        at: null,
      })
    ).body as TranscriptPage
  ).rows
    .map((one) => one.row)
    .filter((row) => row.kind !== "turn");

const restarted = async (root: string): Promise<Seen> => {
  const under = `${root}/u`;
  const program = `${root}/program`;
  await writeFile(program, PROGRAM);
  await chmod(program, 0o755);
  const first = await daemonOn(under, program);
  const kept: Bun.Subprocess[] = [first.daemon];
  try {
    const builder = await builderOf(first, under);
    const put = await first.send("POST", "/v1/rpc/tools.call", builder.token, {
      call: "shelf.put",
      input: { item: "jam" },
    });
    await first.send("POST", "/v1/rpc/tendies.say", first.app, {
      tendy: builder.id,
      words: "hello",
      id: "say-hello",
      goes: "now",
      files: [],
      pointed: [],
    });
    const before = await first.waits.until(
      "the answer to hello",
      () => rowsOf(first, builder.id),
      (seen) => seen.some((row) => row.kind === "agent"),
    );

    const intruder = Bun.spawn(
      [
        process.execPath,
        MAIN,
        "--under",
        under,
        "--code",
        CODE,
        "--build",
        "tracer",
      ],
      { env: DAEMON_ENV, stdin: "ignore", stdout: "pipe", stderr: "pipe" },
    );
    kept.push(intruder);
    const exit = await intruder.exited;
    const said = await new Response(intruder.stderr).text();
    const stillServes = await first.send(
      "POST",
      "/v1/rpc/tools.call",
      builder.token,
      { call: "shelf.peek", input: {} },
    );

    const roster = (
      await first.send("POST", "/v1/rpc/tendies.list", first.app, {})
    ).body as readonly TendyLine[];
    first.daemon.kill("SIGTERM");
    const firstExit = await first.daemon.exited;

    const second = await daemonOn(under, program);
    kept.push(second.daemon);
    const after = await builderOf(second, under);
    const peek = await second.send("POST", "/v1/rpc/tools.call", after.token, {
      call: "shelf.peek",
      input: {},
    });
    const read = await second.send(
      "POST",
      "/v1/rpc/tendies.transcript",
      second.app,
      { tendy: builder.id, at: null },
    );
    const listed = (
      await second.send("POST", "/v1/rpc/tendies.list", second.app, {})
    ).body as readonly TendyLine[];
    const resumed = await second.send(
      "POST",
      "/v1/rpc/tendies.say",
      second.app,
      {
        tendy: builder.id,
        words: "are you back?",
        id: "say-back",
        goes: "now",
        files: [],
        pointed: [],
      },
    );
    const rows = await second.waits.until(
      "the answer to are you back?",
      () => rowsOf(second, builder.id),
      (seen) =>
        seen.some(
          (row) =>
            row.kind === "agent" && row.words === "I heard: are you back?",
        ),
    );
    const work = `${under}/work/${builder.id}`;
    const conversations = (await readFile(`${work}/conversations`, "utf8"))
      .trim()
      .split("\n");
    const args = await readFile(`${work}/args`, "utf8");
    second.daemon.kill("SIGTERM");
    await second.daemon.exited;
    return {
      put,
      stillServes,
      firstExit,
      second: { exit, said, pid: first.daemon.pid },
      peek,
      secondBuilder: after.id,
      firstBuilder: builder.id,
      before,
      after: read,
      kept: {
        listed,
        before: roster,
        said: resumed,
        rows,
        conversations,
        args,
      },
    };
  } finally {
    kept.forEach((one) => one.kill("SIGKILL"));
  }
};

describe("the tracer: what a tool keeps survives a restart", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-restart-`);
    seen = await restarted(root);
  }, 30_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("a Builder puts jam on the shelf, the daemon stops on SIGTERM, and a Builder started after the restart peeks the jam", () => {
    expect([seen.put, seen.firstExit]).toEqual([
      { status: 200, body: { kind: "done", done: { items: ["jam"] } } },
      0,
    ]);
    expect(seen.peek).toEqual({
      status: 200,
      body: { kind: "done", done: { items: ["jam"] } },
    });
    expect(seen.secondBuilder).not.toBe(seen.firstBuilder);
  });

  test("the Builder started before the restart is listed after it under the same id and name, and words said to it are answered by a new run launched to resume the conversation the first one named", () => {
    const first = seen.kept.before.find((one) => one.id === seen.firstBuilder)!;
    const kept = seen.kept.listed.find((one) => one.id === seen.firstBuilder);
    const second =
      seen.kept.listed.find((one) => one.id === seen.secondBuilder)?.name ?? "";
    const plant = (name: string): boolean =>
      PLANT_WORDS.some(
        (word) => `${word[0]!.toUpperCase()}${word.slice(1)}` === name,
      );
    expect([kept?.name, kept?.role, kept?.parent, plant(first.name)]).toEqual([
      first.name,
      first.role,
      first.parent,
      true,
    ]);
    expect([plant(second), second === first.name]).toEqual([true, false]);
    expect((seen.kept.said.body as { kind: string }).kind).toBe("done");
    expect(
      seen.kept.rows.filter((row) => row.kind !== "thinking").slice(-2),
    ).toEqual([
      {
        kind: "person",
        words: "are you back?",
        id: SayId.spelled("say-back"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      {
        kind: "agent",
        words: "I heard: are you back?",
        ended: { kind: "whole" },
      },
    ]);
    expect([
      seen.kept.conversations.length,
      seen.kept.conversations[1],
    ]).toEqual([2, seen.kept.conversations[0]]);
    expect(seen.kept.args.split("\n")).toContain("--resume");
    expect(seen.kept.args).toContain(seen.kept.conversations[0]!);
  });

  test("a transcript written before the restart is read through tendies.transcript for that Tendy after it", () => {
    expect(seen.before.filter((row) => row.kind !== "thinking")).toEqual([
      {
        kind: "person",
        words: "hello",
        id: SayId.spelled("say-hello"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      { kind: "agent", words: "I heard: hello", ended: { kind: "whole" } },
    ]);
    expect(seen.after.status).toBe(200);
    expect(
      (seen.after.body as TranscriptPage).rows
        .map((one): TranscriptRow => one.row)
        .filter((row): boolean => row.kind !== "turn"),
    ).toEqual([...seen.before]);
  });

  test("a second daemon started on the same folder while the first runs exits non-zero, saying who holds it", () => {
    expect(seen.second.exit).not.toBe(0);
    expect(seen.stillServes).toEqual({
      status: 200,
      body: { kind: "done", done: { items: ["jam"] } },
    });
    expect(seen.second.said).toContain(
      `is held by the tend daemon with pid ${seen.second.pid}`,
    );
  });
});
