import { describe, expect, test } from "bun:test";

import {
  CallId,
  RoleId,
  TendyId,
  type RoleInfo,
  type WorkState,
} from "../../protocol/src/index";
import {
  alertsCalling,
  asksCalling,
  callsOf,
  callsOnYouAt,
  faceIn,
  troubleOf,
} from "./calls";
import { fixture } from "./fake";
import {
  activityOf,
  boardOf,
  faceOf,
  offeredFirstOf,
  type Activity,
  type Face,
} from "./index";

const SINCE = "2026-11-11T11:00:00Z";

const OWED = {
  kind: "missed",
  owes: "garden.leaveResult",
  owedTo: "Juniper",
  failure: "it went idle again with no result after its reminder",
  at: "2026-12-14T09:00:00.000Z",
} as const;

describe("a face", () => {
  const NEEDS: Face = {
    state: "needs",
    dot: "you",
    pose: "attentive",
    word: "needs you",
  };
  const cases: readonly (readonly [string, WorkState, boolean, Face])[] = [
    [
      "working",
      { kind: "working", verb: "reading", silentFor: null },
      false,
      { state: "working", dot: "none", pose: "working", word: "working" },
    ],
    [
      "waiting on the person, with a call on them",
      { kind: "waitingOnYou", ask: CallId.spelled("ask-1"), since: SINCE },
      true,
      NEEDS,
    ],
    [
      "waiting on the person, its ask gone",
      { kind: "waitingOnYou", ask: CallId.spelled("ask-1"), since: SINCE },
      false,
      { state: "idle", dot: "none", pose: "quiet", word: "idle" },
    ],
    [
      "choosing a machine, with a call on the person",
      { kind: "chooses", to: "devbox" },
      true,
      NEEDS,
    ],
    [
      "working but quiet under an hour",
      { kind: "working", verb: "working", silentFor: 18 * 60_000 },
      false,
      {
        state: "working",
        dot: "none",
        pose: "working",
        word: "working · quiet 18 min",
      },
    ],
    [
      "working but quiet for hours",
      { kind: "working", verb: "working", silentFor: 150 * 60_000 },
      false,
      {
        state: "working",
        dot: "none",
        pose: "working",
        word: "working · quiet 2 h",
      },
    ],
    [
      "owing a result after a reminder",
      OWED,
      false,
      {
        state: "idle",
        dot: "stall",
        pose: "quiet",
        word: "Stalled · owes garden.leaveResult to Juniper · it went idle again with no result after its reminder",
      },
    ],
    ["owing a result, with a call on the person", OWED, true, NEEDS],
    [
      "waiting for a step",
      { kind: "waits", forStep: "spec" },
      false,
      { state: "idle", dot: "none", pose: "quiet", word: "waits for spec" },
    ],
    [
      "idle",
      { kind: "idle" },
      false,
      { state: "idle", dot: "none", pose: "quiet", word: "idle" },
    ],
    ["idle, with an ask it went ahead on", { kind: "idle" }, true, NEEDS],
    [
      "stopped by the daemon",
      { kind: "stoppedByDaemon", revival: { kind: "untried" } },
      false,
      {
        state: "idle",
        dot: "none",
        pose: "quiet",
        word: "interrupted by a restart",
      },
    ],
    [
      "stopped by the daemon, its revival refused, Automations off",
      {
        kind: "stoppedByDaemon",
        revival: { kind: "refused", why: "its role is gone" },
      },
      false,
      {
        state: "idle",
        dot: "none",
        pose: "quiet",
        word: "not revived after a restart",
      },
    ],
    [
      "stopped by the daemon, its revival refused, calling on the person",
      {
        kind: "stoppedByDaemon",
        revival: { kind: "refused", why: "its role is gone" },
      },
      true,
      NEEDS,
    ],
    [
      "held for an agent",
      { kind: "held", until: { kind: "checking" } },
      false,
      {
        state: "idle",
        dot: "none",
        pose: "quiet",
        word: "waiting for an agent",
      },
    ],
  ];

  cases.forEach(([name, state, calls, face]) => {
    test(`resolves ${name}`, () => {
      expect(faceOf(state, calls)).toEqual(face);
    });
  });
});

describe("what a Tendy is doing", () => {
  const of = (id: string) => activityOf(fixture(), TendyId.spelled(id));

  test("a turn in flight is working however quiet, a Tendy stalled on its result, held or cut is stuck, and every other is resting", () => {
    expect([
      of("t-moss"),
      of("t-ember"),
      of("t-dusk-otter"),
      of("t-quiet-heron"),
      of("t-tidal-wren"),
    ]).toEqual(["working", "stuck", "resting", "resting", "resting"]);
    const turned = (state: WorkState): Activity => {
      const data = fixture();
      const otter = TendyId.spelled("t-dusk-otter");
      return activityOf(
        {
          tendies: data.tendies.map((tendy) =>
            tendy.id === otter ? { ...tendy, state } : tendy,
          ),
        },
        otter,
      );
    };
    expect([
      turned({ kind: "working", verb: "working", silentFor: 18 * 60_000 }),
      turned({ ...OWED, owedTo: null }),
      turned({ kind: "held", until: { kind: "checking" } }),
      turned({ kind: "stoppedByDaemon", revival: { kind: "untried" } }),
      turned({ kind: "waits", forStep: "Fern" }),
    ]).toEqual(["working", "stuck", "stuck", "stuck", "resting"]);
  });

  test("a Tendy whose helper is at work is working, whatever it is itself", () => {
    expect([of("t-fern"), of("t-reed")]).toEqual(["working", "resting"]);
  });
});

