import { describe, expect, test } from "bun:test";

import {
  CallId,
  SayId,
  type At,
  type Call,
  type Row,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import { homeOf, type Data } from "../../../../packages/view/src/index";
import { askedHereSince } from "./bubble";
import { cardsAfter, moreWords } from "./cards";

const HERE = SayId.spelled("say-here");
const ELSEWHERE = SayId.spelled("say-window");
const isHere = (id: SayId) => id === HERE;

const asked = (n: number, at: At, id: SayId): Row => ({
  n,
  at,
  row: {
    kind: "person",
    words: "Put the page up.",
    id,
    files: [],
    pointed: [],
    how: { kind: "typed", from: "here" },
  },
});

const base = fixture();
const HOME = homeOf(base)!;
const PERILLA = base.tendies.find(
  (one) => one.parent === HOME.id && one.helping === null,
)!;
const INNER = base.tendies.find((one) => one.parent === PERILLA.id) ?? PERILLA;
const plain = base.asks.find((one) => one.wants.kind === "answer")!;

const card = (id: string, from: TendyId, raisedAt: At): Call => ({
  ...plain,
  id: CallId.spelled(id),
  from,
  raisedAt,
});

const NOW = Date.parse("2026-12-23T10:30:00Z");
const SINCE = "2026-12-23T10:00:00Z";
const withAsks = (...asks: Call[]): Data => ({
  ...base,
  snoozes: [],
  waiting: [],
  asks,
});
const shown = (
  data: Data,
  before: readonly CallId[] | null = [CallId.spelled("before")],
) => cardsAfter(data, before, NOW).map(({ ask }) => String(ask));

describe("since when the person has asked over the other windows", () => {
  test("it is the first of their latest words that all went out here, so asking about a card does not take it away", () => {
    const [EARLIER, FIRST, LATER] = ["earlier", "first", "later"].map((id) =>
      SayId.spelled(id),
    ) as [SayId, SayId, SayId];
    expect(
      askedHereSince(
        [
          asked(0, "2026-12-23T09:00:00Z", EARLIER),
          asked(1, "2026-12-23T09:30:00Z", ELSEWHERE),
          asked(2, "2026-12-23T10:00:00Z", FIRST),
          asked(3, "2026-12-23T10:20:00Z", LATER),
        ],
        (id) => id !== ELSEWHERE,
      ),
    ).toBe(FIRST);
  });

  test("it is over once they write to Home from anywhere else, or the conversation starts over", () => {
    const here = asked(0, SINCE, HERE);
    expect([
      askedHereSince([], isHere),
      askedHereSince([here, asked(1, SINCE, ELSEWHERE)], isHere),
      askedHereSince(
        [here, { n: 1, at: SINCE, row: { kind: "startedOver" } }],
        isHere,
      ),
    ]).toEqual([null, null, null]);
  });
});

describe("the cards that show over the other windows", () => {
  test("those that came after by Home or any Tendy that grows in it, and none that was here before, whatever the clocks of their machines say", () => {
    const data = withAsks(
      card("later", PERILLA.id, "2026-12-23T10:20:00Z"),
      card("sooner", INNER.id, "2026-12-23T10:10:00Z"),
      card("before", PERILLA.id, "2026-12-23T10:29:00Z"),
      card("behind", PERILLA.id, "2026-12-23T09:00:00Z"),
      card("own", HOME.id, "2026-12-23T10:15:00Z"),
    );
    expect([shown(data), shown(data, null)]).toEqual([
      ["later", "sooner", "behind", "own"],
      [],
    ]);
  });

  test("one whose garden is snoozed waits for its wake", () => {
    const data = withAsks(card("asleep", PERILLA.id, "2026-12-23T10:10:00Z"));
    const snoozes = [{ garden: PERILLA.id, until: "2026-12-24T10:00:00Z" }];
    expect([shown(data), shown({ ...data, snoozes })]).toEqual([
      ["asleep"],
      [],
    ]);
  });

  const peer = base.tendies.find(
    (one) =>
      one.parent === PERILLA.id &&
      one.id !== INNER.id &&
      one.machine === INNER.machine &&
      one.helping === null,
  )!;
  const map = { garden: PERILLA.id, name: "Dashboard access", after: null };
  const earlier = { ...card("earlier", peer.id, SINCE), map };
  const later = {
    ...card("later", INNER.id, "2026-12-23T10:10:00Z"),
    map: {
      ...map,
      after: {
        ask: earlier.id,
        version: earlier.version,
        question: 1,
        option: "Per plan",
      },
    },
  };

  test("a shared map stays off the overlay while one of its authors is snoozed, then returns as one complete map", () => {
    const other = card("alone", HOME.id, SINCE);
    const data = withAsks(earlier, later, other);
    const snoozes = [{ garden: peer.id, until: "2026-12-24T10:00:00Z" }];
    expect(shown({ ...data, snoozes })).toEqual(["alone"]);
    expect(shown(data)).toEqual(["earlier", "alone"]);
    expect(
      cardsAfter(data, [], NOW)[0]?.shared?.together.map((one) => one.ask),
    ).toEqual([earlier.id, later.id]);
  });

  test("a later branch cannot bring a question from before this overlay conversation back over other windows", () => {
    const data = withAsks(earlier, later, card("alone", HOME.id, SINCE));
    expect(shown(data, [earlier.id])).toEqual(["alone"]);
    expect(shown(data, [later.id])).toEqual(["alone"]);
    expect(shown(data, [])).toEqual(["earlier", "alone"]);
  });

  test("how many more wait is said in words", () => {
    expect([moreWords(0), moreWords(1), moreWords(3)]).toEqual([
      null,
      "Another card waits.",
      "3 more cards wait.",
    ]);
  });
});
