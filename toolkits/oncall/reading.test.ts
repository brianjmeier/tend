import { describe, expect, test } from "bun:test";

import type { Json, Tend } from "tend";
import { memoryStore } from "tend/testing";
import { isUnreadChanged, tellUnread } from "./unread";

import {
  ADA,
  answering,
  BILLING,
  doneOf,
  HOUR,
  incidentOf,
  KETTLE,
  lacking,
  looks,
  type Made,
  onShift,
  outcomes,
  pageOf,
  scheduleOf,
  setUp,
} from "./fixtures";
import oncall from "./index";
import { PLAN_MS, planOf } from "./shifts";

const LACKS = ["missing", "null"] as const;

const lists = (made: Made, ...rows: readonly Json[]): void => {
  made.stack.now.incidents = () => pageOf(rows, null);
};

const watching = (): Made => {
  const made = setUp();
  onShift(made);
  return made;
};

const started = (made: Made) => answering(made.g).map((one) => one.once);

const cards = (made: Made) =>
  made.g
    .record()
    .asks.filter((one) => one.key === "oncall unread")
    .map((one) => ({
      what: one.wants.kind === "look" ? one.wants.what : null,
      context: one.context,
    }));

const cardOf = (what: string, ...lines: readonly string[]) => ({
  what,
  context: [
    "No Agent was started for what is below: Better Stack listed it as open, but in a form On-call does not know. Better Stack pages you as before. Should On-call read one later, an Agent starts for it as for any other:",
    ...lines,
  ].join("\n"),
});

const UNREAD_41 = cardOf(
  "On-call could not read 1 open incident",
  "- Incident 41: attributes.started_at must be a time",
);

const checked = async (made: Made) =>
  doneOf(await made.home.call("oncall.check", {}))["betterStack"] as {
    readonly [field: string]: Json;
  };

describe("a real incident", () => {
  test.each(
    [
      "name",
      "cause",
      "url",
      "web_url",
      "team_id",
      "team_name",
      "shared",
    ].flatMap((field) => LACKS.map((how) => [field, how] as const)),
  )("whose %s is %s starts its Agent all the same", async (field, how) => {
    const made = watching();
    lists(
      made,
      lacking(incidentOf("41", KETTLE, made.g.clock.now()), field, how),
    );
    await looks(made.g, 2);
    expect([started(made), cards(made), await outcomes(made)]).toEqual([
      ["oncall 41"],
      [],
      ["settled"],
    ]);
  });

  test.each(LACKS)(
    "of another team starts an Agent when whether it was escalated here is %s, and none when it is known not to be",
    async (how) => {
      const made = watching();
      const at = made.g.clock.now();
      lists(
        made,
        lacking(incidentOf("41", BILLING, at), "shared", how),
        incidentOf("42", BILLING, at, { shared: false }),
      );
      await looks(made.g, 1);
      expect(started(made)).toEqual(["oncall 41"]);
    },
  );

  test.each(LACKS)(
    "that cannot be read, its start %s, leaves the others theirs, and the person is told once, also after they close the card and after a restart",
    async (how) => {
      const made = watching();
      const at = made.g.clock.now();
      lists(
        made,
        lacking(incidentOf("41", KETTLE, at), "started_at", how),
        incidentOf("42", KETTLE, at),
      );
      await looks(made.g, 1);
      expect([started(made), cards(made), await outcomes(made)]).toEqual([
        ["oncall 42"],
        [UNREAD_41],
        ["settled"],
      ]);
      const [card] = made.g
        .record()
        .asks.filter((one) => one.key === "oncall unread");
      await made.home.withdraw(card!.id, "");
      await looks(made.g, 2);
      made.g.restart();
      await looks(made.g, 2);
      expect([cards(made), await outcomes(made)]).toEqual([
        [UNREAD_41],
        ["settled"],
      ]);
    },
  );

  test("that cannot be read is told of when it comes beside one the person knows of, and gets its Agent once it reads", async () => {
    const made = watching();
    const at = made.g.clock.now();
    const unread = (id: string) =>
      incidentOf(id, KETTLE, at, { started_at: null });
    lists(made, unread("41"));
    await looks(made.g, 1);
    lists(made, unread("41"), { ...(unread("43") as object), id: 43 });
    await looks(made.g, 1);
    expect(cards(made)).toEqual([
      cardOf(
        "On-call could not read 2 open incident entries",
        "Entries without readable ids may overlap across teams; the number of distinct incidents is unknown.",
        "- Incident 41: attributes.started_at must be a time",
        "- An incident without an id On-call knows: id must be an id",
      ),
    ]);
    lists(made, incidentOf("41", KETTLE, at));
    await looks(made.g, 1);
    expect(started(made)).toEqual(["oncall 41"]);
  });
});

