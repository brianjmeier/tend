import { describe, expect, test } from "bun:test";

import {
  defineRole,
  defineToolkit,
  done,
  doneAll,
  getTendy,
  refused,
  type Answer,
  type Json,
  type RoleId,
  type Tend,
  type TendyId,
  type Toolkit,
  type ToolkitId,
} from "tend";
import { contract, garden as planting, gardenDescribedBy } from "tend/testing";

import { PROCEDURES } from "../../packages/protocol/src/index";
import { NAMED_BY_A_TENDY } from "../../packages/tend/src/starting";
import { ADVISING } from "./advising";
import { SPEAKING } from "./voice";
import { KIT_DESCRIBER } from "../../packages/kit/src/index";
import { callsNamed } from "../../packages/tend/src/ids";
import board from "../board/index";
import messages from "../messages/index";
import tendy from "../tendy/index";
import gardenToolkit from "./index";
import { WORDS } from "./words";

const BARE = {
  listens: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
} as const;

const role = (id: string, tools: readonly string[]) =>
  defineRole({ ...BARE, id, tools, skills: [] });

const ALL = [
  "garden.about",
  "garden.source",
  "garden.start",
  "garden.draft",
  "garden.card",
  "garden.begin",
  "garden.fork",
  "garden.forkedFrom",
  "garden.peers",
  "garden.leaveResult",
  "garden.result",
  "garden.waitFor",
  "garden.end",
  "garden.rename",
  "garden.move",
  "garden.answerMove",
  "garden.order",
  "garden.changeRole",
  "garden.archived",
  "garden.repositories",
  "garden.chooseRepository",
  "garden.machines",
];

const HELPER_IS_FOR =
  "You are a Helper: you hold the ladder for the Tendy that started you.";

const helperRole = defineRole({
  ...BARE,
  id: "helper",
  tools: [],
  skills: [
    { name: "role", description: HELPER_IS_FOR, body: "You are a Helper." },
  ],
});

const STARTABLE = [
  "- bare",
  "- builder",
  "- gardener",
  `- helper: ${HELPER_IS_FOR}`,
];

const planted = () =>
  planting({
    toolkits: [gardenToolkit],
    roles: [role("builder", []), helperRole, role("bare", [])],
  });

const kindOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind;

const whyOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.why : answer.kind;

const tendyOf = (tend: Tend): TendyId => {
  const who = tend.caller.who;
  if (who.kind !== "tendy") throw new Error("the test wears a Tendy");
  return who.tendy;
};

const startedOf = (answer: Answer): TendyId =>
  answer.kind === "done" ? (answer.done.started as TendyId) : ("" as TendyId);

const named = (words: string): string =>
  words.charAt(0).toUpperCase() + words.slice(1);

const startUnder = (
  parent: TendyId | null,
  role: string,
  brief: string,
): Json => ({
  role,
  parent,
  name: named(brief),
  brief,
  machine: null,
  route: null,
  works: { kind: "garden" },
  once: null,
});

const inside = (tend: Tend, role: string, brief: string): Json =>
  startUnder(tendyOf(tend), role, brief);

const beside = (tend: Tend, role: string, brief: string): Json =>
  startUnder(
    tend.roster().entries.find((entry) => entry.id === tendyOf(tend))?.parent ??
      null,
    role,
    brief,
  );

const ROUTE_SAYS =
  "route is null to run on what the garden's settings choose, or what it runs on instead: a program kept and turned on in that garden that fits its role, a credential of kind own for the program's own sign-in, or of kind home or tag with the name of an account or key the person added on the machine it runs on, and a model and an effort, each null for the program's own. The same check as the start form's refuses any other pick.";

describe("a base toolkit", () => {
  test("every role gets the garden's skills for writing and advising", () => {
    expect(
      gardenToolkit.skills.map((skill) => [
        String(skill.name),
        skill.body.endsWith(`\n\n${SPEAKING.body}`) ||
          skill.body.endsWith(`\n\n${ADVISING.body}`),
      ]),
    ).toEqual([
      ["speaking-as-tendy", true],
      ["advising", true],
    ]);
  });

  test("a role that picks nothing holds all of the garden’s tools, garden.machines and those Tend derives among them, and one that picks garden.start does not load", () => {
    expect([...(planted().role("bare" as RoleId)?.tools ?? [])].sort()).toEqual(
      [...ALL].sort() as never,
    );
    expect(() =>
      planting({
        toolkits: [gardenToolkit],
        roles: [role("prober", ["garden.start"])],
      }),
    ).toThrow(
      "prober picks garden.start, and garden is a base toolkit: every role holds all of it without picking it",
    );
  });

  test("only its reading tools are read-only, so a write such as end, start or rename is never let through as a read", () => {
    const reads = Object.entries(gardenToolkit.tools)
      .filter(([, tool]) => tool.onlyReads)
      .map(([name]) => name);
    expect([reads.sort(), gardenToolkit.base]).toEqual([
      [
        "about",
        "archived",
        "forkedFrom",
        "peers",
        "repositories",
        "result",
        "source",
      ],
      true,
    ]);
  });
});

const aboutOf = (answer: Answer): string =>
  answer.kind === "done" ? (answer.done.about as string) : whyOf(answer);

