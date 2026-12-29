import { describe, expect, test } from "bun:test";
import { ProgramName, TendyId } from "../../../../packages/protocol/src/index";
import { fakeTurnEvents } from "../../../../packages/programs/src/fake";
import type { Route } from "../../../../packages/programs/src/index";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { releaseMinutes, releasing } from "./release";

const TENDY = TendyId.spelled("t-builder");
const ON: Route = {
  program: ProgramName.spelled("stand-in"),
  credential: { kind: "own" },
  model: null,
  effort: null,
};
const MINUTE_MS = 60_000;

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 10; turn += 1)
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
};

const bench = (minutes: () => number | null) => {
  const machine = { pressure: false, exited: new Set<TendyId>() };
  const fake = fakeWorld(FAKE_START);
  const turns = fakeTurnEvents();
  const released: TendyId[] = [];
  const life = new AbortController();
  const kept = releasing({
    world: fake.world,
    turns,
    minutesOf: minutes,
    underMemoryPressure: () => machine.pressure,
    live: (tendy) => !machine.exited.has(tendy),
    release: async (tendy) => void released.push(tendy),
    report: (what, error) => {
      throw new Error(`${what}: ${String(error)}`);
    },
  });
  const following = kept.follow(life.signal);
  return {
    fake,
    turns,
    released,
    machine,
    forget: kept.forget,
    rest: (tendy: TendyId) =>
      turns.send(tendy, {
        kind: "ended",
        of: "work",
        how: "itself",
        on: ON,
        begun: { kind: "person" },
        after: "nothing",
        mail: [],
        goesOn: false,
      }),
    stop: async () => {
      life.abort();
      await following;
    },
  };
};

