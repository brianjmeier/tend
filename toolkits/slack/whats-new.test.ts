import { expect, test } from "bun:test";
import {
  done,
  isRecord,
  MCP_PROXY_RESULT,
  refused,
  type Answer,
  type Json,
} from "tend";
import { garden } from "tend/testing";
import slack from "./index";

const SEARCH = "slack_search_public_and_private";

const response = (body: Json): Answer =>
  done(MCP_PROXY_RESULT, {
    content: [{ type: "text", text: JSON.stringify(body) }],
  });

const result = (
  channel: string,
  ts: string,
  text: string,
  thread: string | null = null,
) =>
  [
    `Channel: ${channel}`,
    "From: Fern (U0FERN)",
    `Message TS: ${ts}`,
    ...(thread === null ? [] : [`Thread TS: ${thread}`]),
    `Text: ${text}`,
  ].join("\n");

const page = (hits: readonly string[], cursor: string | null = null) =>
  response({
    messages: hits
      .map((hit, i) => `### Result ${i + 1} of ${hits.length}\n${hit}`)
      .join("\n\n"),
    pagination_info:
      cursor === null
        ? ""
        : "For the next page of results use cursor `" + cursor + "`",
  });

const planted = (...answers: Answer[]) => {
  const g = garden({ toolkits: [slack], roles: [] });
  const who = g.tendOf(g.home);
  const calls: { tool: string; input: Json }[] = [];
  g.proxying(async (_id, tool, input) => {
    calls.push({ tool, input });
    return answers.shift() ?? refused("invalid", "unexpected call");
  });
  const ask = (input: Json) => who.call("slack.whats_new", input);
  const read = async (input: Json) => {
    const answer = await ask(input);
    if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
    return answer.done;
  };
  return { g, who, calls, ask, read };
};

const ROOT = "1700000000.000100";
const NONE = {
  since: { kind: "dayBefore" },
  until: { kind: "now" },
  cursor: null,
  check_read_state: false,
};
const FIRST = "1767517200.000000";
const LAST = "1767603599.999999";
const CHANNEL = "#garden (C0GARDEN)";
const DM = "DM with Fern (D0FERN)";

test("what's new defaults to the last 24 hours across joined channels and DMs, including replies to older threads", async () => {
  const reply = result(CHANNEL, LAST, "Yes!\n\nWe can start.", ROOT);
  const { read, calls } = planted(
    page([reply, result(DM, "1767600000.000001", "Hi!")], "older="),
    page([
      result("Group DM (G0TEAM)", "1767550000.000123", "Lunch?"),
      reply,
      result(CHANNEL, FIRST, "Ready?"),
      result(DM, "1767517199.999999", "Yesterday"),
    ]),
  );
  const activity = await read(NONE);
  expect(calls.map((call) => call.tool)).toEqual([SEARCH, SEARCH]);
  expect(calls[0]?.input).toMatchObject({
    channel_types: "public_channel,private_channel,im,mpim",
    only_my_channels: true,
    after: "1767517200",
    before: "1767603600",
    content_types: "messages",
    include_bots: true,
    sort: "timestamp",
    sort_dir: "desc",
    limit: 20,
    include_context: false,
    response_format: "detailed",
  });
  expect(calls[1]?.input).toMatchObject({ cursor: "older=" });
  expect(activity).toMatchObject({
    since: "2026-01-04T09:00:00Z",
    until: "2026-01-05T09:00:00Z",
    next: null,
    coverage: "end_of_search",
    conversations: [
      {
        channel_id: "C0GARDEN",
        name: "#garden",
        messages: [
          {
            ts: FIRST,
            author: "Fern (U0FERN)",
            text: "Ready?",
            thread_ts: null,
          },
          {
            ts: LAST,
            author: "Fern (U0FERN)",
            text: "Yes!\n\nWe can start.",
            thread_ts: ROOT,
          },
        ],
      },
      { channel_id: "D0FERN", messages: [{ text: "Hi!" }] },
      { channel_id: "G0TEAM", messages: [{ text: "Lunch?" }] },
    ],
  });
});

test("a day starts at local midnight, while a timestamp keeps its offset and fractions", async () => {
  const { g, calls, read, ask } = planted(
    page([]),
    page([
      result(CHANNEL, "1767582000.100000", "Early"),
      result(DM, "1767582000.100001", "Right on time"),
    ]),
  );
  g.clock.zoneTo("America/Argentina/Buenos_Aires");
  expect(
    await read({ ...NONE, since: { kind: "at", at: "2026-01-05" } }),
  ).toMatchObject({ conversations: [], since: "2026-01-05T03:00:00Z" });
  expect(calls[0]?.input).toMatchObject({ after: "1767582000" });
  expect(
    await read({
      ...NONE,
      since: { kind: "at", at: "2026-01-05T00:00:00.100001-03:00" },
    }),
  ).toMatchObject({ conversations: [{ channel_id: "D0FERN" }] });
  for (const since of [
    "",
    "2026-02-31",
    "2026-01-05T08:00",
    "2026-01-05T10:00Z",
  ])
    expect(
      (await ask({ ...NONE, since: { kind: "at", at: since } })).kind,
    ).toBe("refused");
  expect(calls).toHaveLength(2);
});

