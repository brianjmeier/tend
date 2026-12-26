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
  COMPACTING as COMPACTING_VERB,
  SayId,
  startedBy,
  type Answer,
  type TakenBack,
  type TendyLine,
  type TranscriptPage,
  type TranscriptRow,
  type WorkState,
} from "../../packages/protocol/src/index";
import { installUnder } from "../../packages/world/src/install";
import { CODE, DAEMON_ENV, MAIN, programmed, sender, waiting } from "./daemon";

const BUSY_PI = resolve(import.meta.dir, "busy-pi.ts");
const COMPACTING = "Wait for the program to finish compacting before steering.";
const ONE_WAITS =
  "The person sent you another message. It waits for this turn to end, and the person may still change that.";

type Seen = {
  readonly queued: readonly Answer[];
  readonly early: Answer;
  readonly taken: TakenBack;
  readonly twice: TakenBack;
  readonly steered: Answer;
  readonly rows: readonly TranscriptRow[];
};

let root = "";
let seen: Seen | null = null;

const launcher = (gate: string): string => `#!/bin/sh
BUSY_PI_GATE="${gate}" exec "${process.execPath}" "${BUSY_PI}" "$@"
`;

const ran = async (): Promise<Seen> => {
  const under = `${root}/u`;
  const gate = `${root}/gate`;
  await mkdir(gate);
  const socket = installUnder(under).socket;
  await writeFile(`${root}/pi`, launcher(gate));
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
        { name: "pi", kind: "pi", machine: "local", executable: `${root}/pi` },
      ],
      ladders: [{ name: "builders", programs: ["pi"], serves: ["builder"] }],
    });
    const send = sender(socket);
    const { until } = await waiting(socket, app, AbortSignal.timeout(50_000));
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
    });
    const started = (await rpc("tendies.start", {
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
    await rpc("tendies.say", {
      tendy,
      words: "begin",
      id: "say-begin",
      goes: "now",
      files: [],
      pointed: [],
    });
    const compacting = async (): Promise<boolean> => {
      const state = (await rpc("tendies.state", { tendy })) as WorkState;
      return state.kind === "working" && state.verb === COMPACTING_VERB;
    };
    await until("the program compacting", compacting, (seen) => seen);
    const queued = [
      (await rpc("tendies.say", {
        tendy,
        words: "take me back",
        id: "say-back",
        goes: "now",
        files: [],
        pointed: [],
      })) as Answer,
      (await rpc("tendies.say", {
        tendy,
        words: "steer me in",
        id: "say-steer",
        goes: "now",
        files: [],
        pointed: [],
      })) as Answer,
    ];
    const early = (await rpc("tendies.steer", {
      tendy,
      id: "say-steer",
    })) as Answer;
    const taken = (await rpc("tendies.withdraw", {
      tendy,
      id: "say-back",
    })) as TakenBack;
    const twice = (await rpc("tendies.withdraw", {
      tendy,
      id: "say-back",
    })) as TakenBack;
    await writeFile(`${gate}/open`, "");
    const steered = await until(
      "the steer taken once compacting ended",
      async () =>
        (await rpc("tendies.steer", { tendy, id: "say-steer" })) as Answer,
      (answer) =>
        answer.kind !== "refused" || answer.refusal.why !== COMPACTING,
    );
    const rows = await until(
      `${tendy}'s answer to the steered message`,
      async () =>
        (
          (await rpc("tendies.transcript", {
            tendy,
            at: null,
          })) as TranscriptPage
        ).rows
          .map((one) => one.row)
          .filter((row) => row.kind !== "turn"),
      (seen) =>
        seen.some(
          (row) => row.kind === "agent" && row.words === "heard: steer me in",
        ),
    );
    return { queued, early, taken, twice, steered, rows };
  } finally {
    daemon.kill("SIGTERM");
    await daemon.exited;
  }
};

beforeAll(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-queued-`);
  seen = await ran();
}, 60_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("two messages queued on a busy program, one taken back and one steered, through one real daemon", () => {
  test("both wait while the program compacts, and steering then is refused in words", () => {
    const { queued, early } = seen!;
    expect(queued.map((answer) => answer.kind)).toEqual(["queued", "queued"]);
    expect(early).toEqual({
      kind: "refused",
      refusal: { kind: { kind: "invalid" }, why: COMPACTING },
    });
  });

  test("the one taken back comes back with its words once, and is no longer queued after", () => {
    const { taken, twice } = seen!;
    expect(taken).toEqual({ kind: "taken", words: "take me back", files: [] });
    expect(twice).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: "That message is no longer queued; it may have been sent already.",
      },
    });
  });

  test("the live run is told of the one still queued, then the one steered goes into it, and the transcript ends with exactly it and the program's answer to it", () => {
    const { steered, rows } = seen!;
    expect(steered.kind).toBe("done");
    expect(rows.filter((row) => row.kind === "person")).toEqual([
      {
        kind: "person",
        words: "begin",
        id: SayId.spelled("say-begin"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      {
        kind: "person",
        words: "steer me in",
        id: SayId.spelled("say-steer"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
    ]);
    expect(
      rows.flatMap((row) =>
        row.kind === "mail"
          ? [[row.from.kind, row.words]]
          : row.kind === "agent"
            ? [[row.kind, row.words]]
            : [],
      ),
    ).toEqual([
      ["tend", ONE_WAITS],
      ["agent", `heard: ${ONE_WAITS}`],
      ["agent", "heard: steer me in"],
    ]);
    expect(rows.at(-1)).toEqual({
      kind: "agent",
      words: "heard: steer me in",
      ended: { kind: "whole" },
    });
  });
});
