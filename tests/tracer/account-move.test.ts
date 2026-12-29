import { afterEach, beforeEach, describe, expect, test } from "bun:test";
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
  SayId,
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

type Send = "after reopen" | "on switch" | "after a restart";

const GONE = "No conversation found with session ID";
const BROKEN = "A file of yours cannot be read";

// Open the resumed process as Claude Code does, with the word of Tend's gate,
// and hold it until the real pipe carries the prompt.
// Exit without a turn-start receipt, even though the process read it.
const READ_PROMPT = `
  IFS= read -r isUp || exit 2
  word=$(printf '%s' "$*" | sed -n 's/.*[^a-z]word[^a-z0-9]*\\([0-9a-f]\\{16,\\}\\).*/\\1/p' | head -n 1)
  printf '{"type":"system","subtype":"hook_response","output":"%s"}\\n' "$word"
  IFS= read -r initialize || exit 2
  IFS= read -r prompt || exit 3
  printf '%s\\n' "$prompt" >> "$0.received" || exit 4`;

const refusingResume = (send: Send, says: string): string => `#!/bin/sh
case "$*" in *--resume*)
  ${send === "on switch" ? READ_PROMPT : ""}
  echo "${says}" >&2
  exit 1;;
esac
exec "${process.execPath}" "${STAND_IN}" "$@"
`;

const onAccount = (name: string) => ({
  program: ProgramName.spelled("claude-code"),
  credential: { kind: "home", name } as const,
  model: null,
  effort: null,
});

let root = "";

const daemonOver = async (under: string, socket: string) => {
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
  const stop = async (): Promise<void> => {
    daemon.kill("SIGTERM");
    await daemon.exited;
  };
  const first = await lines(daemon.stdout).next();
  if (first.done || !first.value.includes(socket)) {
    await stop();
    throw new Error(
      `the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`,
    );
  }
  return { stop };
};

const ran = async (
  when: Send,
  says: string,
): Promise<readonly TranscriptRow[]> => {
  const under = `${root}/u`;
  const socket = installUnder(under).socket;
  await writeFile(`${root}/claude-code`, refusingResume(when, says));
  await chmod(`${root}/claude-code`, 0o755);
  let daemon = await daemonOver(under, socket);
  try {
    const credential = () => readFile(`${under}/credentials/app`, "utf8");
    let app = await credential();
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
      typed: "let every call through",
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
      ).rows.map((one) => one.row);
    const heard = await waiting(socket, app, AbortSignal.timeout(50_000));
    // A switch records the route. The fresh conversation follows the
    // resumed process's exit and writes its own hand-off note.
    const reopened = (n: number) => (seen: readonly TranscriptRow[]) =>
      seen.filter((row) => row.kind === "note" && row.words === REOPENED)
        .length === n;
    const answered = (words: string) => (seen: readonly TranscriptRow[]) =>
      seen.filter((row) => row.kind !== "turn").at(-1)?.kind === "agent" &&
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
    if (when === "after a restart") {
      await daemon.stop();
      daemon = await daemonOver(under, socket);
      app = await credential();
      const again = await waiting(socket, app, AbortSignal.timeout(50_000));
      await say("again", "say-2");
      return await again.until(
        "the message after the restart was not answered",
        rowsNow,
        answered("again"),
      );
    }
    await done("the pin to b was not kept", "tendies.pin", {
      tendy: builder,
      on: { kind: "route", route: onAccount("b") },
    });
    if (when === "on switch")
      await heard.until("the builder did not move to b", rowsNow, (seen) =>
        seen.some((row) => row.kind === "switched"),
      );
    else await heard.until("account b did not reopen", rowsNow, reopened(1));
    await say("on b", "say-2");
    if (when === "on switch") {
      await heard.until("account b did not reopen", rowsNow, reopened(1));
      await say("check on b", "say-3");
      return await heard.until(
        "account b did not answer the check",
        rowsNow,
        answered("check on b"),
      );
    }
    await heard.until(
      "account b did not answer after its resume failed",
      rowsNow,
      answered("on b"),
    );
    await done("the pin back was not kept", "tendies.pin", {
      tendy: builder,
      on: { kind: "ladder", ladder: "builders" },
    });
    await heard.until("account a did not reopen", rowsNow, reopened(2));
    await say("back on a", "say-3");
    return await heard.until(
      "account a did not answer after coming back",
      rowsNow,
      answered("back on a"),
    );
  } finally {
    await daemon.stop();
  }
};

beforeEach(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-account-move-`);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("a Claude Code Tendy moved between two accounts whose resume fails, on one real daemon", () => {
  for (const says of [GONE, BROKEN])
    test(`each move starts a new conversation with a note, and the words said after each are answered there: ${says}`, async () => {
      const rows = await ran("after reopen", says);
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
    }, 60_000);

  test("one that ends whenever it opens the conversation, once Tend was started again, answers the first message in a new one, which has the history", async () => {
    const rows = await ran("after a restart", BROKEN);
    const reopened = rows.findIndex(
      (row) => row.kind === "note" && row.words === REOPENED,
    );
    expect(rows.slice(reopened)).toMatchObject([
      { kind: "note", detail: expect.any(String) },
      { kind: "turn", edge: "opened" },
      { kind: "person", words: "again" },
      { kind: "thinking" },
      { kind: "agent", words: expect.stringContaining("The person: hello") },
    ]);
  }, 60_000);

  test("a message read at the switch without a receipt stops the turn and reaches the fresh conversation only as history", async () => {
    const rows = await ran("on switch", GONE);
    const received = await readFile(`${root}/claude-code.received`, "utf8");
    expect(JSON.parse(received)).toMatchObject({
      type: "user",
      message: { content: [{ type: "text", text: "on b" }] },
    });
    const after = rows.slice(
      rows.findIndex((row) => row.kind === "switched") + 1,
    );
    const reopened = after.findIndex(
      (row) => row.kind === "note" && row.words === REOPENED,
    );
    expect(after.slice(0, reopened + 1)).toMatchObject([
      { kind: "turn", edge: "opened" },
      { kind: "person", words: "on b", id: "say-2" },
      {
        kind: "note",
        words: expect.stringContaining("Delivery unconfirmed."),
        detail: { deliveryUnconfirmed: "say-2" },
      },
      { kind: "note", words: "Stopped." },
      { kind: "turn", edge: "stopped" },
      { kind: "note", words: REOPENED },
    ]);
    expect(
      after.flatMap((row) => (row.kind === "person" ? [row.id] : [])),
    ).toEqual([SayId.spelled("say-2"), SayId.spelled("say-3")]);
    const answers = after.flatMap((row) =>
      row.kind === "agent"
        ? [row.words.split("----- End of the history from Tend -----")]
        : [],
    );
    expect(answers).toEqual([
      [expect.stringContaining("The person: on b"), "\n\ncheck on b"],
    ]);
  }, 60_000);
});
