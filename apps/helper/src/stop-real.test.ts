import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { lines } from "../../../packages/programs/src/lines";
import { realWorld } from "../../../packages/world/src/real";
import { holderLine } from "../../daemon/src/state/holder";
import { REAL_SIGNALS, stopHere } from "./stop";

const ENTRY = resolve(import.meta.dir, "../../daemon/src/tend-daemon.ts");
const WORLD = resolve(import.meta.dir, "../../../packages/world/src/real.ts");
const HOLDER = resolve(import.meta.dir, "../../daemon/src/state/holder.ts");

const HOLDS = `import { realWorld } from ${JSON.stringify(WORLD)}
import { holderLine } from ${JSON.stringify(HOLDER)}

const [state, ignores] = process.argv.slice(2)
if (ignores === "ignores") process.on("SIGTERM", () => {})
const taken = await realWorld().files.lock(state + "/writer.lock", holderLine({ pid: process.pid, words: "a stand-in daemon" }))
process.stdout.write(taken.kind + "\\n")
setInterval(() => {}, 1_000)
`;

let folder = "";
const started: Bun.Subprocess[] = [];

const holding = async (
  state: string,
  ignores: boolean,
): Promise<Bun.Subprocess<"ignore", "pipe", "inherit">> => {
  const holder = Bun.spawn(
    [
      process.execPath,
      join(folder, "holds.ts"),
      state,
      ignores ? "ignores" : "stops",
    ],
    { stdin: "ignore", stdout: "pipe", stderr: "inherit" },
  );
  started.push(holder);
  const first = await lines(holder.stdout).next();
  expect(first.value).toBe("locked");
  return holder;
};

const stopped = async (
  state: string,
  how: readonly string[],
): Promise<readonly [number, string, string]> => {
  const helper = Bun.spawn(
    [process.execPath, ENTRY, "helper", "stop", "--state", state, ...how],
    { stdin: "ignore", stdout: "pipe", stderr: "pipe" },
  );
  return [
    await helper.exited,
    await new Response(helper.stdout).text(),
    await new Response(helper.stderr).text(),
  ];
};

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "tend-helper-stop-"));
  await writeFile(join(folder, "holds.ts"), HOLDS);
});

afterAll(async () => {
  for (const one of started) one.kill("SIGKILL");
  await Promise.all(started.map((one) => one.exited));
  await rm(folder, { recursive: true, force: true });
});

describe("the helper's stop on real processes and a real lock", () => {
  test("a daemon that stops when asked is stopped, and its lock is free", async () => {
    const state = join(folder, "asked");
    const holder = await holding(state, false);
    expect(await stopped(state, ["--ask"])).toEqual([0, "stopped\n", ""]);
    expect(await holder.exited).not.toBe(0);
  }, 20_000);

  test("a folder nothing holds answers that nothing was running", async () => {
    expect(await stopped(join(folder, "never"), ["--ask"])).toEqual([
      0,
      "nothing-running\n",
      "",
    ]);
  });

  test("a daemon that ignores the ask is still held after the wait, and killing that pid ends it", async () => {
    const state = join(folder, "ignored");
    const holder = await holding(state, true);
    const waitMs = 250;
    const asked = await stopHere(
      realWorld(),
      state,
      { kind: "ask" },
      REAL_SIGNALS,
      holderLine({
        pid: process.pid,
        words: `the tend helper's stop with pid ${process.pid}`,
      }),
      waitMs,
    );
    expect([asked.code, asked.stdout, asked.stderr]).toEqual([
      3,
      `still-held ${holder.pid}\n`,
      `the daemon with pid ${holder.pid} was asked to stop and still holds ${state} after ${waitMs / 1000} s\n`,
    ]);
    expect(holder.exitCode).toBeNull();
    expect(await stopped(state, ["--kill", String(holder.pid)])).toEqual([
      0,
      "stopped\n",
      "",
    ]);
    expect(holder.signalCode).toBe("SIGKILL");
  }, 20_000);

  test("a stop told neither to ask nor to kill a pid is refused with how it is used", async () => {
    const [code, out, err] = await stopped(join(folder, "never"), [
      "--kill",
      "soon",
    ]);
    expect([code, out, err]).toEqual([
      2,
      "",
      expect.stringContaining(
        "tend-daemon helper stop --state <folder> (--ask | --kill <pid>)",
      ),
    ]);
  });
});
