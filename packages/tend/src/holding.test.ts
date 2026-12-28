import { describe, expect, test } from "bun:test";

import { RoleId, TendyId, ToolkitId } from "../../protocol/src/index";
import { localMachine } from "../../world/src/index";
import { done } from "./answers";
import { holdingBase } from "./helpers";
import {
  carriable,
  carriedRefusal,
  carriedWhy,
  holding,
  programToolRefusal,
  resultsHeld,
  type Code,
  type Held,
  type HeldWhy,
  type KeptCarry,
} from "./holding";
import type { Gated, RosterEntry } from "./ports";
import { defineRole, type Role, type RoleDeclaration } from "./role";
import { defineToolkit, type Toolkit } from "./toolkit";
import { derivedToolkit } from "./derived";
import { CallName } from "./ids";

const GARDEN = TendyId.spelled("t-garden");

const kit = (id: string, base: boolean): Toolkit =>
  defineToolkit({
    id,
    name: id,
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      look: {
        says: "Looks",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async () => done("looked", 0),
      },
    },
    listens: [],
    words: {},
    publishes: {},
    base,
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

const speaking = (id: string, base: Toolkit["base"]): Toolkit =>
  defineToolkit({
    id,
    name: id,
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: Object.fromEntries(
      ["look", "speak"].map((name) => [
        name,
        {
          says: "Says it.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async () => done("said", 0),
        } as const,
      ]),
    ),
    listens: [],
    words: {},
    publishes: {},
    base,
    supervises: null,
    skills: [
      { name: `${id}-words`, description: "How it speaks.", body: "Speak." },
    ],
    components: {},
    results: [],
    ended: async () => {},
  });

const role = (
  id: string,
  carries: readonly string[],
  tools: RoleDeclaration["tools"] = [],
): Role =>
  defineRole({
    id,
    tools,
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board: "board.blank",
    helpers: [],
    carries,
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

const codeOf = (
  toolkits: readonly Toolkit[],
  roles: readonly Role[],
): Code => ({
  role: (id) => roles.find((one) => one.id === id) ?? null,
  toolkit: (id) => toolkits.find((one) => one.id === id) ?? null,
});

const wearing = (wears: string): RosterEntry => ({
  id: GARDEN,
  name: "garden",
  role: RoleId.spelled(wears),
  parent: null,
  machine: localMachine(),
  worktree: null,
  state: { kind: "idle" },
  helping: null,
  reach: "all",
  kept: { kind: "none" },
  turns: 0,
  result: null,
  runsOn: null,
  snooze: { kind: "awake" },
  owing: "nothing",
  generation: 0,
  stall: null,
});

const keptAt = (
  wears: string,
  toolkit: string,
  at: TendyId = GARDEN,
): KeptCarry => ({
  role: RoleId.spelled(wears),
  toolkit: ToolkitId.spelled(toolkit),
  at,
});

const NEAR = TendyId.spelled("t-near");
describe("a role that names its tools as only", () => {
  const kits = [
    speaking("garden", true),
    speaking("slack", "withProgramTools"),
    speaking("shelf", false),
  ];
  const seen = (
    tools: RoleDeclaration["tools"],
    kept: readonly KeptCarry[] = [],
  ) => {
    const code = codeOf(kits, [holdingBase(role("judge", [], tools), kits)]);
    const held = holding(
      () => code,
      () => kept,
    ).holds(wearing("judge"));
    return {
      tools: held.tools.map((one): string => one.call),
      skills: held.skills.map((one): string => one.name),
      why: held.why.map((one) => [String(one.toolkit), one.from.kind]),
    };
  };

  test("holds those tools and nothing of a toolkit every role holds, while a role that lists its tools holds both", () => {
    expect(seen({ only: ["shelf.look"] })).toEqual({
      tools: ["shelf.look"],
      skills: [],
      why: [["shelf", "role"]],
    });
    expect(seen(["shelf.look"])).toEqual({
      tools: [
        "shelf.look",
        "garden.look",
        "garden.speak",
        "slack.look",
        "slack.speak",
      ],
      skills: ["garden-words", "slack-words"],
      why: [
        ["shelf", "role"],
        ["garden", "base"],
        ["slack", "base"],
      ],
    });
  });

  test("names one tool of a toolkit every role holds and holds that one alone, as its own pick", () => {
    expect(seen({ only: ["garden.speak"] })).toEqual({
      tools: ["garden.speak"],
      skills: [],
      why: [["garden", "role"]],
    });
  });

  test("is given such a toolkit whole by a garden that adds it, while a role that holds it already is told so", () => {
    const roles = [
      role("judge", [], { only: ["shelf.look"] }),
      role("builder", []),
    ];
    const kept = [keptAt("judge", "garden"), keptAt("builder", "garden")];
    expect(seen({ only: ["shelf.look"] }, kept)).toEqual({
      tools: ["shelf.look", "garden.look", "garden.speak"],
      skills: ["garden-words"],
      why: [
        ["shelf", "role"],
        ["garden", "garden"],
      ],
    });
    expect(kept.map((pair) => carriedRefusal(roles, kits, pair))).toEqual([
      null,
      "builder has garden already, so a garden does not add it",
    ]);
    expect(
      carriedWhy(
        codeOf(kits, roles),
        roles.map((one) => one.id),
        kept,
      ).map((one) => [String(one.role), one.fault]),
    ).toEqual([
      ["judge", null],
      ["builder", "base"],
    ]);
  });
});

describe("what a Tendy holds of what its role carries, and what the settings page says it carries, are one answer", () => {
  test("a tool its role picks from a toolkit a garden adds whole is held once, and so is the result it owes", () => {
    const code = codeOf(
      [
        {
          ...speaking("review", false),
          results: [CallName.spelled("review.speak")],
        },
      ],
      [role("reader", [], ["review.speak"])],
    );
    const held = holding(
      () => code,
      () => [keptAt("reader", "review")],
    ).holds(wearing("reader"));
    expect([
      held.tools.map((one): string => one.call),
      resultsHeld(held),
    ]).toEqual([
      ["review.speak", "review.look"],
      [CallName.spelled("review.speak")],
    ]);
  });

  test("a Tendy holds exactly the toolkits whose lines carry no fault: its file's and a garden's, and none of a pair naming a role gone, a toolkit every role holds, or one its file already carries", () => {
    const code = codeOf(
      [kit("hours", false), kit("lamp", false), kit("tally", true)],
      [role("keeper", ["hours"]), role("builder", [])],
    );
    const kept = [
      keptAt("builder", "lamp"),
      keptAt("builder", "tally"),
      keptAt("night-owl", "lamp"),
      keptAt("keeper", "hours"),
    ];
    const held = holding(
      () => code,
      () => kept,
    );
    const page = (wears: string): readonly ToolkitId[] =>
      carriedWhy(code, [RoleId.spelled(wears)], kept)
        .filter((one) => one.role === wears && one.fault === null)
        .map((one) => one.toolkit);
    const roles = ["keeper", "builder", "night-owl"];
    expect(roles.map((wears) => held.holds(wearing(wears)).toolkits)).toEqual(
      roles.map(page),
    );
    expect(
      roles.map(
        (wears) =>
          held.starting(RoleId.spelled(wears), "all", wearing("builder"))
            .toolkits,
      ),
    ).toEqual(roles.map(page));
  });

  test("each toolkit a Tendy holds says why: its role's file picks or carries it, every role holds it, or the nearest garden whose setting adds it", () => {
    const code = codeOf(
      [
        kit("hours", false),
        kit("lamp", false),
        kit("bell", false),
        kit("tally", true),
      ],
      [role("keeper", ["hours"], ["tally.look", "lamp.look"])],
    );
    const kept = [
      keptAt("keeper", "bell", NEAR),
      keptAt("keeper", "bell", GARDEN),
      keptAt("keeper", "hours", NEAR),
    ];
    const held = holding(
      () => code,
      () => kept,
    );
    const why: readonly HeldWhy[] = [
      { toolkit: ToolkitId.spelled("tally"), from: { kind: "base" } },
      { toolkit: ToolkitId.spelled("lamp"), from: { kind: "role" } },
      { toolkit: ToolkitId.spelled("hours"), from: { kind: "role" } },
      {
        toolkit: ToolkitId.spelled("bell"),
        from: { kind: "garden", at: NEAR },
      },
    ];
    expect(held.holds(wearing("keeper")).why).toEqual(why);
    expect(
      held.starting(RoleId.spelled("keeper"), "all", wearing("keeper")).why,
    ).toEqual(why);
    expect(held.holds(wearing("keeper")).toolkits).toEqual(
      why.map((one) => one.toolkit),
    );
  });
});

describe("the skills a Tendy holds", () => {
  const skilled = (id: string, skill: string): Toolkit =>
    defineToolkit({
      id,
      name: id,
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        look: {
          says: "Looks",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async () => done("looked", 0),
        },
      },
      listens: [],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [
        { name: skill, description: `How ${id} is used.`, body: "Look first." },
      ],
      components: {},
      results: [],
      ended: async () => {},
    });
  const wearer = (
    id: string,
    carries: readonly string[],
    tools: readonly string[],
  ): Role =>
    defineRole({
      id,
      tools,
      listens: [],
      skills: [
        { name: "planning", description: "How to plan.", body: "Plan." },
      ],
      settings: [],
      secrets: [],
      board: "board.blank",
      helpers: [],
      carries,
      worksIn: { kind: "folder" },
      programTools: "all",
      palette: "role-1",
      offeredFirst: false,
    });
  const named = (held: {
    readonly skills: readonly { readonly name: string }[];
  }): readonly string[] => held.skills.map((one) => String(one.name));

  test("are its role's, then those of each toolkit it carries by its role's file or a garden's setting; a toolkit it only picks a tool of gives none", () => {
    const code = codeOf(
      [
        skilled("lamp", "lighting"),
        skilled("bell", "ringing"),
        skilled("hours", "timing"),
      ],
      [wearer("keeper", ["lamp"], ["hours.look"])],
    );
    const held = holding(
      () => code,
      () => [keptAt("keeper", "bell")],
    );
    expect([
      named(held.holds(wearing("keeper"))),
      named(held.starting(RoleId.spelled("keeper"), "all", wearing("keeper"))),
    ]).toEqual([
      ["planning", "lighting", "ringing"],
      ["planning", "lighting", "ringing"],
    ]);
  });
  test("hold the skills of every base toolkit, which every role holds without picking or carrying it (AFTER-220)", () => {
    const base = defineToolkit({
      id: "garden",
      name: "Garden",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        look: {
          says: "Looks",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async () => done("looked", 0),
        },
      },
      listens: [],
      words: {},
      publishes: {},
      base: true,
      supervises: null,
      skills: [
        {
          name: "speaking",
          description: "How Tendy words what it writes.",
          body: "Speak as Tendy.",
        },
      ],
      components: {},
      results: [],
      ended: async () => {},
    });
    const kits = [base, skilled("lamp", "lighting")];
    const code = codeOf(kits, [
      holdingBase(wearer("keeper", [], []), kits),
      holdingBase(wearer("sweeper", ["lamp"], []), kits),
    ]);
    const held = holding(
      () => code,
      () => [],
    );
    expect([
      named(held.holds(wearing("keeper"))),
      named(held.holds(wearing("sweeper"))),
    ]).toEqual([
      ["planning", "speaking"],
      ["planning", "speaking", "lighting"],
    ]);
  });
  test("include a toolkit skill scoped with withTools when a role picks one of those tools, and not otherwise", () => {
    const withToolSkill = defineToolkit({
      id: "board",
      name: "Board",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        note: {
          says: "Notes.",
          input: {},
          onlyReads: false,
          calledBy: "anyone",
          call: async () => done("noted", 0),
        },
        sources: {
          says: "Sources.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async () => done("sources", 0),
        },
      },
      listens: [],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [
        {
          name: "visual-kit",
          description: "How to draw.",
          body: "Draw diagrams.",
          withTools: ["note"],
        },
      ],
      components: {},
      results: [],
      ended: async () => {},
    });
    const code = codeOf(
      [withToolSkill],
      [
        wearer("noter", [], ["board.note"]),
        wearer("reader", [], ["board.sources"]),
      ],
    );
    const held = holding(
      () => code,
      () => [],
    );
    expect([
      named(held.holds(wearing("noter"))),
      named(held.holds(wearing("reader"))),
    ]).toEqual([["planning", "visual-kit"], ["planning"]]);
  });
});

