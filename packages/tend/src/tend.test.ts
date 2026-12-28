import { describe, expect, test } from "bun:test";

import {
  BuildId,
  RegionId,
  RoleId,
  TendyId,
  type Answer,
  type Json,
  type Pressed,
  type ReportedGroup,
} from "../../protocol/src/index";
import { fakeWorld } from "../../world/src/fake";
import {
  FROM_UNKNOWN,
  localMachine,
  parseBranch,
  parseRefName,
  type Branch,
  type CommitId,
  type RefName,
} from "../../world/src/index";
import { done, doneAll, refused } from "./answers";
import { LANDED_BY_ITS_TENDY, PERSON_LANDS_NOTHING } from "./land";
import { ListenerId, ToolkitId } from "./ids";
import { personCaller, toolkitCaller, type Caller, type MadeBy } from "./ports";
import { REPOSITORY_BY_A_TENDY } from "./repository";
import type { Trouble } from "./trouble";
import {
  COMPACTED_BY_ITS_TENDY,
  FORKED_BY_ITS_TENDY,
  SENT_BY_ITS_TENDY,
  NAME_PROPOSED_BY_ITS_TENDY,
  noWorktreeWords,
  PROMISE_WITHIN,
  PERSON_HOLDS_NO_WORKTREE,
  PROPOSED_BY_ITS_TENDY,
  RESULT_LEFT_BY_ITS_TENDY,
  ROLE_TAKEN_BY_ITS_TENDY,
  STANDING_SET_BY_ITS_TENDY,
  TROUBLE_SHOWN_BY_ITS_TOOLKIT,
} from "./tend";
import {
  DESCRIBED_BY_ITS_TENDY,
  ERASED_BY_ITS_TENDY,
  PLACED_BY_ITS_TENDY,
} from "./tend";
import {
  BLANK_COMMAND,
  fetchAddressWords,
  FETCHED_BY_ITS_TENDY,
  RUN_BY_ITS_TENDY,
} from "./tend";
import {
  GIVEN_BY_A_TENDY,
  openTend,
  parsePlace,
  PLACES,
  placeWords,
  PROXIED_BY_A_TOOLKIT,
  TROUBLES_BY_A_TOOLKIT,
  type Host,
  type Store,
  type Tend,
} from "./tend";

const AT_HEAD = {
  branch: "main" as Branch,
  head: "00000000000000000000000000000000000000a1" as CommitId,
};

describe("a start's place", () => {
  test("reads inside and beside, and nothing else", () => {
    expect([...PLACES, "Inside", "below", ""].map(parsePlace)).toEqual([
      "inside",
      "beside",
      null,
      null,
      null,
    ]);
  });

  test("words for a place that is neither name both", () => {
    expect(placeWords("below")).toBe(
      'a start\'s place is inside or beside, not "below": inside starts the Tendy in your own garden, beside starts it next to you in the garden you stand in',
    );
  });

  test("a start names every field of the form's input: one without its parent, or in the old role, brief and place, does not compile", () => {
    const unplaced = (tend: Tend) => [
      // @ts-expect-error
      tend.start({
        role: "planner",
        name: null,
        brief: "Plan the week.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
      }),
      // @ts-expect-error
      tend.start("planner", "Plan the week.", "inside"),
    ];
    expect(typeof unplaced).toBe("function");
  });
});

describe("a Tend", () => {
  test("takes a role for its caller alone: takeRole names a role and no Tendy", () => {
    const another = (tend: Tend) =>
      // @ts-expect-error
      tend.takeRole("fixer", "t-other");
    expect(typeof another).toBe("function");
  });

  test("leaves a result for its caller alone: leaveResult names an outcome and words and no Tendy", () => {
    const another = (tend: Tend) =>
      // @ts-expect-error
      tend.leaveResult("approved", "fine", "t-other");
    expect(typeof another).toBe("function");
  });

  test("hands no work to a role: there is no handOff to call", () => {
    const handing = (tend: Tend) =>
      // @ts-expect-error
      tend.handOff("reviewer", {
        title: "Review the shelf",
        brief: "Read it.",
        report: null,
      });
    expect(typeof handing).toBe("function");
  });
});

