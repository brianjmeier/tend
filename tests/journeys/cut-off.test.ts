import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

import { lines } from "../../packages/programs/src/lines";
import { runningFrom } from "../tracer/scratch";
import { development, freePort } from "./real";

/** A run whose Tend has just been started, and which never ends. */
const CUT_OFF = `
import { readdirSync } from "node:fs";
import { development, freePort } from ${JSON.stringify(`${import.meta.dir}/real.ts`)};
const homes = () => readdirSync("/tmp").filter((one) => one.startsWith("tend-qa-"));
const before = new Set(homes());
void development("/dev/null", () => {
  console.log("/tmp/" + homes().find((one) => !before.has(one)));
}, freePort);
await new Promise(() => setInterval(() => {}, 1000));
`;

const gone = async (home: string): Promise<boolean> => {
  for (let look = 0; look < 100; look += 1) {
    if (runningFrom(home).length === 0 && !existsSync(home)) return true;
    await Bun.sleep(50);
  }
  return false;
};

test("a journey killed halfway leaves neither its Tend nor its home", async () => {
  const cut = Bun.spawn([process.execPath, "-e", CUT_OFF], {
    detached: true,
    stdout: "pipe",
    stderr: "inherit",
  });
  const home = String((await lines(cut.stdout).next()).value);
  expect(home).toStartWith("/tmp/tend-qa-");
  expect(existsSync(home)).toBe(true);
  process.kill(-cut.pid, "SIGKILL");
  await cut.exited;
  expect(await gone(home)).toBe(true);
});

/** A run that exits as soon as its folder is there, as Ctrl+C can make it. */
const CUT_AT_ONCE = `
import { readdirSync } from "node:fs";
import { scratch } from ${JSON.stringify(`${import.meta.dir}/../tracer/scratch.ts`)};
void scratch(process.argv[1]);
const [parent, name] = [process.argv[1].slice(0, 4), process.argv[1].slice(5)];
while (!readdirSync(parent).some((one) => one.startsWith(name)));
process.exit(0);
`;

test("a run that exits the moment its folder is made leaves no folder", async () => {
  // A guard takes letters alone, and another run may do this now.
  const mark = String(process.pid).replace(/\d/g, (one) => "abcdefghij"[+one]!);
  const prefix = `/tmp/tend-${mark}-`;
  const left = (): readonly string[] =>
    readdirSync("/tmp").filter((one) => one.startsWith(`tend-${mark}-`));
  const cut = Bun.spawn([process.execPath, "-e", CUT_AT_ONCE, prefix], {
    stdio: ["ignore", "ignore", "inherit"],
  });
  expect(await cut.exited).toBe(0);
  for (let look = 0; look < 30 && left().length > 0; look += 1)
    await Bun.sleep(50);
  const folders = left();
  for (const one of folders) rmSync(`/tmp/${one}`, { recursive: true });
  expect(folders).toEqual([]);
});

const childrenOf = (parent: number): readonly number[] =>
  Bun.spawnSync(["ps", "-ax", "-o", "ppid=,pid="])
    .stdout.toString()
    .split("\n")
    .map((line) => line.trim().split(/\s+/).map(Number))
    .flatMap(([of, pid]) => (of === parent ? [pid!] : []));

const runs = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test("a Tend in development killed hard leaves neither its daemon nor its page's server", async () => {
  const folder = mkdtempSync(`${tmpdir()}/tend-hard-`);
  const before = childrenOf(process.pid);
  let started: readonly number[] = [];
  const tend = await development(
    `${folder}/tend.log`,
    () => {
      started = childrenOf(process.pid).filter((pid) => !before.includes(pid));
    },
    freePort,
  );
  try {
    const dev = started.filter((pid) => childrenOf(pid).length > 1);
    expect(dev).toHaveLength(1);
    const its = childrenOf(dev[0]!);
    process.kill(dev[0]!, "SIGKILL");
    for (let look = 0; look < 60 && its.some(runs); look += 1)
      await Bun.sleep(50);
    expect(its.filter(runs)).toEqual([]);
  } finally {
    await tend.stop();
    rmSync(folder, { recursive: true });
  }
});
