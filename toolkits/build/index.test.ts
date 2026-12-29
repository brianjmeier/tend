import { describe, expect, test } from "bun:test";

import {
  defineRole,
  defineToolkit,
  done,
  getTendy,
  refused,
  NAME_AT_MOST,
  RESULT_WORDS_AT_MOST,
  TOOL_DEADLINE_MS,
  type Answer,
  type Json,
  type Tend,
  type TendyId,
  type Toolkit,
} from "tend";
import { garden, type Garden } from "tend/testing";

import github from "../github/index";
import { answer, kindOf, ok, signedIn, why } from "../github/fixtures";
import { proves } from "../pr/fixtures";
import pr from "../pr/index";
import { FIX_THE_KIND } from "../review/index";
import build, {
  DRAFT,
  EMPTY_HANDED_IN_WHY,
  EMPTY_SUMMARY,
  endedWords,
  HANDED_IN,
  notYourBranchWords,
  otherReceiverWords,
  receivingWords,
  STOPPED,
  UNKEPT_BUILDER,
  UNKEPT_RECEIPT,
  type Then,
} from "./index";

const REVIEWED = "0".repeat(40);

const REMOTE = "https://github.com/o/r.git";

const PULLS = "https://api.github.com/repos/o/r/pulls";

const received: { readonly input: Json; readonly by: Json }[] = [];

const refusing = { now: false };

const findingFirst = { now: false };

const stalling: { now: boolean; reached: () => void } = {
  now: false,
  reached: () => {},
};

const SEAM = defineToolkit({
  id: "seam",
  name: "Seam",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    go: {
      says: "Assigns work through build.",
      input: {
        key: "string",
        role: "string",
        work: { type: "schema", schema: {} },
        then: { type: "schema", schema: {} },
      },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) =>
        tend.call("build.assign", input as unknown as Json),
    },
    give: {
      says: "Gives a Tendy more work by letter.",
      input: { to: "string", words: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) =>
        tend.assign(input.to as TendyId, input.words, null),
    },
    external: {
      says: "Returns a custom address.",
      input: {
        key: "string",
        round: "number",
        result: { type: "schema", schema: {} },
      },
      onlyReads: false,
      calledBy: "anyone",
      call: async () => done("url", "https://example.test/notes"),
    },
    receive: {
      says: "Receives a result.",
      input: {
        key: "string",
        round: "number",
        result: { type: "schema", schema: {} },
      },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        if (refusing.now) return refused("invalid", "the seam is not ready");
        if (findingFirst.now) {
          findingFirst.now = false;
          const sent = await tend.call("build.assign", {
            key: input.key,
            role: "builder",
            work: {
              kind: "findings",
              findings: [
                { path: "kettle.ts", line: 3, body: "The pitch is off." },
              ],
              round: 1,
              head: REVIEWED,
            },
            then: { kind: "tool", tool: "seam.receive" },
          });
          if (sent.kind !== "done") return sent;
        }
        received.push({
          input: input as unknown as Json,
          by: tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : null,
        });
        if (stalling.now) {
          stalling.reached();
          return new Promise<Answer>(() => {});
        }
        return done("received", input.round);
      },
    },
  },
  listens: [],
  base: false,
  supervises: null,
  words: {},
  publishes: {},
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});

const ALL: readonly Toolkit[] = [github, pr, build, SEAM];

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

const planted = (
  toolkits: readonly Toolkit[],
  leads: readonly string[] = [],
): Garden => {
  received.length = 0;
  refusing.now = false;
  findingFirst.now = false;
  stalling.now = false;
  const g = garden({
    toolkits,
    roles: [
      role("builder", [
        "build.handIn",
        "build.stop",
        ...(toolkits.includes(pr)
          ? ["pr.tended", "pr.agree", "pr.proved"]
          : []),
      ]),
      role("lead", ["seam.go", "seam.give", "build.handedIn", ...leads]),
    ],
  });
  signedIn(g.world.processes, "t0ken");
  return g;
};

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy");
  return tend.caller.who.tendy;
};

const doneOf = (answered: Answer): { readonly [field: string]: Json } => {
  if (answered.kind !== "done")
    throw new Error(`not done: ${JSON.stringify(answered)}`);
  return answered.done as { readonly [field: string]: Json };
};

const scriptHandIn = (
  g: Garden,
  branch: string,
  head: string,
  number: number,
): void => {
  answer(
    g.world.http,
    ok({
      data: {
        repository: {
          defaultBranchRef: { name: "main" },
          branch: { target: { oid: head } },
          pullRequests: { nodes: [] },
        },
      },
    }),
  );
  answer(
    g.world.http,
    ok({
      data: {
        repository: {
          head: { name: branch },
          base: { name: "main" },
          pullRequests: { nodes: [] },
        },
      },
    }),
  );
  g.world.http.respond(
    "POST",
    PULLS,
    ok({
      number,
      html_url: `https://github.com/o/r/pull/${number}`,
      head: { sha: head },
    }),
  );
};

const posts = (g: Garden): readonly Json[] =>
  g.world.http
    .sent()
    .filter((one) => one.method === "POST" && one.url === PULLS)
    .map((one) => JSON.parse(new TextDecoder().decode(one.body)) as Json);

const working = async (
  g: Garden,
  tend: Tend,
): Promise<{ readonly branch: string; readonly head: string }> => {
  g.worktree(idOf(tend), REMOTE);
  const head = g.commitIn(idOf(tend));
  const names = tend
    .startable()
    .some((one) => one.picks.map(String).includes("pr.agree"));
  if (names) await proves(tend, head);
  return { branch: idOf(tend), head };
};

const assigned = async (
  g: Garden,
  lead: Tend,
  key: string,
  work: Json,
  then: Then,
): Promise<Answer> =>
  lead.call("seam.go", { key, role: "builder", work, then });

const BRIEF = { kind: "brief", brief: "Teach the kettle to sing." };

const builderOf = (g: Garden, answered: Answer): Tend =>
  g.tendOf(String(doneOf(answered).started) as TendyId);