describe("the role Start a Tendy offers first", () => {
  const role = (
    id: string,
    offeredFirst: boolean,
    pickable: boolean,
  ): RoleInfo => ({
    id: RoleId.spelled(id),
    name: id,
    palette: "role-1",
    offeredFirst,
    pickable,
    worksIn: "folder",
  });

  test("is the one pickable role that says so, wherever it sits; none is offered first when no pickable role says it, or when two do", () => {
    expect([
      offeredFirstOf([
        role("fixer", false, true),
        role("planner", true, true),
        role("reviewer", false, true),
      ]),
      offeredFirstOf([
        role("planner", true, false),
        role("fixer", false, true),
      ]),
      offeredFirstOf([
        role("planner", true, true),
        role("builder", true, true),
      ]),
      offeredFirstOf([]),
    ]).toEqual([RoleId.spelled("planner"), null, null, null]);
  });
});

describe("the board a subject opens", () => {
  const data = fixture();

  test("Home opens the board of the one Tendy with no parent", () => {
    expect(boardOf(data, { kind: "home" })).toBe(
      data.tendies.find((tendy) => tendy.parent === null)!.board,
    );
  });

  test("a Tendy opens its own board", () => {
    const tendy = data.tendies[1]!;
    expect(boardOf(data, { kind: "tendy", tendy: tendy.id })).toBe(tendy.board);
  });

  test("a Tendy the data does not hold, and Settings, open nothing", () => {
    expect(
      boardOf(data, { kind: "tendy", tendy: TendyId.spelled("t-gone") }),
    ).toBeNull();
    expect(boardOf(data, { kind: "settings" })).toBeNull();
  });
});

describe("what asks for the person's attention", () => {
  const otter = TendyId.spelled("t-dusk-otter");
  const moss = TendyId.spelled("t-moss");
  const as = (state: WorkState, muted = false) => {
    const data = fixture();
    return {
      ...data,
      tendies: data.tendies.map((tendy) =>
        tendy.id === otter ? { ...tendy, state } : tendy,
      ),
      snoozes: muted
        ? [{ garden: moss, until: "2026-11-14T12:00:00.000Z" }]
        : data.snoozes,
    };
  };
  const calledFor = (state: WorkState, muted = false) => {
    const data = as(state, muted);
    const tendy = data.tendies.find((one) => one.id === otter)!;
    return [
      callsOnYouAt(data, tendy),
      asksCalling(data).length,
      alertsCalling(data).filter((one) => one.from === otter).length,
      faceIn(data, tendy).dot,
      activityOf(data, otter),
    ];
  };

  test("a quiet wait and a stall owed to a Tendy call on nobody and alert nobody; a stall no Tendy is told of calls on the person and alerts once, with no new ask", () => {
    const asks = asksCalling(fixture()).length;
    const alerts = alertsCalling(fixture()).filter(
      (one) => one.from === otter,
    ).length;
    expect([
      calledFor({ kind: "waits", forStep: "Fern" }),
      calledFor(OWED),
      calledFor({ ...OWED, owedTo: null }),
    ]).toEqual([
      [false, asks, alerts, "none", "resting"],
      [false, asks, alerts, "stall", "stuck"],
      [true, asks, alerts + 1, "you", "stuck"],
    ]);
  });

  test("a stall no Tendy is told of in a muted garden calls on nobody and alerts nobody, and still shows its stall", () => {
    const data = as({ ...OWED, owedTo: null }, true);
    const tendy = data.tendies.find((one) => one.id === otter)!;
    expect([
      calledFor({ ...OWED, owedTo: null }, true),
      faceIn(data, tendy).word,
    ]).toEqual([
      [false, asksCalling(data).length, 0, "stall", "stuck"],
      "Stalled · owes garden.leaveResult · it went idle again with no result after its reminder",
    ]);
  });

  test("each trouble on a Tendy is one call Tend raised for it, after its asks, named by the Tendy and its trouble and dated when it began", () => {
    const troublesOf = (data: ReturnType<typeof fixture>, id: TendyId) => {
      const tendy = data.tendies.find((one) => one.id === id)!;
      return callsOf(data, tendy)
        .filter((call) => call.wants.kind === "trouble")
        .map((call) => [
          call.id,
          call.askedBy,
          call.from,
          call.raisedAt,
          troubleOf(call),
        ]);
    };
    const reed = TendyId.spelled("t-reed");
    const refused = fixture().waiting.find((one) => one.refused !== null)!;
    const stalled = { ...OWED, owedTo: null };
    expect([
      troublesOf(as(stalled), otter),
      troublesOf(as({ kind: "chooses", to: "devbox" }), otter)[0]!.slice(0, 3),
      troublesOf(fixture(), reed),
    ]).toEqual([
      [
        [
          `trouble-${otter}-stalled`,
          "tend",
          otter,
          stalled.at,
          { kind: "stalled", state: stalled },
        ],
      ],
      [`trouble-${otter}-chooses`, "tend", otter],
      [
        [
          `trouble-${reed}-refused-${refused.id}`,
          "tend",
          reed,
          refused.at,
          {
            kind: "refused",
            call: refused,
            why: "Thistle has ended on devbox",
          },
        ],
      ],
    ]);
  });
});
