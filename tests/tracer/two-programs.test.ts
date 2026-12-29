import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { lines } from "../../packages/programs/src/lines";
import {
  startedBy,
  type Answer,
  type TendyLine,
  type TranscriptPage,
  type TranscriptRow,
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

let says = 0;

const nextSay = (): string => `say-${(says += 1)}`;

const PI_STAND_IN = resolve(
  import.meta.dir,
  "../../packages/programs/src/pi/stand-in.ts",
);

const launcher = (
  kind: string,
  standIn: string,
  root: string,
): string => `#!/bin/sh
printf '%s %s\\n' "${kind}" "$PWD" >> "${root}/launched"
exec "${process.execPath}" "${standIn}" "$@"
`;

type Seen = {
  readonly builder: string;
  readonly reviewer: string;
  readonly launched: readonly string[];
  readonly builderRows: readonly TranscriptRow[];
  readonly reviewerRows: readonly TranscriptRow[];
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
    await writeFile(`${root}/${kind}`, launcher(kind, standIn, root));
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
    const waits = await waiting(socket, app, AbortSignal.timeout(50_000));
    const rpc = async (procedure: string, input: unknown): Promise<unknown> =>
      (await send("POST", `/v1/rpc/${procedure}`, app, input)).body;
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
      const answer = (await rpc("tendies.start", {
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
      })) as Answer;
      const id = startedBy(answer);
      if (id === null)
        throw new Error(
          `tendies.start did not start a ${role}: ${JSON.stringify(answer)}`,
        );
      return id;
    };
    const builder = await start("builder");
    const reviewer = await start("reviewer");
    const answered = async (
      tendy: string,
    ): Promise<readonly TranscriptRow[]> => {
      await rpc("tendies.say", {
        tendy,
        words: "hello",
        id: nextSay(),
        goes: "now",
        files: [],
        pointed: [],
      });
      return await waits.until(
        `${tendy}'s answer`,
        async () =>
          (
            (await rpc("tendies.transcript", {
              tendy,
              at: null,
            })) as TranscriptPage
          ).rows
            .map((one) => one.row)
            .filter((row) => row.kind !== "turn"),
        (rows) => rows.some((row) => row.kind === "agent"),
      );
    };
    const [builderRows, reviewerRows] = await Promise.all([
      answered(builder),
      answered(reviewer),
    ]);
    const launched = [
      ...new Set(
        (await readFile(`${root}/launched`, "utf8")).trim().split("\n"),
      ),
    ]
      .filter((line) => !line.endsWith(" /"))
      .sort();
    return { builder, reviewer, launched, builderRows, reviewerRows };
  } finally {
    daemon.kill("SIGTERM");
    await daemon.exited;
  }
};

beforeAll(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-two-programs-`);
  seen = await ran();
}, 60_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("two programs of different kinds, run at once by one real daemon", () => {
  test("a Builder laddered to Claude Code's stand-in and a Reviewer laddered to Pi's are each launched on their own program and each answers", () => {
    const { builder, reviewer, launched, builderRows, reviewerRows } = seen!;
    expect(
      launched.map((line) => [
        line.split(" ")[0],
        line.includes(builder),
        line.includes(reviewer),
      ]),
    ).toEqual([
      ["claude-code", true, false],
      ["pi", false, true],
    ]);
    expect([builderRows.at(-1)?.kind, reviewerRows.at(-1)]).toEqual([
      "agent",
      { kind: "agent", words: "done", ended: { kind: "whole" } },
    ]);
  });
});
