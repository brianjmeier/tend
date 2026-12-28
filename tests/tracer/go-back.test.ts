import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";

import {
  answerOf,
  isRefused,
  type Refused,
} from "../../packages/client/src/index";
import { lines } from "../../packages/programs/src/lines";
import {
  RoleId,
  SayId,
  startedBy,
  type AnswerOf,
  type InputOf,
  type ProcedureName,
  type Row,
  type TendyId,
  type TendyLine,
} from "../../packages/protocol/src/index";
import { installUnder } from "../../packages/world/src/install";
import {
  CODE,
  DAEMON_ENV,
  MAIN,
  PROGRAM,
  programmed,
  sender,
  standingIn,
  waiting,
} from "./daemon";

const HEADLINE =
  "Returned to an earlier message. Workspace files are unchanged.";

type Launch = { readonly pid: string; readonly args: readonly string[] };

type Seen = {
  readonly builder: TendyId;
  readonly before: Launch;
  readonly back: AnswerOf<"tendies.goBack"> | Refused;
  readonly after: Launch;
  readonly rows: readonly Row[];
};

const read = (path: string): Promise<string> =>
  readFile(path, "utf8").catch(() => "");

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
    const home =
      (isRefused(listed) ? [] : (listed as readonly TendyLine[])).find(
        (tendy) => tendy.parent === null,
      )?.id ?? null;
    if (home === null) throw new Error("tendies.list shows no Tendy in Home");
    const started = await call("tendies.start", {
      name: null,
      role: RoleId.spelled("builder"),
      parent: home,
      brief: "build the shelf",
      machine: "local",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    const builder = isRefused(started) ? null : startedBy(started);
    if (builder === null)
      throw new Error(
        `tendies.start did not start a Builder: ${JSON.stringify(started)}`,
      );
    const rows = async (): Promise<readonly Row[]> => {
      const page = await call("tendies.transcript", {
        tendy: builder,
        at: null,
      });
      return isRefused(page) ? [] : page.rows;
    };
    const answeredAt = (words: string) => (seen: readonly Row[]) =>
      seen.some(
        (one) => one.row.kind === "agent" && one.row.words.endsWith(words),
      );
    const folder = `${under}/work/${builder}`;
    const launch = async (): Promise<Launch> => ({
      pid: await read(`${folder}/pid`),
      args: (await read(`${folder}/args`)).split("\n"),
    });

    await call("tendies.say", {
      tendy: builder,
      words: "first light",
      id: SayId.spelled("say-81"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      "the answer to the first words",
      rows,
      answeredAt("first light"),
    );
    await call("tendies.say", {
      tendy: builder,
      words: "second wind",
      id: SayId.spelled("say-82"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const twice = await until(
      "the answer to the second words",
      rows,
      answeredAt("second wind"),
    );
    const point = twice.find(
      (one) => one.row.kind === "person" && one.row.words === "second wind",
    );
    if (point === undefined)
      throw new Error(
        `no row holds the second words: ${JSON.stringify(twice)}`,
      );
    const state = async (): Promise<string> => {
      const all = await call("tendies.list", {});
      return (
        (isRefused(all) ? [] : (all as readonly TendyLine[])).find(
          (tendy) => tendy.id === builder,
        )?.state.kind ?? "gone"
      );
    };
    await until(
      "the Builder at rest after its second answer",
      state,
      (kind) => kind === "idle",
    );
    const before = await launch();
    const back = await call("tendies.goBack", { tendy: builder, row: point.n });
    const after = await until(
      "the Builder launched again",
      launch,
      (seen) => seen.pid !== "" && seen.pid !== before.pid,
    );
    await call("tendies.say", {
      tendy: builder,
      words: "fresh start",
      id: SayId.spelled("say-83"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const answered = await until(
      "the answer to the words after going back",
      rows,
      answeredAt("fresh start"),
    );
    daemon.kill("SIGTERM");
    await daemon.exited;
    return { builder, before, back, after, rows: answered };
  } finally {
    daemon.kill("SIGKILL");
  }
};

describe("the tracer: the person goes back to an earlier message of a Builder on Claude Code's stand-in, on a real daemon", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-go-back-`);
    seen = await ran(root);
  }, 60_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("going back answers with the message's words and launches the stand-in again without a conversation to resume", () => {
    expect([
      seen.back,
      seen.after.pid !== seen.before.pid,
      seen.after.args.includes("--resume"),
    ]).toEqual([
      {
        kind: "done",
        done: { wentBack: "second wind", replaced: "" } as never,
      },
      true,
      false,
    ]);
  });

  test("the stand-in hears the first turn and the headline ahead of the new words, and never the turn that was cut", () => {
    const heard = seen.rows
      .filter((one) => one.row.kind === "agent")
      .at(-1)?.row;
    const words = heard?.kind === "agent" ? heard.words : "";
    expect([
      words.includes(HEADLINE),
      words.includes("first light"),
      words.includes("second wind"),
      words.endsWith("fresh start"),
    ]).toEqual([true, true, false, true]);
  });

  test("the transcript read back holds the first turn, the divider and the new words, and not the turn after the point", () => {
    const kinds = seen.rows
      .map((one) => one.row.kind)
      .filter((kind) => kind !== "thinking" && kind !== "turn");
    const said = seen.rows.flatMap((one) =>
      one.row.kind === "person" ? [one.row.words] : [],
    );
    expect([kinds, said]).toEqual([
      ["person", "agent", "person", "agent", "wentBack", "person", "agent"],
      ["build the shelf", "first light", "fresh start"],
    ]);
  });
});