describe("garden.about", () => {
  test("its description lists every word the glossary holds", () => {
    expect(
      WORDS.filter(
        (one) => !gardenToolkit.tools.about.says.includes(one.word),
      ).map((one) => one.word),
    ).toEqual([]);
  });

  test("a word answers its text, whatever its case", async () => {
    const builder = planted().wear("builder");
    const work = WORDS.find((one) => one.word === "work")!;
    expect([
      aboutOf(await builder.call("garden.about", { word: "work" })),
      aboutOf(await builder.call("garden.about", { word: " Work " })),
    ]).toEqual([work.says, work.says]);
  });

  const speaking = () =>
    planting({
      toolkits: [gardenToolkit, messages, tendy, board],
      roles: [
        role("teller", ["tendy.standing", "messages.mail", "messages.show"]),
        role("quiet", ["board.note"]),
        role("mailer", ["messages.mail"]),
      ],
    });

  const saysOf = (word: string): string =>
    WORDS.find((one) => one.word === word)!.says;

  test.each(["standing", "mail", "look"])(
    "%s is told as it stands to a Tendy that holds the tool it names, and with what to do instead to one that does not",
    async (word) => {
      const g = speaking();
      const told = async (role: string): Promise<string> =>
        aboutOf(await g.wear(role).call("garden.about", { word }));
      const [held, lacked] = [await told("teller"), await told("quiet")];
      const [tool] = callsNamed(saysOf(word));
      const added = lacked.slice(saysOf(word).length);
      expect(held).toBe(saysOf(word));
      expect(lacked).toStartWith(saysOf(word));
      expect(added).toStartWith(`\n\nYou do not hold \`${tool}\`. `);
      expect(
        callsNamed(added)
          .filter((one) => one !== tool)
          .map(String),
      ).toEqual(word === "look" ? ["board.note"] : []);
    },
  );

  test("a word names every tool in it that a Tendy lacks, and a toolkit its garden gave its role counts as held", async () => {
    const g = speaking();
    const added = async (word: string): Promise<string> =>
      aboutOf(await g.wear("quiet").call("garden.about", { word })).slice(
        saysOf(word).length,
      );
    const before = await added("listener");
    g.carry(g.home, "quiet", "tendy");
    expect([before, await added("listener")]).toEqual([
      "\n\nYou do not hold `saving.lock`, `tendy.listeners` or `tendy.listen`.",
      "\n\nYou do not hold `saving.lock`.",
    ]);
  });

  test("a Tendy started with limited reach is told which tools that leaves it without, and reads every other role as before", async () => {
    const g = speaking();
    const as = g.wear("teller");
    const entry = getTendy(g.roster.roster(), tendyOf(as))!;
    const told = async (word: string): Promise<string> =>
      aboutOf(await as.call("garden.about", { word }));
    const others = () => as.startable().filter((one) => one.role !== "teller");
    const before = others();
    g.roster.put({ ...entry, reach: "limited" });
    expect([
      (await told("mail")).slice(saysOf("mail").length),
      await told("standing"),
      others(),
      (await told("you")).includes("You can start"),
    ]).toEqual([
      "\n\nYou do not hold `messages.mail`. To answer mail, end your turn with the answer. Whoever wrote reads it in your conversation, and is not woken by it.",
      saysOf("standing"),
      before,
      false,
    ]);
  });

  test("what a Tendy does instead reads as a sentence of its own beside a word that names several tools", async () => {
    const said = aboutOf(
      await speaking().wear("quiet").call("garden.about", { word: "Gardener" }),
    );
    expect(said).toEndWith(
      "is not woken by it. To show the person something, draw it on your board with `board.note`.",
    );
  });

  test("Home's Tendy, whose own tools no Tendy below it is given, is told of none it lacks", async () => {
    const g = speaking();
    expect(
      aboutOf(
        await g.tendOf(g.home).call("garden.about", { word: "standing" }),
      ),
    ).toBe(saysOf("standing"));
  });

  test("a Tendy can look up the assignment, what to read and what an open question means", async () => {
    const tend = planted().wear("helper");
    const look = async (word: string) =>
      aboutOf(await tend.call("garden.about", { word }));
    expect(await look("brief")).toContain("assignment");
    const skill = await look("skill");
    expect(skill).toContain("`role`");
    expect(skill).toContain("in full");
    expect(skill).not.toContain("Your first words");
    const ask = await look("ask");
    for (const word of ["blocks", "assumption", "lean", "recommendation"])
      expect(ask).toContain(word);
  });

  test("you answers the caller's name and role with no id, the Tendies above it nearest first by their names, and the roles it can start, one a line, each with what its skill role says it is for, or its name alone when it has none", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const started = startedOf(
      await builder.call(
        "garden.start",
        inside(builder, "helper", "read the shelf"),
      ),
    );
    const helper = g.tendOf(started);
    const name = (id: TendyId): string =>
      g.roster.roster().entries.find((entry) => entry.id === id)!.name;
    const lines = aboutOf(
      await helper.call("garden.about", { word: "you" }),
    ).split("\n");
    expect(lines.slice(0, 7)).toEqual([
      `You are ${name(started)}, a Tendy wearing the role helper.`,
      `You stand in ${name(tendyOf(builder))}'s garden. Above you, nearest first: ${name(tendyOf(builder))}, ${name(g.home)}.`,
      "You can start these roles:",
      ...STARTABLE,
    ]);
  });

  test("a role this garden gave a toolkit is told with the calls the one asking does not hold", async () => {
    const eyes = defineToolkit({
      id: "eyes",
      name: "Eyes on the shelf",
      needs: "Needs nothing beside it.",
      jobs: [],
      base: false,
      settings: [],
      secrets: [],
      tools: {
        look: {
          says: "Look at the shelf.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async () => done("seen", true),
        },
      },
      listens: [],
      words: {},
      publishes: {},
      supervises: null,
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
    });
    const g = planting({
      toolkits: [gardenToolkit, eyes],
      roles: [role("builder", []), role("helper", [])],
    });
    const linesOf = async (): Promise<readonly string[]> =>
      aboutOf(
        await g.tendOf(g.home).call("garden.about", { word: "you" }),
      ).split("\n");
    expect((await linesOf()).join("\n")).not.toContain("eyes.look");
    g.carry(g.home, "builder", "eyes");
    const lines = await linesOf();
    expect(lines[lines.indexOf("- builder") + 1]).toBe(
      "  It can do here what you cannot: eyes.look.",
    );
    expect(lines.filter((line) => line.includes("eyes.look")).length).toBe(1);
    const asBuilder = aboutOf(
      await g.wear("builder").call("garden.about", { word: "you" }),
    );
    expect(asBuilder).not.toContain("eyes.look");
  });

  test("a Tendy with no worktree is told it works in a folder of its own, one with a worktree is told its path, and each that a Tendy it starts works in a folder of its own, not in the caller's", async () => {
    const g = planting({
      toolkits: [gardenToolkit],
      roles: [
        role("builder", []),
        { ...role("reader", []), worksIn: { kind: "reading" } },
      ],
    });
    const builder = g.wear("builder");
    const reader = g.wear("reader");
    const own = "A Tendy you start works in a folder of its own, not in yours.";
    const linesOf = async (tend: typeof builder): Promise<readonly string[]> =>
      aboutOf(await tend.call("garden.about", { word: "you" }))
        .split("\n")
        .filter(
          (line) =>
            line.startsWith("You work in") ||
            line.startsWith("A Tendy you start"),
        );
    expect([await linesOf(builder), await linesOf(reader)]).toEqual([
      [
        "You work in a folder of your own, not a worktree of a repository.",
        own,
      ],
      [`You work in /worktrees/${tendyOf(reader)}.`, own],
    ]);
  });

  test("a Tendy started with limited reach is told so in place of the roles it could start, and of nothing a Tendy it starts would do", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const entry = g.roster
      .roster()
      .entries.find((one) => one.id === tendyOf(builder))!;
    g.roster.put({ ...entry, reach: "limited" });
    const about = aboutOf(
      await builder.call("garden.about", { word: "you" }),
    ).split("\n");
    expect([
      about[2],
      about.some((line) => line.startsWith("You can start")),
      about.some((line) => line.startsWith("A Tendy you start")),
    ]).toEqual([
      "You were started with limited reach: you neither write to another Tendy nor start one, and hold only tools that read or that say they reach no other Tendy.",
      false,
      false,
    ]);
  });

  test("Home's Tendy is told the name it is kept under and that it is the Tendy of Home, apart from its role, and a Tendy it started is told it stands in Home, below Home's Tendy by that name", async () => {
    const g = planted();
    const home = g.roster
      .roster()
      .entries.find((entry) => entry.parent === null)!;
    const builder = g.wear("builder");
    const linesOf = async (tend: Tend): Promise<readonly string[]> =>
      aboutOf(await tend.call("garden.about", { word: "you" }))
        .split("\n")
        .slice(0, 2);
    expect([await linesOf(g.tendOf(home.id)), await linesOf(builder)]).toEqual([
      [
        `You are ${home.name}, the Tendy of Home, wearing the role ${home.role}.`,
        "You head Home, the garden every other grows in. Nobody is above you.",
      ],
      [
        `You are ${g.roster.roster().entries.find((entry) => entry.id === tendyOf(builder))!.name}, a Tendy wearing the role builder.`,
        `You stand in Home. Above you, nearest first: ${home.name}.`,
      ],
    ]);
  });

  test("a Tendy whose head this machine does not list yet is told it stands below a Tendy on another machine, never that Tendy's id", async () => {
    const g = planted();
    const far = "t-far-head" as TendyId;
    const here = "t-near-reader" as TendyId;
    g.roster.put({
      id: here,
      name: "Sorrel",
      role: "builder" as RoleId,
      parent: far,
      machine: g.roster.roster().entries[0]!.machine,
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
    const lines = aboutOf(
      await g.tendOf(here).call("garden.about", { word: "you" }),
    ).split("\n");
    expect([lines[1], lines[1]!.includes(far)]).toEqual([
      "You stand in the garden of a Tendy on another machine. Above you, nearest first: a Tendy on another machine.",
      false,
    ]);
  });

  test("you ends by sending a Tendy whose role has a skill role to open it before it acts, and says nothing of it to one whose role has none or reads it in its first words", async () => {
    const opening = [
      {
        name: "role",
        description: "What a Reader is for.",
        body: "You are a Reader.",
      },
    ];
    const reader = defineRole({
      id: "reader",
      tools: [],
      listens: [],
      skills: opening,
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
    const inline = defineRole({
      id: "inline",
      tools: [],
      listens: [],
      skills: opening,
      settings: [],
      secrets: [],
      board: "board.garden",
      helpers: [],
      carries: [],
      worksIn: { kind: "folder" },
      programTools: "none",
      palette: "role-1",
      offeredFirst: false,
    });
    const g = planting({
      toolkits: [gardenToolkit],
      roles: [reader, inline, role("builder", [])],
    });
    const ends =
      "What your role asks of you is in your skill `role`: open it before you act.";
    const last = async (tend: Tend): Promise<boolean> =>
      aboutOf(await tend.call("garden.about", { word: "you" }))
        .split("\n")
        .at(-1) === ends;
    expect([
      await last(g.wear("reader")),
      await last(g.wear("inline")),
      await last(g.wear("builder")),
    ]).toEqual([true, false, false]);
  });

  test("you says what the Tendy runs on and the account it stands on: one the person added by its name, a key tag as a key tag, the machine's own sign-in in those words, and nothing of an account a build before did not tell", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const entry = g.roster
      .roster()
      .entries.find((one) => one.id === tendyOf(builder))!;
    const told = async (credential: unknown): Promise<string> => {
      g.roster.put({
        ...entry,
        runsOn: {
          program: "pi" as never,
          credential: credential as never,
          model: "wick-2",
          modelShown: "wick-2",
          effort: "high",
        },
      });
      return aboutOf(await builder.call("garden.about", { word: "you" }))
        .split("\n")
        .find(
          (line) =>
            line.startsWith("You run on ") &&
            !line.startsWith("You run on the machine"),
        )!;
    };
    expect([
      await told({ kind: "home", name: "seat one" }),
      await told({ kind: "tag", name: "team" }),
      await told({ kind: "own" }),
      await told(null),
    ]).toEqual([
      "You run on pi on the account seat one with the model wick-2 at the effort high.",
      "You run on pi on the key tag team with the model wick-2 at the effort high.",
      "You run on pi on the machine's own sign-in with the model wick-2 at the effort high.",
      "You run on pi with the model wick-2 at the effort high.",
    ]);
  });

  test("Home's Tendy is told it heads Home and that nobody is above it", async () => {
    const g = planted();
    const home = g.roster
      .roster()
      .entries.find((entry) => entry.parent === null)!;
    expect(
      aboutOf(
        await g.tendOf(home.id).call("garden.about", { word: "YOU" }),
      ).split("\n")[1],
    ).toBe(
      "You head Home, the garden every other grows in. Nobody is above you.",
    );
  });

  test("a word that is not one is refused with the list of words", async () => {
    const answer = await planted()
      .wear("builder")
      .call("garden.about", { word: "orchard" });
    expect([kindOf(answer), whyOf(answer)]).toEqual([
      "unknown",
      `Tend has no word orchard: the words are ${WORDS.map((one) => one.word).join(", ")}, and you`,
    ]);
  });
});

describe("garden.start under a key", () => {
  const once = (tend: Tend, key: string, brief: string): Json => ({
    ...(beside(tend, "helper", brief) as Record<string, Json>),
    name: named(key),
    once: key,
  });

  test("the same key, role, brief and place start one Tendy and answer it again", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const first = await builder.call(
      "garden.start",
      once(builder, "review 1", "review the change"),
    );
    const again = await builder.call(
      "garden.start",
      once(builder, "review 1", "review the change"),
    );
    const started = g.record().starts;
    expect([
      started.map((start) => [start.role, start.place, start.once]),
      first,
      again,
    ]).toEqual([
      [["helper", "beside", "review 1"]],
      done("started", started[0]!.tendy),
      done("started", started[0]!.tendy),
    ] as never);
  });

  test("another brief under a key that already started one is refused, and another key starts another", async () => {
    const g = planted();
    const builder = g.wear("builder");
    await builder.call(
      "garden.start",
      once(builder, "review 1", "review the change"),
    );
    const other = await builder.call(
      "garden.start",
      once(builder, "review 1", "review it again"),
    );
    const next = await builder.call(
      "garden.start",
      once(builder, "review 2", "review the change"),
    );
    expect([kindOf(other), next.kind, g.record().starts.length]).toEqual([
      "invalid",
      "done",
      2,
    ]);
  });

  test("an empty key and an empty brief are refused and nothing starts", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const kinds = [
      kindOf(
        await builder.call(
          "garden.start",
          once(builder, " ", "review the change"),
        ),
      ),
      kindOf(await builder.call("garden.start", once(builder, "review 1", ""))),
    ];
    expect([kinds, g.record().starts]).toEqual([["invalid", "invalid"], []]);
  });

  test("its words say what the key is for", () => {
    const { says } = PROCEDURES["tendies.start"].tool;
    expect(
      [
        "once",
        "key",
        "answers the Tendy it started",
        "inside",
        "beside",
      ].filter((words) => !says.includes(words)),
    ).toEqual([]);
  });
});

