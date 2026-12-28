import { describe, expect, test } from "bun:test";

import {
  defineRole,
  done,
  doneAll,
  defineToolkit,
  queued,
  unnamedWords,
  type Answer,
  type AskId,
  type Json,
  type RegionId,
  type Tend,
  type TendyId,
} from "tend";
import { garden, gardenDescribedBy } from "tend/testing";

import { KIT_DESCRIBER, staticNote } from "../../packages/kit/src/index";
import { expandToJsonSchema } from "../../packages/tend/src/tool-schema";
import { NAME_WORDS, STATE_WORDS } from "../../packages/kit/src/given";
import { CELL_WORDS } from "../../packages/kit/src/parts/table/table";

import board from "../board/index";
import gardenTools from "../garden/index";
import messages from "./index";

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

const planted = () =>
  garden({
    toolkits: [messages, board],
    roles: [
      role("talker", [
        "messages.mail",
        "messages.ask",
        "messages.revise",
        "messages.show",
        "messages.withdraw",
        "board.page",
      ]),
      role("quiet", []),
    ],
  });

const kindOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind;

const tendyOf = (tend: Tend): TendyId => {
  const who = tend.caller.who;
  if (who.kind !== "tendy") throw new Error("the test wears a Tendy");
  return who.tendy;
};

const QUESTION: Json & { readonly question: string } = {
  question: "Ship the refunds page nightly?",
  options: [
    {
      label: "Nightly",
      consequence: "it runs at midnight",
      lean: true,
      whole: null,
    },
    {
      label: "Hourly",
      consequence: "it runs every hour",
      lean: false,
      whole: {
        label: "Hourly, everywhere",
        consequence: "every page runs hourly",
      },
    },
  ],
};

const ASKING = {
  key: "refunds-schedule",
  holdsUp: "the refunds page",
  answerWithinMinutes: 45,
  argument: { kind: "none" },
  context: "choosing when refunds go out",
  questions: [QUESTION],
  wait: { kind: "blocks" },
} as const;

const raise = async (tend: Tend): Promise<AskId> => {
  const answer = await tend.call("messages.ask", ASKING);
  if (answer.kind !== "queued" || answer.condition.on.kind !== "asks")
    throw new Error(`the ask was not queued: ${JSON.stringify(answer)}`);
  return answer.condition.on.asks[0]!;
};

describe("messages.mail", () => {
  test("mails a Tendy named by its id as the caller, and answers what the mail owner answered", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const other = tendyOf(g.wear("quiet"));
    expect(
      await talker.call("messages.mail", {
        to: other,
        body: "the branch is pushed",
      }),
    ).toEqual(done("mailed", other));
    expect(g.record().mails).toEqual([
      { by: talker.caller.who, to: other, body: "the branch is pushed" },
    ]);
  });

  test("a Tendy named by its name is mailed by its id", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const other = tendyOf(g.wear("quiet"));
    const name = g.roster
      .roster()
      .entries.find((entry) => entry.id === other)!.name;
    await talker.call("messages.mail", {
      to: name.toUpperCase(),
      body: "hello",
    });
    expect(g.record().mails.map((one) => one.to)).toEqual([other]);
  });

  test("Home's Tendy is mailed as Home, the name its mail is signed with, while no Tendy is named Home", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const home = g.roster.roster().entries[0]!;
    await talker.call("messages.mail", { to: "Home", body: "it is done" });
    expect(g.record().mails.map((one) => one.to)).toEqual([home.id]);
  });

  test("a name two Tendies share is refused naming both, and nothing is mailed", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const home = g.roster.roster().entries[0]!;
    g.roster.put({
      ...home,
      id: "t-twin-a" as TendyId,
      name: "twin",
      role: "quiet" as never,
      parent: g.home,
    });
    g.roster.put({
      ...home,
      id: "t-twin-b" as TendyId,
      name: "twin",
      role: "quiet" as never,
      parent: g.home,
    });
    const answer = await talker.call("messages.mail", {
      to: "twin",
      body: "which of you?",
    });
    expect(kindOf(answer)).toBe("invalid");
    expect(answer.kind === "refused" ? answer.refusal.why : "").toContain(
      "t-twin-a",
    );
    expect(answer.kind === "refused" ? answer.refusal.why : "").toContain(
      "t-twin-b",
    );
    expect(g.record().mails).toEqual([]);
  });

  test("a name no Tendy holds is refused unknown with the closest names, and nothing is mailed", async () => {
    const g = planted();
    const talker = g.wear("talker");
    g.wear("quiet");
    const answer = await talker.call("messages.mail", {
      to: "sprout 9",
      body: "anyone?",
    });
    expect(answer.kind === "refused" ? answer.refusal.kind : null).toEqual({
      kind: "unknown",
      closest: expect.arrayContaining(["sprout 1", "sprout 2"]),
    });
    expect(g.record().mails).toEqual([]);
  });

  test("mail to a Tendy that ended is refused as the mail owner refuses it", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const other = tendyOf(g.wear("quiet"));
    await g.leave(other, { kind: "person" });
    expect(
      kindOf(
        await talker.call("messages.mail", { to: other, body: "still there?" }),
      ),
    ).toBe("gone");
    expect(g.record().mails).toEqual([]);
  });

  test("an empty body is refused and nothing is mailed", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const other = tendyOf(g.wear("quiet"));
    for (const body of ["", "  \n"])
      expect(
        kindOf(await talker.call("messages.mail", { to: other, body })),
      ).toBe("invalid");
    expect(g.record().mails).toEqual([]);
  });
});

