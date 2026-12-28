import { describe, expect, test } from "bun:test";

import type { GatedCall, Json, RosterEntry, Tend, TendyId } from "tend";
import { memoryStore } from "tend/testing";

import { BACKGROUND_WORK as DAEMONS_WORDS } from "../../apps/daemon/src/tendies/index";
import safetyRules from "../safety-rules/index";
import slack from "../slack/index";
import {
  ALERTS,
  answering,
  becomes,
  commandOf,
  doneOf,
  looks,
  type Made,
  onShift,
  outcomes,
  paged,
  pretendSlack,
  programOf,
  replyTo,
  responding,
  setUp,
  THREAD,
  toolOf,
} from "./fixtures";
import oncall, { LOOK_MS } from "./index";
import { BACKGROUND_WORK } from "./looking";
import { ENOUGH_STOPS } from "./responding";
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
  ["a tag in italics", sent(replyTo("_@here_ down"))],
  ["a tag with a full-width at sign", sent(replyTo("\uff20channel down"))],
  [
    "a webhook in a variable",
    commandOf(`curl -d '{"text":"Hi"}' "$SLACK_WEBHOOK_URL"`),
  ],
  [
    "a webhook in a variable of another name",
    commandOf('curl -d "$T" "$ALERTS_WEBHOOK_SLACK"'),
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

const AT = "2026-01-05T09:00:00.000Z";

type State = RosterEntry["state"];

const LOOKS: readonly (readonly [string, State])[] = [
  ["it works", { kind: "working", verb: "working", silentFor: null }],
  [
    "its command runs in the background",
    { kind: "waits", forStep: BACKGROUND_WORK },
  ],
];

const RESTS: readonly (readonly [string, State])[] = [
  ["it rests", { kind: "idle" }],
  ["a limit holds it", { kind: "held", until: { kind: "at", at: AT } }],
  [
    "its account is signed out",
    { kind: "held", until: { kind: "signIn", account: "work" } },
  ],
  [
    "it gave up",
    {
      kind: "missed",
      owes: "its result",
      owedTo: null,
      failure: "it stopped",
      at: AT,
    },
  ],
  [
    "it waits for the person",
    { kind: "waitingOnYou", ask: "ask-1" as never, since: AT },
  ],
  ["it waits for a reply", { kind: "waits", forStep: "a reply in Slack" }],
  ["it waits for a free turn", { kind: "waits", forStep: "a free turn" }],
  [
    "the daemon stopped it",
    { kind: "stoppedByDaemon", revival: { kind: "untried" } },
  ],
  [
    "it could not be started again",
    {
      kind: "stoppedByDaemon",
      revival: { kind: "refused", why: "no account" },
    },
  ],
  ["Home moves", { kind: "moving", to: "devbox" }],
  ["Home asks where to stay", { kind: "chooses", to: "devbox" }],
  ["Tend has a state On-call does not know", { kind: "dreaming" } as never],
];

const MINUTE_OF_LOOKS = 60_000 / LOOK_MS;

describe("whether somebody looks at an incident now", () => {
  const posting = async (takes: () => boolean = () => true) => {
    const made = await responding([slack]);
    const posts = pretendSlack(made.g, takes);
    const says = (words: string) =>
      made.g.own(made.tendy, sent(replyTo(words)));
    await says("An agent is looking.");
    return { ...made, posts, says };
  };

  const cards = (made: Pick<Made, "g">) =>
    made.g.record().asks.filter((one) => one.key?.startsWith("oncall stopped"));

  const last = {
    channel: ALERTS,
    thread: THREAD,
    message: expect.stringContaining(STOPPED_LOOKING),
  };

  test.each(LOOKS.map((one) => [...one] as const))(
    "somebody does while %s",
    async (_name, state) => {
      const made = await posting();
      becomes(made.g, made.tendy, state);
      await looks(made.g, 3 * MINUTE_OF_LOOKS);
      expect(made.posts).toEqual([]);
    },
  );

  test.each(RESTS.map((one) => [...one] as const))(
    "nobody does once %s for a minute, and one last line in the thread says so",
    async (_name, state) => {
      const made = await posting();
      becomes(made.g, made.tendy, state);
      await looks(made.g, MINUTE_OF_LOOKS);
      expect(made.posts).toEqual([]);
      await looks(made.g, 3 * MINUTE_OF_LOOKS);
      expect([made.posts, cards(made)]).toEqual([[last], []] as never);
    },
  );

  test("somebody does while a Tendy it started works, though it waits itself", async () => {
    const made = await posting();
    const started = doneOf(
      await made.g.tendOf(made.tendy).start({
        role: "agent",
        parent: made.tendy,
        name: null,
        brief: "help",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    )["started"] as TendyId;
    becomes(made.g, made.tendy, { kind: "waits", forStep: "Helper" });
    becomes(made.g, started, LOOKS[0]![1]);
    await looks(made.g, 2 * MINUTE_OF_LOOKS);
    expect(made.posts).toEqual([]);
    becomes(made.g, started, { kind: "idle" });
    await looks(made.g, 2 * MINUTE_OF_LOOKS);
    expect(made.posts).toHaveLength(1);
  });

  test("a short rest between two turns says nothing", async () => {
    const made = await posting();
    for (let turn = 0; turn < 4; turn += 1) {
      becomes(made.g, made.tendy, { kind: "idle" });
      await looks(made.g, MINUTE_OF_LOOKS - 1);
      becomes(made.g, made.tendy, LOOKS[0]![1]);
      await looks(made.g, 1);
    }
    expect(made.posts).toEqual([]);
  });

  test("an Agent woken later that posts again gets another last line, and one that posts nothing gets none", async () => {
    const made = await posting();
    const stops = async (): Promise<void> => {
      becomes(made.g, made.tendy, { kind: "idle" });
      await looks(made.g, 2 * MINUTE_OF_LOOKS);
    };
    await stops();
    becomes(made.g, made.tendy, LOOKS[0]![1]);
    await looks(made.g, 1);
    await stops();
    expect(made.posts).toHaveLength(1);
    becomes(made.g, made.tendy, LOOKS[0]![1]);
    await made.says("Looking into this again.");
    await looks(made.g, 2 * MINUTE_OF_LOOKS);
    expect(made.posts).toHaveLength(1);
    await stops();
    expect(made.posts).toHaveLength(2);
  });

  test("a post made while the last line goes out is not lost", async () => {
    const during: { post: (() => Promise<unknown>) | null } = { post: null };
    const made = await posting();
    const plain = made.posts;
    const g = made.g;
    const send = pretendSlack(g, () => {
      const post = during.post;
      during.post = null;
      void post?.();
      return true;
    });
    during.post = () => made.says("Looking again.");
    becomes(g, made.tendy, { kind: "idle" });
    await looks(g, 4 * MINUTE_OF_LOOKS);
    expect([plain.length, send.length]).toEqual([0, 2]);
  });

  test("after five last lines its Agent posts no more, so a thread that wakes it does not go on all night", async () => {
    const made = await posting();
    for (let stop = 0; stop < 5; stop += 1) {
      becomes(made.g, made.tendy, LOOKS[0]![1]);
      expect(await made.says("Looking again.")).not.toMatchObject({
        reason: `oncall refused it: ${ENOUGH_STOPS}`,
      });
      becomes(made.g, made.tendy, { kind: "idle" });
      await looks(made.g, 2 * MINUTE_OF_LOOKS);
    }
    expect(made.posts).toHaveLength(5);
    expect(await made.says("Looking again.")).toEqual({
      kind: "refuse",
      reason: `oncall refused it: ${ENOUGH_STOPS}`,
    });
  });

  test("nobody does as soon as it ended, and the line comes also without a token", async () => {
    const made = await posting();
    made.g.choose("oncall.betterstack.token", "");
    await made.home.end(made.tendy, "enough");
    await looks(made.g, 2);
    expect(made.posts).toEqual([last] as never);
  });

  test("where Slack does not take the line, one card tells the person, naming the incident", async () => {
    const made = await posting(() => false);
    becomes(made.g, made.tendy, { kind: "idle" });
    await looks(made.g, 3 * MINUTE_OF_LOOKS);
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

  test("one that never posted leaves no thread to tell", async () => {
    const made = await responding([slack]);
    const posts = pretendSlack(made.g, () => true);
    becomes(made.g, made.tendy, { kind: "idle" });
    await looks(made.g, 2 * MINUTE_OF_LOOKS);
    expect([posts, cards(made), await outcomes(made)]).toEqual([
      [],
      [],
      ["settled"],
    ]);
  });

  test("the words Tend has for background work are those On-call knows", () => {
    expect(BACKGROUND_WORK).toBe(DAEMONS_WORDS);
  });
});

test("a post refused by On-call leaves no thread to tell", async () => {
  const made = await responding([slack]);
  const posts = pretendSlack(made.g, () => true);
  await made.g.own(made.tendy, sent(replyTo("<!here>")));
  await made.home.end(made.tendy, "enough");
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
  await made.home.end(tendy, "enough");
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
