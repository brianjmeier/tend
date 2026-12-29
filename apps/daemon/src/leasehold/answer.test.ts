import { expect, test } from "bun:test";
import { FAKE_START, manualClock } from "../../../../packages/world/src/fake";
import { leaseAnswer } from "./answer";

test("an already stopped read consumes a worker rejection that comes later", async () => {
  const clock = manualClock(FAKE_START);
  const worker = Promise.withResolvers<never>();
  const stopped = AbortSignal.abort(new Error("already stopped"));
  await expect(leaseAnswer(clock, stopped, worker.promise, 0)).rejects.toThrow(
    "already stopped",
  );
  worker.reject(new Error("the worker disconnected"));
  // Let unhandled rejections reach the test runner.
  await new Promise<void>((resolve) => setImmediate(resolve));
});
