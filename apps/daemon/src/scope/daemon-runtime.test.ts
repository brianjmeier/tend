import { describe, expect, test } from "bun:test";

import { createDaemonRuntime } from "./daemon-runtime";
import { ownTask } from "./task";

describe("the daemon's one runtime", () => {
  test("closes serving first and stops the runs only once serving has drained", async () => {
    const runtime = createDaemonRuntime();
    const served = Promise.withResolvers<void>();
    const events: string[] = [];
    runtime.own(() => {
      events.push("runs");
    }, "runs");
    runtime.own(() => {
      events.push("serve");
      return served.promise;
    }, "serve");
    const stopping = runtime.dispose();
    expect(events).toEqual(["serve"]);
    expect(runtime.dispose()).toBe(stopping);
    served.resolve();
    await stopping;
    expect(events).toEqual(["serve", "runs"]);
  });

  test("keeps every stop that failed and still stops the runs", async () => {
    const runtime = createDaemonRuntime();
    const serving = new Error("the listener did not close");
    const running = new Error("a program did not end");
    runtime.own(() => {
      throw serving;
    }, "serve");
    runtime.own(async () => {
      throw running;
    }, "runs");
    const outcome = await runtime.dispose().then(
      () => null,
      (error: unknown) => error,
    );
    expect((outcome as AggregateError).errors).toEqual([serving, running]);
  });

  test("a start overtaken by the stop is interrupted, and what it took is still stopped", async () => {
    const runtime = createDaemonRuntime();
    const acquired = Promise.withResolvers<void>();
    const events: string[] = [];
    const boot = runtime.boot(async () => {
      await acquired.promise;
      runtime.own(() => {
        events.push("late");
      }, "runs");
      runtime.checkpoint();
    });
    void boot.catch(() => undefined);
    const stopping = runtime.dispose();
    acquired.resolve();
    await expect(boot).rejects.toThrow("interrupted");
    await stopping;
    expect(events).toEqual(["late"]);
  });

  test("a scope closing closes its children's admission before its own stops run", async () => {
    const runtime = createDaemonRuntime();
    const parent = runtime.scope("runs");
    const child = parent.child(null).child(null);
    const seen: boolean[] = [];
    parent.own(() => {
      seen.push(child.accepting);
    });
    await parent.close();
    expect(seen).toEqual([false]);
    expect(() => child.child(null)).toThrow("closed");
    await runtime.dispose();
  });

  test("a scope's close is one promise for every caller, a stop that closes it again included", async () => {
    const runtime = createDaemonRuntime();
    const scope = runtime.scope("serve");
    const again: Promise<void>[] = [];
    scope.own(() => {
      again.push(scope.close());
    });
    const closing = scope.close();
    expect([again[0] === closing, scope.close() === closing]).toEqual([
      true,
      true,
    ]);
    await closing;
    await runtime.dispose();
  });

  test("a child that closed cleanly lets go of its parent, and one whose stop failed stays held for the stop", async () => {
    const runtime = createDaemonRuntime();
    const runs = runtime.scope("runs");
    const clean = runs.child(null);
    clean.own(() => {});
    await clean.close();
    const failed = runs.child(null);
    const why = new Error("the run's folder could not be closed");
    failed.own(() => {
      throw why;
    });
    await expect(failed.close()).rejects.toBe(why);
    expect(runs.activeChildren).toBe(1);
    await expect(runtime.dispose()).rejects.toThrow("did not stop cleanly");
  });
});

describe("a task a scope owns", () => {
  test("is stopped through its signal when the scope closes, and the close waits for it to end", async () => {
    const runtime = createDaemonRuntime();
    const scope = runtime.scope("runs");
    const events: string[] = [];
    ownTask(
      scope,
      "the pump",
      () => {},
      async (signal) => {
        await new Promise<void>((resolve) =>
          signal.addEventListener("abort", () => resolve(), { once: true }),
        );
        await Promise.resolve();
        events.push("ended");
      },
    );
    await scope.close();
    expect(events).toEqual(["ended"]);
    await runtime.dispose();
  });

  test("that fails on its own is reported by name, and one failing as it is stopped is not", async () => {
    const runtime = createDaemonRuntime();
    const scope = runtime.scope("runs");
    const reported: string[] = [];
    const report = (what: string, error: unknown) => {
      reported.push(`${what}: ${(error as Error).message}`);
    };
    const failed = Promise.withResolvers<void>();
    ownTask(scope, "the broken pump", report, async () => {
      failed.resolve();
      throw new Error("the stream broke");
    });
    ownTask(scope, "the stopped pump", report, async (signal) => {
      await new Promise<void>((_, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        }),
      );
    });
    await failed.promise;
    await runtime.dispose();
    expect(reported).toEqual(["the broken pump: the stream broke"]);
  });

  test("that ends on its own lets go of its scope", async () => {
    const runtime = createDaemonRuntime();
    const scope = runtime.scope("runs");
    const ended = Promise.withResolvers<void>();
    ownTask(
      scope,
      "the short task",
      () => {},
      async () => {
        ended.resolve();
      },
    );
    await ended.promise;
    while (scope.activeChildren > 0) await Promise.resolve();
    expect(scope.activeChildren).toBe(0);
    await runtime.dispose();
  });
});