describe("messages.ask", () => {
  test("a changed peer question closes the branches that depended on its previous wording", async () => {
    const g = planted();
    const fern = g.wear("talker");
    const moss = g.wear("talker");
    const map = "Schedule";
    await fern.call("messages.ask", { ...ASKING, map });
    const after = {
      ask: g.record().asks[0]!.id,
      version: 1,
      question: 1,
      option: "Nightly",
    };
    await moss.call("messages.ask", { ...ASKING, map, after });
    expect(moss.sharedAsks()).toHaveLength(2);
    await fern.call("messages.revise", {
      ...ASKING,
      map,
      change: "The timing changed.",
    });
    expect(moss.sharedAsks().map((one) => one.from)).toEqual([tendyOf(fern)]);
  });

  test("omitting map on revise keeps the replacement question separate, as the tool says", async () => {
    const g = garden({
      toolkits: [messages, gardenTools],
      roles: [role("talker", ["messages.ask", "messages.revise"])],
    });
    const fern = g.wear("talker");
    const moss = g.wear("talker");
    expect(
      kindOf(await fern.call("messages.ask", { ...ASKING, map: "Schedules" })),
    ).toBe("queued");
    const revised = await fern.call("messages.revise", {
      ...ASKING,
      questions: [
        { ...QUESTION, question: "A separate question only for the person?" },
      ],
      change: "The new question is separate.",
    });
    expect(kindOf(revised)).toBe("queued");
    const peers = await moss.call("garden.peers", {});
    expect(JSON.stringify(peers)).not.toContain(
      "A separate question only for the person?",
    );
  });

  test("a Tendy with limited reach keeps private asks but cannot publish to peers by asking or revising", async () => {
    const g = planted();
    const writer = g.wear("talker");
    const reader = g.wear("talker");
    const entry = g.roster
      .roster()
      .entries.find((one) => one.id === tendyOf(writer))!;
    g.roster.put({ ...entry, reach: "limited" });
    const own = await raise(writer);
    const changed = await writer.call("messages.revise", {
      ...ASKING,
      change: "Updated the timing.",
    });
    expect(kindOf(changed)).toBe("queued");
    const map = "Refunds";
    const shared = await writer.call("messages.ask", {
      ...ASKING,
      key: "second",
      map,
    });
    const revised = await writer.call("messages.revise", {
      ...ASKING,
      map,
      change: "Add my question to the map.",
    });
    expect([shared.kind, revised.kind]).toEqual(["refused", "refused"]);
    expect(g.record().asks.map(({ id }) => id)).toEqual([own]);
    expect(reader.sharedAsks()).toEqual([]);
  });

  test("peers can discover only questions shared on a named map and attach their own question to an exact choice", async () => {
    const g = garden({
      toolkits: [messages, gardenTools],
      roles: [role("talker", ["messages.ask", "messages.revise"])],
    });
    const fern = g.wear("talker");
    const moss = g.wear("talker");
    const privateId = await raise(fern);
    const map = "Refunds";
    const first = await fern.call("messages.ask", {
      ...ASKING,
      map,
      key: "timing",
    });
    if (first.kind !== "queued" || first.condition.on.kind !== "asks")
      throw new Error(JSON.stringify(first));
    const ask = first.condition.on.asks[0]!;
    const peers = JSON.stringify(await moss.call("garden.peers", {}));
    expect(peers).toContain(ask);
    expect(peers).toContain("Nightly");
    expect(peers).not.toContain(ASKING.context);
    const after = { ask, version: 1, question: 1, option: "Nightly" };
    for (const invalid of [
      { ...after, ask: privateId },
      { ...after, version: 4 },
      { ...after, option: "Never" },
    ]) {
      expect(
        kindOf(
          await moss.call("messages.ask", { ...ASKING, map, after: invalid }),
        ),
      ).toBe("invalid");
    }
    expect(
      kindOf(await moss.call("messages.ask", { ...ASKING, map, after })),
    ).toBe("queued");
    expect(g.record().asks.at(-1)).toMatchObject({
      from: tendyOf(moss),
      map: { name: map, garden: moss.caller.garden, after },
    });
  });

  test("an ask and a revision can tie a follow-up to one earlier choice", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const linked = (option: string) => ({
      ...ASKING,
      subject: "Refund schedule",
      questions: [
        QUESTION,
        {
          ...QUESTION,
          question: "When should reports run?",
          when: { question: 1, option },
        },
      ],
    });
    expect(kindOf(await talker.call("messages.ask", linked("Nightly")))).toBe(
      "queued",
    );
    const raised = () => g.record().asks[0]!.wants;
    expect(g.record().asks[0]?.subject).toBe("Refund schedule");
    expect(raised()).toMatchObject({
      questions: [QUESTION, { when: { question: 1, option: "Nightly" } }],
    });
    await talker.call("messages.revise", {
      ...linked("Hourly"),
      subject: "Updated refund schedule",
      change: "Reports are only needed for hourly runs.",
    });
    expect(raised()).toMatchObject({
      questions: [QUESTION, { when: { question: 1, option: "Hourly" } }],
    });
    expect(g.record().asks[0]!.changes[0]?.options).toBe("changed");
    expect(g.record().asks[0]?.subject).toBe("Updated refund schedule");
  });

  test("conditions name an earlier question and one unambiguous option", async () => {
    const g = planted();
    const talker = g.wear("talker");
    for (const when of [
      { question: 0, option: "Nightly" },
      { question: 1.5, option: "Nightly" },
      { question: 2, option: "Nightly" },
      { question: 3, option: "Nightly" },
      { question: 1, option: "Weekly" },
    ]) {
      const answer = await talker.call("messages.ask", {
        ...ASKING,
        questions: [QUESTION, { ...QUESTION, when }],
      });
      expect(kindOf(answer)).toBe("invalid");
      expect(answer.kind === "refused" && answer.refusal.why).toContain("when");
    }
    const nightly = {
      label: "Nightly",
      consequence: "After midnight",
      lean: false,
      whole: null,
    };
    expect(
      kindOf(
        await talker.call("messages.ask", {
          ...ASKING,
          questions: [
            { ...QUESTION, options: [nightly, nightly] },
            { ...QUESTION, when: { question: 1, option: "Nightly" } },
          ],
        }),
      ),
    ).toBe("invalid");
    expect(g.record().asks).toEqual([]);
  });

  test("raises the caller's own ask, which waits on the person", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const id = await raise(talker);
    const raisedAt = new Date(g.clock.now()).toISOString();
    expect(g.record().asks).toEqual([
      {
        id,
        from: tendyOf(talker),
        askedBy: "tendy",
        key: "refunds-schedule",
        version: 1,
        changes: [],
        context: "choosing when refunds go out",
        wants: {
          kind: "answer",
          questions: [
            {
              question: QUESTION.question,
              options: [
                {
                  label: "Nightly",
                  consequence: "it runs at midnight",
                  lean: true,
                  whole: null,
                },
                {
                  label: "Hourly",
                  consequence: "it runs every hour",
                  lean: false,
                  whole: {
                    label: "Hourly, everywhere",
                    consequence: "every page runs hourly",
                  },
                },
              ],
              several: false,
              ownWords: "each option",
              settings: null,
            },
          ],
          wait: { kind: "blocks" },
          holdsUp: "the refunds page",
          overdue: false,
          argument: { kind: "none" },
          answerBy: new Date(g.clock.now() + 45 * 60_000).toISOString(),
        },
        raisedAt,
      },
    ]);
  });

  test("an ask on an assumption carries the assumption the caller works on meanwhile", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const answer = await talker.call("messages.ask", {
      ...ASKING,
      wait: { kind: "assumption", assumption: "nightly" },
    });
    expect(answer).toEqual(
      queued("the person to answer", {
        kind: "asks",
        asks: [g.record().asks[0]!.id],
      }),
    );
    expect(g.record().asks[0]!.wants).toEqual(
      expect.objectContaining({
        wait: { kind: "assumption", assumption: "nightly" },
      }),
    );
  });

  test("a wait whose assumption does not match its kind is refused and nothing is asked", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const waits: readonly Json[] = [
      { kind: "blocks", assumption: "nightly" },
      { kind: "assumption" },
      { kind: "assumption", assumption: " " },
      { kind: "later" },
    ];
    for (const wait of waits)
      expect(
        kindOf(await talker.call("messages.ask", { ...ASKING, wait })),
      ).toBe("invalid");
    expect(g.record().asks).toEqual([]);
  });

  test("an ask is the caller's own whatever the input names: an asker field is refused", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const other = tendyOf(g.wear("quiet"));
    const extras: readonly { readonly [field: string]: Json }[] = [
      { from: other },
      { id: "ask-mine" },
      { field: { kind: "secret" } },
    ];
    for (const extra of extras) {
      expect(
        kindOf(await talker.call("messages.ask", { ...ASKING, ...extra })),
      ).toBe("invalid");
    }
    expect(g.record().asks).toEqual([]);
  });
});

