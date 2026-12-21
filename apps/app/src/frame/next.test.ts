import { describe, expect, test } from "bun:test";

import { TendyId } from "../../../../packages/protocol/src/index";
import { FIXTURE_NOW, fixture } from "../../../../packages/view/src/fake";
import type { Data } from "../../../../packages/view/src/index";
import { nearestWaiting as nearestIn, waitingHere } from "./next";
import { GARDEN_IN_VIEW } from "../descriptions/live";

const nearestWaiting = (data: Data, here: TendyId) =>
  nearestIn({
    data,
    now: FIXTURE_NOW,
    here,
    inView: GARDEN_IN_VIEW,
    act: () => {},
  });

const at = (id: string) => TendyId.spelled(id);

describe("the nearest thing that waits on you", () => {
  test("from a garden with nothing waiting, the nearest asker elsewhere, with the garden under Home that holds it", () => {
    const nearest = nearestWaiting(fixture(), at("t-fern"));
    expect(
      nearest === null
        ? null
        : {
            asker: nearest.asker.name,
            top: nearest.top.name,
            inside: nearest.inside,
          },
    ).toEqual({ asker: "Linden", top: "Moss", inside: false });
  });

  test("from a garden holding an asker, that one, inside it", () => {
    const nearest = nearestWaiting(fixture(), at("t-quiet-heron"));
    expect(
      nearest === null
        ? null
        : { asker: nearest.asker.name, inside: nearest.inside },
    ).toEqual({ asker: "Maple", inside: true });
  });

  test("what waits in the garden in view is not the next elsewhere", () => {
    const own = {
      ...fixture(),
      asks: fixture().asks.filter((ask) => ask.from === at("t-tidal-wren")),
      waiting: [],
      tendies: fixture().tendies,
    };
    expect(nearestWaiting(own, at("t-tidal-wren"))).toBeNull();
  });

  test("with nothing waiting anywhere, none", () => {
    expect(
      nearestWaiting(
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
      nearestWaiting(own, at("t-tidal-wren")),
      waitingHere(live(own, at("t-tidal-wren")))?.id ?? null,
      waitingHere(live(own, at("t-fern"))),
    ]).toEqual([null, at("t-tidal-wren"), null]);
  });
});
