import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { lines } from "../../packages/programs/src/lines";
import {
  startedBy,
  type Answer,
  type TendyHosting,
  type TendyLine,
  type TranscriptPage,
  type TranscriptRow,
  type WorkState,
} from "../../packages/protocol/src/index";
import { installUnder } from "../../packages/world/src/install";
import {
  CODE,
  DAEMON_ENV,
  MAIN,
  programmed,
  sender,
  STAND_IN,
  waiting,
} from "./daemon";

const PI_STAND_IN = resolve(
  import.meta.dir,
  "../../packages/programs/src/pi/stand-in.ts",
);

const launcher = (standIn: string): string => `#!/bin/sh
exec "${process.execPath}" "${standIn}" "$@"
`;

type Seen = {
  readonly printed: TendyHosting;
  readonly builder: string;
  readonly working: WorkState;
  readonly stopped: TendyHosting;
  readonly continued: unknown;
  readonly carried: TendyHosting;
  readonly rows: readonly TranscriptRow[];
};

let root = "";
let seen: Seen | null = null;

const ran = async (): Promise<Seen> => {
  const under = `${root}/u`;
  const socket = installUnder(under).socket;
  for (const [kind, standIn] of [
    ["claude-code", STAND_IN],
    ["pi", PI_STAND_IN],
  ] as const) {
    await writeFile(`${root}/${kind}`, launcher(standIn));
    await chmod(`${root}/${kind}`, 0o755);
  }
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
    const app = await readFile(`${under}/credentials/app`, "utf8");
    await programmed(socket, app, {
      programs: [
        {
          name: "claude-code",
          kind: "claude-code",
          machine: "local",
          executable: `${root}/claude-code`,
        },
        { name: "pi", kind: "pi", machine: "local", executable: `${root}/pi` },
      ],
      ladders: [
        { name: "builders", programs: ["claude-code"], serves: ["builder"] },
        { name: "reviewers", programs: ["pi"], serves: ["reviewer"] },
      ],
    });
    const send = sender(socket);
    const rpc = async (procedure: string, input: unknown): Promise<unknown> =>
      (await send("POST", `/v1/rpc/${procedure}`, app, input)).body;
    const { until } = await waiting(socket, app, AbortSignal.timeout(50_000));
    const home = ((await rpc("tendies.list", {})) as readonly TendyLine[]).find(
      (one) => one.parent === null,
    )!;
    await rpc("settings.write", {
      tendy: home.id,
      id: "gate.safety",
      path: [],
      value: "yolo",
      typed: "let every call through",
    });
    const start = async (role: string): Promise<string> => {
      const id = startedBy(
        (await rpc("tendies.start", {
          name: null,
          role,
          parent: home.id,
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
      if (id === null) throw new Error(`tendies.start did not start a ${role}`);
      return id;
    };
    const hostingOf = (tendy: string) => async (): Promise<TendyHosting> =>
      (await rpc("tendies.hosting", { tendy })) as TendyHosting;

    const reviewer = await start("reviewer");
    await rpc("tendies.say", {
      tendy: reviewer,
      words: "print a widget",
      id: "say-widget",
      goes: "now",
      files: [],
      pointed: [],
    });
    const printed = await until(
      "the reviewer's widget",
      hostingOf(reviewer),
      (hosting) => hosting.widgets.length > 0,
    );

    const builder = await start("builder");
    await rpc("tendies.say", {
      tendy: builder,
      words: "wait until stopped",
      id: "say-stopped",
      goes: "now",
      files: [],
      pointed: [],
    });
    const working = await until(
      "the builder at work",
      async () => (await rpc("tendies.state", { tendy: builder })) as WorkState,
      (state) => state.kind === "working",
    );
    await rpc("tendies.stop", { tendy: builder });
    const stopped = await until(
      "the builder interrupted",
      hostingOf(builder),
      (hosting) => hosting.continues,
    );
    const continued = await rpc("tendies.continue", { tendy: builder });
    const transcript = async (): Promise<readonly TranscriptRow[]> =>
      (
        (await rpc("tendies.transcript", {
          tendy: builder,
          at: null,
        })) as TranscriptPage
      ).rows
        .map((one) => one.row)
        .filter((row) => row.kind !== "turn");
    const rows = await until(
      "the builder's answer after continuing",
      transcript,
      (seen) => seen.at(-1)?.kind === "agent",
    );
    const carried = await until(
      "the builder no longer interrupted",
      hostingOf(builder),
      (hosting) => !hosting.continues,
    );
    return { printed, builder, working, stopped, continued, carried, rows };
  } finally {
    daemon.kill("SIGTERM");
    await daemon.exited;
  }
};

beforeAll(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-program-extras-`);
  seen = await ran();
}, 60_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("the tracer: a program's widget and an interrupted turn carried on, through one real daemon", () => {
  test("the Pi stand-in prints a widget and tendies.hosting serves it, its terminal codes gone", () => {
    expect(seen!.printed.widgets).toEqual([
      {
        key: "plan",
        placement: "above",
        lines: ["Plan (2 steps)", "✓ done read what was asked", "○ next do it"],
      },
    ]);
  });

  test("the Pi stand-in's own skill is told apart from its commands", () => {
    expect(
      seen!.printed.commands
        .filter((one) => one.name === "skill:tidy")
        .map((one) => one.kind),
    ).toEqual(["ownSkill"]);
  });

  test("a Claude Code stand-in's turn the person stopped is offered to carry on, and tendies.continue hands it Tend's words", () => {
    const words = seen!.rows
      .filter((row) => row.kind === "mail")
      .map((row) => (row as { words: string }).words);
    expect([
      seen!.working.kind,
      seen!.stopped.continues,
      seen!.continued,
      words,
      seen!.carried.continues,
    ]).toEqual([
      "working",
      true,
      { kind: "done", done: { continued: seen!.builder } },
      ["Continue the interrupted work."],
      false,
    ]);
    expect(seen!.rows.at(-1)).toEqual({
      kind: "agent",
      words: expect.stringContaining("Continue the interrupted work."),
      ended: { kind: "whole" },
    });
  });
});
