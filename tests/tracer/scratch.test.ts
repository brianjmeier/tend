import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";

import { lines } from "../../packages/programs/src/lines";
import { runningFrom, scratch } from "./scratch";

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