describe("the card of incidents that cannot be read", () => {
  const unstarted = (made: Made, ...ids: readonly string[]): void =>
    lists(
      made,
      ...ids.map((id) =>
        incidentOf(id, KETTLE, made.g.clock.now(), { started_at: null }),
      ),
    );

  const closed = async (made: Made): Promise<void> => {
    const card = made.g
      .record()
      .asks.filter((one) => one.key === "oncall unread")
      .at(-1);
    await made.home.withdraw(card!.id, "");
  };

  test("stays closed as they are resolved, and comes again for another one, also in place of the last", async () => {
    const made = watching();
    unstarted(made, "41", "43");
    await looks(made.g, 1);
    await closed(made);
    unstarted(made, "41");
    await looks(made.g, 1);
    expect(cards(made)).toHaveLength(1);
    unstarted(made, "44");
    await looks(made.g, 1);
    expect(cards(made).slice(1)).toEqual([
      cardOf(
        "On-call could not read 1 open incident",
        "- Incident 44: attributes.started_at must be a time",
      ),
    ]);
    await closed(made);
    lists(made);
    await looks(made.g, 1);
    expect(cards(made)).toHaveLength(2);
  });

  test("counts anonymous entries with identical errors and tells only increases", async () => {
    const made = watching();
    const anonymous = {
      ...(incidentOf("41", KETTLE, made.g.clock.now()) as object),
      id: null,
    };
    lists(made, anonymous, anonymous);
    await looks(made.g, 1);
    expect(cards(made)[0]?.what).toBe(
      "On-call could not read 2 open incident entries",
    );
    expect(cards(made)[0]?.context).toContain("distinct incidents");
    await closed(made);
    await looks(made.g, 2);
    made.g.restart();
    await looks(made.g, 1);
    expect(cards(made)).toHaveLength(1);
    lists(made, anonymous, anonymous, anonymous);
    await looks(made.g, 1);
    expect(cards(made).at(-1)?.what).toBe(
      "On-call could not read 3 open incident entries",
    );
    await closed(made);
    await looks(made.g, 2);
    lists(made, anonymous);
    await looks(made.g, 2);
    expect(cards(made)).toHaveLength(2);
    lists(made, anonymous, anonymous);
    await looks(made.g, 1);
    expect(cards(made)).toHaveLength(3);
    expect(started(made)).toEqual([]);
  });

  test("counts an identified malformed incident once across repeated entries", async () => {
    const made = watching();
    unstarted(made, "41", "41");
    await looks(made.g, 1);
    expect(cards(made)).toEqual([UNREAD_41]);
  });

  test("reads the previously stored lines and notices anonymous multiplicity growing", async () => {
    const made = watching();
    const anonymous = { incident: null, why: "id must be an id" };
    const identified = {
      incident: "41",
      why: "attributes.started_at must be a time",
    };
    const tend = {
      ...made.home,
      store: memoryStore(
        {
          unread: [
            "Incident 41: attributes.started_at must be a time",
            "An incident without an id On-call knows: id must be an id",
          ],
        },
        () => false,
      ),
    };
    expect(await isUnreadChanged(tend, [anonymous, identified])).toBe(false);
    await tellUnread(tend, [anonymous, identified]);
    expect(cards(made)).toEqual([]);
    expect(
      await isUnreadChanged(tend, [anonymous, identified, anonymous]),
    ).toBe(true);
    await tellUnread(tend, [anonymous, identified, anonymous]);
    expect(cards(made)[0]?.what).toBe(
      "On-call could not read 3 open incident entries",
    );
    expect(
      await isUnreadChanged(tend, [identified, anonymous, anonymous]),
    ).toBe(false);
  });

  test("keeps anonymous entries across overlapping teams without claiming distinct incidents", async () => {
    const made = watching();
    const at = made.g.clock.now();
    made.stack.now.schedules = () =>
      pageOf(
        [KETTLE, BILLING].map((team) =>
          scheduleOf(team, team, [
            { from: at - HOUR, to: at + HOUR, who: ADA },
          ]),
        ),
        null,
      );
    lists(
      made,
      { ...(incidentOf("41", KETTLE, at) as object), id: null },
      incidentOf("42", KETTLE, at, { started_at: null }),
    );
    await looks(made.g, 1);
    expect(cards(made)[0]?.what).toBe(
      "On-call could not read 3 open incident entries",
    );
    expect(cards(made)[0]?.context).toContain(
      "number of distinct incidents is unknown",
    );
    await closed(made);
    await looks(made.g, 2);
    expect(cards(made)).toHaveLength(1);
  });

  test("names none that has its Agent already", async () => {
    const made = watching();
    lists(made, incidentOf("41", KETTLE, made.g.clock.now()));
    await looks(made.g, 1);
    unstarted(made, "41");
    await looks(made.g, 1);
    expect([started(made), cards(made)]).toEqual([["oncall 41"], []]);
  });

  test("is shown at the next look where Tend could not show it", async () => {
    const made = watching();
    unstarted(made, "41");
    const watch = oncall.listens[0]!;
    const refusing: Tend = {
      ...made.home,
      show: async () => ({
        kind: "refused",
        refusal: { kind: { kind: "unreachable" }, why: "no" },
      }),
    };
    expect(
      await watch.then(refusing, await watch.when(refusing)),
    ).toMatchObject({ kind: "failed", refusal: { why: "no" } });
    await looks(made.g, 1);
    expect(cards(made)).toEqual([UNREAD_41]);
  });
});

