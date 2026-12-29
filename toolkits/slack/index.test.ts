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
import { LETTERS_APART_MS, REPLY_LOOK_MS, WAIT_FOR_MS } from "./waits";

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
const furtherBack = (oldest: string): string =>
  `Tend read only the latest 15 messages of the channel, so there may be an answer further back. slack.read_channel with oldest "${oldest}" reads the rest, and its cursor each further page.`;
const SENDERS = / \(U0[A-Z]+\)/g;
const STAMPS = /Message TS: [\d.]+/g;
const DIRECT = "D0GARDEN01";
const ROOT = "1700000000.000100";

const block = (message: Message): string =>
  `=== Message from ${message.by} (U0${message.by.toUpperCase()}) at 2026-12-09 10:00:00 -03 === \nMessage TS: ${message.ts}\n> ${message.words}`;

const inFull = (message: Message): string =>
  `From: ${message.by} (U0${message.by.toUpperCase()})\nTime: 2026-12-09 10:00:00 -03\nMessage TS: ${message.ts}\n> ${message.words}`;

const threadOf = ([parent, ...replies]: readonly Message[]): Answer =>
  answered(
    JSON.stringify({
      messages: [
        ...(parent === undefined
          ? []
          : [`=== THREAD PARENT MESSAGE ===\n${inFull(parent)}`]),
        `=== THREAD REPLIES (${replies.length} total) ===`,
        ...replies.map(
          (reply, at) =>
            `--- Reply ${at + 1} of ${replies.length} ---\n${inFull(reply)}`,
        ),
      ].join("\n\n"),
      pagination_info: "",
    }),
  );