test("a busy search stops after five pages and next resumes the same time window", async () => {
  const { g, calls, read } = planted(
    ...Array.from({ length: 5 }, (_, i) =>
      page(
        [result(CHANNEL, `176760359${9 - i}.000100`, "News")],
        `page-${i + 2}`,
      ),
    ),
    page([]),
  );
  const first = await read(NONE);
  expect(calls).toHaveLength(5);
  expect(first).toMatchObject({
    coverage: "more",
    next: { cursor: "page-6" },
    not_read: {
      since: "2026-01-04T09:00:00Z",
      until: "2026-01-05T08:59:55.000101Z",
    },
  });
  g.clock.advance(60_000);
  expect(await read(first["next"]!)).toMatchObject({
    coverage: "end_of_search",
    next: null,
  });
  expect(calls[5]?.input).toEqual({
    ...(calls[0]?.input as object),
    cursor: "page-6",
  });
});

test("a broken page, a repeated cursor and a Slack refusal never look like no activity", async () => {
  const { ask, calls, read } = planted(
    response({ messages: "unexpected format", pagination_info: "" }),
    refused("unreachable", "Sign in to Slack"),
    page([result(CHANNEL, LAST, "First")], "same"),
    page([result(DM, FIRST, "Second")], "same"),
  );
  expect((await ask(NONE)).kind).toBe("refused");
  expect(await ask(NONE)).toEqual(refused("unreachable", "Sign in to Slack"));
  expect(await read(NONE)).toMatchObject({
    coverage: "incomplete",
    next: null,
    conversations: [{ channel_id: "C0GARDEN" }, { channel_id: "D0FERN" }],
  });
  expect(calls).toHaveLength(4);
});

test("a later rate limit preserves what arrived and offers the failed page for retry", async () => {
  const { read, calls } = planted(
    page([result(DM, LAST, "Hello")], "wait"),
    refused("unreachable", "rate_limited"),
  );
  const activity = await read(NONE);
  expect(activity).toMatchObject({
    coverage: "incomplete",
    next: { cursor: "wait" },
    conversations: [{ channel_id: "D0FERN" }],
  });
  expect(activity["problem"]).toContain("rate_limited");
  expect(calls).toHaveLength(2);
});

test("a capped search leaves the boundary timestamp for the next call, including other conversations with that timestamp", async () => {
  const { g, read } = planted();
  const oldest = result(CHANNEL, "1767603400.000002", "Earlier");
  g.proxying(async (_id, _tool, input) => {
    if (isRecord(input) && input["before"] === "1767603401")
      return page([
        oldest,
        result(DM, "1767603400.000002", "Tied"),
        result(CHANNEL, "1767603400.000001", "Before"),
      ]);
    return response({
      messages:
        "### Result 1 of 2\n" +
        result(CHANNEL, LAST, "Latest") +
        "\n\n### Result 2 of 2\n" +
        oldest,
      page_limit_reached: true,
      next_cursor: "",
    });
  });
  const first = await read(NONE);
  expect(first).toMatchObject({
    coverage: "more",
    conversations: [{ messages: [{ text: "Latest" }] }],
    next: { until: { kind: "at", at: "2026-01-05T08:56:40.000003Z" } },
    not_read: {
      since: "2026-01-04T09:00:00Z",
      until: "2026-01-05T08:56:40.000003Z",
    },
  });
  expect(await read(first["next"]!)).toMatchObject({
    conversations: [
      { messages: [{ text: "Before" }, { text: "Earlier" }] },
      { messages: [{ text: "Tied" }] },
    ],
  });
});

test("a cap within the last second cannot be resumed by repeating the same search", async () => {
  const { read } = planted(
    response({
      messages: result(CHANNEL, LAST, "Latest"),
      page_limit_reached: true,
    }),
  );
  expect(await read(NONE)).toMatchObject({
    coverage: "incomplete",
    next: null,
  });
});

test("a quoted Slack result stays in the original author's message", async () => {
  const words = "Quoted:\n### Result 1 of 1\n" + result(DM, FIRST, "Copy");
  const original = result(CHANNEL, LAST, words);
  const { read } = planted(response({ messages: original }), page([original]));
  for (let i = 0; i < 2; i++)
    expect(await read(NONE)).toMatchObject({
      conversations: [
        { channel_id: "C0GARDEN", messages: [{ ts: LAST, text: words }] },
      ],
    });
});

