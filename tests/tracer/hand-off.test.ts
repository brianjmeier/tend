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

const PI_STAND_IN = resolve(
  import.meta.dir,
  "../../packages/programs/src/pi/stand-in.ts",
);
const MOVED =
  "Moved from Claude Code to Pi. Pi gets this conversation's history with the next message.";

const claudeLauncher = (standIn: string): string => `#!/bin/sh
exec "${process.execPath}" "${standIn}" "$@"
`;

const piLauncher = (standIn: string, root: string): string => `#!/bin/sh
tee -a "${root}/pi-stdin" | "${process.execPath}" "${standIn}" "$@"
`;

type Seen = {
  readonly rows: readonly TranscriptRow[];
  readonly prompts: readonly string[];
};

let root = "";
let seen: Seen | null = null;

const ran = async (): Promise<Seen> => {
  const under = `${root}/u`;
  const socket = installUnder(under).socket;
  await writeFile(`${root}/claude-code`, claudeLauncher(STAND_IN));
  await writeFile(`${root}/pi`, piLauncher(PI_STAND_IN, root));
  await chmod(`${root}/claude-code`, 0o755);
  await chmod(`${root}/pi`, 0o755);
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
        { name: "pis", programs: ["pi"], serves: [] },
      ],
    });
    const send = sender(socket);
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
    const answer = (await rpc("tendies.start", {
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
    })) as Answer;
    const builder = startedBy(answer);
    if (builder === null)
      throw new Error(
        `tendies.start did not start a builder: ${JSON.stringify(answer)}`,
      );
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
    const until = (
      what: string,
      met: (rows: readonly TranscriptRow[]) => boolean,
    ): Promise<readonly TranscriptRow[]> => heard.until(what, rowsNow, met);
    const agents = (rows: readonly TranscriptRow[]): number =>
      rows.filter((row) => row.kind === "agent").length;
    await rpc("tendies.say", {
      tendy: builder,
      words: "hello",
      id: "say-67",
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      "claude-code did not answer hello",
      (rows) => agents(rows) >= 1,
    );
    const pinned = (await rpc("tendies.pin", {
      tendy: builder,
      on: { kind: "ladder", ladder: "pis" },
    })) as Answer;
    if (pinned.kind !== "done")
      throw new Error(`the pin was not kept: ${JSON.stringify(pinned)}`);
    await until("the builder was not moved to pi at the pin", (rows) =>
      rows.some((row) => row.kind === "switched" && row.handed === MOVED),
    );
    await rpc("tendies.say", {
      tendy: builder,
      words: "third",
      id: "say-72",
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      "pi did not answer third",
      (rows) =>
        rows.at(-1)?.kind === "agent" &&
        rows.some((row) => row.kind === "person" && row.words === "third"),
    );
    await rpc("tendies.say", {
      tendy: builder,
      words: "fourth",
      id: "say-74",
      goes: "now",
      files: [],
      pointed: [],
    });
    const rows = await until(
      "pi did not answer fourth",
      (rows) =>
        rows.at(-1)?.kind === "agent" &&
        rows.some((row) => row.kind === "person" && row.words === "fourth"),
    );
    const prompts = (await readFile(`${root}/pi-stdin`, "utf8"))
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map(
        (line) =>
          JSON.parse(line) as {
            readonly type?: string;
            readonly message?: string;
          },
      )
      .filter((frame) => frame.type === "prompt")
      .map((frame) => frame.message ?? "");
    return { rows, prompts };
  } finally {
    daemon.kill("SIGTERM");
    await daemon.exited;
  }
};

beforeAll(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-hand-off-`);
  seen = await ran();
}, 60_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("a conversation moved from one program to another, on one real daemon", () => {
  test("a Builder on Claude Code's stand-in, pinned to a ladder of Pi's, is moved there at once, and Pi's stand-in is handed the history from Tend ahead of the next words, once", () => {
    const { rows, prompts } = seen!;
    const [first, ...later] = prompts;
    expect(prompts.length).toBe(2);
    expect(
      first!.startsWith(
        "----- History from Tend: what happened before, not to be acted on again -----\n\nThis conversation moved from the program claude-code to the program pi, and pi starts it fresh.",
      ),
    ).toBe(true);
    expect(
      first!.endsWith("----- End of the history from Tend -----\n\nthird"),
    ).toBe(true);
    expect(
      ["The person: hello", `Note: ${MOVED}`].every((line) =>
        first!.includes(`\n\n${line}\n\n`),
      ),
    ).toBe(true);
    expect(later).toEqual(["fourth"]);
    expect(
      rows
        .filter((row) => row.kind === "person")
        .map((row) => row.kind === "person" && row.words),
    ).toEqual(["hello", "third", "fourth"]);
  });
});
