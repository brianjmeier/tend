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
  PLANT_WORDS,
  RoleId,
  startedBy,
  type AnswerOf,
  type InputOf,
  type ProcedureName,
  type TendyId,
  type TendyLine,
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
  waiting,
} from "./daemon";
import { installUnder } from "../../packages/world/src/install";

type Launch = { readonly pid: string; readonly args: readonly string[] };

type Seen = {
  readonly builder: TendyId;
  readonly renamed: AnswerOf<"tendies.rename"> | Refused;
  readonly names: readonly string[];
  readonly first: Launch;
  readonly over: AnswerOf<"tendies.startOver"> | Refused;
  readonly noted: readonly TranscriptRow[];
  readonly second: Launch;
  readonly answered: readonly TranscriptRow[];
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
    const list = async (): Promise<readonly TendyLine[]> => {
      const listed = await call("tendies.list", {});
      return isRefused(listed) ? [] : listed;
    };
    const home =
      (await list()).find((tendy) => tendy.parent === null)?.id ?? null;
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
    const rows = async (): Promise<readonly TranscriptRow[]> => {
      const page = await call("tendies.transcript", {
        tendy: builder,
        at: null,
      });
      return isRefused(page)
        ? []
        : page.rows.map((one) => one.row).filter((row) => row.kind !== "turn");
    };
    const folder = `${under}/work/${builder}`;
    const launch = async (): Promise<Launch> => ({
      pid: await read(`${folder}/pid`),
      args: (await read(`${folder}/args`)).split("\n"),
    });

    const renamed = await call("tendies.rename", {
      tendy: builder,
      name: "shelf keeper",
    });
    const names = (await list()).map((tendy) => tendy.name);
    await call("tendies.say", {
      tendy: builder,
      words: "hello",
      id: SayId.spelled("say-71"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until("the answer to hello", rows, (seen) =>
      seen.some(
        (row) => row.kind === "agent" && row.words === "I heard: hello",
      ),
    );
    const firstLaunch = await launch();
    const over = await call("tendies.startOver", { tendy: builder });
    const noted = await rows();
    await call("tendies.say", {
      tendy: builder,
      words: "hello again",
      id: SayId.spelled("say-76"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const answered = await until(
      "the answer to hello again",
      rows,
      (seen) => seen.length > noted.length && seen.at(-1)?.kind === "agent",
    );
    const second = await until(
      "the Builder launched again",
      launch,
      (seen) => seen.pid !== "" && seen.pid !== firstLaunch.pid,
    );
    daemon.kill("SIGTERM");
    await daemon.exited;
    return {
      builder,
      renamed,
      names,
      first: firstLaunch,
      over,
      noted,
      second,
      answered,
    };
  } finally {
    daemon.kill("SIGKILL");
  }
};

describe("the tracer: the person renames a Builder on a real daemon and starts it over", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-rename-`);
    seen = await ran(root);
  }, 60_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("the renamed Builder answers to its new name in tendies.list", () => {
    expect([
      seen.renamed,
      seen.names.slice(1),
      PLANT_WORDS.some((word) => word === seen.names[0]!.toLowerCase()),
    ]).toEqual([
      { kind: "done", done: { name: "shelf keeper" } as never },
      ["shelf keeper"],
      true,
    ]);
  });

  test("a start over answers done and leaves the Started over note where the old conversation ends", () => {
    expect([seen.over, seen.noted.at(-1)]).toEqual([
      {
        kind: "done",
        done: { startedOver: seen.builder, setAside: true } as never,
      },
      { kind: "startedOver" },
    ]);
  });

  test("the stand-in's second launch is a new process that is not asked to resume a conversation, and is given the brief", () => {
    expect([
      seen.second.pid !== seen.first.pid,
      seen.first.args.includes("--resume"),
      seen.second.args.includes("--resume"),
    ]).toEqual([true, false, false]);
    expect(seen.second.args.join("\n")).toContain(
      "Your brief: build the shelf",
    );
  });

  test("the words said after it are answered in the fresh conversation, after the note", () => {
    expect(
      seen.answered.slice(seen.noted.length).map((row) => row.kind),
    ).toEqual(["person", "thinking", "agent"]);
  });
});