describe("a Builder started by garden.start hands in, and a draft pull request opens from its branch", () => {
  test("the hand-in opens a draft into the default branch, titled by the summary's first line, its description the why and then the summary, held by the Builder, and its answer names it", async () => {
    const g = planted(ALL);
    const builder = g.wear("builder");
    const { branch, head } = await working(g, builder);
    scriptHandIn(g, branch, head, 7);
    const handed = await builder.call("build.handIn", {
      branch,
      head,
      why: "Nobody hears the water boil: the kettle is silent.",
      summary: "Teach the kettle to sing\n\nIt sings when the water boils.",
    });
    expect([
      doneOf(handed),
      posts(g),
      doneOf(await builder.call("pr.tended", {})).tended,
    ]).toEqual([
      {
        number: 7,
        url: "https://github.com/o/r/pull/7",
        opened: true,
        owes: [],
      },
      [
        {
          title: "Teach the kettle to sing",
          head: branch,
          base: "main",
          body: "Nobody hears the water boil: the kettle is silent.\n\nTeach the kettle to sing\n\nIt sings when the water boils.",
          draft: true,
        },
      ],
      [
        {
          owner: "o",
          repo: "r",
          number: 7,
          link: "https://github.com/o/r/pull/7",
        },
      ],
    ]);
    expect(getTendy(builder.roster(), idOf(builder))?.result?.outcome).toBe(
      HANDED_IN,
    );
  });

  test("the same hand-in twice opens one pull request and answers the same; another summary on the same head is the next round and opens no second one", async () => {
    const g = planted(ALL);
    const builder = g.wear("builder");
    const { branch, head } = await working(g, builder);
    scriptHandIn(g, branch, head, 7);
    const first = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    const again = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    answer(
      g.world.http,
      ok({
        data: {
          repository: {
            defaultBranchRef: { name: "main" },
            branch: { target: { oid: head } },
            pullRequests: {
              nodes: [
                {
                  number: 7,
                  url: "https://github.com/o/r/pull/7",
                  isCrossRepository: false,
                },
              ],
            },
          },
        },
      }),
    );
    const other = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Hum.",
    });
    expect([
      again,
      posts(g).length,
      doneOf(other),
      doneOf(await g.wear("lead").call("build.handedIn", { of: idOf(builder) }))
        .result,
    ]).toEqual([
      first,
      1,
      {
        number: 7,
        url: "https://github.com/o/r/pull/7",
        opened: false,
        owes: [],
      },
      {
        kind: "handedIn",
        round: 2,
        branch,
        head,
        why: "Silent.",
        summary: "Hum.",
      },
    ]);
  });

  test("a branch its worktree does not hold, a head that is not a commit, an empty or missing why and an empty summary are each refused in words, and nothing is sent", async () => {
    const g = planted(ALL);
    const builder = g.wear("builder");
    const { branch, head } = await working(g, builder);
    const answers = [
      await builder.call("build.handIn", {
        branch: "someone/else",
        head,
        why: "Silent.",
        summary: "Sing.",
      }),
      await builder.call("build.handIn", {
        branch,
        head: "nope",
        why: "Silent.",
        summary: "Sing.",
      }),
      await builder.call("build.handIn", {
        branch,
        head,
        why: " ",
        summary: "Sing.",
      }),
      await builder.call("build.handIn", { branch, head, summary: "Sing." }),
      await builder.call("build.handIn", {
        branch,
        head,
        why: "Silent.",
        summary: "  ",
      }),
    ];
    expect(answers.map((one) => [kindOf(one), why(one)])).toEqual([
      ["invalid", notYourBranchWords("someone/else", branch)],
      [
        "invalid",
        "nope is not a commit: hand in the full commit id of the branch's head",
      ],
      ["invalid", EMPTY_HANDED_IN_WHY],
      ["invalid", expect.stringContaining('missing "why"')],
      ["invalid", EMPTY_SUMMARY],
    ]);
    expect(g.world.http.sent()).toEqual([]);
  });

  test("a worktree that cannot be handed in from is refused in the words that say what failed, and nothing is sent", async () => {
    const g = planted(ALL);
    const [moved, bare] = [g.wear("builder"), g.wear("builder")];
    g.worktree(idOf(moved), REMOTE, "shelf/by-hand");
    const head = g.commitIn(idOf(moved));
    const asked = {
      branch: "shelf/by-hand",
      head,
      why: "Silent.",
      summary: "Sing.",
    };
    const here = await moved.worktree();
    const answers = [
      await moved.call("build.handIn", asked),
      await bare.call("build.handIn", asked),
    ];
    expect(answers.map((one) => [kindOf(one), why(one)])).toEqual([
      [
        "invalid",
        `nothing was handed in: ${here.kind === "none" ? here.why : ""}`,
      ],
      [
        "invalid",
        `nothing was handed in: ${getTendy(bare.roster(), idOf(bare))!.name} has no worktree`,
      ],
    ]);
    expect(g.world.http.sent()).toEqual([]);
  });

  test("a summary over the result's limit is refused in words before anything receives it, and a shorter one then hands in", async () => {
    const g = planted(ALL);
    const builder = g.wear("builder");
    const { branch, head } = await working(g, builder);
    const long = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "s".repeat(RESULT_WORDS_AT_MOST + 1),
    });
    const sentMeanwhile = g.world.http.sent().length;
    scriptHandIn(g, branch, head, 7);
    const short = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    expect([
      kindOf(long),
      why(long).includes(`${RESULT_WORDS_AT_MOST + 1}`),
      sentMeanwhile,
      kindOf(short),
      posts(g).length,
      getTendy(builder.roster(), idOf(builder))?.result?.words,
    ]).toEqual(["invalid", true, 0, "done", 1, "Sing."]);
  });

  test("a why over the result's limit is refused in words and leaves nothing", async () => {
    const g = planted(ALL);
    const builder = g.wear("builder");
    const stopped = await builder.call("build.stop", {
      why: "w".repeat(RESULT_WORDS_AT_MOST + 1),
    });
    expect([
      kindOf(stopped),
      why(stopped).includes(`${RESULT_WORDS_AT_MOST + 1}`),
      getTendy(builder.roster(), idOf(builder))?.result ?? null,
    ]).toEqual(["invalid", true, null]);
  });

  test("the same hand-in twice at once opens one pull request: the second is told the first is still being received", async () => {
    const g = planted(ALL);
    const builder = g.wear("builder");
    const { branch, head } = await working(g, builder);
    scriptHandIn(g, branch, head, 7);
    const both = await Promise.all([
      builder.call("build.handIn", {
        branch,
        head,
        why: "Silent.",
        summary: "Sing.",
      }),
      builder.call("build.handIn", {
        branch,
        head,
        why: "Silent.",
        summary: "Sing.",
      }),
    ]);
    expect([
      both.map(kindOf).sort(),
      both.filter((one) => one.kind === "refused").map(why),
      posts(g).length,
    ]).toEqual([["done", "invalid"], [receivingWords(1)], 1]);
  });

  test("in a garden without pull requests, a hand-in is kept and left as the result, and nothing is sent", async () => {
    const g = planted([build, SEAM]);
    const builder = g.wear("builder");
    const { branch, head } = await working(g, builder);
    const handed = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    expect([
      doneOf(handed),
      doneOf(await g.wear("lead").call("build.handedIn", { of: idOf(builder) }))
        .result,
      getTendy(builder.roster(), idOf(builder))?.result?.outcome,
      g.world.http.sent(),
    ]).toEqual([
      { [HANDED_IN]: "Sing." },
      {
        kind: "handedIn",
        round: 1,
        branch,
        head,
        why: "Silent.",
        summary: "Sing.",
      },
      HANDED_IN,
      [],
    ]);
  });

  test("build.stop leaves stopped and opens nothing", async () => {
    const g = planted(ALL);
    const builder = g.wear("builder");
    const stopped = await builder.call("build.stop", {
      why: "The kettle has no speaker.",
    });
    expect([
      doneOf(stopped),
      getTendy(builder.roster(), idOf(builder))?.result?.outcome,
      g.world.http.sent(),
    ]).toEqual([{ [STOPPED]: "The kettle has no speaker." }, STOPPED, []]);
  });

  test("garden.leaveResult from a Builder is refused in words naming both calls; the Gardener leaves one as before", async () => {
    const g = planted(ALL);
    const builder = g.wear("builder");
    const left = await builder.leaveResult("done", "the link");
    expect([
      kindOf(left),
      why(left),
      kindOf(await g.tendOf(g.home).leaveResult("done", "planned")),
    ]).toEqual([
      "denied",
      "the result your work owes is left with build.handIn or build.stop, in that call, and no other way",
      "done",
    ]);
  });
});

