import { FAKE_START } from "../../../world/src/fake";
import { describe, expect, test } from "bun:test";
import { drawnAnswer } from "../answers";

import {
  actsFor,
  askedOn,
  defineRole,
  defineToolkit,
  done,
  doneAll,
  FAR_READ_MS,
  getTendy,
  json,
  LANDED_BY_ITS_TENDY,
  refused,
  refusesNothing,
  struct,
  text,
  whole,
  type Answer,
  type Ask,
  type RosterEntry,
  type AskId,
  type GatedCall,
  type Raising,
  type Hand,
  type Json,
  type Role,
  type Ruling,
  type Tend,
  type TendyId,
  type Toolkit,
} from "tend";
import {
  fixtureRole,
  fixtureToolkit,
  garden,
  KEEPS_NO_DESCRIPTION,
} from "tend/testing";
import type { Question } from "../../../protocol/src/index";
import {
  FROM_UNKNOWN,
  parseBranch,
  parseRefName,
  type Branch,
  type CommitId,
  type RefName,
} from "../../../world/src/index";
import { CallName, type ListenerId } from "../ids";

const why = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.why : "";
const kindOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind;
const field = (answer: Answer, name: string): Json =>
  answer.kind === "done" ? (answer.done[name] ?? null) : null;

const role = (id: string, tools: readonly string[]): Role =>
  roleOn("board.garden", id, tools);

const roleOn = (board: string, id: string, tools: readonly string[]): Role =>
  listeningRole(board, id, tools, []);

const listeningRole = (
  board: string,
  id: string,
  tools: readonly string[],
  listens: Parameters<typeof defineRole>[0]["listens"],
): Role =>
  defineRole({
    id,
    tools,
    listens,
    skills: [],
    settings: [],
    secrets: [],
    board,
    helpers: [],
    carries: [],
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

describe("a garden planted with a role whose board it cannot start", () => {
  const keeper = (board: string): Role =>
    defineRole({
      id: "keeper",
      tools: [],
      listens: [],
      skills: [],
      settings: [],
      secrets: [],
      board,
      helpers: [],
      carries: [],
      worksIn: { kind: "folder" },
      programTools: "all",
      palette: "role-1",
      offeredFirst: false,
    });

  test("is refused in the words the daemon's registry uses at load; a role naming one of the board toolkit's components needs no board toolkit planted, as the daemon always loads it", () => {
    expect(() =>
      garden({ toolkits: [], roles: [keeper("shelf.desk")] }),
    ).toThrow(
      "keeper starts its board from shelf.desk, which no toolkit declares: the closest are",
    );
    expect(() => garden({ toolkits: [], roles: [keeper("garden")] })).toThrow(
      'role "keeper": board "garden" names a component without its toolkit: write board: "board.garden"',
    );
    expect(
      garden({ toolkits: [], roles: [keeper("board.agent")] }).board(
        garden({ toolkits: [], roles: [keeper("board.agent")] }).home,
      ).template.id,
    ).toBe("board.home");
  });
});

const hours = defineToolkit({
  id: "hours",
  name: "Hours",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [
    {
      shownOn: "page",
      job: "gardens",
      id: "hours.week",
      label: "Working hours",
      default: { zone: "UTC", start: 9, end: 18 },
      control: { kind: "json" },
      critical: null,
      refuses: refusesNothing,
    },
    {
      shownOn: "page",
      job: "gardens",
      id: "hours.days",
      label: "Working days",
      default: 5,
      control: { kind: "json" },
      critical: null,
      refuses: refusesNothing,
    },
    {
      shownOn: "page",
      job: "gardens",
      id: "hours.greeting",
      label: "Greeting",
      default: "hello",
      control: { kind: "text", trims: false },
      critical: null,
      refuses: refusesNothing,
    },
  ],
  secrets: [{ id: "hours.token", label: "Calendar token" }],
  tools: {
    week: {
      says: "The working week as the person set it.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) => {
        const week = tend.setting("hours.week", json);
        return week.kind === "refused" ? week : done("week", week.value);
      },
    },
    days: {
      says: "How many days the week works.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) => {
        const days = tend.setting("hours.days", whole);
        return days.kind === "refused" ? days : done("days", days.value);
      },
    },
    token: {
      says: "The calendar token, once given.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) => {
        const token = tend.setting("hours.token", json);
        return token.kind === "refused" ? token : done("token", token.value);
      },
    },
    checked: {
      says: "Whether the Tend this call is handed reads any ruling.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) => done("checked", "checked" in tend),
    },
    slow: {
      says: "Waits until its call is dropped.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) => {
        await new Promise((resolve) =>
          tend.signal.addEventListener("abort", resolve, { once: true }),
        );
        await tend.store.put("late", true);
        return done("finished", true);
      },
    },
    late: {
      says: "What the slow call left behind.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) => done("late", await tend.store.get("late")),
    },
    ended: {
      says: "Who let go of each Tendy that left.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) => done("ended", await tend.store.get("ended")),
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
  ended: async (tend, { tendy }) => {
    await tend.store.put("ended", {
      tendy,
      who: tend.caller.who.kind,
      garden: tend.caller.garden,
      role: tend.caller.role,
    });
  },
});

const HOURS = [
  "hours.week",
  "hours.days",
  "hours.token",
  "hours.checked",
  "hours.slow",
  "hours.late",
  "hours.ended",
];

const readsAllowed = async (
  _tend: Tend,
  call: GatedCall,
): Promise<true | null> =>
  call.gated.kind === "tool" && call.gated.onlyReads ? true : null;

const allowReads = async (): Promise<Ruling> => ({
  kind: "allow",
  reason: "it only reads",
  words: null,
});