describe("garden.start", () => {
  const parentOf = (
    g: ReturnType<typeof planted>,
    tendy: TendyId,
  ): TendyId | null =>
    g.roster.roster().entries.find((entry) => entry.id === tendy)?.parent ??
    null;

  test("inside starts a Tendy as the caller, in the caller's own garden", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const answer = await builder.call(
      "garden.start",
      inside(builder, "helper", "read the failing test"),
    );
    const started = g.record().starts;
    expect(started).toEqual([
      {
        by: builder.caller.who,
        tendy: started[0]!.tendy,
        role: "helper" as RoleId,
        brief: "read the failing test",
        place: "inside",
        once: null,
        tells: "starter",
      },
    ]);
    expect(answer).toEqual(done("started", started[0]!.tendy));
    expect(parentOf(g, started[0]!.tendy)).toBe(tendyOf(builder));
  });

  test("beside starts a Tendy as the caller, next to it in the garden it stands in", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const answer = await builder.call(
      "garden.start",
      beside(builder, "helper", "review the change"),
    );
    const started = g.record().starts;
    expect(started).toEqual([
      {
        by: builder.caller.who,
        tendy: started[0]!.tendy,
        role: "helper" as RoleId,
        brief: "review the change",
        place: "beside",
        once: null,
        tells: "starter",
      },
    ]);
    expect(answer).toEqual(done("started", started[0]!.tendy));
    expect([
      parentOf(g, started[0]!.tendy),
      parentOf(g, tendyOf(builder)),
    ]).toEqual([g.home, g.home]);
  });

  test("a garden that is neither the caller's own nor the one it stands in is refused as denied, naming both, and an input without its parent is refused as invalid; nothing starts", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const other = g.wear("helper");
    const answer = await builder.call(
      "garden.start",
      inside(other, "helper", "read it"),
    );
    expect(answer).toEqual(
      refused(
        "denied",
        `a Tendy starts another inside its own garden, under its own id ${tendyOf(builder)}, or beside itself in the garden it stands in, under ${g.home}; ${tendyOf(other)} is neither`,
      ),
    );
    expect(
      kindOf(
        await builder.call("garden.start", {
          role: "helper",
          brief: "read it",
        }),
      ),
    ).toBe("invalid");
    expect(g.record().starts).toEqual([]);
  });

  test("its words name both places and what each is for", () => {
    const says = PROCEDURES["tendies.start"].tool.says;
    expect(
      [
        "parent is the id of the garden it starts in",
        "your own id starts it inside your garden",
        "working for you alone",
        "the garden you stand in",
        "a peer on the same project",
      ].filter((words) => !says.includes(words)),
    ).toEqual([]);
  });

  test("its words open on the brief, then say to begin it with the person's own words quoted, then that the new Tendy's folder is its role's to fix and never named in the brief", () => {
    expect(PROCEDURES["tendies.start"].tool.says).toStartWith(
      "Starts a Tendy wearing the role named, with the brief you write yourself: what the work is for. Begin the brief with the person's own words in quotation marks, before anything of yours. The new Tendy works in a folder of its own that its role fixes: its own worktree of the repository chosen for the garden it starts in, when its role works in a worktree. Never name a folder or a path in the brief, and never say there where the work must stop unless the person said so: its role knows when its work ends.",
    );
    expect(PROCEDURES["tendies.start"].tool.says).not.toContain(
      "marked as theirs",
    );
  });

  test("its words end on speaking of a Tendy to the person by its name, never its id", () => {
    expect(PROCEDURES["tendies.start"].tool.says).toEndWith(
      "Speak of a Tendy to the person by its name, as `garden.peers` gives it, never by its id.",
    );
  });

  test("its words start a Tendy for work that should be seen as its own, never one for each piece of the caller's own work", () => {
    const says = PROCEDURES["tendies.start"].tool.says;
    expect([
      says.includes(
        "When a piece of work should be seen as its own, start a Tendy for it",
      ),
      says.includes("Start one for each piece of work"),
    ]).toEqual([true, false]);
  });

  test("a key the start does not take, as an older garden.start's place, is refused naming that key and saying to re-read the tool list, and nothing starts", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const why = whyOf(
      await builder.call("garden.start", {
        ...(inside(builder, "helper", "build the jam shelf") as Record<
          string,
          Json
        >),
        place: "inside",
      }),
    );
    expect([
      why.startsWith('garden.start: The input carries an unknown key "place".'),
      why.endsWith("Your tool list may be older than this daemon; re-read it."),
    ]).toEqual([true, true]);
    expect(g.record().starts).toEqual([]);
  });

  test("an empty brief is refused and nothing starts", async () => {
    const g = planted();
    const builder = g.wear("builder");
    for (const brief of ["", " \n"])
      expect(
        kindOf(
          await builder.call("garden.start", inside(builder, "helper", brief)),
        ),
      ).toBe("invalid");
    expect(g.record().starts).toEqual([]);
  });

  test("a role the garden does not hold is refused by the owner, naming the closest and every role the caller can start, one a line with what it is for", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const answer = await builder.call(
      "garden.start",
      inside(builder, "helpr", "read it"),
    );
    expect(answer.kind === "refused" ? answer.refusal.kind : null).toEqual({
      kind: "unknown",
      closest: expect.arrayContaining(["helper"]),
    });
    expect(whyOf(answer)).toBe(
      [
        "no role is called helpr: you can start these roles:",
        ...STARTABLE,
      ].join("\n"),
    );
    expect(g.record().starts).toEqual([]);
  });

  test("each start goes by the name it is given, so the garden it heads is called by it too", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const answers = [
      await builder.call("garden.start", {
        ...(inside(builder, "helper", "build the jam shelf") as Record<
          string,
          Json
        >),
        name: "Jam shelf",
      }),
      await builder.call("garden.start", {
        ...(inside(builder, "helper", "hang the pantry door") as Record<
          string,
          Json
        >),
        name: "Pantry door",
        once: "pantry",
      }),
      await builder.call("garden.fork", {
        name: "Spice rack",
        role: "helper",
        brief: "build the spice rack",
        place: "inside",
      }),
    ];
    const nameOf = (tendy: TendyId): string | undefined =>
      g.roster.roster().entries.find((entry) => entry.id === tendy)?.name;
    expect(answers.map((answer) => nameOf(startedOf(answer)))).toEqual([
      "Jam shelf",
      "Pantry door",
      "Spice rack",
    ]);
  });

  test("a start with no name, an empty one or one another Tendy goes by is refused in words that say what to pass, and nothing starts", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const taken = g.roster
      .roster()
      .entries.find((entry) => entry.id === tendyOf(builder))!.name;
    const nameless = await builder.call("garden.start", {
      role: "helper",
      parent: tendyOf(builder),
      brief: "build the jam shelf",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
    });
    const empty = await builder.call("garden.start", {
      ...(inside(builder, "helper", "build the jam shelf") as Record<
        string,
        Json
      >),
      name: " ",
    });
    const held = await builder.call("garden.fork", {
      name: taken.toUpperCase(),
      role: "helper",
      brief: "build the jam shelf",
      place: "inside",
    });
    expect([
      kindOf(nameless),
      whyOf(nameless).includes('"name"'),
      whyOf(empty),
      whyOf(held),
      g.record().starts,
    ]).toEqual([
      "invalid",
      true,
      "A name cannot be empty: type the name the new Tendy should go by.",
      `${taken.toUpperCase()} is taken by ${taken}: type a name no other Tendy here goes by.`,
      [],
    ]);
  });

  test("a Tendy's start named null is refused in words that say to name it, and nothing starts, while a toolkit's own start may leave the name to Tend", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const unnamed = await builder.call("garden.start", {
      ...(inside(builder, "helper", "build the jam shelf") as Record<
        string,
        Json
      >),
      name: null,
    });
    const unnamedOnce = await builder.call("garden.start", {
      ...(inside(builder, "helper", "build the jam shelf") as Record<
        string,
        Json
      >),
      name: null,
      once: "jam",
    });
    const byCode = await builder.start({
      role: "helper",
      parent: tendyOf(builder),
      name: null,
      brief: "build the jam shelf",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    expect([
      whyOf(unnamed),
      whyOf(unnamedOnce),
      byCode.kind,
      g.record().starts.length,
    ]).toEqual([NAMED_BY_A_TENDY, NAMED_BY_A_TENDY, "done", 1]);
  });

  test("a Tendy's start reads the tip, and one that names a reading of its own is refused and starts nothing", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const pinned = {
      kind: "commit",
      commit: "a".repeat(40),
      base: null,
      from: { kind: "clone" },
    };
    const asked = await builder.call("garden.start", {
      ...(inside(builder, "helper", "build the jam shelf") as Record<
        string,
        Json
      >),
      reads: pinned,
    });
    const tip = await builder.call("garden.start", {
      ...(inside(builder, "helper", "build the jam shelf") as Record<
        string,
        Json
      >),
      reads: { kind: "tip" },
    });
    expect([
      kindOf(asked),
      whyOf(asked).includes("reads"),
      kindOf(tip),
      g.record().starts,
    ]).toEqual(["invalid", true, "invalid", []]);
  });

  test("its words say to name a start for the work it is for", () => {
    expect(PROCEDURES["tendies.start"].tool.says).toContain(
      "name is what the person will know it by, and its garden too: the project or the piece of work it is for, in 1 to 64 characters no other Tendy goes by.",
    );
  });

  test("its words say what a start may run on, and that the form's own check refuses any other pick", () => {
    const says = PROCEDURES["tendies.start"].tool.says;
    expect([
      says.includes(
        "route is null, so it runs on what the garden's settings choose",
      ),
      says.includes(ROUTE_SAYS),
    ]).toEqual([false, true]);
  });

  test("the Gardener is started inside a garden as any role is", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const answer = await builder.call(
      "garden.start",
      inside(builder, "gardener", "oversee the shelf work"),
    );
    expect([
      answer.kind,
      g.record().starts.map((one) => one.role),
      parentOf(g, startedOf(answer)),
    ]).toEqual(["done", ["gardener"], tendyOf(builder)] as never);
  });
});

