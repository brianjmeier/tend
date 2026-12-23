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
  const fake = fakeWorld(FAKE_START);
  const turns = fakeTurnEvents();
  const released: TendyId[] = [];
  const life = new AbortController();
  const kept = releasing({
    world: fake.world,
    turns,
    minutesOf: minutes,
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
    stop: async () => {
      life.abort();
      await following;
    },
  };
};

describe("idle Tendies are released", () => {
  test("a Tendy whose turn ended is released once it has rested the chosen minutes on the clock, and not a moment before", async () => {
    const b = bench(() => 15);
    b.turns.send(TENDY, {
      kind: "ended",
      of: "work",
      how: "itself",
      on: ON,
      begun: { kind: "person" },
      after: "nothing",
      mail: [],
      goesOn: false,
    });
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
    b.turns.send(TENDY, {
      kind: "ended",
      of: "work",
      how: "itself",
      on: ON,
      begun: { kind: "person" },
      after: "nothing",
      mail: [],
      goesOn: false,
    });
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
    b.turns.send(TENDY, {
      kind: "ended",
      of: "work",
      how: "itself",
      on: ON,
      begun: { kind: "person" },
      after: "nothing",
      mail: [],
      goesOn: false,
    });
    await settle();
    b.fake.clock.advance(5 * MINUTE_MS);
    await settle();
    expect([busy, b.released]).toEqual([[], [TENDY]]);
    await b.stop();
  });

  test("a compaction Tend starts while the Tendy rests neither starts the rest over nor counts as its end", async () => {
    const b = bench(() => 60);
    b.turns.send(TENDY, {
      kind: "ended",
      of: "work",
      how: "itself",
      on: ON,
      begun: { kind: "person" },
      after: "nothing",
      mail: [],
      goesOn: false,
    });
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
    b.turns.send(TENDY, {
      kind: "ended",
      of: "work",
      how: "itself",
      on: ON,
      begun: { kind: "person" },
      after: "nothing",
      mail: [],
      goesOn: false,
    });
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
