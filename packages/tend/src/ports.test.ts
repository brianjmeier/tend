import { expect, test } from "bun:test";

import {
  GARDENER,
  RoleId,
  ToolkitId,
  type At,
  type TendyId,
} from "../../protocol/src/index";
import type { MachineId } from "../../world/src/index";
import { defineToolkit, type Covers, type Toolkit } from "./toolkit";
import { done } from "./answers";
import { CallName } from "./ids";
import { chooserRefusal } from "./repository";
import {
  tendyAbove,
  alive,
  ambiguousTendy,
  callerOf,
  callHash,
  coveredBy,
  coveredFor,
  findTendy,
  gardenHolds,
  gardenMembers,
  gardensAbove,
  getTendy,
  inReach,
  peersOf,
  seenFrom,
  personCaller,
  restsOnPersonsTime,
  seenBy,
  supervisorCaller,
  supervisorsOver,
  tendyCaller,
  toolkitCaller,
  treeBelow,
  weigh,
  type RosterEntry,
  type Roster,
  type Ruled,
  type Ruling,
} from "./ports";

const entry = (
  id: string,
  name: string,
  parent: string | null,
  role: string,
  helping: string | null,
): RosterEntry => ({
  id: id as TendyId,
  name,
  role: RoleId.spelled(role),
  parent: parent as TendyId | null,
  machine: "mac" as MachineId,
  worktree: null,
  state: { kind: "idle" },
  helping: helping === null ? null : ToolkitId.spelled(helping),
  reach: "all",
  kept: { kind: "none" },
  turns: 0,
  result: null,
  runsOn: null,
  snooze: { kind: "awake" },
  owing: "nothing",
  generation: 0,
  stall: null,
  restsOn: "nothing",
});

const roster: Roster = {
  entries: [
    entry("t-home", "home", null, "gardener", null),
    entry("t-aaaa1111bbbb", "quiet fern", "t-home", "builder", null),
    entry("t-aaaa1111cccc", "t-aaaa1111bbbb-ish", "t-home", "builder", null),
    entry("t-dddd2222eeee", "Busy Moss", "t-aaaa1111bbbb", "builder", null),
    entry("t-ffff3333gggg", "late oak", "t-dddd2222eeee", "reviewer", null),
    entry(
      "t-hhhh4444iiii",
      "safety reviewer",
      "t-aaaa1111bbbb",
      "reviewer",
      "safety-rules",
    ),
  ],
};

const tendy = (id: string): TendyId => id as TendyId;

test("Roster get matches ids only, so a name that reads like an id never lands on another Tendy", () => {
  expect(getTendy(roster, tendy("t-aaaa1111bbbb"))?.name).toBe("quiet fern");
  expect(getTendy(roster, tendy("t-aaaa1111bbbb-ish"))).toBeNull();
  expect(findTendy(roster, "busy-moss")?.id).toBe(tendy("t-dddd2222eeee"));
});

test("a Tendy is alive while the roster holds its id; its name, an ended Tendy's id and no Tendy at all are not", () => {
  const tend = { roster: () => roster };
  expect(alive(tend, "t-aaaa1111bbbb")).toBe(true);
  expect(alive(tend, "quiet fern")).toBe(false);
  expect(alive(tend, "t-gone1111gone")).toBe(false);
  expect(alive(tend, null)).toBe(false);
});

test("the caller is the Tendy that made the call, never the garden or the Tendy a toolkit, a supervisor or the person acts for", () => {
  const fern = tendy("t-aaaa1111bbbb");
  const caller = tendyCaller(getTendy(roster, fern)!);
  expect(callerOf({ caller })).toBe(fern);
  for (const other of [
    toolkitCaller(fern),
    personCaller(fern),
    supervisorCaller(roster, {
      toolkit: ToolkitId.spelled("safety"),
      owner: fern,
      covers: "owner",
    }),
  ])
    expect(callerOf({ caller: other })).toBeNull();
});

