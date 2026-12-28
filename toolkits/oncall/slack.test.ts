import { describe, expect, test } from "bun:test";

import type { GatedCall, Json, Tend, TendyId } from "tend";
import { memoryStore } from "tend/testing";

import safetyRules from "../safety-rules/index";
import slack from "../slack/index";
import {
  ALERTS,
  answering,
  commandOf,
  doneOf,
  looks,
  onShift,
  outcomes,
  owes,
  paged,
  pretendSlack,
  programOf,
  replyTo,
  responding,
  setUp,
  THREAD,
  toolOf,
} from "./fixtures";
import oncall from "./index";
import { onlyReplies, slackSend, STOPPED_LOOKING } from "./slack";

type Case = readonly [string, GatedCall["gated"]];

const OTHER = "C0OTHER11";

const thread = (more: { readonly [field: string]: Json }): Json => ({
  kind: "thread",
  ts: THREAD,
  reply_broadcast: false,
  ...more,
});

const sent = (input: Json) => toolOf("slack.send_message", input);

const proxied = (args: string, target = "slack.slack_send_message") =>
  toolOf("mcp_proxy.call", { target, arguments: args });

const native = (input: Json, tool = "mcp__slack__slack_send_message") =>
  programOf(tool, input);

const PLAIN = { channel_id: ALERTS, message: "Looking.", thread_ts: THREAD };

const REFUSED: readonly Case[] = [
  [
    "a post in the channel itself",
    sent(replyTo("Hi", { where: { kind: "channel" } })),
  ],
  [
    "a reply shown in the channel too",
    sent(replyTo("Hi", { where: thread({ reply_broadcast: true }) })),
  ],
  ["another channel", sent(replyTo("Hi", { channel_id: OTHER }))],
  ["a tag of the channel", sent(replyTo("<!channel> down"))],
  ["a tag of who is here", sent(replyTo("Look <!here|here>"))],
  ["a tag of everyone", sent(replyTo("<!everyone>"))],
  ["a tag in plain words", sent(replyTo("Down (@channel)"))],
  ["a group", sent(replyTo("<!subteam^S0123> look"))],
  ["a group by its handle", sent(replyTo("@primary-on-call look"))],
  ["a person or an app", sent(replyTo("<@U0123> look"))],
  [
    "a thread that is no ts",
    sent(replyTo("Hi", { where: thread({ ts: "last" }) })),
  ],
  ["a field it does not know", sent(replyTo("Hi", { blocks: [] }))],
  ["two threads", sent(replyTo("Hi", { thread_ts: "1700000000.000200" }))],
  [
    "another server's post in the channel",
    native({ channel_id: ALERTS, message: "Hi" }),
  ],
  [
    "another server's reply shown in the channel",
    native({ ...PLAIN, reply_broadcast: true }),
  ],
  ["a channel under two names", native({ ...PLAIN, channel: OTHER })],
  [
    "a channel given twice",
    proxied(
      `{"channel_id":"${ALERTS}","message":"Hi","thread_ts":"${THREAD}","channel_id":"${OTHER}"}`,
    ),
  ],
  [
    "a channel given twice, the right one last",
    proxied(
      `{"channel_id":"${OTHER}","message":"Hi","thread_ts":"${THREAD}", "channel_id" : "${ALERTS}"}`,
    ),
  ],
  [
    "a channel given twice, once in escapes",
    proxied(
      `{"channel\\u005fid":"${OTHER}","channel_id":"${ALERTS}","message":"Hi","thread_ts":"${THREAD}"}`,
    ),
  ],
  [
    "the same through Antigravity",
    programOf("call_mcp_tool", {
      ServerName: "slack",
      ToolName: "slack_send_message",
      Arguments: `{"channel_id":"${ALERTS}","message":"Hi","thread_ts":"${THREAD}","channel_id":"${OTHER}"}`,
    }),
  ],
  ["arguments that do not read", proxied("{")],
  [
    "a file",
    native({ filename: "log.txt" }, "mcp__slack__slack_get_file_upload_url"),
  ],
  [
    "the end of a file",
    native({ files: [] }, "mcp__slack__slack_complete_file_upload"),
  ],
  ["a canvas", native({ title: "Logs" }, "mcp__slack__slack_create_canvas")],
  [
    "a post for later",
    native(PLAIN, "mcp__slack__slack_schedule_message_later"),
  ],
  [
    "a server of another name",
    native(
      { channel_id: OTHER, payload: "Hi" },
      "mcp__chat__conversations_add_message",
    ),
  ],
  [
    "curl",
    commandOf(
      `curl -X POST https://slack.com/api/chat.postMessage -d channel=${OTHER}`,
    ),
  ],
  [
    "a webhook",
    commandOf(
      'curl -d \'{"text":"Hi"}\' https://hooks.slack.com/services/T0/B0/x',
    ),
  ],
  [
    "a script written to a file",
    programOf(
      "Write",
      {
        file_path: "/w/go.py",
        content: 'client.chat_postMessage(channel="x")',
      },
      "edit",
      "/w/go.py",
    ),
  ],
  [
    "a tool that sends any request",
    native(
      { method: "POST", url: "https://slack.com/api/files.upload" },
      "mcp__web__request",
    ),
  ],
  [
    "a channel said with a thread beside it",
    sent(replyTo("Hi", { where: thread({ kind: "channel" }) })),
  ],
];

