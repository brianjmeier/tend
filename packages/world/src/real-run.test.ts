import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FAKE_START, manualClock } from "./fake";
import { RUN_STOP_GRACE_MS } from "./index";
import { realRun, realWorld } from "./real";
import { asTend } from "./real-launch";
import { bunWhich, programsOnPath } from "./real-which";

const world = realWorld();
const ROOT = await realpath(await mkdtemp(join(tmpdir(), "tend-run-")));
let made = 0;

afterAll(async () => {
  await rm(ROOT, { recursive: true, force: true });
});

const PATH = process.env.PATH ?? "/usr/bin:/bin";

const fifo = async (): Promise<string> => {
  made += 1;
  const path = join(ROOT, `told-${made}`);
  const output = await world.processes.run(
    {
      program: "mkfifo",
      args: [path],
      cwd: ROOT,
      env: [["PATH", PATH]],
      stdin: new Uint8Array(),
    },
    null,
  );
  if (output.exit.kind !== "code" || output.exit.code !== 0)
    throw new Error(`mkfifo ${path} failed`);
  return path;
};

const shell = (
  script: string,
  told: string,
  signal: AbortSignal,
): Promise<unknown> =>
  realRun(
    manualClock(FAKE_START),
    programsOnPath(bunWhich),
    asTend,
  )(
    {
      program: "/bin/sh",
      args: ["-c", script, "sh", told],
      cwd: ROOT,
      env: [["PATH", PATH]],
      stdin: new Uint8Array(),
    },
    signal,
  ).catch((error: unknown) => error);

describe("a process run is stopped by a signal it can clean up after", () => {
  test("an abort sends TERM first, which a program can trap and act on", async () => {
    const told = await fifo();
    const stop = new AbortController();
    const running = shell(
      `trap 'echo cleaned > "$1"; exit 7' TERM; echo ready > "$1"; while :; do sleep 0.02; done`,
      told,
      stop.signal,
    );
    expect(await readFile(told, "utf8")).toBe("ready\n");
    stop.abort(new Error("cut"));
    expect(await readFile(told, "utf8")).toBe("cleaned\n");
    expect(await running).toEqual(new Error("cut"));
  });
});

describe("a process run whose shell started more programs", () => {
  test("an abort stops the programs the shell started too, not only the shell", async () => {
    const told = await fifo();
    const held = await fifo();
    const stop = new AbortController();
    const closed = readFile(held, "utf8");
    const running = world.processes
      .run(
        {
          program: "/bin/sh",
          args: [
            "-c",
            `(exec 3>"$2"; echo ready > "$1"; exec sleep 37) & wait`,
            "sh",
            told,
            held,
          ],
          cwd: ROOT,
          env: [["PATH", "/usr/bin:/bin"]],
          stdin: new Uint8Array(),
        },
        stop.signal,
      )
      .catch((error: unknown) => error);
    expect(await readFile(told, "utf8")).toBe("ready\n");
    stop.abort(new Error("cut"));
    expect([await running, await closed]).toEqual([new Error("cut"), ""]);
  }, 1_000);
});

const turns = async (count: number): Promise<void> => {
  for (const _ of Array.from({ length: count }))
    await new Promise((resolve) => setImmediate(resolve));
};

describe("a process run that ignores TERM", () => {
  test("is killed once the grace has passed on the run's own timers, and not before", async () => {
    const told = await fifo();
    const held = await fifo();
    const clock = manualClock(FAKE_START);
    const stop = new AbortController();
    const ended = { yet: false };
    const closed = readFile(held, "utf8").then(() => {
      ended.yet = true;
    });
    const running = realRun(
      clock,
      programsOnPath(bunWhich),
      asTend,
    )(
      {
        program: "/bin/sh",
        args: [
          "-c",
          `trap '' TERM; exec 3>"$2"; echo ready > "$1"; while :; do sleep 0.02 3>&-; done`,
          "sh",
          told,
          held,
        ],
        cwd: ROOT,
        env: [["PATH", PATH]],
        stdin: new Uint8Array(),
      },
      stop.signal,
    ).catch((error: unknown) => error);
    expect(await readFile(told, "utf8")).toBe("ready\n");
    stop.abort(new Error("cut"));
    await running;
    await turns(200);
    const termed = ended.yet;
    clock.advance(RUN_STOP_GRACE_MS - 1);
    await turns(200);
    const before = ended.yet;
    clock.advance(1);
    await closed;
    expect([termed, before, ended.yet]).toEqual([false, false, true]);
  }, 1_000);
});

describe("a program started in a folder that does not exist", () => {
  test("is refused with words that name the folder, not the program, whether piped or in a group", async () => {
    const gone = join(ROOT, "shed-gone");
    const at = {
      program: "/bin/sh",
      args: ["-c", "true"],
      cwd: gone,
      env: [["PATH", "/usr/bin:/bin"]] as [string, string][],
      stdin: new Uint8Array(),
    };
    const words = {
      kind: "other" as const,
      why: `the folder ${gone} it was to start in does not exist`,
    };
    expect([
      await world.processes.pipe(at),
      await world.processes.group(at),
    ]).toEqual([words, words]);
  });
});
