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
  SettingId,
  startedBy,
  type AnswerOf,
  type InputOf,
  type ProcedureName,
  type TendyId,
  type TendyLine,
  type TranscriptRow,
  type WorkState,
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

type Seen = {
  readonly hosting: AnswerOf<"tendies.hosting"> | Refused;
  readonly compacted: AnswerOf<"tendies.compact"> | Refused;
  readonly rows: readonly TranscriptRow[];
  readonly after: WorkState;
};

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
    const waits = await waiting(socket, app, AbortSignal.timeout(50_000));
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
    const builder: TendyId | null = isRefused(answer)
      ? null
      : startedBy(answer);
    if (builder === null)
      throw new Error(
        `tendies.start did not start a Builder: ${JSON.stringify(answer)}`,
      );
    const hosting = await waits.until(
      "the Builder's commands",
      () => call("tendies.hosting", { tendy: builder }),
      (read) => !isRefused(read) && read.commands.length > 0,
    );
    const compacted = await call("tendies.compact", { tendy: builder });
    const rows = await waits.until(
      "the compacted row",
      async () => {
        const read = await call("tendies.transcript", {
          tendy: builder,
          at: null,
        });
        return isRefused(read)
          ? []
          : read.rows
              .map((one) => one.row)
              .filter((row) => row.kind !== "turn");
      },
      (read) => read.some((row) => row.kind === "compacted"),
    );
    const after = await waits.until(
      "the Builder at rest",
      async () => {
        const read = await call("tendies.state", { tendy: builder });
        return isRefused(read)
          ? ({ kind: "working", verb: "working", silentFor: null } as const)
          : read;
      },
      (state) => state.kind === "idle",
    );
    return { hosting, compacted, rows, after };
  } finally {
    daemon.kill("SIGTERM");
    await daemon.exited;
  }
};

let root = "";
let seen: Seen | null = null;

beforeAll(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-commands-`);
  seen = await ran(root);
}, 60_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("a Claude Code stand-in's commands and a compaction the person asks for, through one real daemon", () => {
  test("tendies.hosting reads the commands the program listed when it started, and what it can do", () => {
    const { hosting } = seen!;
    expect(
      isRefused(hosting) ? hosting : [hosting.can, hosting.commands],
    ).toEqual([
      { steer: true, compact: true },
      [
        {
          name: "compact",
          description: "Free up context by summarizing the conversation so far",
          kind: "unsaid",
        },
        {
          name: "review",
          description: "Review the changes on this branch",
          kind: "unsaid",
        },
      ],
    ]);
  });

  test("tendies.compact is taken, the transcript holds the compaction row, and the Tendy rests again", () => {
    const { compacted, rows, after } = seen!;
    expect(isRefused(compacted) ? compacted : compacted.kind).toBe("done");
    expect(rows.filter((row) => row.kind === "compacted")).toEqual([
      {
        kind: "compacted",
        summary: {
          kind: "said",
          words:
            "This session is being continued from a previous conversation. The summary: the person asked the stand-in to do things.",
          cut: { kind: "whole" },
        },
      },
    ]);
    expect(
      rows.filter((row) => row.kind === "person" || row.kind === "agent"),
    ).toEqual([]);
    expect(after).toEqual({ kind: "idle" });
  });
});
