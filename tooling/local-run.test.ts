import { expect, test } from "bun:test";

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