describe("a draft: garden.draft, garden.card and garden.begin", () => {
  const drafting = () =>
    gardenDescribedBy(
      {
        toolkits: [gardenToolkit, board],
        roles: [role("builder", []), helperRole],
      },
      KIT_DESCRIBER,
    );
  const PLAN = {
    name: "plan",
    title: "Plan",
    statements: 'Markdown("Three shelves.")',
  };
  const draft = {
    name: "Build the shelf",
    role: "helper",
    place: "inside",
    cards: [PLAN],
  };

  test("a draft starts nothing until it begins, takes cards until then, and is told its brief when it does", async () => {
    const g = drafting();
    const builder = g.wear("builder");
    const drafted = await builder.call("garden.draft", draft);
    const before = g.record().starts.length;
    const card = await builder.call("garden.card", {
      of: "Build the shelf",
      ...PLAN,
      statements: 'Markdown("Four shelves.")',
    });
    const begun = await builder.call("garden.begin", {
      of: "Build the shelf",
      brief: "Build it.",
    });
    const late = await builder.call("garden.card", {
      of: "Build the shelf",
      ...PLAN,
    });
    expect(
      [drafted, before, card, begun, late].map((one) =>
        typeof one === "number" ? one : kindOf(one),
      ),
    ).toEqual(["done", 0, "done", "done", "invalid"]);
    expect(g.record().starts.map((one) => [one.role, one.brief])).toEqual([
      ["helper", "Build it."],
    ] as never);
  });

  test("with cards that say it all, it begins with no brief", async () => {
    const g = drafting();
    const builder = g.wear("builder");
    await builder.call("garden.draft", draft);
    const begun = await builder.call("garden.begin", {
      of: "Build the shelf",
      brief: "",
    });
    expect([kindOf(begun), g.record().starts.length]).toEqual(["done", 1]);
  });

  test("a Tendy beside the one that drafted it may neither write on it nor begin it", async () => {
    const g = drafting();
    await g.wear("builder").call("garden.draft", { ...draft, place: "beside" });
    const other = g.wear("helper");
    const kinds = [
      await other.call("garden.card", { of: "Build the shelf", ...PLAN }),
      await other.call("garden.begin", {
        of: "Build the shelf",
        brief: "Build it.",
      }),
    ].map(kindOf);
    expect([kinds, g.record().starts]).toEqual([["denied", "denied"], []]);
  });

  test("a place that is neither, an empty brief and a name nobody has are refused", async () => {
    const g = drafting();
    const builder = g.wear("builder");
    await builder.call("garden.draft", { ...draft, cards: [] });
    const kinds = await Promise.all([
      builder.call("garden.draft", { ...draft, place: "below" }),
      builder.call("garden.begin", { of: "Build the shelf", brief: " " }),
      builder.call("garden.begin", { of: "Nobody", brief: "Build it." }),
    ]);
    expect([kinds.map(kindOf), g.record().starts]).toEqual([
      ["invalid", "invalid", "unknown"],
      [],
    ]);
  });
});

describe("garden.fork", () => {
  test("starts a Tendy inside or beside as a fork of the caller's own conversation, answering it at once as garden.start does", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const inside = await builder.call("garden.fork", {
      name: "Build the first shelf",
      role: "helper",
      brief: "build the first shelf",
      place: "inside",
    });
    const beside = await builder.call("garden.fork", {
      name: "Build the second shelf",
      role: "helper",
      brief: "build the second shelf",
      place: "beside",
    });
    const started = g.record().starts;
    expect([inside, beside]).toEqual([
      done("started", started[0]!.tendy),
      done("started", started[1]!.tendy),
    ]);
    expect([
      started.map((one) => [one.by, one.role, one.brief, one.place]),
      g.record().forks,
    ]).toEqual([
      [
        [builder.caller.who, "helper", "build the first shelf", "inside"],
        [builder.caller.who, "helper", "build the second shelf", "beside"],
      ],
      [started[0]!.tendy, started[1]!.tendy],
    ] as never);
  });

  test("an empty brief and a place that is neither are refused, and nothing starts", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const kinds = [
      kindOf(
        await builder.call("garden.fork", {
          name: "Shelf work",
          role: "helper",
          brief: " ",
          place: "inside",
        }),
      ),
      kindOf(
        await builder.call("garden.fork", {
          name: "Read it",
          role: "helper",
          brief: "read it",
          place: "below",
        }),
      ),
    ];
    expect([kinds, g.record().starts, g.record().forks]).toEqual([
      ["invalid", "invalid"],
      [],
      [],
    ]);
  });

  test("the person forks no conversation of their own, and is refused in words", async () => {
    const g = planted();
    const answer = await g.press(g.home).call("garden.fork", {
      name: "Read it",
      role: "helper",
      brief: "read it",
      place: "inside",
    });
    expect([whyOf(answer), g.record().forks]).toEqual([
      "a fork carries the conversation of the Tendy that asks for it, so a Tendy forks only in its own call: the person, a supervisor, a toolkit's own hand and a listener start a Tendy fresh with garden.start",
      [],
    ]);
  });

  test("its words say when a fork is worth it, what it costs, and when it is taken", () => {
    const says =
      Object.entries(gardenToolkit.tools).find(([name]) => name === "fork")?.[1]
        .says ?? "";
    expect(
      [
        "garden.start",
        "inside",
        "beside",
        "your turn ends",
        "needs what was said",
        "whole conversation",
        "start fresh",
        "your program",
      ].filter((words) => !says.includes(words)),
    ).toEqual([]);
  });
});

const listedAll = (peers: Json): Answer => doneAll({ peers, next: null });

type Listed = {
  readonly peers: readonly {
    readonly id: string;
    readonly result: { readonly id: string; readonly words: string } | null;
  }[];
  readonly next: string | null;
};

const listing = (answer: Answer): Listed => {
  if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
  return answer.done as unknown as Listed;
};

const LONG = "Landed the change and pushed it. ".repeat(120).trim();

const crowded = (
  beside: number,
  words: string,
  toolkits: readonly Toolkit[] = [],
) => {
  const g = planting({
    toolkits: [gardenToolkit, ...toolkits],
    roles: [
      role("builder", []),
      role("bare", []),
      role(
        "looker",
        toolkits.map((one) => `${one.id}.look`),
      ),
    ],
  });
  const home = g.roster.roster().entries[0]!;
  const ids = Array.from({ length: beside }, (_, at) => `t-beside-${at}`);
  const put = (id: string) =>
    g.roster.put({
      ...home,
      id: id as TendyId,
      name: id,
      role: "bare" as RoleId,
      parent: g.home,
      result: {
        id: `result-${id}`,
        outcome: "done",
        words,
        at: "2026-12-14T09:00:00.000Z",
      } as never,
    });
  ids.forEach(put);
  return { g, ids, put };
};

const pagesFrom = async (tend: Tend): Promise<readonly Listed[]> => {
  const pages = [listing(await tend.call("garden.peers", {}))];
  while (pages.at(-1)!.next !== null)
    pages.push(
      listing(await tend.call("garden.peers", { from: pages.at(-1)!.next })),
    );
  return pages;
};

describe("garden.peers in a big garden", () => {
  test("a long result is cut to its opening words and ends in …, a short one is whole, and garden.result still reads all of it", async () => {
    const { g, ids } = crowded(1, LONG);
    const reader = g.wear("builder");
    const cut = listing(await reader.call("garden.peers", {})).peers.find(
      (one) => one.id === ids[0],
    )!.result!;
    expect(cut.words.endsWith("…")).toBe(true);
    expect(LONG.startsWith(cut.words.slice(0, -1))).toBe(true);
    expect(cut.words.length).toBeLessThanOrEqual(160);
    expect(cut).toEqual({
      id: `result-${ids[0]}`,
      outcome: "done",
      words: cut.words,
      at: "2026-12-14T09:00:00.000Z",
    } as never);
    const whole = await reader.call("garden.result", { of: ids[0]! });
    expect(whole.kind === "done" ? whole.done.result : null).toMatchObject({
      words: LONG,
    });
  });

  test("an opening is never cut inside a character", async () => {
    const { g, ids } = crowded(1, "🌱".repeat(400));
    const words = listing(
      await g.wear("builder").call("garden.peers", {}),
    ).peers.find((one) => one.id === ids[0])!.result!.words;
    expect(words).toMatch(/^(🌱)+…$/u);
  });

  test("a crowd comes in pages a program shows whole, and following next lists every Tendy once, the caller first", async () => {
    const { g, ids } = crowded(200, LONG);
    const reader = g.wear("builder");
    const pages = await pagesFrom(reader);
    expect(pages.length).toBeGreaterThan(1);
    expect(
      pages.filter((page) => JSON.stringify(page).length > 20_000),
    ).toEqual([]);
    expect(pages.flatMap((page) => page.peers.map((one) => one.id))).toEqual([
      tendyOf(reader),
      ...ids,
    ]);
  });

  test("a Tendy that ends between two pages hides no other", async () => {
    const { g, ids } = crowded(200, LONG);
    const reader = g.wear("builder");
    const first = listing(await reader.call("garden.peers", {}));
    const entry = getTendy(g.roster.roster(), ids[0]! as TendyId)!;
    g.roster.put({ ...entry, parent: "t-elsewhere" as TendyId });
    const second = listing(
      await reader.call("garden.peers", { from: first.next }),
    );
    expect(second.peers[0]!.id).toBe(ids[first.peers.length - 1]!);
  });

  test("a Tendy too big for a page has one of its own, and the next page goes on after it", async () => {
    const { g, ids, put } = crowded(2, "done");
    put("t-big");
    const big = getTendy(g.roster.roster(), "t-big" as TendyId)!;
    g.roster.put({ ...big, name: "x".repeat(40_000) });
    put("t-last");
    const reader = g.wear("builder");
    const pages = await pagesFrom(reader);
    expect(pages.map((page) => page.peers.map((one) => one.id))).toEqual([
      [tendyOf(reader), ...ids],
      ["t-big"],
      ["t-last"],
    ]);
  });

  test("a from that names nobody listed is refused, saying how to start again", async () => {
    const { g } = crowded(3, LONG);
    const answer = await g
      .wear("builder")
      .call("garden.peers", { from: "t-gone" });
    expect([kindOf(answer), whyOf(answer)]).toEqual([
      "invalid",
      "t-gone is not among the Tendies you see now: call garden.peers without from to start again.",
    ]);
  });

  test("a listener gets every Tendy at once with its whole words, since its code looks for one by id", async () => {
    const heard: Answer[] = [];
    const watch = defineToolkit({
      id: "watch",
      name: "Watch",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        look: {
          says: "Looks.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async () => done("looked", true),
        },
      },
      listens: [
        {
          id: "beside",
          every: 60_000,
          when: async () => heard.length === 0,
          then: async (tend) => {
            heard.push(await tend.call("garden.peers", {}));
            return { kind: "settled" };
          },
        },
      ],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
    });
    const { g, ids } = crowded(200, LONG, [watch]);
    g.wear("looker");
    await g.advance(60_000);
    await g.acted();
    const all = listing(heard[0]!);
    expect([all.next, all.peers.length]).toEqual([null, ids.length + 1]);
    expect(all.peers.at(-1)!.result!.words).toBe(LONG);
  });

  test("a listener a Tendy wrote itself gets them all at once too", async () => {
    const { g, ids } = crowded(200, LONG);
    const heard: Answer[] = [];
    const looks = "async (tend) => tend.call('garden.peers', {})";
    g.isolate.teach(looks, async (tend) => {
      heard.push(await tend.call("garden.peers", {}));
      return null;
    });
    await g
      .wear("builder")
      .listen({ id: "beside", every: 60_000, when: looks, then: looks });
    await g.advance(60_000);
    await g.acted();
    const all = listing(heard[0]!);
    expect([all.next, all.peers.length]).toEqual([null, ids.length + 1]);
    expect(all.peers.at(-1)!.result!.words).toBe(LONG);
  });
});

