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

import {
  answerOf,
  isRefused,
  type Refused,
} from "../../packages/client/src/index";
import { lines } from "../../packages/programs/src/lines";
import {
  PLANT_WORDS,
  RoleId,
  SettingId,
  startedBy,
  type AnswerOf,
  type InputOf,
  type ProcedureName,
  type TendyId,
  type TendyLine,
  type TranscriptRow,
  type WorkState,
  SayId,
} from "../../packages/protocol/src/index";
import {
  CODE,
  DAEMON_ENV,
  MAIN,
  PROGRAM,
  programmed,
  sender,
  type Sent,
  standingIn,
  waiting,
} from "./daemon";
import { installUnder } from "../../packages/world/src/install";

type Seen = {
  readonly builder: TendyId;
  readonly hosting: AnswerOf<"tendies.hosting"> | Refused;
  readonly working: WorkState;
  readonly stopped: AnswerOf<"tendies.stop"> | Refused;
  readonly idle: WorkState;
  readonly stoppedRows: readonly TranscriptRow[];
  readonly mailed: Sent;
  readonly heldRows: readonly TranscriptRow[];
  readonly resumed: AnswerOf<"tendies.resume"> | Refused;
  readonly answeredRows: readonly TranscriptRow[];
};

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

const ran = async (root: string): Promise<Seen> => {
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
    const first = await lines(daemon.stdout).next();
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
    const { until } = await waiting(socket, app, AbortSignal.timeout(50_000));
    const listed = await call("tendies.list", {});
    const home = isRefused(listed)
      ? null
      : (listed.find((tendy: TendyLine) => tendy.parent === null)?.id ?? null);
    if (home === null) throw new Error("tendies.list shows no Tendy in Home");
    await call("settings.write", {
      tendy: home,
      id: SettingId.spelled("gate.safety"),
      path: [],
      value: "yolo",
      typed: "let every call through",
    });
    const startBuilder = async (): Promise<TendyId> => {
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
      return started;
    };
    const builder = await startBuilder();
    const peer = await startBuilder();
    const stateOf = async (): Promise<WorkState> => {
      const read = await call("tendies.state", { tendy: builder });
      return isRefused(read) ? { kind: "idle" } : read;
    };
    const rows = async (): Promise<readonly TranscriptRow[]> => {
      const read = await call("tendies.transcript", {
        tendy: builder,
        at: null,
      });
      return isRefused(read)
        ? []
        : read.rows.map((one) => one.row).filter((row) => row.kind !== "turn");
    };

    const hosting = await call("tendies.hosting", { tendy: builder });
    await call("tendies.say", {
      tendy: builder,
      words: "wait in silence until stopped",
      id: SayId.spelled("say-75"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const working = await until(
      "the Builder at work",
      stateOf,
      (state) => state.kind === "working",
    );
    const stopped = await call("tendies.stop", { tendy: builder });
    const idle = await stateOf();
    const stoppedRows = await rows();
    const token = `${under}/work/${peer}/token`;
    await until(
      "the peer's token",
      () => exists(token),
      (made) => made,
    );
    const mailed = await send(
      "POST",
      "/v1/rpc/tools.call",
      await readFile(token, "utf8"),
      { call: "crew.mail", input: { to: builder, body: "the shelf is ready" } },
    );
    await Bun.sleep(250);
    const heldRows = await rows();
    const resumed = await call("tendies.resume", { tendy: builder });
    const answeredRows = await until(
      "the answer to the mail",
      rows,
      (seen) => seen.at(-1)?.kind === "agent",
    );
    daemon.kill("SIGTERM");
    await daemon.exited;
    return {
      builder,
      hosting,
      working,
      stopped,
      idle,
      stoppedRows,
      mailed,
      heldRows,
      resumed,
      answeredRows,
    };
  } finally {
    daemon.kill("SIGKILL");
  }
};

describe("the tracer: the person stops a Builder's turn on a real daemon and lets it go on", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-stop-`);
    seen = await ran(root);
  }, 60_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("tendies.hosting names the Builder's role, that it is alive, and the route it is on: no model, the program's own choice", () => {
    const name = isRefused(seen.hosting) ? "" : seen.hosting.displayName;
    expect(seen.hosting).toMatchObject({
      role: "builder",
      alive: true,
      runsOn: { model: null, effort: null },
    });
    expect(
      PLANT_WORDS.map((word) => `${word[0]!.toUpperCase()}${word.slice(1)}`),
    ).toContain(name);
  });

  test("while its turn runs, tendies.stop answers with the words no answer had begun on", () => {
    expect([seen.working.kind, seen.stopped]).toEqual([
      "working",
      {
        kind: "stopped",
        withdrawn: [{ words: "wait in silence until stopped", files: [] }],
      },
    ]);
  });

  test("the Builder reads idle as soon as tendies.stop answers, and its transcript ends with the Stopped note", () => {
    expect([seen.idle.kind, seen.stoppedRows.at(-1)]).toEqual([
      "idle",
      { kind: "note", words: "Stopped.", detail: null },
    ]);
  });

  test("mail sent while it is stopped is held, not delivered", () => {
    expect(seen.mailed).toMatchObject({
      status: 200,
      body: {
        kind: "queued",
        condition: {
          waitsFor: `${seen.builder} to be continued by the person, who stopped it`,
        },
      },
    });
    expect(seen.heldRows).toEqual(seen.stoppedRows);
  });

  test("after tendies.resume the mail is delivered and answered", () => {
    expect(seen.resumed).toEqual({
      kind: "done",
      done: { resumed: seen.builder } as never,
    });
    expect(
      seen.answeredRows.slice(seen.stoppedRows.length).map((row) => row.kind),
    ).toEqual(["mail", "thinking", "agent"]);
    expect(seen.answeredRows.at(-1)).toEqual({
      kind: "agent",
      words: expect.stringContaining("the shelf is ready"),
      ended: { kind: "whole" },
    });
  });
});
