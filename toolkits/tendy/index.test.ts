import { describe, expect, test } from "bun:test";

import {
  defineRole,
  done,
  doneAll,
  refused,
  type Answer,
  type Json,
  type RoleId,
  type Tend,
  type TendyId,
} from "tend";
import { garden } from "tend/testing";

import tendy from "./index";

const role = (id: string, tools: readonly string[]) =>
  defineRole({
    id,
    tools,
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board: "board.garden",
    helpers: [],
    carries: [],
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

const ALL = ["tendy.listen", "tendy.unlisten", "tendy.listeners"];

const planted = () =>
  garden({
    toolkits: [tendy],
    roles: [role("builder", ALL), role("helper", []), role("bare", [])],
  });

const kindOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind;

const tendyOf = (tend: Tend): TendyId => {
  const who = tend.caller.who;
  if (who.kind !== "tendy") throw new Error("the test wears a Tendy");
  return who.tendy;
};

const LISTENER = {
  id: "pr-green",
  every: 1000,
  when: "async (tend) => 'green'",
  then: "async (tend, seen) => tend.mail('t-home', seen)",
};

describe("tendy.listen, tendy.listeners and tendy.unlisten", () => {
  test("a listener added as the caller runs as the caller and acts while its when holds", async () => {
    const g = planted();
    const builder = g.wear("builder");
    g.isolate.teach(LISTENER.when, async () => "green");
    g.isolate.teach(LISTENER.then, async (tend, args) => {
      await tend.mail(g.home, String(args[0]));
      return null;
    });
    expect(await builder.call("tendy.listen", LISTENER)).toEqual(
      doneAll({ listening: "pr-green", firstLook: expect.any(String) }),
    );
    await g.advance(2000);
    await g.acted();
    expect(g.isolate.ran().map((run) => run.by)).toEqual([
      builder.caller.who,
      builder.caller.who,
      builder.caller.who,
      builder.caller.who,
    ]);
    expect(g.record().mails).toEqual([
      { by: builder.caller.who, to: g.home, body: "green" },
      { by: builder.caller.who, to: g.home, body: "green" },
    ]);
  });

  test("listeners answers the caller's own listeners, as their source, and no other Tendy's", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const other = g.wear("builder");
    await builder.call("tendy.listen", LISTENER);
    await other.call("tendy.listen", { ...LISTENER, id: "theirs" });
    expect(await builder.call("tendy.listeners", {})).toEqual(
      done("listeners", [
        { ...LISTENER, looks: 0, last: null, next: expect.any(String) },
      ]),
    );
  });

  test("refining a listener leaves one source to save and requires a fresh check", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const original = { ...LISTENER, when: "async () => false" };
    const refined = { ...original, every: 5000, when: "async () => null" };
    g.isolate.teach(original.when, async () => false);
    g.isolate.teach(refined.when, async () => null);
    await builder.call("tendy.listen", original);
    await g.advance(original.every);
    expect(builder.listeners()[0]?.looks).toBe(1);

    await builder.call("tendy.listen", refined);
    expect(await builder.call("tendy.listeners", {})).toEqual(
      done("listeners", [
        { ...refined, looks: 0, last: null, next: expect.any(String) },
      ]),
    );
    await g.advance(refined.every);
    expect(await builder.call("tendy.listeners", {})).toEqual(
      done("listeners", [
        {
          ...refined,
          looks: 1,
          last: { answered: "nothing", at: expect.any(String) },
          next: expect.any(String),
        },
      ]),
    );
  });

  test("a listener with no interval or no source is refused by the SDK and nothing listens", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const inputs: readonly Json[] = [
      { ...LISTENER, every: 0 },
      { ...LISTENER, every: 1.5 },
      { ...LISTENER, when: " " },
      { ...LISTENER, id: "two words" },
    ];
    for (const input of inputs)
      expect(kindOf(await builder.call("tendy.listen", input))).toBe("invalid");
    expect(await builder.call("tendy.listeners", {})).toEqual(
      done("listeners", []),
    );
  });

  test("unlisten removes the caller's listener, and an id it does not hold is refused unknown", async () => {
    const g = planted();
    const builder = g.wear("builder");
    await builder.call("tendy.listen", LISTENER);
    expect(await builder.call("tendy.unlisten", { id: "pr-green" })).toEqual(
      done("unlistened", "pr-green"),
    );
    expect(await builder.call("tendy.listeners", {})).toEqual(
      done("listeners", []),
    );
    expect(
      kindOf(await builder.call("tendy.unlisten", { id: "pr-green" })),
    ).toBe("unknown");
  });

  test("with the garden's Listeners off, a listener is still kept and the answer says it does not look until the person turns them on, as the daemon answers", async () => {
    const g = planted();
    g.choose("listeners", "off");
    const builder = g.wear("builder");
    expect(await builder.call("tendy.listen", LISTENER)).toEqual(
      doneAll({
        kept: "pr-green",
        looks:
          "not until listeners are on in this garden. Its head can propose turning them on with settings.change. Mail the head if that is not you",
      }),
    );
    expect(await builder.call("tendy.listeners", {})).toEqual(
      done("listeners", [{ ...LISTENER, looks: 0, last: null, next: null }]),
    );
    g.choose("listeners", null);
    expect(await builder.call("tendy.listen", LISTENER)).toEqual(
      doneAll({ listening: "pr-green", firstLook: expect.any(String) }),
    );
  });
});