describe("garden.peers", () => {
  test("answers the caller, the Tendies beside it in its garden and those below it, never a helper or a Tendy of another garden", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const other = tendyOf(g.wear("bare"));
    const home = g.roster.roster().entries[0]!;
    g.roster.put({
      ...home,
      id: "t-supervisor-help" as TendyId,
      name: "help",
      role: "helper" as RoleId,
      parent: other,
      helping: "safety-rules" as ToolkitId,
    });
    g.roster.put({
      ...home,
      id: "t-elsewhere" as TendyId,
      name: "elsewhere",
      role: "bare" as RoleId,
      parent: other,
    });
    g.roster.put({
      ...home,
      id: "t-below" as TendyId,
      name: "below",
      role: "bare" as RoleId,
      parent: tendyOf(builder),
    });
    const answer = await builder.call("garden.peers", {});
    expect(answer).toEqual(
      listedAll([
        {
          id: tendyOf(builder),
          name: "sprout 1",
          role: "builder",
          parent: g.home,
          state: { kind: "idle" },
          status: "idle",
          result: null,
        },
        {
          id: other,
          name: "sprout 2",
          role: "bare",
          parent: g.home,
          state: { kind: "idle" },
          status: "idle",
          result: null,
        },
        {
          id: "t-below",
          name: "below",
          role: "bare",
          parent: tendyOf(builder),
          state: { kind: "idle" },
          status: "idle",
          result: null,
        },
      ]),
    );
  });

  test("each peer's status is its state in words: a wait, a stall and a question, and reading them writes, arms and wakes nothing", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const home = g.roster.roster().entries[0]!;
    g.roster.put({
      ...home,
      id: "t-waits" as TendyId,
      name: "Fern",
      role: "bare" as RoleId,
      parent: tendyOf(builder),
      state: { kind: "waits", forStep: "Sorrel" },
    });
    g.roster.put({
      ...home,
      id: "t-missed" as TendyId,
      name: "Sorrel",
      role: "bare" as RoleId,
      parent: tendyOf(builder),
      state: {
        kind: "missed",
        owes: "garden.leaveResult",
        owedTo: "sprout 1",
        failure: "it went idle again with no result after its reminder",
        at: "2026-12-14T09:00:00.000Z" as never,
      },
    });
    g.roster.put({
      ...home,
      id: "t-asks" as TendyId,
      name: "Reed",
      role: "bare" as RoleId,
      parent: tendyOf(builder),
      state: {
        kind: "waitingOnYou",
        ask: "ask-1" as never,
        since: "2026-12-14T09:00:00.000Z" as never,
      },
    });
    const before = [JSON.stringify(g.record()), g.clock.pending()];
    const answer = await builder.call("garden.peers", {});
    await builder.call("garden.peers", {});
    expect([JSON.stringify(g.record()), g.clock.pending()]).toEqual(before);
    const listed =
      answer.kind === "done"
        ? (answer.done.peers as readonly {
            readonly id: string;
            readonly status: string;
          }[])
        : [];
    expect(
      ["t-waits", "t-missed", "t-asks"].map(
        (id) => listed.find((one) => one.id === id)?.status,
      ),
    ).toEqual([
      "waits for Sorrel",
      "Stalled · owes garden.leaveResult to sprout 1 · it went idle again with no result after its reminder",
      "needs you",
    ]);
  });

  test("a garden sleeping in the Backyard is listed with the garden it grew in as its parent, never the Backyard", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const home = g.roster.roster().entries[0]!;
    const until = "2026-12-14T09:00:00.000Z" as never;
    g.roster.put({
      ...home,
      id: "t-yard" as TendyId,
      name: "Backyard",
      role: "bare" as RoleId,
      parent: g.home,
    });
    g.roster.put({
      ...home,
      id: "t-asleep" as TendyId,
      name: "asleep",
      role: "bare" as RoleId,
      parent: "t-yard" as TendyId,
      snooze: {
        kind: "snoozed",
        until,
        with: "t-asleep" as TendyId,
        grewIn: tendyOf(builder),
      },
    });
    const answer = await builder.call("garden.peers", {});
    const listed =
      answer.kind === "done"
        ? (answer.done.peers as readonly {
            readonly id: string;
            readonly parent: string;
          }[])
        : [];
    expect(listed.find((one) => one.id === "t-asleep")?.parent).toBe(
      tendyOf(builder),
    );
  });

  test("Home's Tendy is listed by the name it is kept under", async () => {
    const g = planted();
    const home = g.roster
      .roster()
      .entries.find((entry) => entry.parent === null)!;
    const answer = await g.tendOf(home.id).call("garden.peers", {});
    const listed =
      answer.kind === "done"
        ? (answer.done.peers as readonly {
            readonly id: string;
            readonly name: string;
          }[])
        : [];
    expect(listed.find((one) => one.id === home.id)?.name).toBe(home.name);
  });

  test("the person's call from a Tendy's board answers what that Tendy's own call answers, and not the whole roster", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const other = g.wear("bare");
    g.roster.put({
      ...g.roster.roster().entries[0]!,
      id: "t-elsewhere" as TendyId,
      name: "elsewhere",
      role: "bare" as RoleId,
      parent: tendyOf(other),
    });
    expect(await g.press(tendyOf(builder)).call("garden.peers", {})).toEqual(
      await builder.call("garden.peers", {}),
    );
  });
});

type Grown = {
  readonly g: ReturnType<typeof planted>;
  readonly lead: Tend;
  readonly child: Tend;
  readonly grandchild: TendyId;
  readonly peer: Tend;
};

const grown = async (): Promise<Grown> => {
  const g = planted();
  const lead = g.wear("builder");
  const child = g.tendOf(
    startedOf(
      await lead.call(
        "garden.start",
        inside(lead, "builder", "stock the shelf"),
      ),
    ),
  );
  const grandchild = startedOf(
    await child.call("garden.start", inside(child, "helper", "count the jars")),
  );
  const peer = g.wear("builder");
  return { g, lead, child, grandchild, peer };
};

const nameOf = (g: ReturnType<typeof planted>, tendy: TendyId): string =>
  g.roster.roster().entries.find((entry) => entry.id === tendy)?.name ?? "";