describe("a verb only a Tendy may ask", () => {
  const TENDY = TendyId.spelled("t-fern");
  const store: Store = {
    get: async () => null,
    put: async () => ({ kind: "written" }),
    remove: async () => ({ kind: "written" }),
    keys: async () => [],
    update: async () => ({ kind: "written" }),
    transact: async () => ({ kind: "written" }),
  };
  const host = new Proxy({} as Host, {
    get: (_target, verb) => () => {
      throw new Error(`${String(verb)} reached the host`);
    },
  });
  const supervisor: Caller = {
    kind: "supervisor",
    who: { kind: "tend" },
    toolkit: ToolkitId.spelled("safety"),
    owner: TENDY,
    covers: "owner",
    role: null,
    garden: TENDY,
  };
  const callers: readonly Caller[] = [
    supervisor,
    toolkitCaller(TENDY),
    personCaller(TENDY),
  ];
  const opened = (caller: Caller): Tend =>
    openTend({
      host,
      caller,
      madeBy: { kind: "caller" },
      machine: localMachine(),
      build: BuildId.spelled("test.1"),
      builtFrom: FROM_UNKNOWN,
      world: fakeWorld(0).world,
      folders: "/under/toolkits",
      store,
      toolkit: ToolkitId.spelled("shelf"),
    }).tend;
  const refusedOf = (answer: Answer): string =>
    answer.kind === "refused"
      ? `${answer.refusal.kind.kind}: ${answer.refusal.why}`
      : answer.kind;
  const denied = (words: string) => (): string => `denied: ${words}`;
  const worktreeWords =
    (person: string) =>
    (kind: Caller["kind"]): string =>
      `invalid: ${kind === "person" ? person : noWorktreeWords(kind)}`;
  const landWords = (kind: Caller["kind"]): string =>
    `invalid: ${kind === "person" ? PERSON_LANDS_NOTHING : LANDED_BY_ITS_TENDY}`;
  const edge = {
    to: parseRefName("refs/heads/feature/edge") as RefName,
    lease: null,
  };
  const shelfTrouble: Trouble = {
    key: "shelf",
    holdsUp: "the shelf",
    context: "The shelf is stuck.",
    questions: [
      {
        question: "Unstick it?",
        options: [
          {
            label: "Unstick it",
            consequence: "The shelf moves.",
            lean: true,
            whole: null,
            call: null,
          },
        ],
        several: false,
      },
    ],
    wait: { kind: "blocks" },
    answerBy: "2030-01-01T00:00:00.000Z",
  };
  const verbs: readonly (readonly [
    string,
    (tend: Tend) => Promise<Answer>,
    (kind: Caller["kind"]) => string,
  ])[] = [
    [
      "takeRole",
      (tend) => tend.takeRole("fixer"),
      denied(ROLE_TAKEN_BY_ITS_TENDY),
    ],
    [
      "changeRole",
      (tend) => tend.changeRole(TENDY, "fixer"),
      denied(ROLE_TAKEN_BY_ITS_TENDY),
    ],
    [
      "leaveResult",
      (tend) => tend.leaveResult("approved", "fine"),
      denied(RESULT_LEFT_BY_ITS_TENDY),
    ],
    [
      "proposeName",
      (tend) => tend.proposeName("Fern"),
      denied(NAME_PROPOSED_BY_ITS_TENDY),
    ],
    [
      "stand",
      (tend) => tend.stand("building the shelf"),
      denied(STANDING_SET_BY_ITS_TENDY),
    ],
    [
      "compact",
      (tend) => tend.compact("the shelf is built"),
      denied(COMPACTED_BY_ITS_TENDY),
    ],
    [
      "repositories",
      (tend) => tend.repositories(),
      denied(REPOSITORY_BY_A_TENDY),
    ],
    [
      "chooseRepository own",
      (tend) => tend.chooseRepository("own", "https://example.com/o/shed.git"),
      denied(REPOSITORY_BY_A_TENDY),
    ],
    [
      "chooseRepository",
      (tend) => tend.chooseRepository(TENDY, "https://example.com/o/shed.git"),
      denied(REPOSITORY_BY_A_TENDY),
    ],
    [
      "startForked",
      (tend) => tend.startForked("fixer", "Fix the shelf.", "inside", null),
      denied(FORKED_BY_ITS_TENDY),
    ],
    [
      "sendCards",
      (tend) => tend.sendCards(TENDY, ["plan"], "Look."),
      denied(SENT_BY_ITS_TENDY),
    ],
    [
      "trouble",
      (tend) => tend.trouble(shelfTrouble),
      denied(TROUBLE_SHOWN_BY_ITS_TOOLKIT),
    ],
    [
      "propose",
      (tend) => tend.propose({ kind: "remove", region: "shelf" }),
      denied(PROPOSED_BY_ITS_TENDY),
    ],
    [
      "give",
      (tend) => tend.give("/work/sheet.csv", null),
      denied(GIVEN_BY_A_TENDY),
    ],
    ["run", (tend) => tend.run("git log"), denied(RUN_BY_ITS_TENDY)],
    [
      "fetch",
      (tend) => tend.fetch("https://example.com/x"),
      denied(FETCHED_BY_ITS_TENDY),
    ],
    [
      "push",
      (tend) => tend.push(edge),
      worktreeWords(PERSON_HOLDS_NO_WORKTREE),
    ],
    [
      "squash",
      (tend) =>
        tend.squash(parseBranch("main") as Branch, "Squashed.", AT_HEAD),
      worktreeWords(PERSON_HOLDS_NO_WORKTREE),
    ],
    [
      "rebase",
      (tend) => tend.rebase(parseBranch("main") as Branch, AT_HEAD),
      worktreeWords(PERSON_HOLDS_NO_WORKTREE),
    ],
    ["land", (tend) => tend.land(), landWords],
  ];

  test("is refused in its own words to a supervisor, a toolkit's own hand and the person, and never reaches the host", async () => {
    const asked = await Promise.all(
      verbs.flatMap(([verb, ask]) =>
        callers.map(async (caller) => [
          verb,
          caller.kind,
          await Promise.resolve(caller)
            .then((one) => ask(opened(one)))
            .then(refusedOf, (error: Error) => error.message),
        ]),
      ),
    );
    expect(asked).toEqual(
      verbs.flatMap(([verb, , words]) =>
        callers.map((caller) => [verb, caller.kind, words(caller.kind)]),
      ),
    );
  });
});