describe("its tools", () => {
  test("a hand-off is answered as any tool the toolkit lacks", async () => {
    const builder = planted().wear("builder");
    const asked = async (call: string): Promise<Answer> =>
      builder.call(call, { role: "helper", title: "go", brief: "go" });
    expect(await asked("tendy.handOff")).toEqual(
      refused("denied", "builder does not pick tendy.handOff"),
    );
    expect(await asked("tendy.nothing")).toEqual(
      refused("denied", "builder does not pick tendy.nothing"),
    );
  });
});

describe("onlyReads", () => {
  test("listen says what its source is handed and its limits, so an agent can write one from the words alone", () => {
    const says = tendy.tools.listen.says;
    for (const word of [
      "async (tend) =>",
      "async (tend, seen) =>",
      "null or false",
      "call(name, input)",
      "tend.mail(tend.caller.who.tendy, body)",
      'tend.call("messages.show",',

      "store.get, put, remove and keys",
      "1000",
      "16",
    ])
      expect(says).toContain(word);
  });

  test("listen says when the first look comes, how to read what tend.call answers, that a thrown error is kept and shown, and when mail to yourself arrives", () => {
    const says = tendy.tools.listen.says;
    for (const word of [
      "one `every` after you add it",
      "firstLook",
      'r.kind === "done" ? r.done.<field> : null',
      "r.refusal.why",
      'r.done.exit.kind === "code" && r.done.exit.code === 0',
      "kept and shown by tendy.listeners",
      "three in a row mail you once",
      "when your turn ends",
    ])
      expect(says).toContain(word);
  });

  test("takeRole says the new role may move you to another program", () => {
    expect(tendy.tools.takeRole.says).toEndWith(
      "It may move you to another program.",
    );
  });

  test("only listeners says it only reads", () => {
    const reads = Object.entries(tendy.tools)
      .filter(([, tool]) => tool.onlyReads)
      .map(([name]) => name);
    expect(reads.sort()).toEqual(["listeners"]);
  });
});

describe("admission", () => {
  test("a role that does not pick a tendy call is denied by the garden, and nothing listens", async () => {
    const g = planted();
    const bare = g.wear("bare");
    const inputs: readonly [string, Json][] = [
      ["tendy.listen", LISTENER],
      ["tendy.unlisten", { id: "pr-green" }],
      ["tendy.listeners", {}],
    ];
    for (const [call, input] of inputs) {
      expect(await bare.call(call, input)).toEqual({
        kind: "refused",
        refusal: {
          kind: { kind: "denied" },
          why: `bare does not pick ${call}`,
        },
      });
    }
    expect(bare.listeners()).toEqual([]);
  });
});

describe("tendy.compact", () => {
  const KEEP =
    "Fern's plan is in plan.md; the branch is fern/shelf; next, the second bed.";
  const compactTool = () =>
    Object.entries(tendy.tools).find(([name]) => name === "compact")?.[1];
  const compacting = () =>
    garden({
      toolkits: [tendy],
      roles: [role("builder", ["tendy.compact"]), role("bare", [])],
    });

  test("asks the caller's own compaction with its note, and takes one input, keep, so another Tendy's cannot be asked", async () => {
    const g = compacting();
    const builder = g.wear("builder");
    const other = g.wear("builder");
    expect(Object.keys(compactTool()?.input ?? {})).toEqual(["keep"]);
    expect(await builder.call("tendy.compact", { keep: KEEP })).toEqual(
      done("compactsWhenTurnEnds", tendyOf(builder)),
    );
    expect(
      kindOf(
        await builder.call("tendy.compact", {
          keep: KEEP,
          tendy: tendyOf(other),
        }),
      ),
    ).toBe("invalid");
    expect(g.record().compactions).toEqual([
      { tendy: tendyOf(builder), keep: KEEP },
    ]);
  });

  test("a blank note is refused by the SDK and nothing compacts, and a role that does not pick it is denied", async () => {
    const g = compacting();
    const builder = g.wear("builder");
    expect([
      kindOf(await builder.call("tendy.compact", { keep: "  " })),
      kindOf(await g.wear("bare").call("tendy.compact", { keep: KEEP })),
    ]).toEqual(["invalid", "denied"]);
    expect(g.record().compactions).toEqual([]);
  });

  test("says, in two sentences, to use it after a finished piece of work and before a long next one, and that it runs when the turn ends", () => {
    const says = compactTool()?.says ?? "";
    expect(says.split(/(?<=\.) /).length).toBe(2);
    for (const words of [
      "after you finish a piece of work",
      "before a long next one",
      "when this turn ends",
    ])
      expect(says).toContain(words);
  });
});