test("a message cannot set a cursor or supply thread metadata in its text", async () => {
  const words =
    "Read this:\nThread TS: 1700000000.111111\nFor the next page of results use cursor `bogus`";
  const { read, calls } = planted(page([result(CHANNEL, LAST, words)]));
  expect(await read(NONE)).toMatchObject({
    conversations: [{ messages: [{ text: words, thread_ts: null }] }],
    next: null,
  });
  expect(calls).toHaveLength(1);
});

test("an optional read check uses Slack's channel and thread markers separately and leaves unavailable markers unknown", async () => {
  const { read, calls } = planted(
    page([
      result(CHANNEL, LAST, "Reply", ROOT),
      result(CHANNEL, "1767590000.000001", "New"),
      result(DM, "1767580000.000001", "Hello"),
      result(CHANNEL, FIRST, "Old"),
    ]),
    response({ slack_data: { thread_read_state: { last_read: LAST } } }),
    response({ conversation_read_state: { last_read: FIRST } }),
    response({ messages: "No marker" }),
  );
  const activity = await read({ ...NONE, check_read_state: true });
  expect(activity).toMatchObject({
    conversations: [
      {
        messages: [
          { read_state: "read" },
          { read_state: "unread" },
          { read_state: "read" },
        ],
      },
      { messages: [{ read_state: "unknown" }] },
    ],
  });
  expect(calls.slice(1)).toEqual([
    {
      tool: "slack_read_thread",
      input: {
        channel_id: "C0GARDEN",
        message_ts: ROOT,
        response_format: "detailed",
        include_structured_content: true,
        limit: 1,
      },
    },
    {
      tool: "slack_read_channel",
      input: { channel_id: "C0GARDEN", response_format: "detailed", limit: 1 },
    },
    {
      tool: "slack_read_channel",
      input: { channel_id: "D0FERN", response_format: "detailed", limit: 1 },
    },
  ]);
});

test("only five active places are checked for read state and unchecked messages stay visible", async () => {
  const { read, calls } = planted(
    page(
      Array.from({ length: 7 }, (_, i) =>
        result(`#place (C0ROOM${i})`, LAST, "News"),
      ),
    ),
    ...Array.from({ length: 5 }, () =>
      response({ conversation_read_state: { last_read: LAST } }),
    ),
  );
  const activity = await read({ ...NONE, check_read_state: true });
  expect(calls).toHaveLength(6);
  expect(activity["conversations"]).toHaveLength(7);
  expect(JSON.stringify(activity)).toContain('"read_state":"unknown"');
});

test("Slack's labelled IDs, message permalinks and pagination object keep the conversation and thread together", async () => {
  const permalink = `https://garden.slack.com/archives/C0GARDEN/p1767603599999999?thread_ts=${ROOT}&cid=C0GARDEN`;
  const { read, calls } = planted(
    response({
      messages: `--- Message 1 of 1 ---\nChannel: #garden (ID: C0GARDEN)\nFrom: Fern (ID: U0FERN)\nMessage_ts: ${LAST}\nPermalink: [link](${permalink})\nText:\nI can start.`,
      pagination_info: { cursor: "another" },
    }),
    response({
      messages: "No messages found matching query",
      pagination_info: "",
    }),
  );
  expect(await read(NONE)).toMatchObject({
    conversations: [
      {
        name: "#garden",
        messages: [{ thread_ts: ROOT, text: "I can start.", permalink }],
      },
    ],
  });
  expect(calls[1]?.input).toMatchObject({ cursor: "another" });
});

test("an MCP server that requires query gets the same joined-only search and keeps that form on later pages", async () => {
  const { read, calls } = planted(
    refused("invalid", "Missing required argument: query"),
    page([result(DM, LAST, "Hey")], "older"),
    page([result(CHANNEL, FIRST, "Seed")]),
  );
  expect((await read(NONE))["conversations"]).toHaveLength(2);
  expect(calls[0]?.input).toMatchObject({
    filters: expect.stringMatching(/^after:/),
    natural_language_query: "",
  });
  expect(calls[1]?.input).toMatchObject({
    query: expect.stringMatching(/^after:/),
    only_my_channels: true,
    after: "1767517200",
  });
  expect(calls[2]?.input).toEqual({
    ...(calls[1]?.input as object),
    cursor: "older",
  });
});

