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
  const step = Bun.spawn(["bash", "-c", "sleep 30 & echo $!; wait"], {
    detached: true,
    stdout: "pipe",
  });
  const reader = step.stdout.getReader();
  const inner = Number(new TextDecoder().decode((await reader.read()).value));
  signalled(step.pid, "SIGTERM");
  await step.exited;
  await reader.read();
  expect(() => process.kill(inner, 0)).toThrow();
});