describe("an option's wider form", () => {
  test("an option that leaves out whole, or gives it as anything but { label, consequence } or null, is refused and nothing is asked", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const nightly = {
      label: "Nightly",
      consequence: "it runs at midnight",
      lean: true,
    };
    const options: readonly Json[] = [
      nightly,
      { ...nightly, whole: { label: "Hourly, everywhere" } },
      { ...nightly, whole: "everywhere" },
    ];
    for (const option of options) {
      expect(
        kindOf(
          await talker.call("messages.ask", {
            ...ASKING,
            questions: [{ question: QUESTION.question, options: [option] }],
          }),
        ),
      ).toBe("invalid");
    }
    expect(g.record().asks).toEqual([]);
  });
});

describe("messages.ask's key and holds-up line", () => {
  test("an ask with no key or no holds-up line is refused in words naming what to give, and nothing is asked", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const { key: _key, ...keyless } = ASKING;
    const { holdsUp: _holdsUp, ...unsaid } = ASKING;
    for (const input of [
      keyless,
      unsaid,
      { ...ASKING, key: " " },
      { ...ASKING, holdsUp: "" },
    ] as readonly Json[])
      expect(kindOf(await talker.call("messages.ask", input))).toBe("invalid");
    expect(g.record().asks).toEqual([]);
  });

  test("asking again with a key already open is refused naming messages.revise, and the first ask stands alone", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const id = await raise(talker);
    const again = await talker.call("messages.ask", ASKING);
    expect(kindOf(again)).toBe("invalid");
    expect(again.kind === "refused" ? again.refusal.why : "").toContain(
      "messages.revise",
    );
    expect(again.kind === "refused" ? again.refusal.why : "").toContain(id);
    expect(g.record().asks.map((one) => one.id)).toEqual([id]);
  });

  test("another Tendy may ask with the same key, which is unique only among the asker's own open asks", async () => {
    const g = planted();
    await raise(g.wear("talker"));
    await raise(g.wear("talker"));
    expect(g.record().asks.length).toBe(2);
  });
});

const NEXT = {
  question: "Ship the refunds page nightly or weekly?",
  options: [
    {
      label: "Nightly",
      consequence: "it runs at midnight",
      lean: false,
      whole: null,
    },
    {
      label: "Weekly",
      consequence: "it runs on Sundays",
      lean: true,
      whole: null,
    },
  ],
};