describe("tendy.takeRole", () => {
  const takers = () =>
    garden({
      toolkits: [tendy],
      roles: [
        role("builder", [...ALL, "tendy.takeRole"]),
        role("fixer", ["tendy.listeners"]),
        role("bare", []),
      ],
    });

  test("changes the caller's own role, so its next call is admitted by the new role's picks", async () => {
    const g = takers();
    const builder = g.wear("builder");
    expect(await builder.call("tendy.takeRole", { role: "fixer" })).toEqual(
      done("role", "fixer"),
    );
    expect(
      g.roster.roster().entries.find((entry) => entry.id === tendyOf(builder))
        ?.role,
    ).toBe("fixer" as RoleId);
    expect([
      (await builder.call("tendy.listeners", {})).kind,
      kindOf(await builder.call("tendy.takeRole", { role: "builder" })),
    ]).toEqual(["done", "denied"]);
  });

  test("takes one input, the role, and names no Tendy: another Tendy's role cannot be asked for", async () => {
    const g = takers();
    const builder = g.wear("builder");
    const other = g.wear("bare");
    expect(Object.keys(tendy.tools.takeRole.input)).toEqual(["role"]);
    expect(
      kindOf(
        await builder.call("tendy.takeRole", {
          role: "fixer",
          tendy: tendyOf(other),
        }),
      ),
    ).toBe("invalid");
    expect(
      g.roster.roster().entries.find((entry) => entry.id === tendyOf(other))
        ?.role,
    ).toBe("bare" as RoleId);
  });

  test("its words say the turn it is called in ends with the tools it has, and the next turn has the new role's", () => {
    const says = tendy.tools.takeRole.says;
    expect(
      [
        "your own role",
        "this turn",
        "the tools you have now",
        "next turn",
        "new role's",
      ].filter((words) => !says.includes(words)),
    ).toEqual([]);
  });
});

describe("tendy.proposeName", () => {
  const namers = () =>
    garden({
      toolkits: [tendy],
      roles: [
        role("builder", [...ALL, "tendy.proposeName"]),
        role("bare", ["tendy.listeners"]),
      ],
    });

  test("proposes a name for the caller's own garden and renames nothing; a second replaces the first", async () => {
    const g = namers();
    const builder = g.wear("builder");
    expect(
      await builder.call("tendy.proposeName", { name: "shelf keeper" }),
    ).toEqual(done("proposed", "shelf keeper"));
    expect(
      await builder.call("tendy.proposeName", { name: "jam shelf" }),
    ).toEqual(done("proposed", "jam shelf"));
    expect([
      g.proposedName(tendyOf(builder)),
      g.roster.roster().entries.find((entry) => entry.id === tendyOf(builder))
        ?.name,
    ]).toEqual(["jam shelf", "sprout 1"]);
  });

  test("takes the one input name and names no Tendy: another's name cannot be proposed", async () => {
    const g = namers();
    const builder = g.wear("builder");
    const other = g.wear("builder");
    expect(Object.keys(tendy.tools.proposeName.input)).toEqual(["name"]);
    expect(
      kindOf(
        await builder.call("tendy.proposeName", {
          name: "keeper",
          tendy: tendyOf(other),
        }),
      ),
    ).toBe("invalid");
    expect([
      g.proposedName(tendyOf(builder)),
      g.proposedName(tendyOf(other)),
    ]).toEqual([null, null]);
  });

  test("a name another Tendy goes by is refused in words", async () => {
    const g = namers();
    const builder = g.wear("builder");
    g.wear("builder");
    expect(
      await builder.call("tendy.proposeName", { name: "Sprout 2" }),
    ).toEqual(
      refused(
        "invalid",
        "Sprout 2 is taken by sprout 2: type a name no other Tendy here goes by.",
      ),
    );
  });

  test("a role that does not pick it is denied, and nothing is proposed", async () => {
    const g = namers();
    const bare = g.wear("bare");
    expect([
      await bare.call("tendy.proposeName", { name: "keeper" }),
      g.proposedName(tendyOf(bare)),
    ]).toEqual([
      refused("denied", "bare does not pick tendy.proposeName"),
      null,
    ]);
  });

  test("its words say what it is for: a name for your own garden that the person renames to or keeps the name, which renames nothing by itself, within the name's rules", () => {
    const says = tendy.tools.proposeName.says;
    expect([
      [
        "your own garden",
        "proposals card",
        "Rename",
        "Keep the name",
        "renames nothing",
        "64",
        "no other Tendy",
        "replaces",
      ].filter((words) => !says.includes(words)),
      tendy.tools.proposeName.onlyReads,
    ]).toEqual([[], false]);
  });
});