describe("garden.end", () => {
  test("ends a Tendy one level down named by its name or its id, and keeps the why", async () => {
    const { g, lead, child, grandchild } = await grown();
    const byName = await child.call("garden.end", {
      of: nameOf(g, grandchild),
      why: "the jars are counted",
    });
    const byId = await lead.call("garden.end", {
      of: tendyOf(child),
      why: "the shelf is stocked",
    });
    expect([byName, byId, g.record().ends]).toEqual([
      done("ended", grandchild),
      done("ended", tendyOf(child)),
      [
        { tendy: grandchild, why: "the jars are counted" },
        { tendy: tendyOf(child), why: "the shelf is stocked" },
      ],
    ]);
  });

  test("a Tendy two levels down and one beside are in sight but not the caller's, refused as denied naming the Tendy above it, who may end it, and listing the caller's own; one of another garden is unknown; nothing ends", async () => {
    const { g, lead, child, grandchild, peer } = await grown();
    const twoDown = await lead.call("garden.end", {
      of: grandchild,
      why: "tidy",
    });
    const beside = await lead.call("garden.end", {
      of: nameOf(g, tendyOf(peer)),
      why: "tidy",
    });
    const elsewhere = await child.call("garden.end", {
      of: nameOf(g, tendyOf(peer)),
      why: "tidy",
    });
    const none = await peer.call("garden.end", {
      of: nameOf(g, tendyOf(child)),
      why: "tidy",
    });
    const [childName, grandchildName, peerName] = [
      nameOf(g, tendyOf(child)),
      nameOf(g, grandchild),
      nameOf(g, tendyOf(peer)),
    ];
    const home = getTendy(g.roster.roster(), tendyOf(peer))!.parent!;
    expect(
      [twoDown, beside, elsewhere, none].map((answer) => [
        kindOf(answer),
        whyOf(answer),
      ]),
    ).toEqual([
      [
        "denied",
        `${grandchildName} (${grandchild}) is not yours to end: it stands one level down from ${childName} (${tendyOf(child)}), who may end it. The Tendies one level down in your garden are ${childName} (${tendyOf(child)}).`,
      ],
      [
        "denied",
        `${peerName} (${tendyOf(peer)}) is not yours to end: it stands one level down from ${nameOf(g, home)} (${home}), who may end it. The Tendies one level down in your garden are ${childName} (${tendyOf(child)}).`,
      ],
      [
        "unknown",
        `${peerName} names none of the Tendies one level down in your garden, and they are ${grandchildName} (${grandchild})`,
      ],
      [
        "unknown",
        `${childName} names none of the Tendies one level down in your garden, and you have none`,
      ],
    ]);
    expect(g.record().ends).toEqual([]);
  });

  test("a name that Tendies in sight share, none of them the caller's, is refused naming them all, and one the caller's own shares picks its own", async () => {
    const { g, lead, child, grandchild, peer } = await grown();
    g.roster.put({
      ...getTendy(g.roster.roster(), grandchild)!,
      name: nameOf(g, tendyOf(peer)),
    });
    const [twin, childName] = [
      nameOf(g, tendyOf(peer)),
      nameOf(g, tendyOf(child)),
    ];
    const shared = await lead.call("garden.end", { of: twin, why: "tidy" });
    g.roster.put({
      ...getTendy(g.roster.roster(), grandchild)!,
      name: nameOf(g, tendyOf(child)),
    });
    const own = await lead.call("garden.rename", {
      of: nameOf(g, tendyOf(child)),
      name: "shelf stocker",
    });
    const [first, second] = [tendyOf(peer), grandchild].sort();
    expect([
      kindOf(shared),
      whyOf(shared),
      own,
      nameOf(g, tendyOf(child)),
    ]).toEqual([
      "invalid",
      `${twin} names 2 Tendies you can see, and none of them is yours to end: ${twin} (${first}) and ${twin} (${second}). The Tendies one level down in your garden are ${childName} (${tendyOf(child)}).`,
      done("name", "shelf stocker"),
      "shelf stocker",
    ]);
  });

  test("a Tendy naming itself is denied in words that say it is itself, and lists its own", async () => {
    const { g, lead, child, grandchild } = await grown();
    const [leadName, childName] = [
      nameOf(g, tendyOf(lead)),
      nameOf(g, tendyOf(child)),
    ];
    const ends = await lead.call("garden.end", { of: leadName, why: "tidy" });
    const renames = await child.call("garden.rename", {
      of: tendyOf(child),
      name: "me",
    });
    expect([
      [kindOf(ends), whyOf(ends)],
      [kindOf(renames), whyOf(renames)],
      g.record().ends,
      nameOf(g, tendyOf(child)),
    ]).toEqual([
      [
        "denied",
        `${leadName} (${tendyOf(lead)}) is you, not one of the Tendies one level down in your garden. The Tendies one level down in your garden are ${childName} (${tendyOf(child)}).`,
      ],
      [
        "denied",
        `${childName} (${tendyOf(child)}) is you, not one of the Tendies one level down in your garden. The Tendies one level down in your garden are ${nameOf(g, grandchild)} (${grandchild}).`,
      ],
      [],
      childName,
    ]);
  });

  test("a name two Tendies one level down share is refused naming both, and a helper a toolkit started is none of the caller's", async () => {
    const { g, lead, child } = await grown();
    const twin = startedOf(
      await lead.call(
        "garden.start",
        inside(lead, "helper", "stock the other shelf"),
      ),
    );
    g.roster.put({
      ...g.roster.roster().entries.find((entry) => entry.id === twin)!,
      name: nameOf(g, tendyOf(child)),
    });
    g.roster.put({
      ...g.roster.roster().entries.find((entry) => entry.id === twin)!,
      id: "t-helper" as TendyId,
      name: "watcher",
      helping: "safety-rules" as ToolkitId,
    });
    const shared = await lead.call("garden.end", {
      of: nameOf(g, twin),
      why: "tidy",
    });
    const helper = await lead.call("garden.end", {
      of: "t-helper",
      why: "tidy",
    });
    const [first, second] = [tendyOf(child), twin].sort();
    expect([kindOf(shared), whyOf(shared), kindOf(helper)]).toEqual([
      "invalid",
      `${nameOf(g, twin)} names 2 of the Tendies one level down in your garden: ${nameOf(g, first!)} (${first}) and ${nameOf(g, second!)} (${second}). Name one by its full id.`,
      "unknown",
    ]);
  });

  test("its words say it ends one level down, keeps why, and that an ended Tendy is archived and Tend asks the person to delete or keep it", () => {
    const says = gardenToolkit.tools.end.says;
    expect(
      [
        "one level down",
        "why",
        "deeper down",
        "archived",
        "Tend itself asks the person whether to delete or keep it",
      ].filter((words) => !says.includes(words)),
    ).toEqual([]);
  });

  test("its words say the answer tells what became of the ended Tendy's work, and that work on no pushed branch is on no branch a pull request can open from", () => {
    const says = gardenToolkit.tools.end.says;
    expect(
      [
        "what became of its work",
        "on no branch a pull request can open from",
      ].filter((words) => !says.includes(words)),
    ).toEqual([]);
  });

  test("its answer is the one Tend gives for the end, what became of the work included, passed on whole", async () => {
    const { lead, child } = await grown();
    const fated = doneAll({
      ended: tendyOf(child),
      work: "Its folder is kept, since it holds changes that are not committed.",
      folder: "/trees/kept",
      why: "/trees/kept has changes that are not committed",
    });
    const answer = await gardenToolkit.tools.end.call(
      { ...lead, end: async () => fated },
      { of: tendyOf(child), why: "the shelf is stocked" },
    );
    expect(answer).toEqual(fated);
  });
});

describe("garden.rename", () => {
  test("renames a Tendy one level down by its name or its id, by the person's name rules", async () => {
    const { g, child, grandchild, peer } = await grown();
    const renamed = await child.call("garden.rename", {
      of: nameOf(g, grandchild),
      name: "  jar   counter ",
    });
    const taken = await child.call("garden.rename", {
      of: grandchild,
      name: nameOf(g, tendyOf(peer)),
    });
    const empty = await child.call("garden.rename", {
      of: grandchild,
      name: " ",
    });
    expect([
      renamed,
      nameOf(g, grandchild),
      kindOf(taken),
      kindOf(empty),
    ]).toEqual([
      done("name", "jar counter"),
      "jar counter",
      "invalid",
      "invalid",
    ]);
  });

  test("one two levels down is denied naming the Tendy above it, who may rename it, one out of sight is unknown, and the name stays", async () => {
    const { g, lead, child, grandchild } = await grown();
    const was = nameOf(g, grandchild);
    const twoDown = await lead.call("garden.rename", {
      of: grandchild,
      name: "jars",
    });
    const above = await child.call("garden.rename", {
      of: tendyOf(lead),
      name: "lead",
    });
    expect([
      [kindOf(twoDown), whyOf(twoDown)],
      kindOf(above),
      nameOf(g, grandchild),
    ]).toEqual([
      [
        "denied",
        `${was} (${grandchild}) is not yours to rename: it stands one level down from ${nameOf(g, tendyOf(child))} (${tendyOf(child)}), who may rename it. The Tendies one level down in your garden are ${nameOf(g, tendyOf(child))} (${tendyOf(child)}).`,
      ],
      "unknown",
      was,
    ]);
  });
});

describe("garden.changeRole", () => {
  const roleOf = (
    g: ReturnType<typeof planted>,
    tendy: TendyId,
  ): RoleId | null =>
    g.roster.roster().entries.find((entry) => entry.id === tendy)?.role ?? null;

  test("changes the role of a Tendy one level down named by its name or its id, and a role no one is called is refused naming the closest", async () => {
    const { g, child, grandchild } = await grown();
    const misspelled = await child.call("garden.changeRole", {
      of: grandchild,
      role: "buildr",
    });
    const changed = await child.call("garden.changeRole", {
      of: nameOf(g, grandchild),
      role: "builder",
    });
    expect([kindOf(misspelled), changed, roleOf(g, grandchild)]).toEqual([
      "unknown",
      done("role", "builder"),
      "builder" as RoleId,
    ]);
  });

  test("one two levels down is denied naming the Tendy above it, who may change its role, one out of sight is unknown, and the role stays", async () => {
    const { g, lead, child, grandchild, peer } = await grown();
    const twoDown = await lead.call("garden.changeRole", {
      of: grandchild,
      role: "bare",
    });
    const elsewhere = await child.call("garden.changeRole", {
      of: tendyOf(peer),
      role: "bare",
    });
    expect([
      [kindOf(twoDown), whyOf(twoDown)],
      kindOf(elsewhere),
      roleOf(g, grandchild),
    ]).toEqual([
      [
        "denied",
        `${nameOf(g, grandchild)} (${grandchild}) is not yours to change the role of: it stands one level down from ${nameOf(g, tendyOf(child))} (${tendyOf(child)}), who may change its role. The Tendies one level down in your garden are ${nameOf(g, tendyOf(child))} (${tendyOf(child)}).`,
      ],
      "unknown",
      "helper" as RoleId,
    ]);
  });

  test("its words say it changes the role of a Tendy one level down, and that Tendy is told who changed it", () => {
    expect(gardenToolkit.tools.changeRole!.says).toContain("one level down");
    expect(gardenToolkit.tools.changeRole!.says).toContain("told");
  });

  test("its words say nobody else is told, garden.peers shows the new role, and it may move to another program", () => {
    expect(gardenToolkit.tools.changeRole!.says).toEndWith(
      "Nobody else is told: `garden.peers` shows its new role. It may move to another program.",
    );
  });
});

describe("garden.archived", () => {
  const ended = async (): Promise<Grown & { readonly name: string }> => {
    const tree = await grown();
    const name = nameOf(tree.g, tree.grandchild);
    await tree.child.call("garden.end", {
      of: tree.grandchild,
      why: "the jars are counted",
    });
    return { ...tree, name };
  };

  test("archived lists the caller's own ended Tendies one level down with when and why each ended and its result; another's are not listed", async () => {
    const { lead, child, grandchild, name } = await ended();
    const listed = await child.call("garden.archived", {});
    const rows =
      listed.kind === "done"
        ? (listed.done.archived as readonly { readonly [key: string]: Json }[])
        : [];
    expect([
      rows.map((row) => [
        row.id,
        row.name,
        row.role,
        typeof row.endedAt,
        row.why,
        row.result,
      ]),
      await lead.call("garden.archived", {}),
    ]).toEqual([
      [[grandchild, name, "helper", "string", "the jars are counted", null]],
      done("archived", []),
    ]);
  });
});