describe("build.assign gives a Builder its work under a key", () => {
  test("a ticket ID stays the assignment key while its Builder goes by the goal", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const assign = (key: string) =>
      assigned(
        g,
        lead,
        key,
        {
          kind: "brief",
          brief: key + " — Teach the kettle to sing\n\nLeave the switch alone.",
        },
        DRAFT,
      );
    const first = doneOf(await assign("GAR-12")).started as TendyId;
    const again = doneOf(await assign("GAR-12")).started;
    const other = doneOf(await assign("GAR-13")).started as TendyId;
    expect(again).toBe(first);
    expect(getTendy(lead.roster(), first)?.name).toBe(
      "Teach the kettle to sing",
    );
    expect(getTendy(lead.roster(), other)?.name).toContain(
      "Teach the kettle to sing",
    );
    expect(other).not.toBe(first);
  });

  test("long ticket goals fit a Tendy name and collisions keep the goal, even when the keys share a prefix", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const goal = "🌱".repeat(NAME_AT_MOST + 1);
    const answers = await Promise.all(
      [1, 2, 3].map((n) =>
        assigned(
          g,
          lead,
          "SHELF-12345678901234567890" + n,
          { kind: "brief", brief: goal },
          DRAFT,
        ),
      ),
    );
    const names = answers.map(
      (answer) =>
        getTendy(lead.roster(), doneOf(answer).started as TendyId)!.name,
    );
    const full = "🌱".repeat(NAME_AT_MOST);
    const shorter = "🌱".repeat(NAME_AT_MOST - " 2".length);
    expect(names).toEqual([full, shorter + " 2", shorter + " 3"]);
  });

  test("a brief from a seam's code starts one Builder in the named role under the caller, telling nobody; the same key twice, and twice at once, start one", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const both = await Promise.all([
      assigned(g, lead, "kettle", BRIEF, DRAFT),
      assigned(g, lead, "kettle", BRIEF, DRAFT),
    ]);
    const later = await assigned(g, lead, "kettle", BRIEF, DRAFT);
    const started = doneOf(both[0]!).started as TendyId;
    const entry = getTendy(lead.roster(), started);
    expect([
      doneOf(both[1]!).started,
      doneOf(later).started,
      entry?.parent,
      entry?.role,
      entry?.owing,
      lead.roster().entries.filter((one) => one.role === "builder").length,
    ]).toEqual([started, started, idOf(lead), "builder", "open", 1]);
  });

  test("work whose first start was refused is what is assigned next: that brief, and that receiver", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const blank = await assigned(
      g,
      lead,
      "kettle",
      { kind: "brief", brief: " " },
      { kind: "draft" },
    );
    const then: Then = { kind: "tool", tool: "seam.receive" };
    const first = await assigned(g, lead, "kettle", BRIEF, then);
    const again = await assigned(g, lead, "kettle", BRIEF, then);
    expect([blank.kind, again]).toEqual(["refused", first]);
    const builder = builderOf(g, first);
    await builder.call("build.stop", { why: "The spout is welded shut." });
    expect(received).toEqual([
      {
        input: {
          key: "kettle",
          round: 1,
          result: {
            kind: "stopped",
            round: 1,
            why: "The spout is welded shut.",
          },
        },
        by: idOf(builder),
      },
    ]);
  });

  test("the same work assigned for two receivers, at once or after, starts one Builder, and only the one whose receiver holds hears that it started", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const tool: Then = { kind: "tool", tool: "seam.receive" };
    const both = await Promise.all([
      assigned(g, lead, "kettle", BRIEF, tool),
      assigned(g, lead, "kettle", BRIEF, DRAFT),
    ]);
    const later = [
      await assigned(g, lead, "kettle", BRIEF, tool),
      await assigned(g, lead, "kettle", BRIEF, DRAFT),
    ];
    expect(both.map((one) => one.kind).sort()).toEqual(["done", "refused"]);
    expect(later).toEqual(both);
    expect(both.map(why)).toContain(otherReceiverWords("kettle"));
    expect(
      lead.roster().entries.filter((one) => one.role === "builder").length,
    ).toBe(1);
  });

  test("from a Tendy's own turn it is refused, as no role picks it, and no Builder starts", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const own = await lead.call("build.assign", {
      key: "kettle",
      role: "builder",
      work: BRIEF,
      then: { kind: "draft" },
    });
    expect([
      kindOf(own),
      why(own),
      lead.roster().entries.filter((one) => one.role === "builder").length,
    ]).toEqual(["denied", "lead does not pick build.assign", 0]);
  });

  test("a role that does not pick both build.handIn and build.stop is refused in words", async () => {
    const g = planted(ALL);
    const answered = await g.wear("lead").call("seam.go", {
      key: "kettle",
      role: "lead",
      work: BRIEF,
      then: { kind: "draft" },
    });
    expect([kindOf(answered), why(answered)]).toEqual([
      "invalid",
      "lead is no role that hands in with build.handIn and stops with build.stop: name a role that picks both",
    ]);
  });

  test("findings to a live Builder mail it once, open its next round and start nothing; then receives the next hand-in with that round", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const builder = builderOf(
      g,
      await assigned(g, lead, "kettle", BRIEF, {
        kind: "tool",
        tool: "seam.receive",
      }),
    );
    const { branch, head } = await working(g, builder);
    await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    const findings = await assigned(
      g,
      lead,
      "kettle",
      {
        kind: "findings",
        findings: [{ path: "kettle.ts", line: 3, body: "The pitch is off." }],
        round: 1,
        head: REVIEWED,
      },
      { kind: "tool", tool: "seam.receive" },
    );
    const mails = g.record().mails.filter((one) => one.to === idOf(builder));
    const owing = getTendy(lead.roster(), idOf(builder))?.owing;
    const next = g.commitIn(idOf(builder));
    await builder.call("build.handIn", {
      branch,
      head: next,
      why: "Silent.",
      summary: "Sing in tune.",
    });
    expect([
      doneOf(findings),
      mails.length,
      mails[0]?.body.includes("kettle.ts:3: The pitch is off."),
      owing,
      lead.roster().entries.filter((one) => one.role === "builder").length,
      received.map((one) => (one.input as { readonly round: number }).round),
    ]).toEqual([
      { assigned: { builder: idOf(builder), round: 2 } },
      1,
      true,
      "open",
      1,
      [1, 2],
    ]);
  });

  test("a Builder started whose key could not be kept is refused as unreachable; assigned again, the same Builder answers and keeps the result it handed in meanwhile, and findings reach it", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    g.breakOnce({ keep: "build" }, 1);
    const first = await assigned(g, lead, "kettle", BRIEF, {
      kind: "tool",
      tool: "seam.receive",
    });
    const builder = lead
      .roster()
      .entries.find((one) => one.role === "builder")!.id;
    const { branch, head } = await working(g, g.tendOf(builder));
    scriptHandIn(g, branch, head, 7);
    doneOf(
      await g.tendOf(builder).call("build.handIn", {
        branch,
        head,
        why: "Silent.",
        summary: "Sing.",
      }),
    );
    const again = await assigned(g, lead, "kettle", BRIEF, {
      kind: "tool",
      tool: "seam.receive",
    });
    const findings = await assigned(
      g,
      lead,
      "kettle",
      {
        kind: "findings",
        findings: [{ path: "kettle.ts", line: 3, body: "The pitch is off." }],
        round: 1,
        head: REVIEWED,
      },
      { kind: "tool", tool: "seam.receive" },
    );
    expect([
      kindOf(first),
      why(first),
      doneOf(again).started,
      doneOf(await lead.call("build.handedIn", { of: builder })).result,
      kindOf(findings),
    ]).toEqual([
      "unreachable",
      UNKEPT_BUILDER,
      builder,
      {
        kind: "handedIn",
        round: 1,
        branch,
        head,
        why: "Silent.",
        summary: "Sing.",
      },
      "done",
    ]);
  });

  test("the same findings sent again before the Builder's next result open no second round and mail it nothing; after its next result, the same findings from the next round's review open the next", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const builder = builderOf(
      g,
      await assigned(g, lead, "kettle", BRIEF, {
        kind: "tool",
        tool: "seam.receive",
      }),
    );
    const { branch, head } = await working(g, builder);
    await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    const FINDINGS = {
      kind: "findings",
      findings: [{ path: "kettle.ts", line: 3, body: "The pitch is off." }],
      round: 1,
      head: REVIEWED,
    };
    const first = await assigned(g, lead, "kettle", FINDINGS, {
      kind: "tool",
      tool: "seam.receive",
    });
    const again = await assigned(g, lead, "kettle", FINDINGS, {
      kind: "tool",
      tool: "seam.receive",
    });
    const mailed = g
      .record()
      .mails.filter((one) => one.to === idOf(builder)).length;
    await builder.call("build.handIn", {
      branch,
      head: g.commitIn(idOf(builder)),
      why: "Silent.",
      summary: "Sing in tune.",
    });
    const next = await assigned(
      g,
      lead,
      "kettle",
      { ...FINDINGS, round: 2 },
      { kind: "tool", tool: "seam.receive" },
    );
    expect([
      doneOf(first),
      doneOf(again),
      mailed,
      doneOf(next),
      g.record().mails.filter((one) => one.to === idOf(builder)).length,
    ]).toEqual([
      { assigned: { builder: idOf(builder), round: 2 } },
      { assigned: { builder: idOf(builder), round: 2 } },
      1,
      { assigned: { builder: idOf(builder), round: 3 } },
      2,
    ]);
  });

  test("findings for a key whose Builder has ended are refused in words", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const builder = builderOf(
      g,
      await assigned(g, lead, "kettle", BRIEF, DRAFT),
    );
    await g.leave(idOf(builder), { kind: "person" });
    const answered = await assigned(
      g,
      lead,
      "kettle",
      {
        kind: "findings",
        findings: [{ path: "kettle.ts", line: 3, body: "Off." }],
        round: 1,
        head: REVIEWED,
      },
      DRAFT,
    );
    expect([kindOf(answered), why(answered)]).toEqual([
      "gone",
      endedWords("kettle"),
    ]);
  });
});

