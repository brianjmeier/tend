import { expect, test } from "bun:test";

import {
  TendyId,
  type Answer,
  type WorkState,
} from "../../../../packages/protocol/src/index";
import { fixture, FIXTURE_NOW } from "../../../../packages/view/src/fake";
import type { Data } from "../../../../packages/view/src/index";
import { done } from "../../../../packages/tend/src/answers";
import { manualClock } from "../../../../packages/world/src/manual-clock";
import { idleOffers, LOOKS_AFTER_MS, offerWords } from "./index";

const MOSS = TendyId.spelled("t-moss");
const OTTER = TendyId.spelled("t-dusk-otter");
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const MAILED: Answer = done("mailed", MOSS);
const REFUSED: Answer = {
  kind: "refused",
  refusal: { kind: { kind: "gone" }, why: "it has ended" },
};

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
};

const bench = (answer: Answer = MAILED) => {
  const clock = manualClock(FIXTURE_NOW);
  const base = fixture();
  const alone: Data = {
    ...base,
    waiting: [],
    asks: [],
    tendies: base.tendies.filter(
      (one) => one.parent === null || one.id === MOSS || one.id === OTTER,
    ),
  };
  const machine = alone.tendies.find((one) => one.id === OTTER)!.machine;
  let data = alone;
  let goesOn = false;
  let kept: ReadonlyMap<TendyId, string> = new Map();
  const during: { current: () => Promise<void> } = {
    current: async () => {},
  };
  const sent: (readonly [TendyId, string, string])[] = [];
  const reports: string[] = [];
  const made = () =>
    idleOffers({
      machine,
      clock,
      data: () => data,
      goesOn: async () => goesOn,
      offered: () => kept,
      keep: async (next) => {
        kept = next;
      },
      send: async (to, words, key) => {
        sent.push([to, words, key]);
        await during.current();
        return answer;
      },
      own: (_what, work) => void work(),
      report: (what) => void reports.push(what),
    });
  let offers = made();
  return {
    sent,
    reports,
    alone,
    during,
    loses: () => {
      kept = new Map();
    },
    data: () => data,
    goesOnWith: (value: boolean) => {
      goesOn = value;
    },
    shows: (next: Data) => {
      data = next;
      offers.observed();
    },
    is: (state: WorkState, change: Partial<Data["tendies"][number]> = {}) => {
      data = {
        ...data,
        tendies: data.tendies.map((one) =>
          one.id === OTTER
            ? {
                ...one,
                state,
                activeAt: new Date(clock.now()).toISOString(),
                ...change,
              }
            : one,
        ),
      };
      offers.observed();
    },
    passes: async (ms: number) => {
      for (let left = ms; left > 0; left -= MINUTE_MS) {
        clock.advance(Math.min(left, MINUTE_MS));
        await settle();
      }
    },
    observed: () => offers.observed(),
    close: () => offers.close(),
    restarts: () => {
      offers.close();
      offers = made();
      offers.observed();
    },
  };
};

test("an hour after a Tendy comes to rest with nothing to wait for, the Tendy above it is offered to archive it, once", async () => {
  const b = bench();
  b.is({ kind: "idle" });
  await b.passes(HOUR_MS);
  expect(b.sent).toEqual([]);
  await b.passes(2 * MINUTE_MS);
  expect(b.sent.map(([to, words]) => [to, words])).toEqual([
    [MOSS, offerWords(["Willow"])],
  ]);
  b.observed();
  await b.passes(3 * HOUR_MS);
  expect(b.sent).toHaveLength(1);
});

test("a Tendy that works again and rests again is offered anew, under another key", async () => {
  const b = bench();
  b.is({ kind: "idle" });
  await b.passes(HOUR_MS + LOOKS_AFTER_MS);
  b.is({ kind: "working", verb: "working", silentFor: null });
  await b.passes(5 * MINUTE_MS);
  b.is({ kind: "idle" });
  await b.passes(HOUR_MS + LOOKS_AFTER_MS);
  expect(b.sent).toHaveLength(2);
  expect(new Set(b.sent.map(([, , key]) => key)).size).toBe(2);
});

test("a restart does not offer the same rest again", async () => {
  const b = bench();
  b.is({ kind: "idle" });
  await b.passes(HOUR_MS + LOOKS_AFTER_MS);
  b.restarts();
  await b.passes(2 * HOUR_MS);
  expect(b.sent).toHaveLength(1);
});

test("where Tend stops before it keeps that it offered, the same offer goes under the same key and words, so its receipt keeps it from being told twice", async () => {
  const b = bench();
  b.is({ kind: "idle" });
  await b.passes(HOUR_MS + LOOKS_AFTER_MS);
  b.loses();
  b.restarts();
  await b.passes(HOUR_MS + 2 * LOOKS_AFTER_MS);
  expect(b.sent).toHaveLength(2);
  expect(b.sent[1]).toEqual(b.sent[0]!);
});

test("a Tendy that waits for something, works, or is on another machine is offered to no one", async () => {
  const b = bench();
  b.is({ kind: "waits", forStep: "Fern" });
  await b.passes(2 * HOUR_MS);
  b.is({ kind: "working", verb: "working", silentFor: null });
  await b.passes(2 * HOUR_MS);
  b.is({ kind: "idle" }, { machine: "elsewhere" });
  await b.passes(2 * HOUR_MS);
  expect(b.sent).toEqual([]);
});

