import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { heldTo, MACHINES, nameOf, triesEach, triesOn } from "./combinations";

/**
 * Tries what one machine of CI does, one desktop after the other, and says how each try ended.
 *
 *   run.sh helper && tries.ts debian openbox short|whole TIMES
 *
 * No try is made again to hide a miss: each counts as it ended.
 */

const REPO = resolve(import.meta.dir, "../../..");
const RUN = join(import.meta.dir, "run.sh");
const ARCH = process.arch === "x64" ? "amd64" : "arm64";

const run = async (
  words: readonly string[],
  env: Readonly<Record<string, string>>,
): Promise<{ readonly said: string; readonly ended: number }> => {
  const ran = Bun.spawn(["bash", RUN, ...words], {
    env: { ...process.env, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err] = await Promise.all([
    new Response(ran.stdout).text(),
    new Response(ran.stderr).text(),
  ]);
  return { said: `${out}${err}`, ended: await ran.exited };
};

const [distro, supported, list, count] = process.argv.slice(2);
if (list !== "short" && list !== "whole")
  throw new Error("tries.ts DISTRO MANAGER short|whole TIMES");
const machine = MACHINES.find(
  (one) =>
    one.distro === distro && one.supported === supported && one.arch === ARCH,
);
if (machine === undefined)
  throw new Error(`No machine tries ${supported} on ${distro} and ${ARCH}.`);
const times = triesEach(count);
const say = (line: string): void => {
  console.log(line);
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary !== undefined) appendFileSync(summary, `${line}\n`);
};

const began = performance.now();
const seconds = (since: number): string =>
  `${Math.round((performance.now() - since) / 1000)} s`;
const image = await run(["image", machine.distro], {});
if (image.ended !== 0) {
  console.error(image.said);
  throw new Error(`The image of ${distro} could not be built.`);
}
say(`The image of ${distro} was ready after ${seconds(began)}.\n`);

let missed = 0;
const gone = new Set<string>();
for (let nth = 1; nth <= times; nth += 1)
  for (const one of triesOn(machine)) {
    const name = nameOf(one);
    if (gone.has(name)) continue;
    for (const held of heldTo(list, one)) {
      const since = performance.now();
      const { said, ended } = await run(
        [
          held,
          one.distro,
          one.manager,
          ...(held === "screens" ? ["plain"] : []),
        ],
        { PREPARED: "1", NTH: String(nth), LIST: list },
      );
      const folder = join(REPO, ".cache/computer-linux", name, String(nth));
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, `said-${held}.txt`), said);
      const lines = said.trimEnd().split("\n");
      say(
        `- ${name}, ${held}, try ${nth}: ${lines.at(-1)} In ${seconds(since)}.`,
      );
      if (ended === 0) continue;
      missed += 1;
      console.log(lines.filter((line) => !line.startsWith("kept")).join("\n"));
      // One that does not even start at first has no more to tell.
      if (nth === 1 && said.includes("so nothing was checked")) gone.add(name);
    }
  }
process.exit(missed === 0 ? 0 : 1);