contract.baseReads(
  (toolkits, roles) => planting({ toolkits, roles }),
  gardenToolkit,
);

describe("a garden's repository, among those the machine holds", () => {
  const ORCHARD = "/work/orchard";
  const BRAMBLE = "/work/bramblegate";
  const LANTERN = "/work/lantern-post";
  const holding = () => {
    const g = planted();
    g.clone(ORCHARD);
    g.clone(BRAMBLE);
    g.choose("repository", ORCHARD);
    return g;
  };
  const read = (answer: Answer): Json =>
    answer.kind === "done" ? answer.done : whyOf(answer);
  const startedInside = async (g: ReturnType<typeof planted>) => {
    const lead = g.wear("builder");
    const inside = startedOf(
      await lead.call("garden.start", {
        ...(startUnder(
          tendyOf(lead),
          "helper",
          "read the frost tables",
        ) as Record<string, Json>),
        name: "Mossfield",
      }),
    );
    return { lead, inside, tend: g.tendOf(inside) };
  };

  test("garden.repositories answers the repositories this machine holds and the one the caller's garden works in: the garden's above while it has none of its own", async () => {
    const g = holding();
    const { tend } = await startedInside(g);
    expect(read(await tend.call("garden.repositories", {}))).toEqual({
      held: [BRAMBLE, ORCHARD],
      works: ORCHARD,
      from: "above",
    });
  });

  test("garden.chooseRepository gives a Tendy's own garden one the machine holds, and once chosen it no longer follows the garden above", async () => {
    const g = holding();
    const { tend } = await startedInside(g);
    const chose = await tend.call("garden.chooseRepository", {
      garden: "own",
      repository: BRAMBLE,
    });
    g.clone(LANTERN);
    g.choose("repository", LANTERN);
    expect([chose, read(await tend.call("garden.repositories", {}))]).toEqual([
      done("chosen", BRAMBLE),
      { held: [BRAMBLE, LANTERN, ORCHARD], works: BRAMBLE, from: "own" },
    ] as never);
  });

  test("a Tendy chooses for a garden it started inside its own, and that garden works in it", async () => {
    const g = holding();
    const { lead, tend } = await startedInside(g);
    const chose = await lead.call("garden.chooseRepository", {
      garden: "Mossfield",
      repository: BRAMBLE,
    });
    expect([
      chose.kind,
      read(await tend.call("garden.repositories", {})),
    ]).toEqual([
      "done",
      { held: [BRAMBLE, ORCHARD], works: BRAMBLE, from: "own" },
    ] as never);
  });

  test("a repository the machine does not hold is refused with the list, a garden neither its own nor one it started is refused, and on a machine that holds none settings.change is named", async () => {
    const g = holding();
    const { tend } = await startedInside(g);
    const other = g.wear("builder");
    const otherName = getTendy(g.roster.roster(), tendyOf(other))!.name;
    const unheld = await tend.call("garden.chooseRepository", {
      garden: "own",
      repository: "/work/quillworth",
    });
    const notTheirs = await tend.call("garden.chooseRepository", {
      garden: otherName,
      repository: BRAMBLE,
    });
    const nobody = await tend.call("garden.chooseRepository", {
      garden: "Quillworth",
      repository: BRAMBLE,
    });
    const empty = await (
      await startedInside(planted())
    ).tend.call("garden.chooseRepository", {
      garden: "own",
      repository: BRAMBLE,
    });
    expect(
      [unheld, notTheirs, nobody, empty].map((one) => [
        kindOf(one),
        whyOf(one),
      ]),
    ).toEqual([
      [
        "invalid",
        '"/work/quillworth" is not a repository this machine holds: name one of /work/bramblegate, /work/orchard',
      ],
      [
        "unknown",
        `${otherName} names none of the Tendies one level down in your garden, and you have none`,
      ],
      [
        "unknown",
        "Quillworth names none of the Tendies one level down in your garden, and you have none",
      ],
      [
        "invalid",
        "this machine holds no repository yet, so \"/work/bramblegate\" cannot be chosen with garden.chooseRepository: the Tendy heading the garden proposes it as the garden's repository with settings.change, and the person's Save writes it",
      ],
    ]);
  });

  test("a garden that works in a repository of its own is never chosen for again: its own Tendy and the one that started it are refused, naming what it works in and that changing it is the person's, on its board", async () => {
    const g = holding();
    const { lead, tend } = await startedInside(g);
    const first = await lead.call("garden.chooseRepository", {
      garden: "Mossfield",
      repository: BRAMBLE,
    });
    const again = await lead.call("garden.chooseRepository", {
      garden: "Mossfield",
      repository: ORCHARD,
    });
    const itself = await tend.call("garden.chooseRepository", {
      garden: "own",
      repository: ORCHARD,
    });
    const refusal = [
      "denied",
      "Mossfield already works in /work/bramblegate: changing it is the person's, on Mossfield's board",
    ];
    expect([
      kindOf(first),
      [kindOf(again), whyOf(again)],
      [kindOf(itself), whyOf(itself)],
      read(await tend.call("garden.repositories", {})),
    ]).toEqual([
      "done",
      refusal,
      refusal,
      { held: [BRAMBLE, ORCHARD], works: BRAMBLE, from: "own" },
    ] as never);
  });

  test("Home's repository is never chosen by a Tendy, chosen or not: it is the person's, on Home's board", async () => {
    const chosen = holding();
    const none = planted();
    none.clone(BRAMBLE);
    const homeOf = (g: ReturnType<typeof planted>) =>
      g.tendOf(
        g.roster.roster().entries.find((one) => one.parent === null)!.id,
      );
    const over = await homeOf(chosen).call("garden.chooseRepository", {
      garden: "own",
      repository: BRAMBLE,
    });
    const first = await homeOf(none).call("garden.chooseRepository", {
      garden: "own",
      repository: BRAMBLE,
    });
    expect([over, first].map((one) => [kindOf(one), whyOf(one)])).toEqual([
      [
        "denied",
        "Home works in /work/orchard: changing it is the person's, on Home's board",
      ],
      [
        "denied",
        "Home works in no repository yet: choosing one is the person's, on Home's board",
      ],
    ]);
  });

  test("a garden is named among those one level down in the caller's own, so one of the same name started elsewhere never stands in for it", async () => {
    const g = holding();
    const { lead, tend } = await startedInside(g);
    const far = getTendy(g.roster.roster(), tendyOf(lead))!;
    g.roster.put({
      ...far,
      id: "t-far-mossfield" as TendyId,
      name: "Mossfield",
      machine: "m-far" as never,
    });
    const chose = await lead.call("garden.chooseRepository", {
      garden: "Mossfield",
      repository: BRAMBLE,
    });
    expect([
      chose.kind,
      read(await tend.call("garden.repositories", {})),
    ]).toEqual([
      "done",
      { held: [BRAMBLE, ORCHARD], works: BRAMBLE, from: "own" },
    ] as never);
  });

  test("a garden neither the caller's own nor one inside it is refused in words that say so, as the code checks it", async () => {
    const g = holding();
    const { tend } = await startedInside(g);
    const other = tendyOf(g.wear("builder"));
    const otherName = getTendy(g.roster.roster(), other)!.name;
    const answer = await tend.chooseRepository(other, BRAMBLE);
    expect([kindOf(answer), whyOf(answer)]).toEqual([
      "denied",
      `${otherName} is neither your own garden nor one inside it: choose for your own garden or one inside it`,
    ]);
  });

  test("on a machine that holds none, garden.repositories says so", async () => {
    const { tend } = await startedInside(planted());
    expect(read(await tend.call("garden.repositories", {}))).toEqual({
      held: [],
      works: null,
      from: "none",
    });
  });
});

describe("waiting for a peer's result", () => {
  test("a peer result wakes its waiter once without a timer, and a result already there needs no wait", async () => {
    const g = planted();
    const worker = g.wear("builder");
    const peer = g.wear("bare");
    const wait = () => worker.call("garden.waitFor", { of: "sprout 2" });
    expect(kindOf(await wait())).toBe("done");
    expect(kindOf(await wait())).toBe("done");
    expect(g.promised(tendyOf(worker))).toEqual([]);
    expect(g.record().mails).toEqual([]);
    await peer.call("garden.leaveResult", {
      outcome: "done",
      words: "Exported.",
    });
    expect(g.record().mails.map((one) => one.to)).toEqual([tendyOf(worker)]);
    expect(g.promised(tendyOf(worker))).toEqual([]);
    expect(await wait()).toMatchObject({
      kind: "done",
      done: { result: { words: "Exported." } },
    });
    expect(g.promised(tendyOf(worker))).toEqual([]);
  });

  test("a wait for a later result skips the last one, and ends if the peer leaves", async () => {
    const g = planted();
    const worker = g.wear("builder");
    const peer = g.wear("bare");
    await peer.call("garden.leaveResult", {
      outcome: "done",
      words: "First pass.",
    });
    const after = getTendy(worker.roster(), tendyOf(peer))!.result!.id;
    expect(
      kindOf(await worker.call("garden.waitFor", { of: tendyOf(peer), after })),
    ).toBe("done");
    expect(g.record().mails).toEqual([]);
    await g.leave(tendyOf(peer), { kind: "person" });
    expect(g.record().mails.map((one) => one.to)).toEqual([tendyOf(worker)]);
    expect(g.promised(tendyOf(worker))).toEqual([]);
  });

  test("a peer can finish between reading its previous result and asking for the next", async () => {
    const g = planted();
    const worker = g.wear("builder");
    const peer = g.wear("bare");
    const of = tendyOf(peer);
    await peer.call("garden.leaveResult", {
      outcome: "first",
      words: "Draft.",
    });
    const after = getTendy(worker.roster(), of)!.result!.id;
    await peer.call("garden.leaveResult", {
      outcome: "second",
      words: "Revised.",
    });
    expect(await worker.call("garden.waitFor", { of, after })).toMatchObject({
      kind: "done",
      done: { result: { outcome: "second" } },
    });
    expect(g.promised(tendyOf(worker))).toEqual([]);
  });

  test("a peer cannot wait on itself or make a cycle, and can drop a wait", async () => {
    const g = planted();
    const a = g.wear("builder");
    const b = g.wear("bare");
    const c = g.wear("bare");
    const wait = (who: Tend, target: Tend) =>
      who.call("garden.waitFor", { of: tendyOf(target) });
    expect(kindOf(await wait(a, a))).toBe("invalid");
    expect(kindOf(await wait(a, b))).toBe("done");
    expect(kindOf(await wait(b, c))).toBe("done");
    expect(whyOf(await wait(c, a))).toContain("loop");
    expect(g.promised(tendyOf(c))).toEqual([]);
    expect(
      kindOf(await a.call("garden.waitFor", { of: tendyOf(b), stop: true })),
    ).toBe("done");
    expect(g.promised(tendyOf(a))).toEqual([]);
    expect(kindOf(await wait(c, a))).toBe("done");
  });
});

