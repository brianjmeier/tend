import { describe, expect, test } from "bun:test";
import {
  ITS_RESULT,
  CallId,
  GARDENER,
  RoleId,
  TendyId,
  type TendyId as Tendy,
  type WorkState,
} from "../../../../packages/protocol/src/index";
import { ToolkitId } from "../../../../packages/tend/src/ids";
import {
  personsTimeWords,
  type RosterEntry,
} from "../../../../packages/tend/src/ports";
import { firstRound, obligationsOnly, type Finishing } from "./finishing";
import {
  excusesObligation,
  excusesResult,
  restsOn,
  type Rests,
  restState,
  type Approving,
  type RestPorts,
} from "./rests";

const LEAD = TendyId.spelled("t-lead");
const CHILD = TendyId.spelled("t-child");

const AT = Date.parse("2026-12-24T12:00:00.000Z");

const HOUR = 3_600_000;

const SHELF = ToolkitId.spelled("shelf");

const LID_WORK = { toolkit: ToolkitId.spelled("chores"), key: "lid" };

const NAMES: Readonly<Record<string, string>> = {
  [LEAD]: "fern",
  [CHILD]: "moss",
};

const entryOf = (id: Tendy): RosterEntry => ({
  id,
  name: NAMES[id]!,
  role: id === LEAD ? GARDENER : RoleId.spelled("builder"),
  parent: id === LEAD ? null : LEAD,
  machine: "local" as RosterEntry["machine"],
  worktree: null,
  state: { kind: "idle" },
  helping: null,
  reach: "all",
  kept: { kind: "none" },
  turns: 1,
  result: null,
  runsOn: null,
  snooze: { kind: "awake" },
  owing: "nothing",
  generation: 0,
  stall: null,
});

const WORKING: WorkState = {
  kind: "working",
  verb: "working",
  silentFor: null,
};

type Shape = {
  readonly own?: ReadonlyMap<Tendy, WorkState>;
  readonly background?: Tendy;
  readonly approving?: ReadonlyMap<Tendy, Approving>;
  readonly parts?: ReadonlyMap<Tendy, Finishing>;
  readonly unheld?: boolean;
  readonly snoozed?: { readonly until: number; readonly with: Tendy };
};

const portsOf = (shape: Shape): RestPorts => ({
  entry: (tendy) =>
    tendy === LEAD && shape.snoozed !== undefined
      ? {
          ...entryOf(tendy),
          snooze: {
            kind: "snoozed",
            until: new Date(shape.snoozed.until).toISOString(),
            with: shape.snoozed.with,
            grewIn: LEAD,
          },
        }
      : entryOf(tendy),
  own: (tendy) => shape.own?.get(tendy) ?? null,
  background: (tendy) => shape.background === tendy,
  approving: (tendy) => shape.approving?.get(tendy) ?? null,
  started: (tendy) =>
    [...(shape.parts ?? new Map()).entries()]
      .filter(([, part]) => part.starter === tendy)
      .map(([id]) => id),
  holder: () => (shape.unheld === true ? "unheld" : "held"),
  when: (until) => `until ${until}`,
  now: () => AT,
});

const restsIn = (shape: Shape, lead: Finishing) =>
  restsOn(portsOf(shape))(LEAD, (tendy) =>
    tendy === LEAD ? lead : (shape.parts?.get(tendy) ?? "none"),
  );

const firstOf = (rests: Rests) => rests.on[0]?.kind ?? "nothing";

const OWES: Finishing = firstRound(null, null, {
  kind: "start",
  by: { kind: "person" },
});

const promising = (words: string, until: number): Finishing => ({
  ...obligationsOnly(),
  promised: [
    {
      toolkit: SHELF,
      key: words,
      words,
      until: new Date(until).toISOString(),
      excuses: "everything",
    },
  ],
});

const ASKED: Approving = {
  ask: CallId.spelled("c-proposal"),
  since: "2026-12-24T11:00:00.000Z",
};

const CHILD_OWES: Finishing = firstRound(LEAD, null, {
  kind: "start",
  by: { kind: "tendy", tendy: LEAD },
});