describe("a named then receives the result inside the Builder's call", () => {
  test("then receives { key, round, result } as the Builder, no pull request opens, and the Builder's call answers with then's words", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const builder = builderOf(
      g,
      await assigned(g, lead, "kettle", BRIEF, {
        kind: "tool",
        tool: "seam.receive",
      }),
    );
    const { branch, head } = await working(g, builder);
    const handed = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    expect([doneOf(handed), received, g.world.http.sent()]).toEqual([
      { received: 1 },
      [
        {
          input: {
            key: "kettle",
            round: 1,
            result: {
              kind: "handedIn",
              round: 1,
              branch,
              head,
              why: "Silent.",
              summary: "Sing.",
            },
          },
          by: idOf(builder),
        },
      ],
      [],
    ]);
  });

  test("a refusal from then reaches the Builder and keeps nothing, and the next hand-in is received", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const builder = builderOf(
      g,
      await assigned(g, lead, "kettle", BRIEF, {
        kind: "tool",
        tool: "seam.receive",
      }),
    );
    const { branch, head } = await working(g, builder);
    refusing.now = true;
    const refusedNow = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    const keptMeanwhile = doneOf(
      await lead.call("build.handedIn", { of: idOf(builder) }),
    ).result;
    refusing.now = false;
    const again = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    expect([
      why(refusedNow),
      keptMeanwhile,
      kindOf(again),
      getTendy(lead.roster(), idOf(builder))?.result?.outcome,
    ]).toEqual(["the seam is not ready", null, "done", HANDED_IN]);
  });
});