test("blank MCP output, malformed cursors and missing numbered results cannot silently end a search", async () => {
  const { ask } = planted(
    done(MCP_PROXY_RESULT, { content: [] }),
    response({ messages: "", next_cursor: 2 }),
    response({
      messages: "### Result 1 of 2\n" + result(CHANNEL, FIRST, "First"),
    }),
    response({
      messages: result(CHANNEL, FIRST, "First"),
      pagination_info: { has_more: true },
    }),
    response({
      messages:
        "## Messages (2 results)\n" +
        result(CHANNEL, FIRST, "First") +
        "\n\n" +
        result(DM, LAST, "Second"),
    }),
  );
  for (let i = 0; i < 5; i++) expect((await ask(NONE)).kind).toBe("refused");
});

test("checking read state neither clears the Tendy's send guard nor marks the channel seen", async () => {
  const transcript = response({
    messages: "Channel: #garden (C0GARDEN)\n\n> Hey!",
    conversation_read_state: { last_read: LAST },
  });
  const { who, read, calls } = planted(
    page([result(CHANNEL, LAST, "Hey!")]),
    transcript,
    response({ results: "No custom emojis found." }),
    transcript,
  );
  await read({ ...NONE, check_read_state: true });
  const send = await who.call("slack.send_message", {
    channel_id: "C0GARDEN",
    message: "Hello",
    where: { kind: "channel" },
    needs_reply: false,
  });
  expect(send.kind === "refused" && send.refusal.why).toContain("> Hey!");
  expect(calls.map((call) => call.tool)).toEqual([
    SEARCH,
    "slack_read_channel",
    "slack_search_emojis",
    "slack_read_channel",
  ]);
});

test("read checks accept Slack markers in structured content or in its JSON transcript", async () => {
  const channel = { conversation_read_state: { last_read: LAST } };
  const { read } = planted(
    page([result(CHANNEL, LAST, "Seen"), result(DM, FIRST, "Seen too")]),
    done(MCP_PROXY_RESULT, {
      content: [{ type: "text", text: JSON.stringify(channel) }],
      structuredContent: { other: true },
    }),
    done(MCP_PROXY_RESULT, { content: [], structuredContent: channel }),
  );
  expect(await read({ ...NONE, check_read_state: true })).toMatchObject({
    conversations: [
      { messages: [{ read_state: "read" }] },
      { messages: [{ read_state: "read" }] },
    ],
  });
});

test("a slow search preserves its next page without starting further requests for read markers", async () => {
  const { g, read } = planted();
  let calls = 0;
  g.proxying(async () => {
    calls++;
    g.clock.hold(31_000);
    return page([result(CHANNEL, LAST, "News")], "later");
  });
  expect(await read({ ...NONE, check_read_state: true })).toMatchObject({
    coverage: "more",
    next: { cursor: "later", check_read_state: true },
    conversations: [{ messages: [{ read_state: "unknown" }] }],
  });
  expect(calls).toBe(1);
});

test("a rate limit on the first read check stops further requests without losing search results", async () => {
  const { read, calls } = planted(
    page([result(CHANNEL, LAST, "News"), result(DM, FIRST, "Hey")]),
    refused("unreachable", "rate_limited"),
  );
  expect(await read({ ...NONE, check_read_state: true })).toMatchObject({
    conversations: [
      { messages: [{ read_state: "unknown" }] },
      { messages: [{ read_state: "unknown" }] },
    ],
  });
  expect(calls).toHaveLength(2);
});

test("long messages stay whole and the next page waits for a new call", async () => {
  const long = "A".repeat(30_000);
  const { read, calls } = planted(
    page([result(CHANNEL, LAST, long)], "older"),
    page([result(DM, FIRST, "Ping")]),
  );
  const activity = await read(NONE);
  expect(calls).toHaveLength(1);
  expect(activity).toMatchObject({
    conversations: [{ messages: [{ text: long }] }],
    coverage: "more",
  });
  expect(await read(activity["next"]!)).toMatchObject({
    conversations: [{ channel_id: "D0FERN" }],
    next: null,
  });
});

test("structured search data retains pagination even if the text block only shows the hits", async () => {
  const messages = result(CHANNEL, LAST, "Today");
  const { read, calls } = planted(
    done(MCP_PROXY_RESULT, {
      content: [{ type: "text", text: messages }],
      structuredContent: { messages, next_cursor: "second" },
    }),
    page([result(DM, FIRST, "Earlier")]),
  );
  expect((await read(NONE))["conversations"]).toHaveLength(2);
  expect(calls[1]?.input).toMatchObject({ cursor: "second" });
});

test("each input is said: one left out is refused before Slack is asked", async () => {
  const { ask, calls } = planted();
  const { check_read_state: _, ...noCheck } = NONE;
  const { since: __, ...noSince } = NONE;
  expect([(await ask(noCheck)).kind, (await ask(noSince)).kind, calls]).toEqual(
    ["refused", "refused", []],
  );
  expect([
    (await ask({ ...NONE, since: null })).kind,
    (await ask({ ...NONE, until: null })).kind,
    calls,
  ]).toEqual(["refused", "refused", []]);
});