const shownAs = (ts: string, by: string, words: string): string =>
  block({ ts, by, words, under: null });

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
  let onThread: () => Promise<void> = async () => {};
  let linksWhatItSent = true;
  let headsReplies = false;
  let hidden: RegExp | null = null;
  const stamp = (): string =>
    `1700000000.${String((messages.length + 1) * 100).padStart(6, "0")}`;
  const say = (
    by: string,
    words: string,
    under: string | null,
    ts = stamp(),
  ): string => {
    messages.push({ ts, by, words, under });
    return ts;
  };
  const unnamed = (answer: Answer): Answer =>
    hidden === null
      ? answer
      : (JSON.parse(JSON.stringify(answer).replace(hidden, "")) as Answer);
  g.proxying(async (_toolkit, tool, input) => {
    asked.push({ tool, input });
    const given = input as { readonly [name: string]: Json };
    if (tool === "slack_read_channel")
      return unnamed(
        listed(
          messages
            .filter((one) => one.under === null)
            .reverse()
            .slice(0, Number(given["limit"] ?? 100)),
        ),
      );
    if (tool === "slack_read_thread") await onThread();
    if (tool === "slack_read_thread")
      return (headsReplies ? threadOf : listed)(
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
    countReplies: (ts: string, replies: number): void => {
      const at = messages.findIndex((one) => one.ts === ts);
      const counted = messages[at]!;
      messages[at] = {
        ...counted,
        words: `${counted.words.split("\n")[0]}\nThread: ${replies} replies`,
      };
    },
    change: (from: string, to: string): void => {
      for (const [at, one] of messages.entries())
        messages[at] = { ...one, words: one.words.replace(from, to) };
    },
    whenThreadRead: (then: () => Promise<void>): void => {
      onThread = then;
    },
    headsReplies: (): void => {
      headsReplies = true;
    },
    hides: (what: RegExp): void => {
      hidden = what;
    },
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

const THREAD = { channel_id: CHANNEL, where: { kind: "thread", ts: ROOT } };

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

const waitKey = (tendy: TendyId, channel: string): string =>
  `wait:${tendy}:${channel}:${ROOT}`;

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
        input: { channel_id: CHANNEL, limit: 16, response_format: "detailed" },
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
  const TO_NOBODY = "Can you confirm Friday?";
  const TO_ANA = "<@U0ANA> can you confirm Friday?";

  const asking = async (
    question = TO_NOBODY,
    earlier: string | null = null,
  ) => {
    const planting = planted();
    if (earlier !== null) planting.slack.say("ben", earlier, null);
    await send(planting.moss, inThread(question, true));
    const answer = await send(planting.moss, inThread(question, true));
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

  test("is woken by no other message in the channel and by no changed reply count there when it mentioned somebody, and the letter with the reply carries them", async () => {
    const { g, moss, slack: pretend } = await asking(TO_ANA);
    const lunch = pretend.say("ben", "Lunch at noon.", null);
    await look(g, REPLY_LOOK_MS);
    pretend.countReplies(lunch, 2);
    await look(g, REPLY_LOOK_MS);
    const before = mailTo(g, moss);
    const reply = pretend.say("ana", "Confirmed, Friday.", ROOT);
    await look(g, REPLY_LOOK_MS);
    expect([before, mailTo(g, moss)]).toEqual([
      [],
      [
        [
          `New in the Slack thread ${ROOT} of ${CHANNEL} and in its channel, where you asked for a reply:`,
          "In the thread:",
          shownAs(reply, "ana", "Confirmed, Friday."),
          "In the channel:",
          shownAs(lunch, "ben", "Lunch at noon.\nThread: 2 replies"),
          "You are no longer waiting there. Read it, and decide what to do next.",
        ].join("\n\n"),
      ],
    ]);
  });

  test("twenty messages by others wake it never when it mentioned somebody, and at once and then at most once an hour when it mentioned nobody, whether it reads the channel or not", async () => {
    const wakes = async (question: string, apart: number, reads: boolean) => {
      const { g, moss, slack: pretend } = await asking(question);
      for (let one = 0; one < 20; one++) {
        const ts = pretend.say("ben", `Unrelated ${one}.`, null);
        await look(g, REPLY_LOOK_MS);
        pretend.countReplies(ts, 1);
        if (reads)
          await moss.call("slack.read_channel", {
            channel_id: CHANNEL,
            ...FIRST_PAGE,
          });
        await look(g, apart - REPLY_LOOK_MS);
      }
      return mailTo(g, moss).length;
    };
    const table = [];
    for (const question of [TO_ANA, TO_NOBODY])
      for (const reads of [false, true])
        for (const minutes of [2, 10, 60])
          table.push(await wakes(question, minutes * 60_000, reads));
    expect(table).toEqual([0, 0, 0, 0, 0, 0, 1, 4, 20, 1, 4, 20]);
  });

  test("is mailed at once what somebody answered in the channel when it mentioned nobody, and within the hour all that came after it", async () => {
    const { g, moss, slack: pretend } = await asking(TO_NOBODY);
    const lunch = pretend.say("ben", "Lunch at noon.", null);
    await look(g, REPLY_LOOK_MS);
    const answered = pretend.say("ana", "I can, on it.", null);
    const cake = pretend.say("ben", "And cake.", null);
    await look(g, LETTERS_APART_MS - REPLY_LOOK_MS);
    const within = mailTo(g, moss).length;
    await look(g, REPLY_LOOK_MS);
    const letter = (...shown: readonly string[]) =>
      [
        `New in the channel of the Slack thread ${ROOT} of ${CHANNEL}, where you asked for a reply:`,
        "In the channel:",
        ...shown,
        "Nobody has replied in the thread, so you still wait there. If this answers you, slack.unwatch ends the wait.",
      ].join("\n\n");
    expect([within, mailTo(g, moss)]).toEqual([
      1,
      [
        letter(shownAs(lunch, "ben", "Lunch at noon.")),
        letter(
          shownAs(cake, "ben", "And cake."),
          shownAs(answered, "ana", "I can, on it."),
        ),
      ],
    ]);
  });

  test("is woken at once within the hour by a message that mentions it", async () => {
    const { g, moss, slack: pretend } = await asking(TO_NOBODY);
    pretend.say("ben", "Lunch at noon.", null);
    await look(g, REPLY_LOOK_MS);
    pretend.say("ben", "<@U0MOSS> Friday holds.", null);
    await look(g, REPLY_LOOK_MS);
    expect(mailTo(g, moss).length).toBe(2);
  });

  test("a new question is answered at once, though a letter for the one before it went out within the hour", async () => {
    const { g, moss, slack: pretend } = await asking(TO_NOBODY);
    pretend.say("ben", "Lunch at noon.", null);
    await look(g, REPLY_LOOK_MS);
    await send(moss, atTop("And who can write them?", true));
    pretend.say("ana", "I can.", null);
    await look(g, REPLY_LOOK_MS);
    expect(mailTo(g, moss).length).toBe(2);
  });

  test("two questions in one channel share one letter that names both, also when it ends one of them", async () => {
    const { g, moss, slack: pretend } = await asking(TO_NOBODY);
    await send(moss, atTop("And who can write them?", true));
    pretend.say("ben", "I can.", null);
    await look(g, REPLY_LOOK_MS);
    const [first, ...none] = mailTo(g, moss);
    pretend.say("ana", "Me too.", null);
    pretend.say("ana", "Confirmed, Friday.", ROOT);
    await look(g, REPLY_LOOK_MS);
    const [, second, ...more] = mailTo(g, moss);
    const names = (letter: string | undefined) => [
      letter?.includes(`the Slack thread ${ROOT} of ${CHANNEL}`),
      letter?.includes(
        `You also wait for a reply in the Slack thread 1700000000.000400 of ${CHANNEL}, and what is new in the channel may be for that.`,
      ),
    ];
    expect([names(first), none, names(second), more]).toEqual([
      [true, true],
      [],
      [true, true],
      [],
    ]);
  });

  test("two waits share the delivery of a changed reply without a later gap warning", async () => {
    const { g, moss, slack: pretend } = await asking(TO_ANA);
    await send(moss, atTop(TO_ANA, true));
    pretend.say("ana", "Checking.", null);
    await look(g, REPLY_LOOK_MS);
    pretend.change("Checking.", "Confirmed.");
    await look(g, REPLY_LOOK_MS);
    expect(mailTo(g, moss)).toHaveLength(1);
    await look(g, LETTERS_APART_MS);
    expect(mailTo(g, moss)).toHaveLength(2);
    expect(mailTo(g, moss)[1]).toContain("Confirmed.");
    expect(mailTo(g, moss)[1]).toContain("You also wait for a reply");
    for (let i = 0; i < 16; i++) {
      pretend.say("ben", `Unrelated ${i}.`, null);
      await look(g, REPLY_LOOK_MS);
    }
    await look(g, LETTERS_APART_MS);
    expect(mailTo(g, moss)).toHaveLength(2);
    expect(g.promised(idOf(moss))).toHaveLength(2);
  });

  test("a letter that ends one question without news of the channel neither names the other nor holds back its first letter", async () => {
    const { g, moss, slack: pretend } = await asking(TO_NOBODY);
    await send(moss, atTop("And who can write them?", true));
    pretend.say("ana", "Confirmed, Friday.", ROOT);
    await look(g, REPLY_LOOK_MS);
    pretend.say("ben", "I can.", null);
    await look(g, REPLY_LOOK_MS);
    const mail = mailTo(g, moss);
    expect([mail.length, mail[0]?.includes("You also wait")]).toEqual([
      2,
      false,
    ]);
  });

  test("a letter names no watch and no question of another channel as waiting for a reply", async () => {
    const { g, moss, slack: pretend } = await asking(TO_NOBODY);
    const other = pretend.say("ben", "Another matter.", null);
    await moss.call("slack.watch", {
      channel_id: CHANNEL,
      where: { kind: "thread", ts: other },
    });
    const elsewhere = {
      channel_id: "C0GARDEN02",
      where: { kind: "thread", ts: other, reply_broadcast: false },
      message: TO_ANA,
      needs_reply: true,
    };
    await send(moss, elsewhere);
    await send(moss, elsewhere);
    pretend.say("ben", "I can.", null);
    await look(g, REPLY_LOOK_MS);
    const mail = mailTo(g, moss);
    expect([
      mail.some((one) => one.includes("> I can.")),
      mail.some((one) => one.includes("You also")),
    ]).toEqual([true, false]);
  });

  test("exactly 15 unrelated messages since the question leave no gap", async () => {
    const { g, moss, slack: pretend } = await asking(TO_ANA);
    for (let i = 0; i < 15; i++) pretend.say("ben", `Unrelated ${i}.`, null);
    await look(g, REPLY_LOOK_MS);
    expect(mailTo(g, moss)).toEqual([]);
  });

  test("a second reply by the person asked wakes the Tendy during the hour", async () => {
    const { g, moss, slack: pretend } = await asking(TO_ANA);
    pretend.say("ana", "Checking.", null);
    await look(g, REPLY_LOOK_MS);
    pretend.say("ana", "Yes, Friday.", null);
    await look(g, REPLY_LOOK_MS);
    expect(mailTo(g, moss)).toHaveLength(2);
    expect(mailTo(g, moss)[1]).toContain("Yes, Friday.");
  });

  test.each([false, true])(
    "a visible edit after continuous polling adds no gap warning, with immediate follow-up: %s",
    async (immediate) => {
      const { g, moss, slack: pretend } = await asking(TO_ANA);
      for (let i = 0; i < 15; i++) pretend.say("ben", `Unrelated ${i}.`, null);
      await look(g, REPLY_LOOK_MS);
      pretend.say("ana", "Checking.", null);
      await look(g, REPLY_LOOK_MS);
      pretend.change("Checking.", "Confirmed.");
      await look(g, REPLY_LOOK_MS);
      expect(mailTo(g, moss)).toHaveLength(1);
      if (immediate) pretend.say("ana", "And Monday too.", null);
      await look(g, immediate ? REPLY_LOOK_MS : LETTERS_APART_MS);
      const letters = mailTo(g, moss);
      expect(letters).toHaveLength(2);
      expect(letters[1]).toContain("Confirmed.");
      expect(letters[1]).not.toContain("further back");
    },
  );

  test("a changed reply that scrolls away during the hour is not lost", async () => {
    const { g, moss, slack: pretend } = await asking(TO_ANA);
    pretend.say("ana", "Checking.", null);
    await look(g, REPLY_LOOK_MS);
    pretend.change("Checking.", "Yes, Friday.");
    await look(g, REPLY_LOOK_MS);
    for (let i = 0; i < 18; i++) {
      pretend.say("ben", `Unrelated ${i}.`, null);
      await look(g, REPLY_LOOK_MS);
    }
    expect(mailTo(g, moss)).toHaveLength(1);
    await look(g, LETTERS_APART_MS);
    expect(mailTo(g, moss)).toHaveLength(2);
    expect(mailTo(g, moss)[1]).toContain(furtherBack("1700000000.000300"));
    await look(g, LETTERS_APART_MS);
    expect(mailTo(g, moss)).toHaveLength(2);
  });

  test("a reply buried by 15 unrelated channel messages gets a bounded gap notice", async () => {
    const { g, moss, slack: pretend } = await asking(TO_ANA);
    pretend.say("ana", "Yes, Friday.", null);
    const burst = () => {
      for (let one = 0; one < 15; one++)
        pretend.say("ben", `Unrelated ${one}.`, null);
    };
    burst();
    await look(g, REPLY_LOOK_MS);
    expect(mailTo(g, moss)).toHaveLength(1);
    expect(mailTo(g, moss)[0]).toContain(furtherBack("1700000000.000300"));
    expect(g.promised(idOf(moss))).toHaveLength(1);
    for (let minute = 0; minute < 59; minute++) {
      pretend.say("ben", `Another ${minute}.`, null);
      burst();
      await look(g, REPLY_LOOK_MS);
    }
    expect(mailTo(g, moss)).toHaveLength(1);
    await look(g, REPLY_LOOK_MS);
    expect(mailTo(g, moss)).toHaveLength(2);
    await look(g, LETTERS_APART_MS);
    expect(mailTo(g, moss)).toHaveLength(2);
    pretend.say("ana", "And Monday too.", null);
    await look(g, REPLY_LOOK_MS);
    expect(mailTo(g, moss)).toHaveLength(3);
    await moss.call("slack.unwatch", THREAD);
    burst();
    await look(g, WAIT_FOR_MS);
    expect(mailTo(g, moss)).toHaveLength(3);
    expect(g.promised(idOf(moss))).toHaveLength(0);
  });

  test("a gap with no new channel text is told once and keeps the hourly limit", async () => {
    const { g, moss, slack: pretend } = await asking(TO_ANA);
    for (let one = 0; one < 16; one++)
      pretend.say("ben", `Unrelated ${one}.`, null);
    await moss.call("slack.read_channel", {
      channel_id: CHANNEL,
      ...FIRST_PAGE,
    });
    await look(g, REPLY_LOOK_MS);
    expect(mailTo(g, moss)).toHaveLength(1);
    expect(mailTo(g, moss)[0]).toContain(furtherBack("1700000000.000300"));
    for (let one = 0; one < 16; one++)
      pretend.say("ben", `More unrelated ${one}.`, null);
    await look(g, REPLY_LOOK_MS);
    expect(mailTo(g, moss)).toHaveLength(1);
    await look(g, LETTERS_APART_MS - REPLY_LOOK_MS);
    expect(mailTo(g, moss)).toHaveLength(2);
    await look(g, LETTERS_APART_MS);
    expect(mailTo(g, moss)).toHaveLength(2);
  });

  test("a letter that does not reach back to the question says how to read the rest, and never that nobody replied", async () => {
    const { g, moss, slack: pretend } = await asking(TO_ANA);
    await send(moss, inThread(TO_ANA, true));
    pretend.say("ben", "I can, on it.", null);
    for (let one = 0; one < 20; one++)
      pretend.say("ben", `Unrelated ${one}.`, null);
    g.clock.hold(WAIT_FOR_MS);
    await look(g, REPLY_LOOK_MS);
    const [letter, ...more] = mailTo(g, moss);
    expect([
      more,
      letter?.includes("Nobody has replied"),
      letter?.includes("on it."),
      letter?.split("\n\n").slice(-3),
    ]).toEqual([
      [],
      false,
      false,
      [
        `A day has passed since you asked in the Slack thread ${ROOT} of ${CHANNEL}.`,
        furtherBack("1700000000.000300"),
        "You are no longer waiting there. Read it, and decide what to do next.",
      ],
    ]);
  });

  test("a letter says how to read the rest only from the last letter on, and not when the thread was answered", async () => {
    const { g, moss, slack: pretend } = await asking(TO_NOBODY);
    const burst = async (messages: number) => {
      const said = Array.from({ length: messages }, (_, one) =>
        pretend.say("ben", `Unrelated ${one}.`, null),
      );
      await look(g, LETTERS_APART_MS);
      return said.at(-1)!;
    };
    const last = await burst(20);
    await burst(10);
    await burst(20);
    pretend.say("ana", "Confirmed, Friday.", ROOT);
    await burst(20);
    const mail = mailTo(g, moss);
    expect(mail.map((one) => one.includes("further back"))).toEqual([
      true,
      false,
      true,
      false,
    ]);
    expect([mail[0]?.includes(furtherBack("1700000000.000300")), last]).toEqual(
      [true, "1700000000.002300"],
    );
  });

  test("one question's letter hides from no other question that Tend did not read back to it", async () => {
    const lastOf = async (
      then: (one: Awaited<ReturnType<typeof asking>>) => Promise<void>,
    ) => {
      const planting = await asking(TO_ANA);
      await then(planting);
      await look(planting.g, WAIT_FOR_MS);
      return mailTo(planting.g, planting.moss);
    };
    const burst = (pretend: Awaited<ReturnType<typeof asking>>["slack"]) => {
      for (let one = 0; one < 20; one++)
        pretend.say("ben", `Unrelated ${one}.`, null);
    };
    const askedLater = await lastOf(async ({ g, moss, slack: pretend }) => {
      burst(pretend);
      await look(g, REPLY_LOOK_MS);
      await send(moss, atTop(TO_NOBODY, true));
      await send(moss, atTop(TO_NOBODY, true));
      pretend.say("ben", "I can.", null);
      await look(g, REPLY_LOOK_MS);
    });
    const answeredFirst = await lastOf(async ({ g, moss, slack: pretend }) => {
      await send(moss, atTop(TO_ANA, true));
      burst(pretend);
      pretend.say("ana", "Yes.", ROOT);
      await look(g, REPLY_LOOK_MS);
    });
    const lastSays = (letters: readonly string[], asked: string) =>
      letters.some((one) => one.includes(furtherBack(asked)));
    expect([
      lastSays(askedLater, "1700000000.000300"),
      lastSays(answeredFirst, "1700000000.000400"),
    ]).toEqual([true, true]);
  });

  test("counts what Slack returned, also a message Tend cannot place in time, and names no time before the question", async () => {
    const after = async (messages: number) => {
      const planting = planted();
      planting.slack.linksNothing();
      planting.slack.hides(STAMPS);
      await send(planting.moss, inThread(TO_ANA, true));
      await send(planting.moss, inThread(TO_ANA, true));
      const at = planting.moss.world.clock.now() / 1000;
      for (let one = 0; one < messages; one++)
        planting.slack.say("ben", `Unrelated ${one}.`, null);
      await look(planting.g, WAIT_FOR_MS);
      return { letter: mailTo(planting.g, planting.moss).at(-1), at };
    };
    const few = await after(13);
    const many = await after(14);
    expect([
      few.letter?.includes("further back"),
      many.letter?.includes(furtherBack(`${many.at}.000000`)),
    ]).toEqual([false, true]);
  });

  test("an answer somebody it mentioned wrote by changing a message comes within the hour", async () => {
    const { g, moss, slack: pretend } = await asking(TO_ANA);
    pretend.say("ana", "Let me check.", null);
    await look(g, REPLY_LOOK_MS);
    pretend.change("Let me check.", "Yes, go ahead.");
    await look(g, LETTERS_APART_MS - REPLY_LOOK_MS);
    const within = mailTo(g, moss).length;
    await look(g, REPLY_LOOK_MS);
    const mail = mailTo(g, moss);
    expect([
      within,
      mail.length,
      mail[1]?.includes("> Yes, go ahead."),
    ]).toEqual([1, 2, true]);
  });

  test("a follow-up that mentions somebody still hears anyone, for the first question that mentioned nobody", async () => {
    const { g, moss, slack: pretend } = await asking(TO_NOBODY);
    await send(moss, inThread(TO_ANA, true));
    pretend.say("ben", "I can.", null);
    await look(g, REPLY_LOOK_MS);
    expect(mailTo(g, moss).length).toBe(1);
  });

  test("is not promised a mention at once where Tend cannot tell whom a message would mention", async () => {
    const { moss, slack: pretend } = planted();
    pretend.linksNothing();
    await send(moss, inThread(TO_ANA, true));
    const answer = await send(moss, inThread(TO_ANA, true));
    expect(answer.kind === "done" && answer.done["waiting"]).toBe(
      `You are waiting for a reply in the Slack thread ${ROOT} of ${CHANNEL}. Tend looks every minute and mails you a reply there, and what is new in its channel at most once an hour, at once when it is by someone you mentioned. End your turn instead of waiting in it; slack.unwatch ends the wait.`,
    );
  });

  test("the letter of a watch names the question it has in the same thread", async () => {
    const { g, moss, slack: pretend } = await asking(TO_ANA);
    await moss.call("slack.watch", THREAD);
    pretend.say("ben", "Lunch at noon.", null);
    await look(g, REPLY_LOOK_MS);
    expect(
      mailTo(g, moss).map((one) =>
        one.includes(
          `You also wait for a reply in the Slack thread ${ROOT} of ${CHANNEL}, and what is new in the channel may be for that.`,
        ),
      ),
    ).toEqual([true]);
  });

  test("a letter names no question that ended in the same round", async () => {
    const { g, moss, slack: pretend } = await asking(TO_NOBODY);
    await send(moss, atTop("And who can write them?", true));
    pretend.say("ana", "Confirmed, Friday.", ROOT);
    let reads = 0;
    pretend.whenThreadRead(async () => {
      reads += 1;
      if (reads === 2) pretend.say("ben", "I can.", null);
    });
    await look(g, REPLY_LOOK_MS);
    expect(
      mailTo(g, moss).map((one) => [
        one.includes("> I can."),
        one.includes("You also wait"),
      ]),
    ).toEqual([
      [false, false],
      [true, false],
    ]);
  });

  test("a question Tend cannot find again hears anyone, since Tend cannot tell who mentions it", async () => {
    const { g, moss, slack: pretend } = planted();
    pretend.linksNothing();
    await send(moss, inThread(TO_ANA, true));
    await send(moss, inThread(TO_ANA, true));
    pretend.say("ben", "<@U0MOSS> Friday holds.", null);
    await look(g, REPLY_LOOK_MS);
    expect(mailTo(g, moss).length).toBe(1);
  });

  test("a follow-up in the same thread still waits for whom the first question mentioned", async () => {
    const { g, moss, slack: pretend } = await asking(TO_ANA);
    await send(moss, inThread("<@U0BEN> or you?", true));
    pretend.say("ana", "Friday it is.", null);
    await look(g, REPLY_LOOK_MS);
    const first = mailTo(g, moss).length;
    pretend.say("ben", "Fine by me.", null);
    await look(g, REPLY_LOOK_MS);
    expect([first, mailTo(g, moss).length]).toEqual([1, 2]);
  });

  test("is woken by a mention whose paragraph it was shown before in another message, and is shown the whole message", async () => {
    const {
      g,
      moss,
      slack: pretend,
    } = await asking(TO_ANA, "Release news.\n\ncc <@U0MOSS>");
    const ts = pretend.say("ben", "Friday holds.\n\ncc <@U0MOSS>", null);
    await look(g, REPLY_LOOK_MS);
    const mail = mailTo(g, moss);
    expect([
      mail.length,
      mail[0]?.includes(shownAs(ts, "ben", "Friday holds.\n\ncc <@U0MOSS>")),
    ]).toEqual([1, true]);
  });

  test("a changed last paragraph of an older message is not taken for part of a newer one", async () => {
    const {
      g,
      moss,
      slack: pretend,
    } = await asking(TO_ANA, "Release news.\n\ncc <@U0MOSS>");
    pretend.change("cc <@U0MOSS>", "cc <@U0MOSS> and all");
    pretend.say("ben", "Lunch at noon.", null);
    await look(g, REPLY_LOOK_MS);
    const before = mailTo(g, moss);
    pretend.say("ana", "Confirmed, Friday.", ROOT);
    await look(g, REPLY_LOOK_MS);
    const [letter] = mailTo(g, moss);
    expect([
      before,
      letter?.includes("cc <@U0MOSS> and all"),
      letter?.includes("Release news."),
    ]).toEqual([[], true, false]);
  });

  test("a message whose sender Slack does not name still wakes it in a direct message and with a mention", async () => {
    const heard = await asking(TO_ANA);
    heard.slack.hides(SENDERS);
    heard.slack.say("ben", "<@U0MOSS> Friday holds.", null);
    await look(heard.g, REPLY_LOOK_MS);
    const { g, moss, slack: pretend } = planted();
    pretend.hides(SENDERS);
    const question = {
      channel_id: DIRECT,
      where: { kind: "channel" },
      message: "Is Friday on?",
      needs_reply: true,
    };
    await send(moss, question);
    await send(moss, question);
    pretend.say("ana", "Yes, it is.", null);
    await look(g, REPLY_LOOK_MS);
    expect([
      mailTo(heard.g, heard.moss).length,
      mailTo(g, moss).length,
    ]).toEqual([1, 1]);
  });

  test("an answer that comes early is heard on a machine whose clock is fast, also where Slack never said which message Tend had sent", async () => {
    const { g, moss, slack: pretend } = planted();
    pretend.linksNothing();
    await send(moss, inThread(TO_ANA, true));
    await send(moss, inThread(TO_ANA, true));
    pretend.say("ana", "Friday it is.", null);
    await look(g, REPLY_LOOK_MS);
    expect(mailTo(g, moss).length).toBe(1);
  });

  test("is told what wakes it and how to end the wait", async () => {
    const { answer } = await asking();
    expect(answer.kind === "done" && answer.done["waiting"]).toBe(
      `You are waiting for a reply in the Slack thread ${ROOT} of ${CHANNEL}. Tend looks every minute and mails you a reply there, and what is new in its channel at most once an hour, at once when it is by someone you mentioned or mentions you. End your turn instead of waiting in it; slack.unwatch ends the wait.`,
    );
  });

  test("knows its own message where Slack heads each reply of a thread, so a message in the channel that mentions it still wakes it", async () => {
    const { g, moss, slack: pretend } = planted();
    pretend.headsReplies();
    const question = inThread("<@U0ANA|ana> can you confirm Friday?", true);
    await send(moss, question);
    const answer = await send(moss, question);
    pretend.say("ben", "Lunch at noon.", null);
    await look(g, REPLY_LOOK_MS);
    const before = mailTo(g, moss);
    pretend.say("ben", "<@U0MOSS> Friday holds.", null);
    await look(g, REPLY_LOOK_MS);
    expect([
      answer.kind === "done" && answer.done["waiting"],
      before,
      mailTo(g, moss).length,
    ]).toEqual([
      `You are waiting for a reply in the Slack thread ${ROOT} of ${CHANNEL}. Tend looks every minute and mails you a reply there, or a new message in its channel that is by someone you mentioned or that mentions you. End your turn instead of waiting in it; slack.unwatch ends the wait.`,
      [],
      1,
    ]);
  });

  test("in a direct message is mailed any later message there, which needs to mention nobody", async () => {
    const { g, moss, slack: pretend } = planted();
    const old = pretend.say("ana", "Morning.", null);
    const question = {
      channel_id: DIRECT,
      where: { kind: "channel" },
      message: "Is Friday on?",
      needs_reply: true,
    };
    await send(moss, question);
    const answer = await send(moss, question);
    pretend.countReplies(old, 1);
    await look(g, REPLY_LOOK_MS);
    const before = mailTo(g, moss);
    pretend.say("ana", "Yes, it is.", null);
    await look(g, REPLY_LOOK_MS);
    pretend.say("ana", "Bring cake.", null);
    await look(g, REPLY_LOOK_MS);
    const mail = mailTo(g, moss);
    expect([
      answer.kind === "done" &&
        String(answer.done["waiting"]).includes(
          "mails you a reply there, or any new message in its channel.",
        ),
      before,
      mail.length,
      mail[0]?.includes("> Yes, it is."),
      mail[0]?.split("\n\n").at(-1),
    ]).toEqual([
      true,
      [],
      2,
      true,
      "Nobody has replied in the thread, so you still wait there. If this answers you, slack.unwatch ends the wait.",
    ]);
  });

  test("is mailed an answer somebody it mentioned wrote in the channel, once whatever its reply count does, and goes on waiting for the thread", async () => {
    const { g, moss, slack: pretend } = planted();
    const question = inThread("<@U0ANA> can you confirm Friday?", true);
    await send(moss, question);
    await send(moss, question);
    const answered = pretend.say("ana", "Friday it is.", null);
    await look(g, REPLY_LOOK_MS);
    pretend.countReplies(answered, 1);
    await look(g, REPLY_LOOK_MS);
    const waiting = g.promised(idOf(moss)).length;
    const later = pretend.say("ana", "Or rather Monday.", null);
    await look(g, REPLY_LOOK_MS);
    const mail = mailTo(g, moss);
    expect([mail[0], waiting, mail.length, mail[1]?.includes(later)]).toEqual([
      [
        `New in the channel of the Slack thread ${ROOT} of ${CHANNEL}, where you asked for a reply:`,
        "In the channel:",
        shownAs(answered, "ana", "Friday it is."),
        "Nobody has replied in the thread, so you still wait there. If this answers you, slack.unwatch ends the wait.",
      ].join("\n\n"),
      1,
      2,
      true,
    ]);
  });

  test("is mailed a message in the channel that mentions it, also in a later paragraph", async () => {
    const { g, moss, slack: pretend } = await asking(TO_ANA);
    pretend.say("ben", "Release news.\n\n<@U0MOSS|moss> Friday holds.", null);
    await look(g, REPLY_LOOK_MS);
    const mail = mailTo(g, moss);
    expect([mail.length, mail[0]?.includes("Friday holds.")]).toEqual([
      1,
      true,
    ]);
  });

  test("is not woken when a message from before its question changes, though it mentions it", async () => {
    const { g, moss, slack: pretend } = planted();
    const old = pretend.say("ben", "<@U0MOSS> is on release duty.", null);
    await send(moss, inThread(TO_ANA, true));
    await send(moss, inThread(TO_ANA, true));
    pretend.countReplies(old, 3);
    await look(g, REPLY_LOOK_MS);
    expect(mailTo(g, moss)).toEqual([]);
  });

  test("ends the wait with slack.unwatch: nothing is promised or mailed any more, and ending it again is refused", async () => {
    const { g, moss, slack: pretend } = await asking();
    const ended = await moss.call("slack.unwatch", THREAD);
    const promised = g.promised(idOf(moss));
    pretend.say("ana", "Confirmed, Friday.", ROOT);
    await look(g, REPLY_LOOK_MS);
    const again = await moss.call("slack.unwatch", THREAD);
    expect([
      ended.kind === "done" && ended.done["ended"],
      promised,
      mailTo(g, moss),
      whyOf(again),
    ]).toEqual([
      [
        `You no longer wait for a reply in the Slack thread ${ROOT} of ${CHANNEL}.`,
      ],
      [],
      [],
      `you do not watch the Slack thread ${ROOT} of ${CHANNEL}, and you wait for no reply there`,
    ]);
  });

  test("ends its wait and its watch on one thread with one slack.unwatch, which says both", async () => {
    const { g, moss, slack: pretend } = await asking();
    await moss.call("slack.watch", THREAD);
    const ended = await moss.call("slack.unwatch", THREAD);
    pretend.say("ana", "Confirmed, Friday.", ROOT);
    await look(g, REPLY_LOOK_MS);
    expect([
      ended.kind === "done" && ended.done["ended"],
      mailTo(g, moss),
    ]).toEqual([
      [
        `You no longer wait for a reply in the Slack thread ${ROOT} of ${CHANNEL}.`,
        `You no longer watch the Slack thread ${ROOT} of ${CHANNEL}.`,
      ],
      [],
    ]);
  });

  test("waits ended while Tend reads the first of their threads mail nothing and leave nothing promised", async () => {
    const { g, moss, slack: pretend } = await asking();
    const other = pretend.say("ben", "Another matter.", null);
    const inOther = {
      channel_id: CHANNEL,
      where: { kind: "thread", ts: other, reply_broadcast: false },
      message: "Is this one done?",
      needs_reply: true,
    };
    await send(moss, inOther);
    await send(moss, inOther);
    const promised = g.promised(idOf(moss)).length;
    pretend.say("ana", "Confirmed, Friday.", ROOT);
    pretend.say("ben", "It is.", other);
    pretend.whenThreadRead(async () => {
      for (const ts of [ROOT, other])
        await moss.call("slack.unwatch", {
          channel_id: CHANNEL,
          where: { kind: "thread", ts },
        });
    });
    await look(g, REPLY_LOOK_MS);
    expect([promised, mailTo(g, moss), g.promised(idOf(moss))]).toEqual([
      2,
      [],
      [],
    ]);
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
      mail[0]?.includes("A day has passed since you asked"),
      mail[0]?.includes("You are no longer waiting"),
      g.promised(idOf(moss)),
    ]).toEqual([1, true, true, []]);
  });

  test("is told what is new in the channel alone when its day is over, and that nobody replied", async () => {
    const { g, moss, slack: pretend } = await asking(TO_ANA);
    const lunch = pretend.say("ben", "Lunch at noon.", null);
    await look(g, WAIT_FOR_MS);
    expect(mailTo(g, moss)).toEqual([
      [
        `New in the channel of the Slack thread ${ROOT} of ${CHANNEL}, where you asked for a reply:`,
        "In the channel:",
        shownAs(lunch, "ben", "Lunch at noon."),
        `A day has passed since you asked in the Slack thread ${ROOT} of ${CHANNEL}.`,
        "You are no longer waiting there. Read it, and decide what to do next.",
      ].join("\n\n"),
    ]);
  });

  test("waits on the whole channel where Slack never said which message it had sent: any message there wakes it, and slack.unwatch ends it", async () => {
    const waitingThere = async () => {
      const planting = planted();
      planting.slack.linksNothing();
      const question = atTop(
        "<@U0ANA> who can review the release notes?",
        true,
      );
      await send(planting.moss, question);
      return { ...planting, answer: await send(planting.moss, question) };
    };
    const heard = await waitingThere();
    const reply = heard.slack.say("ben", "I can.", null);
    await look(heard.g, REPLY_LOOK_MS);
    const { g, moss, slack: pretend, answer } = await waitingThere();
    const ended = await moss.call("slack.unwatch", {
      channel_id: CHANNEL,
      where: { kind: "channel" },
    });
    pretend.say("ben", "I can.", null);
    await look(g, REPLY_LOOK_MS);
    expect([
      answer.kind === "done" && answer.done["waiting"],
      mailTo(heard.g, heard.moss),
      ended.kind === "done" && ended.done["ended"],
      mailTo(g, moss),
    ]).toEqual([
      `You are waiting for a reply in the Slack channel ${CHANNEL}. Tend looks every minute and mails you what is new there. End your turn instead of waiting in it; slack.unwatch ends the wait.`,
      [
        [
          `New in the Slack channel ${CHANNEL}, where you asked for a reply:`,
          "In the channel:",
          shownAs(reply, "ben", "I can."),
          "You are no longer waiting there. Read it, and decide what to do next.",
        ].join("\n\n"),
      ],
      [`You no longer wait for a reply in the Slack channel ${CHANNEL}.`],
      [],
    ]);
  });

  test("is told which channel nobody wrote in for a day, where Slack never said which message it had sent", async () => {
    const { g, moss, slack: pretend } = planted();
    pretend.linksNothing();
    await send(moss, atTop("Who can review the release notes?", true));
    await send(moss, atTop("Who can review the release notes?", true));
    await look(g, WAIT_FOR_MS);
    expect([mailTo(g, moss), g.promised(idOf(moss))]).toEqual([
      [
        `A day has passed since you asked in the Slack channel ${CHANNEL}.\n\nYou are no longer waiting there. Read it, and decide what to do next.`,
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
          input: { channel: "string" },
          onlyReads: false,
          calledBy: "anyone",
          call: async (tend, { channel }) => {
            await tend.store.put(waitKey(idOf(tend), channel), {
              channel,
              thread: ROOT,
              since: tend.world.clock.now(),
            });
            return done("kept", true);
          },
        },
        end: {
          says: "Runs what Slack does when its Tendy ends, and answers what is still kept.",
          input: {},
          onlyReads: false,
          calledBy: "anyone",
          call: async (tend) => {
            const kept = await tend.store.keys();
            await slack.ended(tend, {
              tendy: idOf(tend),
              by: { kind: "tend" },
            });
            return done("keys", [kept.length, await tend.store.keys()]);
          },
        },
        cut: {
          says: "Ends the promise and leaves the wait.",
          input: {},
          onlyReads: false,
          calledBy: "anyone",
          call: async (tend) =>
            tend.unpromise(idOf(tend), waitKey(idOf(tend), CHANNEL), null),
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
    await moss.call("slack.keep", { channel: CHANNEL });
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

  test("a wait kept by an earlier Tend is woken by its thread, and by other messages in the channel once within the hour, and slack.unwatch ends it", async () => {
    const kept = async () => {
      const planting = await tampered();
      await planting.moss.call("slack.keep", { channel: CHANNEL });
      planting.slack.say("ben", "Long before it.", null);
      await look(planting.g, REPLY_LOOK_MS);
      const quiet = mailTo(planting.g, planting.moss).length;
      const second = planting.moss.world.clock.now() / 1000;
      for (const at of ["1", "2", "3"]) {
        const ts = `${second}.00010${at}`;
        planting.slack.say("ben", `Unrelated ${at}.`, null, ts);
        await look(planting.g, REPLY_LOOK_MS);
      }
      return { ...planting, quiet, once: mailTo(planting.g, planting.moss) };
    };
    const answered = await kept();
    answered.slack.say("ana", "Confirmed, Friday.", ROOT);
    await look(answered.g, REPLY_LOOK_MS);
    const mail = mailTo(answered.g, answered.moss);
    const { g, moss, slack: pretend } = await kept();
    const ended = await moss.call("slack.unwatch", THREAD);
    pretend.say("ana", "Confirmed, Friday.", ROOT);
    await look(g, REPLY_LOOK_MS);
    expect([
      answered.quiet,
      answered.once.length,
      mail.length,
      mail[1]?.includes("You are no longer waiting there."),
      ended.kind,
      g.promised(idOf(moss)),
      mailTo(g, moss).length,
    ]).toEqual([0, 1, 2, true, "done", [], 1]);
  });

  test("a wait an earlier Tend kept in a direct message is still woken by what is written there later", async () => {
    const { g, moss, slack: pretend } = await tampered();
    await moss.call("slack.read_thread", {
      channel_id: DIRECT,
      message_ts: ROOT,
      ...FIRST_PAGE,
    });
    await moss.call("slack.keep", { channel: DIRECT });
    pretend.say("ben", "Long before it.", null);
    await look(g, REPLY_LOOK_MS);
    const before = mailTo(g, moss);
    const later = `${moss.world.clock.now() / 1000}.000100`;
    pretend.say("ana", "Yes, it is.", null, later);
    await look(g, REPLY_LOOK_MS);
    expect([before, mailTo(g, moss).length]).toEqual([[], 1]);
  });

  test("leaves nothing kept once it ends", async () => {
    const { g, moss, slack: pretend } = await tampered();
    await send(moss, inThread("Can you confirm Friday?", true));
    pretend.say("ben", "Lunch at noon.", null);
    await look(g, REPLY_LOOK_MS);
    const ended = await moss.call("slack.end", {});
    expect(ended.kind === "done" && ended.done["keys"]).toEqual([4, []]);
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
      mail[0]?.includes("A day has passed"),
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
  const watching = async () => {
    const planting = planted();
    const answer = await planting.moss.call("slack.watch", THREAD);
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
    const news = pretend.say("ben", "Heads up: freeze starts today.", null);
    await look(g, REPLY_LOOK_MS);
    expect(mailTo(g, moss)).toEqual([
      [
        `New in the channel of the Slack thread ${ROOT} of ${CHANNEL}, which you watch:`,
        "In the channel:",
        shownAs(news, "ben", "Heads up: freeze starts today."),
        "You still watch it: slack.unwatch stops that.",
      ].join("\n\n"),
    ]);
  });

  test("is mailed a changed first message once, though the thread and the channel both show it", async () => {
    const { g, moss, slack: pretend } = await watching();
    pretend.change("for Friday?", "for Monday?");
    await look(g, REPLY_LOOK_MS);
    const [letter, ...more] = mailTo(g, moss);
    expect([letter?.split("for Monday?").length, more]).toEqual([2, []]);
  });

  test("is told of no answer further back, since it asked nothing", async () => {
    const { g, moss, slack: pretend } = await watching();
    const at = moss.world.clock.now() / 1000;
    for (let one = 10; one < 30; one++)
      pretend.say("ben", `Unrelated ${one}.`, null, `${at}.0000${one}`);
    await look(g, REPLY_LOOK_MS);
    expect(mailTo(g, moss).map((one) => one.includes("further back"))).toEqual([
      false,
    ]);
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
    const stopped = await moss.call("slack.unwatch", THREAD);
    pretend.say("ana", "Moved to Monday.", ROOT);
    await look(g, REPLY_LOOK_MS);
    const again = await moss.call("slack.unwatch", THREAD);
    expect([
      stopped.kind === "done" && stopped.done["ended"],
      mailTo(g, moss),
      whyOf(again),
    ]).toEqual([
      [`You no longer watch the Slack thread ${ROOT} of ${CHANNEL}.`],
      [],
      `you do not watch the Slack thread ${ROOT} of ${CHANNEL}, and you wait for no reply there`,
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