describe("a promise's time limit", () => {
  const TENDY = TendyId.spelled("t-fern");
  const DAY = 24 * 60 * 60_000;
  const store: Store = {
    get: async () => null,
    put: async () => ({ kind: "written" }),
    remove: async () => ({ kind: "written" }),
    keys: async () => [],
    update: async () => ({ kind: "written" }),
    transact: async () => ({ kind: "written" }),
  };
  const host = new Proxy({} as Host, {
    get: (_target, verb) =>
      verb === "promise"
        ? async () => done("promised", TENDY)
        : () => {
            throw new Error(`${String(verb)} reached the host`);
          },
  });
  const tend = openTend({
    host,
    caller: toolkitCaller(TENDY),
    madeBy: { kind: "caller" },
    machine: localMachine(),
    build: BuildId.spelled("test.1"),
    builtFrom: FROM_UNKNOWN,
    world: fakeWorld(0).world,
    folders: "/under/toolkits",
    store,
    toolkit: ToolkitId.spelled("shelf"),
  }).tend;

  test("is a whole number of milliseconds above zero and at most 24 days, so no timer overflows; any other is refused in its words before the host hears it", async () => {
    const asked = await Promise.all(
      [0, -1, 1.5, 25 * DAY, 24 * DAY, 60_000].map(async (within) => {
        const answer = await tend.promise(TENDY, "jam", "its jam", within);
        return answer.kind === "refused" ? answer.refusal.why : answer.kind;
      }),
    );
    expect(asked).toEqual([
      PROMISE_WITHIN,
      PROMISE_WITHIN,
      PROMISE_WITHIN,
      PROMISE_WITHIN,
      "done",
      "done",
    ]);
  });
});