describe("where an ask's argument is", () => {
  test("a Tendy can put a comparison directly on a question, then revise the drawing without a board or a second ask", async () => {
    const g = gardenDescribedBy(
      {
        toolkits: [messages],
        roles: [role("talker", ["messages.ask", "messages.revise"])],
      },
      KIT_DESCRIBER,
    );
    const talker = g.wear("talker");
    const argument = {
      kind: "visual",
      statements:
        'Compare("Refunds", [Side("Hourly", "plain", [Text("24 runs a day")]), Side("Nightly", "plain", [Text("One run a day")])])',
    };
    expect(
      (await talker.call("messages.ask", { ...ASKING, argument })).kind,
    ).toBe("queued");
    const first = g.record().asks[0]!;
    expect(first.wants).toMatchObject({ argument });
    const revision = { ...ASKING, change: "We measured each run." };
    const rejected = await talker.call("messages.revise", {
      ...revision,
      argument: {
        kind: "visual",
        statements: 'Press("Send now", "x", @Do("Send"))',
      },
    });
    expect(rejected.kind === "refused" && rejected.refusal.why).toContain(
      "Press",
    );
    expect(g.record().asks).toEqual([first]);
    const measured = {
      kind: "visual",
      statements:
        'root = Stack("stack", [times])\ntimes = Table("Duration", ["Schedule", "Time"], [["Hourly", "41 seconds"], ["Nightly", "6 minutes"]], false)',
    };
    await talker.call("messages.revise", { ...revision, argument: measured });
    expect(g.record().asks).toMatchObject([
      { id: first.id, version: 2, wants: { argument: measured } },
    ]);
    await g.answer(first.id, "Nightly");
    expect(talker.openAsks()).toEqual({ kind: "asks", asks: [] });
  });

  test("before asking or revising, the agent sees a working table and the limits the kit enforces", () => {
    for (const tool of [messages.tools.ask, messages.tools.revise]) {
      const help =
        expandToJsonSchema(tool.input).properties?.argument?.description ?? "";
      const example = help.match(/Table\(.*?false\)/)?.[0];
      expect(staticNote(example ?? "").kind).toBe("drawn");
      expect(help).toContain(`1–${NAME_WORDS} words`);
      expect(help).toContain(`${CELL_WORDS} words`);
      expect(help).toContain(`${STATE_WORDS} words`);
    }
  });

  test("a visual names its pull request by title just like the rest of the question", async () => {
    const g = gardenDescribedBy(
      { toolkits: [messages], roles: [role("talker", ["messages.ask"])] },
      KIT_DESCRIBER,
    );
    const talker = g.wear("talker");
    const draw = (title: string) =>
      talker.call("messages.ask", {
        ...ASKING,
        argument: {
          kind: "visual",
          statements: `Text(${JSON.stringify(title)})`,
        },
      });
    const unnamed = await draw("Ready: #41");
    expect(unnamed.kind === "refused" && unnamed.refusal.why).toEqual(
      unnamedWords("#41"),
    );
    expect((await draw("Ready: “Send refunds” (#41)")).kind).toBe("queued");
  });

  test("the ask tool distinguishes a drawing on the question from a page to open", () => {
    expect(messages.tools.ask.says).toContain("argument kind visual");
    expect(messages.tools.ask.says).toContain("board.page");
    expect(messages.tools.ask.says).toContain(
      "a board with a Conversation offers Show",
    );
  });

  test("an ask names a region of the asker's own board that holds a page it put up, and the ask carries it", async () => {
    const g = planted();
    const talker = g.wear("talker");
    await talker.call("board.page", {
      region: "canvas",
      page: "refunds-measured",
      body: { kind: "markdown", markdown: "Hourly took 41 s at scale." },
    });
    await talker.call("messages.ask", {
      ...ASKING,
      argument: { kind: "page", region: "canvas" },
    });
    expect(g.record().asks).toEqual([
      expect.objectContaining({
        wants: expect.objectContaining({
          argument: { kind: "page", region: "canvas" },
        }),
      }),
    ]);
  });

  test("an ask naming a region that holds no page of the asker's is refused naming board.page, and nothing is asked", async () => {
    const g = planted();
    const other = g.wear("talker");
    await other.call("board.page", {
      region: "canvas",
      page: "elsewhere",
      body: { kind: "markdown", markdown: "Not the asker's." },
    });
    const talker = g.wear("talker");
    for (const argument of [
      { kind: "page", region: "canvas" },
      { kind: "page" },
      { kind: "none", region: "canvas" },
    ] as readonly Json[]) {
      expect(
        kindOf(await talker.call("messages.ask", { ...ASKING, argument })),
      ).toBe("invalid");
    }
    const named = await talker.call("messages.ask", {
      ...ASKING,
      argument: { kind: "page", region: "canvas" },
    });
    expect(named.kind === "refused" ? named.refusal.why : "").toContain(
      "board.page",
    );
    expect(g.record().asks).toEqual([]);
  });

  test("a revise may move its argument to a page, or say it has none", async () => {
    const g = planted();
    const talker = g.wear("talker");
    await raise(talker);
    await talker.call("board.page", {
      region: "canvas",
      page: "refunds-measured",
      body: { kind: "markdown", markdown: "Weekly measured." },
    });
    await talker.call("messages.revise", {
      ...ASKING,
      argument: { kind: "page", region: "canvas" },
      change: "the measurements are on a page now",
    });
    expect(g.record().asks).toEqual([
      expect.objectContaining({
        wants: expect.objectContaining({
          argument: { kind: "page", region: "canvas" },
        }),
      }),
    ]);
  });
});

describe("the time an ask gives the person", () => {
  test("is the asker's own, in minutes from when it is asked or revised", async () => {
    const g = planted();
    const talker = g.wear("talker");
    await talker.call("messages.ask", { ...ASKING, answerWithinMinutes: 90 });
    expect(g.record().asks).toEqual([
      expect.objectContaining({
        wants: expect.objectContaining({
          answerBy: new Date(g.clock.now() + 90 * 60_000).toISOString(),
        }),
      }),
    ]);
    g.clock.advance(5 * 60_000);
    await talker.call("messages.revise", {
      ...ASKING,
      answerWithinMinutes: 20,
      change: "the release moved up",
    });
    expect(g.record().asks).toEqual([
      expect.objectContaining({
        wants: expect.objectContaining({
          answerBy: new Date(g.clock.now() + 20 * 60_000).toISOString(),
        }),
      }),
    ]);
  });

  test(`below ${10} minutes, not whole or not given, it is refused in words that name the floor, and nothing is asked`, async () => {
    const g = planted();
    const talker = g.wear("talker");
    const { answerWithinMinutes: _within, ...untimed } = ASKING;
    for (const input of [
      untimed,
      { ...ASKING, answerWithinMinutes: 9 },
      { ...ASKING, answerWithinMinutes: 12.5 },
    ] as readonly Json[]) {
      const answer = await talker.call("messages.ask", input);
      expect(kindOf(answer)).toBe("invalid");
    }
    const low = await talker.call("messages.ask", {
      ...ASKING,
      answerWithinMinutes: 1,
    });
    expect(low.kind === "refused" ? low.refusal.why : "").toContain(
      "10 minutes",
    );
    expect(g.record().asks).toEqual([]);
  });

  test("above seven days it is refused in words that name the ceiling, asked or revised, and seven days is taken", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const long = await talker.call("messages.ask", {
      ...ASKING,
      answerWithinMinutes: 35_792,
    });
    expect(long.kind === "refused" ? long.refusal.why : "").toContain(
      "10080 minutes",
    );
    expect(g.record().asks).toEqual([]);
    await talker.call("messages.ask", {
      ...ASKING,
      answerWithinMinutes: 10_080,
    });
    const revised = await talker.call("messages.revise", {
      ...ASKING,
      answerWithinMinutes: 10_081,
      change: "the release moved out",
    });
    expect(kindOf(revised)).toBe("invalid");
    expect(g.record().asks).toEqual([
      expect.objectContaining({
        wants: expect.objectContaining({
          answerBy: new Date(g.clock.now() + 10_080 * 60_000).toISOString(),
        }),
      }),
    ]);
  });
});

describe("words on a question", () => {
  test("every option of every question takes the person's words, and the asker says nothing about words", async () => {
    const g = planted();
    const talker = g.wear("talker");
    await talker.call("messages.ask", {
      ...ASKING,
      questions: [QUESTION, NEXT],
    });
    expect(g.record().asks).toEqual([
      expect.objectContaining({
        wants: expect.objectContaining({
          questions: [
            expect.objectContaining({ ownWords: "each option" }),
            expect.objectContaining({ ownWords: "each option" }),
          ],
        }),
      }),
    ]);
  });

  test("a question with no option is refused, since the person answers by picking one, and nothing is asked", async () => {
    const g = planted();
    const talker = g.wear("talker");
    expect(
      kindOf(
        await talker.call("messages.ask", {
          ...ASKING,
          questions: [QUESTION, { ...NEXT, options: [] }],
        }),
      ),
    ).toBe("invalid");
    expect(g.record().asks).toEqual([]);
  });

  test("an ask with no question is refused, since the person answers a question, and nothing is asked", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const answer = await talker.call("messages.ask", {
      ...ASKING,
      questions: [],
    });
    expect([
      kindOf(answer),
      answer.kind === "refused" &&
        answer.refusal.why.includes("at least one question"),
      g.record().asks,
    ]).toEqual(["invalid", true, []]);
  });
});