describe("the refusal of a reading Tendy's own edit names it by the name it is kept under", () => {
  const reader = defineRole({
    id: "gardener",
    tools: [],
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board: "board.home",
    helpers: [],
    carries: [],
    worksIn: { kind: "reading" },
    programTools: "all",
    palette: "home",
    offeredFirst: false,
  });
  const EDIT: Gated = {
    kind: "program",
    tool: "Edit",
    input: { file_path: "/work/notes.md" },
    callKind: "edit",
    subject: "/work/notes.md",
    cwd: "/work",
  };
  const home: RosterEntry = {
    ...wearing("gardener"),
    name: "Juniper",
    worktree: "/work",
  };

  test("Home's Tendy is named by the plant name it is kept under, not Home, with a repository chosen and without one", () => {
    expect([
      programToolRefusal(codeOf([], [reader]), home, EDIT, () => true),
      programToolRefusal(codeOf([], [reader]), home, EDIT, () => false),
    ]).toEqual([
      "Juniper reads the code and does not change it, so its Edit did not run. Start a Tendy that works in a worktree for the change.",
      "Juniper's folder becomes a checkout of its garden's repository once one is chosen, and what is written there does not stay, so its Edit did not run. Choose a repository on Juniper's board, then start a Tendy that works in a worktree for the change.",
    ]);
  });
});

