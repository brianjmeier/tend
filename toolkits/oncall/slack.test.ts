import { describe, expect, test } from "bun:test";

import type { GatedCall, Json, RosterEntry, Tend, TendyId } from "tend";
import { memoryStore } from "tend/testing";

import { BACKGROUND_WORK as DAEMONS_WORDS } from "../../apps/daemon/src/tendies/index";
import safetyRules from "../safety-rules/index";
import slack from "../slack/index";
import { REPLY_LOOK_MS } from "../slack/waits";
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
  withSafetyOff,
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
    "its running turn has gone quiet",
    { kind: "working", verb: "working", silentFor: 18 * 60_000 },
  ],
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

  const withoutSafety = (made: Made) => {
    const { code } = withSafetyOff(made);
    const watch = oncall.listens[0]!;
    return {
      ...oncall,
      supervises: null,
      listens: [
        {
          ...watch,
          when: (tend: Tend) => watch.when({ ...tend, code }),
          then: (tend: Tend, seen: unknown) =>
            watch.then({ ...tend, code }, seen),
        },
      ],
    };
  };

  const reply = async (g: Made["g"], tendy: TendyId) => {
    const agent = g.tendOf(tendy);
    doneOf(
      await agent.call("slack.read_thread", {
        channel_id: ALERTS,
        message_ts: THREAD,
        limit: null,
        oldest: null,
        latest: null,
        cursor: null,
      }),
    );
    doneOf(await agent.call("slack.send_message", replyTo("Looking.")));
  };

  const switched = async (atStart: "on" | "off") => {
    const made = setUp([slack]);
    const { g } = made;
    const off = withoutSafety(made);
    const posts = pretendSlack(g, () => true);
    onShift(made);
    paged(made, "41");
    if (atStart === "off") g.swap({ kind: "toolkit", toolkit: off });
    await looks(g, 1);
    const { tendy, brief } = answering(g)[0]!;
    g.swap({ kind: "toolkit", toolkit: atStart === "on" ? off : oncall });
    await reply(g, tendy);
    expect(posts).toHaveLength(1);
    becomes(g, tendy, { kind: "idle" }, "nothing");
    await looks(g, 3 * MINUTE_OF_LOOKS);
    return { brief, notices: posts.slice(1), shown: cards(made) };
  };

  test("Safety switched off before the first reply: On-call tells the person once without guessing a thread", async () => {
    const { brief, notices, shown } = await switched("on");
    expect(notices).toEqual([]);
    expect(shown.map((one) => one.key)).toEqual([
      expect.stringMatching(/^oncall stopped 41 /),
    ]);
    expect(brief).not.toContain("Tend refuses");
  });

  test("Safety switched on before the first reply: On-call alone announces the stop", async () => {
    const { brief, notices, shown } = await switched("off");
    expect(notices).toEqual([last] as never);
    expect(shown).toEqual([]);
    expect(brief).not.toContain("say in the thread that no agent looks");
  });

  test("a reply between two looks still gets a stop when Safety was off only for that reply", async () => {
    const made = await posting();
    const { g, tendy, posts } = made;
    becomes(g, tendy, { kind: "idle" });
    await looks(g, 2 * MINUTE_OF_LOOKS);
    expect(posts).toHaveLength(1);
    becomes(g, tendy, LOOKS[0]![1]);
    g.swap({ kind: "toolkit", toolkit: withoutSafety(made) });
    await reply(g, tendy);
    g.swap({ kind: "toolkit", toolkit: oncall });
    becomes(g, tendy, { kind: "idle" });
    await looks(g, MINUTE_OF_LOOKS - 1);
    expect(posts).toHaveLength(2);
    await looks(g, 2 * MINUTE_OF_LOOKS);
    expect(posts.slice(2)).toEqual([last] as never);
    g.restart();
    await looks(g, 2 * MINUTE_OF_LOOKS);
    expect(posts).toHaveLength(3);
  });

  test("without a saved claim Slack gets nothing until the next look can save it", async () => {
    const made = await posting();
    const { g, tendy, posts } = made;
    becomes(g, tendy, { kind: "idle" });
    await looks(g, MINUTE_OF_LOOKS);
    g.breakOnce({ keep: "oncall" }, 0);
    await looks(g, 1);
    expect(posts).toHaveLength(0);
    expect((await outcomes(made)).at(-1)).toContain("stop notice");
    await looks(g, MINUTE_OF_LOOKS);
    expect(posts).toEqual([last] as never);
    expect(cards(made)).toHaveLength(0);
  });

  test.each([false, true])(
    "a later successful Slack tool send gets its own stop notice (clock rollback=%s)",
    async (rollback) => {
      const made = await posting();
      const { g, tendy, posts } = made;
      becomes(g, tendy, { kind: "idle" });
      await looks(g, 2 * MINUTE_OF_LOOKS);
      expect(posts).toHaveLength(1);
      g.swap({ kind: "toolkit", toolkit: withoutSafety(made) });
      if (rollback) g.clock.stepWall(-10 * 60_000);
      becomes(g, tendy, LOOKS[0]![1]);
      await looks(g, 1);
      await reply(g, tendy);
      becomes(g, tendy, { kind: "idle" });
      await looks(g, 3 * MINUTE_OF_LOOKS);
      g.restart();
      await looks(g, 12 * MINUTE_OF_LOOKS);
      expect(cards(made)).toEqual([]);
      expect(posts).toHaveLength(3);
      expect(posts[2]).toEqual(last);
    },
  );

  test.each([false, true])(
    "successful sends are claimed once across restart and later rests without a post (clock rollback=%s)",
    async (rollback) => {
      const made = await responding([slack]);
      const { g, tendy } = made;
      const posts = pretendSlack(g, () => true);
      await reply(g, tendy);
      becomes(g, tendy, { kind: "idle" });
      await looks(g, 3 * MINUTE_OF_LOOKS);
      expect(posts).toHaveLength(2);
      expect(posts[1]).toEqual(last);
      g.swap({ kind: "toolkit", toolkit: withoutSafety(made) });

      for (let turn = 0; turn < 2; turn += 1) {
        if (rollback) g.clock.stepWall(-10 * 60_000);
        becomes(g, tendy, LOOKS[0]![1]);
        await looks(g, 1);
        if (turn === 0) await reply(g, tendy);
        g.restart();
        becomes(g, tendy, { kind: "idle" });
        await looks(g, 3 * MINUTE_OF_LOOKS);
        expect(posts).toHaveLength(4);
        expect(posts[3]).toEqual(last);
        g.restart();
        await looks(g, 12 * MINUTE_OF_LOOKS);
        expect(posts).toHaveLength(4);
        expect(cards(made)).toEqual([]);
      }

      const agent = g.tendOf(tendy);
      for (let read = 0; read < 25; read += 1)
        doneOf(
          await agent.call("slack.read_thread", {
            channel_id: ALERTS,
            message_ts: THREAD,
            limit: null,
            oldest: null,
            latest: null,
            cursor: null,
          }),
        );
      g.restart();
      await looks(g, 3 * MINUTE_OF_LOOKS);
      expect(posts).toHaveLength(4);
      expect(cards(made)).toEqual([]);
    },
  );

  test("a later send at the same timestamp is observed once, even after a failed stop save and restart", async () => {
    const made = await responding([slack]);
    const { g, tendy } = made;
    let breakSave = false;
    const posts = pretendSlack(g, () => {
      if (breakSave) {
        breakSave = false;
        g.breakOnce({ keep: "oncall" }, 0);
      }
      return true;
    });
    const at = g.clock.now();
    await reply(g, tendy);
    becomes(g, tendy, { kind: "idle" });
    await looks(g, 3 * MINUTE_OF_LOOKS);
    expect(posts).toHaveLength(2);
    g.swap({ kind: "toolkit", toolkit: withoutSafety(made) });
    becomes(g, tendy, LOOKS[0]![1]);
    await looks(g, 1);
    g.clock.stepWall(at - g.clock.now());
    await reply(g, tendy);
    breakSave = true;
    becomes(g, tendy, { kind: "idle" });
    await looks(g, MINUTE_OF_LOOKS + 2);
    expect(posts).toHaveLength(4);
    g.restart();
    await looks(g, 3 * MINUTE_OF_LOOKS);
    expect(posts).toHaveLength(4);
    expect(cards(made).map((one) => one.context)).toEqual([
      expect.stringContaining("could not confirm"),
    ]);
  });

  test("a stop sent just before a failed write is not posted again after restart", async () => {
    const made = await posting();
    const { g, tendy } = made;
    const notices = pretendSlack(g, () => {
      g.breakOnce({ keep: "oncall" }, 0);
      return true;
    });
    becomes(g, tendy, { kind: "idle" });
    await looks(g, MINUTE_OF_LOOKS + 1);
    expect(notices).toHaveLength(1);
    g.restart();
    await looks(g, 2 * MINUTE_OF_LOOKS);
    expect(notices).toHaveLength(1);
    expect(cards(made).map((one) => one.context)).toEqual([
      expect.stringContaining("could not confirm"),
    ]);
  });

  test("turning Listeners off mid-incident pauses the watch and stop notice until it resumes", async () => {
    const made = await posting();
    const { g, tendy, posts, stack } = made;
    const before = stack.asked();
    g.setListeners(g.home, "off");
    becomes(g, tendy, { kind: "idle" });
    await looks(g, 3 * MINUTE_OF_LOOKS);
    expect(stack.asked()).toEqual(before);
    expect(posts).toHaveLength(0);
    expect(cards(made)).toHaveLength(0);
    g.setListeners(g.home, "on");
    await looks(g, 3 * MINUTE_OF_LOOKS);
    expect(posts).toEqual([last] as never);
  });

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

  test("an Agent's own follow-up with needs_reply false leaves its earlier wait for a reply", async () => {
    const made = await responding([slack]);
    const posts = pretendSlack(made.g, () => true);
    const agent = made.g.tendOf(made.tendy);
    doneOf(
      await agent.call(
        "slack.send_message",
        replyTo("Can you check the deploy?", { needs_reply: true }),
      ),
    );
    expect(made.g.promised(made.tendy)).toHaveLength(1);
    const sent = doneOf(
      await agent.call(
        "slack.send_message",
        replyTo("The logs point to the API."),
      ),
    );
    expect(sent["since"]).toEqual([
      expect.stringContaining("The logs point to the API."),
    ]);
    await looks(made.g, REPLY_LOOK_MS / LOOK_MS);
    expect(made.g.promised(made.tendy)).toHaveLength(1);
    expect(
      made.g.record().mails.filter((one) => one.to === made.tendy),
    ).toEqual([]);
    posts.push({
      channel: ALERTS,
      thread: THREAD,
      message: "The deploy is checked.",
    });
    await looks(made.g, REPLY_LOOK_MS / LOOK_MS);
    expect(made.g.promised(made.tendy)).toHaveLength(0);
    expect(
      made.g
        .record()
        .mails.filter((one) => one.to === made.tendy)
        .map((one) => one.body),
    ).toEqual([expect.stringContaining("The deploy is checked.")]);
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
      expect(cards(made)).toHaveLength(stop === 4 ? 1 : 0);
    }
    expect(made.posts).toHaveLength(5);
    expect(cards(made).map((one) => one.context)).toEqual([
      expect.stringContaining("five stops"),
    ]);
    expect(await made.says("Looking again.")).toEqual({
      kind: "refuse",
      reason: `oncall refused it: ${ENOUGH_STOPS}`,
    });
    doneOf(await made.home.withdraw(cards(made)[0]!.id, "seen"));
    made.g.restart();
    await looks(made.g, 2 * MINUTE_OF_LOOKS);
    expect(cards(made)).toHaveLength(1);
    expect(made.posts).toHaveLength(5);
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

  test("an unknown thread is reported once after restart without claiming a reply", async () => {
    const made = setUp([slack]);
    const { g } = made;
    const posts = pretendSlack(g, () => true);
    onShift(made);
    paged(made, "41");
    g.swap({ kind: "toolkit", toolkit: withoutSafety(made) });
    await looks(g, 2);
    const { tendy } = answering(g)[0]!;
    becomes(g, tendy, { kind: "idle" });
    await looks(g, 3 * MINUTE_OF_LOOKS);
    expect(posts).toEqual([]);
    expect(cards(made)).toHaveLength(1);
    expect(cards(made)[0]!.context).toContain("does not know its Slack thread");
    g.restart();
    await looks(g, 3 * MINUTE_OF_LOOKS);
    expect(cards(made)).toHaveLength(1);
    expect(posts).toEqual([]);
  });

  test.each(["saved", "interrupted"])(
    "a stop after an unreviewed start (%s record) is reported once even if Safety is back on before the first check",
    async (record) => {
      const made = setUp([slack]);
      const { g } = made;
      const posts = pretendSlack(g, () => true);
      onShift(made);
      paged(made, "41");
      g.swap({ kind: "toolkit", toolkit: withoutSafety(made) });
      if (record === "interrupted") g.breakOnce({ keep: "oncall" }, 2);
      await looks(g, 1);
      const { tendy } = answering(g)[0]!;
      becomes(g, tendy, { kind: "idle" }, "nothing");
      g.swap({ kind: "toolkit", toolkit: oncall });
      await looks(g, 3 * MINUTE_OF_LOOKS);
      expect(answering(g)).toHaveLength(1);
      expect(cards(made)).toHaveLength(1);
      expect(posts).toEqual([]);
    },
  );

  test.each(["before rest", "during grace"] as const)(
    "turning Safety on %s still reports unreviewed work once in Tend",
    async (when) => {
      const made = await responding([slack]);
      const { g, tendy } = made;
      const posts = pretendSlack(g, () => true);
      g.swap({ kind: "toolkit", toolkit: withoutSafety(made) });
      await looks(g, 1);
      if (when === "before rest") g.swap({ kind: "toolkit", toolkit: oncall });
      becomes(g, tendy, { kind: "idle" }, "nothing");
      await looks(g, 1);
      if (when === "during grace") g.swap({ kind: "toolkit", toolkit: oncall });
      await looks(g, MINUTE_OF_LOOKS - 1);
      expect(cards(made)).toHaveLength(0);
      await looks(g, 1);
      const shown = cards(made);
      expect(shown).toHaveLength(1);
      g.restart();
      await looks(g, 2 * MINUTE_OF_LOOKS);
      expect(cards(made)).toEqual(shown);
      expect(posts).toEqual([]);
    },
  );

  test("turning Safety off after a reviewed stop does not invent a notice", async () => {
    const made = await responding([slack]);
    const { g, tendy } = made;
    const posts = pretendSlack(g, () => true);
    await looks(g, 1);
    becomes(g, tendy, { kind: "idle" }, "nothing");
    await looks(g, 2 * MINUTE_OF_LOOKS);
    g.swap({ kind: "toolkit", toolkit: withoutSafety(made) });
    await looks(g, 2 * MINUTE_OF_LOOKS);
    expect(cards(made)).toEqual([]);
    expect(posts).toEqual([]);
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

  test.each([
    ["a limit", { kind: "held", until: { kind: "at", at: AT } }],
    ["a reply", { kind: "waits", forStep: "a reply in Slack" }],
  ] as const)(
    "one held by %s before its first post is visible once, also after restart",
    async (_why, state) => {
      const made = await responding([slack]);
      const posts = pretendSlack(made.g, () => true);
      becomes(made.g, made.tendy, state);
      await looks(made.g, MINUTE_OF_LOOKS);
      expect(cards(made)).toHaveLength(0);
      await looks(made.g, 1);
      expect(cards(made).map((one) => one.context)).toEqual([
        expect.stringContaining("does not know its Slack thread"),
      ]);
      made.g.restart();
      await looks(made.g, 2 * MINUTE_OF_LOOKS);
      expect(cards(made)).toHaveLength(1);
      expect(posts).toEqual([]);
    },
  );

  const heldWithoutPosting = async (safety: "on" | "off") => {
    const made = setUp([slack]);
    const { g } = made;
    if (safety === "off")
      g.swap({ kind: "toolkit", toolkit: withoutSafety(made) });
    const posts = pretendSlack(g, () => true);
    onShift(made);
    paged(made, "41");
    await looks(g, 1);
    const { tendy } = answering(g)[0]!;
    return { ...made, posts, tendy };
  };

  test.each([
    ["on", false],
    ["on", true],
    ["off", false],
    ["off", true],
  ] as const)(
    "with Safety %s, each hold before a reply is visible once across restart (dismissed: %s)",
    async (safety, dismiss) => {
      const made = await heldWithoutPosting(safety);
      const { g, home, tendy, posts } = made;
      for (let hold = 1; hold <= 2; hold += 1) {
        becomes(g, tendy, {
          kind: "held",
          until: { kind: "signIn", account: "work" },
        });
        await looks(g, MINUTE_OF_LOOKS);
        expect(cards(made)).toHaveLength(hold - 1);
        await looks(g, 1);
        expect(cards(made)).toHaveLength(hold);
        const shown = cards(made).map((one) => [one.id, one.version]);
        if (dismiss)
          doneOf(await home.withdraw(cards(made).at(-1)!.id, "seen"));
        g.restart();
        await looks(g, 3 * MINUTE_OF_LOOKS);
        expect(cards(made).map((one) => [one.id, one.version])).toEqual(shown);
        expect(posts).toEqual([]);
        becomes(g, tendy, LOOKS[0]![1]);
        await looks(g, 1);
      }
    },
  );

  test.each(["on", "off"] as const)(
    "with Safety %s, reported holds before a reply leave all five Slack stops available",
    async (safety) => {
      const made = await heldWithoutPosting(safety);
      const { g, tendy, posts } = made;
      for (let hold = 0; hold < 6; hold += 1) {
        becomes(g, tendy, {
          kind: "held",
          until: { kind: "at", at: AT },
        });
        await looks(g, 2 * MINUTE_OF_LOOKS);
        becomes(g, tendy, LOOKS[0]![1]);
        await looks(g, 1);
      }
      expect(posts).toEqual([]);
      expect(
        cards(made).every((one) => !one.context.includes("five stops")),
      ).toBe(true);
      g.restart();
      g.swap({ kind: "toolkit", toolkit: oncall });
      for (let stop = 0; stop < 5; stop += 1) {
        becomes(g, tendy, LOOKS[0]![1]);
        await reply(g, tendy);
        becomes(g, tendy, { kind: "idle" });
        await looks(g, 2 * MINUTE_OF_LOOKS);
        expect(posts).toHaveLength((stop + 1) * 2);
        expect(posts.at(-1)).toEqual(last);
      }
      expect(await g.own(tendy, sent(replyTo("Looking again.")))).toEqual({
        kind: "refuse",
        reason: `oncall refused it: ${ENOUGH_STOPS}`,
      });
    },
  );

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