describe("messages.revise", () => {
  test("changes the caller's open ask in place: the same id, one ask, a new version and the change line with when", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const id = await raise(talker);
    g.clock.advance(60_000);
    const revised = await talker.call("messages.revise", {
      ...ASKING,
      holdsUp: "the refunds page and the payouts page",
      questions: [NEXT],
      change: "Hourly was measured too slow at scale, so weekly replaces it",
    });
    expect(revised).toEqual(
      queued("the person to answer the changed question", {
        kind: "asks",
        asks: [id],
      }),
    );
    expect(g.record().asks).toEqual([
      expect.objectContaining({
        id,
        version: 2,
        wants: expect.objectContaining({
          kind: "answer",
          questions: [expect.objectContaining({ question: NEXT.question })],
          holdsUp: "the refunds page and the payouts page",
        }),
        changes: [
          {
            at: new Date(g.clock.now()).toISOString(),
            why: "Hourly was measured too slow at scale, so weekly replaces it",
            options: "changed",
          },
        ],
      }),
    ]);
  });

  test("a change that keeps every option says the options were kept", async () => {
    const g = planted();
    const talker = g.wear("talker");
    await raise(talker);
    await talker.call("messages.revise", {
      ...ASKING,
      holdsUp: "the refunds page and its tests",
      change: "the tests wait on it too",
    });
    expect(g.record().asks).toEqual([
      expect.objectContaining({
        changes: [expect.objectContaining({ options: "kept" })],
      }),
    ]);
  });

  test("a key the caller holds no open ask for is refused naming messages.ask, also when another Tendy holds it", async () => {
    const g = planted();
    const asker = g.wear("talker");
    await raise(asker);
    const other = g.wear("talker");
    const refusedRevise = await other.call("messages.revise", {
      ...ASKING,
      change: "I think weekly",
    });
    expect(kindOf(refusedRevise)).toBe("invalid");
    expect(
      refusedRevise.kind === "refused" ? refusedRevise.refusal.why : "",
    ).toContain("messages.ask");
    expect(g.record().asks).toEqual([expect.objectContaining({ version: 1 })]);
  });

  test("a revise with no change line is refused, and the ask stays as it was", async () => {
    const g = planted();
    const talker = g.wear("talker");
    await raise(talker);
    for (const change of ["", "  "])
      expect(
        kindOf(await talker.call("messages.revise", { ...ASKING, change })),
      ).toBe("invalid");
    expect(g.record().asks).toEqual([
      expect.objectContaining({ version: 1, changes: [] }),
    ]);
  });
});

const DEMO = {
  key: "refunds-demo",
  what: "The refunds demo is recorded",
  at: { kind: "link", url: "https://example.com/refunds.mp4" },
} as const;

const shown = async (tend: Tend, input: Json = DEMO): Promise<AskId> => {
  const answer = await tend.call("messages.show", input);
  if (answer.kind !== "done")
    throw new Error(`the look was not shown: ${JSON.stringify(answer)}`);
  return answer.done.shown as AskId;
};

describe("messages.show", () => {
  test("shows the caller's look under its key with no question, and shown again under that key it changes in place", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const id = await shown(talker);
    expect(
      await shown(talker, {
        ...DEMO,
        what: "The refunds demo is recorded again, with sound",
      }),
    ).toBe(id);
    expect(g.record().asks).toEqual([
      expect.objectContaining({
        id,
        from: tendyOf(talker),
        key: "refunds-demo",
        version: 2,
        wants: {
          kind: "look",
          what: "The refunds demo is recorded again, with sound",
          at: { kind: "link", url: "https://example.com/refunds.mp4" },
        },
      }),
    ]);
  });

  test("points at a page on the caller's board, a file or nothing, and a region holding no page of the caller's is refused", async () => {
    const g = planted();
    const talker = g.wear("talker");
    await talker.call("board.page", {
      region: "canvas",
      page: "refunds-measured",
      body: { kind: "markdown", markdown: "Hourly took 41 s at scale." },
    });
    await shown(talker, {
      key: "page",
      what: "The measurements",
      at: { kind: "page", region: "canvas" },
    });
    await shown(talker, {
      key: "file",
      what: "The report",
      at: { kind: "file", path: "/work/report.pdf" },
    });
    await shown(talker, {
      key: "none",
      what: "The refunds page is live",
      at: { kind: "none" },
    });
    expect(
      kindOf(
        await talker.call("messages.show", {
          key: "elsewhere",
          what: "Nothing",
          at: { kind: "page", region: "elsewhere" },
        }),
      ),
    ).toBe("invalid");
    expect(g.record().asks.map((one) => one.wants)).toEqual([
      {
        kind: "look",
        what: "The measurements",
        at: { kind: "page", region: "canvas" as RegionId },
      },
      {
        kind: "look",
        what: "The report",
        at: { kind: "file", path: "/work/report.pdf" },
      },
      { kind: "look", what: "The refunds page is live", at: { kind: "none" } },
    ]);
  });

  test("a look and an ask under the same key stand apart, and messages.revise never finds the look", async () => {
    const g = planted();
    const talker = g.wear("talker");
    await shown(talker, { ...DEMO, key: ASKING.key });
    expect(
      kindOf(
        await talker.call("messages.revise", {
          ...ASKING,
          change: "weekly now",
        }),
      ),
    ).toBe("invalid");
    await raise(talker);
    expect(g.record().asks.map((one) => [one.key, one.wants.kind])).toEqual([
      [ASKING.key, "look"],
      [ASKING.key, "answer"],
    ]);
  });

  test("an empty key or what, and an at whose fields do not fit its kind, are refused, and nothing is shown", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const inputs: readonly Json[] = [
      { ...DEMO, key: " " },
      { ...DEMO, what: "" },
      { ...DEMO, at: { kind: "link" } },
      { ...DEMO, at: { kind: "link", url: " " } },
      { ...DEMO, at: { kind: "link", path: "/work/report.pdf" } },
      {
        ...DEMO,
        at: { kind: "page", region: "canvas", url: "https://example.com" },
      },
      { ...DEMO, at: { kind: "none", region: "canvas" } },
    ];
    for (const input of inputs)
      expect(kindOf(await talker.call("messages.show", input))).toBe("invalid");
    expect(g.record().asks).toEqual([]);
  });

  test("a link Tend will not open is refused, and nothing is shown", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const answers: string[] = [];
    for (const url of [
      "javascript:alert(1)",
      "file:///etc/hosts",
      "data:text/html,x",
    ])
      answers.push(
        kindOf(
          await talker.call("messages.show", {
            ...DEMO,
            at: { kind: "link", url },
          }),
        ),
      );
    expect([answers, g.record().asks]).toEqual([
      ["invalid", "invalid", "invalid"],
      [],
    ]);
  });

  test("the caller withdraws its look by the id it answered, once", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const id = await shown(talker);
    expect(
      await talker.call("messages.withdraw", {
        ask: id,
        why: "the demo moved",
        answeredElsewhere: null,
      }),
    ).toEqual(done("withdrawn", id));
    expect(
      kindOf(
        await talker.call("messages.withdraw", {
          ask: id,
          why: "again",
          answeredElsewhere: null,
        }),
      ),
    ).toBe("gone");
  });
});