describe("a receiver's receipt is kept before the Builder's round is released", () => {
  const owingOf = (g: Garden, builder: Tend) =>
    getTendy(g.roster.roster(), idOf(builder))?.owing;

  test("a release that fails after a named then received the hand-in keeps the receipt across a restart: the Builder still owes, build.handedIn reads it, and the same hand-in then leaves it without a second receipt", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const builder = builderOf(
      g,
      await assigned(g, lead, "kettle", BRIEF, {
        kind: "tool",
        tool: "seam.receive",
      }),
    );
    const { branch, head } = await working(g, builder);
    g.breakOnce("leaveResult", 0);
    const first = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    const meanwhile = [
      kindOf(first),
      doneOf(await lead.call("build.handedIn", { of: idOf(builder) })).result,
      owingOf(g, builder),
      getTendy(g.roster.roster(), idOf(builder))?.result ?? null,
    ];
    g.restart();
    const again = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    expect([
      meanwhile,
      doneOf(again),
      received.length,
      getTendy(g.roster.roster(), idOf(builder))?.result?.outcome,
      owingOf(g, builder),
    ]).toEqual([
      [
        "unreachable",
        {
          kind: "handedIn",
          round: 1,
          branch,
          head,
          why: "Silent.",
          summary: "Sing.",
        },
        "open",
        null,
      ],
      { received: 1 },
      1,
      HANDED_IN,
      "nothing",
    ]);
  });

  test("a receipt that cannot be kept leaves the round with the Builder: nothing is released, and the same hand-in again opens no second pull request and is left", async () => {
    const g = planted(ALL);
    const builder = g.wear("builder");
    const { branch, head } = await working(g, builder);
    scriptHandIn(g, branch, head, 7);
    g.breakOnce({ keep: "build" }, 1);
    const first = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    const meanwhile = [
      kindOf(first),
      owingOf(g, builder),
      getTendy(g.roster.roster(), idOf(builder))?.result ?? null,
    ];
    g.restart();
    answer(
      g.world.http,
      ok({
        data: {
          repository: {
            defaultBranchRef: { name: "main" },
            branch: { target: { oid: head } },
            pullRequests: {
              nodes: [
                {
                  number: 7,
                  url: "https://github.com/o/r/pull/7",
                  isCrossRepository: false,
                },
              ],
            },
          },
        },
      }),
    );
    const again = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    expect([
      meanwhile,
      doneOf(again),
      posts(g).length,
      doneOf(await g.wear("lead").call("build.handedIn", { of: idOf(builder) }))
        .pull,
      owingOf(g, builder),
    ]).toEqual([
      ["unreachable", "open", null],
      {
        number: 7,
        url: "https://github.com/o/r/pull/7",
        opened: false,
        owes: [],
      },
      1,
      "https://github.com/o/r/pull/7",
      "nothing",
    ]);
  });

  test("a receipt kept just before the daemon stopped, with its call's claim still written, is left by the Builder handing in again after a restart, not refused as still being received for five minutes", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const builder = builderOf(
      g,
      await assigned(g, lead, "kettle", BRIEF, {
        kind: "tool",
        tool: "seam.receive",
      }),
    );
    const { branch, head } = await working(g, builder);
    g.breakOnce("leaveResult", 0);
    g.breakOnce({ keep: "build" }, 2);
    const first = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    g.restart();
    await g.advance(30_000);
    await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    const again = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    expect([
      kindOf(first),
      doneOf(again),
      received.length,
      owingOf(g, builder),
    ]).toEqual(["unreachable", { received: 1 }, 1, "nothing"]);
  });

  test("a store write that fails once the round is released never turns later hand-ins into replays: findings by letter and the same head again reach the receiver as round 2", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const builder = builderOf(
      g,
      await assigned(g, lead, "kettle", BRIEF, {
        kind: "tool",
        tool: "seam.receive",
      }),
    );
    const { branch, head } = await working(g, builder);
    g.breakOnce({ keep: "build" }, 2);
    const first = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    await lead.call("seam.give", {
      to: idOf(builder),
      words: "Check the whistle once more.",
    });
    await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    const again = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    expect([
      doneOf(first),
      kindOf(again),
      received.map((one) => (one.input as { readonly round: number }).round),
      owingOf(g, builder),
    ]).toEqual([{ received: 1 }, "done", [1, 2], "nothing"]);
  });

  const rounds = (): readonly Json[] =>
    received.map((one) => (one.input as { readonly round: number }).round);

  const secondRound = async (
    g: Garden,
    lead: Tend,
    builder: Tend,
  ): Promise<string> => {
    doneOf(
      await assigned(
        g,
        lead,
        "kettle",
        {
          kind: "findings",
          findings: [{ path: "kettle.ts", line: 3, body: "The pitch is off." }],
          round: 1,
          head: REVIEWED,
        },
        { kind: "tool", tool: "seam.receive" },
      ),
    );
    return g.commitIn(idOf(builder));
  };

  test("a later round whose release fails is left across a restart by the same hand-in, which reaches the receiver once as that round and starts no Builder", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const builder = builderOf(
      g,
      await assigned(g, lead, "kettle", BRIEF, {
        kind: "tool",
        tool: "seam.receive",
      }),
    );
    const { branch, head } = await working(g, builder);
    doneOf(
      await builder.call("build.handIn", {
        branch,
        head,
        why: "Silent.",
        summary: "Sing.",
      }),
    );
    const next = await secondRound(g, lead, builder);
    g.breakOnce("leaveResult", 0);
    const unreleased = await builder.call("build.handIn", {
      branch,
      head: next,
      why: "Silent.",
      summary: "Sing in tune.",
    });
    const meanwhile = [
      kindOf(unreleased),
      doneOf(await lead.call("build.handedIn", { of: idOf(builder) })).result,
      owingOf(g, builder),
    ];
    g.restart();
    const again = await builder.call("build.handIn", {
      branch,
      head: next,
      why: "Silent.",
      summary: "Sing in tune.",
    });
    expect([
      meanwhile,
      doneOf(again),
      rounds(),
      owingOf(g, builder),
      g.record().starts.length,
    ]).toEqual([
      [
        "unreachable",
        {
          kind: "handedIn",
          round: 2,
          branch,
          head: next,
          why: "Silent.",
          summary: "Sing in tune.",
        },
        "open",
      ],
      { received: 2 },
      [1, 2],
      "nothing",
      1,
    ]);
  });

  test("a later round whose receipt cannot be kept stays owed across a restart, and the same hand-in reaches the receiver again with the same key, round and result", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const builder = builderOf(
      g,
      await assigned(g, lead, "kettle", BRIEF, {
        kind: "tool",
        tool: "seam.receive",
      }),
    );
    const { branch, head } = await working(g, builder);
    doneOf(
      await builder.call("build.handIn", {
        branch,
        head,
        why: "Silent.",
        summary: "Sing.",
      }),
    );
    const next = await secondRound(g, lead, builder);
    g.breakOnce({ keep: "build" }, 1);
    const lost = await builder.call("build.handIn", {
      branch,
      head: next,
      why: "Silent.",
      summary: "Sing in tune.",
    });
    const meanwhile = [
      kindOf(lost),
      doneOf(await lead.call("build.handedIn", { of: idOf(builder) })).result,
      owingOf(g, builder),
    ];
    g.restart();
    const again = await builder.call("build.handIn", {
      branch,
      head: next,
      why: "Silent.",
      summary: "Sing in tune.",
    });
    const deliveries = received.slice(1).map((one) => one.input);
    expect([
      meanwhile,
      doneOf(again),
      deliveries,
      doneOf(await lead.call("build.handedIn", { of: idOf(builder) })).result,
      owingOf(g, builder),
      g.record().starts.length,
    ]).toEqual([
      [
        "unreachable",
        {
          kind: "handedIn",
          round: 1,
          branch,
          head,
          why: "Silent.",
          summary: "Sing.",
        },
        "open",
      ],
      { received: 2 },
      [0, 1].map(() => ({
        key: "kettle",
        round: 2,
        result: {
          kind: "handedIn",
          round: 2,
          branch,
          head: next,
          why: "Silent.",
          summary: "Sing in tune.",
        },
      })),
      {
        kind: "handedIn",
        round: 2,
        branch,
        head: next,
        why: "Silent.",
        summary: "Sing in tune.",
      },
      "nothing",
      1,
    ]);
  });

  test("a named then whose answer build could not keep is called again with the same key, round and result when the Builder hands in again: delivery is at least once", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const builder = builderOf(
      g,
      await assigned(g, lead, "kettle", BRIEF, {
        kind: "tool",
        tool: "seam.receive",
      }),
    );
    const { branch, head } = await working(g, builder);
    g.breakOnce({ keep: "build" }, 1);
    const lost = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    g.restart();
    const again = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    const once = {
      key: "kettle",
      round: 1,
      result: {
        kind: "handedIn",
        round: 1,
        branch,
        head,
        why: "Silent.",
        summary: "Sing.",
      },
    };
    expect([
      why(lost),
      doneOf(again),
      received.map((one) => one.input),
      owingOf(g, builder),
    ]).toEqual([UNKEPT_RECEIPT, { received: 1 }, [once, once], "nothing"]);
  });

  test("a named then that answered just before the daemon stopped, its claim still written, is not called again while the claim holds, and once it lapses is called again with the same key, round and result", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const builder = builderOf(
      g,
      await assigned(g, lead, "kettle", BRIEF, {
        kind: "tool",
        tool: "seam.receive",
      }),
    );
    const { branch, head } = await working(g, builder);
    stalling.now = true;
    const reached = new Promise<void>((resolve) => {
      stalling.reached = resolve;
    });
    const interrupted = builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    await reached;
    stalling.now = false;
    g.restart();
    const held = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    await g.advance(TOOL_DEADLINE_MS);
    const cut = await interrupted;
    const stillHeld = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    await g.advance(5 * TOOL_DEADLINE_MS);
    const again = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    const once = {
      key: "kettle",
      round: 1,
      result: {
        kind: "handedIn",
        round: 1,
        branch,
        head,
        why: "Silent.",
        summary: "Sing.",
      },
    };
    expect([
      why(held),
      kindOf(cut),
      why(stillHeld),
      doneOf(again),
      received.map((one) => one.input),
      owingOf(g, builder),
    ]).toEqual([
      receivingWords(1),
      "unreachable",
      receivingWords(1),
      { received: 1 },
      [once, once],
      "nothing",
    ]);
  });

  test("a Builder that ends with its receipt lost or its round unreleased is not started again or revived after a restart: its findings are refused as ended, and build.handedIn reads what was kept", async () => {
    const ended = async (
      broken: Parameters<Garden["breakOnce"]>[0],
      at: number,
      kept: boolean,
    ) => {
      const g = planted(ALL);
      const lead = g.wear("lead");
      const builder = builderOf(
        g,
        await assigned(g, lead, "kettle", BRIEF, {
          kind: "tool",
          tool: "seam.receive",
        }),
      );
      const { branch, head } = await working(g, builder);
      g.breakOnce(broken, at);
      const first = await builder.call("build.handIn", {
        branch,
        head,
        why: "Silent.",
        summary: "Sing.",
      });
      await g.leave(idOf(builder), { kind: "person" });
      g.restart();
      const findings = await assigned(
        g,
        lead,
        "kettle",
        {
          kind: "findings",
          findings: [{ path: "kettle.ts", line: 3, body: "Off." }],
          round: 1,
          head: REVIEWED,
        },
        { kind: "tool", tool: "seam.receive" },
      );
      expect([
        kindOf(first),
        kindOf(findings),
        why(findings),
        doneOf(await lead.call("build.handedIn", { of: idOf(builder) })).result,
        getTendy(g.roster.roster(), idOf(builder)),
        g.record().starts.length,
        rounds(),
      ]).toEqual([
        "unreachable",
        "gone",
        endedWords("kettle"),
        kept
          ? {
              kind: "handedIn",
              round: 1,
              branch,
              head,
              why: "Silent.",
              summary: "Sing.",
            }
          : null,
        null,
        1,
        [1],
      ]);
    };
    await ended({ keep: "build" }, 1, false);
    await ended("leaveResult", 0, true);
  });

  test("findings by letter after a release that failed reach the receiver as round 2 when the same head is handed in again, as they do once the round is released", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const builder = builderOf(
      g,
      await assigned(g, lead, "kettle", BRIEF, {
        kind: "tool",
        tool: "seam.receive",
      }),
    );
    const { branch, head } = await working(g, builder);
    g.breakOnce("leaveResult", 0);
    const first = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    await lead.call("seam.give", {
      to: idOf(builder),
      words: "Check the whistle once more.",
    });
    const again = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    const replayed = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    expect([
      kindOf(first),
      doneOf(again),
      doneOf(replayed),
      received.map((one) => (one.input as { readonly round: number }).round),
      doneOf(await lead.call("build.handedIn", { of: idOf(builder) })).result,
      owingOf(g, builder),
    ]).toEqual([
      "unreachable",
      { received: 2 },
      { received: 2 },
      [1, 2],
      {
        kind: "handedIn",
        round: 2,
        branch,
        head,
        why: "Silent.",
        summary: "Sing.",
      },
      "nothing",
    ]);
  });

  test("a receipt kept by a version before receipts were marked released reads as released: the same hand-in answers what it answered and receives nothing again", async () => {
    const older = {
      ...build,
      tools: {
        ...build.tools,
        older: {
          says: "Keeps work as an older version did.",
          input: { key: "string" },
          onlyReads: false,
          calledBy: "anyone",
          call: async (tend: Tend, input: { readonly key: string }) => {
            const { release: _release, ...was } = (await tend.store.get(
              `work/${input.key}`,
            )) as { readonly [field: string]: Json };
            await tend.store.put(`work/${input.key}`, was as Json);
            return done("kept", Object.keys(was).includes("release"));
          },
        },
      },
    } as typeof build;
    const g = planted([github, pr, older, SEAM], ["build.older"]);
    const lead = g.wear("lead");
    const builder = builderOf(
      g,
      await assigned(g, lead, "kettle", BRIEF, {
        kind: "tool",
        tool: "seam.receive",
      }),
    );
    const { branch, head } = await working(g, builder);
    doneOf(
      await builder.call("build.handIn", {
        branch,
        head,
        why: "Silent.",
        summary: "Sing.",
      }),
    );
    const rewritten = doneOf(await lead.call("build.older", { key: "kettle" }));
    const again = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    expect([rewritten, doneOf(again), received.length]).toEqual([
      { kept: false },
      { received: 1 },
      1,
    ]);
  });

  test("a hand-in kept by a version before it asked why still reads, with an empty why", async () => {
    const older = {
      ...build,
      tools: {
        ...build.tools,
        older: {
          says: "Keeps a hand-in as an older version did.",
          input: { key: "string", builder: "string" },
          onlyReads: false,
          calledBy: "anyone",
          call: async (
            tend: Tend,
            input: { readonly key: string; readonly builder: string },
          ) => {
            const withoutWhy = (raw: Json): Json => {
              const { why: _why, ...was } = raw as {
                readonly [field: string]: Json;
              };
              return was;
            };
            for (const key of [
              `work/${input.key}`,
              `builder/${input.builder}`,
            ]) {
              const was = (await tend.store.get(key)) as {
                readonly [field: string]: Json;
              };
              await tend.store.put(key, {
                ...was,
                result: withoutWhy(was["result"]!),
              });
            }
            return done("kept", true);
          },
        },
      },
    } as typeof build;
    const g = planted([github, pr, older, SEAM], ["build.older"]);
    const lead = g.wear("lead");
    const builder = builderOf(
      g,
      await assigned(g, lead, "kettle", BRIEF, {
        kind: "tool",
        tool: "seam.receive",
      }),
    );
    const { branch, head } = await working(g, builder);
    doneOf(
      await builder.call("build.handIn", {
        branch,
        head,
        why: "Silent.",
        summary: "Sing.",
      }),
    );
    doneOf(
      await lead.call("build.older", { key: "kettle", builder: idOf(builder) }),
    );
    expect(
      doneOf(await lead.call("build.handedIn", { of: idOf(builder) })).result,
    ).toEqual({
      kind: "handedIn",
      round: 1,
      branch,
      head,
      why: "",
      summary: "Sing.",
    });
  });

  test("a then kept by a version that wrote it as a tool name or null reads as that tool or the draft: the next round goes where it went", async () => {
    const older = {
      ...build,
      tools: {
        ...build.tools,
        older: {
          says: "Keeps then as an older version did.",
          input: { key: "string" },
          onlyReads: false,
          calledBy: "anyone",
          call: async (tend: Tend, input: { readonly key: string }) => {
            const was = (await tend.store.get(`work/${input.key}`)) as {
              readonly [field: string]: Json;
            };
            const then = was["then"] as {
              readonly kind: string;
              readonly tool: string;
            };
            await tend.store.put(`work/${input.key}`, {
              ...was,
              then: then.kind === "tool" ? then.tool : null,
            });
            return done("kept", then.kind);
          },
        },
      },
    } as typeof build;
    const g = planted([github, pr, older, SEAM], ["build.older"]);
    const lead = g.wear("lead");
    const builder = builderOf(
      g,
      await assigned(g, lead, "kettle", BRIEF, {
        kind: "tool",
        tool: "seam.receive",
      }),
    );
    const { branch, head } = await working(g, builder);
    const rewritten = doneOf(await lead.call("build.older", { key: "kettle" }));
    doneOf(
      await builder.call("build.handIn", {
        branch,
        head,
        why: "Silent.",
        summary: "Sing.",
      }),
    );
    expect([rewritten, received.length, posts(g).length]).toEqual([
      { kept: "tool" },
      1,
      0,
    ]);
  });
});

