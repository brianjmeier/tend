import { expect, test } from "bun:test";
import { existsSync } from "node:fs";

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
