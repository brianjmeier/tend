import { describe, expect, test } from "bun:test";

import {
  FAKE_START,
  manualClock,
  type ManualClock,
} from "../../../../packages/world/src/fake";
import { createDaemonRuntime, type DaemonRuntime } from "./daemon-runtime";
import { daemonStop, STOP_GRACE_MS } from "./stop";

const stopOver = (runtime: DaemonRuntime, clock: ManualClock) => {
  const reported: string[] = [];
  const exits: number[] = [];
  const logged: string[] = [];
  const stop = daemonStop({
    timers: clock,
    log: (entry) => {
      logged.push(entry.words);
    },
    drain: runtime.dispose,
    unsettled: runtime.unsettled,
    report: (what, error) => {
      reported.push(`${what}: ${(error as Error).message}`);
    },
    exit: (code) => {
      exits.push(code);
    },
  });
  return { stop, reported, exits, logged };
};

const never = (): Promise<never> => new Promise<never>(() => {});

const signalled = (signal: AbortSignal): Promise<never> =>
  new Promise<never>((_, reject) =>
    signal.addEventListener("abort", () => reject(signal.reason), {
      once: true,
    }),
  );

describe("the daemon's stop", () => {
  test("a stop whose owners end in time exits 0 and reports nothing", async () => {
    const runtime = createDaemonRuntime();
    const clock = manualClock(FAKE_START);
    const events: string[] = [];
    runtime.own(() => {
      events.push("serving");
    }, "serve");
    runtime.own(() => {
      events.push("the runs");
    }, "runs");
    const { stop, reported, exits } = stopOver(runtime, clock);
    await stop("asked");
    expect([events, reported, exits]).toEqual([
      ["serving", "the runs"],
      [],
      [0],
    ]);
  });

  test("a stop told by a signal writes which signal told it, and exits 0 like any asked stop", async () => {
    const terminated = stopOver(createDaemonRuntime(), manualClock(FAKE_START));
    await terminated.stop("SIGTERM");
    const interrupted = stopOver(
      createDaemonRuntime(),
      manualClock(FAKE_START),
    );
    await interrupted.stop("SIGINT");
    const asked = stopOver(createDaemonRuntime(), manualClock(FAKE_START));
    await asked.stop("asked");
    expect([
      terminated.logged,
      terminated.exits,
      interrupted.logged,
      interrupted.exits,
      asked.logged,
    ]).toEqual([
      ["the daemon was told to stop by SIGTERM"],
      [0],
      ["the daemon was told to stop by SIGINT"],
      [0],
      [],
    ]);
  });

  test("a stop asked during the start, whose step takes the stop's signal, exits 0 in time", async () => {
    const runtime = createDaemonRuntime();
    const clock = manualClock(FAKE_START);
    const loading = new AbortController();
    const started = runtime.boot(async () => {
      runtime.own(() => loading.abort(), "serve");
      await signalled(loading.signal);
    });
    void started.catch(() => undefined);
    const { stop, reported, exits } = stopOver(runtime, clock);
    await stop("asked");
    expect([reported, exits]).toEqual([[], [0]]);
  });

  test("a stop whose owners have not ended by the grace names what had not stopped and exits 1", async () => {
    const runtime = createDaemonRuntime();
    const clock = manualClock(FAKE_START);
    runtime.own(() => never(), "serve");
    runtime.own(() => {}, "programs");
    const { stop, reported, exits } = stopOver(runtime, clock);
    const stopping = stop("asked");
    clock.advance(STOP_GRACE_MS - 1);
    await Promise.resolve();
    const beforeTheGrace = [...exits];
    clock.advance(1);
    await stopping;
    expect(beforeTheGrace).toEqual([]);
    expect([reported, exits]).toEqual([
      [
        `the daemon did not stop within 5 s: serving, the programs it started, its background work and its last writes had not stopped`,
      ],
      [1],
    ]);
  });

  test("is asked once: a second signal during the stop is the same stop and changes nothing", async () => {
    const runtime = createDaemonRuntime();
    const clock = manualClock(FAKE_START);
    const released = Promise.withResolvers<void>();
    let stops = 0;
    runtime.own(() => {
      stops += 1;
      return released.promise;
    }, "serve");
    const { stop, exits } = stopOver(runtime, clock);
    const first = stop("asked");
    const second = stop("failed");
    released.resolve();
    await first;
    expect([second === first, stops, exits]).toEqual([true, 1, [0]]);
  });

  test("a stop that a failure asked for, or whose owners failed to stop, exits 1 and reports why", async () => {
    const failing = createDaemonRuntime();
    failing.own(() => {
      throw new Error("the listener did not close");
    }, "serve");
    const failed = stopOver(failing, manualClock(FAKE_START));
    await failed.stop("asked");
    const asked = stopOver(createDaemonRuntime(), manualClock(FAKE_START));
    await asked.stop("failed");
    expect([
      failed.reported,
      failed.exits,
      asked.reported,
      asked.exits,
    ]).toEqual([
      ["the daemon did not stop cleanly: the listener did not close"],
      [1],
      [],
      [1],
    ]);
  });

  test("tells the programs the daemon started to end before serving has drained", async () => {
    const runtime = createDaemonRuntime();
    const clock = manualClock(FAKE_START);
    const events: string[] = [];
    const served = Promise.withResolvers<void>();
    runtime.own(() => {
      events.push("serving asked");
      return served.promise;
    }, "serve");
    runtime.own(() => {
      events.push("programs told");
    }, "programs");
    runtime.own(() => {
      events.push("the runs");
    }, "runs");
    const { stop, exits } = stopOver(runtime, clock);
    const stopping = stop("asked");
    const whileServing = [...events];
    served.resolve();
    await stopping;
    expect(whileServing).toEqual(["programs told", "serving asked"]);
    expect([events, exits]).toEqual([
      ["programs told", "serving asked", "the runs"],
      [0],
    ]);
  });

  test("a start step that never settles holds the stop no longer than the grace, and what the start had taken is let go at once", async () => {
    const runtime = createDaemonRuntime();
    const clock = manualClock(FAKE_START);
    const held: string[] = ["the state document's lock"];
    const started = runtime.boot(async () => {
      runtime.own(() => {
        held.splice(0);
      }, "serve");
      await never();
    });
    void started.catch(() => undefined);
    const { stop, reported, exits } = stopOver(runtime, clock);
    const stopping = stop("asked");
    await Promise.resolve();
    const letGo = [...held];
    clock.advance(STOP_GRACE_MS);
    await stopping;
    expect(letGo).toEqual([]);
    expect([reported, exits]).toEqual([
      [
        "the daemon did not stop within 5 s: the start, serving, the programs it started, its background work and its last writes had not stopped",
      ],
      [1],
    ]);
  });
});