describe("oncall.check", () => {
  test("reads the latest incidents of every team as the watch does, those resolved included, and names what it could not read", async () => {
    const made = watching();
    const at = made.g.clock.now();
    const resolved = {
      status: "Resolved",
      resolved_at: "2026-01-02T03:04:05Z",
    };
    lists(
      made,
      incidentOf("41", KETTLE, at - 90 * HOUR, resolved),
      incidentOf("40", BILLING, at - 99 * HOUR, {
        ...resolved,
        started_at: null,
      }),
    );
    expect((await checked(made))["latestIncidents"]).toEqual({
      reached: true,
      read: 1,
      unread: ["Incident 40: attributes.started_at must be a time"],
    });
    expect(made.g.world.http.sent().at(-1)).toMatchObject({
      method: "GET",
      url: "https://incidents.betterstack.com/api/v8/incidents?per_page=50&page=1",
    });
    expect([started(made), cards(made)]).toEqual([[], []]);
  });

  test("says that it read none where Better Stack holds none, and why where the token may not read them", async () => {
    const made = watching();
    expect((await checked(made))["latestIncidents"]).toEqual({
      reached: true,
      read: 0,
      unread: [],
    });
    made.stack.now.incidents = () => ({ status: 403, body: {} });
    expect(await checked(made)).toMatchObject({
      reached: true,
      latestIncidents: {
        reached: false,
        why: expect.stringContaining("may not read its incidents"),
      },
    });
  });
});

