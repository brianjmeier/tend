import { mkdir, readdir, rm } from "node:fs/promises";

import { $ } from "bun";

import { JOURNEYS } from "./index";
import { walked, type Journey, type Result } from "./journey";
import { browser, CHECKOUT, development, freePort } from "./real";

let stopTend = async (): Promise<void> => {};
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
  process.once(signal, () => void stopTend().then(() => process.exit(1)));

const ran = async (journey: Journey): Promise<Result> => {
  const commit = (await $`git rev-parse HEAD`.cwd(CHECKOUT).text()).trim();
  const runs = `${CHECKOUT}/.cache/tend/journeys/${journey.name}`;
  const run = commit.slice(0, 12);
  const folder = `${runs}/${run}`;
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  const log = `${folder}/tend.log`;
  const about = {
    journey: journey.name,
    proves: journey.proves,
    commit,
    changed: (await $`git status --porcelain`.cwd(CHECKOUT).text()) !== "",
  };
  const kept = async (result: Result): Promise<Result> => {
    await Bun.write(
      `${folder}/result.json`,
      `${JSON.stringify(result, null, 2)}\n`,
    );
    // A failure's pictures are of use until the journey passes again.
    if (result.kind === "passed")
      for (const other of await readdir(runs))
        if (other !== run)
          await rm(`${runs}/${other}`, { recursive: true, force: true });
    return result;
  };
  const tend = await development(
    log,
    (stop) => {
      stopTend = stop;
    },
    freePort,
  ).catch((error: unknown) => String(error));
  if (typeof tend === "string")
    return kept({
      ...about,
      kind: "failed",
      did: [],
      does: "Start Tend in development",
      expected: "Its page answers",
      why: tend,
      evidence: [log],
    });
  try {
    const seen = browser(tend.url, folder);
    try {
      const walk = await walked(journey.steps, seen.page, seen.evidence);
      return await kept({
        ...about,
        ...walk,
        evidence: [...walk.evidence, log],
      });
    } finally {
      seen.close();
    }
  } finally {
    await tend.stop();
  }
};

const names = process.argv.slice(2);
if (names[0] === "--list") {
  console.log(JOURNEYS.map((one) => one.name).join("\n"));
  process.exit(0);
}
const unknown = names.filter(
  (name) => !JOURNEYS.some((one) => one.name === name),
);
if (unknown.length > 0) {
  console.error(
    `There is no journey named ${unknown.join(" or ")}. Name any of: ${JOURNEYS.map((one) => one.name).join(", ")}`,
  );
  process.exit(2);
}
let failed = false;
for (const journey of JOURNEYS.filter(
  (one) => names.length === 0 || names.includes(one.name),
)) {
  const result = await ran(journey);
  if (result.kind === "failed") failed = true;
  console.log(JSON.stringify(result));
}
// An open browser would keep this process alive.
process.exit(failed ? 1 : 0);
