import { describe, expect, test } from "bun:test";

import type {
  Fact,
  LimitShown,
  UsageReading,
} from "../../../../packages/protocol/src/index";
import type { RingLayer } from "../kit/usage-ring";
import {
  CONTEXT_NEAR,
  NO_PRINT_LINE,
  printLineOf,
  subscriptionWindows,
  USAGE_NEAR,
  type Teller,
} from "./print-line";

const NOW = Date.parse("2026-11-19T10:00:00.000Z");
const CLOCK = { timeZone: "UTC", locale: "en-GB" };
const SEAT: Teller = {
  program: "Claude Code",
  account: "team-seat",
  windows: ["weekly", "five-hour"],
};
const KEYED: Teller = { program: "Pi", account: "key tag work", windows: [] };

const context = (
  percent: number,
  used: number | null,
  size: number | null,
): Fact => ({
  id: "context",
  label: "context",
  value: `${percent}%`,
  gauge: { used, size, percent },
});

const PI_FACTS: readonly Fact[] = [
  context(4, 41_200, 1_000_000),
  { id: "cost", label: "cost", value: "$0.12", gauge: null },
  { id: "cache", label: "cache", value: "40%", gauge: null },
  { id: "outputRate", label: "Pace", value: "48 tok/s", gauge: null },
  { id: "lsp", label: "lsp", value: "2 servers", gauge: null },
];

const weekly = (utilization: number): UsageReading => ({
  window: "seven_day",
  utilization,
  resets: "2026-11-22T09:00:00.000Z",
});

const spent = (then: LimitShown["then"]): LimitShown => ({
  kind: "spent",
  account: "team-seat",
  limit: "five_hour",
  frees: "2026-11-19T16:30:00.000Z",
  reason: null,
  then,
});

const ringsOf = (
  facts: readonly Fact[],
  readings: readonly UsageReading[],
  limit: LimitShown | null,
  who: Teller,
) => printLineOf(facts, readings, limit, who, NOW, CLOCK).rings;

describe("the print line under the box", () => {
  test("cost and pace print as their values, other chips as '<label> <value>', in the program's order; the context becomes a ring", () => {
    expect(
      printLineOf(PI_FACTS, [], null, KEYED, NOW, CLOCK).facts.map(
        (fact) => fact.words,
      ),
    ).toEqual(["$0.12", "cache 40%", "48 tok/s", "lsp 2 servers"]);
  });

  test("where the line is narrow only the cost stays; the other facts give way", () => {
    expect(
      printLineOf(PI_FACTS, [], null, KEYED, NOW, CLOCK).facts.map((fact) => [
        fact.words,
        fact.whenNarrow,
      ]),
    ).toEqual([
      ["$0.12", "stays"],
      ["cache 40%", "hides"],
      ["48 tok/s", "hides"],
      ["lsp 2 servers", "hides"],
    ]);
  });

  test("on a subscription the cost is not printed: the limit rings stand in for it", () => {
    expect(
      printLineOf(PI_FACTS, [], null, SEAT, NOW, CLOCK).facts.map(
        (fact) => fact.words,
      ),
    ).toEqual(["cache 40%", "48 tok/s", "lsp 2 servers"]);
  });

  test("a context the program gives no numbers for stays a fact", () => {
    expect(
      printLineOf(
        [{ id: "context", label: "context", value: "busy", gauge: null }],
        [],
        null,
        KEYED,
        NOW,
        CLOCK,
      ),
    ).toEqual({
      facts: [{ words: "context busy", whenNarrow: "hides" }],
      rings: [],
    });
  });

  test("the model a program ran on is not printed here: the route press names it", () => {
    const model = {
      id: "model",
      label: "model",
      value: "claude-opus-9",
      gauge: null,
    };
    expect([
      printLineOf(
        [model, { id: "cost", label: "cost", value: "$0.04", gauge: null }],
        [],
        null,
        KEYED,
        NOW,
        CLOCK,
      ).facts.map((fact) => fact.words),
      printLineOf([model], [], null, KEYED, NOW, CLOCK),
    ]).toEqual([["$0.04"], NO_PRINT_LINE]);
  });
});

describe("which accounts are subscriptions", () => {
  test("Claude Code on a seat or the machine's own sign-in counts weekly and five-hour; a key tag, Pi and an unknown program count none", () => {
    expect([
      subscriptionWindows("claude-code", { kind: "home", name: "team-seat" }),
      subscriptionWindows("claude-code", { kind: "own" }),
      subscriptionWindows("claude-code", null),
      subscriptionWindows("claude-code", { kind: "tag", name: "work" }),
      subscriptionWindows("pi", { kind: "own" }),
      subscriptionWindows(null, { kind: "own" }),
    ]).toEqual([
      ["weekly", "five-hour"],
      ["weekly", "five-hour"],
      ["weekly", "five-hour"],
      [],
      [],
      [],
    ]);
  });
});

