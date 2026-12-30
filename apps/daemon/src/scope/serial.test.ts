import { expect, test } from "bun:test";
import { inFlight, serially, singleFlight } from "./serial";

test("each caller gets its own outcome in order, and a failed turn does not poison the queue or its drain", async () => {
  const run = serially();
  const held = Promise.withResolvers<number>();
  const order: string[] = [];
  const first = run(() => held.promise);
  const failed = run(() => {
    order.push("second");
    throw new Error("not written");
  });
  const throughSecond = run.drain();
  const last = run(async () => order.push("third"));
  await serially()(async () => order.push("independent"));
  expect(order).toEqual(["independent"]);
  held.resolve(7);
  expect(await first).toBe(7);
  await expect(failed).rejects.toThrow("not written");
  await throughSecond;
  expect(await last).toBe(3);
  expect(order).toEqual(["independent", "second", "third"]);
});

test("keys progress independently, but a turn across all keys waits for earlier writes and fences later ones", async () => {
  const run = serially<string>();
  const held = Promise.withResolvers<void>();
  const writing = Promise.withResolvers<void>();
  const order: string[] = [];
  const first = run.on("elm", () => held.promise);
  const second = run.on("elm", async () => order.push("second"));
  const other = run.on("ash", async () => order.push("other"));
  const all = run(async () => {
    order.push("all");
    await writing.promise;
  });
  const last = run.on("ash", async () => order.push("last"));
  const drained = run.drain();
  await other;
  expect(order).toEqual(["other"]);
  held.reject(new Error("interrupted"));
  await expect(first).rejects.toThrow("interrupted");
  expect(await second).toBe(2);
  writing.resolve();
  await drained;
  expect(order).toEqual(["other", "second", "all", "last"]);
  expect(run.pending("ash")).toBeUndefined();
  await Promise.all([all, last]);
});

test("a queue is quiet only once the work its own work queued has ended too, across all keys and in one", async () => {
  const run = serially<string>();
  const held = Promise.withResolvers<void>();
  const order: string[] = [];
  const first = run.on("elm", async () => {
    await held.promise;
    order.push("first");
    void run.on("ash", async () => {
      order.push("queued by the first");
      void run(async () => order.push("queued by that"));
    });
  });
  const quiet = run.quiet().then(() => order.push("quiet"));
  held.resolve();
  await Promise.all([first, quiet]);
  expect(order).toEqual([
    "first",
    "queued by the first",
    "queued by that",
    "quiet",
  ]);
});

test("when a new job takes over a key, the old job finishing cannot clear it", async () => {
  const jobs = inFlight<string, void>();
  const first = Promise.withResolvers<void>();
  const next = Promise.withResolvers<void>();
  jobs.track("elm", first.promise);
  jobs.track("elm", next.promise);
  first.resolve();
  await first.promise;
  expect(jobs.pending.get("elm")).toBe(next.promise);
  next.reject(new Error("stopped"));
  await expect(next.promise).rejects.toThrow("stopped");
  expect(jobs.pending.has("elm")).toBe(false);
});

test("a new request after the work settles does not rejoin its stale result", async () => {
  const flights = singleFlight<string, number>();
  const work = Promise.withResolvers<number>();
  const first = flights.run("elm", () => work.promise);
  work.resolve(1);
  await work.promise;
  const next = flights.run("elm", async () => 2);
  expect(await Promise.all([first, next])).toEqual([1, 2]);
});

test("a flight is visible as it starts, shares its result only while running, and can be retried after failure", async () => {
  const flights = singleFlight<string, number>();
  const held = Promise.withResolvers<number>();
  const first = flights.run("elm", () => {
    expect(flights.pending.has("elm")).toBe(true);
    return held.promise;
  });
  const joined = flights.run("elm", async () => 2);
  expect(await flights.run("ash", async () => 3)).toBe(3);
  held.resolve(1);
  expect(await Promise.all([first, joined])).toEqual([1, 1]);
  const failing = flights.run("elm", async () => {
    throw new Error("failed");
  });
  const again = flights.run("elm", async () => 4);
  await expect(failing).rejects.toThrow("failed");
  await expect(again).rejects.toThrow("failed");
  expect(await flights.run("elm", async () => 5)).toBe(5);
  expect(flights.pending.size).toBe(0);
});
