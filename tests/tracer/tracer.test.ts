import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmod,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";

import {
  answerOf,
  dataReader,
  isRefused,
  type Refused,
} from "../../packages/client/src/index";
import { lines } from "../../packages/programs/src/lines";
import {
  RoleId,
  SettingId,
  startedBy,
  type AnswerOf,
  type InputOf,
  type ProcedureName,
  type TendyId,
  type TranscriptRow,
  SayId,
} from "../../packages/protocol/src/index";
import type { Tendy } from "../../packages/view/src/index";
import {
  CODE,
  DAEMON_ENV,
  MAIN,
  ORIGIN,
  PROGRAM,
  programmed,
  sender,
  type Sent,
  standingIn,
} from "./daemon";
import { installUnder } from "../../packages/world/src/install";

const SAID = "put jam on the shelf";

type Seen = {
  readonly health: Sent;
  readonly home: TendyId | null;
  readonly started: TendyId | null;
  readonly shown: Tendy | null;
  readonly said: AnswerOf<"tendies.say"> | Refused;
  readonly rows: readonly TranscriptRow[];
  readonly line: string;
  readonly streamed: readonly Streamed[];
  readonly runs: readonly string[];
  readonly tokenInArgs: boolean;
  readonly peek: Sent;
  readonly count: Sent;
  readonly refused: readonly number[];
  readonly aliveBefore: readonly boolean[];
  readonly aliveAfter: readonly boolean[];
  readonly exit: number;
  readonly socketLeft: boolean;
};

type Streamed = {
  readonly kind: string;
  readonly bytes: number;
  readonly whole: number;
  readonly items: readonly string[];
};

type WireLine = {
  readonly kind: string;
  readonly parts:
    | readonly {
        readonly part: string;
        readonly items: readonly { readonly at: number }[];
      }[]
    | undefined;
};

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const gone = async (pid: number): Promise<boolean> => {
  for (let tries = 0; tries < 200 && alive(pid); tries += 1)
    await Bun.sleep(10);
  return !alive(pid);
};

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