describe("messages.withdraw", () => {
  test("withdraws the caller's own ask, once", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const id = await raise(talker);
    expect(
      await talker.call("messages.withdraw", {
        ask: id,
        why: "found it in the docs",
        answeredElsewhere: null,
      }),
    ).toEqual(done("withdrawn", id));
    expect(
      kindOf(
        await talker.call("messages.withdraw", {
          ask: id,
          why: "again",
          answeredElsewhere: null,
        }),
      ),
    ).toBe("gone");
    expect(g.record().closes).toEqual([]);
  });

  test("closes another Tendy's ask, its answeredElsewhere passed on in the caller's words", async () => {
    const g = planted();
    const asker = g.wear("talker");
    const closer = g.wear("talker");
    const id = await raise(asker);
    expect(
      await closer.call("messages.withdraw", {
        ask: id,
        why: "answered in the thread",
        answeredElsewhere: "Rowan said nightly",
      }),
    ).toEqual(done("closed", id));
    expect(g.record().closes).toEqual([
      {
        ask: id,
        why: "answered in the thread",
        answeredElsewhere: "Rowan said nightly",
      },
    ]);
  });

  test("closes another Tendy's stale ask with no answeredElsewhere", async () => {
    const g = planted();
    const asker = g.wear("talker");
    const id = await raise(asker);
    await g.wear("talker").call("messages.withdraw", {
      ask: id,
      why: "the PR merged",
      answeredElsewhere: null,
    });
    expect(g.record().closes).toEqual([
      { ask: id, why: "the PR merged", answeredElsewhere: null },
    ]);
  });

  test("a withdraw that leaves out answeredElsewhere, or gives it as anything but words or null, is refused and the ask stays open", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const id = await raise(talker);
    for (const input of [
      { ask: id, why: "stale" },
      { ask: id, why: "stale", answeredElsewhere: 3 },
    ] as readonly Json[])
      expect(kindOf(await talker.call("messages.withdraw", input))).toBe(
        "invalid",
      );
    expect(g.record().closes).toEqual([]);
  });

  test("an ask no one raised is refused unknown", async () => {
    const g = planted();
    expect(
      kindOf(
        await g.wear("talker").call("messages.withdraw", {
          ask: "ask-never",
          why: "x",
          answeredElsewhere: null,
        }),
      ),
    ).toBe("unknown");
  });
});

describe("admission", () => {
  test("a role that does not pick a messages call is denied by the garden, and nothing is mailed, asked or closed", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const id = await raise(talker);
    const quiet = g.wear("quiet");
    const inputs: readonly [string, Json][] = [
      ["messages.mail", { to: tendyOf(talker), body: "hi" }],
      ["messages.ask", ASKING],
      [
        "messages.revise",
        { ...ASKING, change: "Hourly was measured too slow" },
      ],
      ["messages.show", DEMO],
      ["messages.withdraw", { ask: id, why: "stale", answeredElsewhere: null }],
    ];
    for (const [call, input] of inputs) {
      const answer = await quiet.call(call, input);
      expect(answer).toEqual({
        kind: "refused",
        refusal: {
          kind: { kind: "denied" },
          why: `quiet does not pick ${call}`,
        },
      });
    }
    expect(g.record().mails).toEqual([]);
    expect(g.record().asks.length).toBe(1);
    expect(g.record().closes).toEqual([]);
  });
});

describe("its words", () => {
  test("mail names who garden.peers lists and that a Tendy above goes by its name", () => {
    expect(messages.tools.mail.says).toContain(
      "to is its name or id: `garden.peers` lists those beside and below you, and a Tendy above you goes by its name.",
    );
  });

  test("mail says to begin with the person's own words quoted, before anything of the caller's, and says it once", () => {
    expect([
      messages.tools.mail.says.includes(
        "When the words are the person's, begin with them in quotation marks, before anything of yours.",
      ),
      messages.tools.mail.says.includes("marked as theirs"),
    ]).toEqual([true, false]);
  });

  test("show is for what the person should see once finished, never left only in chat, and never for a question", () => {
    expect([
      messages.tools.show.says.includes(
        "when you finish something the person should see",
      ),
      messages.tools.show.says.includes("never only in chat"),
      messages.tools.show.says.includes("A question is never a look"),
    ]).toEqual([true, true, true]);
  });

  test("ask makes an ask of a choice the person may want otherwise, not of every choice", () => {
    expect([
      messages.tools.ask.says.startsWith(
        "Ask when only the person can answer, in one or two sentences. A choice you made that the person may want otherwise is an ask too",
      ),
      messages.tools.ask.says.includes("A choice you made without them"),
    ]).toEqual([true, false]);
  });
});

