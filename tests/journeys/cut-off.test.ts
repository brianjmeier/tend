import { expect, test } from "bun:test";
import { existsSync, readdirSync, rmSync } from "node:fs";

import { lines } from "../../packages/programs/src/lines";
import { runningFrom } from "../tracer/scratch";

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
