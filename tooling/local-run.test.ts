import { expect, test } from "bun:test";

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { dropOwnBuilds, signalled, startRun, untilOneFails } from "./local-run";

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

test("one lane that fails ends the others at once, and that is a failure, not a stop", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tend-one-fails-"));
  const run = startRun(join(dir, "cache"), join(dir, "logs"));
  try {
    const lane = (name: string, script: string) =>
      run.step(name, "go", ["bash", "-c", script], {
        cwd: dir,
        env: process.env,
        limitMs: 20_000,
      });
    const started = performance.now();
    expect(
      await untilOneFails(run, [
        lane("slow", "sleep 15 & wait"),
        lane("broken", "sleep 0.2; exit 3"),
      ]),
    ).toBe("failed");
    expect(performance.now() - started).toBeLessThan(5_000);
  } finally {
    run.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Tend's own builds are dropped from kept Cargo output for every profile and target in it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tend-drop-"));
  try {
    const cargo = join(dir, "cargo");
    for (const at of ["debug", "release", "aarch64-apple-ios-sim/debug", "tmp"])
      mkdirSync(join(cargo, at), { recursive: true });
    const bin = join(dir, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "cargo"), `#!/bin/sh\necho "$@" >> ${dir}/ran\n`, {
      mode: 0o755,
    });
    await dropOwnBuilds(cargo, dir, { PATH: `${bin}:/usr/bin:/bin` });
    const common = `clean --quiet --offline --locked --package tend-window --manifest-path ${dir}/native/shell/Cargo.toml --target-dir ${cargo}`;
    expect(
      (await Bun.file(join(dir, "ran")).text()).trim().split("\n"),
    ).toEqual([
      `${common} --profile dev`,
      `${common} --profile release`,
      `${common} --profile dev --target aarch64-apple-ios-sim`,
    ]);
    // Cargo cleans only a folder that carries its tag.
    expect(existsSync(join(cargo, "CACHEDIR.TAG"))).toBe(true);
    await dropOwnBuilds(join(dir, "none"), dir, {});
    expect(existsSync(join(dir, "none"))).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