const traced = async (root: string): Promise<Seen> => {
  const under = `${root}/u`;
  const socket = installUnder(under).socket;
  const program = `${root}/program`;
  await writeFile(program, PROGRAM);
  await chmod(program, 0o755);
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
    { env: DAEMON_ENV, stdin: "ignore", stdout: "pipe", stderr: "inherit" },
  );
  try {
    const told = lines(daemon.stdout);
    const first = await told.next();
    if (first.done || !first.value.includes(socket))
      throw new Error(
        `the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`,
      );

    const send = sender(socket);
    const app = await readFile(`${under}/credentials/app`, "utf8");
    await programmed(socket, app, standingIn(program, ["local"]));
    const call = async <N extends ProcedureName>(
      name: N,
      input: InputOf<N>,
    ): Promise<AnswerOf<N> | Refused> => {
      const sent = await send("POST", `/v1/rpc/${name}`, app, input);
      return answerOf(name, sent.status, sent.body) as AnswerOf<N> | Refused;
    };

    const stopStream = new AbortController();
    const stream = await fetch(`${ORIGIN}/v1/data/stream`, {
      unix: socket,
      headers: { authorization: `Bearer ${app}` },
      signal: stopStream.signal,
    });
    const changes = lines(stream.body!);
    let tendies: readonly Tendy[] = [];
    const read = dataReader();
    const streamed: Streamed[] = [];
    const change = async (): Promise<void> => {
      const next = await changes.next();
      if (next.done) throw new Error("the data stream ended");
      const line = read(next.value);
      if (line.kind === "broken")
        throw new Error(
          `the data stream sent a line the app cannot read: ${line.why}`,
        );
      const wire = JSON.parse(next.value) as WireLine;
      const items = (wire.parts ?? []).flatMap((part) =>
        part.items.map((item) => `${part.part}[${item.at}]`),
      );
      streamed.push({
        kind: wire.kind,
        bytes: Buffer.byteLength(next.value),
        whole: Buffer.byteLength(
          JSON.stringify({ kind: "whole", sequence: 0, data: line.data }),
        ),
        items,
      });
      tendies = line.data.tendies;
    };
    const until = async <T>(
      read: () => Promise<T>,
      done: (value: T) => boolean,
    ): Promise<T> => {
      let value = await read();
      while (!done(value)) {
        await change();
        value = await read();
      }
      return value;
    };

    const health = await send("GET", "/v1/health", null, null);
    await change();
    const home = tendies.find((tendy) => tendy.parent === null)?.id ?? null;
    if (home === null)
      throw new Error("the data stream shows no Tendy in Home");
    await call("settings.write", {
      tendy: home,
      id: SettingId.spelled("gate.safety"),
      path: [],
      value: "yolo",
      typed: "let every call through",
    });
    const answer = await call("tendies.start", {
      name: null,
      role: RoleId.spelled("builder"),
      parent: home,
      brief: "",
      machine: "local",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    const started = isRefused(answer) ? null : startedBy(answer);
    if (started === null)
      throw new Error(
        `tendies.start did not start a Builder: ${JSON.stringify(answer)}`,
      );
    const shown = await until(
      async () => tendies.find((tendy) => tendy.id === started) ?? null,
      (tendy) => tendy !== null,
    );

    const said = await call("tendies.say", {
      tendy: started,
      words: SAID,
      id: SayId.spelled("say-103"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const rows = await until(
      async () => {
        const read = await call("tendies.transcript", {
          tendy: started,
          at: null,
        });
        return isRefused(read)
          ? []
          : read.rows
              .map((one) => one.row)
              .filter((row) => row.kind !== "turn");
      },
      (read) => read.some((row) => row.kind === "agent"),
    );
    const line = (await until(
      async () => tendies.find((tendy) => tendy.id === started)?.line ?? "",
      (said) => said !== "",
    )) as string;

    const work = `${under}/work/${started}`;
    const token = await readFile(`${work}/token`, "utf8");
    const args = await readFile(`${work}/args`, "utf8");
    const programPid = Number(await readFile(`${work}/pid`, "utf8"));
    const children = Bun.spawnSync(["pgrep", "-P", String(programPid)])
      .stdout.toString()
      .trim()
      .split("\n")
      .filter((pid) => pid !== "")
      .map(Number);
    const pids = [programPid, ...children];

    const peek = await send("POST", "/v1/rpc/tools.call", token, {
      call: "shelf.peek",
      input: {},
    });
    const count = await send("POST", "/v1/rpc/tools.call", token, {
      call: "shelf.count",
      input: {},
    });
    const refused = await Promise.all([
      send("POST", "/v1/rpc/tendies.list", null, {}),
      send("POST", "/v1/rpc/tendies.list", "0".repeat(64), {}),
      send("POST", "/v1/rpc/tendies.list", token, {}),
      send("GET", "/v1/data/stream", token, null),
      send("POST", "/v1/rpc/tools.call", app, {
        call: "shelf.peek",
        input: {},
      }),
      send("POST", "/v1/mcp", null, { jsonrpc: "2.0", id: 1, method: "ping" }),
    ]);
    const runs = await readdir(`${under}/runs`);
    const aliveBefore = pids.map(alive);

    stopStream.abort();
    daemon.kill("SIGTERM");
    const exit = await daemon.exited;
    return {
      health,
      home,
      started,
      shown,
      said,
      rows,
      line,
      streamed,
      runs,
      tokenInArgs: token === "" || args.includes(token),
      peek,
      count,
      refused: refused.map((one) => one.status),
      aliveBefore,
      aliveAfter: await Promise.all(
        pids.map(async (pid) => !(await gone(pid))),
      ),
      exit,
      socketLeft: await exists(socket),
    };
  } finally {
    daemon.kill("SIGKILL");
  }
};

describe("the tracer: a daemon, a program and its helper as real processes", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-tracer-`);
    seen = await traced(root);
  }, 30_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("the daemon answers health", () => {
    expect(seen.health).toMatchObject({
      status: 200,
      body: { status: "ready" },
    });
  });

  test("a Builder started under Home is answered by its Tendy, and the data stream shows it under Home wearing builder", () => {
    expect(seen.started).not.toBeNull();
    expect([seen.shown?.parent, seen.shown?.role]).toEqual([
      seen.home,
      RoleId.spelled("builder"),
    ]);
  });

  test("the person's words reach the program: the transcript holds them once, the thinking, a shelf.put that is done with its arguments and result, and the agent's words once, from one run", () => {
    expect(seen.said).toMatchObject({ kind: "done" });
    expect(seen.rows).toEqual([
      {
        kind: "person",
        words: SAID,
        id: SayId.spelled("say-103"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      {
        kind: "thinking",
        words: "Reading what was asked: put jam on the shelf",
        cut: { kind: "whole" },
      },
      {
        kind: "tool",
        tool: "shelf.put",
        called: { kind: "tend" },
        input: { kind: "said", input: { item: "jam" } },
        output: JSON.stringify({ kind: "done", done: { items: ["jam"] } }),
        outcome: { kind: "done" },
        cut: { kind: "whole" },
        edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
      },
      {
        kind: "agent",
        words: "I put jam on the shelf.",
        ended: { kind: "whole" },
      },
    ]);
    expect(seen.runs).toHaveLength(1);
  });

  test("the roster line carries the agent's last words", () => {
    expect(seen.line).toBe("I put jam on the shelf.");
  });

  test("the data stream sends the whole document first, then only what changed: the agent's last words come as the one Tendy that changed", () => {
    const [first, ...later] = seen.streamed;
    expect([
      first?.kind,
      later.length > 0 && later.every((one) => one.kind === "changed"),
    ]).toEqual(["whole", true]);
    const last = later.at(-1)!;
    expect(last.items).toEqual(["tendies[1]"]);
    expect(last.bytes).toBeLessThan(last.whole);
  });

  test("the program's tool call went through the helper as that Tendy: its credential, never an argument, peeks the jam and is denied a call its role does not pick", () => {
    expect(seen.tokenInArgs).toBe(false);
    expect(seen.peek).toEqual({
      status: 200,
      body: { kind: "done", done: { items: ["jam"] } },
    });
    expect(seen.count).toMatchObject({
      status: 200,
      body: { kind: "refused", refusal: { kind: { kind: "denied" } } },
    });
  });

  test("no credential, one the daemon never drew, a Tendy's on the app's routes and the app's on a Tendy's are all refused", () => {
    expect(seen.refused).toEqual([401, 401, 401, 401, 401, 401]);
  });

  test("stopping the daemon ends the program and its helper and removes the socket", () => {
    expect(seen.aliveBefore).toEqual([true, true]);
    expect([seen.exit, seen.aliveAfter, seen.socketLeft]).toEqual([
      0,
      [false, false],
      false,
    ]);
  });
});
