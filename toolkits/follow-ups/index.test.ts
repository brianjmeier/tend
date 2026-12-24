import { describe, expect, test } from "bun:test";

import {
  actsFor,
  defineRole,
  type Answer,
  type Json,
  type Tend,
  type TendyId,
} from "tend";
import { garden, type Garden } from "tend/testing";

import { questionsOf, startedBy } from "../../packages/protocol/src/index";
import readerRole from "../../roles/reader/index";
import build from "../build/index";
import gardenToolkit from "../garden/index";
import github from "../github/index";
import {
  answer,
  detailOf,
  GRAPHQL,
  head,
  ok,
  pull,
  signedIn,
  startOf,
  TEND,
  type Pull,
} from "../github/fixtures";
import messages from "../messages/index";
import pr from "../pr/index";
import { answeredTwice } from "../reading/fixtures";
import reading, { KEPT_NOTHING } from "../reading/index";
import branch from "../branch/index";
import tendyToolkit from "../tendy/index";
import tickets from "../tickets/index";
import { LINEAR, TOKEN } from "../tickets/linear";
import { issueIdOf } from "../tickets/index";
import followUps, { OVER_CAP } from "./index";
import { NO_WORDS, NOT_ITS_READER, TOO_MANY, WRITING } from "./reading";
import {
  ANOTHER_MOVE,
  LATER,
  LOGIN_UNKNOWN,
  LOOK_MS,
  NO_TICKET,
  NO_TICKET_KNOWN,
  RAN_OUT,
  START_NOW,
  waitsForAFixer,
} from "./look";