describe("a Builder that answers more work after its hand-in hands in again as the next round", () => {
  test("findings that reach it by letter, not by build.assign: a hand-in with a new head is received as round 2 and left as its result", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const builder = builderOf(
      g,
      await assigned(g, lead, "kettle", BRIEF, {
        kind: "tool",
        tool: "seam.receive",
      }),
    );
    const { branch, head } = await working(g, builder);
    await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    const next = g.commitIn(idOf(builder));
    const again = await builder.call("build.handIn", {
      branch,
      head: next,
      why: "Silent.",
      summary: "Sing in tune.",
    });
    expect([
      kindOf(again),
      received.map((one) => (one.input as { readonly round: number }).round),
      getTendy(lead.roster(), idOf(builder))?.result?.words,
      doneOf(await lead.call("build.handedIn", { of: idOf(builder) })).result,
    ]).toEqual([
      "done",
      [1, 2],
      "Sing in tune.",
      {
        kind: "handedIn",
        round: 2,
        branch,
        head: next,
        why: "Silent.",
        summary: "Sing in tune.",
      },
    ]);
  });

  test("findings that leave nothing to change: the same head handed in again with what was checked is received as round 2, with no work reassigned", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const builder = builderOf(
      g,
      await assigned(g, lead, "kettle", BRIEF, {
        kind: "tool",
        tool: "seam.receive",
      }),
    );
    const { branch, head } = await working(g, builder);
    await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    const owing = getTendy(lead.roster(), idOf(builder))?.owing;
    const again = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.\n\nThe pitch finding does not hold: the test plays an A.",
    });
    expect([
      owing,
      kindOf(again),
      received.map((one) => (one.input as { readonly round: number }).round),
    ]).toEqual(["nothing", "done", [1, 2]]);
  });

  test("findings assigned by then while it receives a hand-in keep their round: the next hand-in of the same head is received as that round", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const builder = builderOf(
      g,
      await assigned(g, lead, "kettle", BRIEF, {
        kind: "tool",
        tool: "seam.receive",
      }),
    );
    const { branch, head } = await working(g, builder);
    findingFirst.now = true;
    const first = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    const again = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    expect([
      kindOf(first),
      kindOf(again),
      received.map((one) => (one.input as { readonly round: number }).round),
      doneOf(await lead.call("build.handedIn", { of: idOf(builder) })).result,
    ]).toEqual([
      "done",
      "done",
      [1, 2],
      {
        kind: "handedIn",
        round: 2,
        branch,
        head,
        why: "Silent.",
        summary: "Sing.",
      },
    ]);
  });

  test("work assigned through another toolkit reopens its round: the same head handed in again is received as round 2", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const builder = builderOf(
      g,
      await assigned(g, lead, "kettle", BRIEF, {
        kind: "tool",
        tool: "seam.receive",
      }),
    );
    const { branch, head } = await working(g, builder);
    await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    await lead.call("seam.give", {
      to: idOf(builder),
      words: "Check the whistle once more.",
    });
    const owing = getTendy(lead.roster(), idOf(builder))?.owing;
    const again = await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    expect([
      owing,
      kindOf(again),
      received.map((one) => (one.input as { readonly round: number }).round),
      getTendy(lead.roster(), idOf(builder))?.owing,
    ]).toEqual(["open", "done", [1, 2], "nothing"]);
  });
});

