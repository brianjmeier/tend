import { describe, expect, test } from "bun:test";

import type { Json } from "tend";

import {
  ADA,
  answering,
  doneOf,
  HOUR,
  incidentOf,
  KETTLE,
  looks,
  type Made,
  onShift,
  becomes,
  paged,
  pageOf,
  scheduleOf,
  setUp,
  withSafetyOff,
  WORKING,
} from "./fixtures";
import oncall, { LOOK_MS } from "./index";
import { AGENTS_AT_ONCE, AGENTS_UNFINISHED } from "./responding";

const ids = (count: number, from = 1): readonly string[] =>
  Array.from({ length: count }, (_, at) => String(from + at));

const started = (made: Made) =>
  answering(made.g).map((one) => one.once!.replace("oncall ", ""));

const card = (made: Made) =>
  made.g.record().asks.filter((one) => one.key === "oncall waiting");

const whatOf = (made: Made) =>
  card(made).map((one) => (one.wants.kind === "look" ? one.wants.what : null));

const agentOf = (made: Made, incident: string) =>
  answering(made.g).find((one) => one.once === `oncall ${incident}`)!.tendy;

const IDLE = { kind: "idle" } as const;

const MINUTE_OF_LOOKS = 60_000 / LOOK_MS;

const finishes = async (made: Made, incident: string): Promise<void> => {
  becomes(made.g, agentOf(made, incident), IDLE, "nothing");
  await looks(made.g, MINUTE_OF_LOOKS + 1);
};

const open = (
  made: Made,
  began: (id: string) => number,
  all: readonly string[],
) => {
  made.stack.now.incidents = (team) =>
    pageOf(
      all.map((id) => incidentOf(id, team, began(id))),
      null,
    );
};

describe("a burst of incidents", () => {
  test("starts five Agents, and one card names the others with their number", async () => {
    const made = setUp();
    onShift(made);
    paged(made, ...ids(50));
    await looks(made.g, 3);
    expect(started(made)).toEqual([...ids(AGENTS_AT_ONCE)]);
    expect(whatOf(made)).toEqual(["45 incidents wait for an Agent"]);
    const { context } = card(made)[0]!;
    expect(context).toContain("- Incident of Kettle (6)\n");
    expect(context).toContain("- Incident of Kettle (25)\n- and 25 more");
  });

  test("flaps with new ids start no more, and the same card counts them", async () => {
    const made = setUp();
    onShift(made);
    paged(made, ...ids(5));
    await looks(made.g, 1);
    expect(card(made)).toEqual([]);
    paged(made, ...ids(5, 6));
    await looks(made.g, 1);
    expect([started(made).length, whatOf(made)]).toEqual([
      5,
      ["5 incidents wait for an Agent"],
    ]);
    paged(made, ...ids(6, 6));
    await looks(made.g, 1);
    expect(whatOf(made)).toEqual(["6 incidents wait for an Agent"]);
  });

  test("the oldest that waits gets an Agent once another stops, also when it began over an hour ago; one no longer open gets none, and the card goes with the last", async () => {
    const made = setUp();
    onShift(made);
    const at = made.g.clock.now();
    const began = (id: string): number => at + (8 - Number(id)) * 1000;
    open(made, began, ids(8));
    await looks(made.g, 2);
    expect(started(made)).toEqual(["8", "7", "6", "5", "4"]);
    made.g.clock.advance(2 * HOUR);
    onShift(made);
    open(made, began, ["1", "2"]);
    await looks(made.g, 1);
    expect(whatOf(made)).toEqual(["2 incidents wait for an Agent"]);
    await finishes(made, "8");
    expect(started(made).slice(5)).toEqual(["2"]);
    await finishes(made, "7");
    expect(started(made).slice(5)).toEqual(["2", "1"]);
    expect(await made.home.withdraw(card(made)[0]!.id, "")).toMatchObject({
      refusal: {
        why: expect.stringContaining("already answered or withdrawn"),
      },
    });
  });

  test("Agents that a limit holds give their places to others after a minute, until ten have work left", async () => {
    const made = setUp();
    onShift(made);
    paged(made, ...ids(30));
    await looks(made.g, 1);
    for (let round = 0; round < 6; round += 1) {
      for (const one of started(made))
        becomes(made.g, agentOf(made, one), {
          kind: "held",
          until: { kind: "signIn", account: "work" },
        });
      await looks(made.g, MINUTE_OF_LOOKS + 1);
    }
    expect(started(made)).toEqual([...ids(AGENTS_UNFINISHED)]);
    expect(whatOf(made)).toEqual(["20 incidents wait for an Agent"]);
  });

  test.each([
    [
      "a resource limit",
      { kind: "held", until: { kind: "signIn", account: "work" } },
    ],
    ["an inherited wait", { kind: "waits", forStep: "Home to go on" }],
  ] as const)(
    "Agents held by %s can resume above five; the ten unfinished still leave later incidents waiting",
    async (_why, state) => {
      const made = setUp();
      onShift(made);
      paged(made, ...ids(12));
      await looks(made.g, 1);
      for (const id of started(made)) becomes(made.g, agentOf(made, id), state);
      await looks(made.g, MINUTE_OF_LOOKS + 1);
      expect(started(made)).toEqual([...ids(AGENTS_UNFINISHED)]);
      for (const id of started(made))
        becomes(made.g, agentOf(made, id), WORKING);
      await looks(made.g, 1);
      expect(
        made.g.roster
          .roster()
          .entries.filter(
            (one) =>
              answering(made.g).some((start) => start.tendy === one.id) &&
              one.state.kind === "working",
          ),
      ).toHaveLength(10);
      expect(started(made)).toHaveLength(10);
      expect(whatOf(made)).toEqual(["2 incidents wait for an Agent"]);
    },
  );

  test("an incident that began over an hour ago and never waited still gets none while others wait", async () => {
    const made = setUp();
    onShift(made);
    const at = made.g.clock.now();
    open(made, () => at, ids(6));
    await looks(made.g, 1);
    made.g.clock.advance(HOUR + 60_000);
    onShift(made);
    open(made, (id) => (id === "90" ? at + 1000 : at), ["90", "6"]);
    await looks(made.g, 1);
    expect(whatOf(made)).toEqual(["1 incident waits for an Agent"]);
  });

  test("reads past the first 50, and says how many it left out past 200", async () => {
    const made = setUp();
    onShift(made);
    const at = made.g.clock.now();
    const total = 230;
    const pages: number[] = [];
    made.stack.now.incidents = (team, page) => {
      pages.push(page);
      return pageOf(
        ids(50, (page - 1) * 50 + 1).map((id) =>
          incidentOf(id, team, at - Number(id)),
        ),
        "https://incidents.betterstack.com/next",
        total,
      );
    };
    await looks(made.g, 1);
    expect(pages).toEqual([1, 2, 3, 4]);
    expect(started(made)).toEqual(["200", "199", "198", "197", "196"]);
    expect(whatOf(made)).toEqual(["225 incidents wait for an Agent"]);
    expect(card(made)[0]!.context).toContain("Better Stack lists 30 more");
  });

  test("a page that holds one older than an hour is the last it reads", async () => {
    const made = setUp();
    onShift(made);
    const at = made.g.clock.now();
    const pages: number[] = [];
    made.stack.now.incidents = (team, page) => {
      pages.push(page);
      return pageOf(
        [incidentOf("1", team, at), incidentOf("2", team, at - 2 * HOUR)],
        "https://incidents.betterstack.com/next",
        90,
      );
    };
    await looks(made.g, 1);
    expect([pages, started(made), card(made)]).toEqual([[1], ["1"], []]);
  });
});