const LET_THROUGH: readonly Case[] = [
  ["reading the channel", toolOf("slack.read_channel", { channel_id: OTHER })],
  ["reading through the proxy", proxied("{}", "slack.slack_read_thread")],
  [
    "looking for a channel",
    native({ query: "alerts" }, "mcp__slack__slack_search_channels"),
  ],
  ["watching the thread", toolOf("slack.watch", { channel_id: ALERTS })],
  [
    "reading by curl",
    commandOf("curl https://slack.com/api/conversations.replies?ts=1"),
  ],
  ["looking for the words", commandOf("grep -rn hooks.slack.com src")],
  [
    "a result that names Slack",
    toolOf("garden.leaveResult", {
      outcome: "found",
      words: "See hooks.slack.com",
    }),
  ],
  ["another tool", native({ message: "Hi" }, "mcp__github__add_comment")],
];

const REPLIES: readonly Case[] = [
  [
    "Tend's own tool",
    sent(replyTo("API errors since 09:00, mail a@kettle.example.")),
  ],
  [
    "through the proxy, with spaces and escapes",
    proxied(
      ` {"channel_id": "${ALERTS}", "message": "caf\\u00e9 \\"down\\"", "thread_ts": "${THREAD}"} `,
    ),
  ],
  ["another server's", native(PLAIN)],
  ["with the broadcast said off", native({ ...PLAIN, reply_broadcast: false })],
];

describe("what On-call's Agents send to Slack", () => {
  test.each(REFUSED.map((one) => [...one] as const))(
    "%s is no plain reply",
    (_name, gated) => {
      expect(slackSend(gated, ALERTS)).toEqual({ kind: "other" });
    },
  );

  test.each(LET_THROUGH.map((one) => [...one] as const))(
    "%s is no post",
    (_name, gated) => {
      expect(slackSend(gated, ALERTS)).toEqual({ kind: "none" });
    },
  );

  test.each(REPLIES.map((one) => [...one] as const))(
    "%s: a plain reply in the thread",
    (_name, gated) => {
      expect(slackSend(gated, ALERTS)).toEqual({
        kind: "reply",
        thread: { channel: ALERTS, ts: THREAD },
      });
    },
  );

  test("with no channel set, nothing is a reply", () => {
    expect(slackSend(sent(replyTo("Hi", { channel_id: "" })), "")).toEqual({
      kind: "other",
    });
  });
});