describe("build.handIn's words", () => {
  test("they say a finding answered in the summary is one example of a kind of mistake, in the review toolkit's own sentence", () => {
    expect(build.tools.handIn.says).toContain(FIX_THE_KIND);
  });
});

describe("build.handedIn reads a Builder's last result, typed", () => {
  test("it answers null before the first, then the typed result with its round, also after the Builder ends", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const builder = builderOf(
      g,
      await assigned(g, lead, "kettle", BRIEF, {
        kind: "tool",
        tool: "seam.receive",
      }),
    );
    const before = doneOf(
      await lead.call("build.handedIn", { of: idOf(builder) }),
    ).result;
    await builder.call("build.stop", { why: "No speaker." });
    await g.leave(idOf(builder), { kind: "person" });
    expect([
      before,
      doneOf(await lead.call("build.handedIn", { of: idOf(builder) })).result,
    ]).toEqual([null, { kind: "stopped", round: 1, why: "No speaker." }]);
  });

  test("a key given to a new Builder after its first ended still answers the first Builder's last result by its id", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const first = builderOf(
      g,
      await assigned(g, lead, "kettle", BRIEF, {
        kind: "tool",
        tool: "seam.receive",
      }),
    );
    await first.call("build.stop", { why: "No speaker." });
    await g.leave(idOf(first), { kind: "person" });
    const second = builderOf(
      g,
      await assigned(
        g,
        lead,
        "kettle",
        { kind: "brief", brief: "Teach the kettle to whistle." },
        { kind: "tool", tool: "seam.receive" },
      ),
    );
    const read = async (of: Tend): Promise<Json> =>
      doneOf(await lead.call("build.handedIn", { of: idOf(of) })).result!;
    expect([
      idOf(second) !== idOf(first),
      await read(first),
      await read(second),
    ]).toEqual([true, { kind: "stopped", round: 1, why: "No speaker." }, null]);
  });

  test("a default hand-in answers its own pull request's address beside the result; a named then, a garden without pull requests and a stop answer none", async () => {
    const pullOf = async (g: Garden, of: Tend): Promise<Json | undefined> =>
      doneOf(await g.wear("lead").call("build.handedIn", { of: idOf(of) }))
        .pull;
    const g = planted(ALL);
    const builder = g.wear("builder");
    const { branch, head } = await working(g, builder);
    scriptHandIn(g, branch, head, 7);
    await builder.call("build.handIn", {
      branch,
      head,
      why: "Silent.",
      summary: "Sing.",
    });
    const custom = builderOf(
      g,
      await assigned(g, g.wear("lead"), "kettle", BRIEF, {
        kind: "tool",
        tool: "seam.receive",
      }),
    );
    const worked = await working(g, custom);
    await custom.call("build.handIn", {
      branch: worked.branch,
      head: worked.head,
      why: "Silent.",
      summary: "Sing.",
    });
    const stopper = g.wear("builder");
    await stopper.call("build.stop", { why: "No speaker." });
    const bare = planted([build, SEAM]);
    const plain = bare.wear("builder");
    const kept = await working(bare, plain);
    await plain.call("build.handIn", {
      branch: kept.branch,
      head: kept.head,
      why: "Silent.",
      summary: "Sing.",
    });
    expect([
      await pullOf(g, builder),
      await pullOf(g, custom),
      await pullOf(g, stopper),
      await pullOf(bare, plain),
    ]).toEqual(["https://github.com/o/r/pull/7", null, null, null]);
  });

  test("switching the next round to the default receiver does not expose the previous custom URL", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const builder = builderOf(
      g,
      await assigned(g, lead, "kettle", BRIEF, {
        kind: "tool",
        tool: "seam.external",
      }),
    );
    const { branch, head } = await working(g, builder);
    expect(
      doneOf(
        await builder.call("build.handIn", {
          branch,
          head,
          why: "Silent.",
          summary: "Sing.",
        }),
      ).url,
    ).toBe("https://example.test/notes");
    doneOf(
      await assigned(
        g,
        lead,
        "kettle",
        {
          kind: "findings",
          findings: [{ path: "kettle.ts", line: 3, body: "Tune it." }],
          round: 1,
          head: REVIEWED,
        },
        DRAFT,
      ),
    );
    expect(
      doneOf(await lead.call("build.handedIn", { of: idOf(builder) })).pull,
    ).toBeNull();
  });

  test("a Builder whose key went to a new Builder does not answer the new one's pull request", async () => {
    const g = planted(ALL);
    const lead = g.wear("lead");
    const first = builderOf(g, await assigned(g, lead, "kettle", BRIEF, DRAFT));
    const one = await working(g, first);
    scriptHandIn(g, one.branch, one.head, 7);
    await first.call("build.handIn", {
      branch: one.branch,
      head: one.head,
      why: "Silent.",
      summary: "Sing.",
    });
    await g.leave(idOf(first), { kind: "person" });
    const second = builderOf(
      g,
      await assigned(
        g,
        lead,
        "kettle",
        { kind: "brief", brief: "Teach the kettle to whistle." },
        DRAFT,
      ),
    );
    const two = await working(g, second);
    scriptHandIn(g, two.branch, two.head, 8);
    await second.call("build.handIn", {
      branch: two.branch,
      head: two.head,
      why: "Silent.",
      summary: "Whistle.",
    });
    const pullOf = async (of: Tend): Promise<Json | undefined> =>
      doneOf(await lead.call("build.handedIn", { of: idOf(of) })).pull;
    expect([await pullOf(first), await pullOf(second)]).toEqual([
      null,
      "https://github.com/o/r/pull/8",
    ]);
  });
});