describe("a derived toolkit only Home's Tendy carries", () => {
  const eye = derivedToolkit("overlay.look", "Screen", "home", async () =>
    done("looked", true),
  );
  const code = codeOf(
    [eye, kit("hours", false)],
    [role("gardener", ["hours"], ["overlay.look"])],
  );
  const held = holding(
    () => code,
    () => [],
  );
  const gardener = RoleId.spelled("gardener");
  const calls = (one: Held): readonly string[] =>
    one.tools.map(({ call }) => call);

  test("is held by the Tendy with no garden above it and by no other wearing the same role, now or when it starts", () => {
    const inner = wearing("gardener");
    const home: RosterEntry = { ...inner, parent: null };
    expect(
      [
        held.holds(home),
        held.starting(gardener, "all", null),
        held.holds({ ...inner, parent: GARDEN }),
        held.starting(gardener, "all", home),
      ].map((one) => [calls(one), one.toolkits]),
    ).toEqual([
      [
        ["overlay.look", "hours.look"],
        ["overlay", "hours"],
      ],
      [
        ["overlay.look", "hours.look"],
        ["overlay", "hours"],
      ],
      [["hours.look"], ["hours"]],
      [["hours.look"], ["hours"]],
    ]);
  });

  test("is offered to no garden, and one that names it is told whose it is", () => {
    expect([
      carriable([role("builder", [])], eye),
      carriedRefusal([role("builder", [])], [eye], {
        role: RoleId.spelled("builder"),
        toolkit: ToolkitId.spelled("overlay"),
      }),
    ]).toEqual([
      false,
      "Screen is carried only by Home's Tendy, as its declaration says, so a garden does not add it to builder",
    ]);
  });
});