const guarded = async () => {
  const made = await responding([safetyRules, slack]);
  made.g.world.env.set("HOME", "/Users/person");
  const check = doneOf(await oncall.tools.check.call(made.home, {}));
  const decisions = check["decisions"] as readonly { readonly says: string }[];
  made.g.choose("safety-rules.decisions", decisions as unknown as Json);
  return { ...made, decisions };
};

describe("with Safety on and the decisions the check gives", () => {
  test("On-call's Agent replies without a question, and is refused every other post, also a channel given twice to another server", async () => {
    const { g, tendy } = await guarded();
    const replied = replyTo("Nobody acknowledged the Better Stack incident.");
    expect([
      await g.own(tendy, sent(replied)),
      await g.own(tendy, proxied(JSON.stringify(replied))),
    ]).toEqual([{ kind: "allow" }, { kind: "allow" }]);
    const refusal = {
      kind: "refuse",
      reason: `oncall refused it: ${onlyReplies(ALERTS)}`,
    };
    const twice = JSON.stringify(replied).replace(
      "{",
      `{"channel_id":"${OTHER}",`,
    );
    for (const gated of [
      sent(replyTo("Hi", { where: { kind: "channel" } })),
      proxied(twice, "chat.slack_send_message"),
    ])
      expect(JSON.stringify(await g.own(tendy, gated))).toContain(refusal.kind);
    expect(
      await g.own(tendy, commandOf("curl https://hooks.slack.com/x")),
    ).toMatchObject({ kind: "refuse" });
  });

  test("they allow any Agent a reply in that channel's threads, as they say, and no post in the channel or in another", async () => {
    const { g, decisions } = await guarded();
    expect(decisions.map((one) => one.says)).toEqual([
      `Any Agent, not only On-call's, may reply in the threads of the Slack channel ${ALERTS}`,
      `Any Agent, not only On-call's, may reply in the threads of the Slack channel ${ALERTS}`,
      `A Gardener may say in the threads of the Slack channel ${ALERTS} that On-call's Agent has stopped looking`,
    ]);
    const other = g.wear("agent");
    if (other.caller.kind !== "tendy") throw new Error("not a Tendy");
    const who = other.caller.who.tendy;
    const quoting = `x","where":{"kind":"thread","ts":"1","reply_broadcast":false}`;
    const kinds = [];
    for (const input of [
      replyTo("Hi"),
      replyTo(quoting, { where: { kind: "channel" } }),
      replyTo("Hi", { channel_id: OTHER }),
    ])
      for (const gated of [sent(input), proxied(JSON.stringify(input))])
        kinds.push((await g.own(who, gated)).kind);
    expect(kinds).toEqual([
      "allow",
      "allow",
      "refuse",
      "refuse",
      "refuse",
      "refuse",
    ]);
    const words = (message: string) => g.own(g.home, sent(replyTo(message)));
    expect([
      (await words(STOPPED_LOOKING)).kind,
      (await words("Hi")).kind,
    ]).toEqual(["allow", "refuse"]);
  });
});

test("a refused post says what is allowed, and in which channel", async () => {
  const { g, tendy } = await responding();
  expect(
    await g.own(tendy, native({ channel_id: OTHER, message: "Hi" })),
  ).toEqual({
    kind: "refuse",
    reason: `oncall refused it: ${onlyReplies(ALERTS)}`,
  });
});

