import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";

import { lines } from "../../packages/programs/src/lines";
import {
  LadderName,
  pairOfLadder,
  ProgramName,
  RoleId,
  samePicked,
  startedBy,
  type Answer,
  type TranscriptPage,
  type TranscriptRow,
} from "../../packages/protocol/src/index";
import { installUnder } from "../../packages/world/src/install";
import {
  CODE,
  DAEMON_ENV,
  homeStarted,
  MAIN,
  sender,
  STAND_IN,
  waiting,
} from "./daemon";

const REOPENED =
  "Claude Code could not reopen this conversation, so it starts a new one. It gets this conversation's history with the next message.";

const refusingResume = (standIn: string): string => `#!/bin/sh
case "$*" in *--resume*) echo "No conversation found with session ID" >&2; exit 1;; esac
exec "${process.execPath}" "${standIn}" "$@"
`;

const onAccount = (name: string) => ({
  program: ProgramName.spelled("claude-code"),
  credential: { kind: "home", name } as const,
  model: null,
  effort: null,
});

let root = "";
let rows: readonly TranscriptRow[] = [];

const ran = async (): Promise<readonly TranscriptRow[]> => {
  const under = `${root}/u`;
  const socket = installUnder(under).socket;
  await writeFile(`${root}/claude-code`, refusingResume(STAND_IN));
  await chmod(`${root}/claude-code`, 0o755);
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
    {
      env: {
        ...DAEMON_ENV,
        HOME: `${root}/home`,
        CLAUDE_CONFIG_DIR: undefined,
      },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "inherit",
    },
  );
  try {
    const first = await lines(daemon.stdout).next();
    if (first.done || !first.value.includes(socket))
      throw new Error(
        `the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`,
      );
    const app = await readFile(`${under}/credentials/app`, "utf8");
    const send = sender(socket);
    const rpc = async (procedure: string, input: unknown): Promise<unknown> =>
      (await send("POST", `/v1/rpc/${procedure}`, app, input)).body;
    const done = async (
      what: string,
      procedure: string,
      input: unknown,
    ): Promise<void> => {
      const answer = (await rpc(procedure, input)) as Answer;
      if (answer.kind !== "done")
        throw new Error(`${what}: ${JSON.stringify(answer)}`);
    };
    const home = await homeStarted(socket, app, "local");
    await done("the program was not listed", "settings.write", {
      tendy: home.id,
      id: "programs",
      path: [],
      value: [
        {
          name: "claude-code",
          kind: "claude-code",
          machine: "local",
          executable: `${root}/claude-code`,
          on: true,
        },
      ],
    });
    for (const name of ["a", "b"]) {
      await done(`the account ${name} was not added`, "accounts.add", {
        machine: "local",
        program: "claude-code",
        name,
      });
      await mkdir(`${under}/homes/claude-code/${name}`, { recursive: true });
      await writeFile(
        `${under}/homes/claude-code/${name}/.credentials.json`,
        "{}",
      );
    }
    const ladders = pairOfLadder(
      {
        name: LadderName.spelled("builders"),
        rungs: [onAccount("a")],
        onWarning: "stay",
        returnOnReset: true,
        onRefusal: null,
        serves: [RoleId.spelled("builder")],
      },
      samePicked,
    ).maps;
    await done("the ladder was not written", "settings.write", {
      tendy: home.id,
      id: "models.ladders",
      path: [],
      value: ladders,
    });
    await done("safety was not set", "settings.write", {
      tendy: home.id,
      id: "gate.safety",
      path: [],
      value: "yolo",
    });
    const builder = startedBy(
      (await rpc("tendies.start", {
        name: null,
        role: "builder",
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
    if (builder === null)
      throw new Error("tendies.start did not start a builder");
    const rowsNow = async (): Promise<readonly TranscriptRow[]> =>
      (
        (await rpc("tendies.transcript", {
          tendy: builder,
          at: null,
        })) as TranscriptPage
      ).rows
        .map((one) => one.row)
        .filter((row) => row.kind !== "turn");
    const heard = await waiting(socket, app, AbortSignal.timeout(50_000));
    const moves = (n: number) => (seen: readonly TranscriptRow[]) =>
      seen.filter((row) => row.kind === "switched").length >= n;
    const answered = (words: string) => (seen: readonly TranscriptRow[]) =>
      seen.at(-1)?.kind === "agent" &&
      seen.some((row) => row.kind === "person" && row.words === words);
    const say = (words: string, id: string) =>
      done(`${words} was not taken`, "tendies.say", {
        tendy: builder,
        words,
        id,
        goes: "now",
        files: [],
        pointed: [],
      });
    await say("hello", "say-1");
    await heard.until(
      "account a did not answer hello",
      rowsNow,
      answered("hello"),
    );
    await done("the pin to b was not kept", "tendies.pin", {
      tendy: builder,
      on: { kind: "route", route: onAccount("b") },
    });
    await heard.until("the builder did not move to b", rowsNow, moves(1));
    await say("on b", "say-2");
    await heard.until(
      "account b did not answer after its resume failed",
      rowsNow,
      answered("on b"),
    );
    await done("the pin back was not kept", "tendies.pin", {
      tendy: builder,
      on: { kind: "ladder", ladder: "builders" },
    });
    await heard.until("the builder did not move back to a", rowsNow, moves(2));
    await say("back on a", "say-3");
    return await heard.until(
      "account a did not answer after coming back",
      rowsNow,
      answered("back on a"),
    );
  } finally {
    daemon.kill("SIGTERM");
    await daemon.exited;
  }
};

beforeAll(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-account-move-`);
  rows = await ran();
}, 60_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("a Claude Code Tendy moved between two accounts whose resume fails, on one real daemon", () => {
  test("each move starts a new conversation with a note, and the words said after each are answered there", () => {
    const said = rows.flatMap((row) =>
      row.kind === "person" ? [row.words] : [],
    );
    const moves = rows.flatMap((row) =>
      row.kind === "switched"
        ? ["moved"]
        : row.kind === "note" && row.words === REOPENED
          ? ["reopened"]
          : [],
    );
    const answered = rows.flatMap((row) => {
      if (row.kind === "note" && row.words === REOPENED) return ["reopened"];
      if (row.kind !== "agent") return [];
      return [
        ["back on a", "on b", "hello"].find((words) =>
          row.words.endsWith(words),
        ) ?? row.words,
      ];
    });
    expect([said, moves, answered]).toEqual([
      ["hello", "on b", "back on a"],
      ["moved", "reopened", "moved", "reopened"],
      ["hello", "reopened", "on b", "reopened", "back on a"],
    ]);
  });
});
