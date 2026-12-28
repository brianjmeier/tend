import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";

import {
  countedCalls,
  ITS_RESULT,
  TendyId,
} from "../../../../packages/protocol/src/index";
import {
  FIXTURE_NOW,
  fixture,
  sharedMapFixture,
} from "../../../../packages/view/src/fake";
import { askersDrawn } from "../frame/reach";
import type { Act } from "./acts";
import { NeedLine } from "./parts/need/need";
import {
  askIn,
  callingRows,
  GARDEN_IN_VIEW,
  needsUnder,
  type Live,
  LiveData,
  Reading,
  tendyIn,
  waitersIn,
} from "./live";
import { openGarden } from "../transcript/tendy-refs";
import { wordsGiven } from "../../test-support/words";
import {
  drawnLiveAt,
  MOSS_GARDEN,
  wrenHelpsMoss,
} from "../../test-support/descriptions/seen-live";

afterEach(cleanup);

const liveOf = (acts: Act[]): Live => ({
  data: fixture(),
  now: FIXTURE_NOW,
  here: TendyId.spelled("t-juniper"),
  inView: GARDEN_IN_VIEW,
  act: (act) => void acts.push(act),
});

const named = (id: string) => (
  <Reading
    find={({ data }) => tendyIn(data, id)}
    missing={{ words: "That Tendy is not here." }}
  >
    {(tendy) => <b>{tendy.name}</b>}
  </Reading>
);

test("a reading part draws what the live data holds under the name it was given", () => {
  const view = render(<LiveData live={liveOf([])}>{named("t-moss")}</LiveData>);
  expect(view.getByText("Moss").tagName).toBe("B");
});

test("a name the live data does not hold draws one plain line saying so in words, never the name it was given", () => {
  const view = render(<LiveData live={liveOf([])}>{named("nobody")}</LiveData>);
  expect(view.container.textContent).toBe("That Tendy is not here.");
});

test("an ask is read with its asker, and what a garden needs of you is its own and every garden's inside it", () => {
  const live = liveOf([]);
  expect(askIn(live, "ask-cap")?.who.name).toBe("Linden");
  expect(askIn(live, "nobody")).toBeNull();
  expect(
    needsUnder(live, TendyId.spelled("t-moss")).map((need) => [
      need.key,
      need.on,
    ]),
  ).toEqual([
    ["ask-cap", "you"],
    ["ask-gate", "you"],
    ["call-2", "you"],
    ["call-1", "link"],
  ]);
  expect(needsUnder(live, TendyId.spelled("t-fern"))).toEqual([]);
});

test("ask ages advance while needs and calling rows stay shared until the data changes", () => {
  const live = liveOf([]);
  const moss = TendyId.spelled("t-moss");
  const wren = TendyId.spelled("t-tidal-wren");
  const needs = needsUnder(live, moss);
  const calling = callingRows(live);
  const later = { ...live, now: live.now + 60_000 };
  expect(askIn(live, "ask-cap")?.at).toBe("41m");
  expect(askIn(later, "ask-cap")?.at).toBe("42m");
  expect(needsUnder(later, moss)).toBe(needs);
  expect(callingRows(later)).toBe(calling);
  const changed = {
    ...later,
    data: {
      ...live.data,
      asks: live.data.asks.filter((ask) => ask.id !== "ask-cap"),
    },
  };
  expect(needsUnder(changed, moss)).toEqual(needs.slice(1));
  expect(calling.has(wren)).toBe(true);
  expect(callingRows(changed).has(wren)).toBe(false);
});

test("a part sends what a press does as the app's own act", () => {
  const acts: Act[] = [];
  void openGarden(liveOf(acts).act, TendyId.spelled("t-fern"));
  expect(acts).toEqual([
    {
      kind: "open",
      subject: { kind: "tendy", tendy: TendyId.spelled("t-fern") },
    },
  ]);
});

test("what waits on the person in a Need, a Plot and a Decision carries the waits mark on plain ground, and none of it wears the colour of a caution", () => {
  const text =
    'root = Stack("stack", [Need("ask-cap"), Plot("t-moss", []), Decision("ask-cap", [])])';
  const { view } = drawnLiveAt(text, wrenHelpsMoss(fixture()), MOSS_GARDEN);
  const classes = [...view.container.querySelectorAll("[class]")].map(
    (element) => element.getAttribute("class") ?? "",
  );
  expect([
    classes.some((name) => name.includes("bg-waits")),
    classes.filter((name) => name.includes("amber")),
  ]).toEqual([true, []]);
});

test("a reading part drawn where no live data reaches it is a fault in the code that draws it, and says so", () => {
  expect(() => render(named("t-moss"))).toThrow(
    "Nothing live reaches this part here.",
  );
});

test("a stalled Tendy's line in the garden around it says in one short sentence what is not done, and leaves the reason to its card", () => {
  const lineOwing = (owes: string) => {
    const data = fixture();
    const stalled = {
      ...data,
      asks: [],
      waiting: [],
      tendies: data.tendies.map((one) =>
        one.id === "t-tidal-wren"
          ? {
              ...one,
              state: {
                kind: "missed" as const,
                owes,
                owedTo: null,
                failure: "it stopped again after one reminder",
                at: one.activeAt,
              },
            }
          : one,
      ),
    };
    return needsUnder(
      { ...liveOf([]), data: stalled },
      TendyId.spelled("t-tidal-wren"),
    ).map((need) => need.line);
  };
  expect([
    lineOwing(ITS_RESULT),
    lineOwing("the fixes acme/shop#7 still needs"),
  ]).toEqual([
    ["Linden: Stopped without leaving its result."],
    [
      "Linden: Stopped before this was done: the fixes acme/shop#7 still needs.",
    ],
  ]);
});

test("a map two Tendies share is one need with the count of its questions, and both of them still wait on the person", () => {
  const live: Live = { ...liveOf([]), data: sharedMapFixture() };
  const both = live.data.asks.map((ask) => ask.from);
  const needs = needsUnder(live, TendyId.spelled("t-moss")).filter((need) =>
    need.key.startsWith("ask-"),
  );
  expect(needs.map((need) => need.askers.join())).toEqual([both.join()]);
  expect(
    countedCalls(
      needs.flatMap((need) => (need.on === "you" ? [need.wants] : [])),
    ),
  ).toEqual(["2 questions"]);
  expect(waitersIn(live)).toEqual(expect.arrayContaining(both));
});

test("a need several Tendies share counts each of them as drawn on this board, so T does not go on to one of them for it", () => {
  const live: Live = { ...liveOf([]), data: sharedMapFixture() };
  const [need] = needsUnder(live, TendyId.spelled("t-moss"));
  render(
    <div data-frame-host="">
      <div data-shell="">
        <div data-shell-body="">
          <NeedLine need={need!} own={null} live={live} />
        </div>
      </div>
    </div>,
    { wrapper: wordsGiven([]) },
  );
  expect([...askersDrawn()]).toEqual(live.data.asks.map((ask) => ask.from));
});