describe("a schedule", () => {
  test.each([false, true])(
    "one malformed schedule leaves readable schedules watching, across pages: %s",
    async (paged) => {
      const made = setUp();
      const at = made.g.clock.now();
      const good = scheduleOf("Kettle primary", KETTLE, [
        { from: at - HOUR, to: at + HOUR, who: ADA },
      ]);
      const bad = lacking(scheduleOf("Billing", BILLING, []), "shifts", "null");
      made.stack.now.schedules = (page) =>
        paged
          ? pageOf(page === 1 ? [bad] : [good], page === 1 ? "next" : null)
          : pageOf([bad, good], null);
      lists(made, incidentOf("41", KETTLE, at));
      await looks(made.g, 1);
      expect(started(made)).toEqual(["oncall 41"]);
      expect((await outcomes(made)).at(-1)).toContain(
        "Schedule 123: attributes.shifts",
      );
      const check = await checked(made);
      expect(check).toMatchObject({
        reached: true,
        onCallNow: true,
        forTeams: ["Kettle"],
        unreadSchedules: [
          expect.stringContaining("Schedule 123: attributes.shifts"),
        ],
        latestIncidents: { reached: true, read: 1 },
      });
      made.g.restart();
      await looks(made.g, 1);
      expect(started(made)).toEqual(["oncall 41"]);
      expect((await outcomes(made)).at(-1)).toContain(
        "Schedule 123: attributes.shifts",
      );
      made.stack.now.schedules = () => pageOf([good], null);
      lists(made, incidentOf("41", KETTLE, at), incidentOf("42", KETTLE, at));
      made.g.clock.advance(PLAN_MS);
      await looks(made.g, 1);
      expect(started(made)).toEqual(["oncall 41", "oncall 42"]);
      expect((await outcomes(made)).at(-1)).toBe("settled");
      expect((await checked(made))["unreadSchedules"]).toEqual([]);
    },
  );

  test("a cached plan from before unread schedules were kept still supplies its shifts", async () => {
    const made = setUp();
    const at = made.g.clock.now();
    const windows = [
      {
        startsAt: at - HOUR,
        endsAt: at + HOUR,
        team: KETTLE,
        teamName: "Kettle",
      },
    ];
    const store = memoryStore(
      { plan: { readAt: at, email: ADA, windows } },
      () => false,
    );
    made.stack.now.schedules = () => "unreachable";
    expect(await planOf({ ...made.home, store }, ADA)).toEqual({
      kind: "value",
      value: { readAt: at, email: ADA, windows, unread: [] },
    });
    expect(made.stack.asked()).toEqual([]);
  });

  test("unreadable schedules start nobody and keep the reason visible", async () => {
    const made = setUp();
    made.stack.now.schedules = () => pageOf([{}], null);
    lists(made, incidentOf("41", KETTLE, made.g.clock.now()));
    await looks(made.g, 1);
    expect(started(made)).toEqual([]);
    expect((await outcomes(made)).at(-1)).toContain("schedule");
    expect(await checked(made)).toMatchObject({
      reached: true,
      onCallNow: false,
      unreadSchedules: [
        expect.stringContaining("attributes must be an object"),
      ],
      latestIncidents: { reached: true, read: 1 },
    });
  });

  const scheduled = (
    made: Made,
    change: (row: Json) => Json,
    holidayUntil?: null,
  ): void => {
    const at = made.g.clock.now();
    made.stack.now.schedules = () =>
      pageOf(
        [
          change(
            scheduleOf("Kettle primary", KETTLE, [
              {
                from: at - HOUR,
                to: at + HOUR,
                who: ADA,
                ...(holidayUntil === undefined ? {} : { holidayUntil }),
              },
            ]),
          ),
        ],
        null,
      );
  };

  test.each(LACKS)(
    "whose name and team's name are %s is watched, and the check names its team by its id",
    async (how) => {
      const made = setUp();
      scheduled(made, (row) =>
        lacking(lacking(row, "name", how), "team_name", how),
      );
      lists(made, incidentOf("41", KETTLE, made.g.clock.now()));
      await looks(made.g, 1);
      expect(started(made)).toEqual(["oncall 41"]);
      expect(await checked(made)).toMatchObject({
        schedules: [{ name: "Primary", team: KETTLE }],
        forTeams: [KETTLE],
      });
    },
  );

  test.each([
    ["is on call where it says no holiday", undefined, ["oncall 41"]],
    ["is off for the shift where it says a holiday", null, []],
  ] as const)(
    "whose person has no end of a holiday %s",
    async (_name, holiday, expected) => {
      const made = setUp();
      scheduled(
        made,
        (row) =>
          JSON.parse(
            JSON.stringify(row).replace(',"holiday_ends_at":null', ""),
          ) as Json,
        holiday,
      );
      lists(made, incidentOf("41", KETTLE, made.g.clock.now()));
      await looks(made.g, 1);
      expect([started(made), await outcomes(made)]).toEqual([
        [...expected],
        expected.length === 0 ? [] : ["settled"],
      ]);
    },
  );
});