describe("when an Agent stops looking", () => {
  const posting = async (takes: () => boolean) => {
    const made = await responding([slack]);
    const posts = pretendSlack(made.g, takes);
    await made.g.own(made.tendy, sent(replyTo("An agent is looking.")));
    owes(made.g, made.tendy, "open");
    await looks(made.g, 2);
    expect(posts).toEqual([]);
    return { ...made, posts };
  };

  const cards = (made: { readonly g: ReturnType<typeof setUp>["g"] }) =>
    made.g.record().asks.filter((one) => one.key?.startsWith("oncall stopped"));

  const last = {
    channel: ALERTS,
    thread: THREAD,
    message: expect.stringContaining(STOPPED_LOOKING),
  };

  test.each([
    ["it left its result or was stopped", "nothing"],
    ["it gave up", "missed"],
  ] as const)(
    "as %s, one last line in its thread says so, once",
    async (_name, owing) => {
      const made = await posting(() => true);
      owes(made.g, made.tendy, owing);
      await looks(made.g, 3);
      expect([made.posts, cards(made)]).toEqual([[last], []] as never);
    },
  );

  test("as it ended, the line comes all the same, also off shift and without a token", async () => {
    const made = await posting(() => true);
    made.g.choose("oncall.betterstack.token", "");
    await made.home.end(made.tendy, "enough");
    await looks(made.g, 2);
    expect(made.posts).toEqual([last] as never);
  });

  test("where Slack does not take the line, one card tells the person, naming the incident", async () => {
    const made = await posting(() => false);
    owes(made.g, made.tendy, "nothing");
    await looks(made.g, 3);
    expect(cards(made).map((one) => [one.wants, one.context])).toEqual([
      [
        {
          kind: "look",
          what: "Nobody looks at the incident 41 now",
          at: { kind: "none" },
        },
        expect.stringContaining(
          `The thread is ${THREAD} in the channel ${ALERTS}.`,
        ),
      ],
    ] as never);
  });

  test("as Tend could not start it again, the line comes", async () => {
    const made = await posting(() => true);
    const entry = made.g.roster
      .roster()
      .entries.find((one) => one.id === made.tendy)!;
    made.g.roster.put({
      ...entry,
      state: {
        kind: "stoppedByDaemon",
        revival: { kind: "refused", why: "no account" },
      },
    });
    await looks(made.g, 1);
    expect(made.posts).toEqual([last] as never);
  });

  test("one that never posted leaves no thread to tell", async () => {
    const made = await responding([slack]);
    const posts = pretendSlack(made.g, () => true);
    owes(made.g, made.tendy, "nothing");
    await looks(made.g, 2);
    expect([posts, cards(made), await outcomes(made)]).toEqual([
      [],
      [],
      ["settled"],
    ]);
  });
});

test("a post refused by On-call leaves no thread to tell", async () => {
  const made = await responding([slack]);
  const posts = pretendSlack(made.g, () => true);
  await made.g.own(made.tendy, sent(replyTo("<!here>")));
  owes(made.g, made.tendy, "nothing");
  await looks(made.g, 2);
  expect(posts).toEqual([]);
});

test("an incident of a shift that is over still gets its last line", async () => {
  const made = setUp([slack]);
  onShift(made);
  paged(made, "41");
  await looks(made.g, 1);
  const { tendy } = answering(made.g)[0]!;
  const posts = pretendSlack(made.g, () => true);
  await made.g.own(tendy, sent(replyTo("Looking.")));
  made.stack.now.schedules = () => "unreachable";
  made.g.clock.advance(12 * 60 * 60_000);
  owes(made.g, tendy, "nothing");
  await looks(made.g, 1);
  expect(posts).toHaveLength(1);
});

test("while the record of whom On-call started does not read, nobody else's posts are refused", async () => {
  const { home } = await responding();
  const over: Tend = {
    ...home,
    store: memoryStore({ started: "torn" }, () => false),
    caller: {
      kind: "supervisor",
      who: { kind: "tend" },
      toolkit: oncall.id,
      owner: "t-other" as TendyId,
      covers: "owner",
      role: null,
      garden: home.caller.garden,
    },
  };
  const ruled = (gated: GatedCall["gated"]) =>
    oncall.supervises!.supervisors[0]!.when(over, {
      gated,
    } as GatedCall);
  expect(
    await ruled(sent(replyTo("Hi", { where: { kind: "channel" } }))),
  ).toBeNull();
  expect(await ruled(commandOf("betterstack incident resolve 4"))).toBeString();
});