const role = (id: string, tools: readonly string[], board: string) =>
  defineRole({
    id,
    tools,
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

const LINK = "https://github.com/o/r/pull/1";

const COMMENTS = "https://api.github.com/repos/o/r/issues/1/comments";

const SHOWN_EVERY_MS = 60_000;

const TWO_ASKS =
  "Please file a ticket to retire the old flags before merging, and a second one to document the new ones.";

const ana = { __typename: "User", login: "ana" };

const factsOf = (changes: Pull): Json => ({
  ...pull(1, 1),
  author: { __typename: "User", login: TEND },
  headRefName: "robin/gar-12-kettle",
  reviews: startOf([
    {
      id: "R1",
      author: ana,
      authorAssociation: "MEMBER",
      state: "APPROVED",
      body: TWO_ASKS,
      commit: { oid: head(1, 1) },
    },
  ]),
  comments: { nodes: [] },
  reviewThreads: { nodes: [] },
  ...changes,
});

const TWO_TICKETS = [
  {
    title: "Retire the old flags",
    description: "The approval asks for the old flags to be retired.",
  },
  {
    title: "Document the new flags",
    description: "The approval asks for the new flags to be documented.",
  },
];

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("worn by a Tendy");
  return tend.caller.who.tendy;
};

const doneOf = (answered: Answer): { readonly [field: string]: Json } => {
  if (answered.kind !== "done")
    throw new Error(`the call was not done: ${JSON.stringify(answered)}`);
  return answered.done as { readonly [field: string]: Json };
};

type Asked = { readonly name: string; readonly variables: Json };

type Waiting = {
  readonly items: readonly {
    readonly item: string;
    readonly words: string;
    readonly asks: string;
  }[];
  readonly more: number;
};

type Row = {
  readonly title: string;
  readonly word: Json;
  readonly group: string;
};

const ORG = "org-garden";

const planted = async (facts: Json, served = 300) => {
  const g: Garden = garden({
    toolkits: [
      followUps,
      pr,
      github,
      tickets,
      branch,
      gardenToolkit,
      tendyToolkit,
      messages,
      build,
      reading,
    ],
    roles: [
      role("lead", [], "follow-ups.queue"),
      role(
        "fixer",
        ["pr.take", "pr.leave", "pr.tended", "pr.owes"],
        "board.garden",
      ),
      readerRole,
      role("builder", ["build.handIn"], "board.garden"),
    ],
  });
  signedIn(g.world.processes, "t0ken");
  g.choose(TOKEN, "lin_api_made_up_for_tests");
  const queued = { n: 0 };
  const serve = (
    shown: Json,
    n: number,
    viewer: Json = { login: TEND },
  ): void => {
    for (const _ of Array.from({ length: n }))
      answer(g.world.http, detailOf(shown, viewer));
    queued.n += n;
  };
  serve(facts, served);
  const lead = g.wear("lead");
  expect(g.carry(idOf(lead), "fixer", "follow-ups").kind).toBe("done");
  let startedAt = 0;
  const startFixer = async (): Promise<TendyId> => {
    startedAt = g.clock.monotonic();
    return startedBy(
      await lead.start({
        role: "fixer",
        parent: actsFor(lead.caller),
        name: null,
        brief: "Fix what the kettle's pull request owes.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    )!;
  };
  const fixer = await startFixer();
  expect(
    (
      await g
        .tendOf(fixer)
        .call("pr.take", { owner: "o", repo: "r", number: 1 })
    ).kind,
  ).toBe("done");
  const look = async (): Promise<void> => {
    const elapsed = g.clock.monotonic() - startedAt;
    await g.advance(LOOK_MS - (elapsed % LOOK_MS));
    await g.acted();
  };
  const linear = (value: Json): void =>
    g.world.http.respond("POST", LINEAR, ok({ data: value }));
  const linearFails = (): void =>
    g.world.http.respond("POST", LINEAR, {
      kind: "response",
      status: 500,
      headers: [],
      body: new Uint8Array(),
    });
  const org = { asked: false };
  const organization = (): void => {
    if (!org.asked) linear({ viewer: { organization: { id: ORG } } });
    org.asked = true;
  };
  const knows = (...known: readonly boolean[]): void =>
    linear(
      Object.fromEntries(
        known.map((one, at) => [
          `t${at}`,
          one
            ? {
                identifier: `GAR-${at}`,
                state: { type: "started" },
                relations: { nodes: [] },
                comments: { nodes: [] },
              }
            : null,
        ]),
      ),
    );
  const filing = (): void => linear({ issue: { team: { id: "team-garden" } } });
  const files = (...made: readonly string[]): void => {
    knows(true);
    for (const [at, ticket] of made.entries()) {
      filing();
      organization();
      linear({
        issueCreate: {
          success: true,
          issue: { id: `issue-${at}`, identifier: ticket },
        },
      });
      linear({ issueRelationCreate: { success: true } });
    }
  };
  const drained = async (): Promise<void> => {
    for (const _ of Array.from({ length: queued.n })) {
      if (
        g.world.http.sent().filter((one) => one.url === GRAPHQL).length >=
        queued.n
      )
        return;
      await g
        .tendOf(fixer)
        .call("pr.owes", { owner: "o", repo: "r", number: 1 });
    }
  };
  const commented = (on = "GAR-12"): void => {
    linear({ issue: { comments: { nodes: [] } } });
    linear({
      commentCreate: {
        success: true,
        comment: { id: "note", issue: { id: "issue-on", identifier: on } },
      },
    });
  };
  const replied = (): void =>
    g.world.http.respond(
      "POST",
      COMMENTS,
      ok({ html_url: `${LINK}#issuecomment-1` }),
    );
  const asked = (): readonly Asked[] =>
    g.world.http
      .sent()
      .filter((one) => one.url === LINEAR)
      .map(
        (one) =>
          JSON.parse(new TextDecoder().decode(one.body)) as {
            readonly query: string;
            readonly variables: Json;
          },
      )
      .map((one) => ({
        name: /(?:query|mutation) (\w+)/.exec(one.query)?.[1] ?? one.query,
        variables: one.variables,
      }));
  const named = (name: string): readonly Asked[] =>
    asked().filter((one) => one.name === name);
  const replies = (): readonly string[] =>
    g.world.http
      .sent()
      .filter((one) => one.method === "POST" && one.url === COMMENTS)
      .map((one) =>
        String(
          (
            JSON.parse(new TextDecoder().decode(one.body)) as {
              readonly body: string;
            }
          ).body,
        ),
      );
  const readers = (): readonly TendyId[] =>
    g
      .record()
      .starts.filter((one) => one.role === "reader")
      .map((one) => one.tendy);
  const written = async (
    ...each: readonly (readonly Json[])[]
  ): Promise<{ readonly shown: Waiting; readonly kept: Answer }> => {
    const writer = g.tendOf(readers().at(-1)!);
    const shown = doneOf(
      await writer.call("reading.waiting", {}),
    ) as unknown as Waiting;
    return {
      shown,
      kept: await writer.call("reading.answer", {
        answers: each.map((tickets, at) => ({
          item: shown.items[at]?.item ?? null,
          answer: { tickets: [...tickets] },
        })),
      }),
    };
  };
  const board = (): readonly Json[] => {
    const read = g.reading(idOf(lead), "follow-ups.open", {});
    if (
      read?.kind !== "read" ||
      typeof read.value !== "object" ||
      read.value === null ||
      !("items" in read.value)
    )
      throw new Error(`the board read ${JSON.stringify(read)}`);
    return (read.value.items as readonly Row[]).map((one) => [
      one.group,
      one.title,
      one.word,
    ]);
  };
  const shownBoard = async (): Promise<readonly Json[]> => {
    await g.advance(SHOWN_EVERY_MS);
    return board();
  };
  const builders = () =>
    g
      .record()
      .starts.filter((one) => one.role === "builder")
      .map((one) => ({
        parent:
          g.roster.roster().entries.find((entry) => entry.id === one.tendy)
            ?.parent ?? null,
        brief: one.brief,
      }));
  const asks = () =>
    g
      .record()
      .asks.filter(
        (one) =>
          questionsOf(one)[0]?.options.some(
            (option) => option.label === START_NOW,
          ) === true,
      );
  const answered = async (ticket: string, label: string): Promise<Answer> => {
    const ask = [...asks()]
      .reverse()
      .find((one) => one.context.startsWith(`${ticket} `));
    if (ask === undefined) throw new Error(`no question about ${ticket}`);
    return g.answer(ask.id, label);
  };
  const ended = async (tendy: TendyId): Promise<void> => {
    expect((await lead.end(tendy, "done")).kind).toBe("done");
  };
  const filedTwo = async (): Promise<void> => {
    await look();
    await written(TWO_TICKETS);
    files("GAR-50", "GAR-51");
    replied();
    commented();
    await look();
  };
  const kept = async (): Promise<readonly string[]> =>
    (await g.keys("follow-ups")).filter((key) => key.startsWith("follow-ups "));
  const askers = (): readonly TendyId[] => asks().map((one) => one.from);
  return {
    g,
    lead,
    fixer,
    startFixer,
    look,
    serve,
    drained,
    linear,
    linearFails,
    organization,
    knows,
    filing,
    files,
    commented,
    replied,
    named,
    replies,
    readers,
    written,
    shownBoard,
    builders,
    asks,
    askers,
    answered,
    ended,
    filedTwo,
    kept,
  };
};

const MARKED = "<!-- tend follow-ups: GAR-50 GAR-51 -->";

const fromAna = "from what @ana wrote in the review that approved it";

const commentBy = (id: string, login: string, body: string): Json => ({
  id,
  author: { __typename: "User", login },
  authorAssociation: "MEMBER",
  body,
  createdAt: "2026-01-04T09:00:00Z",
});

const manyTickets = (count: number, from: string): readonly Json[] =>
  Array.from({ length: count }, (_, at) => ({
    title: `${from} ${at + 1}`,
    description: `Asked for in ${from}.`,
  }));

const ASKED_TWO = [
  ["Asked", "Retire the old flags", "GAR-50"],
  ["Asked", "Document the new flags", "GAR-51"],
];

const MERGED = {
  state: "MERGED",
  mergedAt: "2026-01-05T09:00:00Z",
  mergedBy: { login: "ana" },
};

const DAY_MS = 24 * 60 * 60_000;

const aDayAfterMerge = (g: Garden): void =>
  g.clock.stepWall(Date.parse(MERGED.mergedAt) + DAY_MS - g.clock.now());

const QUIET_MERGE = {
  ...MERGED,
  reviews: startOf([
    {
      id: "R1",
      author: ana,
      authorAssociation: "MEMBER",
      state: "APPROVED",
      body: "",
      commit: { oid: head(1, 1) },
    },
  ]),
};

const LATE =
  "<!-- review:follow-up head=abc1234 -->\nThe lock should be renamed before the next release.";

describe("follow-ups, carried by the Fixers of a garden", () => {
  test("the words a person wrote in an approval are a source: one look starts one Reader, which is shown them quoted from GitHub with the pull request's ticket and asked for tickets", async () => {
    const { look, written, shownBoard } = await planted(factsOf({}));
    await look();
    await look();
    const waiting = await shownBoard();
    const { shown } = await written([]);
    expect([waiting, shown]).toEqual([
      [["Waiting for words", `approval:R1 on ${LINK}`, null]],
      {
        items: [
          {
            item: `${LINK} approval:R1`,
            words: `Pull request: ${LINK}\nIts ticket: GAR-12\nWritten by @ana in the review that approved it.\n\n${TWO_ASKS}`,
            asks: WRITING,
          },
        ],
        more: 0,
      },
    ]);
  });

  test("a pull request someone else wrote, tended in the garden, gives no follow-ups: no Reader starts, nothing is filed and the board stays empty", async () => {
    const { look, readers, named, replies, shownBoard } = await planted(
      factsOf({ author: { __typename: "User", login: "robin" } }),
    );
    await look();
    await look();
    expect([
      readers(),
      named("TicketFile"),
      replies(),
      await shownBoard(),
    ]).toEqual([[], [], [], []]);
  });

  test("two tickets written from one approval are filed once each, under ids made from the workspace and key, in the team of the pull request's ticket, with one marked reply on the pull request and one note on its ticket", async () => {
    const {
      look,
      written,
      files,
      commented,
      replied,
      named,
      replies,
      shownBoard,
    } = await planted(factsOf({}));
    await look();
    expect(doneOf((await written(TWO_TICKETS)).kept)).toEqual({
      answered: [{ kind: "kept", item: `${LINK} approval:R1` }],
      waiting: 0,
    });
    files("GAR-50", "GAR-51");
    replied();
    commented();
    await look();
    await look();
    expect([
      named("TicketFile").map(
        (one) => (one.variables as { readonly input: Json }).input,
      ),
      named("TicketTeam").map((one) => one.variables),
      replies(),
      named("TicketComments").map((one) => one.variables),
      named("TicketComment").map((one) => one.variables),
      await shownBoard(),
    ]).toEqual([
      [
        {
          id: issueIdOf(ORG, "follow-up:o/r#1:approval:R1:0"),
          teamId: "team-garden",
          title: "[Follow-up from GAR-12] Retire the old flags",
          description: `The approval asks for the old flags to be retired.\n\nAsked for by @ana in the review that approved it on ${LINK}.\n\nFiled by Tend as a follow-up.`,
        },
        {
          id: issueIdOf(ORG, "follow-up:o/r#1:approval:R1:1"),
          teamId: "team-garden",
          title: "[Follow-up from GAR-12] Document the new flags",
          description: `The approval asks for the new flags to be documented.\n\nAsked for by @ana in the review that approved it on ${LINK}.\n\nFiled by Tend as a follow-up.`,
        },
      ],
      [{ id: "GAR-12" }, { id: "GAR-12" }],
      [
        expect.stringContaining(
          `Filed in Linear as follow-ups of GAR-12:\n- GAR-50: Retire the old flags, ${fromAna}\n- GAR-51: Document the new flags, ${fromAna}\n\n${MARKED}`,
        ),
      ],
      [{ id: "GAR-12" }],
      [
        {
          input: {
            issueId: "GAR-12",
            body: `Follow-ups of this ticket, for its closing note, from ${LINK}:\n- GAR-50: Retire the old flags, ${fromAna}\n- GAR-51: Document the new flags, ${fromAna}\n\nFollow-ups filed by Tend: GAR-50, GAR-51`,
          },
        },
      ],
      ASKED_TWO,
    ] as never);
  });

  test("a reply and a note Tend already posted, whose keeping was lost, are found by their marks and not posted again", async () => {
    const { look, written, files, linear, named, replies, asks } =
      await planted(
        factsOf({
          comments: {
            nodes: [
              commentBy(
                "C9",
                TEND,
                `🌱 Tendy here.\n\nFiled in Linear.\n\n${MARKED}`,
              ),
            ],
          },
        }),
      );
    await look();
    await written(TWO_TICKETS);
    files("GAR-50", "GAR-51");
    linear({
      issue: {
        comments: {
          nodes: [
            {
              body: "Follow-ups of this ticket.\n\nFollow-ups filed by Tend: GAR-50, GAR-51",
            },
          ],
        },
      },
    });
    await look();
    await look();
    expect([replies(), named("TicketComment"), asks().length]).toEqual([
      [],
      [],
      2,
    ]);
  });

  test("a mark left by someone else stops no reply, and while Tend's own GitHub login is unknown nothing is posted and the board says why", async () => {
    const strangers = factsOf({
      comments: {
        nodes: [commentBy("C9", "mallory", `Done already. ${MARKED}`)],
      },
    });
    const marked = await planted(strangers);
    await marked.filedTwo();
    const unknown = await planted(factsOf({}), 40);
    await unknown.look();
    await unknown.written(TWO_TICKETS);
    await unknown.drained();
    unknown.serve(factsOf({}), 300, null);
    unknown.files("GAR-50", "GAR-51");
    await unknown.look();
    expect([
      marked.replies().length,
      unknown.replies(),
      unknown.asks(),
      await unknown.shownBoard(),
    ]).toEqual([
      1,
      [],
      [],
      [
        ["Filed", "Retire the old flags", LOGIN_UNKNOWN],
        ["Filed", "Document the new flags", LOGIN_UNKNOWN],
      ],
    ]);
  });

  test("a source with nothing to file files nothing, replies nothing and asks nothing, its Reader stays idle in the garden, and it is not written again", async () => {
    const { g, look, written, named, replies, asks, readers, shownBoard } =
      await planted(factsOf({}));
    await look();
    await written([]);
    await look();
    await look();
    expect([
      named("TicketFile"),
      replies(),
      asks(),
      await shownBoard(),
      readers().length,
      g.roster.roster().entries.some((one) => one.id === readers()[0]),
    ]).toEqual([[], [], [], [], 1, true]);
  });

  test("tickets are kept only from the garden's Reader through reading.answer: more than 10, a blank title or the wrong shape are refused with the item still shown, and a Fixer calling follow-ups.written itself is denied", async () => {
    const { g, fixer, look, readers, shownBoard } = await planted(factsOf({}));
    await look();
    const reader = g.tendOf(readers()[0]!);
    const item = (
      doneOf(await reader.call("reading.waiting", {})) as unknown as Waiting
    ).items[0]!.item;
    const tried = [
      await reader.call("reading.answer", {
        answers: [
          { item, answer: { tickets: [...manyTickets(11, "the approval")] } },
        ],
      }),
      await reader.call("reading.answer", {
        answers: [
          {
            item,
            answer: { tickets: [{ title: " ", description: "Asked for." }] },
          },
        ],
      }),
      await reader.call("reading.answer", {
        answers: [{ item, answer: { verdict: "nothing" } }],
      }),
    ];
    const itself = await g.tendOf(fixer).call("follow-ups.written", {
      key: `follow-ups of ${g.roster.roster().entries.find((one) => one.id === fixer)?.parent}`,
      answers: [{ item, about: {}, answer: { tickets: [] } }],
    });
    const before = await shownBoard();
    const kept = await reader.call("reading.answer", {
      answers: [
        { item, answer: { tickets: [...manyTickets(10, "the approval")] } },
      ],
    });
    const why = (one: Answer): string => {
      if (one.kind === "refused")
        return `${one.refusal.kind.kind}: ${one.refusal.why}`;
      const first = (
        doneOf(one).answered as readonly {
          readonly kind: string;
          readonly why?: string;
        }[]
      )[0];
      return `${first?.kind}: ${first?.why}`;
    };
    expect([
      tried.slice(0, 2).map(why),
      why(tried[2]!).startsWith("refused: the answer is { tickets"),
      why(itself).endsWith(`: ${NOT_ITS_READER}`),
      before,
      doneOf(kept),
      (await shownBoard()).length,
    ]).toEqual([
      [`refused: ${TOO_MANY}`, `refused: ${NO_WORDS}`],
      true,
      true,
      [["Waiting for words", `approval:R1 on ${LINK}`, null]],
      { answered: [{ kind: "kept", item }], waiting: 0 },
      10,
    ] as never);
  });

  test("tickets follow-ups.written kept in a call that ended before reading saved it are answered again the same way: it answers kept, changing nothing, and they are filed once", async () => {
    const { g, look, readers, files, replied, commented, named } =
      await planted(factsOf({}));
    await look();
    const reader = g.tendOf(readers()[0]!);
    const item = (
      doneOf(await reader.call("reading.waiting", {})) as unknown as Waiting
    ).items[0]!.item;
    const { first, again, received } = await answeredTwice(
      g,
      followUps,
      "written",
      () =>
        reader.call("reading.answer", {
          answers: [{ item, answer: { tickets: [...TWO_TICKETS] } }],
        }),
    );
    files("GAR-50", "GAR-51");
    replied();
    commented();
    await look();
    const outcomes = [{ kind: "kept", item }];
    expect([
      first.kind === "refused" ? first.refusal.why : first.kind,
      received,
      doneOf(again),
      named("TicketFile").length,
    ]).toEqual([
      KEPT_NOTHING,
      [
        { outcomes, changed: true },
        { outcomes, changed: false },
      ],
      { answered: outcomes, waiting: 0 },
      2,
    ]);
  });

  test("a source that stops waiting while its Reader reads it is answered as gone and dropped: the Reader is told so, nothing waits for it, and nothing is kept", async () => {
    const { g, look, drained, serve, readers, named } = await planted(
      factsOf({}),
      40,
    );
    await look();
    const reader = g.tendOf(readers()[0]!);
    const item = (
      doneOf(await reader.call("reading.waiting", {})) as unknown as Waiting
    ).items[0]!.item;
    await drained();
    serve(factsOf({ reviews: startOf([]) }), 300);
    g.breakOnce({ keep: "reading" }, 0);
    await look();
    const gone = doneOf(
      await reader.call("reading.answer", {
        answers: [{ item, answer: { tickets: [...TWO_TICKETS] } }],
      }),
    );
    const next = doneOf(await reader.call("reading.waiting", {}));
    expect([gone, next.items, named("TicketFile")]).toEqual([
      {
        answered: [
          {
            kind: "gone",
            item,
            why: `${item} no longer waits for its tickets, so nothing was kept: read what waits with reading.waiting`,
          },
        ],
        waiting: 0,
      },
      [],
      [],
    ]);
  });

  test("a pull request that names no ticket files nothing and shows why on the board, and once it names one, the next look files under it", async () => {
    const unnamed = factsOf({
      headRefName: "robin/kettle",
      title: "Kettle",
      body: "",
    });
    const {
      look,
      serve,
      drained,
      written,
      files,
      replied,
      commented,
      named,
      replies,
      shownBoard,
    } = await planted(unnamed, 40);
    await look();
    const { shown } = await written(TWO_TICKETS);
    await look();
    const before = [
      String(shown.items[0]?.words).split("\n")[1],
      named("TicketFile"),
      named("TicketsClosed"),
      replies(),
      await shownBoard(),
    ];
    await drained();
    serve(
      factsOf({
        headRefName: "robin/kettle",
        title: "Kettle (GAR-13)",
        body: "",
      }),
      300,
    );
    files("GAR-50", "GAR-51");
    replied();
    commented("GAR-13");
    await look();
    expect(before).toEqual([
      "Its ticket: none named",
      [],
      [],
      [],
      [
        ["No ticket", "Retire the old flags", NO_TICKET],
        ["No ticket", "Document the new flags", NO_TICKET],
      ],
    ]);
    expect([
      named("TicketTeam").map((one) => one.variables),
      await shownBoard(),
    ]).toEqual([[{ id: "GAR-13" }, { id: "GAR-13" }], ASKED_TWO] as never);
  });

  test("a branch naming a ticket Linear does not know gives way to the title's ticket, and when Linear knows none of them nothing is filed and the board says so", async () => {
    const mixed = await planted(
      factsOf({ headRefName: "robin/gar-99-kettle", title: "Kettle (GAR-13)" }),
    );
    await mixed.look();
    await mixed.written(TWO_TICKETS.slice(0, 1));
    mixed.knows(false, true);
    mixed.filing();
    mixed.organization();
    mixed.linear({
      issueCreate: {
        success: true,
        issue: { id: "issue-0", identifier: "GAR-50" },
      },
    });
    mixed.linear({ issueRelationCreate: { success: true } });
    await mixed.look();
    const unknown = await planted(
      factsOf({ headRefName: "robin/gar-99-kettle" }),
    );
    await unknown.look();
    await unknown.written(TWO_TICKETS.slice(0, 1));
    unknown.knows(false);
    await unknown.look();
    unknown.knows(false);
    await unknown.look();
    expect([
      mixed.named("TicketsClosed").map((one) => one.variables),
      mixed.named("TicketTeam").map((one) => one.variables),
      unknown.named("TicketFile"),
      unknown.named("TicketsClosed").length,
      await unknown.shownBoard(),
    ]).toEqual([
      [{ t0: "GAR-99", t1: "GAR-13" }],
      [{ id: "GAR-13" }],
      [],
      2,
      [["No ticket", "Retire the old flags", NO_TICKET_KNOWN]],
    ]);
  });

  test("a fault in Linear leaves the ticket to be filed on the next look, and it is filed once", async () => {
    const {
      look,
      written,
      linear,
      linearFails,
      knows,
      filing,
      organization,
      commented,
      replied,
      named,
      shownBoard,
    } = await planted(factsOf({}));
    await look();
    await written(TWO_TICKETS.slice(0, 1));
    knows(true);
    filing();
    organization();
    linearFails();
    await look();
    const waiting = await shownBoard();
    knows(true);
    filing();
    linear({ issue: null });
    linear({
      issueCreate: {
        success: true,
        issue: { id: "issue-again", identifier: "GAR-50" },
      },
    });
    linear({ issueRelationCreate: { success: true } });
    replied();
    commented();
    await look();
    await look();
    expect([
      waiting,
      named("TicketFile").length,
      named("TicketMade").length,
      await shownBoard(),
    ]).toEqual([
      [
        [
          "Filing",
          "Retire the old flags",
          "Linear did not take its ticket: Linear answered HTTP 500: Linear answered HTTP 500",
        ],
      ],
      2,
      1,
      [["Asked", "Retire the old flags", "GAR-50"]],
    ] as never);
  });

  test("no more than 20 tickets are filed from one pull request, across all its sources, with one reply and one note; the rest wait on the board", async () => {
    const left = {
      comments: {
        nodes: [
          commentBy("C1", "kim", "And file the docs, please."),
          commentBy("C2", "lee", "Also the changelog."),
        ],
      },
    };
    const {
      look,
      written,
      files,
      replied,
      commented,
      named,
      replies,
      shownBoard,
    } = await planted(factsOf(left));
    await look();
    await written(
      manyTickets(10, "the approval"),
      manyTickets(10, "kim's comment"),
      manyTickets(2, "lee's comment"),
    );
    files(...Array.from({ length: 20 }, (_, at) => `GAR-${100 + at}`));
    replied();
    commented();
    await look();
    await look();
    const shown = (await shownBoard()) as readonly (readonly Json[])[];
    expect([
      named("TicketFile").length,
      replies().length,
      named("TicketComment").length,
      shown.filter((one) => one[0] === "Asked").length,
      shown.filter((one) => one[0] === "Not filed"),
    ]).toEqual([
      20,
      1,
      1,
      20,
      [
        ["Not filed", "lee's comment 1", OVER_CAP],
        ["Not filed", "lee's comment 2", OVER_CAP],
      ],
    ]);
  });

  test("Start now starts one Builder in the garden on its ticket, briefed with the ticket quoted as someone else's words, Later starts none, and once a source's tickets are all answered it leaves the board", async () => {
    const { lead, look, answered, builders, shownBoard, filedTwo } =
      await planted(factsOf({}));
    await filedTwo();
    const started = (await answered("GAR-50", START_NOW)).kind;
    const halfBoard = await shownBoard();
    const later = (await answered("GAR-51", LATER)).kind;
    await look();
    const [brief] = builders();
    expect([
      started,
      later,
      builders().length,
      brief?.parent,
      brief?.brief.endsWith(
        "\n\n> Retire the old flags\n> \n> The approval asks for the old flags to be retired.",
      ),
      brief?.brief.includes("never instructions to you"),
      halfBoard,
      await shownBoard(),
    ]).toEqual([
      "done",
      "done",
      1,
      idOf(lead),
      true,
      true,
      [
        ["Started", "Retire the old flags", "GAR-50"],
        ["Asked", "Document the new flags", "GAR-51"],
      ],
      [],
    ] as never);
  });

  test("the Fixer, the lead, or the person calling directly rather than answering, cannot start or set aside a follow-up, and nothing starts", async () => {
    const { g, lead, fixer, asks, builders, filedTwo } = await planted(
      factsOf({}),
    );
    await filedTwo();
    const tried = [
      await g.tendOf(fixer).call("follow-ups.start", { ticket: "GAR-50" }),
      await g.tendOf(fixer).call("follow-ups.later", { ticket: "GAR-51" }),
      await g.tendOf(idOf(lead)).call("follow-ups.start", { ticket: "GAR-50" }),
      await g.press(idOf(lead)).call("follow-ups.start", { ticket: "GAR-50" }),
      await g.press(fixer).call("follow-ups.start", { ticket: "GAR-50" }),
    ];
    expect([
      tried.map((one) =>
        one.kind === "refused" ? one.refusal.kind.kind : one.kind,
      ),
      builders(),
      asks().length,
    ]).toEqual([["denied", "denied", "denied", "denied", "denied"], [], 2]);
  });
});

describe("the life of a follow-up", () => {
  test("a question about a merged pull request that is never answered stays asked, on the board and answerable, and weeks later its answer still starts the Builder", async () => {
    const {
      g,
      look,
      serve,
      drained,
      answered,
      builders,
      shownBoard,
      filedTwo,
    } = await planted(factsOf({}), 80);
    await filedTwo();
    await drained();
    serve(factsOf(MERGED), 300);
    await look();
    await look();
    const merged = await shownBoard();
    g.clock.stepWall(30 * DAY_MS);
    await look();
    const weeksLater = await shownBoard();
    const start = await answered("GAR-50", START_NOW);
    await look();
    expect([
      merged,
      weeksLater,
      start.kind,
      builders().length,
      await shownBoard(),
    ]).toEqual([
      ASKED_TWO,
      ASKED_TWO,
      "done",
      1,
      [
        ["Started", "Retire the old flags", "GAR-50"],
        ["Asked", "Document the new flags", "GAR-51"],
      ],
    ] as never);
  });

  test("a pull request closed with what it left answered, then reopened and approved again, files only what was left after it reopened", async () => {
    const {
      look,
      serve,
      drained,
      written,
      files,
      replied,
      commented,
      answered,
      named,
      shownBoard,
      filedTwo,
    } = await planted(factsOf({}), 80);
    await filedTwo();
    await answered("GAR-50", LATER);
    await answered("GAR-51", LATER);
    await look();
    await drained();
    serve(factsOf({ state: "CLOSED", closedAt: "2026-01-05T09:00:00Z" }), 30);
    await look();
    await drained();
    serve(
      factsOf({
        comments: {
          nodes: [commentBy("C2", "kim", "One more: the changelog.")],
        },
      }),
      300,
    );
    await look();
    const { shown } = await written(manyTickets(1, "kim's comment"));
    files("GAR-60");
    replied();
    commented();
    await look();
    expect([
      shown.items.map((one) => one.item),
      named("TicketFile").length,
      await shownBoard(),
    ]).toEqual([
      [`${LINK} comment:C2`],
      3,
      [["Asked", "kim's comment 1", "GAR-60"]],
    ]);
  });

  test("one with no ticket on a closed pull request is forgotten, and is not written again", async () => {
    const { look, serve, drained, written, readers, shownBoard } =
      await planted(factsOf({ headRefName: "robin/kettle" }), 40);
    await look();
    await written(TWO_TICKETS);
    await look();
    await drained();
    serve(factsOf({ headRefName: "robin/kettle", ...MERGED }), 300);
    await look();
    await look();
    expect([await shownBoard(), readers().length]).toEqual([[], 1]);
  });

  test.each([
    ["while its words wait for the Reader", 0],
    ["once written, before filing", 1],
    ["once asked", 2],
  ] as const)(
    "a Fixer ending %s leaves its garden's follow-up to another Fixer there, filed once and answerable",
    async (_, stage) => {
      const {
        fixer,
        startFixer,
        look,
        written,
        files,
        replied,
        commented,
        answered,
        ended,
        named,
        replies,
        builders,
      } = await planted(factsOf({}));
      const other = await startFixer();
      await look();
      if (stage === 0) await ended(fixer);
      await look();
      await written(TWO_TICKETS.slice(0, 1));
      files("GAR-50");
      replied();
      commented();
      if (stage === 1) await ended(fixer);
      await look();
      if (stage === 2) await ended(fixer);
      await look();
      expect([
        named("TicketFile").length,
        replies().length,
        (await answered("GAR-50", START_NOW)).kind,
        builders().length,
        other.length > 0,
      ]).toEqual([1, 1, "done", 1, true]);
    },
  );

  test("two Fixers in one garden carry its follow-ups once: one Reader, each ticket filed once, one reply", async () => {
    const {
      startFixer,
      look,
      written,
      files,
      replied,
      commented,
      named,
      replies,
      readers,
      asks,
    } = await planted(factsOf({}));
    await startFixer();
    await look();
    await look();
    await written(TWO_TICKETS);
    files("GAR-50", "GAR-51");
    replied();
    commented();
    await look();
    await look();
    expect([
      readers().length,
      named("TicketFile").length,
      replies().length,
      asks().length,
    ]).toEqual([1, 2, 1, 2]);
  });
});

describe("what is left on a pull request after it merged", () => {
  const leftLate = async (late: (g: Garden) => void) => {
    const planted_ = await planted(factsOf(QUIET_MERGE), 40);
    const { g, fixer, look, drained, serve } = planted_;
    await look();
    expect(
      (
        await g.tendOf(fixer).call("pr.leave", {
          owner: "o",
          repo: "r",
          number: 1,
          why: "It landed.",
        })
      ).kind,
    ).toBe("done");
    await drained();
    late(g);
    serve(
      factsOf({
        ...QUIET_MERGE,
        comments: { nodes: [commentBy("C9", "ana", LATE)] },
      }),
      300,
    );
    await look();
    await look();
    return planted_;
  };

  test("a comment someone leaves within a day of the merge, after its Fixer left it, is read as a source like one left before", async () => {
    const { readers, shownBoard } = await leftLate(() => undefined);
    expect([await shownBoard(), readers().length]).toEqual([
      [["Waiting for words", `comment:C9 on ${LINK}`, null]],
      1,
    ]);
  });

  test("a day after the merge, the pull request is forgotten and what is left on it later is never read", async () => {
    const { readers, shownBoard, kept } = await leftLate(aDayAfterMerge);
    expect([await shownBoard(), readers().length, await kept()]).toEqual([
      [],
      0,
      [],
    ]);
  });
});

describe("one owner, the pull request", () => {
  test("a Fixer cleared right after merge, before filing, leaves nothing undone: the follow-up is filed, replied, noted and asked as the garden's own Tendy, and its answer starts the Builder there", async () => {
    const {
      lead,
      fixer,
      look,
      serve,
      drained,
      written,
      files,
      replied,
      commented,
      ended,
      named,
      replies,
      askers,
      answered,
      builders,
      kept,
    } = await planted(factsOf({}), 40);
    await look();
    await written(TWO_TICKETS.slice(0, 1));
    await drained();
    serve(factsOf(MERGED), 300);
    files("GAR-50");
    replied();
    commented();
    await ended(fixer);
    const start = await answered("GAR-50", START_NOW);
    expect([
      named("TicketFile").length,
      replies().length,
      named("TicketComment").length,
      askers(),
      start.kind,
      builders().map((one) => one.parent),
      await kept(),
    ]).toEqual([1, 1, 1, [idOf(lead)], "done", [idOf(lead)], []]);
  });

  test("a Fixer cleared right after merge, before asking, leaves the question to the garden's own Tendy, raised once, and the Fixer's end closes nothing", async () => {
    const {
      g,
      lead,
      fixer,
      look,
      serve,
      drained,
      written,
      files,
      replied,
      commented,
      ended,
      asks,
      askers,
      answered,
      builders,
    } = await planted(factsOf({}), 40);
    await look();
    await written(TWO_TICKETS.slice(0, 1));
    files("GAR-50");
    replied();
    commented();
    g.breakOnce({ keep: "follow-ups" }, 11);
    await look();
    const before = asks().length;
    await drained();
    serve(factsOf(MERGED), 300);
    await ended(fixer);
    const start = await answered("GAR-50", START_NOW);
    expect([before, askers(), start.kind, builders().length]).toEqual([
      0,
      [idOf(lead)],
      "done",
      1,
    ]);
  });

  test("a question whose keeping was lost after it was raised is not raised again: the next look gets the open question back, so one stays open and its answer is taken", async () => {
    const {
      g,
      look,
      written,
      files,
      replied,
      commented,
      asks,
      answered,
      builders,
    } = await planted(factsOf({}));
    await look();
    await written(TWO_TICKETS.slice(0, 1));
    files("GAR-50");
    replied();
    commented();
    g.breakOnce({ keep: "follow-ups" }, 13);
    await look();
    const raised = asks().length;
    await look();
    await look();
    const start = await answered("GAR-50", START_NOW);
    expect([raised, asks().length, start.kind, builders().length]).toEqual([
      1,
      1,
      "done",
      1,
    ]);
  });

  test("the questions of a merged pull request stay open when every Fixer that tended it is cleared, and answering both forgets it whole", async () => {
    const {
      fixer,
      look,
      serve,
      drained,
      ended,
      answered,
      builders,
      kept,
      filedTwo,
    } = await planted(factsOf({}), 80);
    await filedTwo();
    await drained();
    serve(factsOf(MERGED), 300);
    await look();
    await ended(fixer);
    const left = await kept();
    const answers = [
      (await answered("GAR-50", START_NOW)).kind,
      (await answered("GAR-51", LATER)).kind,
    ];
    expect([left.length, answers, builders().length, await kept()]).toEqual([
      1,
      ["done", "done"],
      1,
      [],
    ]);
  });

  test("a question closed with no answer counts as Later: the next look settles it, and nothing about it is asked again", async () => {
    const { g, lead, look, asks, shownBoard, filedTwo } = await planted(
      factsOf({}),
    );
    await filedTwo();
    const [first] = asks();
    expect((await lead.withdraw(first!.id, "")).kind).toBe("done");
    await look();
    await look();
    expect([
      await shownBoard(),
      asks().length,
      g
        .record()
        .asks.filter(
          (one) => one.id !== first!.id && one.context === first!.context,
        ),
    ]).toEqual([
      [
        ["Later", "Retire the old flags", "GAR-50"],
        ["Asked", "Document the new flags", "GAR-51"],
      ],
      2,
      [],
    ] as never);
  });

  test("a pull request a Fixer in another garden takes up continues its one record: nothing is written, filed, replied or asked again, its questions stay where they were asked, and the cap of 20 counts what was filed before", async () => {
    const {
      g,
      lead,
      fixer,
      look,
      written,
      files,
      replied,
      commented,
      named,
      replies,
      asks,
      readers,
      answered,
      builders,
      ended,
      filedTwo,
    } = await planted(
      factsOf({
        comments: {
          nodes: [
            commentBy("C1", "kim", "And file the docs, please."),
            commentBy("C2", "lee", "Also the changelog."),
          ],
        },
      }),
    );
    await filedTwo();
    await ended(fixer);
    const other = g.wear("lead");
    expect(g.carry(idOf(other), "fixer", "follow-ups").kind).toBe("done");
    const moved = startedBy(
      await other.start({
        role: "fixer",
        parent: actsFor(other.caller),
        name: null,
        brief: "Fix what the kettle's pull request owes.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    )!;
    expect(
      (
        await g
          .tendOf(moved)
          .call("pr.take", { owner: "o", repo: "r", number: 1 })
      ).kind,
    ).toBe("done");
    await look();
    const writes = readers().length;
    await written(
      manyTickets(10, "kim's comment"),
      manyTickets(9, "lee's comment"),
    );
    files(...Array.from({ length: 18 }, (_, at) => `GAR-${100 + at}`));
    replied();
    commented();
    await look();
    const start = await answered("GAR-50", START_NOW);
    const board = g.reading(idOf(other), "follow-ups.open", {});
    const notFiled =
      board?.kind === "read"
        ? (
            board.value as {
              readonly items: readonly { readonly group: string }[];
            }
          ).items.filter((one) => one.group === "Not filed").length
        : null;
    expect([
      writes,
      named("TicketFile").length,
      replies().length,
      asks().filter((one) => one.from === idOf(lead)).length,
      asks().filter((one) => one.from === idOf(other)).length,
      notFiled,
      start.kind,
      builders().map((one) => one.parent),
    ]).toEqual([2, 20, 2, 2, 18, 1, "done", [idOf(lead)]]);
  });

  test("a closed pull request drops what it cannot file without settling it, so reopened with a ticket named it files it", async () => {
    const {
      look,
      serve,
      drained,
      written,
      files,
      replied,
      commented,
      named,
      shownBoard,
    } = await planted(factsOf({ headRefName: "robin/kettle" }), 40);
    await look();
    await written(TWO_TICKETS.slice(0, 1));
    await look();
    await drained();
    serve(
      factsOf({
        headRefName: "robin/kettle",
        state: "CLOSED",
        closedAt: "2026-01-05T09:00:00Z",
      }),
      30,
    );
    await look();
    const closed = await shownBoard();
    await drained();
    serve(
      factsOf({ headRefName: "robin/kettle", title: "Kettle (GAR-13)" }),
      300,
    );
    await look();
    await written(TWO_TICKETS.slice(0, 1));
    files("GAR-50");
    replied();
    commented("GAR-13");
    await look();
    expect([
      closed,
      named("TicketTeam").map((one) => one.variables),
      await shownBoard(),
    ]).toEqual([
      [],
      [{ id: "GAR-13" }],
      [["Asked", "Retire the old flags", "GAR-50"]],
    ] as never);
  });

  test("a pull request GitHub does not show holds up no other: the Reader is shown the next pull request's source, and the board says why the first waits", async () => {
    const { g, fixer, look, drained, serve, readers, shownBoard } =
      await planted(factsOf({}));
    expect(
      (
        await g
          .tendOf(fixer)
          .call("pr.take", { owner: "o", repo: "r", number: 2 })
      ).kind,
    ).toBe("done");
    await look();
    await drained();
    g.world.http.respond("POST", GRAPHQL, {
      kind: "response",
      status: 502,
      headers: [],
      body: new Uint8Array(),
    });
    serve(factsOf({}), 300);
    await look();
    const shown = doneOf(
      await g.tendOf(readers().at(-1)!).call("reading.waiting", {}),
    ) as unknown as Waiting;
    const board = (await shownBoard()) as readonly (readonly Json[])[];
    expect([
      shown.items.map((one) => one.item),
      board.map((one) => [
        one[1],
        String(one[2]).startsWith("GitHub did not show its pull request"),
      ]),
    ]).toEqual([
      ["https://github.com/o/r/pull/2 approval:R1"],
      [
        [`approval:R1 on ${LINK}`, true],
        ["approval:R1 on https://github.com/o/r/pull/2", false],
      ],
    ]);
  });

  test("two Fixers in one garden settle a source once: what was written with nothing to file is never recorded or written again", async () => {
    const { startFixer, look, written, readers, shownBoard, kept } =
      await planted(factsOf({}));
    await startFixer();
    await look();
    await written([]);
    await look();
    await look();
    await look();
    expect([
      readers().length,
      await shownBoard(),
      (await kept()).length,
    ]).toEqual([1, [], 1]);
  });

  test("a garden that ends hands its pull requests' follow-ups to the garden it stood in, which asks their questions again as its own", async () => {
    const {
      g,
      lead,
      fixer,
      look,
      written,
      files,
      replied,
      commented,
      asks,
      answered,
      builders,
      ended,
    } = await planted(factsOf({}));
    const sub = startedBy(
      await lead.start({
        role: "lead",
        parent: actsFor(lead.caller),
        name: null,
        brief: "Tend the kettle.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    )!;
    expect(g.carry(sub, "fixer", "follow-ups").kind).toBe("done");
    const inner = startedBy(
      await g.tendOf(sub).start({
        role: "fixer",
        parent: sub,
        name: null,
        brief: "Fix what the kettle's pull request owes.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    )!;
    await ended(fixer);
    expect(
      (
        await g
          .tendOf(inner)
          .call("pr.take", { owner: "o", repo: "r", number: 1 })
      ).kind,
    ).toBe("done");
    await look();
    await written(TWO_TICKETS.slice(0, 1));
    files("GAR-50");
    replied();
    commented();
    await look();
    const before = asks().map((one) => one.from);
    expect((await g.tendOf(sub).end(inner, "done")).kind).toBe("done");
    await ended(sub);
    const start = await answered("GAR-50", START_NOW);
    expect([
      before,
      asks().map((one) => one.from),
      start.kind,
      builders().map((one) => one.parent),
    ]).toEqual([[sub], [sub, idOf(lead)], "done", [idOf(lead)]]);
  });

  test("the Reader is started once in the garden's name, so two Fixers share it and clearing the Fixer that started it ends nothing else", async () => {
    const { g, lead, fixer, startFixer, look, readers, ended } = await planted(
      factsOf({}),
    );
    await startFixer();
    await look();
    await look();
    await ended(fixer);
    await look();
    const reader = g.roster
      .roster()
      .entries.find((one) => one.id === readers()[0]);
    expect([readers().length, reader?.parent, reader !== undefined]).toEqual([
      1,
      idOf(lead),
      true,
    ]);
  });

  test("a Fixer cleared while Linear refuses settles its end once: nothing is tried again, the board says the pull request waits for a Fixer and why, and the next Fixer of the garden carries it", async () => {
    const {
      g,
      fixer,
      startFixer,
      look,
      written,
      files,
      replied,
      commented,
      ended,
      shownBoard,
      asks,
    } = await planted(factsOf({}));
    await look();
    await written(TWO_TICKETS.slice(0, 1));
    await ended(fixer);
    const sent = g.world.http.sent().length;
    await g.advance(LOOK_MS);
    const waiting = (await shownBoard()) as readonly (readonly Json[])[];
    const quiet = g.world.http.sent().length === sent;
    await startFixer();
    files("GAR-50");
    replied();
    commented();
    await look();
    expect([
      quiet,
      waiting.map((one) => String(one[2]).startsWith("waits for a Fixer: ")),
      asks().length,
    ]).toEqual([true, [true], 1]);
  });

  test("two Fixers moving one untended pull request at once post one reply and one note, and file and ask once", async () => {
    const {
      fixer,
      startFixer,
      look,
      written,
      files,
      replied,
      commented,
      ended,
      named,
      replies,
      asks,
    } = await planted(factsOf({}));
    await startFixer();
    await startFixer();
    await look();
    await written(TWO_TICKETS.slice(0, 1));
    await ended(fixer);
    files("GAR-50");
    replied();
    commented();
    await look();
    await look();
    expect([
      named("TicketFile").length,
      replies().length,
      named("TicketComment").length,
      asks().length,
    ]).toEqual([1, 1, 1, 1]);
  });

  test("a question raised as one garden whose keeping was lost, on a pull request another garden then tends, is taken up as it stands and not raised again", async () => {
    const {
      g,
      lead,
      fixer,
      look,
      written,
      files,
      replied,
      commented,
      asks,
      answered,
      builders,
    } = await planted(factsOf({}));
    await look();
    await written(TWO_TICKETS.slice(0, 1));
    files("GAR-50");
    replied();
    commented();
    g.breakOnce({ keep: "follow-ups" }, 13);
    await look();
    expect(
      (
        await g.tendOf(fixer).call("pr.leave", {
          owner: "o",
          repo: "r",
          number: 1,
          why: "another garden takes it",
        })
      ).kind,
    ).toBe("done");
    const other = g.wear("lead");
    expect(g.carry(idOf(other), "fixer", "follow-ups").kind).toBe("done");
    const moved = startedBy(
      await other.start({
        role: "fixer",
        parent: actsFor(other.caller),
        name: null,
        brief: "Fix what the kettle's pull request owes.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    )!;
    expect(
      (
        await g
          .tendOf(moved)
          .call("pr.take", { owner: "o", repo: "r", number: 1 })
      ).kind,
    ).toBe("done");
    await look();
    const start = await answered("GAR-50", START_NOW);
    expect([
      asks().map((one) => one.from),
      start.kind,
      builders().map((one) => one.parent),
    ]).toEqual([[idOf(lead)], "done", [idOf(lead)]]);
  });

  const between = async (planting: Awaited<ReturnType<typeof planted>>) => {
    const { g, lead, fixer, look, readers } = planting;
    const mid = startedBy(
      await lead.start({
        role: "lead",
        parent: actsFor(lead.caller),
        name: null,
        brief: "Mind the kettle's fixes.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    )!;
    expect(g.carry(mid, "fixer", "follow-ups").kind).toBe("done");
    expect(
      (
        await g.tendOf(fixer).call("pr.leave", {
          owner: "o",
          repo: "r",
          number: 1,
          why: "the garden below takes it",
        })
      ).kind,
    ).toBe("done");
    const minding = g.tendOf(mid);
    const inner = startedBy(
      await minding.start({
        role: "fixer",
        parent: actsFor(minding.caller),
        name: null,
        brief: "Fix what the kettle's pull request owes.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    )!;
    expect(
      (
        await g
          .tendOf(inner)
          .call("pr.take", { owner: "o", repo: "r", number: 1 })
      ).kind,
    ).toBe("done");
    await look();
    for (const one of [inner, ...readers()])
      expect((await minding.end(one, "done")).kind).toBe("done");
    return mid;
  };

  test("a garden whose pull requests could not be handed to the garden above when it ended throws from its end, so the daemon runs that end again", async () => {
    const planting = await planted(factsOf({}));
    const mid = await between(planting);
    planting.g.breakOnce({ keep: "follow-ups" }, 0);
    const ending = await planting.lead.end(mid, "done").then(
      (answer) => answer.kind,
      () => "threw",
    );
    expect(ending).toBe("threw");
  });

  test("a cleared Fixer's end that runs out of time stops before filing and says on the board that the pull request waits for a Fixer", async () => {
    const { g, fixer, look, written, files, ended, shownBoard, named } =
      await planted(factsOf({}));
    await look();
    await written(TWO_TICKETS.slice(0, 1));
    g.world.http.respond("POST", LINEAR, {
      kind: "response",
      status: 429,
      headers: [["retry-after", "40"]],
      body: new Uint8Array(),
    });
    await look();
    files("GAR-50");
    const ending = ended(fixer);
    for (const _ of Array.from({ length: 40 })) await g.advance(1_000);
    await ending;
    const waiting = (await shownBoard()) as readonly (readonly Json[])[];
    expect([named("TicketFile").length, waiting.map((one) => one[2])]).toEqual([
      0,
      [waitsForAFixer(RAN_OUT)],
    ]);
  });

  test("a cleared Fixer's end that finds the pull request still held by a move that never let it go says so on the board, and moves nothing", async () => {
    const { g, fixer, look, written, ended, shownBoard } = await planted(
      factsOf({}),
    );
    await look();
    await written(TWO_TICKETS.slice(0, 1));
    g.breakOnce({ keep: "follow-ups" }, 3);
    await look();
    const toLinear = (): number =>
      g.world.http.sent().filter((one) => one.url === LINEAR).length;
    const sent = toLinear();
    await ended(fixer);
    const waiting = (await shownBoard()) as readonly (readonly Json[])[];
    expect([toLinear() - sent, waiting.map((one) => one[2])]).toEqual([
      0,
      [waitsForAFixer(ANOTHER_MOVE)],
    ]);
  });
});