describe("a give", () => {
  const TENDY = TendyId.spelled("t-quiet-heron");
  const ROLE = RoleId.spelled("builder");
  const store: Store = {
    get: async () => null,
    put: async () => ({ kind: "written" }),
    remove: async () => ({ kind: "written" }),
    keys: async () => [],
    update: async () => ({ kind: "written" }),
    transact: async () => ({ kind: "written" }),
  };
  const asked: string[] = [];
  const host = new Proxy({} as Host, {
    get:
      (_target, verb) =>
      (_tend: Tend, _by: TendyId, path: string, label: string | null) => {
        asked.push(`${String(verb)} ${path} ${String(label)}`);
        return Promise.resolve(
          doneAll({ id: "g-1", name: "sheet.csv", bytes: 4 }),
        );
      },
  });
  const tendy: Caller = {
    kind: "tendy",
    who: { kind: "tendy", tendy: TENDY },
    role: ROLE,
    garden: TENDY,
  };
  const opened = (caller: Caller, madeBy: MadeBy): Tend =>
    openTend({
      host,
      caller,
      madeBy,
      machine: localMachine(),
      build: BuildId.spelled("test.1"),
      builtFrom: FROM_UNKNOWN,
      world: fakeWorld(0).world,
      folders: "/under/toolkits",
      store,
      toolkit: null,
    }).tend;

  test("is a Tendy's, in its own call or its own listener, as a press of a card it drew is: the person's own call and a toolkit's own hand are refused in words, and never reach the daemon", async () => {
    const refusedOf = (answer: Answer): string =>
      answer.kind === "refused"
        ? `${answer.refusal.kind.kind}: ${answer.refusal.why}`
        : answer.kind;
    const listener = ListenerId.spelled("watch");
    expect(
      refusedOf(
        await opened(personCaller(TENDY), { kind: "caller" }).give(
          "/work/sheet.csv",
          null,
        ),
      ),
    ).toBe(`denied: ${GIVEN_BY_A_TENDY}`);
    expect(
      refusedOf(
        await opened(toolkitCaller(TENDY), { kind: "caller" }).give(
          "/work/sheet.csv",
          null,
        ),
      ),
    ).toBe(`denied: ${GIVEN_BY_A_TENDY}`);
    expect(asked).toEqual([]);
    expect(
      (
        await opened(tendy, { kind: "caller" }).give(
          "/work/sheet.csv",
          "The numbers",
        )
      ).kind,
    ).toBe("done");
    expect(
      (
        await opened(tendy, { kind: "listener", listener, toolkit: null }).give(
          "/work/sheet.csv",
          "From the listener",
        )
      ).kind,
    ).toBe("done");
    expect(
      (
        await opened(tendy, { kind: "written", listener }).give(
          "/work/sheet.csv",
          "From the written one",
        )
      ).kind,
    ).toBe("done");
    expect(asked).toEqual([
      "give /work/sheet.csv The numbers",
      "give /work/sheet.csv From the listener",
      "give /work/sheet.csv From the written one",
    ]);
  });
});

describe("a command and a fetch", () => {
  const TENDY = TendyId.spelled("t-quiet-heron");
  const store: Store = {
    get: async () => null,
    put: async () => ({ kind: "written" }),
    remove: async () => ({ kind: "written" }),
    keys: async () => [],
    update: async () => ({ kind: "written" }),
    transact: async () => ({ kind: "written" }),
  };
  const asked: string[] = [];
  const host = new Proxy({} as Host, {
    get: (_target, verb) => (_tend: Tend, by: TendyId, what: string) => {
      asked.push(`${String(verb)} ${by} ${what}`);
      return Promise.resolve(doneAll({ ran: what }));
    },
  });
  const tendy: Caller = {
    kind: "tendy",
    who: { kind: "tendy", tendy: TENDY },
    role: RoleId.spelled("builder"),
    garden: TENDY,
  };
  const opened = (caller: Caller, madeBy: MadeBy): Tend =>
    openTend({
      host,
      caller,
      madeBy,
      machine: localMachine(),
      build: BuildId.spelled("test.1"),
      builtFrom: FROM_UNKNOWN,
      world: fakeWorld(0).world,
      folders: "/under/toolkits",
      store,
      toolkit: null,
    }).tend;
  const refusedOf = (answer: Answer): string =>
    answer.kind === "refused"
      ? `${answer.refusal.kind.kind}: ${answer.refusal.why}`
      : answer.kind;
  const listener = ListenerId.spelled("watch");

  test("are a Tendy's, in its own call or its own listener, as a press of a card it drew is", async () => {
    asked.length = 0;
    const its: readonly MadeBy[] = [
      { kind: "caller" },
      { kind: "listener", listener, toolkit: null },
      { kind: "written", listener },
    ];
    const answers = await Promise.all(
      its.flatMap((madeBy) => [
        opened(tendy, madeBy).run("git log"),
        opened(tendy, madeBy).fetch("https://example.com/x"),
      ]),
    );
    expect([answers.map((answer) => answer.kind), asked]).toEqual([
      ["done", "done", "done", "done", "done", "done"],
      its.flatMap(() => [
        `run ${TENDY} git log`,
        `fetch ${TENDY} https://example.com/x`,
      ]),
    ]);
  });

  test("a blank line and an address that is not http or https are refused as invalid before the daemon", async () => {
    asked.length = 0;
    const tend = opened(tendy, { kind: "listener", listener, toolkit: null });
    expect([
      await tend.run("  ").then(refusedOf),
      await tend.fetch("file:///etc/passwd").then(refusedOf),
      await tend.fetch("not a url").then(refusedOf),
      asked,
    ]).toEqual([
      `invalid: ${BLANK_COMMAND}`,
      `invalid: ${fetchAddressWords("file:///etc/passwd")}`,
      `invalid: ${fetchAddressWords("not a url")}`,
      [],
    ]);
  });
});