describe("the context ring", () => {
  test("is called Context, with its percent and the tokens beside it", () => {
    expect(ringsOf([context(4, 8_100, 200_000)], [], null, KEYED)).toEqual([
      {
        kind: "context",
        title: null,
        layers: [
          {
            label: "Context",
            share: 0.04,
            tone: "calm",
            note: "8.1k of 200k tokens",
          },
        ],
      },
    ]);
  });

  test(`from ${CONTEXT_NEAR * 100}% it turns amber and says it is nearly full`, () => {
    expect(
      ringsOf([context(89, 178_000, 200_000)], [], null, KEYED)[0]?.layers[0]
        ?.tone,
    ).toBe("calm");
    expect(
      ringsOf([context(93, 186_000, 200_000)], [], null, KEYED)[0]?.layers,
    ).toEqual([
      {
        label: "Context",
        share: 0.93,
        tone: "near",
        note: "186k of 200k tokens · nearly full",
      },
    ]);
  });

  test("a percent with no token counts has no note", () => {
    expect(
      ringsOf([context(12, null, null)], [], null, KEYED)[0]?.layers[0]?.note,
    ).toBeNull();
  });
});

describe("the limit rings", () => {
  test("a key-tag account with nothing spent shows none", () => {
    expect(ringsOf(PI_FACTS, [], null, KEYED).map((ring) => ring.kind)).toEqual(
      ["context"],
    );
  });

  test("a subscription always shows weekly outside and five-hour inside, each unread until the program reports it", () => {
    expect(ringsOf([], [], null, SEAT)).toEqual([
      {
        kind: "usage",
        title: "Claude Code · team-seat",
        layers: [
          {
            label: "Weekly limit",
            share: null,
            tone: "calm",
            note: "no reading yet",
          },
          {
            label: "5h limit",
            share: null,
            tone: "calm",
            note: "no reading yet",
          },
        ],
      },
    ]);
  });

  test(`a reading below ${USAGE_NEAR * 100}% is calm, from it amber, and says when it resets on the viewer's clock`, () => {
    expect(ringsOf([], [weekly(0.41)], null, SEAT)[0]?.layers[0]).toEqual({
      label: "Weekly limit",
      share: 0.41,
      tone: "calm",
      note: "resets 22 Nov 9:00",
    });
    expect(ringsOf([], [weekly(0.8)], null, SEAT)[0]?.layers[0]?.tone).toBe(
      "near",
    );
  });

  test("two readings of one kind show the fuller one", () => {
    expect(
      ringsOf(
        [],
        [
          weekly(0.3),
          {
            window: "seven_day_opus",
            utilization: 0.7,
            resets: "2026-11-20T09:00:00.000Z",
          },
        ],
        null,
        SEAT,
      )[0]?.layers[0],
    ).toEqual({
      label: "Weekly limit",
      share: 0.7,
      tone: "calm",
      note: "resets 20 Nov 9:00",
    });
  });

  test("a reading whose window has reset, or that never said when it resets, is unread again", () => {
    const unread: RingLayer = {
      label: "Weekly limit",
      share: null,
      tone: "calm",
      note: "no reading yet",
    };
    expect([
      ringsOf(
        [],
        [
          {
            window: "seven_day",
            utilization: 0.9,
            resets: "2026-11-19T09:59:00.000Z",
          },
        ],
        null,
        SEAT,
      )[0]?.layers[0],
      ringsOf(
        [],
        [{ window: "seven_day", utilization: 0.9, resets: null }],
        null,
        SEAT,
      )[0]?.layers[0],
    ]).toEqual([unread, unread]);
  });

  test("a limit spent on the account it moved away from is not drawn on the account it runs on now", () => {
    expect(
      ringsOf([], [], spent({ kind: "moved", to: "Pi" }), SEAT)[0]?.layers[1],
    ).toEqual({
      label: "5h limit",
      share: null,
      tone: "calm",
      note: "no reading yet",
    });
    expect(ringsOf([], [], spent({ kind: "moved", to: "Pi" }), KEYED)).toEqual(
      [],
    );
  });

  test("a spent window with nowhere to go is red and says when it is back", () => {
    expect(
      ringsOf(
        [],
        [],
        spent({
          kind: "held",
          until: { kind: "at", at: "2026-11-19T16:30:00.000Z" },
        }),
        SEAT,
      )[0]?.layers[1],
    ).toEqual({
      label: "5h limit",
      share: 1,
      tone: "out",
      note: "used up · back 16:30",
    });
  });

  test("a key-tag account that runs out shows its one spent ring", () => {
    const budget: LimitShown = {
      kind: "spent",
      account: "work",
      limit: "budget",
      frees: null,
      reason: null,
      then: { kind: "held", until: { kind: "checking" } },
    };
    expect(ringsOf([], [], budget, KEYED)).toEqual([
      {
        kind: "usage",
        title: "Pi · key tag work",
        layers: [{ label: "Budget", share: 1, tone: "out", note: "used up" }],
      },
    ]);
  });
});