describe("who may carry a derived toolkit, as its declaration says", () => {
  test("one any role may carry is offered and taken, and one only a garden's head carries is offered to none and refused in words", () => {
    const anyRole = derivedToolkit(
      "machines.held",
      "Shelf",
      "anyRole",
      async () => done("held", 0),
    );
    const headOnly = derivedToolkit(
      "settings.read",
      "Settings",
      "gardenHead",
      async () => done("read", 0),
    );
    const roles = [role("builder", [])];
    const pair = (toolkit: Toolkit) => ({
      role: RoleId.spelled("builder"),
      toolkit: ToolkitId.spelled(toolkit.id),
    });
    expect([
      carriable(roles, anyRole),
      carriedRefusal(roles, [anyRole], pair(anyRole)),
      carriable(roles, headOnly),
      carriedRefusal(roles, [headOnly], pair(headOnly)),
    ]).toEqual([
      true,
      null,
      false,
      "Settings is carried only by the head of a garden, as its declaration says, so a garden does not add it to builder",
    ]);
  });
});

describe("a Tendy started with limited reach", () => {
  const changing = (reachesTendies: boolean | undefined) => ({
    says: "Changes the bell.",
    input: {},
    onlyReads: false,
    ...(reachesTendies === undefined ? {} : { reachesTendies }),
    calledBy: "anyone" as const,
    call: async () => done("changed", 0),
  });
  const bell = defineToolkit({
    id: "bell",
    name: "bell",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      ring: changing(true),
      hush: changing(undefined),
      polish: changing(false),
      look: {
        says: "Looks at the bell.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async () => done("looked", 0),
      },
    },
    listens: [],
    words: {},
    publishes: {},
    base: false,
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });
  const code = codeOf(
    [bell],
    [role("keeper", ["bell"]), role("ringer", [], ["bell.ring", "bell.look"])],
  );
  const held = holding(
    () => code,
    () => [],
  );
  const calls = (one: Held): readonly string[] =>
    one.tools.map((tool) => tool.call);

  test("holds only the tools that read and the changing ones that say they reach no other Tendy, whether its role picks or carries them, and one started with all holds them all", () => {
    expect([
      calls(held.holds({ ...wearing("keeper"), reach: "limited" })),
      calls(held.holds({ ...wearing("ringer"), reach: "limited" })),
      calls(held.starting(RoleId.spelled("keeper"), "limited", null)),
      calls(held.holds(wearing("keeper"))),
      calls(held.starting(RoleId.spelled("ringer"), "all", null)),
    ]).toEqual([
      ["bell.polish", "bell.look"],
      ["bell.look"],
      ["bell.polish", "bell.look"],
      ["bell.ring", "bell.hush", "bell.polish", "bell.look"],
      ["bell.ring", "bell.look"],
    ]);
  });

  test("a changing tool that says nothing about its reach is withheld only from a Tendy with limited reach, and still loads", () => {
    expect([
      ["ring", "hush", "polish", "look"].map((tool) =>
        held.heldWhenLimited(CallName.spelled(`bell.${tool}`)),
      ),
      held.heldWhenLimited(CallName.spelled("bell.gone")),
      Object.keys(bell.tools),
    ]).toEqual([
      [false, false, true, true],
      false,
      ["ring", "hush", "polish", "look"],
    ]);
  });
});
