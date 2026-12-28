import { isRecord, type Gated, type Json, type Tend } from "tend";

import { namedCall, textsOf, wordsIn } from "./silencing";

export type Thread = { readonly channel: string; readonly ts: string };

export const STOPPED_LOOKING =
  "The agent that looked into this has stopped, so no agent looks at it now. Better Stack says whether the incident is still open.";

export const onlyReplies = (channel: string): string =>
  `a Tendy On-call started posts in Slack only as a plain reply in a thread of the channel ${channel === "" ? "On-call is set to" : channel}: nothing in the channel itself or shown there too, nothing in another channel, no file, and nobody tagged. Take the ts of the thread from the incident's alert, and send only the channel, the words and that thread`;

const TS = /^\d{10}\.\d{6}$/;

// A group's handle and the app of Better Stack look like any other, so nobody is tagged.
const TAGS = /<[@!]|(?<![A-Za-z0-9])@[A-Za-z]/;

const FIELDS = new Set([
  "channel_id",
  "channel",
  "message",
  "text",
  "where",
  "thread_ts",
  "reply_broadcast",
  "needs_reply",
]);

type Input = { readonly [field: string]: Json };

const onlyOne = (input: Input, one: string, other: string): Json => {
  if (Object.hasOwn(input, one) && Object.hasOwn(input, other)) return null;
  return input[one] ?? input[other] ?? null;
};

const threadOf = (input: Input): Json => {
  if (!Object.hasOwn(input, "where"))
    return (input["reply_broadcast"] ?? false) === false
      ? (input["thread_ts"] ?? null)
      : null;
  const where = input["where"] as Json;
  return isRecord(where) &&
    where["kind"] === "thread" &&
    where["reply_broadcast"] === false &&
    Object.keys(where).length === 3 &&
    !Object.hasOwn(input, "thread_ts") &&
    !Object.hasOwn(input, "reply_broadcast")
    ? (where["ts"] as Json)
    : null;
};

/** The thread a send replies in, when it is a plain reply in that channel and nothing else. */
const replyIn = (input: Json, channel: string): Thread | null => {
  if (!isRecord(input)) return null;
  const said = input as Input;
  if (Object.keys(said).some((field) => !FIELDS.has(field))) return null;
  const words = onlyOne(said, "message", "text");
  const ts = threadOf(said);
  return channel !== "" &&
    onlyOne(said, "channel_id", "channel") === channel &&
    typeof words === "string" &&
    !TAGS.test(words.normalize("NFKC")) &&
    typeof ts === "string" &&
    TS.test(ts)
    ? { channel, ts }
    : null;
};

const SLACK_TOOL = /slack|(?:^|[._])(?:conversations|chat)_/i;

const LOOKS_IN_SLACK =
  /^(?:read|search|list|get|fetch|find|view|describe|history|replies|info|whats|watch|unwatch)$/;

const WRITES_IN_SLACK =
  /^(?:send|post|add|create|update|edit|set|delete|remove|schedule|draft|upload|complete|open|join|invite|archive)$/;

const SENDS_NOW = /^(?:send|post|reply)$/;

const SENDS_ELSE = /^(?:schedule|draft|update|edit|delete|upload)$/;

const sendsNow = (name: string): boolean => {
  const words = wordsIn(name);
  return (
    words.some((word) => SENDS_NOW.test(word)) &&
    !words.some((word) => SENDS_ELSE.test(word))
  );
};

const onlyLooksInSlack = (name: string): boolean => {
  const words = wordsIn(name);
  return (
    words.some((word) => LOOKS_IN_SLACK.test(word)) &&
    !words.some((word) => WRITES_IN_SLACK.test(word))
  );
};

const SENDS_TO_SLACK =
  /slack[\w-]*webhook|webhook[\w-]*slack|hooks\.slack\.com|files\.slack\.com|slack\.com\/api\/(?!(?:conversations\.(?:history|replies|info|list)|users\.(?:info|list)|search\.\w+)(?!\w))|\bchat[._](?:post|update|schedule|me)|\bfiles[._](?:upload|getupload|completeupload)/i;

type SlackSend =
  | { readonly kind: "none" }
  | { readonly kind: "reply"; readonly thread: Thread }
  | { readonly kind: "other" };

/** What a call sends to Slack, judged on what it holds once read. */
export const slackSend = (gated: Gated, channel: string): SlackSend => {
  const call = namedCall(gated);
  if (call !== null && SLACK_TOOL.test(call.name)) {
    if (onlyLooksInSlack(call.name)) return { kind: "none" };
    const thread = sendsNow(call.name) ? replyIn(call.input, channel) : null;
    return thread === null ? { kind: "other" } : { kind: "reply", thread };
  }
  return textsOf(gated).some((text) => SENDS_TO_SLACK.test(text))
    ? { kind: "other" }
    : { kind: "none" };
};

const closing = ({ channel, ts }: Thread): Json => ({
  channel_id: channel,
  message: STOPPED_LOOKING,
  where: { kind: "thread", ts, reply_broadcast: false },
  needs_reply: false,
});

const TRIES = 3;

/** Says in a thread that nobody looks any more, and whether it got there. Slack's send holds back once for what is new there. */
export const saidStopped = async (
  tend: Tend,
  thread: Thread,
): Promise<boolean> => {
  for (let at = 0; at < TRIES; at += 1) {
    const sent = await tend.call("slack.send_message", closing(thread));
    if (sent.kind === "done") return true;
    if (sent.kind !== "refused" || sent.refusal.kind.kind !== "gone")
      return false;
  }
  return false;
};

const escaped = (text: string): string => JSON.stringify(text).slice(1, -1);

/** What Safety is told, so that a reply at night waits for nobody. */
export const decisionsFor = (channel: string): readonly Json[] => {
  const place = `{"channel_id":"${channel}",`;
  const inThread = `"where":{"kind":"thread","ts":"*","reply_broadcast":false}`;
  const reply = `${place}*,${inThread}`;
  const stopped = `${place}"message":${JSON.stringify(STOPPED_LOOKING)},${inThread}`;
  const decision = (says: string, role: string, pattern: string): Json => ({
    says,
    grants: { kind: "allow", on: "tool", pattern },
    role,
    until: { kind: "never" },
  });
  const any = `Any Agent, not only On-call's, may reply in the threads of the Slack channel ${channel}`;
  return [
    decision(
      any,
      "agent",
      `mcp_proxy.call {"target":"slack.slack_send_message","arguments":"${escaped(reply)}*`,
    ),
    decision(any, "agent", `slack.send_message ${reply}*`),
    decision(
      `A Gardener may say in the threads of the Slack channel ${channel} that On-call's Agent has stopped looking`,
      "gardener",
      `slack.send_message ${stopped}*`,
    ),
  ];
};