describe("messages.fyi and messages.unfyi", () => {
  const fyiPlanted = () =>
    garden({
      toolkits: [messages, board],
      roles: [
        role("teller", ["messages.fyi", "messages.unfyi"]),
        role("quiet", []),
      ],
    });

  const idOf = (answer: Answer): string => {
    if (answer.kind !== "done" || typeof answer.done.fyi !== "string")
      throw new Error(JSON.stringify(answer));
    return answer.done.fyi;
  };

  test("queues words for a Tendy named by its name or id, wakes nobody, and answers the id to take it back by", async () => {
    const g = fyiPlanted();
    const teller = g.wear("teller");
    const other = tendyOf(g.wear("quiet"));
    const name = g.roster
      .roster()
      .entries.find((entry) => entry.id === other)!.name;
    const first = idOf(
      await teller.call("messages.fyi", { to: name, body: "the shelf moved" }),
    );
    idOf(
      await teller.call("messages.fyi", {
        to: other,
        body: "the jam is labelled",
      }),
    );
    expect(
      g.record().fyis.map((one) => [one.id === first, one.to, one.body]),
    ).toEqual([
      [true, other, "the shelf moved"],
      [false, other, "the jam is labelled"],
    ]);
    expect(g.record().mails).toEqual([]);
  });

  test("its sender takes one back by its id; a second take back, and one by another Tendy, are refused", async () => {
    const g = fyiPlanted();
    const teller = g.wear("teller");
    const another = g.wear("teller");
    const other = tendyOf(g.wear("quiet"));
    const id = idOf(
      await teller.call("messages.fyi", { to: other, body: "the shelf moved" }),
    );
    const byAnother = await another.call("messages.unfyi", {
      to: other,
      fyi: id,
    });
    const bySender = await teller.call("messages.unfyi", {
      to: other,
      fyi: id,
    });
    const again = await teller.call("messages.unfyi", { to: other, fyi: id });
    expect([kindOf(byAnother), kindOf(bySender), kindOf(again)]).toEqual([
      "invalid",
      "done",
      "invalid",
    ]);
    expect(g.record().fyis).toEqual([]);
  });

  test("an empty body and an unknown Tendy are refused, and nothing is queued", async () => {
    const g = fyiPlanted();
    const teller = g.wear("teller");
    const other = tendyOf(g.wear("quiet"));
    expect([
      kindOf(await teller.call("messages.fyi", { to: other, body: "  " })),
      kindOf(
        await teller.call("messages.fyi", { to: "nobody here", body: "hi" }),
      ),
    ]).toEqual(["invalid", "unknown"]);
    expect(g.record().fyis).toEqual([]);
  });
});

describe("messages.broadcast", () => {
  const broadcastPlanted = () =>
    garden({
      toolkits: [messages, board],
      roles: [
        role("teller", ["messages.broadcast", "messages.unfyi"]),
        role("quiet", []),
      ],
    });

  const nameOf = (
    g: ReturnType<typeof broadcastPlanted>,
    tendy: TendyId,
  ): string =>
    g.roster.roster().entries.find((entry) => entry.id === tendy)!.name;

  const under = (
    g: ReturnType<typeof broadcastPlanted>,
    tendy: TendyId,
    parent: TendyId,
  ): TendyId => {
    g.roster.put({
      ...g.roster.roster().entries.find((entry) => entry.id === tendy)!,
      parent,
    });
    return tendy;
  };

  const family = () => {
    const g = broadcastPlanted();
    const teller = g.wear("teller");
    const own = tendyOf(teller);
    const first = under(g, tendyOf(g.wear("quiet")), own);
    const second = under(g, tendyOf(g.wear("quiet")), own);
    const deeper = under(g, tendyOf(g.wear("quiet")), first);
    const beside = tendyOf(g.wear("quiet"));
    const home = g.roster.roster().entries[0]!;
    g.roster.put({
      ...home,
      id: "t-helper" as TendyId,
      name: "helper",
      role: "quiet" as never,
      parent: own,
      helping: "board" as never,
    });
    return { g, teller, first, second, deeper, beside };
  };

  test("as mail, wakes each Tendy one level down in the caller's garden with the same words, and names who got it", async () => {
    const { g, teller, first, second } = family();
    const answer = await teller.call("messages.broadcast", {
      body: "the release is cut",
      as: "mail",
    });
    expect(answer).toEqual(
      doneAll({ mailed: [nameOf(g, first), nameOf(g, second)] }),
    );
    expect(g.record().mails).toEqual([
      { by: teller.caller.who, to: first, body: "the release is cut" },
      { by: teller.caller.who, to: second, body: "the release is cut" },
    ]);
    expect(g.record().fyis).toEqual([]);
  });

  test("as fyi, queues one fyi for each Tendy one level down and answers each one's id, by which messages.unfyi takes that one back", async () => {
    const { g, teller, first, second } = family();
    const answer = await teller.call("messages.broadcast", {
      body: "the shelf moved",
      as: "fyi",
    });
    const told = g.record().fyis;
    expect(told.map((one) => [one.to, one.body])).toEqual([
      [first, "the shelf moved"],
      [second, "the shelf moved"],
    ]);
    expect(answer).toEqual(
      doneAll({
        fyis: [
          { to: nameOf(g, first), fyi: told[0]!.id },
          { to: nameOf(g, second), fyi: told[1]!.id },
        ],
      }),
    );
    expect(g.record().mails).toEqual([]);
    expect(
      kindOf(
        await teller.call("messages.unfyi", {
          to: nameOf(g, first),
          fyi: told[0]!.id,
        }),
      ),
    ).toBe("done");
    expect(g.record().fyis.map((one) => one.to)).toEqual([second]);
  });

  test("a Tendy whose delivery is refused is named with why, while the others still get it", async () => {
    const { g, teller, first, second } = family();
    g.breakOnce("mail", 0);
    const answer = await teller.call("messages.broadcast", {
      body: "the release is cut",
      as: "mail",
    });
    expect(answer).toEqual(
      doneAll({
        mailed: [nameOf(g, second)],
        unreached: [{ to: nameOf(g, first), why: expect.any(String) }],
      }),
    );
    expect(g.record().mails.map((one) => one.to)).toEqual([second]);
  });

  test("when no Tendy one level down could be reached, the broadcast is refused naming each with why", async () => {
    const g = broadcastPlanted();
    const teller = g.wear("teller");
    const only = under(g, tendyOf(g.wear("quiet")), tendyOf(teller));
    g.breakOnce("mail", 0);
    const answer = await teller.call("messages.broadcast", {
      body: "the release is cut",
      as: "mail",
    });
    expect(answer.kind === "refused" ? answer.refusal.why : "").toStartWith(
      `${nameOf(g, only)}: `,
    );
    expect(g.record().mails).toEqual([]);
  });

  test("a garden with no Tendy one level down is refused saying so, and nothing is sent", async () => {
    const g = broadcastPlanted();
    const teller = g.wear("teller");
    g.wear("quiet");
    const answer = await teller.call("messages.broadcast", {
      body: "anyone?",
      as: "fyi",
    });
    expect(kindOf(answer)).toBe("invalid");
    expect(answer.kind === "refused" ? answer.refusal.why : "").toContain(
      "no Tendy one level down",
    );
    expect([g.record().mails, g.record().fyis]).toEqual([[], []]);
  });

  test("an empty body is refused as mail and as fyi, and nothing is sent", async () => {
    const { g, teller } = family();
    for (const as of ["mail", "fyi"])
      expect(
        kindOf(await teller.call("messages.broadcast", { body: " \n", as })),
      ).toBe("invalid");
    expect([g.record().mails, g.record().fyis]).toEqual([[], []]);
  });

  test("how it is sent is required: a broadcast with no as, or another word, is refused", async () => {
    const { g, teller } = family();
    expect([
      kindOf(await teller.call("messages.broadcast", { body: "hi" })),
      kindOf(
        await teller.call("messages.broadcast", { body: "hi", as: "shout" }),
      ),
    ]).toEqual(["invalid", "invalid"]);
    expect([g.record().mails, g.record().fyis]).toEqual([[], []]);
  });
});