const reads = defineToolkit({
  id: "reads",
  name: "Reads",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    rules: {
      says: "What reads rules on.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async () => done("rules", "reads"),
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: {
    covers: "owner",
    supervisors: [{ id: "reads-pass", when: readsAllowed, then: allowReads }],
    helpers: [],
  },
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});

const planted = () =>
  garden({
    toolkits: [hours, fixtureToolkit],
    roles: [
      fixtureRole,
      role("planner", HOURS),
      role("counter", ["databases.lease", "databases.held"]),
    ],
  });

const WEEK: readonly Question[] = [
  {
    question: "This week?",
    options: [
      { label: "Yes", consequence: "plan it now", lean: true, whole: null },
    ],
    several: false,
    ownWords: "each option",
    settings: null,
  },
];

const askOf = (id: string, from: TendyId): Ask & Raising => ({
  id: id as AskId,
  from,
  askedBy: "tendy",
  key: "the-shelf",
  holdsUp: "the shelf",
  argument: { kind: "none" },
  answerBy: "2026-01-05T10:00:00Z",
  version: 1,
  changes: [],
  context: "Which week?",
  questions: WEEK,
  wait: { kind: "blocks" },
  wants: {
    kind: "answer",
    questions: WEEK,
    wait: { kind: "blocks" },
    holdsUp: "the shelf",
    overdue: false,
    argument: { kind: "none" },
    answerBy: "2026-01-05T10:00:00Z",
  },
  raisedAt: "2026-01-05T09:00:00Z",
});

const tendyOf = (tend: Tend): TendyId => {
  const who: Hand = tend.caller.who;
  if (who.kind !== "tendy") throw new Error("the test wore no Tendy");
  return who.tendy;
};

const startedBy = async (
  tend: Tend,
  role: string,
  brief: string,
): Promise<TendyId> =>
  field(
    await tend.start({
      role: role,
      parent: actsFor(tend.caller),
      name: null,
      brief: brief,
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    }),
    "started",
  ) as TendyId;

describe("calls", () => {
  test("a call that runs past the tool deadline is dropped, its signal fires, and it is refused unreachable", async () => {
    const g = planted();
    const tend = g.wear("planner");
    const calling = tend.call("hours.slow", {});
    expect(g.clock.pending()).toEqual([60_000]);
    g.clock.advance(59_999);
    g.clock.advance(1);
    const answer = await calling;
    expect(kindOf(answer)).toBe("unreachable");
    expect(why(answer)).toBe(
      "hours.slow did not answer within 60 s, so it was cancelled. It only reads, so calling it again changes nothing.",
    );
    expect(await tend.call("hours.late", {})).toEqual(done("late", null));
    expect(g.clock.pending()).toEqual([]);
  });

  test("a call that answers in time leaves no deadline armed", async () => {
    const g = planted();
    expect(await g.wear("planner").call("hours.week", {})).toEqual(
      done("week", { zone: "UTC", start: 9, end: 18 }),
    );
    expect(g.clock.pending()).toEqual([]);
  });

  test("a test scripts the world a call reaches through the garden: its processes, network and files are the ones every Tend is handed", () => {
    const g = planted();
    const tend = g.wear("planner");
    expect(
      [
        tend.world.processes,
        tend.world.http,
        tend.world.files,
        tend.world.env,
      ].map(
        (each, at) =>
          each ===
          [g.world.processes, g.world.http, g.world.files, g.world.env][at],
      ),
    ).toEqual([true, true, true, true]);
    expect(g.world.clock).toBe(g.clock);
  });

  test("a call name outside the grammar is refused invalid, and one its role does not pick is denied", async () => {
    const tend = planted().wear("planner");
    expect(kindOf(await tend.call("hours", {}))).toBe("invalid");
    expect(why(await tend.call("databases.lease", {}))).toBe(
      "planner does not pick databases.lease",
    );
  });

  test("a call runs with no supervisor in the garden and with one that allows it, and in neither does the tool it runs, or the Tend that called it, see what was ruled", async () => {
    expect(await planted().wear("planner").call("hours.checked", {})).toEqual(
      done("checked", false),
    );
    const tend = garden({
      toolkits: [hours, reads],
      roles: [role("planner", HOURS)],
    }).wear("planner");
    expect(await tend.call("hours.checked", {})).toEqual(
      done("checked", false),
    );
    expect("checked" in tend).toBe(false);
  });
});

describe("a toolkit's own tool on a machine it names", () => {
  const relay = defineToolkit({
    id: "relay",
    name: "Relay",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      here: {
        says: "Keeps what it was handed and says whose hand it ran in.",
        input: { item: "string" },
        onlyReads: true,
        calledBy: "toolkits",
        call: async (tend, input) => {
          await tend.store.put("kept", input.item);
          return done("ran", {
            kind: tend.caller.kind,
            garden: tend.caller.garden,
          });
        },
      },
      send: {
        says: "Runs relay.here on the machine named.",
        input: { machine: "string", item: "string" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, input) =>
          tend.onMachine(input.machine, "relay.here", { item: input.item }),
      },
      stray: {
        says: "Names another toolkit's tool.",
        input: {},
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend) => tend.onMachine("mac", "hours.week", {}),
      },
      kept: {
        says: "What relay.here kept.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async (tend) => done("kept", await tend.store.get("kept")),
      },
      folder: {
        says: "Answers the folder relay keeps on the machine it runs on.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async (tend) => done("folder", tend.folder),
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
  const RELAY = ["relay.send", "relay.stray", "relay.kept", "relay.folder"];
  const relayed = () =>
    garden({
      toolkits: [hours, relay, reads],
      roles: [role("planner", RELAY)],
    });

  test("runs the toolkit's own tool in its own hand over the root's garden, unjudged and unpicked, keeps to the toolkit's memory on the machine named, and records the machine named", async () => {
    const g = relayed();
    const planner = g.wear("planner");
    const answer = await planner.call("relay.send", {
      machine: "devbox",
      item: "jam",
    });
    expect(answer).toEqual(done("ran", { kind: "toolkit", garden: g.home }));
    const keptHere = await planner.call("relay.kept", {});
    await planner.call("relay.send", { machine: "mac", item: "honey" });
    expect([keptHere, await planner.call("relay.kept", {})]).toEqual([
      done("kept", null),
      done("kept", "honey"),
    ]);
    expect(g.record().ranOn).toEqual([
      { machine: "devbox", call: "relay.here", input: { item: "jam" } },
      { machine: "mac", call: "relay.here", input: { item: "honey" } },
    ] as never);
  });

  test("another toolkit's tool is refused in words, and nothing is run or recorded", async () => {
    const g = relayed();
    const answer = await g.wear("planner").call("relay.stray", {});
    expect([kindOf(answer), why(answer)]).toEqual([
      "denied",
      "relay runs only its own tools on a machine, and hours.week is hours's",
    ]);
    expect(g.record().ranOn).toEqual([]);
  });

  test("a toolkit's code keeps a folder of its own on the machine it runs on, and a Tendy's own code and the person's press keep none", async () => {
    const g = relayed();
    const planner = g.wear("planner");
    const here = await planner.call("relay.folder", {});
    const tendy =
      planner.caller.who.kind === "tendy" ? planner.caller.who.tendy : g.home;
    g.roster.put({
      ...getTendy(g.roster.roster(), tendy)!,
      machine: "devbox" as never,
    });
    const far = await g.tendOf(tendy).call("relay.folder", {});
    const kept = (tend: Tend) => tend.folder;
    const none = {
      kind: "refused" as const,
      why: "only a toolkit's own code keeps a folder on a machine: a Tendy, a role and the person keep none of their own",
    };
    expect([here, far]).toEqual([
      done("folder", { kind: "folder", path: "/machines/mac/toolkits/relay" }),
      done("folder", {
        kind: "folder",
        path: "/machines/devbox/toolkits/relay",
      }),
    ]);
    expect([kept(g.tendOf(tendy)), kept(g.press(g.home))]).toEqual([
      none,
      none,
    ]);
  });

  test("a Tendy on another machine is not placed among those beside it here, and nothing moves", async () => {
    const g = relayed();
    const planner = g.wear("planner");
    const tendy =
      planner.caller.who.kind === "tendy" ? planner.caller.who.tendy : g.home;
    const entry = getTendy(g.roster.roster(), tendy)!;
    g.roster.put({ ...entry, machine: "devbox" as never });
    const before = g.roster.roster().entries.map((one) => one.id);
    expect([
      await g.press(g.home).call("garden.order", { tendy, after: "first" }),
      g.roster.roster().entries.map((one) => one.id),
    ]).toEqual([
      refused(
        "invalid",
        `${entry.name} runs on devbox: its own machine orders it`,
      ),
      before,
    ]);
  });

  test("a Tendy's own code and the person's press run no tool on a machine: only a toolkit's code does", async () => {
    const g = relayed();
    const own = await g
      .wear("planner")
      .onMachine("mac", "relay.here", { item: "jam" });
    const pressed = await g
      .press(g.home)
      .onMachine("mac", "relay.here", { item: "jam" });
    expect([own, pressed].map(why)).toEqual([
      "only a toolkit's own code runs one of its tools on a machine: a Tendy, a role and the person call a tool instead",
      "only a toolkit's own code runs one of its tools on a machine: a Tendy, a role and the person call a tool instead",
    ]);
    expect(g.record().ranOn).toEqual([]);
  });
});

describe("a toolkit's tool that calls tend.land() on the fake repository", () => {
  const SHED = "file:///o/shed.git";
  const shelf = defineToolkit({
    id: "shelf",
    name: "Shelf",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      land: {
        says: "Lands your worktree's head on the default branch.",
        input: {},
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend) => tend.land(),
      },
      send: {
        says: "Lands from the toolkit's own code, with no Tendy behind it.",
        input: {},
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend) => tend.onMachine("mac", "shelf.land", {}),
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
  const builders = () =>
    garden({
      toolkits: [shelf],
      roles: [role("builder", ["shelf.land", "shelf.send"])],
    });
  const idOf = (tend: Tend): TendyId => {
    if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy");
    return tend.caller.who.tendy;
  };

  test("lands the Tendy's committed head on the default branch, answers already there once it is held, and refuses a head the default branch moved past, leaving it as it was", async () => {
    const g = builders();
    const fern = g.wear("builder");
    const moss = g.wear("builder");
    g.worktree(idOf(fern), SHED);
    g.worktree(idOf(moss), SHED);
    const ferns = g.commitIn(idOf(fern));
    g.worktreeChanged(idOf(fern));
    const landed = await fern.call("shelf.land", {});
    const again = await fern.call("shelf.land", {});
    g.commitIn(idOf(moss));
    const behind = await moss.call("shelf.land", {});
    expect([landed, again, behind]).toEqual([
      doneAll({ landed: "main", commit: ferns }),
      doneAll({
        already: `main already holds ${ferns}, this worktree's HEAD, so nothing new landed`,
        commit: ferns,
      }),
      refused(
        "invalid",
        "main moved on since this worktree's branch left it, so its head is not a fast-forward of main and nothing landed: rebase on main, run your checks again and land again",
      ),
    ]);
    expect(g.mainOf(SHED)).toBe(ferns);
  });

  test("a head the default branch moved past after it landed is already there", async () => {
    const g = builders();
    const fern = g.wear("builder");
    g.worktree(idOf(fern), SHED);
    const ferns = g.commitIn(idOf(fern));
    await fern.call("shelf.land", {});
    const past = g.moveMain(SHED);
    expect([await fern.call("shelf.land", {}), g.mainOf(SHED)]).toEqual([
      doneAll({
        already: `main already holds ${ferns}, this worktree's HEAD, so nothing new landed`,
        commit: ferns,
      }),
      past,
    ]);
  });

  test("a toolkit's listener and a role's listener each land their own Tendy's head, never another's", async () => {
    const landedBy = async (
      listenerOf: "toolkit" | "role",
    ): Promise<readonly [readonly string[], boolean]> => {
      const seen: Answer[] = [];
      const lander = {
        id: "lander",
        every: 60_000,
        when: async () => true,
        then: async (tend: Tend) => {
          seen.push(await tend.land());
          return { kind: "settled" } as const;
        },
      };
      const listening = defineToolkit({
        id: "listening",
        name: "Listening",
        needs: "Needs nothing beside it.",
        jobs: [],
        settings: [],
        secrets: [],
        words: {},
        publishes: {},
        base: false,
        supervises: null,
        skills: [],
        components: {},
        results: [],
        ended: async () => {},
        tools: {
          land: {
            says: "Lands your head.",
            input: {},
            onlyReads: false,
            calledBy: "anyone",
            call: async (tend) => tend.land(),
          },
        },
        listens: [lander].filter(() => listenerOf === "toolkit"),
      });
      const watcher = defineRole({
        id: "watcher",
        tools: ["listening.land"],
        listens: [lander].filter(() => listenerOf === "role"),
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
      const g = garden({
        toolkits: [listening],
        roles: [watcher, role("bystander", [])],
      });
      const fern = g.wear("watcher");
      const moss = g.wear("bystander");
      g.worktree(idOf(fern), SHED);
      g.worktree(idOf(moss), SHED);
      g.commitIn(idOf(moss));
      const ferns = g.commitIn(idOf(fern));
      await g.advance(60_000);
      return [seen.map(kindOf), g.mainOf(SHED) === ferns];
    };
    expect([await landedBy("toolkit"), await landedBy("role")]).toEqual([
      [["done"], true],
      [["done"], true],
    ]);
  });

  test("a toolkit's own code with no Tendy behind the call, the person, and a Tendy with no worktree are refused in words, and nothing lands", async () => {
    const g = builders();
    const fern = g.wear("builder");
    const bare = g.wear("builder");
    g.worktree(idOf(fern), SHED);
    const before = g.mainOf(SHED);
    g.commitIn(idOf(fern));
    const answers = [
      await fern.call("shelf.send", {}),
      await g.press(g.home).land(),
      await bare.call("shelf.land", {}),
    ];
    expect(answers.map((answer) => [kindOf(answer), why(answer)])).toEqual([
      ["invalid", LANDED_BY_ITS_TENDY],
      [
        "invalid",
        "the person holds no worktree: a Tendy lands its own head, through a tool its toolkit gives it",
      ],
      [
        "invalid",
        `${getTendy(g.roster.roster(), idOf(bare))?.name ?? ""} has no worktree`,
      ],
    ]);
    expect(g.mainOf(SHED)).toBe(before);
  });
});

describe("settings", () => {
  test("a setting reads its declared default until the person chooses, and a null choice clears it", async () => {
    const g = planted();
    const tend = g.wear("planner");
    g.choose("hours.week", { zone: "Europe/Zurich", start: 8, end: 17 });
    expect(await tend.call("hours.week", {})).toEqual(
      done("week", { zone: "Europe/Zurich", start: 8, end: 17 }),
    );
    g.choose("hours.week", null);
    expect(await tend.call("hours.week", {})).toEqual(
      done("week", { zone: "UTC", start: 9, end: 18 }),
    );
  });

  test("a chosen setting that does not decode as the type its toolkit reads is refused invalid, naming the setting, never read as its default, and never repeating a text choice", async () => {
    const g = planted();
    const tend = g.wear("planner");
    g.choose("hours.days", "four");
    const text = await tend.call("hours.days", {});
    expect(kindOf(text)).toBe("invalid");
    expect(why(text)).toContain("hours.days");
    expect(why(text)).not.toContain("four");
    g.choose("hours.days", [4]);
    expect(why(await tend.call("hours.days", {}))).toContain(
      "must be a non-negative integer",
    );
    g.choose("hours.days", 4);
    expect(await tend.call("hours.days", {})).toEqual(done("days", 4));
  });

  test("a secret reads null until it is given", async () => {
    const g = planted();
    const tend = g.wear("planner");
    expect(await tend.call("hours.token", {})).toEqual(done("token", null));
    g.choose("hours.token", "abc");
    expect(await tend.call("hours.token", {})).toEqual(done("token", "abc"));
  });

  test("choose refuses a setting nothing declares and a value its field cannot write", () => {
    const g = planted();
    expect(() => g.choose("hours.lunch", 1)).toThrow(
      "nothing declares the setting hours.lunch",
    );
    expect(() => g.choose("hours.greeting", 3)).toThrow(
      "the setting hours.greeting is edited with a text field, which cannot write 3",
    );
  });

  test("write puts a drawn field's value at its place inside the setting, and refuses a place it does not hold", async () => {
    const g = planted();
    const start = {
      id: "hours.week" as never,
      path: ["start"],
      label: "Start",
      value: 9,
      control: { kind: "json" },
    } as const;
    g.write(start, 10);
    expect(await g.wear("planner").call("hours.week", {})).toEqual(
      done("week", { zone: "UTC", start: 10, end: 18 }),
    );
    expect(() => g.write({ ...start, path: ["lunch"] }, 12)).toThrow(
      "holds no place",
    );
    expect(() =>
      g.write({ ...start, control: { kind: "toggle" } }, 12),
    ).toThrow("is a toggle field, which cannot write 12");
  });

  test("write asks the declaration about the whole value the setting would hold, and refuses in its words what it refuses", async () => {
    const asked: Json[] = [];
    const late = defineToolkit({
      id: "late",
      name: "Late",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [
        {
          shownOn: "page",
          job: "gardens",
          id: "late.week",
          label: "Week",
          default: { start: 9, end: 18 },
          control: { kind: "json" },
          critical: null,
          refuses: (value) => {
            asked.push(value);
            return JSON.stringify(value).includes("25")
              ? "no day has 25 hours"
              : null;
          },
        },
      ],
      secrets: [],
      tools: {
        week: {
          says: "Reads the week.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async (tend) =>
            done("week", tend.setting("late.week", json) as unknown as Json),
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
    const g = garden({
      toolkits: [late],
      roles: [role("reader", ["late.week"])],
    });
    const end = {
      id: "late.week" as never,
      path: ["end"],
      label: "End",
      value: 18,
      control: { kind: "json" },
    } as const;
    asked.length = 0;
    expect(() => g.write(end, 25)).toThrow(
      "Week cannot take that value: no day has 25 hours.",
    );
    g.write(end, 17);
    expect(asked).toEqual([
      { start: 9, end: 25 },
      { start: 9, end: 17 },
    ]);
    expect(await g.wear("reader").call("late.week", {})).toEqual(
      done("week", { kind: "value", value: { start: 9, end: 17 } }),
    );
  });

  test("a list reads the person's items and then the default's, the default's alone until the person chooses, and writes only an array", async () => {
    const notes = defineToolkit({
      id: "notes",
      name: "Notes",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [
        {
          shownOn: "page",
          job: "gardens",
          id: "notes.kept",
          label: "Kept notes",
          default: ["from the code"],
          control: {
            kind: "list",
            titledBy: "says",
            shows: [],
            starts: { says: "" },
            fields: [
              {
                path: ["says"],
                label: "Says",
                control: { kind: "text", trims: false },
                when: null,
              },
            ],
          },
          critical: null,
          refuses: refusesNothing,
        },
      ],
      secrets: [],
      tools: {
        read: {
          says: "Reads the kept notes.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async (tend) =>
            done("read", tend.setting("notes.kept", json) as unknown as Json),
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
    const g = garden({
      toolkits: [notes],
      roles: [role("reader", ["notes.read"])],
    });
    const reader = g.wear("reader");
    expect(await reader.call("notes.read", {})).toEqual(
      done("read", { kind: "value", value: ["from the code"] }),
    );
    g.choose("notes.kept", ["mine"]);
    expect(await reader.call("notes.read", {})).toEqual(
      done("read", { kind: "value", value: ["mine", "from the code"] }),
    );
    expect(() => g.choose("notes.kept", "mine")).toThrow(
      "is edited with a list field, which cannot write",
    );
  });

  test("a toolkit that reads a setting nothing declares has a bug its tests meet", async () => {
    const stray = defineToolkit({
      id: "stray",
      name: "Stray",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        read: {
          says: "Reads what it never declared.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async (tend) =>
            done("read", tend.setting("stray.missing", json).kind),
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
    const g = garden({
      toolkits: [stray],
      roles: [role("reader", ["stray.read"])],
    });
    expect(why(await g.wear("reader").call("stray.read", {}))).toContain(
      "nothing declares the setting stray.missing",
    );
  });

  test("a toolkit that reads the items of a setting nothing declares has the same bug its tests meet", async () => {
    const stray = defineToolkit({
      id: "stray",
      name: "Stray",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        read: {
          says: "Reads items it never declared.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async (tend) =>
            done("read", tend.items("stray.missing").length),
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
    const g = garden({
      toolkits: [stray],
      roles: [role("reader", ["stray.read"])],
    });
    expect(why(await g.wear("reader").call("stray.read", {}))).toContain(
      "nothing declares the setting stray.missing",
    );
  });
});

describe("Tendies", () => {
  test("Home's Tendy is the Gardener, has no parent, and is the only one that does", async () => {
    const g = planted();
    expect(g.roster.roster().entries).toEqual([
      expect.objectContaining({ id: g.home, role: "gardener", parent: null }),
    ]);
    expect(() => g.wear("gardener")).toThrow(
      "exactly one Tendy is the Gardener",
    );
  });

  test("leave takes a Tendy off the roster and runs every toolkit's ended, in Tend's hand in its garden, over its toolkit's store", async () => {
    const g = planted();
    const lead = g.wear("planner");
    const tendy = await startedBy(lead, "planner", "Plan the week.");
    await g.leave(tendy, { kind: "person" });
    expect(g.roster.roster().entries.map((entry) => entry.id)).not.toContain(
      tendy,
    );
    expect(await lead.call("hours.ended", {})).toEqual(
      done("ended", { tendy, who: "tend", garden: tendyOf(lead), role: null }),
    );
  });

  test("a start joins the roster under the Tendy that started it, told its brief", async () => {
    const g = planted();
    const lead = g.wear("planner");
    const tendy = await startedBy(lead, "planner", "Plan the week.");
    const entry = g.roster.roster().entries.find((one) => one.id === tendy);
    expect(entry?.parent).toBe(tendyOf(lead));
    expect(g.tendOf(tendy).caller.garden).toBe(tendyOf(lead));
    expect(await lead.told(tendy)).toEqual({
      kind: "told",
      told: { brief: "Plan the week.", said: [], pressed: [] },
    });
  });

  test("a start of a role the garden lacks is refused unknown, naming the closest", async () => {
    const planner = planted().wear("planner");
    const answer = await planner.start({
      role: "planer",
      parent: actsFor(planner.caller),
      name: null,
      brief: "Plan.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    expect(answer.kind === "refused" && answer.refusal.kind.kind).toBe(
      "unknown",
    );
    expect(
      answer.kind === "refused" &&
        answer.refusal.kind.kind === "unknown" &&
        answer.refusal.kind.closest[0],
    ).toBe("planner");
  });

  test("a start written in the old role, brief and place, or missing a key, is refused in words that name the key, or the whole input when there is no key to name", async () => {
    const planner = planted().wear("planner");
    const old = await planner.start("planner" as never);
    const unparented = await planner.start({
      role: "planner",
      name: null,
      brief: "Plan.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
    } as never);
    expect(
      [old, unparented].map((answer) =>
        answer.kind === "refused"
          ? answer.refusal.why.split(":")[0]
          : answer.kind,
      ),
    ).toEqual([
      "the input is not one tend.start takes",
      "the parent is missing",
    ]);
  });

  test("mail reaches a live Tendy; one that ended is gone and one the roster never held is unknown", async () => {
    const g = planted();
    const lead = g.wear("planner");
    const tendy = await startedBy(lead, "planner", "Plan the week.");
    expect(await lead.mail(tendy, "which days?")).toEqual(
      done("mailed", tendy),
    );
    await g.leave(tendy, { kind: "person" });
    expect(kindOf(await lead.mail(tendy, "still there?"))).toBe("gone");
    expect(kindOf(await lead.mail("t-404" as TendyId, "hello?"))).toBe(
      "unknown",
    );
    const told = await lead.told(tendy);
    expect(told.kind === "refused" && told.refusal.kind.kind).toBe("gone");
  });

  test("what a Tendy was told includes each line the person typed there", async () => {
    const g = planted();
    const lead = g.wear("planner");
    const tendy = await startedBy(lead, "planner", "Plan the week.");
    g.words.say(tendy, {
      line: "skip Friday",
      answered: null,
      at: "2026-01-05T09:00:00Z",
      how: { kind: "typed", from: "here" },
    });
    expect(await lead.told(tendy)).toEqual({
      kind: "told",
      told: {
        brief: "Plan the week.",
        said: [
          {
            line: "skip Friday",
            answered: null,
            at: "2026-01-05T09:00:00Z",
            how: { kind: "typed", from: "here" },
          },
        ],
        pressed: [],
      },
    });
  });
});

describe("asks", () => {
  test("another Tendy closes a Tendy's ask that was answered elsewhere", async () => {
    const g = planted();
    const tend = g.wear("planner");
    await tend.ask(askOf("ask-1", tendyOf(tend)));
    const id = g.record().asks[0]!.id;
    const other = g.wear("planner");
    expect(await other.close(id, "answered in chat", "Mon to Fri")).toEqual(
      done("closed", id),
    );
    expect(g.record().closes).toEqual([
      { ask: id, why: "answered in chat", answeredElsewhere: "Mon to Fri" },
    ]);
  });
});

describe("what the roster says a Tendy waits for", () => {
  test("a Tendy at rest with a blocking ask of its own reads waiting on you, idle or stalled on its result, as the daemon reads it", async () => {
    const g = planted();
    const tend = g.wear("planner");
    const tendy = tendyOf(tend);
    await tend.ask(askOf("ask-1", tendy));
    const entry = getTendy(g.roster.roster(), tendy)!;
    const stateWhen = (state: RosterEntry["state"]) => {
      g.roster.put({ ...entry, state });
      return getTendy(tend.roster(), tendy)?.state.kind;
    };
    const stalled = {
      kind: "missed",
      owes: "garden.leaveResult",
      owedTo: null,
      failure: "it went idle again with no result after its reminder",
      at: "2026-01-05T09:00:00Z",
    } as const;
    expect([
      stateWhen({ kind: "idle" }),
      stateWhen(stalled),
      stateWhen({ kind: "working", verb: "reading", silentFor: null }),
    ]).toEqual(["waitingOnYou", "waitingOnYou", "working"]);
  });
});

describe("listeners, draws and the repository", () => {
  test("a Tendy lists and removes only its own listeners", async () => {
    const g = planted();
    const tend = g.wear("planner");
    const listener = {
      id: "look-again",
      every: 60_000,
      when: "async () => true",
      then: "async () => null",
    };
    expect(await tend.listen(listener)).toEqual(
      doneAll({ listening: "look-again", firstLook: expect.any(String) }),
    );
    expect(tend.listeners()).toEqual([
      { ...listener, looks: 0, last: null, next: expect.any(String) } as never,
    ]);
    const other = g.wear("planner");
    expect(other.listeners()).toEqual([]);
    const refusal = await other.unlisten("look-again");
    expect(refusal.kind === "refused" && refusal.refusal.kind).toEqual({
      kind: "unknown",
      closest: [],
    });
    expect(await tend.unlisten("look-again")).toEqual(
      done("unlistened", "look-again" as ListenerId),
    );
    expect(tend.listeners()).toEqual([]);
  });

  test("a toolkit using the previous name reads the current listener choice", () => {
    const g = garden({ toolkits: [], roles: [role("planner", [])] });
    const tend = g.wear("planner");
    for (const value of ["off", "on"]) {
      g.choose("listeners", value);
      expect(tend.setting("automations", json)).toEqual({
        kind: "value",
        value,
      });
    }
  });

  test("with listeners chosen off, no listener looks, as the daemon's do not; chosen on again, it looks at its next due time", async () => {
    const source = "async () => true";
    const looked: number[] = [];
    const g = garden({ toolkits: [], roles: [role("planner", [])] });
    g.isolate.teach(source, async (tend) => {
      looked.push(tend.world.clock.now());
      return null;
    });
    await g
      .wear("planner")
      .listen({ id: "own", every: 60_000, when: source, then: source });
    g.choose("listeners", "off");
    expect((await g.advance(180_000)).map((look) => look.seen)).toEqual([
      "skipped",
      "skipped",
      "skipped",
    ]);
    g.choose("listeners", "on");
    await g.advance(60_000);
    expect(looked).toHaveLength(1);
  });

  test("a Tendy that has gone takes its own listeners with it, however it went", async () => {
    const source = "async () => true";
    const gone = async (
      leaves: (
        g: ReturnType<typeof garden>,
        lead: Tend,
        tendy: TendyId,
      ) => Promise<unknown>,
    ): Promise<readonly unknown[]> => {
      const g = garden({ toolkits: [], roles: [role("planner", [])] });
      g.isolate.teach(source, async () => true);
      const lead = g.wear("planner");
      const tendy = await startedBy(lead, "planner", "Plan the week.");
      await g
        .tendOf(tendy)
        .listen({ id: "own", every: 60_000, when: source, then: source });
      expect((await g.advance(60_000)).map((look) => look.listener)).toEqual([
        "own",
      ] as never);
      await leaves(g, lead, tendy);
      return g.advance(60_000);
    };
    expect(await gone((_g, lead, tendy) => lead.end(tendy, "planned"))).toEqual(
      [],
    );
    expect(
      await gone((g, _lead, tendy) => g.leave(tendy, { kind: "person" })),
    ).toEqual([]);
  });

  test("a restart forgets every listener's run in flight, as a daemon that stopped and started again does, and keeps what the stores hold", async () => {
    const stuck = defineToolkit({
      id: "stuck",
      name: "Stuck",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        kept: {
          says: "What the stuck listener kept.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async (tend) => done("kept", await tend.store.get("runs")),
        },
      },
      listens: [
        {
          id: "hang",
          every: 1_000,
          when: async () => true,
          then: async (tend) => {
            await tend.store.update("runs", (runs) =>
              typeof runs === "number" ? runs + 1 : 1,
            );
            await new Promise(() => {});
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
    const g = garden({
      toolkits: [stuck],
      roles: [role("waiter", ["stuck.kept"])],
    });
    const waiter = g.wear("waiter");
    expect((await g.advance(2_000)).map((look) => look.seen)).toEqual([
      "acting",
      "skipped",
    ]);
    g.restart();
    expect((await g.advance(1_000)).map((look) => look.seen)).toEqual([
      "acting",
    ]);
    expect(await waiter.call("stuck.kept", {})).toEqual(done("kept", 2));
  });

  test("draws, pages, pushes and squashes are kept with the hand that made them", async () => {
    const g = planted();
    const tend = g.wear("planner");
    const view = { kind: "prose", markdown: "Nine to six." } as const;
    expect(await tend.draw("canvas", view, "own")).toEqual(
      drawnAnswer("canvas"),
    );
    expect(kindOf(await tend.draw("a region", view, "own"))).toBe("invalid");
    await tend.page("canvas", "plan", { kind: "markdown", markdown: "# Plan" });
    const to = parseRefName(`refs/heads/${tendyOf(tend)}`) as RefName;
    await tend.push({ to, lease: null });
    expect(g.record().pushes).toEqual([]);
    g.worktree(tendyOf(tend), "file:///o/shed.git");
    expect(await tend.push({ to, lease: null })).toEqual(done("pushed", to));
    const squashed = await tend.squash(
      parseBranch("main") as Branch,
      "Plan the week",
      {
        branch: tendyOf(tend) as string as Branch,
        head: g.commitIn(tendyOf(tend)),
      },
    );
    expect(String(field(squashed, "squashed"))).toMatch(/^[0-9a-f]{40}$/);
    const record = g.record();
    expect([
      record.draws.length,
      record.pages.length,
      record.pushes.length,
      record.squashes.length,
    ]).toEqual([1, 1, 1, 1]);
    expect(record.pushes[0]?.by).toEqual(tend.caller.who);
  });

  test("a draw or a page into a region the board does not leave to its Tendy is refused in the daemon's words, and nothing is kept", async () => {
    const g = planted();
    const tend = g.wear("planner");
    const who = tend.caller.who;
    const name =
      who.kind === "tendy" ? getTendy(g.roster.roster(), who.tendy)!.name : "";
    const view = { kind: "prose", markdown: "Nine to six." } as const;
    const words = `${name}'s board has no region "nowhere" left to ${name} to fill: ${name} can fill canvas`;
    expect(await tend.draw("nowhere", view, "own")).toEqual(
      refused("invalid", words),
    );
    expect(
      await tend.page("nowhere", "plan", {
        kind: "markdown",
        markdown: "# Plan",
      }),
    ).toEqual(refused("invalid", words));
    expect([g.record().draws.length, g.record().pages.length]).toEqual([0, 0]);
  });

  test("a Tendy's give is kept with its hand and answers a receipt; the person's is refused, and a missing file is refused in words", async () => {
    const g = planted();
    const tend = g.wear("planner");
    await g.world.files.writeAtomic(
      "/work/out/sheet.csv",
      new TextEncoder().encode("a,b\n"),
    );
    const given = await tend.give("/work/out/sheet.csv", "The numbers");
    expect(
      given.kind === "done" ? [given.done.name, given.done.bytes] : given,
    ).toEqual(["sheet.csv", 4]);
    expect(
      kindOf(await g.press(g.home).give("/work/out/sheet.csv", null)),
    ).toBe("denied");
    expect(kindOf(await tend.give("/work/out/none.csv", null))).toBe("invalid");
    expect(g.record().gives).toEqual([
      {
        by: tend.caller.who,
        path: "/work/out/sheet.csv",
        label: "The numbers",
      },
    ]);
  });
});

describe("the role book", () => {
  test("the garden lists each role and the JSON Schema each call's declared input shows an agent", () => {
    const g = planted();
    expect(g.roles()).toEqual([
      "builder",
      "counter",
      "gardener",
      "planner",
    ] as never);
    expect(g.role("builder" as never)?.tools).toContain(
      "databases.lease" as never,
    );
    expect(g.input(CallName.spelled("databases.lease"))).toEqual({
      type: "object",
      additionalProperties: false,
      required: [],
      properties: {},
    });
    expect(g.input(CallName.spelled("databases.nothing"))).toBeNull();
  });

  test("every role of the garden holds a base toolkit's tools without picking them, the Gardener too, and a role that picks one is refused", async () => {
    const lamp = defineToolkit({
      id: "lamp",
      name: "Lamp",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        light: {
          says: "Lights the lamp.",
          input: {},
          onlyReads: false,
          calledBy: "anyone",
          call: async () => done("lit", true),
        },
      },
      listens: [],
      words: {},
      publishes: {},
      base: true,
      supervises: null,
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
    });
    const g = garden({ toolkits: [lamp], roles: [role("builder", [])] });
    expect([
      g.role("builder" as never)?.tools,
      g.role("gardener" as never)?.tools,
    ]).toEqual([["lamp.light"], ["lamp.light"]] as never);
    expect(await g.wear("builder").call("lamp.light", {})).toEqual(
      done("lit", true),
    );
    expect(() =>
      garden({ toolkits: [lamp], roles: [role("builder", ["lamp.light"])] }),
    ).toThrow(
      "builder picks lamp.light, and lamp is a base toolkit: every role holds all of it without picking it",
    );
  });

  test("a garden given two toolkits with one id refuses them", () => {
    expect(() =>
      garden({ toolkits: [hours, hours] as readonly Toolkit[], roles: [] }),
    ).toThrow("two toolkits called hours");
  });
});

describe("the clock", () => {
  test("every Tend of the garden reads its manual clock", () => {
    const g = planted();
    const tend = g.wear("planner");
    const before = tend.world.clock.now();
    g.clock.advance(1_000);
    expect(tend.world.clock.now()).toBe(before + 1_000);
  });
});

describe("the person's press", () => {
  const relay = defineToolkit({
    id: "relay",
    name: "Relay",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      who: {
        says: "Who called, and in which garden.",
        input: {},
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend) =>
          done("who", { kind: tend.caller.kind, garden: tend.caller.garden }),
      },
      on: {
        says: "Calls relay.who.",
        input: {},
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend) => tend.call("relay.who", {}),
      },
      checked: {
        says: "Whether the Tend this call is handed reads any ruling.",
        input: {},
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend) => done("checked", "checked" in tend),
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
  const refuses = defineToolkit({
    id: "refuses",
    name: "Refuses",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      rules: {
        says: "What refuses rules on.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async () => done("rules", "refuses"),
      },
    },
    listens: [],
    words: {},
    publishes: {},
    base: false,
    supervises: {
      covers: "owner",
      supervisors: [
        {
          id: "no",
          when: async () => true,
          then: async () => ({
            kind: "refuse",
            reason: "not now",
            stands: "until the person speaks",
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
  const pressing = () =>
    garden({
      toolkits: [hours, relay, fixtureToolkit],
      roles: [
        fixtureRole,
        role("planner", [...HOURS, "relay.who", "relay.checked"]),
        role("counter", ["databases.lease"]),
      ],
    });

  test("a press opens a Tend whose caller is the person in the garden it names, and a garden not on the roster is a bug its test meets", () => {
    const g = pressing();
    expect(g.press(g.home).caller).toEqual({
      kind: "person",
      who: { kind: "person" },
      role: null,
      garden: g.home,
    });
    expect(() => g.press("t-nowhere" as TendyId)).toThrow(
      "no Tendy t-nowhere is on the roster",
    );
  });

  test("the person reaches a call no role picks, and a call nested inside it is the person's too", async () => {
    const g = pressing();
    const lead = tendyOf(g.wear("planner"));
    expect(await g.press(lead).call("relay.on", {})).toEqual(
      done("who", { kind: "person", garden: lead }),
    );
    expect(kindOf(await g.press(lead).call("relay.gone", {}))).toBe("unknown");
  });

  test("a supervisor that refuses a Tendy's call is never asked about the person's same call, which runs", async () => {
    const g = garden({
      toolkits: [relay, refuses],
      roles: [role("planner", ["relay.who", "relay.checked"])],
    });
    expect(kindOf(await g.wear("planner").call("relay.who", {}))).toBe(
      "denied",
    );
    expect(await g.press(g.home).call("relay.checked", {})).toEqual(
      done("checked", false),
    );
  });

  test("what the person starts is kept as by the person, in the garden pressed on, and mail, a draw or a page of the person's own is refused and leaves nothing", async () => {
    const g = pressing();
    const person = g.press(g.home);
    const tendy = await startedBy(person, "planner", "Plan the week.");
    expect(
      g.roster.roster().entries.find((one) => one.id === tendy)?.parent,
    ).toBe(g.home);
    expect(
      await person.start({
        role: "planner",
        parent: actsFor(person.caller),
        name: null,
        brief: "Plan again.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: "plan",
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    ).toEqual(
      await person.start({
        role: "planner",
        parent: actsFor(person.caller),
        name: null,
        brief: "Plan again.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: "plan",
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    );
    const mailed = await person.mail(tendy, "skip Friday");
    const drawn = await person.draw(
      "main",
      { kind: "prose", markdown: "Nine to six." },
      "own",
    );
    const paged = await person.page("main", "plan", {
      kind: "markdown",
      markdown: "# Plan",
    });
    const record = g.record();
    expect([
      record.starts[0]!.by,
      kindOf(mailed),
      record.mails,
      kindOf(drawn),
      record.draws,
      kindOf(paged),
      record.pages,
    ]).toEqual([{ kind: "person" }, "invalid", [], "denied", [], "denied", []]);
  });

  test("the person ends what they started and nothing a Tendy started", async () => {
    const g = pressing();
    const person = g.press(g.home);
    const own = await startedBy(person, "planner", "Plan.");
    const lead = g.wear("planner");
    const theirs = await startedBy(lead, "planner", "Plan.");
    expect([
      await person.end(own, "planned"),
      kindOf(await person.end(theirs, "planned")),
    ]).toEqual([done("ended", own), "denied"]);
  });

  test("the person does not ask, keep a listener, push or squash: each is refused invalid in plain words", async () => {
    const g = pressing();
    const person = g.press(g.home);
    const answers = [
      await person.ask(askOf("ask-1", g.home)),
      await person.listen({
        id: "look",
        every: 60_000,
        when: "async () => true",
        then: "async () => null",
      }),
      await person.unlisten("look"),
      await person.push({
        to: parseRefName("refs/heads/plan") as RefName,
        lease: null,
      }),
      await person.squash(parseBranch("main") as Branch, "Plan", {
        branch: parseBranch("plan") as Branch,
        head: "00000000000000000000000000000000000000a1" as CommitId,
      }),
    ];
    expect(answers.map(kindOf)).toEqual([
      "invalid",
      "invalid",
      "invalid",
      "invalid",
      "invalid",
    ]);
    expect(answers.map(why)).toEqual([
      "the person does not ask themselves: what a tool would ask them, their own press has already said",
      "the person keeps no listener: a Tendy adds one, and a toolkit or a role declares its own",
      "the person keeps no listener: a Tendy adds one, and a toolkit or a role declares its own",
      "the person holds no worktree: a Tendy pushes, squashes and rebases, from its own",
      "the person holds no worktree: a Tendy pushes, squashes and rebases, from its own",
    ]);
    expect([
      person.listeners(),
      g.record().asks,
      g.record().pushes,
      g.record().squashes,
    ]).toEqual([[], [], [], []]);
  });

  test("the person closes a Tendy's ask answered elsewhere, and does not withdraw it", async () => {
    const g = pressing();
    const lead = g.wear("planner");
    await lead.ask(askOf("ask-1", tendyOf(lead)));
    const id = g.record().asks[0]!.id;
    const person = g.press(g.home);
    expect(kindOf(await person.withdraw(id, "not needed"))).toBe("denied");
    expect(
      await person.close(id, "answered on the board", "Mon to Fri"),
    ).toEqual(done("closed", id));
  });

  test("the person sees every Tendy on the roster, a supervisor's helper too, covers nobody, and reads settings and what a Tendy was told", async () => {
    const g = pressing();
    const lead = g.wear("planner");
    const tendy = await startedBy(lead, "planner", "Plan the week.");
    g.roster.put({
      ...g.roster.roster().entries.find((one) => one.id === tendy)!,
      helping: "refuses" as never,
    });
    const person = g.press(g.home);
    expect(person.roster()).toEqual(g.roster.roster());
    expect(lead.roster().entries.map((one) => one.id)).not.toContain(tendy);
    expect(person.covered()).toEqual([]);
    expect(person.setting("hours.days", whole)).toEqual({
      kind: "value",
      value: 5,
    });
    expect(await person.told(tendy)).toEqual({
      kind: "told",
      told: { brief: "Plan the week.", said: [], pressed: [] },
    });
    expect(["checked" in person, person.madeBy]).toEqual([
      false,
      { kind: "caller" },
    ]);
  });
});

describe("a supervisor's helpers", () => {
  type Script = (tend: Tend, call: GatedCall) => Promise<void>;
  const scripted: { run: Script } = { run: async () => {} };
  const watch = defineToolkit({
    id: "watch",
    name: "Watch",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      rules: {
        says: "What watch rules on.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async () => done("rules", "watch"),
      },
    },
    listens: [],
    words: {},
    publishes: {},
    base: false,
    supervises: {
      covers: "owner",
      supervisors: [
        {
          id: "acts",
          when: async () => true,
          then: async (tend, call) => {
            await scripted.run(tend, call);
            return { kind: "allow", reason: "watched", words: null };
          },
        },
      ],
      helpers: ["aide"],
    },
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });
  const keeper = defineToolkit({
    id: "keeper",
    name: "Keeper",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      ended: {
        says: "What the end of the Tendy named ended.",
        input: { tendy: "string" },
        onlyReads: true,
        calledBy: "anyone",
        call: async (tend, input) =>
          done("ended", await tend.store.get(`ended-${input.tendy}`)),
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
    ended: async (tend, { tendy }) => {
      const entries = tend.roster().entries;
      const helpers = entries.filter((one) => one.helping !== null);
      const ended = await Promise.all(
        helpers.map(
          async (one) =>
            (field(await tend.end(one.id, "its Tendy left"), "ended") as
              string | null) ?? "refused",
        ),
      );
      const plain = entries.find(
        (one) => one.helping === null && one.parent !== null,
      )!;
      await tend.store.put(`ended-${tendy}`, {
        tendy,
        ended,
        kept: kindOf(await tend.end(plain.id, "its Tendy left")),
      });
    },
  });
  const helped = () =>
    garden({
      toolkits: [hours, keeper, watch],
      roles: [role("aide", []), role("planner", [...HOURS, "keeper.ended"])],
    });
  const asSupervisor = async (
    tendy: Tend,
    script: (tend: Tend) => Promise<Answer>,
  ): Promise<Answer> => {
    const kept: { answer: Answer | null } = { answer: null };
    scripted.run = async (tend) => {
      kept.answer = await script(tend);
    };
    await tendy.call("hours.days", {});
    scripted.run = async () => {};
    if (kept.answer === null)
      throw new Error(`no supervisor over ${tendyOf(tendy)} was asked`);
    return kept.answer;
  };

  test("a supervisor starts a helper its toolkit lists: it stands under the Tendy it judges, helping the toolkit, started by Tend's hand", async () => {
    const g = helped();
    const planner = g.wear("planner");
    const aide = field(
      await asSupervisor(planner, (tend) =>
        tend.start({
          role: "aide",
          parent: actsFor(tend.caller),
          name: null,
          brief: "Help watch.",
          machine: null,
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        }),
      ),
      "started",
    ) as TendyId;
    expect(
      g.roster.roster().entries.find((one) => one.id === aide),
    ).toMatchObject({
      role: "aide",
      parent: tendyOf(planner),
      helping: "watch",
    });
    expect(g.record().starts.find((one) => one.tendy === aide)?.by).toEqual({
      kind: "tend",
    });
  });

  test("a supervisor's start of a role its toolkit does not list is refused naming the list", async () => {
    const g = helped();
    const answer = await asSupervisor(g.wear("planner"), (tend) =>
      tend.start({
        role: "planner",
        parent: actsFor(tend.caller),
        name: null,
        brief: "Plan.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    );
    expect([kindOf(answer), why(answer)]).toEqual([
      "denied",
      "watch starts only the helpers its supervises lists, and planner is not one: it lists aide",
    ]);
  });

  test("a start kept under a key is the supervisor's for the judged Tendy: the same key for another Tendy starts another helper, under that Tendy", async () => {
    const g = helped();
    const lead = g.wear("planner");
    const below = await startedBy(lead, "planner", "Plan below.");
    const once = (tend: Tend): Promise<Answer> =>
      tend.start({
        role: "aide",
        parent: actsFor(tend.caller),
        name: null,
        brief: "Help watch.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: "for-one",
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      });
    const underHome = g.wear("planner");
    const first = await asSupervisor(underHome, once);
    const underLead = await asSupervisor(g.tendOf(below), once);
    const again = await asSupervisor(underHome, once);
    expect(again).toEqual(first);
    expect(field(underLead, "started")).not.toEqual(field(first, "started"));
    const helpers = g.roster
      .roster()
      .entries.filter((one) => one.helping !== null);
    expect(helpers.map((one) => one.parent).sort()).toEqual(
      [tendyOf(underHome), below].sort(),
    );
  });

  test("a Tendy and the person are refused a helper's start in the same words, naming the supervisor that starts it", async () => {
    const g = helped();
    const words =
      "aide is a helper watch starts for the Tendies it supervises, so a Tendy or the person never starts it";
    const planner = g.wear("planner");
    const person = g.press(g.home);
    const byTendy = await planner.start({
      role: "aide",
      parent: actsFor(planner.caller),
      name: null,
      brief: "Help.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    const byPerson = await person.start({
      role: "aide",
      parent: actsFor(person.caller),
      name: null,
      brief: "Help.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: "aide",
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    expect(
      [byTendy, byPerson].map((answer) => [kindOf(answer), why(answer)]),
    ).toEqual([
      ["denied", words],
      ["denied", words],
    ]);
  });

  test("a supervisor mails its own helper, and never another Tendy it supervises", async () => {
    const g = helped();
    const planner = g.wear("planner");
    const aide = field(
      await asSupervisor(planner, (tend) =>
        tend.start({
          role: "aide",
          parent: actsFor(tend.caller),
          name: null,
          brief: "Help watch.",
          machine: null,
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        }),
      ),
      "started",
    ) as TendyId;
    const mailed = await asSupervisor(planner, (tend) =>
      tend.mail(aide, "a check"),
    );
    const refusedMail = await asSupervisor(planner, (tend) =>
      tend.mail(tendyOf(planner), "a word"),
    );
    expect([mailed, kindOf(refusedMail)]).toEqual([
      done("mailed", aide),
      "denied",
    ]);
  });

  test("a supervisor or a toolkit's ended ends a helper, and neither ends a Tendy that helps nobody", async () => {
    const g = helped();
    const planner = g.wear("planner");
    const first = field(
      await asSupervisor(planner, (tend) =>
        tend.start({
          role: "aide",
          parent: actsFor(tend.caller),
          name: null,
          brief: "Help watch.",
          machine: null,
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        }),
      ),
      "started",
    ) as TendyId;
    const second = field(
      await asSupervisor(planner, (tend) =>
        tend.start({
          role: "aide",
          parent: actsFor(tend.caller),
          name: null,
          brief: "Help watch again.",
          machine: null,
          route: null,
          works: { kind: "garden" },
          once: "second",
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        }),
      ),
      "started",
    ) as TendyId;
    const other = await startedBy(planner, "planner", "Plan.");
    const bySupervisor = await asSupervisor(planner, (tend) =>
      tend.end(first, "done"),
    );
    const otherBySupervisor = await asSupervisor(planner, (tend) =>
      tend.end(other, "done"),
    );
    expect([bySupervisor, kindOf(otherBySupervisor)]).toEqual([
      done("ended", first),
      "denied",
    ]);
    expect(await planner.call("keeper.ended", { tendy: first })).toEqual(
      done("ended", { tendy: first, ended: [second], kept: "denied" }),
    );
  });

  test("ending a Tendy first ends the helpers standing under it, the helper of a judged child among them", async () => {
    const g = helped();
    const planner = g.wear("planner");
    const lead = await startedBy(planner, "planner", "Lead.");
    const below = await startedBy(g.tendOf(lead), "planner", "Plan below.");
    const aide = field(
      await asSupervisor(g.tendOf(below), (tend) =>
        tend.start({
          role: "aide",
          parent: actsFor(tend.caller),
          name: null,
          brief: "Help watch.",
          machine: null,
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        }),
      ),
      "started",
    ) as TendyId;
    expect(await g.tendOf(lead).end(below, "planned")).toEqual(
      done("ended", below),
    );
    expect(await planner.end(lead, "led")).toEqual(done("ended", lead));
    expect(g.record().ends.map((one) => one.tendy)).toEqual([
      aide,
      below,
      lead,
    ]);
  });
});

describe("a break of a store", () => {
  const keeping = (id: string): Toolkit =>
    defineToolkit({
      id,
      name: id,
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        put: {
          says: "Keeps a word.",
          input: { word: "string" },
          onlyReads: false,
          calledBy: "anyone",
          call: async (tend, input) =>
            done("kept", (await tend.store.put("word", input.word)).kind),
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

  test("names the toolkit whose store it breaks: that toolkit's write after the count is refused once, and another toolkit's writes never are", async () => {
    const g = garden({
      toolkits: [keeping("left"), keeping("right")],
      roles: [role("keeper", ["left.put", "right.put"])],
    });
    const tend = g.wear("keeper");
    g.breakOnce({ keep: "right" }, 1);
    const kinds = [];
    for (const call of [
      "left.put",
      "right.put",
      "left.put",
      "right.put",
      "right.put",
    ])
      kinds.push(field(await tend.call(call, { word: "jar" }), "kept"));
    expect(kinds).toEqual([
      "written",
      "written",
      "written",
      "closed",
      "written",
    ]);
  });

  test("of a toolkit the garden does not hold is a mistake in the test, said at once", () => {
    const g = garden({
      toolkits: [keeping("left")],
      roles: [role("keeper", ["left.put"])],
    });
    expect(() => g.breakOnce({ keep: "lefty" }, 0)).toThrow(
      "the garden holds no toolkit lefty whose store could break",
    );
  });
});

describe("a fake garden made with no kit, as a toolkit in a person's folder makes one", () => {
  const writing = defineToolkit({
    id: "writing",
    name: "Writing",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      describe: {
        says: "Describes the garden.",
        input: { statements: "string" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, input) => tend.describe(input.statements),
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
  const writer = defineRole({
    id: "writer",
    tools: ["writing.describe"],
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

  test("refuses every description, in words that say it has no kit to check one with, keeps none and holds no press", async () => {
    const g = garden({ toolkits: [writing], roles: [writer] });
    const tend = g.wear("writer");
    const answer = await tend.call("writing.describe", {
      statements:
        'root = Stack("stack", [Press("Ship it", "play", @Do("Ship the kitchen now."))])',
    });
    const own =
      tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : g.home;
    expect([
      answer.kind === "refused" &&
        answer.refusal.why.includes(KEEPS_NO_DESCRIPTION),
      g.described(own),
      (
        await g.pressDescribed({
          tendy: own,
          word: "Ship it",
          what: "Ship the kitchen now.",
          done: { kind: "pressed" },
        })
      ).kind,
    ]).toEqual([true, { kind: "none" }, "refused"]);
  });
});

describe("a call that reads a linked machine more than once", () => {
  test("waits once for one that never answers, and says of each read that it did not answer; the next call asks it again", async () => {
    const twice = defineToolkit({
      id: "twice",
      name: "Twice",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        read: {
          says: "Reads the shelf there twice, one after the other.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async (tend) => {
            const read = () =>
              askedOn(
                tend,
                "slow",
                "twice.here",
                {},
                "shelf",
                struct({ shelf: text }),
              );
            const whys: string[] = [];
            for (const one of [read, read, read]) {
              const answer = await one();
              whys.push(answer.kind === "unread" ? answer.why : answer.kind);
            }
            return done("whys", whys);
          },
        },
        here: {
          says: "The shelf here.",
          input: {},
          onlyReads: true,
          calledBy: "toolkits",
          call: async () => done("shelf", "jam"),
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
    const g = garden({
      toolkits: [twice],
      roles: [role("lead", ["twice.read"])],
    });
    g.link("slow", { kind: "hangs" });
    const lead = g.wear("lead");
    const reading = lead.call("twice.read", {});
    for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
    g.clock.advance(FAR_READ_MS);
    const late = `slow did not answer within ${FAR_READ_MS / 1000} s, so it is not read`;
    expect(field(await reading, "whys")).toEqual([late, late, late] as never);
    g.link("slow", { kind: "answers", held: [], lacks: [] });
    expect(field(await lead.call("twice.read", {}), "whys")).toEqual([
      "read",
      "read",
      "read",
    ] as never);
  }, 500);
});

describe("a garden's repository chosen on the machine it stands on, when that is another one", () => {
  const ORCHARD = "file:///work/orchard.git";
  const BRAMBLE = "file:///work/bramblegate.git";
  const planted = () => {
    const g = garden({
      toolkits: [],
      roles: [role("lead", ["garden.machines"]), role("keeper", [])],
    });
    g.clone(BRAMBLE);
    g.link("other", { kind: "answers", held: [ORCHARD], lacks: [] });
    g.link("resting", { kind: "silent", reach: { kind: "trying" } });
    return g;
  };
  const startedOn = async (
    lead: Tend,
    machine: string,
    name: string,
  ): Promise<TendyId> => {
    const started = await lead.start({
      role: "keeper",
      parent: actsFor(lead.caller),
      name,
      brief: "keep the one-off tickets",
      machine,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    if (started.kind !== "done")
      throw new Error(`the lead started nothing: ${why(started)}`);
    return started.done.started as TendyId;
  };

  test("a Tendy chooses for a garden it started on another machine one that machine holds, and the garden reads it there as its own", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const garden = await startedOn(lead, "other", "One-off tickets");
    const chose = await lead.chooseRepository(garden, ORCHARD);
    expect([
      chose,
      field(await g.tendOf(garden).repositories(), "works"),
      field(await g.tendOf(garden).repositories(), "held"),
    ]).toEqual([done("chosen", ORCHARD), ORCHARD, [ORCHARD]] as never);
  });

  test("a linked machine that never answers is waited for once and no longer than a far read: garden.machines lists it silent beside the ones that answered, and a repository chosen there is refused, each naming it", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const there = await startedOn(lead, "slow", "Slow tickets");
    g.link("slow", { kind: "hangs" });
    const answers = Promise.all([
      lead.call("garden.machines", {}),
      lead.chooseRepository(there, ORCHARD),
    ]);
    for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
    g.clock.advance(FAR_READ_MS);
    const [machines, chose] = await answers;
    const late = `slow did not answer within ${FAR_READ_MS / 1000} s`;
    expect([
      (
        field(machines, "machines") as unknown as readonly {
          readonly kind: string;
          readonly machine: string;
          readonly why: string;
        }[]
      )
        .filter((row) => row.machine !== "resting")
        .map((row) => (row.kind === "silent" ? row.why : row.kind)),
      kindOf(chose),
      why(chose),
    ]).toEqual([["answers", "answers", late], "unreachable", late]);
  });

  test("one this machine holds but the other does not is refused in that machine's name, pointing at garden.machines; on a silent machine, why it is silent; and a garden that has its own is never chosen for again", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const there = await startedOn(lead, "other", "One-off tickets");
    const silent = await startedOn(lead, "resting", "Resting tickets");
    const unheld = await lead.chooseRepository(there, BRAMBLE);
    const asleep = await lead.chooseRepository(silent, ORCHARD);
    await lead.chooseRepository(there, ORCHARD);
    const again = await lead.chooseRepository(there, ORCHARD);
    expect(
      [unheld, asleep, again].map((one) => [kindOf(one), why(one)]),
    ).toEqual([
      [
        "invalid",
        `"${BRAMBLE}" is not a repository other holds: name one of ${ORCHARD}; garden.machines answers what each machine holds`,
      ],
      ["unreachable", "Tend is still reaching it"],
      [
        "denied",
        `One-off tickets already works in ${ORCHARD}: changing it is the person's, on One-off tickets's board`,
      ],
    ]);
  });
});

test("a clock moved past many looks brings one look and one read, though a change had one coming sooner, and both keep to their schedule", async () => {
  const at: Record<"looked" | "read", number[]> = { looked: [], read: [] };
  const tide = defineToolkit({
    id: "tide",
    name: "Tide",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      rises: {
        says: "Keeps how high the water stands.",
        input: { to: "number" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, { to }) => {
          await tend.store.put("height", to);
          return done("rose", to);
        },
      },
    },
    listens: [
      {
        id: "turned",
        every: 60_000,
        when: async (tend) => {
          at.looked.push(tend.world.clock.now() - FAKE_START);
          return null;
        },
        then: async () => ({ kind: "settled" }),
      },
    ],
    words: {},
    publishes: {
      height: {
        shape: "list",
        every: 60_000,
        params: [],
        read: async (tend) => {
          at.read.push(tend.world.clock.now() - FAKE_START);
          return await tend.store.get("height");
        },
      },
    },
    base: false,
    supervises: null,
    skills: [],
    components: {
      desk: [
        {
          id: "height",
          title: null,
          component: "bound-list",
          source: { name: "tide.height", params: {} },
        },
      ],
    },
    results: [],
    ended: async () => {},
  });
  const g = garden({
    toolkits: [tide],
    roles: [roleOn("tide.desk", "keeper", ["tide.rises"])],
  });
  const keeper = g.wear("keeper");
  await g.advance(30_000);
  await keeper.call("tide.rises", { to: 2 });
  g.clock.advance(7 * 24 * 60 * 60_000);
  const woke = g.clock.now() - FAKE_START;
  await g.advance(0);
  await g.advance(30_000);
  expect(at).toEqual({
    looked: [woke, woke + 30_000],
    read: [0, woke, woke + 30_000],
  });
});

describe("what a look changes holds from the next look, while the clock still moves", () => {
  const MINUTE = 60_000;
  const settled = async () => ({ kind: "settled" }) as const;
  const looksEachMinute = (
    id: string,
    when: (tend: Tend) => Promise<null>,
  ) => ({ id, every: MINUTE, when, then: settled });
  const sinceStart = (tend: Tend): number =>
    tend.world.clock.now() - FAKE_START;
  const HEIGHT = {
    id: "height",
    title: null,
    component: "bound-list",
    source: { name: "bell.height", params: {} },
  } as const;
  const bell = (
    listens: readonly ReturnType<typeof looksEachMinute>[],
    read: number[],
  ): Toolkit =>
    defineToolkit({
      id: "bell",
      name: "Bell",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        rings: {
          says: "Rings the bell.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async () => done("rang", null),
        },
      },
      listens,
      words: {},
      publishes: {
        height: {
          shape: "list",
          every: MINUTE,
          params: [],
          read: async (tend) => {
            read.push(sinceStart(tend));
            return [];
          },
        },
      },
      base: false,
      supervises: null,
      skills: [],
      components: { desk: [HEIGHT] },
      results: [],
      ended: async () => {},
    });
  const keeper = (when: (tend: Tend) => Promise<null>): Role =>
    listeningRole(
      "board.garden",
      "keeper",
      [],
      [looksEachMinute("kept", when)],
    );
  const once = (act: (tend: Tend) => Promise<unknown> | unknown) => {
    let acted = false;
    return async (tend: Tend): Promise<null> => {
      if (acted) return null;
      acted = true;
      await act(tend);
      return null;
    };
  };

  test("a toolkit swapped in a look looks as the new one", async () => {
    const looked: string[] = [];
    const next = bell(
      [
        looksEachMinute("rung", async () => {
          looked.push("next");
          return null;
        }),
      ],
      [],
    );
    const first = bell(
      [
        looksEachMinute("rung", async () => {
          looked.push("first");
          g.swap({ kind: "toolkit", toolkit: next });
          return null;
        }),
      ],
      [],
    );
    const g = garden({
      toolkits: [first],
      roles: [role("keeper", ["bell.rings"])],
    });
    g.wear("keeper");
    await g.advance(3 * MINUTE);
    expect(looked).toEqual(["first", "next", "next"]);
  });

  test("a role swapped in a look looks as the new one", async () => {
    const looked: string[] = [];
    const next = keeper(async () => {
      looked.push("next");
      return null;
    });
    const first = keeper(async () => {
      looked.push("first");
      g.swap({ kind: "role", role: next });
      return null;
    });
    const g = garden({ toolkits: [], roles: [first] });
    g.wear("keeper");
    await g.advance(3 * MINUTE);
    expect(looked).toEqual(["first", "next", "next"]);
  });

  test("a Tendy that takes another role in a look looks as the role it now wears", async () => {
    const looked: string[] = [];
    const g = garden({
      toolkits: [],
      roles: [
        keeper(async (tend) => {
          looked.push("keeper");
          await tend.changeRole(tendyOf(tend), "ringer");
          return null;
        }),
        listeningRole(
          "board.garden",
          "ringer",
          [],
          [
            looksEachMinute("rung", async () => {
              looked.push("ringer");
              return null;
            }),
          ],
        ),
      ],
    });
    g.wear("keeper");
    await g.advance(3 * MINUTE);
    expect(looked).toEqual(["keeper", "ringer", "ringer", "ringer"]);
  });

  test("a Tendy started in a look looks a minute after its start, and one ended in a look never looks again", async () => {
    const looked: TendyId[] = [];
    const started: TendyId[] = [];
    const starts = once(async (tend) => {
      started.push(await startedBy(tend, "keeper", "Keep the bell."));
    });
    const ends = once((tend) => tend.end(waiting, "kept"));
    const g = garden({
      toolkits: [],
      roles: [
        keeper(async (tend) => {
          looked.push(tendyOf(tend));
          if (tendyOf(tend) !== lead) return null;
          await starts(tend);
          return ends(tend);
        }),
      ],
    });
    const leading = g.wear("keeper");
    const lead = tendyOf(leading);
    await g.advance(MINUTE / 2);
    const waiting = await startedBy(leading, "keeper", "Keep the bell.");
    await g.advance(3 * MINUTE);
    expect(looked).toEqual([lead, lead, started[0]!, lead, started[0]!]);
  });

  test("a region a Tendy proposes in a look is read at once, and each minute after", async () => {
    const read: number[] = [];
    const proposed: string[] = [];
    const g = garden({
      toolkits: [bell([], read)],
      roles: [
        keeper(
          once(async (tend) => {
            proposed.push(
              kindOf(await tend.propose({ kind: "add", region: HEIGHT })),
            );
          }),
        ),
      ],
    });
    g.wear("keeper");
    await g.advance(3 * MINUTE);
    expect([proposed, read]).toEqual([
      ["done"],
      [MINUTE, 2 * MINUTE, 3 * MINUTE],
    ]);
  });

  test("a board a garden starts its role from in a look is read at once, and each minute after", async () => {
    const read: number[] = [];
    const g = garden({
      toolkits: [bell([], read)],
      roles: [
        keeper(
          once(() => {
            g.startFrom(g.home, "keeper", "bell.desk");
          }),
        ),
      ],
    });
    g.wear("keeper");
    await g.advance(3 * MINUTE);
    expect(read).toEqual([MINUTE, 2 * MINUTE, 3 * MINUTE]);
  });

  test("a listener a Tendy writes in a look looks a minute later", async () => {
    const source = "async () => null";
    const looked: number[] = [];
    const g = garden({
      toolkits: [],
      roles: [
        keeper(
          once((tend) =>
            tend.listen({
              id: "own",
              every: MINUTE,
              when: source,
              then: source,
            }),
          ),
        ),
      ],
    });
    g.isolate.teach(source, async (tend) => {
      looked.push(sinceStart(tend));
      return null;
    });
    g.wear("keeper");
    await g.advance(3 * MINUTE);
    expect(looked).toEqual([2 * MINUTE, 3 * MINUTE]);
  });

  test("a toolkit a garden gives a role in a look looks for the Tendies that wear it", async () => {
    const looked: number[] = [];
    const g = garden({
      toolkits: [
        bell(
          [
            looksEachMinute("rung", async (tend) => {
              looked.push(sinceStart(tend));
              return null;
            }),
          ],
          [],
        ),
      ],
      roles: [
        keeper(
          once(() => {
            g.carry(g.home, "keeper", "bell");
          }),
        ),
      ],
    });
    g.wear("keeper");
    await g.advance(3 * MINUTE);
    expect(looked).toEqual([MINUTE, 2 * MINUTE, 3 * MINUTE]);
  });

  test("a build named in a look is the build the next look runs in", async () => {
    const built: unknown[] = [];
    const commit = "c".repeat(40) as CommitId;
    const g = garden({
      toolkits: [],
      roles: [
        keeper(async (tend) => {
          built.push(tend.builtFrom);
          g.built({ kind: "commit", commit });
          return null;
        }),
      ],
    });
    g.wear("keeper");
    await g.advance(2 * MINUTE);
    expect(built).toEqual([FROM_UNKNOWN, { kind: "commit", commit }]);
  });

  test("a client the garden's resources answer with after a look is the client the next look calls", async () => {
    const called: string[] = [];
    const clients: NonNullable<Tend["resources"]>[] = [];
    const g = garden({
      toolkits: [
        bell(
          [
            looksEachMinute("rung", async (tend) => {
              called.push(
                tend.resources === undefined
                  ? "no client"
                  : String(
                      await tend.resources("held", {}, { owner: "keeper" }),
                    ),
              );
              clients.push(async () => "the client");
              return null;
            }),
          ],
          [],
        ),
      ],
      roles: [role("keeper", ["bell.rings"])],
      resources: () => clients[0],
    });
    g.wear("keeper");
    await g.advance(2 * MINUTE);
    expect(called).toEqual(["no client", "the client"]);
  });

  test("what a role would hold is told anew once the role is swapped for one that picks a tool", () => {
    const g = garden({
      toolkits: [bell([], [])],
      roles: [role("keeper", [])],
    });
    const wearing = g.wear("keeper");
    const holds = (): readonly string[] =>
      wearing
        .startable()
        .flatMap((one) => (one.role === "keeper" ? one.holds : []))
        .map(String);
    const before = holds();
    g.swap({ kind: "role", role: role("keeper", ["bell.rings"]) });
    expect(holds().filter((call) => !before.includes(call))).toEqual([
      "bell.rings",
    ]);
  });

  test("what a role would hold is told anew once a garden gives the role a toolkit", () => {
    const g = garden({
      toolkits: [bell([], [])],
      roles: [role("keeper", [])],
    });
    const wearing = g.wear("keeper");
    const holds = (): readonly string[] =>
      wearing
        .startable()
        .flatMap((one) => (one.role === "keeper" ? one.holds : []))
        .map(String);
    const before = holds();
    g.carry(g.home, "keeper", "bell");
    expect(holds().filter((call) => !before.includes(call))).toEqual([
      "bell.rings",
    ]);
  });
});