describe("tendy.standing", () => {
  const standers = () =>
    garden({
      toolkits: [tendy],
      roles: [
        role("builder", [...ALL, "tendy.standing"]),
        role("bare", ["tendy.listeners"]),
      ],
    });
  const atOf = (g: ReturnType<typeof standers>): string =>
    new Date(g.clock.now()).toISOString();

  test("sets the caller's own standing to the line with the time it was set; a second replaces the first", async () => {
    const g = standers();
    const builder = g.wear("builder");
    expect(g.standing(tendyOf(builder))).toEqual({ kind: "none" });
    expect(
      (
        await builder.call("tendy.standing", {
          line: "Tests pass; opening the pull request.",
        })
      ).kind,
    ).toBe("done");
    await g.advance(3 * 60_000);
    const at = atOf(g);
    expect(
      (
        await builder.call("tendy.standing", {
          line: "  The pull request is open\n and green. ",
        })
      ).kind,
    ).toBe("done");
    expect(g.standing(tendyOf(builder))).toEqual({
      kind: "set",
      line: "The pull request is open and green.",
      at,
    });
  });

  test("a standing names the goal instead of leaving the person a number to remember", async () => {
    const g = standers();
    const builder = g.wear("builder");
    const stand = (line: string) => builder.call("tendy.standing", { line });
    const goal = "Waiting for the refund export";
    expect(kindOf(await stand(goal))).toBe("done");
    expect(kindOf(await stand("Waiting for PAY-123"))).toBe("invalid");
    expect(kindOf(await stand("Waiting for PR #512"))).toBe("invalid");
    expect(g.standing(tendyOf(builder))).toMatchObject({ line: goal });
  });

  test("takes the one input line and names no Tendy: another's standing cannot be set", async () => {
    const g = standers();
    const builder = g.wear("builder");
    const other = g.wear("builder");
    expect(Object.keys(tendy.tools.standing.input)).toEqual(["line"]);
    expect(
      kindOf(
        await builder.call("tendy.standing", {
          line: "done",
          tendy: tendyOf(other),
        }),
      ),
    ).toBe("invalid");
    expect([g.standing(tendyOf(builder)), g.standing(tendyOf(other))]).toEqual([
      { kind: "none" },
      { kind: "none" },
    ]);
  });

  test("an empty line and one over 80 characters are refused in words, and the last standing stays", async () => {
    const g = standers();
    const builder = g.wear("builder");
    await builder.call("tendy.standing", { line: "Slice 2 is in review." });
    const kept = g.standing(tendyOf(builder));
    expect([
      await builder.call("tendy.standing", { line: " " }),
      await builder.call("tendy.standing", { line: "x".repeat(81) }),
    ]).toEqual([
      refused(
        "invalid",
        "A standing cannot be empty: say in one short line where your work stands.",
      ),
      refused(
        "invalid",
        "A standing is at most 80 characters, so it reads whole on a Tendy's line in a list, and this one has 81: say where your work stands in fewer words.",
      ),
    ]);
    expect(g.standing(tendyOf(builder))).toEqual(kept);
  });

  test("a role that does not pick it is denied, and nothing is set", async () => {
    const g = standers();
    const bare = g.wear("bare");
    expect([
      await bare.call("tendy.standing", { line: "here" }),
      g.standing(tendyOf(bare)),
    ]).toEqual([
      refused("denied", "bare does not pick tendy.standing"),
      { kind: "none" },
    ]);
  });

  test("its words say what it is for: one short line of where your own work stands, replacing the last, shown with its age on every board above, not to be repeated", () => {
    const says = tendy.tools.standing.says;
    expect([
      [
        "your own",
        "one short line",
        "80",
        "replaces",
        "with its age",
        "every board above you",
        "do not repeat",
      ].filter((words) => !says.includes(words)),
      tendy.tools.standing.onlyReads,
    ]).toEqual([[], false]);
  });
});