describe("a garden sleeping in the Backyard", () => {
  const asleep = () => {
    const g = garden({
      toolkits: [messages, board],
      roles: [
        role("teller", ["messages.mail", "messages.broadcast"]),
        role("quiet", []),
      ],
    });
    const m = g.wear("teller");
    const yard = g.wear("teller");
    const sleeping = tendyOf(g.wear("quiet"));
    const entry = g.roster.roster().entries.find((one) => one.id === sleeping)!;
    g.roster.put({
      ...entry,
      parent: tendyOf(yard),
      snooze: {
        kind: "snoozed",
        until: "2026-12-14T09:00:00.000Z" as never,
        with: sleeping,
        grewIn: tendyOf(m),
      },
    });
    return { g, m, yard, sleeping, name: entry.name };
  };

  test("hears mail and a broadcast from the Backyard's Tendy, and from the Tendy whose garden it grew in", async () => {
    const { g, m, yard, sleeping, name } = asleep();
    const sent = [
      await yard.call("messages.mail", {
        to: name,
        body: "the frost lifts Friday",
      }),
      await yard.call("messages.broadcast", {
        body: "the shed is swept",
        as: "mail",
      }),
      await m.call("messages.broadcast", {
        body: "the release is cut",
        as: "mail",
      }),
    ];
    expect(sent.map(kindOf)).toEqual(["done", "done", "done"]);
    expect(
      g
        .record()
        .mails.filter((one) => one.to === sleeping)
        .map((one) => [one.by, one.body]),
    ).toEqual([
      [yard.caller.who, "the frost lifts Friday"],
      [yard.caller.who, "the shed is swept"],
      [m.caller.who, "the release is cut"],
    ]);
  });
});

describe("work given by its number alone", () => {
  const asking = (question: string) => ({
    ...ASKING,
    questions: [{ ...QUESTION, question }],
  });
  const look = (what: string) => ({ key: "ci", what, at: { kind: "none" } });
  const why = (answer: Answer): string =>
    answer.kind === "refused" ? answer.refusal.why : answer.kind;

  test("a Tendy's ask, its change and its look are refused, saying how to name it, and raise nothing; by its title each stands", async () => {
    const g = planted();
    const talker = g.wear("talker");
    const refusals = [
      await talker.call("messages.ask", asking("Should #41 land?")),
      await talker.call("messages.show", look("The demo of SHELF-12")),
    ].map(why);
    const none = g.record().asks.length;
    const titled = asking("Should “Keep lids shut” (#41) land?");
    const asked = await talker.call("messages.ask", titled);
    const changed = await talker.call("messages.revise", {
      ...titled,
      change: "SHELF-12 landed",
    });
    const shown = await talker.call(
      "messages.show",
      look("The demo of “Shut lids” (SHELF-12)"),
    );
    expect([refusals, none, asked.kind, why(changed), shown.kind]).toEqual([
      [unnamedWords("#41"), unnamedWords("SHELF-12")],
      0,
      "queued",
      unnamedWords("SHELF-12"),
      "done",
    ]);
  });

  test("a listener's alert reaches the person as it is written, as nobody is there to write it again", async () => {
    const answers: string[] = [];
    const g = garden({
      toolkits: [messages, board],
      roles: [
        defineRole({
          id: "watcher",
          tools: ["messages.show"],
          listens: [
            {
              id: "ci",
              every: 60_000,
              when: async () => true,
              then: async (tend: Tend) => {
                const shown = await tend.call(
                  "messages.show",
                  look("PR 41 is green"),
                );
                answers.push(shown.kind);
                return { kind: "settled" };
              },
            },
          ],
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
        }),
      ],
    });
    g.wear("watcher");
    await g.advance(60_000);
    await g.acted();
    expect([answers, g.record().asks.map((one) => one.wants)]).toEqual([
      ["done"],
      [{ kind: "look", what: "PR 41 is green", at: { kind: "none" } }],
    ] as never);
  });

  test("a toolkit's own look reaches the person as it is written", async () => {
    const toolkit = defineToolkit({
      id: "watch",
      name: "Watch",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        tell: {
          says: "Shows a look.",
          input: {},
          onlyReads: false,
          calledBy: "anyone",
          call: async (tend) =>
            tend.show({
              key: "ci",
              what: "PR 41 is green",
              context: "",
              at: { kind: "none" },
            }),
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
    const g = garden({
      toolkits: [toolkit, board],
      roles: [role("teller", ["watch.tell"])],
    });
    expect((await g.wear("teller").call("watch.tell", {})).kind).toBe("done");
  });

  test("a question a Tendy draws on its board is refused too, and by its title it is raised", async () => {
    const g = gardenDescribedBy(
      { toolkits: [board], roles: [role("drawer", ["board.note"])] },
      KIT_DESCRIBER,
    );
    const drawer = g.wear("drawer");
    const drawn = (question: string) =>
      drawer.call("board.note", {
        name: "plan",
        title: "Lids",
        statements: `root = Stack("stack", [q1])\nq1 = Ask("land", ${JSON.stringify(question)}, [["Yes", "It lands.", "lean"]], "the release", "", 60, [])`,
      });
    const refused = why(await drawn("Should #41 land?"));
    const none = g.record().asks.length;
    const raised = await drawn("Should “Keep lids shut” (#41) land?");
    expect([refused, none, raised.kind, g.record().asks.length]).toEqual([
      unnamedWords("#41"),
      0,
      "queued",
      1,
    ]);
  });
});
