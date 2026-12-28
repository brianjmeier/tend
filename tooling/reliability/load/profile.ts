// Take a CPU profile of the daemon, run from source, while its Tendies answer.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { lines } from "../../../packages/programs/src/lines";
import { installUnder } from "../../../packages/world/src/install";
import { MAIN } from "../../../tests/tracer/daemon";
import { bounded, REPO } from "../support/daemon";
import { runAgents } from "./agents";

const count = Number(process.argv[2] ?? 100);
assert(
  Number.isSafeInteger(count) && count > 0,
  "usage: bun tooling/reliability/load/profile.ts [how many Tendies]",
);
const profiles = resolve(REPO, ".cache/tend/profiles");
await mkdir(profiles, { recursive: true });
const name = `agents-${count}-${Date.now()}.cpuprofile`;
const home = await mkdtemp(join(tmpdir(), "tp-"));
const under = join(home, "u");
const child = Bun.spawn(
  [
    process.execPath,
    "--cpu-prof",
    `--cpu-prof-dir=${profiles}`,
    `--cpu-prof-name=${name}`,
    "--preload",
    join(import.meta.dir, "loop-gaps.ts"),
    MAIN,
    "--under",
    under,
    "--code",
    REPO,
    "--build",
    "profile",
  ],
  {
    cwd: home,
    env: { PATH: process.env.PATH, HOME: home, TMPDIR: tmpdir() },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "inherit",
  },
);
try {
  const greeting = await bounded(lines(child.stdout).next(), 45_000);
  assert(
    !greeting.done && greeting.value.includes(installUnder(under).socket),
    "The daemon did not listen",
  );
  const result = await bounded(runAgents(home, under, count), 120_000);
  child.kill("SIGTERM");
  assert.equal(await child.exited, 0, "The daemon did not stop cleanly");
  const path = join(profiles, name);
  assert(Bun.file(path).size > 0, "The CPU profile is missing");
  console.log(path, result);
} finally {
  child.kill("SIGKILL");
  await child.exited;
  await rm(home, { recursive: true, force: true });
}
