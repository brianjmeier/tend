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
import { CODE, DAEMON_ENV, MAIN, programmed, sender, waiting } from "./daemon";

const PI_STAND_IN = resolve(
  import.meta.dir,
  "../../packages/programs/src/pi/stand-in.ts",
);
const NAMED_BY_NO_CODE = "TRACER_NAMED_BY_NO_CODE";
const VALUE = "the daemon's own, named by no code";

let root = "";
let rows: readonly TranscriptRow[] = [];

const ran = async (): Promise<readonly TranscriptRow[]> => {
  const under = `${root}/u`;
  const socket = installUnder(under).socket;
  await writeFile(
    `${root}/pi`,
    `#!/bin/sh\nexec "${process.execPath}" "${PI_STAND_IN}" "$@"\n`,
  );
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
    {
      env: { ...DAEMON_ENV, [NAMED_BY_NO_CODE]: VALUE },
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
    await programmed(socket, app, {
      programs: [
        { name: "pi", kind: "pi", machine: "local", executable: `${root}/pi` },
      ],
      ladders: [{ name: "builders", programs: ["pi"], serves: ["builder"] }],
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
    await rpc("tendies.say", {
      tendy: builder,
      words: `run \`printf '%s' "$${NAMED_BY_NO_CODE}"\``,
      id: "say-1",
      goes: "now",
      files: [],
      pointed: [],
    });
    return await waits.until(
      `${builder}'s answer`,
      async () =>
        (
          (await rpc("tendies.transcript", {
            tendy: builder,
            at: null,
          })) as TranscriptPage
        ).rows
          .map((one) => one.row)
          .filter((row) => row.kind !== "turn"),
      (seen) => seen.some((row) => row.kind === "agent"),
    );
  } finally {
    daemon.kill("SIGTERM");
    await daemon.exited;
  }
};

beforeAll(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-launch-env-`);
  rows = await ran();
}, 60_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("a program launched by one real daemon", () => {
  test("is started on the daemon's whole environment: Pi's stand-in says a variable of the daemon's that no code names", () => {
    expect(
      rows.flatMap((row) => (row.kind === "tool" ? [row.output] : [])),
    ).toEqual([VALUE]);
  });
});
