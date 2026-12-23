import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";

import { lines } from "../../packages/programs/src/lines";
import { processes, runningFrom, scratch } from "./scratch";

const PREFIX = `${tmpdir()}/tend-scratch-`;

const gone = async (root: string): Promise<boolean> => {
  for (let look = 0; look < 100; look += 1) {
    if (runningFrom(root).length === 0 && !existsSync(root)) return true;
    await Bun.sleep(50);
  }
  return false;
};

/** A test that starts a daemon apart from itself, says where, and never ends. */
const CUT_OFF = `
import { scratch } from ${JSON.stringify(`${import.meta.dir}/scratch.ts`)};
const { root } = await scratch(${JSON.stringify(PREFIX)});
Bun.spawn(["/bin/sh", "-c", "sleep 600; : " + root], { detached: true, stdio: ["ignore", "ignore", "ignore"] }).unref();
console.log(root);
await new Promise(() => setInterval(() => {}, 1000));
`;

test("a scratch folder ends what runs from it and goes", async () => {
  const { root, end } = await scratch(PREFIX);
  Bun.spawn(["/bin/sh", "-c", `sleep 600; : ${root}`], {
    detached: true,
  }).unref();
  expect(runningFrom(root).length).toBeGreaterThan(0);
  await end();
  expect([runningFrom(root), existsSync(root)]).toEqual([[], false]);
});

test("a test killed halfway leaves neither its daemons nor its folder", async () => {
  const cut = Bun.spawn([process.execPath, "-e", CUT_OFF], {
    stdout: "pipe",
    stderr: "inherit",
  });
  const said = await lines(cut.stdout).next();
  const root = String(said.value);
  expect(root).toStartWith(PREFIX);
  expect(runningFrom(root).length).toBeGreaterThan(0);
  cut.kill("SIGKILL");
  await cut.exited;
  expect(await gone(root)).toBe(true);
});

/** A test cut off beside something of the person's, with a daemon in the group they all share. */
const SHARES_ITS_GROUP = `
import { scratch } from ${JSON.stringify(`${import.meta.dir}/scratch.ts`)};
const { root } = await scratch(${JSON.stringify(PREFIX)});
const beside = Bun.spawn(["/bin/sleep", "600"], { stdio: ["ignore", "ignore", "ignore"] });
Bun.spawn([process.execPath, "-e", "setInterval(() => {}, 1000)", root], { stdio: ["ignore", "ignore", "ignore"] });
console.log(JSON.stringify([root, beside.pid]));
await new Promise(() => setInterval(() => {}, 1000));
`;

test("what only shares a group with a daemon from the folder lives on", async () => {
  const cut = Bun.spawn([process.execPath, "-e", SHARES_ITS_GROUP], {
    detached: true,
    stdout: "pipe",
    stderr: "inherit",
  });
  const said = await lines(cut.stdout).next();
  const [root, beside] = JSON.parse(String(said.value)) as [string, number];
  try {
    expect(runningFrom(root).map((one) => one.pgid)).toEqual([cut.pid]);
    cut.kill("SIGKILL");
    await cut.exited;
    expect(await gone(root)).toBe(true);
    expect(processes().map((one) => one.pid)).toContain(beside);
  } finally {
    process.kill(beside, "SIGKILL");
  }
});

test("the guard clears nothing but a scratch folder", () => {
  for (const asked of [
    [],
    ["--guards"],
    ["--guards", ""],
    ["--guards", "/tmp"],
  ])
    expect(
      Bun.spawnSync(
        [process.execPath, `${import.meta.dir}/scratch.ts`, ...asked],
        { stdin: "ignore", stderr: "ignore" },
      ).exitCode,
    ).toBe(1);
  expect(existsSync(`${import.meta.dir}/scratch.ts`)).toBe(true);
});