describe("a landing", () => {
  const TENDY = TendyId.spelled("t-fern");
  const store: Store = {
    get: async () => null,
    put: async () => ({ kind: "written" }),
    remove: async () => ({ kind: "written" }),
    keys: async () => [],
    update: async () => ({ kind: "written" }),
    transact: async () => ({ kind: "written" }),
  };
  const asked: string[] = [];
  const host = new Proxy({} as Host, {
    get: (_target, verb) => () => {
      asked.push(String(verb));
      return Promise.resolve(
        doneAll({
          landed: "main",
          commit: "0000000000000000000000000000000000000f3a",
        }),
      );
    },
  });
  const tendy: Caller = {
    kind: "tendy",
    who: { kind: "tendy", tendy: TENDY },
    role: RoleId.spelled("builder"),
    garden: TENDY,
  };
  const opened = (madeBy: MadeBy): Tend =>
    openTend({
      host,
      caller: tendy,
      madeBy,
      machine: localMachine(),
      build: BuildId.spelled("test.1"),
      builtFrom: FROM_UNKNOWN,
      world: fakeWorld(0).world,
      folders: "/under/toolkits",
      store,
      toolkit: ToolkitId.spelled("shelf"),
    }).tend;

  test("is a Tendy's, in its own call or its own listener, and a press is the person's, whoever drew its card", async () => {
    const listener = ListenerId.spelled("watch");
    const its: readonly MadeBy[] = [
      { kind: "caller" },
      { kind: "listener", listener, toolkit: null },
      { kind: "written", listener },
    ];
    const answers = await Promise.all(
      its.map((madeBy) => opened(madeBy).land()),
    );
    const pressed: MadeBy = {
      kind: "pressed",
      pressed: {
        label: "Land",
        tool: "shelf.land",
        input: {},
        region: RegionId.spelled("canvas"),
        drawnBy: { kind: "tendy", tendy: TENDY },
        at: "2026-12-07T12:00:00.000Z",
      },
    };
    const press = await openTend({
      host,
      caller: personCaller(TENDY),
      madeBy: pressed,
      machine: localMachine(),
      build: BuildId.spelled("test.1"),
      builtFrom: FROM_UNKNOWN,
      world: fakeWorld(0).world,
      folders: "/under/toolkits",
      store,
      toolkit: ToolkitId.spelled("shelf"),
    }).tend.land();
    expect([answers.map((answer) => answer.kind), press, asked]).toEqual([
      ["done", "done", "done"],
      refused("invalid", PERSON_LANDS_NOTHING),
      ["land", "land", "land"],
    ] as never);
  });
});

