import { describe, expect, test } from "bun:test";

import {
  defineRole,
  defineToolkit,
  done,
  MCP_PROXY_RESULT,
  refused,
  type Answer,
  type Json,
  type Tend,
  type TendyId,
} from "tend";
import { garden, type Garden } from "tend/testing";

import { EMOJI_SEARCH_MS } from "./conversation";
import slack from "./index";
import { REPLY_LOOK_MS, WAIT_FOR_MS } from "./waits";

const role = (id: string) =>
  defineRole({
    id,
    tools: [],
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

type Message = {
  readonly ts: string;
  readonly by: string;
  readonly words: string;
  readonly under: string | null;
};

type Asked = { readonly tool: string; readonly input: Json };

const CHANNEL = "C0GARDEN01";
const ROOT = "1700000000.000100";

const block = (message: Message): string =>
  `=== Message from ${message.by} (U0${message.by.toUpperCase()}) at 2026-12-09 10:00:00 -03 === \nMessage TS: ${message.ts}\n> ${message.words}`;

const answered = (words: string): Answer =>
  done(MCP_PROXY_RESULT, {
    content: [{ type: "text", text: words }],
    isError: false,
  });

const listed = (messages: readonly Message[]): Answer =>
  answered(
    JSON.stringify({
      messages: [`Channel: #garden (${CHANNEL})`, ...messages.map(block)].join(
        "\n\n",
      ),
      pagination_info: "",
    }),
  );

const pretendSlack = (g: Garden, emoji: readonly string[] | null) => {
  const messages: Message[] = [
    {
      ts: ROOT,
      by: "ana",
      words: "Is the release still on for Friday?",
      under: null,
    },
    {
      ts: "1700000000.000200",
      by: "ben",
      words: "I think so, checking.",
      under: ROOT,
    },
  ];
  const asked: Asked[] = [];
  let onSearch: () => Promise<void> = async () => {};
  let linksWhatItSent = true;
  const stamp = (): string =>
    `1700000000.${String((messages.length + 1) * 100).padStart(6, "0")}`;
  const say = (by: string, words: string, under: string | null): string => {
    const ts = stamp();
    messages.push({ ts, by, words, under });
    return ts;
  };
  g.proxying(async (_toolkit, tool, input) => {
    asked.push({ tool, input });
    const given = input as { readonly [name: string]: Json };
    if (tool === "slack_read_channel")
      return listed(messages.filter((one) => one.under === null).reverse());
    if (tool === "slack_read_thread")
      return listed(
        messages.filter(
          (one) =>
            one.ts === given["message_ts"] || one.under === given["message_ts"],
        ),
      );
    if (tool === "slack_search_emojis") await onSearch();
    if (tool === "slack_search_emojis" && emoji !== null)
      return answered(
        JSON.stringify({
          results: `Found ${emoji.length} custom emojis matching "tendy":\n${emoji.map((name) => `:${name}:`).join(", ")}`,
        }),
      );
    if (tool !== "slack_send_message")
      return refused("invalid", `the pretend Slack has no ${tool}`);
    const ts = say(
      "moss",
      String(given["message"]),
      typeof given["thread_ts"] === "string" ? given["thread_ts"] : null,
    );
    return answered(
      JSON.stringify(
        linksWhatItSent
          ? {
              message_link: `https://garden.slack.com/archives/${CHANNEL}/p${ts.replace(".", "")}`,
            }
          : {},
      ),
    );
  });
  return {
    say,
    asked,
    linksNothing: (): void => {
      linksWhatItSent = false;
    },
    whenSearched: (then: () => void): void => {
      onSearch = async () => then();
    },
    neverSearched: (): Promise<void> => {
      const { promise, resolve } = Promise.withResolvers<void>();
      onSearch = () => {
        resolve();
        return new Promise(() => {});
      };
      return promise;
    },
    sent: (): readonly string[] =>
      messages.filter((one) => one.by === "moss").map((one) => one.words),
  };
};

const planted = (emoji: readonly string[] | null = []) => {
  const g = garden({ toolkits: [slack], roles: [role("builder")] });
  const moss = g.wear("builder");
  return { g, moss, slack: pretendSlack(g, emoji) };
};

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy");
  return tend.caller.who.tendy;
};

const inThread = (message: string, needsReply: boolean): Json => ({
  channel_id: CHANNEL,
  where: { kind: "thread", ts: ROOT, reply_broadcast: false },
  message,
  needs_reply: needsReply,
});

const atTop = (message: string, needsReply: boolean): Json => ({
  channel_id: CHANNEL,
  where: { kind: "channel" },
  message,
  needs_reply: needsReply,
});

const FIRST_PAGE = { limit: null, oldest: null, latest: null, cursor: null };

const send = (tend: Tend, input: Json): Promise<Answer> =>
  tend.call("slack.send_message", input);

const whyOf = (answer: Answer): string =>
  answer.kind === "refused"
    ? answer.refusal.why
    : `not refused: ${JSON.stringify(answer)}`;

const sinceOf = (answer: Answer): Json =>
  answer.kind === "done"
    ? (answer.done["since"] ?? null)
    : `not done: ${JSON.stringify(answer)}`;

const mailTo = (g: Garden, tend: Tend): readonly string[] =>
  g
    .record()
    .mails.filter((one) => one.to === idOf(tend))
    .map((one) => one.body);

const waitKey = (tendy: TendyId): string => `wait:${tendy}:${CHANNEL}:${ROOT}`;

const look = async (g: Garden, ms: number): Promise<void> => {
  await g.advance(ms);
  await g.acted();
};

describe("the Slack toolkit over Slack's MCP server", () => {
  test("redefines the server at mcp.slack.com: its send and its two reads are this toolkit's", () => {
    expect(slack.redefines).toEqual({
      host: "mcp.slack.com",
      tools: {
        slack_send_message: { kind: "changed", to: "slack.send_message" },
        slack_read_channel: { kind: "changed", to: "slack.read_channel" },
        slack_read_thread: { kind: "changed", to: "slack.read_thread" },
      },
    } as unknown as typeof slack.redefines);
  });
});

describe("a Tendy sending to Slack", () => {
  test("is refused while the thread and the channel hold messages it was not shown, and the refusal carries them", async () => {
    const { moss, slack: pretend } = planted();
    const answer = await send(moss, inThread("Yes, Friday.", false));
    const why = whyOf(answer);
    expect([
      answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind,
      pretend.sent(),
      why.includes("> Is the release still on for Friday?"),
      why.includes("> I think so, checking."),
      why.startsWith(
        "Not sent: the Slack thread 1700000000.000100 of C0GARDEN01 has something you were not shown.",
      ),
    ]).toEqual(["gone", [], true, true, true]);
  });

  test("goes out once it was shown them, and answers with its own message as what is new since", async () => {
    const { moss, slack: pretend } = planted();
    await send(moss, inThread("Yes, Friday.", false));
    const answer = await send(moss, inThread("Yes, Friday.", false));
    const since = sinceOf(answer);
    expect([
      answer.kind,
      pretend.sent(),
      Array.isArray(since) &&
        since.length === 1 &&
        String(since[0]).includes("> 🌱 Tendy: Yes, Friday."),
    ]).toEqual(["done", ["🌱 Tendy: Yes, Friday."], true]);
  });

  test("is held back by a message that came after it read, and is shown only that message", async () => {
    const { moss, slack: pretend } = planted();
    await send(moss, inThread("Yes, Friday.", false));
    pretend.say("ana", "Wait, it moved to Monday.", ROOT);
    const why = whyOf(await send(moss, inThread("Yes, Friday.", false)));
    expect([
      pretend.sent(),
      why.startsWith("Not sent:"),
      why.includes("> Wait, it moved to Monday."),
      why.includes("checking"),
    ]).toEqual([[], true, true, false]);
  });

  test("is held back by a new message in the channel when it writes in a thread", async () => {
    const { moss, slack: pretend } = planted();
    await send(moss, inThread("Yes, Friday.", false));
    pretend.say("ana", "Heads up: the release is cancelled.", null);
    const why = whyOf(await send(moss, inThread("Yes, Friday.", false)));
    expect([
      pretend.sent(),
      why.includes("In the channel:"),
      why.includes("> Heads up: the release is cancelled."),
    ]).toEqual([[], true, true]);
  });

  test("goes straight out after it read the thread and the channel with this toolkit's reads", async () => {
    const { moss, slack: pretend } = planted();
    const thread = await moss.call("slack.read_thread", {
      channel_id: CHANNEL,
      message_ts: ROOT,
      ...FIRST_PAGE,
    });
    const channel = await moss.call("slack.read_channel", {
      channel_id: CHANNEL,
      ...FIRST_PAGE,
    });
    const answer = await send(moss, inThread("Yes, Friday.", false));
    expect([
      thread.kind === "done" && Object.keys(thread.done),
      channel.kind,
      answer.kind,
      pretend.sent(),
    ]).toEqual([
      [MCP_PROXY_RESULT],
      "done",
      "done",
      ["🌱 Tendy: Yes, Friday."],
    ]);
  });

  test("reads the thread and the channel in full detail, whatever it asked for", async () => {
    const { moss, slack: pretend } = planted();
    await send(moss, inThread("Yes, Friday.", false));
    expect(pretend.asked).toEqual([
      { tool: "slack_search_emojis", input: { query: "tendy" } },
      {
        tool: "slack_read_thread",
        input: {
          channel_id: CHANNEL,
          message_ts: ROOT,
          response_format: "detailed",
        },
      },
      {
        tool: "slack_read_channel",
        input: { channel_id: CHANNEL, limit: 15, response_format: "detailed" },
      },
    ]);
  });

  test("hands Slack the thread and reply_broadcast the where names, and a where left out or half said is refused with nothing sent", async () => {
    const { moss, slack: pretend } = planted();
    const unsaid: readonly Json[] = [
      { channel_id: CHANNEL, message: "Hi.", needs_reply: false },
      {
        channel_id: CHANNEL,
        where: { kind: "thread", ts: ROOT },
        message: "Hi.",
        needs_reply: false,
      },
      {
        channel_id: CHANNEL,
        thread_ts: ROOT,
        message: "Hi.",
        needs_reply: false,
      },
    ];
    const refusals = await Promise.all(
      unsaid.map(async (input) => {
        const answer = await send(moss, input);
        return answer.kind === "refused"
          ? answer.refusal.kind.kind
          : answer.kind;
      }),
    );
    await send(moss, inThread("Yes, Friday.", false));
    await send(moss, {
      channel_id: CHANNEL,
      where: { kind: "thread", ts: ROOT, reply_broadcast: true },
      message: "Yes, Friday.",
      needs_reply: false,
    });
    expect([
      refusals,
      pretend.asked
        .filter((one) => one.tool === "slack_send_message")
        .map((one) => one.input),
    ]).toEqual([
      ["invalid", "invalid", "invalid"],
      [
        {
          channel_id: CHANNEL,
          message: "🌱 Tendy: Yes, Friday.",
          thread_ts: ROOT,
          reply_broadcast: true,
        },
      ],
    ]);
  });

  test("reads hand Slack only the page bounds that are not null, and a bound left out is refused", async () => {
    const { moss, slack: pretend } = planted();
    await moss.call("slack.read_channel", {
      channel_id: CHANNEL,
      ...FIRST_PAGE,
      limit: 5,
      cursor: "next",
    });
    const unsaid = await moss.call("slack.read_channel", {
      channel_id: CHANNEL,
      limit: 5,
    });
    expect([
      pretend.asked.map((one) => one.input),
      unsaid.kind === "refused" ? unsaid.refusal.kind.kind : unsaid.kind,
    ]).toEqual([
      [
        {
          channel_id: CHANNEL,
          limit: 5,
          cursor: "next",
          response_format: "detailed",
        },
      ],
      "invalid",
    ]);
  });

  test("is refused in Slack's own words when Slack cannot be read, and nothing is sent", async () => {
    const g = garden({ toolkits: [slack], roles: [role("builder")] });
    const answer = await send(g.wear("builder"), atTop("Hello.", false));
    expect(whyOf(answer)).toContain("this garden has none");
  });
});

describe("the opening and the emoji of a message sent to Slack", () => {
  const HERE_AND_PARTY = ["tendy-here", "tendy-party"];

  const sending = async (
    emoji: readonly string[] | null,
    input: Json,
  ): Promise<{ readonly sent: string | undefined; readonly leftOut: Json }> => {
    const { moss, slack: pretend } = planted(emoji);
    await send(moss, input);
    const answer = await send(moss, input);
    return {
      sent: pretend.sent().at(-1),
      leftOut:
        answer.kind === "done" ? (answer.done["left_out"] ?? null) : null,
    };
  };

  test("opens with Tendy's own drawing where the workspace has it, an answer and a message of its own each their way", async () => {
    expect([
      await sending(HERE_AND_PARTY, inThread("It is live!", false)),
      await sending(HERE_AND_PARTY, atTop("It is live!", false)),
    ]).toEqual([
      { sent: ":tendy-here: Tendy: It is live!", leftOut: null },
      { sent: ":tendy-here: Tendy here. It is live!", leftOut: null },
    ]);
  });

  test("opens with the sprout where the workspace has no such drawing, or cannot say", async () => {
    expect([
      (await sending([], inThread("It is live!", false))).sent,
      (await sending(null, inThread("It is live!", false))).sent,
    ]).toEqual(["🌱 Tendy: It is live!", "🌱 Tendy: It is live!"]);
  });

  test("an opening the Tendy wrote itself stays its own and only takes the workspace's mark", async () => {
    const opened = [
      "🌱 Tendy here, for Moss. Hi!",
      ":seedling: Tendy: Hi!",
      ":tendy-here: Tendy: Hi!",
      "Tendy here. Hi!",
    ];
    const sent = await Promise.all(
      opened.map(
        async (words) =>
          (await sending(HERE_AND_PARTY, inThread(words, false))).sent,
      ),
    );
    expect(sent).toEqual([
      ":tendy-here: Tendy here, for Moss. Hi!",
      ":tendy-here: Tendy: Hi!",
      ":tendy-here: Tendy: Hi!",
      ":tendy-here: Tendy here. Hi!",
    ]);
  });

  test("an opening written another way, in bold, under another drawing or as a mark alone, never becomes two", async () => {
    const opened = [
      "Tendy here! Hi",
      "🌱 Tendy here - hi",
      "🌱 *Tendy:* Hi",
      "**Tendy here.** Hi",
      ":tendy-party: Tendy: Hi",
      ":tendy-here: Hi Moss",
      ":tendy-party: Hi Moss",
      "Tendy here's the list",
      "Tendy's list is up",
    ];
    const sent = await Promise.all(
      opened.map(
        async (words) =>
          (await sending(HERE_AND_PARTY, inThread(words, false))).sent,
      ),
    );
    expect(sent).toEqual([
      ":tendy-here: Tendy here! Hi",
      ":tendy-here: Tendy here - hi",
      ":tendy-here: Tendy: Hi",
      ":tendy-here: Tendy here. Hi",
      ":tendy-here: Tendy: Hi",
      ":tendy-here: Tendy: Hi Moss",
      ":tendy-here: Tendy: :tendy-party: Hi Moss",
      ":tendy-here: Tendy: Tendy here's the list",
      ":tendy-here: Tendy: Tendy's list is up",
    ]);
  });

  test("leaves out one of Tendy's emoji the workspace lacks and says so, and keeps every other", async () => {
    expect(
      await sending(
        HERE_AND_PARTY,
        inThread(
          "Shipped :tendy-shipit: today! :tendy-party: :white_check_mark:",
          false,
        ),
      ),
    ).toEqual({
      sent: ":tendy-here: Tendy: Shipped today! :tendy-party: :white_check_mark:",
      leftOut: "this Slack workspace has no :tendy-shipit:",
    });
  });

  test("a message that starts with a list or a quote starts on a line of its own", async () => {
    expect([
      (await sending([], atTop("- one\n- two", false))).sent,
      (await sending([], atTop("> quoted\nYes.", false))).sent,
      (await sending([], atTop("<@U0ANA> hi\n\nMore.", false))).sent,
    ]).toEqual([
      "🌱 Tendy here.\n\n- one\n- two",
      "🌱 Tendy here.\n\n> quoted\nYes.",
      "🌱 Tendy here. <@U0ANA> hi\n\nMore.",
    ]);
  });

  test("an emoji name in code or in a link stays as written, whatever the workspace has", async () => {
    const written = [
      "Run `echo :tendy-foo:` once.",
      "```\n:tendy-foo:\n```",
      "See https://garden.example/a:tendy-foo:b today.",
      "See <https://garden.example/a:tendy-foo:b|the page>.",
    ];
    const sent = await Promise.all(
      written.map((words) => sending([], inThread(words, false))),
    );
    expect(sent).toEqual([
      { sent: `🌱 Tendy: ${written[0]}`, leftOut: null },
      { sent: `🌱 Tendy:\n\n${written[1]}`, leftOut: null },
      { sent: `🌱 Tendy: ${written[2]}`, leftOut: null },
      { sent: `🌱 Tendy: ${written[3]}`, leftOut: null },
    ]);
  });

  test("when Slack cannot say which emoji it has, the answer says that, not that the workspace lacks them", async () => {
    expect(
      await sending(null, inThread("It is live! :tendy-party:", false)),
    ).toEqual({
      sent: "🌱 Tendy: It is live!",
      leftOut:
        "Tend could not look up this Slack workspace's emoji, so it took out :tendy-party:",
    });
  });

  test("a message with nothing left beside its opening is refused and not sent", async () => {
    const answers = await Promise.all(
      [":tendy-foo:", "🌱 Tendy here.", "  "].map(async (words) => {
        const { moss, slack: pretend } = planted([]);
        await send(moss, inThread("Hi.", false));
        const answer = await send(moss, inThread(words, false));
        return [
          answer.kind === "refused" && answer.refusal.kind.kind,
          pretend.sent(),
        ];
      }),
    );
    expect(answers).toEqual([
      ["invalid", []],
      ["invalid", []],
      ["invalid", []],
    ]);
  });

  test("a message longer than Slack takes is refused in words before anything is read or sent, and the longest it takes goes out", async () => {
    const { moss, slack: pretend } = planted([]);
    await send(moss, inThread("Hi.", false));
    const asked = pretend.asked.length;
    const why = whyOf(await send(moss, inThread("*_".repeat(16_000), false)));
    expect([why, pretend.asked.length - asked]).toEqual([
      "Not sent: the message is 32000 characters, and Slack takes 12000 at most. Shorten it, or send it in parts.",
      0,
    ]);
    const longest = "a".repeat(12_000 - "🌱 Tendy: ".length);
    expect([
      (await send(moss, inThread(`${longest}a`, false))).kind,
      (await send(moss, inThread(longest, false))).kind,
      pretend.sent(),
    ]).toEqual(["refused", "done", [`🌱 Tendy: ${longest}`]]);
  });

  test("a message that arrives while Tend looks up the emoji still holds the send back", async () => {
    const { moss, slack: pretend } = planted(HERE_AND_PARTY);
    await send(moss, inThread("Yes, Friday.", false));
    pretend.whenSearched(() => {
      pretend.say("ana", "Wait, it moved to Monday.", ROOT);
    });
    const why = whyOf(await send(moss, inThread("Yes, Friday.", false)));
    expect([
      pretend.sent(),
      why.includes("> Wait, it moved to Monday."),
    ]).toEqual([[], true]);
  });

  test("an emoji search that never answers holds a message up for a few seconds, not for good", async () => {
    const { g, moss, slack: pretend } = planted(HERE_AND_PARTY);
    await send(moss, inThread("It is live!", false));
    const searched = pretend.neverSearched();
    const sent = send(moss, inThread("It is live!", false));
    await searched;
    g.clock.advance(EMOJI_SEARCH_MS);
    expect([(await sent).kind, pretend.sent()]).toEqual([
      "done",
      ["🌱 Tendy: It is live!"],
    ]);
  });

  test("an opening the Tendy wrote keeps the line break, the list, the code and the bold that follow it", async () => {
    const pairs = [
      ["🌱 Tendy here.\n\n- a\n- b", "🌱 Tendy here.\n\n- a\n- b"],
      ["🌱 Tendy here.\n```\nx\n```", "🌱 Tendy here.\n```\nx\n```"],
      ["🌱 Tendy: a - b", "🌱 Tendy: a - b"],
      ["*Tendy: bold line* rest", "🌱 Tendy: *bold line* rest"],
      ["Tendy here: x", "🌱 Tendy here: x"],
      ["_🌱 Tendy here._ done", "🌱 Tendy here. done"],
      ["Hi! Tendy here. Done.", "🌱 Hi! Tendy here. Done."],
      [
        "Hey Moss, tendy here is broken",
        "🌱 Tendy: Hey Moss, tendy here is broken",
      ],
    ] as const;
    const sent = await Promise.all(
      pairs.map(
        async ([words]) => (await sending([], inThread(words, false))).sent,
      ),
    );
    expect(sent).toEqual(pairs.map(([, shown]) => shown));
  });

  test("a greeting, a mention or a person named beside the opening still leaves one", async () => {
    const sent = await Promise.all(
      [
        "Hi Moss, Tendy here. It is live!",
        "🌱 Tendy, on behalf of Moss: hi",
        "<@U1> 🌱 Tendy: hi",
      ].map(async (words) => (await sending([], inThread(words, false))).sent),
    );
    expect(sent).toEqual([
      "🌱 Hi Moss, Tendy here. It is live!",
      "🌱 Tendy, on behalf of Moss: hi",
      "🌱 Tendy: <@U1> hi",
    ]);
  });
});

describe("a Tendy whose message needs a reply", () => {
  const asking = async () => {
    const planting = planted();
    await send(planting.moss, inThread("Can you confirm Friday?", true));
    const answer = await send(
      planting.moss,
      inThread("Can you confirm Friday?", true),
    );
    return { ...planting, answer };
  };

  test("is told it will be mailed, and is mailed the reply when one comes in the thread", async () => {
    const { g, moss, slack: pretend, answer } = await asking();
    await look(g, REPLY_LOOK_MS);
    const before = mailTo(g, moss);
    pretend.say("ana", "Confirmed, Friday.", ROOT);
    await look(g, REPLY_LOOK_MS);
    const mail = mailTo(g, moss);
    expect([
      answer.kind === "done" && typeof answer.done["waiting"],
      before,
      mail.length,
      mail[0]?.includes("> Confirmed, Friday."),
      mail[0]?.includes("You are no longer waiting"),
    ]).toEqual(["string", [], 1, true, true]);
  });

  test("rests on the reply for as long as it waits, which excuses its result and no work another toolkit gave it, until the letter that ends the wait", async () => {
    const { g, moss, slack: pretend } = await asking();
    const promised = () =>
      g.promised(idOf(moss)).map((one) => [one.words, one.excuses]);
    const resting = promised();
    pretend.say("ben", "Unrelated: lunch at noon.", null);
    await look(g, REPLY_LOOK_MS);
    const still = promised();
    pretend.say("ana", "Confirmed, Friday.", ROOT);
    await look(g, REPLY_LOOK_MS);
    const waits = [["a reply in Slack", "result"]];
    expect([resting, still, promised(), mailTo(g, moss).length]).toEqual([
      waits,
      waits,
      [],
      2,
    ]);
  });

  test("stops waiting once the thread answered: a later message there mails nothing", async () => {
    const { g, moss, slack: pretend } = await asking();
    pretend.say("ana", "Confirmed, Friday.", ROOT);
    await look(g, REPLY_LOOK_MS);
    pretend.say("ben", "Great.", ROOT);
    await look(g, REPLY_LOOK_MS);
    expect(mailTo(g, moss).length).toBe(1);
  });

  test("is mailed what is new in the channel too, and goes on waiting for the thread", async () => {
    const { g, moss, slack: pretend } = await asking();
    pretend.say("ben", "Unrelated: lunch at noon.", null);
    await look(g, REPLY_LOOK_MS);
    pretend.say("ana", "Confirmed, Friday.", ROOT);
    await look(g, REPLY_LOOK_MS);
    const mail = mailTo(g, moss);
    expect([
      mail.length,
      mail[0]?.includes("> Unrelated: lunch at noon."),
      mail[0]?.includes("You are still waiting"),
      mail[1]?.includes("> Confirmed, Friday."),
    ]).toEqual([2, true, true, true]);
  });

  test("can send the reply's answer straight away: what it was mailed counts as shown", async () => {
    const { g, moss, slack: pretend } = await asking();
    pretend.say("ana", "Confirmed, Friday.", ROOT);
    await look(g, REPLY_LOOK_MS);
    const answer = await send(moss, inThread("Thank you!", false));
    expect([answer.kind, pretend.sent().at(-1)]).toEqual([
      "done",
      "🌱 Tendy: Thank you!",
    ]);
  });

  test("at the top of a channel waits on the thread under its own message", async () => {
    const { g, moss, slack: pretend } = planted();
    await send(moss, atTop("Who can review the release notes?", true));
    await send(moss, atTop("Who can review the release notes?", true));
    const own = pretend.asked
      .filter((one) => one.tool === "slack_read_thread")
      .at(-1)?.input as { readonly message_ts: string };
    pretend.say("ana", "I can.", own.message_ts);
    await look(g, REPLY_LOOK_MS);
    const mail = mailTo(g, moss);
    expect([
      mail.length,
      mail[0]?.includes("> I can."),
      mail[0]?.includes("You are no longer waiting"),
    ]).toEqual([1, true, true]);
  });

  test("is told once when nobody replied in a day, and stops waiting", async () => {
    const { g, moss } = await asking();
    await look(g, WAIT_FOR_MS);
    await look(g, REPLY_LOOK_MS);
    const mail = mailTo(g, moss);
    expect([
      mail.length,
      mail[0]?.includes("Nobody has replied in a day"),
      mail[0]?.includes("You are no longer waiting"),
      g.promised(idOf(moss)),
    ]).toEqual([1, true, true, []]);
  });

  test("is told which channel nobody wrote in for a day, where Slack never said which message it had sent", async () => {
    const { g, moss, slack: pretend } = planted();
    pretend.linksNothing();
    await send(moss, atTop("Who can review the release notes?", true));
    await send(moss, atTop("Who can review the release notes?", true));
    await look(g, WAIT_FOR_MS);
    expect([mailTo(g, moss), g.promised(idOf(moss))]).toEqual([
      [
        `Nobody has replied in a day in the Slack channel ${CHANNEL}.\n\nYou are no longer waiting there. Read it, and decide what to do next.`,
      ],
      [],
    ]);
  });

  const REST = 7 * WAIT_FOR_MS;

  // Slack, with two tools that change what is kept under it.
  const tampered = async () => {
    const tampering = defineToolkit({
      id: "slack",
      name: "Slack",
      needs: "Nothing.",
      jobs: [],
      settings: [],
      secrets: [],
      words: {},
      publishes: {},
      base: "withProgramTools",
      supervises: null,
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
      tools: {
        keep: {
          says: "Keeps a wait as Tend 0.0.25 kept it, with no promise.",
          input: {},
          onlyReads: false,
          calledBy: "anyone",
          call: async (tend) => {
            await tend.store.put(waitKey(idOf(tend)), {
              channel: CHANNEL,
              thread: ROOT,
              since: tend.world.clock.now(),
            });
            return done("kept", true);
          },
        },
        cut: {
          says: "Ends the promise and leaves the wait.",
          input: {},
          onlyReads: false,
          calledBy: "anyone",
          call: async (tend) =>
            tend.unpromise(idOf(tend), waitKey(idOf(tend)), null),
        },
      },
      listens: [],
    });
    const g = garden({
      toolkits: [{ ...slack, tools: { ...tampering.tools, ...slack.tools } }],
      roles: [role("builder")],
    });
    const moss = g.wear("builder");
    const pretend = pretendSlack(g, null);
    await send(moss, inThread("Can you confirm Friday?", true));
    return { g, moss, slack: pretend };
  };

  test("a wait kept by Tend 0.0.25 rests from the first look, until the same time however often Tend looks", async () => {
    const { g, moss } = await tampered();
    await moss.call("slack.keep", {});
    const since = moss.world.clock.now();
    const before = g.promised(idOf(moss));
    await look(g, REPLY_LOOK_MS);
    const rests = g.promised(idOf(moss));
    await look(g, REPLY_LOOK_MS);
    expect([
      before,
      rests.map((one) => [one.words, Date.parse(one.until) - since]),
      g.promised(idOf(moss)),
    ]).toEqual([[], [["a reply in Slack", REST]], rests]);
  });

  test("a rest that was cut short comes back at the next look, while it still waits", async () => {
    const { g, moss } = await tampered();
    await send(moss, inThread("Can you confirm Friday?", true));
    const rests = g.promised(idOf(moss));
    await moss.call("slack.cut", {});
    const cut = g.promised(idOf(moss));
    await look(g, REPLY_LOOK_MS);
    expect([rests.length, cut, g.promised(idOf(moss))]).toEqual([1, [], rests]);
  });

  test("a reply that came while the machine was off for more than a day wins: it still rests at the start, and the one letter carries the reply and not that nobody replied", async () => {
    const { g, moss, slack: pretend } = await asking();
    pretend.say("ana", "Confirmed, Friday.", ROOT);
    g.clock.advance(3 * WAIT_FOR_MS);
    const [rest] = g.promised(idOf(moss));
    const holds = Date.parse(rest!.until) > g.clock.now();
    await look(g, REPLY_LOOK_MS);
    const mail = mailTo(g, moss);
    expect([
      holds,
      mail.length,
      mail[0]?.includes("> Confirmed, Friday."),
      mail[0]?.includes("Nobody has replied"),
      mail[0]?.includes("You are no longer waiting"),
      g.promised(idOf(moss)),
    ]).toEqual([true, 1, true, false, true, []]);
  });

  test("a wait past its day rests no longer while Slack cannot be read", async () => {
    const { g, moss } = await asking();
    g.proxying(async () => refused("unreachable", "Slack is away"));
    await look(g, REPLY_LOOK_MS);
    const waiting = g.promised(idOf(moss)).length;
    g.clock.advance(WAIT_FOR_MS);
    await look(g, REPLY_LOOK_MS);
    expect([waiting, g.promised(idOf(moss)), mailTo(g, moss)]).toEqual([
      1,
      [],
      [],
    ]);
  });

  test("is mailed nothing when its message needed no reply", async () => {
    const { g, moss, slack: pretend } = planted();
    await send(moss, inThread("Yes, Friday.", false));
    await send(moss, inThread("Yes, Friday.", false));
    pretend.say("ana", "Thanks.", ROOT);
    await look(g, REPLY_LOOK_MS);
    expect(mailTo(g, moss)).toEqual([]);
  });
});

describe("a Tendy watching a Slack thread or channel it did not write in", () => {
  const watched = { channel_id: CHANNEL, where: { kind: "thread", ts: ROOT } };

  const watching = async () => {
    const planting = planted();
    const answer = await planting.moss.call("slack.watch", watched);
    return { ...planting, answer };
  };

  test("is answered with what is there now, and is mailed only what comes after", async () => {
    const { g, moss, answer } = await watching();
    await look(g, REPLY_LOOK_MS);
    const since = sinceOf(answer);
    const shown = JSON.stringify(since);
    expect([
      answer.kind === "done" && typeof answer.done["watching"],
      shown.includes("> Is the release still on for Friday?"),
      shown.includes("> I think so, checking."),
      mailTo(g, moss),
    ]).toEqual(["string", true, true, []]);
  });

  test("is mailed each new reply in the thread and goes on watching", async () => {
    const { g, moss, slack: pretend } = await watching();
    pretend.say("ana", "Moved to Monday.", ROOT);
    await look(g, REPLY_LOOK_MS);
    pretend.say("ben", "Monday works.", ROOT);
    await look(g, REPLY_LOOK_MS);
    const mail = mailTo(g, moss);
    expect([
      mail.length,
      mail[0]?.includes("> Moved to Monday."),
      mail[1]?.includes("> Monday works."),
      mail[1]?.includes("> Moved to Monday."),
      mail[1]?.includes("You still watch"),
    ]).toEqual([2, true, true, false, true]);
  });

  test("is mailed what is new in the channel of a thread it watches", async () => {
    const { g, moss, slack: pretend } = await watching();
    pretend.say("ben", "Heads up: freeze starts today.", null);
    await look(g, REPLY_LOOK_MS);
    expect(
      mailTo(g, moss)[0]?.includes("> Heads up: freeze starts today."),
    ).toBe(true);
  });

  test("still watches after a day with nothing new", async () => {
    const { g, moss, slack: pretend } = await watching();
    await look(g, WAIT_FOR_MS);
    pretend.say("ana", "Back on Friday after all.", ROOT);
    await look(g, REPLY_LOOK_MS);
    const mail = mailTo(g, moss);
    expect([
      mail.length,
      mail[0]?.includes("> Back on Friday after all."),
    ]).toEqual([1, true]);
  });

  test("is mailed nothing once it unwatched, and unwatching a place it does not watch is refused", async () => {
    const { g, moss, slack: pretend } = await watching();
    const stopped = await moss.call("slack.unwatch", watched);
    pretend.say("ana", "Moved to Monday.", ROOT);
    await look(g, REPLY_LOOK_MS);
    const again = await moss.call("slack.unwatch", watched);
    expect([stopped.kind, mailTo(g, moss), whyOf(again)]).toEqual([
      "done",
      [],
      "you do not watch the Slack thread 1700000000.000100 of C0GARDEN01",
    ]);
  });

  test("a watch with no where is refused and watches nothing", async () => {
    const { g, moss, slack: pretend } = planted();
    const answer = await moss.call("slack.watch", { channel_id: CHANNEL });
    pretend.say("ben", "Release notes are up.", null);
    await look(g, REPLY_LOOK_MS);
    expect([
      answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind,
      mailTo(g, moss),
    ]).toEqual(["invalid", []]);
  });

  test("watches a whole channel when where is the channel", async () => {
    const { g, moss, slack: pretend } = planted();
    await moss.call("slack.watch", {
      channel_id: CHANNEL,
      where: { kind: "channel" },
    });
    pretend.say("ben", "Release notes are up.", null);
    await look(g, REPLY_LOOK_MS);
    expect(mailTo(g, moss)[0]?.includes("> Release notes are up.")).toBe(true);
  });
});