test("an id's head of t- and eight characters names the one Tendy it starts; one that starts two names none, and ambiguous names them all", () => {
  expect(findTendy(roster, "t-dddd2222")?.id).toBe(tendy("t-dddd2222eeee"));
  expect(findTendy(roster, "t-dddd222")).toBeNull();
  expect(findTendy(roster, "t-aaaa1111")).toBeNull();
  expect(ambiguousTendy(roster, "t-aaaa1111")).toBe(
    "t-aaaa1111 names 2 Tendies: quiet fern (t-aaaa1111bbbb), t-aaaa1111bbbb-ish (t-aaaa1111cccc). Name one by its full id.",
  );
  expect(ambiguousTendy(roster, "t-dddd2222")).toBeNull();
});

test("a Tendy's peers stand in its garden or below it, never a supervisor's helper; Home's Tendy reads every Tendy", () => {
  expect(
    peersOf(roster, tendy("t-aaaa1111bbbb")).map((peer) => peer.id),
  ).toEqual(["t-aaaa1111cccc", "t-dddd2222eeee", "t-ffff3333gggg"].map(tendy));
  expect(
    peersOf(roster, tendy("t-ffff3333gggg")).map((peer) => peer.id),
  ).toEqual([]);
  expect(
    peersOf(roster, tendy("t-home")).map((peer) => peer.role),
  ).not.toContain(GARDENER);
  expect(peersOf(roster, tendy("t-home"))).toHaveLength(4);
});

test("a Tendy's roster leaves out every supervisor's helper; Tend's own hand sees them all", () => {
  expect(
    seenBy(roster, { kind: "tendy", tendy: tendy("t-aaaa1111bbbb") }).entries,
  ).toHaveLength(5);
  expect(
    seenBy(roster, { kind: "tendy", tendy: tendy("t-hhhh4444iiii") }).entries,
  ).toHaveLength(6);
  expect(seenBy(roster, { kind: "tend" }).entries).toHaveLength(6);
});