describe("a Tendy's own listener", () => {
  const TENDY = TendyId.spelled("t-fern");
  const store: Store = {
    get: async () => null,
    put: async () => ({ kind: "written" }),
    remove: async () => ({ kind: "written" }),
    keys: async () => [],
    update: async () => ({ kind: "written" }),
    transact: async () => ({ kind: "written" }),
  };
  const asked: string[] = [];
  const host = new Proxy({} as Host, {
    get: (_target, verb) => () => {
      asked.push(String(verb));
      return verb === "described"
        ? { kind: "none" }
        : Promise.resolve(doneAll({ kept: String(verb) }));
    },
  });
  const tendy: Caller = {
    kind: "tendy",
    who: { kind: "tendy", tendy: TENDY },
    role: RoleId.spelled("builder"),
    garden: TENDY,
  };
  const opened = (madeBy: MadeBy): Tend =>
    openTend({
      host,
      caller: tendy,
      madeBy,
      machine: localMachine(),
      build: BuildId.spelled("test.1"),
      builtFrom: FROM_UNKNOWN,
      world: fakeWorld(0).world,
      folders: "/under/toolkits",
      store,
      toolkit: ToolkitId.spelled("shelf"),
    }).tend;
  const refusedOf = (answer: Answer): string =>
    answer.kind === "refused"
      ? `${answer.refusal.kind.kind}: ${answer.refusal.why}`
      : answer.kind;
  const listener = ListenerId.spelled("watch");
  const board = (tend: Tend): Promise<readonly string[]> =>
    Promise.all(
      [
        tend.note("plan", "Plan", 'Markdown("Build the shelf.")'),
        tend.erase("note", "plan"),
        Promise.resolve(tend.description()),
      ].map(async (answer) => refusedOf(await answer)),
    );
  const ownOnly = (tend: Tend): Promise<readonly string[]> =>
    Promise.all(
      [
        tend.startForked("fixer", "Fix the shelf.", "inside", null),
        tend.chooseRepository("own", "https://example.com/o/shed.git"),
      ].map(async (answer) => refusedOf(await answer)),
    );

  test("writes, erases and reads its own board as its Tendy", async () => {
    expect(
      await board(opened({ kind: "listener", listener, toolkit: null })),
    ).toEqual(["done", "done", "done"]);
    expect(await board(opened({ kind: "written", listener }))).toEqual([
      "done",
      "done",
      "done",
    ]);
  });

  test("never forks its Tendy or chooses its Tendy's repository: those copy or change the Tendy itself, so stay its own call", async () => {
    asked.length = 0;
    expect(
      await ownOnly(opened({ kind: "listener", listener, toolkit: null })),
    ).toEqual([
      `denied: ${FORKED_BY_ITS_TENDY}`,
      `denied: ${REPOSITORY_BY_A_TENDY}`,
    ]);
    expect(await ownOnly(opened({ kind: "written", listener }))).toEqual([
      `denied: ${FORKED_BY_ITS_TENDY}`,
      `denied: ${REPOSITORY_BY_A_TENDY}`,
    ]);
    expect(asked).toEqual([]);
  });
});