describe("what a Tendy rests on is one record: its state names it and finishing excuses by it", () => {
  test("each rest the Tendy has reads as a wait in its state and excuses the result it owes; with none it reads nothing and excuses nothing", () => {
    const cases: readonly [string, Shape, WorkState | null][] = [
      ["nothing", {}, null],
      ["its own work", { own: new Map([[LEAD, WORKING]]) }, WORKING],
      [
        "a Tendy it started",
        { parts: new Map([[CHILD, CHILD_OWES]]) },
        { kind: "waits", forStep: "moss" },
      ],
      [
        "a toolkit's promise",
        { parts: new Map([[LEAD, promising("its jam", AT + 1)]]) },
        { kind: "waits", forStep: "its jam" },
      ],
      [
        "the person's approval",
        { approving: new Map([[LEAD, ASKED]]) },
        { kind: "waitingOnYou", ...ASKED },
      ],
      [
        "the time the person gave",
        { snoozed: { until: AT + HOUR, with: LEAD } },
        {
          kind: "waits",
          forStep: personsTimeWords(
            `until ${new Date(AT + HOUR).toISOString()}`,
          ),
        },
      ],
    ];
    const read = cases.map(([what, shape]) => {
      const rests = restsIn(shape, shape.parts?.get(LEAD) ?? OWES);
      return [what, restState(rests, null), excusesResult(rests)];
    });
    expect(read).toEqual(
      cases.map(([what, , state]) => [what, state, state !== null]),
    );
  });

  test("a peer result excuses only the result the waiter owes, like a child it started", () => {
    const rests = restsIn(
      {},
      { ...OWES, peers: [{ peer: CHILD, name: "moss", after: null }] },
    );
    expect(restState(rests, null)).toEqual({
      kind: "waits",
      forStep: "moss’s result",
    });
    expect(excusesResult(rests)).toBe(true);
    expect(excusesObligation(rests, LID_WORK)).toBe(false);
  });

  test("each rest names its kind, an unanswered proposal before a promise, and a stall shows over a promise, an approval or the person's time but not over its own work or a Tendy it started", () => {
    const stall: WorkState = {
      kind: "missed",
      owes: ITS_RESULT,
      owedTo: null,
      failure: "it went idle again after its reminder",
      at: "2026-12-24T11:00:00.000Z",
    };
    const shapes: readonly [Shape, Finishing][] = [
      [{}, OWES],
      [{ own: new Map([[LEAD, WORKING]]) }, OWES],
      [{ parts: new Map([[CHILD, CHILD_OWES]]) }, OWES],
      [{}, promising("its jam", AT + 1)],
      [{ approving: new Map([[LEAD, ASKED]]) }, OWES],
      [{ snoozed: { until: AT + HOUR, with: LEAD } }, OWES],
      [{ approving: new Map([[LEAD, ASKED]]) }, promising("its jam", AT + 1)],
    ];
    expect(
      shapes.map(([shape, lead]) => {
        const rests = restsIn(shape, lead);
        return [firstOf(rests), restState(rests, stall)?.kind ?? null];
      }),
    ).toEqual([
      ["nothing", "missed"],
      ["own", "working"],
      ["results", "waits"],
      ["promised", "missed"],
      ["approval", "missed"],
      ["snoozed", "missed"],
      ["approval", "missed"],
    ]);
  });

  test("a promise of a lease being made ready, beside any other promise, reads and excuses as a promise", () => {
    const lease: Finishing = {
      ...promising("its jam", AT + 1),
      promised: [
        ...promising("its jam", AT + 1).promised,
        {
          toolkit: ToolkitId.spelled("databases"),
          key: "lease",
          words: "its database",
          until: new Date(AT + 1).toISOString(),
          excuses: "everything",
        },
      ],
    };
    const rests = restsIn({}, lease);
    expect([
      firstOf(rests),
      restState(rests, null),
      excusesResult(rests),
      excusesObligation(rests, LID_WORK),
    ]).toEqual([
      "promised",
      { kind: "waits", forStep: "its jam and its database" },
      true,
      true,
    ]);
  });

  test("two promises in the same words read once", () => {
    const [jam] = promising("its jam", AT + 1).promised;
    const twice = { ...OWES, promised: [jam!, { ...jam!, key: "other" }] };
    expect(restState(restsIn({}, twice), null)).toEqual({
      kind: "waits",
      forStep: "its jam",
    });
  });

  test("a current command queue promise reads as waiting over an earlier missed result", () => {
    const stall: WorkState = {
      kind: "missed",
      owes: ITS_RESULT,
      owedTo: null,
      failure: "it went idle again after its reminder",
      at: "2026-12-24T11:00:00.000Z",
    };
    const promised = promising("its turn to run a heavy command", AT + HOUR);
    const queued = {
      ...promised,
      promised: promised.promised.map((one) => ({
        ...one,
        toolkit: ToolkitId.spelled("resources"),
        key: "turn",
      })),
    };
    expect(restState(restsIn({}, queued), stall)).toEqual({
      kind: "waits",
      forStep: "its turn to run a heavy command",
    });
    expect(restState(restsIn({ unheld: true }, queued), stall)).toEqual(stall);
  });

  test("a garden snoozed by another, or past the time the person gave, is no rest; only its own garden's snooze holds work a toolkit gave, past its time too", () => {
    const byOther = restsIn(
      { snoozed: { until: AT + HOUR, with: CHILD } },
      OWES,
    );
    const past = restsIn({ snoozed: { until: AT - 1, with: LEAD } }, OWES);
    expect([
      [
        firstOf(byOther),
        excusesResult(byOther),
        excusesObligation(byOther, LID_WORK),
      ],
      [firstOf(past), excusesResult(past), excusesObligation(past, LID_WORK)],
    ]).toEqual([
      ["nothing", false, false],
      ["nothing", false, true],
    ]);
  });

  test("a promise run out or from a toolkit the Tendy does not hold is no rest, and is told as what will not come", () => {
    const ranOut = restsIn({}, promising("its jam", AT));
    const unheld = restsIn({ unheld: true }, promising("its lid", AT + 1));
    expect([
      restState(ranOut, null),
      ranOut.unkept.map((one) => one.why),
      restState(unheld, null),
      unheld.unkept.map((one) => one.why),
    ]).toEqual([null, ["ranOut"], null, ["unheld"]]);
  });

  test("only a toolkit's promise excuses work a toolkit gave under its own key; one that excuses the result alone, its own work and a Tendy it started do not", () => {
    const busy = restsIn(
      {
        own: new Map([[LEAD, WORKING]]),
        parts: new Map([[CHILD, CHILD_OWES]]),
      },
      OWES,
    );
    const promised = promising("its jam", AT + 1);
    const resultOnly = restsIn(
      {},
      {
        ...promised,
        promised: promised.promised.map((one) => ({
          ...one,
          excuses: "result",
        })),
      },
    );
    expect([
      excusesObligation(busy, LID_WORK),
      excusesObligation(restsIn({}, promised), LID_WORK),
      excusesObligation(resultOnly, LID_WORK),
      excusesResult(resultOnly),
    ]).toEqual([false, true, false, true]);
  });

  test("a Tendy it started that a restart stopped and could not revive is no rest", () => {
    const stopped: WorkState = {
      kind: "stoppedByDaemon",
      revival: { kind: "refused", why: "its program is gone" },
    };
    const rests = restsIn(
      {
        own: new Map([[CHILD, stopped]]),
        parts: new Map([[CHILD, CHILD_OWES]]),
      },
      OWES,
    );
    expect(restState(rests, null)).toBeNull();
  });

  test("it is at work in its own turn and while its background work runs, also when it waits on the person meanwhile, and never while it only waits, the Tendy it waits for at work or not", () => {
    const asks: WorkState = { kind: "waitingOnYou", ...ASKED };
    const waits: WorkState = { kind: "waits", forStep: "a free turn" };
    const own = (state: WorkState): Shape => ({
      own: new Map([[LEAD, state]]),
    });
    const atWork = (shape: Shape, lead: Finishing = OWES): boolean =>
      restsIn(shape, lead).atWork;
    expect([
      atWork(own(WORKING)),
      atWork({ background: LEAD }),
      atWork({ ...own(asks), background: LEAD }),
    ]).toEqual([true, true, true]);
    expect([
      atWork({}),
      atWork(own(asks)),
      atWork(own(waits)),
      atWork({ approving: new Map([[LEAD, ASKED]]) }),
      atWork({ snoozed: { until: AT + HOUR, with: LEAD } }),
      atWork({}, promising("its jam", AT + 1)),
      atWork({
        own: new Map([[CHILD, WORKING]]),
        background: CHILD,
        parts: new Map([[CHILD, CHILD_OWES]]),
      }),
    ]).toEqual([false, false, false, false, false, false, false]);
  });
});