describe("a result", () => {
  const atOf = (tend: Tend): string =>
    new Date(tend.world.clock.now()).toISOString();

  test("garden.leaveResult leaves the caller's own and names its id; garden.peers lists each one's result, short words whole; garden.result reads it by id or name", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const peer = g.wear("bare");
    const at = atOf(builder);
    const left = await builder.call("garden.leaveResult", {
      outcome: "approved",
      words: "Two tests added.",
    });
    const id =
      left.kind === "done"
        ? (left.done["left"] as { readonly id: Json }).id
        : null;
    const whole = { id, outcome: "approved", words: "Two tests added.", at };
    expect([typeof id, left]).toEqual([
      "string",
      done("left", { id, outcome: "approved", at }),
    ]);
    const listed = await peer.call("garden.peers", {});
    expect(
      listed.kind === "done"
        ? (listed.done.peers as readonly { readonly result: Json }[]).map(
            (one) => one.result,
          )
        : null,
    ).toEqual([null, whole]);
    expect([
      await peer.call("garden.result", { of: tendyOf(builder) }),
      await peer.call("garden.result", { of: "sprout 1" }),
      await builder.call("garden.result", { of: "sprout 2" }),
    ]).toEqual([
      done("result", whole),
      done("result", whole),
      done("none", "sprout 2 has left no result"),
    ]);
  });

  test("every role holds both, the garden toolkit being every Tendy's: garden.leaveResult takes an outcome and words and names no Tendy, and garden.result takes the one input of and only reads", async () => {
    const g = planted();
    const bare = g.wear("bare");
    const { leaveResult, result } = gardenToolkit.tools;
    expect([
      Object.keys(leaveResult.input),
      Object.keys(result.input),
      result.onlyReads,
    ]).toEqual([["outcome", "words"], ["of"], true]);
    expect([
      kindOf(
        await bare.call("garden.leaveResult", {
          outcome: "approved",
          words: "ok",
          tendy: g.home,
        }),
      ),
      kindOf(
        await bare.call("garden.leaveResult", { outcome: "done", words: "" }),
      ),
    ]).toEqual(["invalid", "done"]);
  });

  test("their words say the Tendy that started you is woken by your result once, and others read it", () => {
    const { leaveResult, result } = gardenToolkit.tools;
    expect(
      leaveResult.says.startsWith(
        "Leaves your own result, never another Tendy's. The Tendy that started you is woken by it once; others read its opening in garden.peers and all of it in garden.result.",
      ),
    ).toBe(true);
    expect(
      ["your own", "outcome", "40", "words", "replaces"].filter(
        (words) => !leaveResult.says.includes(words),
      ),
    ).toEqual([]);
    expect(
      ["garden.peers", "only reads"].filter(
        (words) => !result.says.includes(words),
      ),
    ).toEqual([]);
  });
});

describe("a garden sleeping in the Backyard", () => {
  const UNTIL = "2026-12-14T09:00:00.000Z" as never;
  const ORCHARD = "/work/orchard";

  const asleep = async () => {
    const g = planted();
    g.clone(ORCHARD);
    const m = g.wear("builder");
    const yard = g.wear("bare");
    const sleeping = startedOf(
      await m.call("garden.start", inside(m, "bare", "sort the seeds")),
    );
    const entry = getTendy(g.roster.roster(), sleeping)!;
    g.roster.put({
      ...entry,
      parent: tendyOf(yard),
      snooze: {
        kind: "snoozed",
        until: UNTIL,
        with: sleeping,
        grewIn: tendyOf(m),
      },
    });
    return { g, m, yard, sleeping };
  };

  const listed = async (tend: Tend): Promise<readonly string[]> => {
    const answer = await tend.call("garden.peers", {});
    return answer.kind === "done"
      ? (answer.done.peers as readonly { readonly id: string }[]).map(
          (one) => one.id,
        )
      : [];
  };

  test("the Backyard's Tendy lists it and reads its result, and the Tendy whose garden it grew in still does both", async () => {
    const { m, yard, sleeping } = await asleep();
    const sees = async (tend: Tend) => [
      (await listed(tend)).includes(sleeping),
      kindOf(await tend.call("garden.result", { of: sleeping })),
    ];
    expect([await sees(yard), await sees(m)]).toEqual([
      [true, "done"],
      [true, "done"],
    ]);
  });

  test("the Backyard's Tendy is refused ending it, renaming it, changing its role and choosing its repository, and the Tendy whose garden it grew in does each", async () => {
    const { g, m, yard, sleeping } = await asleep();
    const acts = async (tend: Tend) => [
      kindOf(
        await tend.call("garden.chooseRepository", {
          garden: sleeping,
          repository: ORCHARD,
        }),
      ),
      kindOf(
        await tend.call("garden.changeRole", { of: sleeping, role: "builder" }),
      ),
      kindOf(
        await tend.call("garden.rename", { of: sleeping, name: "Seed shelf" }),
      ),
      kindOf(
        await tend.call("garden.end", {
          of: sleeping,
          why: "the seeds are sorted",
        }),
      ),
    ];
    const byYard = await acts(yard);
    expect([byYard, g.record().ends]).toEqual([
      ["denied", "denied", "denied", "denied"],
      [],
    ]);
    expect([await acts(m), g.record().ends]).toEqual([
      ["done", "done", "done", "done"],
      [{ tendy: sleeping, why: "the seeds are sorted" }],
    ]);
  });

  test("the Backyard's Tendy naming it is denied in words that say whose it is, the Tendy whose garden it grew in, for each act", async () => {
    const { g, m, yard, sleeping } = await asleep();
    const [name, mName] = [
      getTendy(g.roster.roster(), sleeping)!.name,
      getTendy(g.roster.roster(), tendyOf(m))!.name,
    ];
    const whys = [
      whyOf(
        await yard.call("garden.end", {
          of: name,
          why: "the seeds are sorted",
        }),
      ),
      whyOf(await yard.call("garden.rename", { of: name, name: "Seed shelf" })),
      whyOf(
        await yard.call("garden.changeRole", { of: name, role: "builder" }),
      ),
      whyOf(
        await yard.call("garden.chooseRepository", {
          garden: name,
          repository: ORCHARD,
        }),
      ),
    ];
    const stands = `it stands one level down from ${mName} (${tendyOf(m)}), who may`;
    expect(whys).toEqual([
      `${name} (${sleeping}) is not yours to end: ${stands} end it. You have no Tendies one level down in your garden.`,
      `${name} (${sleeping}) is not yours to rename: ${stands} rename it. You have no Tendies one level down in your garden.`,
      `${name} (${sleeping}) is not yours to change the role of: ${stands} change its role. You have no Tendies one level down in your garden.`,
      `${name} (${sleeping}) is not yours to choose a repository for: ${stands} choose one for it. You have no Tendies one level down in your garden.`,
    ]);
  });

  test("once the Tendy whose garden it grew in ends it, that Tendy lists it among its ended, and the Backyard's Tendy does not", async () => {
    const { m, yard, sleeping } = await asleep();
    expect(
      kindOf(
        await m.call("garden.end", {
          of: sleeping,
          why: "the seeds are sorted",
        }),
      ),
    ).toBe("done");
    const archivedIds = async (tend: Tend) => {
      const answer = await tend.call("garden.archived", {});
      return answer.kind === "done"
        ? (answer.done.archived as readonly { readonly id: string }[]).map(
            (one) => one.id,
          )
        : [];
    };
    expect([await archivedIds(m), await archivedIds(yard)]).toEqual([
      [sleeping],
      [],
    ]);
  });

  test("nobody moves it while it sleeps, so the Backyard's Tendy never moves it without the Tendy whose garden it grew in", async () => {
    const { g, m, yard, sleeping } = await asleep();
    const other = g.wear("bare");
    const asked = await yard.call("garden.move", {
      tendy: sleeping,
      parent: tendyOf(other),
      why: "it belongs with the jars",
    });
    expect([
      kindOf(asked),
      getTendy(g.roster.roster(), sleeping)?.parent,
      kindOf(
        await m.call("garden.move", {
          tendy: sleeping,
          parent: tendyOf(other),
          why: "it belongs with the jars",
        }),
      ),
    ]).toEqual(["invalid", tendyOf(yard), "invalid"]);
  });

  test("its own Tendy starts a new Tendy beside itself in the garden it grew in, never in the Backyard", async () => {
    const { g, m, yard, sleeping } = await asleep();
    const tend = g.tendOf(sleeping);
    const besideIt = startedOf(
      await tend.call(
        "garden.start",
        startUnder(tendyOf(m), "bare", "label the jars"),
      ),
    );
    const inYard = await tend.call(
      "garden.start",
      startUnder(tendyOf(yard), "bare", "label the jars"),
    );
    expect([
      getTendy(g.roster.roster(), besideIt)?.parent,
      kindOf(inYard),
    ]).toEqual([tendyOf(m), "denied"]);
  });
});