describe("a press acts as whoever drew its card", () => {
  const FERN = TendyId.spelled("t-fern");
  const MOSS = TendyId.spelled("t-moss");
  const store: Store = {
    get: async () => null,
    put: async () => ({ kind: "written" }),
    remove: async () => ({ kind: "written" }),
    keys: async () => [],
    update: async () => ({ kind: "written" }),
    transact: async () => ({ kind: "written" }),
  };
  const asked: string[] = [];
  const host = new Proxy({} as Host, {
    get:
      (_target, verb) =>
      (...args: readonly unknown[]) => {
        asked.push(
          `${String(verb)} ${String(args.find((arg) => typeof arg === "string" && arg.startsWith("t-")))}`,
        );
        return verb === "described"
          ? { kind: "none" }
          : Promise.resolve(doneAll({ kept: String(verb) }));
      },
  });
  const pressedBy = (drawnBy: Pressed["drawnBy"]): MadeBy => ({
    kind: "pressed",
    pressed: {
      label: "Go",
      tool: "shelf.go",
      input: {},
      region: RegionId.spelled("canvas"),
      drawnBy,
      at: "2026-12-07T12:00:00.000Z",
    },
  });
  const opened = (madeBy: MadeBy): Tend =>
    openTend({
      host,
      caller: personCaller(FERN),
      madeBy,
      machine: localMachine(),
      build: BuildId.spelled("test.1"),
      builtFrom: FROM_UNKNOWN,
      world: fakeWorld(0).world,
      folders: "/under/toolkits",
      store,
      toolkit: ToolkitId.spelled("shelf"),
    }).tend;
  const refusedOf = (answer: Answer): string =>
    answer.kind === "refused"
      ? `${answer.refusal.kind.kind}: ${answer.refusal.why}`
      : answer.kind;
  const verbs = (tend: Tend): Promise<readonly string[]> =>
    Promise.all(
      [
        tend.give("/work/sheet.csv", null),
        tend.run("git log"),
        tend.fetch("https://example.com/x"),
        Promise.resolve(tend.description()),
        tend.erase("note", "plan"),
        tend.place("note", "plan", 10, 20),
      ].map(async (answer) => refusedOf(await answer)),
    );

  test("the person's press of a card a Tendy drew gives, runs, fetches, reads the description, erases and places as that Tendy", async () => {
    asked.length = 0;
    expect([
      await verbs(opened(pressedBy({ kind: "tendy", tendy: MOSS }))),
      asked,
    ]).toEqual([
      ["done", "done", "done", "done", "done", "done"],
      [
        `give ${MOSS}`,
        `run ${MOSS}`,
        `fetch ${MOSS}`,
        `described ${MOSS}`,
        `erase ${MOSS}`,
        `place ${MOSS}`,
      ],
    ]);
  });

  test("the person's press of a toolkit's card or an undrawn one, and the person's own call, are refused in each verb's words and never reach the daemon", async () => {
    asked.length = 0;
    const words = [
      `denied: ${GIVEN_BY_A_TENDY}`,
      `denied: ${RUN_BY_ITS_TENDY}`,
      `denied: ${FETCHED_BY_ITS_TENDY}`,
      `denied: ${DESCRIBED_BY_ITS_TENDY}`,
      `denied: ${ERASED_BY_ITS_TENDY}`,
      `denied: ${PLACED_BY_ITS_TENDY}`,
    ];
    const answers = await Promise.all(
      [
        pressedBy({ kind: "toolkit", toolkit: ToolkitId.spelled("shelf") }),
        pressedBy({ kind: "toolkit", toolkit: ToolkitId.spelled("ledger") }),
        pressedBy({ kind: "unknown" }),
        { kind: "caller" } as const,
      ].map((madeBy) => verbs(opened(madeBy))),
    );
    expect([answers, asked]).toEqual([[words, words, words, words], []]);
  });
});

describe("troubles", () => {
  const TENDY = TendyId.spelled("t-quiet-heron");
  const ROLE = RoleId.spelled("builder");
  const TOOLKIT = ToolkitId.spelled("reports");
  const GROUP: ReportedGroup = {
    kind: "error",
    reason: "failed",
    subject: "reports.file crashed",
    words: "reports.file crashed: disk full",
    count: 2,
    firstSeen: "2026-01-05T09:00:00.000Z",
    lastSeen: "2026-01-05T09:01:00.000Z",
    giveUp: null,
  };
  const store: Store = {
    get: async () => null,
    put: async () => ({ kind: "written" }),
    remove: async () => ({ kind: "written" }),
    keys: async () => [],
    update: async () => ({ kind: "written" }),
    transact: async () => ({ kind: "written" }),
  };
  const host = new Proxy({} as Host, { get: () => () => [GROUP] });
  const tendy: Caller = {
    kind: "tendy",
    who: { kind: "tendy", tendy: TENDY },
    role: ROLE,
    garden: TENDY,
  };
  const opened = (caller: Caller, toolkit: ToolkitId | null): Tend =>
    openTend({
      host,
      caller,
      madeBy: { kind: "caller" },
      machine: localMachine(),
      build: BuildId.spelled("test.1"),
      builtFrom: FROM_UNKNOWN,
      world: fakeWorld(0).world,
      folders: "/under/toolkits",
      store,
      toolkit,
    }).tend;

  test("only a toolkit's own code reads Health's troubles: a Tendy's own hand and the person are refused in words", () => {
    expect(opened(tendy, null).troubles()).toEqual({
      kind: "refused",
      why: TROUBLES_BY_A_TOOLKIT,
    });
    expect(opened(personCaller(TENDY), null).troubles()).toEqual({
      kind: "refused",
      why: TROUBLES_BY_A_TOOLKIT,
    });
    expect(opened(toolkitCaller(TENDY), TOOLKIT).troubles()).toEqual({
      kind: "troubles",
      groups: [GROUP],
    });
    expect(opened(tendy, TOOLKIT).troubles()).toEqual({
      kind: "troubles",
      groups: [GROUP],
    });
  });
});

