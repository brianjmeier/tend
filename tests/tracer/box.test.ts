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
import { resolve } from "node:path";

import { lines } from "../../packages/programs/src/lines";
import {
  COMPACTING,
  startedBy,
  type Answer,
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
  waiting,
  type Waiting,
} from "./daemon";

const BUSY_PI = resolve(import.meta.dir, "busy-pi.ts");
const DRAFT = "and then the honey, once the jam is in";
const ONE_WAITS =
  "The person sent you another message. It waits for this turn to end, and the person may still change that.";

type Seen = {
  readonly kept: unknown;
  readonly before: unknown;
  readonly after: unknown;
  readonly later: Answer;
  readonly now: Answer;
  readonly rows: readonly TranscriptRow[];
};

const wordsOf = (row: TranscriptRow): readonly string[] => {
  if (row.kind === "person") return [row.words];
  if (row.kind === "mail") return [`${row.from.kind}: ${row.words}`];
  return row.kind === "agent" ? [`agent: ${row.words}`] : [];
};

let root = "";
let seen: Seen | null = null;

const launcher = (gate: string): string => `#!/bin/sh
BUSY_PI_GATE="${gate}" exec "${process.execPath}" "${BUSY_PI}" "$@"
`;

type Running = {
  readonly daemon: Bun.Subprocess<"ignore", "pipe", "inherit">;
  readonly rpc: (procedure: string, input: unknown) => Promise<unknown>;
  readonly waits: Waiting;
};

const daemonOn = async (under: string): Promise<Running> => {
  const socket = installUnder(under).socket;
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
  const first = await lines(daemon.stdout).next();
  if (first.done || !first.value.includes(socket))
    throw new Error(
      `the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`,
    );
  const app = await readFile(`${under}/credentials/app`, "utf8");
  const send = sender(socket);
  return {
    daemon,
    rpc: async (procedure, input) =>
      (await send("POST", `/v1/rpc/${procedure}`, app, input)).body,
    waits: await waiting(socket, app, AbortSignal.timeout(50_000)),
  };
};

const stopped = async (running: Running): Promise<void> => {
  running.daemon.kill("SIGTERM");
  await running.daemon.exited;
};

const steeredNow = (running: Running, tendy: string): Promise<Answer> => {
  let tries = 0;
  const tried = async (): Promise<Answer> => {
    const id = `say-now-${tries}`;
    tries += 1;
    const answer = (await running.rpc("tendies.say", {
      tendy,
      words: "and the jam now",
      id,
      goes: "now",
      files: [],
      pointed: [],
    })) as Answer;
    if (answer.kind === "queued")
      await running.rpc("tendies.withdraw", { tendy, id });
    return answer;
  };
  return running.waits.until(
    "words said now taken into the live run",
    tried,
    (answer) => answer.kind !== "queued",
  );
};

const rowsOf = async (
  running: Running,
  tendy: string,
): Promise<readonly TranscriptRow[]> =>
  (
    (await running.rpc("tendies.transcript", {
      tendy,
      at: null,
    })) as TranscriptPage
  ).rows
    .map((one) => one.row)
    .filter((row) => row.kind !== "turn");

const compacting =
  (running: Running, tendy: string) => async (): Promise<boolean> => {
    const state = (await running.rpc("tendies.state", { tendy })) as WorkState;
    return state.kind === "working" && state.verb === COMPACTING;
  };

const ran = async (): Promise<Seen> => {
  const under = `${root}/u`;
  const gate = `${root}/gate`;
  await mkdir(gate);
  await writeFile(`${root}/pi`, launcher(gate));
  await chmod(`${root}/pi`, 0o755);
  const first = await daemonOn(under);
  let second: Running | null = null;
  try {
    const socket = installUnder(under).socket;
    await programmed(
      socket,
      await readFile(`${under}/credentials/app`, "utf8"),
      {
        programs: [
          {
            name: "pi",
            kind: "pi",
            machine: "local",
            executable: `${root}/pi`,
          },
        ],
        ladders: [{ name: "builders", programs: ["pi"], serves: ["builder"] }],
      },
    );
    const home = (
      (await first.rpc("tendies.list", {})) as readonly TendyLine[]
    ).find((one) => one.parent === null)!;
    await first.rpc("settings.write", {
      tendy: home.id,
      id: "gate.safety",
      path: [],
      value: "yolo",
    });
    const started = (await first.rpc("tendies.start", {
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
    const tendy = startedBy(started);
    if (tendy === null)
      throw new Error(
        `tendies.start did not start a builder: ${JSON.stringify(started)}`,
      );
    const kept = await first.rpc("tendies.keepDraft", { tendy, draft: DRAFT });
    const before = await first.rpc("tendies.draft", { tendy });
    await stopped(first);
    second = await daemonOn(under);
    const running = second;
    const after = await running.rpc("tendies.draft", { tendy });
    await running.rpc("tendies.say", {
      tendy,
      words: "begin",
      id: "say-begin",
      goes: "now",
      files: [],
      pointed: [],
    });
    await running.waits.until(
      "the program compacting",
      compacting(running, tendy),
      (seen) => seen,
    );
    const later = (await running.rpc("tendies.say", {
      tendy,
      words: "then the honey",
      id: "say-later",
      goes: "after",
      files: [],
      pointed: [],
    })) as Answer;
    await writeFile(`${gate}/open`, "");
    await running.waits.until(
      "the compaction over",
      compacting(running, tendy),
      (seen) => !seen,
    );
    const now = await steeredNow(running, tendy);
    await running.waits.until(
      `${tendy}'s answer to the words steered in`,
      () => rowsOf(running, tendy),
      (seen) =>
        seen.some(
          (row) =>
            row.kind === "agent" && row.words === "heard: and the jam now",
        ),
    );
    await writeFile(`${gate}/finish`, "");
    const rows = await running.waits.until(
      `${tendy}'s turn said after`,
      () => rowsOf(running, tendy),
      (seen) =>
        seen.some(
          (row) => row.kind === "person" && row.words === "then the honey",
        ),
    );
    return { kept, before, after, later, now, rows };
  } finally {
    if (second === null) await stopped(first);
    else await stopped(second);
  }
};

beforeAll(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-box-`);
  seen = await ran();
}, 60_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("the box remembers, through one real daemon stopped and started again", () => {
  test("a draft written before the daemon stops is read back after it starts again", () => {
    const { kept, before, after } = seen!;
    expect([kept, before, after]).toEqual([
      { kept: expect.any(String) },
      DRAFT,
      DRAFT,
    ]);
  });

  test("on a program that can be steered, the live run is told that words said after wait, words said now steer into it, and words said after start the next turn once it ends", () => {
    const { later, now, rows } = seen!;
    expect([later.kind, now.kind]).toEqual(["queued", "done"]);
    const said = rows.flatMap(wordsOf);
    expect(said).toEqual([
      "begin",
      `tend: ${ONE_WAITS}`,
      `agent: heard: ${ONE_WAITS}`,
      "and the jam now",
      "agent: heard: and the jam now",
      "then the honey",
    ]);
  });
});
