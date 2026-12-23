import { describe, expect, test } from "bun:test";

import { CallId, TendyId } from "../../../../packages/protocol/src/index";
import { FIXTURE_NOW, fixture } from "../../../../packages/view/src/fake";
import type { Data } from "../../../../packages/view/src/index";
import { NONE_DRAWN, nextWaiting as nextIn, waitingHere } from "./next";
import { GARDEN_IN_VIEW } from "../descriptions/live";

const nextWaiting = (
  data: Data,
  here: TendyId,
  drawn: ReadonlySet<string> = NONE_DRAWN,
) =>
  nextIn(
    {
      data,
      now: FIXTURE_NOW,
      here,
      inView: GARDEN_IN_VIEW,
      act: () => {},
    },
    drawn,
  );

const at = (id: string) => TendyId.spelled(id);

describe("the next thing that waits on you", () => {
  test("from a garden with nothing waiting, the first asker round the tree, with the garden under Home that holds it", () => {
    const next = nextWaiting(fixture(), at("t-fern"));
    expect(
      next === null
        ? null
        : {
            asker: next.asker.name,
            top: next.top.name,
            inside: next.inside,
          },
    ).toEqual({ asker: "Linden", top: "Moss", inside: false });
  });

  test("from a garden holding an asker, that one, inside it", () => {
    const next = nextWaiting(fixture(), at("t-quiet-heron"));
    expect(
      next === null ? null : { asker: next.asker.name, inside: next.inside },
    ).toEqual({ asker: "Maple", inside: true });
  });

  test("what waits in the garden in view is not the next elsewhere", () => {
    const own = {
      ...fixture(),
      asks: fixture().asks.filter((ask) => ask.from === at("t-tidal-wren")),
      waiting: [],
      tendies: fixture().tendies,
    };
    expect(nextWaiting(own, at("t-tidal-wren"))).toBeNull();
  });

  test("round everyone who waits, each once and in the tree's order, wherever it starts", () => {
    const asking = ["t-juniper", "t-tidal-wren", "t-calm-moth", "t-fern"];
    const [ask] = fixture().asks;
    const all: Data = {
      ...fixture(),
      waiting: [],
      asks: asking.map((from) => ({
        ...ask!,
        id: CallId.spelled(`ask-${from}`),
        key: `ask-${from}`,
        from: at(from),
      })),
    };
    const after = (id: string) => nextWaiting(all, at(id))?.asker.id ?? null;
    expect(asking.map(after)).toEqual([
      at("t-tidal-wren"),
      at("t-calm-moth"),
      at("t-fern"),
      at("t-juniper"),
    ]);
  });

  test("past whoever the board already draws, the next one is whoever it does not, and none once it draws them all", () => {
    const [ask] = fixture().asks;
    const all: Data = {
      ...fixture(),
      waiting: [],
      asks: ["t-tidal-wren", "t-fern"].map((from) => ({
        ...ask!,
        id: CallId.spelled(`ask-${from}`),
        key: `ask-${from}`,
        from: at(from),
      })),
    };
    expect([
      nextWaiting(all, at("t-moss"), new Set(["t-tidal-wren"]))?.asker.id,
      nextWaiting(all, at("t-juniper"), new Set(["t-tidal-wren", "t-fern"])),
    ]).toEqual([at("t-fern"), null]);
  });

  test("with nothing waiting anywhere, none", () => {
    expect(
      nextWaiting(
        { ...fixture(), asks: [], waiting: [], tendies: fixture().tendies },
        at("t-fern"),
      ),
    ).toBeNull();
  });
});

describe("the Tendy here that waits on you", () => {
  const live = (data: Data, here: TendyId) => ({
    data,
    now: FIXTURE_NOW,
    here,
    inView: GARDEN_IN_VIEW,
    act: () => {},
  });

  test("an asker in view is the one here that waits, so T never says nothing here needs you", () => {
    const own = {
      ...fixture(),
      asks: fixture().asks.filter((ask) => ask.from === at("t-tidal-wren")),
      waiting: [],
    };
    expect([
      nextWaiting(own, at("t-tidal-wren")),
      waitingHere(live(own, at("t-tidal-wren")))?.id ?? null,
      waitingHere(live(own, at("t-fern"))),
    ]).toEqual([null, at("t-tidal-wren"), null]);
  });
});