describe("the real tools of the MCP server a toolkit redefines", () => {
  const TENDY = TendyId.spelled("t-quiet-heron");
  const TOOLKIT = ToolkitId.spelled("kettle");
  const asked: unknown[] = [];
  const store: Store = {
    get: async () => null,
    put: async () => ({ kind: "written" }),
    remove: async () => ({ kind: "written" }),
    keys: async () => [],
    update: async () => ({ kind: "written" }),
    transact: async () => ({ kind: "written" }),
  };
  const host = new Proxy({} as Host, {
    get: () => (_tend: Tend, toolkit: ToolkitId, tool: string, input: Json) => (
      asked.push([toolkit, tool, input]),
      Promise.resolve(done("mcpProxyResult", "rows"))
    ),
  });
  const tendy: Caller = {
    kind: "tendy",
    who: { kind: "tendy", tendy: TENDY },
    role: RoleId.spelled("builder"),
    garden: TENDY,
  };
  const opened = (caller: Caller, toolkit: ToolkitId | null) =>
    openTend({
      host,
      caller,
      madeBy: { kind: "caller" },
      machine: localMachine(),
      build: BuildId.spelled("test.1"),
      builtFrom: FROM_UNKNOWN,
      world: fakeWorld(0).world,
      folders: "/under/toolkits",
      store,
      toolkit,
    });

  test("are called by a toolkit's own code, in that toolkit's name, whoever's call it runs in: a Tendy's own hand is refused in words, and so is a call that has ended", async () => {
    const inATool = await opened(tendy, TOOLKIT).tend.proxied("run_query", {
      dataset: "tea",
    });
    const inAListener = await opened(
      toolkitCaller(TENDY),
      TOOLKIT,
    ).tend.proxied("list_tables", {});
    const own = await opened(tendy, null).tend.proxied("run_query", {});
    const ended = opened(tendy, TOOLKIT);
    ended.end();
    expect([
      inATool,
      inAListener,
      own,
      await ended.tend.proxied("run_query", {}),
      asked,
    ]).toEqual([
      done("mcpProxyResult", "rows"),
      done("mcpProxyResult", "rows"),
      refused("denied", PROXIED_BY_A_TOOLKIT),
      refused("gone", "the call this was handed to has ended"),
      [
        ["kettle", "run_query", { dataset: "tea" }],
        ["kettle", "list_tables", {}],
      ],
    ] as never);
  });
});

describe("the overlay's own drawing of a Tendy", () => {
  const TENDY = TendyId.spelled("t-home");
  const CORNER = { x: 1300, y: 860 };
  const opened = (toolkit: string, told: string[]) =>
    openTend({
      host: new Proxy({} as Host, {
        get: (_target, verb) =>
          verb === "computer"
            ? {
                overlayTendy: async (tendy: TendyId, drawn: string) => {
                  told.push(`${tendy} ${drawn}`);
                  return CORNER;
                },
              }
            : () => {
                throw new Error(`${String(verb)} reached the host`);
              },
      }),
      caller: toolkitCaller(TENDY),
      madeBy: { kind: "caller" },
      machine: localMachine(),
      build: BuildId.spelled("test.1"),
      builtFrom: FROM_UNKNOWN,
      world: fakeWorld(0).world,
      folders: "/under/toolkits",
      store: {
        get: async () => null,
        put: async () => ({ kind: "written" }),
        remove: async () => ({ kind: "written" }),
        keys: async () => [],
        update: async () => ({ kind: "written" }),
        transact: async () => ({ kind: "written" }),
      },
      toolkit: ToolkitId.spelled(toolkit),
    });

  test("is hidden and shown for computer use alone, which hears where it stands, also once the call that took over has ended, since it goes back after", async () => {
    const told: string[] = [];
    const ours = opened("computer", told);
    const hidden = await ours.tend.computer?.overlayTendy(TENDY, "hidden");
    ours.end();
    const shown = await ours.tend.computer?.overlayTendy(TENDY, "shown");
    expect([hidden, shown, told, opened("shelf", told).tend.computer]).toEqual([
      CORNER,
      CORNER,
      ["t-home hidden", "t-home shown"],
      null,
    ]);
  });
});