test("Safety turned off leaves the Agents that look at work, and says nothing", async () => {
  const made = setUp();
  onShift(made);
  paged(made, "41");
  const watch = oncall.listens[0]!;
  await watch.then(made.home, await watch.when(made.home));
  becomes(made.g, agentOf(made, "41"), WORKING);
  const off = withSafetyOff(made);
  expect(await watch.when(off)).toBeNull();
  paged(made, "41", "42");
  await watch.then(off, await watch.when(off));
  expect(started(made)).toEqual(["41", "42"]);
  expect([made.g.record().ends, made.g.record().asks]).toEqual([[], []]);
});

describe("a holiday", () => {
  const during = async (holidayUntil: (at: number) => number | null) => {
    const made = setUp();
    const at = made.g.clock.now();
    made.stack.now.schedules = () =>
      pageOf(
        [
          scheduleOf("Kettle", KETTLE, [
            {
              from: at + HOUR,
              to: at + 5 * HOUR,
              who: ADA,
              holidayUntil: holidayUntil(at),
            },
          ]),
        ],
        null,
      );
    const check = doneOf(await made.home.call("oncall.check", {}));
    return {
      at,
      said: check["betterStack"] as { readonly [field: string]: Json },
    };
  };

  const stamp = (at: number): string => new Date(at).toISOString();

  test("that ends within a shift leaves the rest of it, and the check names it", async () => {
    const { at, said } = await during((now) => now + 2 * HOUR);
    expect(said).toMatchObject({
      holiday: { until: stamp(at + 2 * HOUR) },
      nextShift: {
        startsAt: stamp(at + 2 * HOUR),
        endsAt: stamp(at + 5 * HOUR),
      },
    });
  });

  test("that ends before a shift leaves all of it", async () => {
    const { at, said } = await during((now) => now + HOUR / 2);
    expect(said["nextShift"]).toMatchObject({ startsAt: stamp(at + HOUR) });
  });

  test("that is over is not named", async () => {
    const { said } = await during((now) => now - HOUR);
    expect(said).toMatchObject({ holiday: null });
  });

  test("that ends after a shift, or has no end, leaves none of it, and is named", async () => {
    const past = await during((now) => now + 6 * HOUR);
    const endless = await during(() => null);
    expect([past.said, endless.said]).toMatchObject([
      { holiday: { until: stamp(past.at + 6 * HOUR) }, nextShift: null },
      { holiday: { until: null }, nextShift: null },
    ]);
  });
});