describe("idle Tendies are released", () => {
  for (const timer of [null, 15])
    test(`memory pressure releases rested programs once at five minutes with ${timer === null ? "no timer" : "a longer timer"}`, async () => {
      const other = TendyId.spelled("t-reader");
      const b = bench(() => timer);
      b.machine.pressure = true;
      b.rest(TENDY);
      b.rest(other);
      await settle();
      b.fake.clock.advance(5 * MINUTE_MS - 1);
      expect(b.released).toEqual([]);
      b.fake.clock.advance(1);
      expect(b.released).toEqual([TENDY, other]);
      b.fake.clock.advance(15 * MINUTE_MS);
      expect(b.released).toEqual([TENDY, other]);
      await b.stop();
    });

  test("an earlier timer still releases before the pressure check", async () => {
    const b = bench(() => 2);
    b.machine.pressure = true;
    b.rest(TENDY);
    await settle();
    b.fake.clock.advance(2 * MINUTE_MS);
    expect(b.released).toEqual([TENDY]);
    expect(b.fake.clock.pending()).toEqual([]);
    await b.stop();
  });

  test("a program set to never stays until pressure appears, without another turn", async () => {
    const b = bench(() => null);
    b.rest(TENDY);
    await settle();
    b.fake.clock.advance(60 * MINUTE_MS);
    expect(b.released).toEqual([]);
    b.machine.pressure = true;
    b.fake.clock.advance(MINUTE_MS);
    expect(b.released).toEqual([TENDY]);
    expect(b.fake.clock.pending()).toEqual([]);
    await b.stop();
  });

  test("rested programs share one pressure check and it ends when the last program exits", async () => {
    const b = bench(() => null);
    const other = TendyId.spelled("t-reader");
    b.rest(TENDY);
    b.rest(other);
    await settle();
    b.fake.clock.advance(5 * MINUTE_MS);
    expect(b.fake.clock.pending()).toHaveLength(1);
    b.machine.exited.add(TENDY);
    b.machine.exited.add(other);
    b.machine.pressure = true;
    b.fake.clock.advance(MINUTE_MS);
    expect(b.released).toEqual([]);
    expect(b.fake.clock.pending()).toEqual([]);
    await b.stop();
  });

  test("work, background work, stop and forget cancel release even under pressure", async () => {
    const b = bench(() => 15);
    const background = TendyId.spelled("t-background");
    const stopped = TendyId.spelled("t-stopped");
    const forgotten = TendyId.spelled("t-forgotten");
    b.machine.pressure = true;
    for (const tendy of [TENDY, background, stopped, forgotten]) b.rest(tendy);
    await settle();
    b.fake.clock.advance(4 * MINUTE_MS);
    b.turns.send(TENDY, { kind: "working" });
    b.turns.send(background, { kind: "background", work: "running" });
    b.turns.send(stopped, { kind: "stopped", by: { kind: "person" } });
    b.forget(forgotten);
    await settle();
    b.fake.clock.advance(15 * MINUTE_MS);
    expect(b.released).toEqual([]);
    expect(b.fake.clock.pending()).toEqual([]);
    await b.stop();
  });

  test("stopping the follower cancels both kinds of release", async () => {
    const b = bench(() => 15);
    b.machine.pressure = true;
    b.rest(TENDY);
    await settle();
    await b.stop();
    expect(b.fake.clock.pending()).toEqual([]);
    b.fake.clock.advance(15 * MINUTE_MS);
    expect(b.released).toEqual([]);
  });

  test("a Tendy whose turn ended is released once it has rested the chosen minutes on the clock, and not a moment before", async () => {
    const b = bench(() => 15);
    b.rest(TENDY);
    await settle();
    b.fake.clock.advance(15 * MINUTE_MS - 1);
    await settle();
    const early = [...b.released];
    b.fake.clock.advance(1);
    await settle();
    expect([early, b.released]).toEqual([[], [TENDY]]);
    await b.stop();
  });

  test("words, a new turn or a question in between start the rest over", async () => {
    const b = bench(() => 5);
    b.rest(TENDY);
    await settle();
    b.fake.clock.advance(4 * MINUTE_MS);
    b.turns.send(TENDY, {
      kind: "started",
      of: "work",
      begun: { kind: "tend" },
    });
    await settle();
    b.fake.clock.advance(10 * MINUTE_MS);
    await settle();
    const busy = [...b.released];
    b.rest(TENDY);
    await settle();
    b.fake.clock.advance(5 * MINUTE_MS);
    await settle();
    expect([busy, b.released]).toEqual([[], [TENDY]]);
    await b.stop();
  });

  test("a program reporting compaction without a turn is not idle", async () => {
    const b = bench(() => null);
    b.machine.pressure = true;
    b.rest(TENDY);
    b.turns.send(TENDY, { kind: "compacting" });
    await settle();
    b.fake.clock.advance(6 * MINUTE_MS);
    expect(b.released).toEqual([]);
    await b.stop();
  });

  test("neither pressure nor a timer releases during compaction, and the original rest still counts afterward", async () => {
    const b = bench(() => 5);
    b.machine.pressure = true;
    b.rest(TENDY);
    await settle();
    b.fake.clock.advance(4 * MINUTE_MS);
    b.turns.send(TENDY, {
      kind: "started",
      of: "compaction",
      begun: { kind: "program" },
    });
    await settle();
    b.fake.clock.advance(2 * MINUTE_MS);
    expect(b.released).toEqual([]);
    b.turns.send(TENDY, {
      kind: "ended",
      of: "compaction",
      how: "itself",
      on: ON,
      begun: { kind: "program" },
      after: "nothing",
      mail: [],
      goesOn: false,
    });
    await settle();
    b.fake.clock.advance(MINUTE_MS);
    expect(b.released).toEqual([TENDY]);
    await b.stop();
  });

  test("a compaction Tend starts while the Tendy rests neither starts the rest over nor counts as its end", async () => {
    const b = bench(() => 60);
    b.rest(TENDY);
    await settle();
    b.fake.clock.advance(58 * MINUTE_MS);
    b.turns.send(TENDY, {
      kind: "started",
      of: "compaction",
      begun: { kind: "program" },
    });
    b.turns.send(TENDY, { kind: "compacting" });
    await settle();
    b.fake.clock.advance(MINUTE_MS);
    b.turns.send(TENDY, {
      kind: "ended",
      of: "compaction",
      how: "itself",
      on: ON,
      begun: { kind: "program" },
      after: "nothing",
      mail: [],
      goesOn: false,
    });
    await settle();
    b.fake.clock.advance(MINUTE_MS);
    await settle();
    expect(b.released).toEqual([TENDY]);
    await b.stop();
  });

  test("never releases when the setting is never, nor when it was changed to never after the turn ended", async () => {
    let minutes: number | null = 5;
    const b = bench(() => minutes);
    b.rest(TENDY);
    await settle();
    minutes = null;
    b.fake.clock.advance(60 * MINUTE_MS);
    await settle();
    expect(b.released).toEqual([]);
    await b.stop();
  });

  test("a turn that ends while background work runs is not released; the work ending with no turn open starts the rest, and work starting again stops it", async () => {
    const b = bench(() => 5);
    b.turns.send(TENDY, {
      kind: "ended",
      of: "work",
      how: "itself",
      on: ON,
      begun: { kind: "person" },
      after: "background",
      mail: [],
      goesOn: false,
    });
    await settle();
    b.fake.clock.advance(10 * MINUTE_MS);
    await settle();
    const running = [...b.released];
    b.turns.send(TENDY, { kind: "background", work: "none" });
    await settle();
    b.fake.clock.advance(4 * MINUTE_MS);
    b.turns.send(TENDY, { kind: "background", work: "running" });
    await settle();
    b.fake.clock.advance(10 * MINUTE_MS);
    await settle();
    const restarted = [...b.released];
    b.turns.send(TENDY, { kind: "background", work: "none" });
    await settle();
    b.fake.clock.advance(5 * MINUTE_MS);
    await settle();
    expect([running, restarted, b.released]).toEqual([[], [], [TENDY]]);
    await b.stop();
  });

  test("background work ending while a turn is open starts no rest", async () => {
    const b = bench(() => 5);
    b.turns.send(TENDY, {
      kind: "started",
      of: "work",
      begun: { kind: "tend" },
    });
    b.turns.send(TENDY, { kind: "background", work: "none" });
    await settle();
    b.fake.clock.advance(10 * MINUTE_MS);
    await settle();
    expect(b.released).toEqual([]);
    await b.stop();
  });

  test("the setting reads its minutes, and never is no release", () => {
    expect(
      ["never", "5", "15", "30", "60", "45", 5].map((value) =>
        releaseMinutes(value),
      ),
    ).toEqual([null, 5, 15, 30, 60, null, null]);
  });
});
