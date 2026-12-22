import { expect, test } from "bun:test";

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { signalled } from "./local-run";

test("telling a step to stop does nothing if it has just ended, collected or not", async () => {
  const step = Bun.spawn(["true"], { detached: true });
  // Nothing collects it while this thread is held.
  Bun.sleepSync(200);
  expect(() => signalled(step.pid, "SIGTERM")).not.toThrow();
  await step.exited;
  expect(() => signalled(step.pid, "SIGTERM")).not.toThrow();
});

test("telling a step to stop reaches everything it started", async () => {
  const step = Bun.spawn(["bash", "-c", "sleep 30 & echo started; wait"], {
    detached: true,
    stdout: "pipe",
  });
  const reader = step.stdout.getReader();
  await reader.read();
  signalled(step.pid, "SIGTERM");
  await step.exited;
  // What it started holds the same output, which closes only once both ended.
  expect((await reader.read()).done).toBeTrue();
});

test("closing the terminal stops the steps and lets each clean up", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tend-local-run-"));
  try {
    writeFileSync(
      join(dir, "run.ts"),
      `import { startRun } from ${JSON.stringify(join(import.meta.dir, "local-run.ts"))};
const run = startRun(${JSON.stringify(join(dir, "cache"))}, ${JSON.stringify(join(dir, "logs"))});
const ended = await run.step("one", "wait", ["bash", "-c", "trap 'echo cleaned > ${dir}/cleaned; exit 1' TERM; echo up > ${dir}/up; while :; do sleep 0.05; done"], { cwd: ${JSON.stringify(dir)}, env: process.env, limitMs: 20_000 }).then(() => "passed", (error) => error.message);
run.close();
await Bun.write(${JSON.stringify(join(dir, "ended"))}, ended);`,
    );
    const child = Bun.spawn([process.execPath, join(dir, "run.ts")], {
      stdio: ["ignore", "ignore", "ignore"],
    });
    while (!(await Bun.file(join(dir, "up")).exists())) await Bun.sleep(10);
    child.kill("SIGHUP");
    expect(await child.exited).toBe(0);
    expect([
      await Bun.file(join(dir, "ended")).text(),
      await Bun.file(join(dir, "cleaned")).text(),
    ]).toEqual(["stopped", "cleaned\n"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