const supervising = (id: string, covers: Covers | null): Toolkit =>
  defineToolkit({
    id,
    name: `Toolkit ${id}`,
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      kept: {
        says: "Reads its store.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async (tend) => done("kept", await tend.store.get("kept")),
      },
    },
    listens: [],
    words: {},
    publishes: {},
    base: false,
    supervises:
      covers === null
        ? null
        : {
            covers,
            supervisors: [
              {
                id: "all",
                when: async () => true,
                then: async () => ({
                  kind: "allow",
                  reason: "seen",
                  words: null,
                }),
              },
            ],
            helpers: [],
          },
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

const owners = (
  toolkits: readonly Toolkit[],
  of: string,
): readonly (readonly [string, string])[] =>
  supervisorsOver(roster, toolkits, tendy(of)).map((one) => [
    one.toolkit,
    one.owner,
  ]);

test("the gardens above a Tendy run from the one it stands in up to Home, and Home has none", () => {
  expect(gardensAbove(roster, tendy("t-ffff3333gggg"))).toEqual(
    ["t-dddd2222eeee", "t-aaaa1111bbbb", "t-home"].map(tendy),
  );
  expect(gardensAbove(roster, tendy("t-home"))).toEqual([]);
});

test("every supervising toolkit is over every Tendy's calls, once with that Tendy as its owner; a toolkit that supervises nothing is over none", () => {
  const toolkits = [
    supervising("safety", "owner"),
    supervising("quiet", null),
    supervising("pacing", "owner"),
  ];
  expect(owners(toolkits, "t-aaaa1111bbbb")).toEqual([
    ["safety", "t-aaaa1111bbbb"],
    ["pacing", "t-aaaa1111bbbb"],
  ]);
  expect(owners(toolkits, "t-ffff3333gggg")).toEqual([
    ["safety", "t-ffff3333gggg"],
    ["pacing", "t-ffff3333gggg"],
  ]);
  expect(owners(toolkits, "t-home")).toEqual([
    ["safety", "t-home"],
    ["pacing", "t-home"],
  ]);
});

test("a toolkit that covers its garden is over a call once more for each garden above the caller, with that garden's Tendy as its owner: one deep and three deep", () => {
  const toolkits = [
    supervising("safety", "owner"),
    supervising("goal", "garden"),
  ];
  expect(owners(toolkits, "t-aaaa1111bbbb")).toEqual([
    ["safety", "t-aaaa1111bbbb"],
    ["goal", "t-aaaa1111bbbb"],
    ["goal", "t-home"],
  ]);
  expect(owners(toolkits, "t-ffff3333gggg")).toEqual([
    ["safety", "t-ffff3333gggg"],
    ["goal", "t-ffff3333gggg"],
    ["goal", "t-dddd2222eeee"],
    ["goal", "t-aaaa1111bbbb"],
    ["goal", "t-home"],
  ]);
});

test("a supervisor covers the Tendy that owns it and every Tendy below, but not its own helpers", () => {
  expect(
    coveredBy(roster, tendy("t-aaaa1111bbbb")).map((covered) => covered.id),
  ).toEqual(["t-aaaa1111bbbb", "t-dddd2222eeee", "t-ffff3333gggg"].map(tendy));
});

test("a supervisor's hand reads what its toolkit covers: its owner alone, or its owner's garden; a Tendy, a tool and the person cover nothing", () => {
  const fern = tendy("t-aaaa1111bbbb");
  const ids = (caller: Parameters<typeof coveredFor>[1]): readonly TendyId[] =>
    coveredFor(roster, caller).map((covered) => covered.id);
  expect(
    ids(
      supervisorCaller(roster, {
        toolkit: ToolkitId.spelled("safety"),
        owner: fern,
        covers: "owner",
      }),
    ),
  ).toEqual([fern]);
  expect(
    ids(
      supervisorCaller(roster, {
        toolkit: ToolkitId.spelled("goal"),
        owner: fern,
        covers: "garden",
      }),
    ),
  ).toEqual(["t-aaaa1111bbbb", "t-dddd2222eeee", "t-ffff3333gggg"].map(tendy));
  expect(ids(tendyCaller(getTendy(roster, fern)!))).toEqual([]);
  expect(ids(toolkitCaller(fern))).toEqual([]);
  expect(ids(personCaller(fern))).toEqual([]);
});

test("a tree lists each Tendy below once, even where parents loop", () => {
  const looped: Roster = {
    entries: [
      entry("t-1", "one", "t-2", "builder", null),
      entry("t-2", "two", "t-1", "builder", null),
    ],
  };
  expect(treeBelow(looped, tendy("t-1")).map((below) => below.id)).toEqual([
    tendy("t-2"),
  ]);
});

const UNTIL = "2026-01-06T09:00:00.000Z" as At;

const asleep = (
  one: RosterEntry,
  holder: string,
  grewIn: string,
): RosterEntry => ({
  ...one,
  snooze: {
    kind: "snoozed",
    until: UNTIL,
    with: tendy(holder),
    grewIn: tendy(grewIn),
  },
});

const snoozedMoss: Roster = {
  entries: [
    ...roster.entries.filter(
      (one) => !["t-dddd2222eeee", "t-ffff3333gggg"].includes(one.id),
    ),
    entry("t-yard", "Backyard", "t-home", "gardener", null),
    asleep(
      entry("t-dddd2222eeee", "Busy Moss", "t-yard", "builder", null),
      "t-dddd2222eeee",
      "t-aaaa1111bbbb",
    ),
    asleep(
      entry("t-ffff3333gggg", "late oak", "t-dddd2222eeee", "reviewer", null),
      "t-dddd2222eeee",
      "t-dddd2222eeee",
    ),
  ],
};

test("a garden snoozed into the Backyard keeps the Tendy above it, the gardens above, its supervisors and who covers it; the Backyard's Tendy gains no authority over it", () => {
  const [fern, yard, moss, oak] = [
    "t-aaaa1111bbbb",
    "t-yard",
    "t-dddd2222eeee",
    "t-ffff3333gggg",
  ].map(tendy) as [TendyId, TendyId, TendyId, TendyId];
  const ids = (entries: readonly RosterEntry[]): readonly TendyId[] =>
    entries.map((one) => one.id);
  expect([
    tendyAbove(getTendy(snoozedMoss, moss)!),
    tendyAbove(getTendy(snoozedMoss, oak)!),
    tendyAbove(getTendy(snoozedMoss, tendy("t-home"))!),
  ]).toEqual([fern, moss, null]);
  expect(gardensAbove(snoozedMoss, oak)).toEqual([moss, fern, tendy("t-home")]);
  expect(
    supervisorsOver(snoozedMoss, [supervising("goal", "garden")], oak).map(
      (one) => one.owner,
    ),
  ).toEqual([oak, moss, fern, tendy("t-home")]);
  expect([
    ids(coveredBy(snoozedMoss, fern)),
    ids(coveredBy(snoozedMoss, yard)),
  ]).toEqual([[fern, moss, oak], [yard]]);
  expect([
    chooserRefusal(snoozedMoss, fern, moss),
    chooserRefusal(snoozedMoss, yard, moss),
  ]).toEqual([
    null,
    "Busy Moss is neither your own garden nor one inside it: choose for your own garden or one inside it",
  ]);
});

test("a garden snoozed into the Backyard is seen from the Backyard it sleeps in and from the garden it grew in, and sees what it saw", () => {
  const [fern, yard, moss, oak] = [
    "t-aaaa1111bbbb",
    "t-yard",
    "t-dddd2222eeee",
    "t-ffff3333gggg",
  ].map(tendy) as [TendyId, TendyId, TendyId, TendyId];
  const ids = (entries: readonly RosterEntry[]): readonly TendyId[] =>
    entries.map((one) => one.id);
  expect([
    seenFrom(getTendy(snoozedMoss, moss)!),
    seenFrom(getTendy(snoozedMoss, oak)!),
    seenFrom(getTendy(snoozedMoss, tendy("t-home"))!),
  ]).toEqual([[yard, fern], [moss], []]);
  expect([
    ids(treeBelow(snoozedMoss, fern)),
    ids(treeBelow(snoozedMoss, yard)),
  ]).toEqual([
    [tendy("t-hhhh4444iiii"), moss, oak],
    [moss, oak],
  ]);
  expect([
    gardenHolds(snoozedMoss, yard, moss),
    gardenHolds(snoozedMoss, fern, oak),
  ]).toEqual([true, true]);
  expect(
    [
      ids(inReach(snoozedMoss, { kind: "tendy", tendy: yard })),
      ids(inReach(snoozedMoss, { kind: "tendy", tendy: fern })),
    ].map((one) => [one.includes(moss), one.includes(oak)]),
  ).toEqual([
    [true, true],
    [true, true],
  ]);
  expect(ids(peersOf(snoozedMoss, moss))).toEqual([oak]);
});

test("garden members keep roster order and every row for a held id, even across snoozes and helpers", () => {
  const entries = [
    entry("t-under", "Under a helper", "t-hhhh4444iiii", "builder", null),
    entry("t-detached", "Detached", "t-missing", "builder", null),
    {
      ...entry("t-kept", "Settings", "t-yard", "settings-keeper", null),
      kept: { kind: "settings" } as const,
    },
    ...snoozedMoss.entries,
    entry("t-under", "Same id", "t-yard", "builder", "safety-rules"),
  ];
  const now = { entries };
  expect(gardenMembers(now, tendy("t-yard")).map((one) => one.name)).toEqual([
    "Settings",
    "Backyard",
    "Busy Moss",
    "late oak",
  ]);
  for (const { id: garden } of entries) {
    expect(gardenMembers(now, garden)).toEqual(
      entries.filter(
        (one) => one.id === garden || gardenHolds(now, garden, one.id),
      ),
    );
  }
  expect(gardenMembers(now, tendy("t-missing"))).toEqual([]);
});

test("finding garden members walks the tree once for the whole roster", () => {
  let reads = 0;
  const entries = roster.entries.map((one) => ({
    ...one,
    get parent() {
      reads++;
      return one.parent;
    },
  }));
  expect(gardenMembers({ entries }, tendy("t-home"))).toHaveLength(5);
  expect(reads).toBeLessThanOrEqual(2 * entries.length);
});

test("gardens sleeping in one Backyard that grew in different gardens do not see each other", () => {
  const [yard, moss, cccc, reed] = [
    "t-yard",
    "t-dddd2222eeee",
    "t-aaaa1111cccc",
    "t-jjjj5555kkkk",
  ].map(tendy) as [TendyId, TendyId, TendyId, TendyId];
  const ids = (entries: readonly RosterEntry[]): readonly TendyId[] =>
    entries.map((one) => one.id);
  const twoAsleep: Roster = {
    entries: [
      ...snoozedMoss.entries,
      asleep(
        entry("t-jjjj5555kkkk", "still reed", "t-yard", "builder", null),
        "t-jjjj5555kkkk",
        "t-aaaa1111cccc",
      ),
    ],
  };
  expect([
    ids(peersOf(twoAsleep, moss)).includes(reed),
    ids(peersOf(twoAsleep, reed)).includes(moss),
  ]).toEqual([false, false]);
  expect([
    ids(inReach(twoAsleep, { kind: "tendy", tendy: moss })).includes(reed),
    ids(inReach(twoAsleep, { kind: "tendy", tendy: reed })).includes(moss),
  ]).toEqual([false, false]);
  expect([
    ids(treeBelow(twoAsleep, yard)).includes(moss),
    ids(treeBelow(twoAsleep, yard)).includes(reed),
    ids(treeBelow(twoAsleep, cccc)).includes(reed),
  ]).toEqual([true, true, true]);
});

test("a call's hash is the same whatever order its input's fields came in", () => {
  const call = CallName.spelled("hours.now");
  expect(callHash(call, { a: 1, b: { c: 2, d: 3 } })).toBe(
    callHash(call, { b: { d: 3, c: 2 }, a: 1 }),
  );
  expect(callHash(call, { a: 1 })).not.toBe(
    callHash(CallName.spelled("hours.then"), { a: 1 }),
  );
});

const safety = ToolkitId.spelled("safety");
const lenient = ToolkitId.spelled("lenient");
const allow = (reason: string): Ruling => ({
  kind: "allow",
  reason,
  words: null,
});
const ruled = (by: ToolkitId, ruling: Ruling): Ruled => ({ by, ruling });

test("a call no supervisor ruled on is allowed, and one every supervisor allows runs under each of their reasons", () => {
  expect(weigh([])).toEqual({ kind: "allowed", allowed: [] });
  expect(
    weigh([ruled(safety, allow("it reads")), ruled(lenient, allow("always"))]),
  ).toEqual({
    kind: "allowed",
    allowed: [
      { reason: "it reads", by: safety, words: null },
      { reason: "always", by: lenient, words: null },
    ],
  });
});

const spoken = (reason: string): Ruling => ({
  kind: "refuse",
  reason,
  stands: "until the person speaks",
});
const stated = (reason: string): Ruling => ({
  kind: "refuse",
  reason,
  stands: "while what it read is so",
});

test("one refusal refuses the call in its own words, whoever else allowed it", () => {
  const heard = [
    ruled(lenient, allow("always")),
    ruled(safety, spoken("it writes")),
    ruled(lenient, spoken("second")),
  ];
  expect(weigh(heard)).toEqual({
    kind: "refused",
    reason: "it writes",
    by: safety,
    stands: "until the person speaks",
  });
});

test("a refusal rests on what it read only when every refusal heard does; one that stands until the person speaks makes the call's refusal stand, in either order, and its reason is the one shown", () => {
  const holds = ToolkitId.spelled("holds");
  expect(
    weigh([
      ruled(lenient, allow("always")),
      ruled(holds, stated("a hold is on")),
      ruled(holds, stated("another hold is on")),
    ]),
  ).toEqual({
    kind: "refused",
    reason: "a hold is on",
    by: holds,
    stands: "while what it read is so",
  });
  expect(
    weigh([
      ruled(holds, stated("a hold is on")),
      ruled(safety, spoken("it writes")),
    ]),
  ).toEqual({
    kind: "refused",
    reason: "it writes",
    by: safety,
    stands: "until the person speaks",
  });
  expect(
    weigh([
      ruled(safety, spoken("it writes")),
      ruled(holds, stated("a hold is on")),
    ]),
  ).toEqual({
    kind: "refused",
    reason: "it writes",
    by: safety,
    stands: "until the person speaks",
  });
});

test("a refusal whose stands is neither of the two is still a refusal, and stands until the person speaks", () => {
  const garbled = {
    kind: "refuse",
    reason: "not now",
    stands: "for a while",
  } as never;
  expect(
    weigh([ruled(lenient, allow("always")), ruled(safety, garbled)]),
  ).toEqual({
    kind: "refused",
    reason: "not now",
    by: safety,
    stands: "until the person speaks",
  });
});

test("a caller says once what it acts as: a Tendy in its garden, a supervisor of its toolkit for one owner in the garden that owner stands in, a tool on its own, or the person in the garden they pressed on", () => {
  const moss = getTendy(roster, tendy("t-dddd2222eeee"))!;
  expect(tendyCaller(moss)).toEqual({
    kind: "tendy",
    who: { kind: "tendy", tendy: moss.id },
    role: RoleId.spelled("builder"),
    garden: tendy("t-aaaa1111bbbb"),
  });
  expect(tendyCaller(getTendy(roster, tendy("t-home"))!).garden).toBe(
    tendy("t-home"),
  );
  expect(
    supervisorCaller(roster, {
      toolkit: safety,
      owner: moss.id,
      covers: "owner",
    }),
  ).toEqual({
    kind: "supervisor",
    who: { kind: "tend" },
    toolkit: safety,
    owner: moss.id,
    covers: "owner",
    role: null,
    garden: tendy("t-aaaa1111bbbb"),
  });
  expect(
    supervisorCaller(roster, {
      toolkit: safety,
      owner: tendy("t-home"),
      covers: "owner",
    }).garden,
  ).toBe(tendy("t-home"));
  expect(toolkitCaller(tendy("t-home"))).toEqual({
    kind: "toolkit",
    who: { kind: "tend" },
    role: null,
    garden: tendy("t-home"),
  });
  expect(personCaller(moss.id)).toEqual({
    kind: "person",
    who: { kind: "person" },
    role: null,
    garden: moss.id,
  });
});

test("a Tendy rests on the person's time only while its own garden is snoozed and the time is still ahead; for the lease pools it rests while it waits on the person's time, a promise or the person's answer, by the kind of its rest, and not while its own work or a Tendy it started goes on, nor while a lease it waits for is made ready", () => {
  const now = Date.parse("2026-12-24T12:00:00.000Z");
  const later = "2026-12-28T09:00:00.000Z" as At;
  const fern = entry("t-aaaa1111bbbb", "quiet fern", "t-home", "builder", null);
  const snoozedBy = (holder: string, until: At): RosterEntry => ({
    ...fern,
    snooze: {
      kind: "snoozed",
      until,
      with: holder as TendyId,
      grewIn: "t-home" as TendyId,
    },
  });
  const own = snoozedBy(fern.id, later);
  expect([
    restsOnPersonsTime(own, now),
    restsOnPersonsTime(snoozedBy("t-home", later), now),
    restsOnPersonsTime(
      snoozedBy(fern.id, "2026-12-24T11:00:00.000Z" as At),
      now,
    ),
    restsOnPersonsTime(fern, now),
  ]).toEqual([true, false, false, false]);
});
