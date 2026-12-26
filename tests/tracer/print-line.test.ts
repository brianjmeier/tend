import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmod, cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";

import { lines } from "../../packages/programs/src/lines";
import {
  RoleId,
  startedBy,
  type Answer,
  type TendyHosting,
  type TranscriptPage,
  type TranscriptRow,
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
  readonly counted: TendyHosting;
  readonly reread: TendyHosting;
  readonly compacted: TendyHosting;
  readonly rows: readonly TranscriptRow[];
};

const STAND_IN_SUMMARY = "We put **jam** on the shelf and read the plan.";

const lineAndSummary = async (root: string): Promise<Seen> => {
  const under = `${root}/u`;
  const code = `${root}/code`;
  const socket = installUnder(under).socket;
  const program = `${root}/program`;
  await cp(CODE, code, { recursive: true });
  await writeFile(program, PROGRAM);
  await chmod(program, 0o755);
  const daemon = Bun.spawn(
    [
      process.execPath,
      MAIN,
      "--under",
      under,
      "--code",
      code,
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
    const rpc = async (name: string, input: unknown): Promise<unknown> =>
      (await send("POST", `/v1/rpc/${name}`, app, input)).body;
    await programmed(socket, app, standingIn(program, ["local"]));
    const home = (
      (await rpc("tendies.list", {})) as readonly {
        readonly id: string;
        readonly parent: string | null;
      }[]
    ).find((tendy) => tendy.parent === null)!;
    const tendy = startedBy(
      (await rpc("tendies.start", {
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
      })) as Answer,
    );
    if (tendy === null)
      throw new Error("tendies.start did not start a Builder");
    const rows = async (): Promise<readonly TranscriptRow[]> =>
      (
        (await rpc("tendies.transcript", { tendy, at: null })) as TranscriptPage
      ).rows
        .map((one) => one.row)
        .filter((row) => row.kind !== "turn");
    const hosting = async (): Promise<TendyHosting> =>
      (await rpc("tendies.hosting", { tendy })) as TendyHosting;
    const { until } = await waiting(socket, app, AbortSignal.timeout(50_000));
    await rpc("tendies.say", {
      tendy,
      words: "say your usage",
      id: "say-usage",
      goes: "now",
      files: [],
      pointed: [],
    });
    const counted = await until(
      "the stand-in's usage in tendies.hosting",
      hosting,
      (seen) => seen.facts.some((fact) => fact.id === "cost"),
    );
    const reread = await hosting();
    await rpc("tendies.say", {
      tendy,
      words: "compact",
      id: "say-compact",
      goes: "now",
      files: [],
      pointed: [],
    });
    const compactedRows = await until("the compaction as a row", rows, (seen) =>
      seen.some((row) => row.kind === "compacted"),
    );
    const compacted = await hosting();
    daemon.kill("SIGTERM");
    await daemon.exited;
    return { counted, reread, compacted, rows: compactedRows };
  } finally {
    daemon.kill("SIGKILL");
  }
};

describe("the tracer: Claude Code's stand-in says its usage and compacts", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-print-line-`);
    seen = await lineAndSummary(root);
  }, 30_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("tendies.hosting carries the model the program ran on, the context with its cached tokens against that model's window, and the cost, read again the same", () => {
    const facts = [
      { id: "model", label: "model", value: "claude-stand-in", gauge: null },
      {
        id: "context",
        label: "context",
        value: "12k / 200k (6%)",
        gauge: { used: 12_000, size: 200_000, percent: 6 },
      },
      { id: "cost", label: "cost", value: "$0.04", gauge: null },
    ];
    expect([seen.counted.facts, seen.reread.facts, seen.counted.limit]).toEqual(
      [facts, facts, null],
    );
  });

  test("the compaction is one row carrying the summary the program wrote after its boundary, and the facts stay through it", () => {
    expect([
      seen.rows.filter((row) => row.kind === "compacted"),
      seen.compacted.facts.map((fact) => fact.id),
    ]).toEqual([
      [
        {
          kind: "compacted",
          summary: {
            kind: "said",
            words: STAND_IN_SUMMARY,
            cut: { kind: "whole" },
          },
        },
      ],
      ["model", "context", "cost"],
    ]);
  });
});