test("a Tendy whose turn may still go on is not offered until it may not", async () => {
  const b = bench();
  b.goesOnWith(true);
  b.is({ kind: "idle" });
  await b.passes(2 * HOUR_MS);
  expect(b.sent).toEqual([]);
  b.goesOnWith(false);
  b.observed();
  await b.passes(LOOKS_AFTER_MS);
  expect(b.sent).toHaveLength(1);
});

test("an offer that is refused is reported and not sent again for the same rest", async () => {
  const b = bench(REFUSED);
  b.is({ kind: "idle" });
  await b.passes(HOUR_MS + LOOKS_AFTER_MS);
  b.observed();
  await b.passes(HOUR_MS);
  expect([b.sent.length, b.reports.length]).toEqual([1, 1]);
});

test("nothing is offered once Tend closes", async () => {
  const b = bench();
  b.is({ kind: "idle" });
  b.close();
  await b.passes(2 * HOUR_MS);
  expect(b.sent).toEqual([]);
});

const FERN = TendyId.spelled("t-fern");
const at = (id: string): TendyId => TendyId.spelled(id);

const under = (
  data: Data,
  children: readonly (readonly [TendyId, string, TendyId])[],
  quietFor: number,
): Data => {
  const one = data.tendies.find((each) => each.id === OTTER)!;
  const moss = data.tendies.find((each) => each.id === MOSS)!;
  return {
    ...data,
    tendies: [
      ...data.tendies.filter((each) => each.id !== OTTER),
      { ...moss, id: FERN, name: "Fern" },
      ...children.map(([id, name, parent], index) => ({
        ...one,
        id,
        name,
        parent,
        state: { kind: "idle" as const },
        activeAt: new Date(FIXTURE_NOW - quietFor + index).toISOString(),
      })),
    ],
  };
};

test("several Tendies idle in one garden are offered in one mail, so their parent wakes once, and none is offered again", async () => {
  const b = bench();
  b.shows(
    under(
      b.alone,
      [
        [at("t-a"), "Ash", MOSS],
        [at("t-b"), "Birch", MOSS],
        [at("t-c"), "Cedar", FERN],
      ],
      5 * HOUR_MS,
    ),
  );
  await b.passes(2 * HOUR_MS);
  expect(b.sent.map(([to, words]) => [to, words])).toEqual([
    [MOSS, offerWords(["Ash", "Birch"])],
    [FERN, offerWords(["Cedar"])],
  ]);
});

test("one that is archived or works again while another parent is being told is not offered", async () => {
  const b = bench();
  b.shows(
    under(
      b.alone,
      [
        [at("t-a"), "Ash", MOSS],
        [at("t-c"), "Cedar", FERN],
      ],
      5 * HOUR_MS,
    ),
  );
  b.during.current = async () => {
    b.shows({
      ...b.data(),
      tendies: b.data().tendies.filter((one) => one.id !== at("t-c")),
    });
  };
  await b.passes(2 * HOUR_MS);
  expect(b.sent.map(([to]) => to)).toEqual([MOSS]);
});

test("two groups with the same newest rest and the same size go under different keys, so neither takes the other's receipt", async () => {
  const keyOf = async (
    first: readonly [TendyId, string, TendyId],
  ): Promise<string> => {
    const b = bench();
    b.shows(under(b.alone, [first, [at("t-n"), "Nettle", MOSS]], 5 * HOUR_MS));
    await b.passes(HOUR_MS + 2 * LOOKS_AFTER_MS);
    return b.sent[0]![2];
  };
  expect(await keyOf([at("t-a"), "Ash", MOSS])).not.toBe(
    await keyOf([at("t-b"), "Birch", MOSS]),
  );
});

test("the hour counts from when a Tendy came to wait for nothing: one brought back, or whose wait ended without a new turn, gets a whole hour", async () => {
  const b = bench();
  const long = new Date(FIXTURE_NOW - 24 * HOUR_MS).toISOString();
  b.is({ kind: "idle" }, { activeAt: long });
  await b.passes(30 * MINUTE_MS);
  b.is({ kind: "waits", forStep: "Fern" }, { activeAt: long });
  await b.passes(5 * MINUTE_MS);
  b.is({ kind: "idle" }, { activeAt: long });
  await b.passes(59 * MINUTE_MS);
  expect(b.sent).toEqual([]);
  await b.passes(3 * MINUTE_MS);
  expect(b.sent).toHaveLength(1);
});

test("a parent that could not be told at all is reported, the others still hear, and it is tried again", async () => {
  const b = bench();
  b.shows(
    under(
      b.alone,
      [
        [at("t-a"), "Ash", MOSS],
        [at("t-c"), "Cedar", FERN],
      ],
      5 * HOUR_MS,
    ),
  );
  let throws = true;
  b.during.current = async () => {
    if (!throws) return;
    throws = false;
    throw new Error("the disk is full");
  };
  await b.passes(HOUR_MS + 2 * LOOKS_AFTER_MS);
  expect([b.sent.map(([to]) => to), b.reports.length]).toEqual([
    [MOSS, FERN],
    1,
  ]);
  await b.passes(2 * HOUR_MS);
  expect(b.sent.map(([to]) => to)).toEqual([MOSS, FERN, MOSS]);
});

test("a parent that can never be told is tried once an hour, however often the gardens change", async () => {
  const b = bench();
  b.during.current = async () => {
    throw new Error("the disk is full");
  };
  b.is({ kind: "idle" });
  for (let minutes = 0; minutes < 4 * 60; minutes += 1) {
    b.observed();
    await b.passes(MINUTE_MS);
  }
  expect(b.sent.length).toBeGreaterThan(1);
  expect(b.sent.length).toBeLessThanOrEqual(4);
});
