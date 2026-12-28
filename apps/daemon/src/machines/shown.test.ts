import { describe, expect, test } from "bun:test";

import { TendyId } from "../../../../packages/protocol/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import type { MachineId } from "../../../../packages/world/src/index";
import { turn } from "../phone/test-support/waits";
import { pulse } from "../serve/pulse";
import type { Placement } from "../tendies/index";
import type { FarTendy, Listed } from "./listings";
import { farEntriesOf, shown } from "./shown";

const HOME = TendyId.spelled("t-home");
const FERN = TendyId.spelled("t-fern");
const MOSS = TendyId.spelled("t-moss");
const SORREL = TendyId.spelled("t-sorrel");
const STRAY = TendyId.spelled("t-stray");
const NOWHERE = TendyId.spelled("t-nowhere");

const farTendy = (id: TendyId, parent: TendyId): FarTendy => ({
  ...fixture().tendies[0]!,
  id,
  parent,
  machine: "the loft",
  turns: 0,
  result: null,
  reach: "all",
});

const far: Listed = {
  tendies: () => [
    farTendy(MOSS, FERN),
    farTendy(SORREL, MOSS),
    farTendy(STRAY, NOWHERE),
  ],
  archived: () => [],
  ended: () => null,
  endedNamed: () => false,
  settings: () => null,
  asks: () => [],
  answered: () => [],
  drawn: () => [],
  pages: () => [],
  threads: () => [],
  descriptions: () => [],
  views: () => [],
  roles: () => [],
  offered: () => null,
  keeping: () => null,
  relayable: () => null,
  backyards: () => [],
  snoozes: () => [],
};

const unread = (): never => {
  throw new Error("the walk up a garden read every Tendy");
};

const HERE: ReadonlyMap<TendyId, TendyId | null> = new Map([
  [HOME, null],
  [FERN, HOME],
]);

const showing = () => {
  const asked: TendyId[] = [];
  const reports: string[] = [];
  const placedOf = (tendy: TendyId): Placement => {
    asked.push(tendy);
    const parent = HERE.get(tendy);
    return parent === undefined ? { kind: "none" } : { kind: "live", parent };
  };
  const shows = shown({
    machine: "the shed" as MachineId,
    tendies: {
      root: () => HOME,
      roster: unread,
      members: () =>
        [...HERE].map(([id, parent]) => ({ id, parent, machine: "the shed" })),
      lines: unread,
      data: unread,
      known: () => true,
      placedOf,
      grewIn: () => null,
      snoozes: () => new Map(),
      backyard: () => null,
    },
    far,
    elsewhere: unread,
    report: (what) => {
      reports.push(what);
    },
  });
  return { shows, asked, reports };
};

describe("the gardens above a Tendy", () => {
  test("climb through Tendies here and on other machines to Home, asking only about the Tendies on the way", () => {
    const { shows, asked } = showing();
    expect([shows.above(SORREL), asked]).toEqual([
      [MOSS, FERN, HOME],
      [SORREL, MOSS, FERN, HOME],
    ]);
  });

  test("are none for Home, and none for a Tendy that stands under nothing on the tree", () => {
    const { shows } = showing();
    expect([shows.above(HOME), shows.above(STRAY)]).toEqual([[], []]);
  });
});

describe("the garden a Tendy stands in", () => {
  test("is its parent's, Home's own for Home, and none for a Tendy off the tree", () => {
    const { shows } = showing();
    expect([
      shows.gardenOf(SORREL),
      shows.gardenOf(HOME),
      shows.gardenOf(STRAY),
      shows.gardenOf(NOWHERE),
    ]).toEqual([
      { kind: "on", garden: MOSS },
      { kind: "on", garden: HOME },
      { kind: "off" },
      { kind: "off" },
    ]);
  });
});

describe("a Tendy another machine lists", () => {
  test("is told of once when it stands under nothing here, without a read of what any Tendy is doing", async () => {
    const { shows, reports } = showing();
    const changes = pulse();
    const life = new AbortController();
    const following = shows.followStrays(changes, life.signal);
    for (let touch = 0; touch < 3; touch += 1) {
      changes.touch();
      await turn();
    }
    life.abort();
    await following;
    const { name } = fixture().tendies[0]!;
    expect(reports).toEqual([
      `${name} is listed on the loft, but it is not on the shed's roster, so the shed does not show it`,
    ]);
  });

  test("keeps the reach it was started with in the roster this machine reads", () => {
    const listed = farEntriesOf({
      tendies: () => [
        { ...farTendy(MOSS, FERN), reach: "limited" },
        farTendy(SORREL, MOSS),
      ],
    });
    expect(listed().map((one) => one.reach)).toEqual(["limited", "all"]);
  });
});
