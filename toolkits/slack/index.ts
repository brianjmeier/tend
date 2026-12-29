import {
  callerOf,
  decodeWith,
  defineToolkit,
  doneAll,
  flag,
  nullable,
  refused,
  struct,
  text,
  union,
  whole,
  type Answer,
  type Json,
  type Tend,
} from "tend";

import { saidInSlack } from "../garden/voice";
import {
  ask,
  blocksOf,
  countOf,
  drawingsIn,
  forgetSeen,
  HOST,
  look,
  newsWords,
  saw,
  sawNews,
  whereWords,
  type Place,
} from "./conversation";
import {
  endWaits,
  forgetWaits,
  replies,
  stampAt,
  waitForReply,
  waitHere,
  watchingWords,
} from "./waits";
import { CHECKS } from "./read-state";
import { activityInput, SEARCH, whatsNew } from "./whats-new";

const ONLY_A_TENDY_SENDS =
  "only a Tendy sends to Slack through Tend: the person and a role write in Slack themselves";

const ONLY_A_TENDY_WATCHES =
  "only a Tendy watches Slack through Tend, since what is new is mailed to it";

const SENT_LINK = /\/archives\/[A-Z0-9]+\/p(\d{10})(\d{6})/;

const SENT_TS = /\b(\d{10}\.\d{6})\b/;

const sentAt = (words: string): string | null => {
  const link = SENT_LINK.exec(words);
  return link === null
    ? (SENT_TS.exec(words)?.[1] ?? null)
    : `${link[1]}.${link[2]}`;
};

const given = (input: { readonly [name: string]: Json }): Json =>
  Object.fromEntries(
    Object.entries(input).flatMap(([name, value]) =>
      value === null ? [] : [[name, value]],
    ),
  );

const yes = { ...flag, schema: { type: "boolean" } };

const count = { ...whole, schema: { type: "integer", minimum: 0 } };

type Where =
  | { readonly kind: "channel" }
  | {
      readonly kind: "thread";
      readonly ts: string;
      readonly reply_broadcast: boolean;
    };

const whereCodec = union<Where>({
  channel: {},
  thread: { ts: text, reply_broadcast: yes },
});

const WHERE_WORDS =
  '{ kind: "channel" } or { kind: "thread", ts, reply_broadcast }';

type Watched =
  | { readonly kind: "channel" }
  | { readonly kind: "thread"; readonly ts: string };

const watchedCodec = union<Watched>({ channel: {}, thread: { ts: text } });

const WATCHED_WORDS = '{ kind: "channel" } or { kind: "thread", ts }';

type Page = {
  readonly limit: number | null;
  readonly oldest: string | null;
  readonly latest: string | null;
  readonly cursor: string | null;
};

const pageCodec = struct<Page>({
  limit: nullable(count),
  oldest: nullable(text),
  latest: nullable(text),
  cursor: nullable(text),
});

const PAGE_WORDS =
  "limit is a whole number or null, and oldest, latest and cursor are text or null";

const heldBackWords = (place: Place, news: string): string =>
  `Not sent: ${whereWords(place)} has something you were not shown. Read it, then send what still fits, or nothing.\n\n${news}`;

const unkeptWords = (place: Place): string =>
  `The message went out, and Tend could not keep that you wait for a reply: look in ${whereWords(place)} yourself.`;

const NOTHING_TO_SAY =
  "Not sent: nothing is left to say beside the opening and the emoji Tend took out";

// What Slack's chat.postMessage takes as markdown_text.
const SLACK_TAKES = 12_000;

const tooLong = (words: string): Answer | null =>
  words.length <= SLACK_TAKES
    ? null
    : refused(
        "invalid",
        `Not sent: the message is ${words.length} characters, and Slack takes ${SLACK_TAKES} at most. Shorten it, or send it in parts.`,
      );

const leftOutWords = (
  names: readonly string[],
  lookedUp: boolean,
): string | null => {
  if (names.length === 0) return null;
  const shown = names.map((name) => `:${name}:`).join(", ");
  return lookedUp
    ? `this Slack workspace has no ${shown}`
    : `Tend could not look up this Slack workspace's emoji, so it took out ${shown}`;
};

type Sending = {
  readonly channel_id: string;
  readonly message: string;
  readonly where: Json;
  readonly needs_reply: boolean;
};

const send = async (tend: Tend, input: Sending): Promise<Answer> => {
  const me = callerOf(tend);
  if (me === null) return refused("denied", ONLY_A_TENDY_SENDS);
  const where = decodeWith(whereCodec, input.where);
  if (where.kind === "refused")
    return refused("invalid", `where is ${WHERE_WORDS}: ${where.why}`);
  const place: Place = {
    channel: input.channel_id,
    thread: where.value.kind === "thread" ? where.value.ts : null,
  };
  const written = tooLong(input.message);
  if (written !== null) return written;
  const drawings = await drawingsIn(tend);
  const said = saidInSlack(
    input.message,
    where.value.kind,
    drawings ?? new Set(),
  );
  if (said === null) return refused("invalid", NOTHING_TO_SAY);
  const opened = tooLong(said.words);
  if (opened !== null) return opened;
  const left_out = leftOutWords(said.leftOut, drawings !== null);
  const before = await look(tend, me, place);
  if (before.kind === "refused") return before.answer;
  if (countOf(before.news) > 0) {
    await sawNews(tend, me, place.channel, before.news);
    return refused("gone", heldBackWords(place, newsWords(before.news)));
  }
  const sending = { channel_id: input.channel_id, message: said.words };
  const sent = await ask(
    tend,
    "slack_send_message",
    where.value.kind === "thread"
      ? {
          ...sending,
          thread_ts: where.value.ts,
          reply_broadcast: where.value.reply_broadcast,
        }
      : sending,
  );
  if (sent.kind === "refused") return sent.answer;
  const ts = sentAt(sent.words);
  const watched: Place = {
    channel: place.channel,
    thread: place.thread ?? ts,
  };
  const after = await look(tend, me, watched);
  const since =
    after.kind === "looked"
      ? [...after.news.thread, ...after.news.channel]
      : [];
  if (after.kind === "looked")
    await sawNews(tend, me, watched.channel, after.news);
  if (!input.needs_reply)
    return doneAll({
      sent: sent.words,
      since,
      left_out,
      waiting: null,
    });
  const { news, read } = after.kind === "looked" ? after : before;
  const waiting = await waitForReply(tend, me, watched, input.message, {
    asked:
      ts ?? read.find((one) => one !== null) ?? stampAt(tend.world.clock.now()),
    by: news.posts.find((post) => post.ts === ts)?.by ?? null,
  });
  return doneAll({
    sent: sent.words,
    since,
    left_out,
    waiting: waiting ?? unkeptWords(watched),
  });
};

type Watching = { readonly channel_id: string; readonly where: Json };

const placeOf = (input: Watching): Place | string => {
  const where = decodeWith(watchedCodec, input.where);
  if (where.kind === "refused")
    return `where is ${WATCHED_WORDS}: ${where.why}`;
  return {
    channel: input.channel_id,
    thread: where.value.kind === "thread" ? where.value.ts : null,
  };
};

const watch = async (tend: Tend, input: Watching): Promise<Answer> => {
  const me = callerOf(tend);
  if (me === null) return refused("denied", ONLY_A_TENDY_WATCHES);
  const place = placeOf(input);
  if (typeof place === "string") return refused("invalid", place);
  const now = await look(tend, me, place);
  if (now.kind === "refused") return now.answer;
  await sawNews(tend, me, place.channel, now.news);
  const kept = await waitHere(tend, "watch", me, place, null);
  if (kept.kind !== "written")
    return refused(
      "unreachable",
      `Tend could not keep that you watch ${whereWords(place)}, so nothing is watched: look there yourself`,
    );
  return doneAll({
    watching: watchingWords(place),
    since: [...now.news.thread, ...now.news.channel],
  });
};

const unwatched = async (tend: Tend, input: Watching): Promise<Answer> => {
  const me = callerOf(tend);
  if (me === null) return refused("denied", ONLY_A_TENDY_WATCHES);
  const place = placeOf(input);
  if (typeof place === "string") return refused("invalid", place);
  const ended = await endWaits(tend, me, place);
  if (ended === null)
    return refused(
      "unreachable",
      `Tend could not end what you wait for in ${whereWords(place)}: call slack.unwatch again`,
    );
  return ended.length === 0
    ? refused(
        "invalid",
        `you do not watch ${whereWords(place)}, and you wait for no reply there`,
      )
    : doneAll({ ended });
};

type Paged = {
  readonly channel_id: string;
  readonly limit: Json;
  readonly oldest: Json;
  readonly latest: Json;
  readonly cursor: Json;
};

const read = async (
  tend: Tend,
  tool: string,
  input: Paged,
  at: { readonly [name: string]: string },
): Promise<Answer> => {
  const page = decodeWith(pageCodec, {
    limit: input.limit,
    oldest: input.oldest,
    latest: input.latest,
    cursor: input.cursor,
  });
  if (page.kind === "refused")
    return refused("invalid", `${PAGE_WORDS}: ${page.why}`);
  const channel = input.channel_id;
  const said = await ask(
    tend,
    tool,
    given({
      channel_id: channel,
      ...at,
      ...page.value,
      response_format: "detailed",
    }),
  );
  if (said.kind === "refused") return said.answer;
  const me = callerOf(tend);
  if (me !== null) await saw(tend, me, channel, blocksOf(said.words));
  return said.answer;
};

const PAGE = {
  limit: {
    type: "schema",
    schema: nullable(count).schema,
    description: "how many, 100 at most, or null for Slack's own",
  },
  oldest: {
    type: "schema",
    schema: nullable(text).schema,
    description: "the Slack ts the time starts at, or null",
  },
  latest: {
    type: "schema",
    schema: nullable(text).schema,
    description: "the Slack ts the time ends at, or null",
  },
  cursor: {
    type: "schema",
    schema: nullable(text).schema,
    description: "the next page a former answer named, or null for the first",
  },
} as const;

export default defineToolkit({
  id: "slack",
  name: "Slack",
  jobs: [],
  needs:
    "Requires a signed-in Slack MCP server at mcp.slack.com in this machine’s MCP servers. Keep the existing server and its name.",
  settings: [],
  secrets: [],
  tools: {
    send_message: {
      says: 'Sends a message to a Slack channel. where is { kind: "channel" } for the channel itself, or { kind: "thread", ts, reply_broadcast } for the thread whose first message has that ts, reply_broadcast true to show the reply in the channel too. Tend reads the thread and the channel first: when either holds something you were not shown, nothing is sent and the refusal carries it, so read it and send what still fits, or nothing. Tend opens every message with your name, also one the person asked you to send word for word, so write only what follows. When the news is good or light, end the sentence that carries it with one of your own emoji, such as :tendy-shipit: for what just went live, :tendy-party: for something finished, :tendy-love: for a thank you or :tendy-coffee: when there is no rush, and use none beside bad news. The speaking-as-tendy skill has them all. left_out in the answer names any that Tend took out, and why. needs_reply is true when your message asks for something: Tend then looks every minute and mails you a reply in the thread, a new message in the channel that is by someone your message mentions or that mentions you, and any new message in a direct message. A group direct message counts as a channel. When your message mentions nobody, Tend also mails you what else is new in the channel, at most once an hour. End your turn instead of waiting in it. slack.unwatch ends the wait, for example when you were answered elsewhere. The answer\'s since is what was new when it went out, your own message included.',
      input: {
        channel_id: "string",
        message: "string",
        where: {
          type: "schema",
          schema: whereCodec.schema,
          description: WHERE_WORDS,
        },
        needs_reply: "boolean",
      },
      onlyReads: false,
      reachesTendies: true,
      calledBy: "anyone",
      call: async (tend, input) => send(tend, input),
    },
    read_channel: {
      says: "Reads a Slack channel's messages, newest first, and keeps that you were shown them, so a send there is not held back for them. limit is how many, 100 at most; oldest and latest are Slack ts values that bound the time; cursor is the next page a former answer named. Each is null when it does not apply.",
      input: { channel_id: "string", ...PAGE },
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend, input) => read(tend, "slack_read_channel", input, {}),
    },
    read_thread: {
      says: "Reads a Slack thread, its first message and every reply, and keeps that you were shown them, so a send there is not held back for them. message_ts is the ts of the thread's first message; limit, oldest, latest and cursor page it as in slack.read_channel, each null when it does not apply.",
      input: { channel_id: "string", message_ts: "string", ...PAGE },
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend, input) =>
        read(tend, "slack_read_thread", input, {
          message_ts: input.message_ts,
        }),
    },
    whats_new: {
      says: `What's new in joined channels, DMs and group DMs from since (inclusive) to until (exclusive), each at YYYY-MM-DD in the machine's zone or a timestamp with an offset: since is { kind: "dayBefore" } for 24 hours before until or { kind: "at", at }, and until is { kind: "now" } or { kind: "at", at }. cursor is null for the first part. A busy window comes back in parts: coverage "more" names in not_read the time this answer has not reached yet, and next is the following call's input. A message missing from a part proves nothing; to find one message, topic or person, call ${SEARCH} on the Slack server at ${HOST} through mcp_proxy.call, or slack.read_channel. check_read_state true checks the read or unread status of up to ${CHECKS} active conversations or threads. Missing or unchecked markers give unknown. Slack search can lag.`,
      input: activityInput,
      onlyReads: true,
      calledBy: "anyone",
      call: whatsNew,
    },
    watch: {
      says: 'Watches a Slack thread or a whole channel that you did not write in: Tend looks there and in its channel every minute and mails you what is new until you call slack.unwatch. where is { kind: "channel" } for the whole channel, or { kind: "thread", ts } with the ts of the thread\'s first message, or of a message whose replies you want to hear. The answer\'s since is what is there now that you were not shown.',
      input: {
        channel_id: "string",
        where: {
          type: "schema",
          schema: watchedCodec.schema,
          description: WATCHED_WORDS,
        },
      },
      onlyReads: false,
      reachesTendies: false,
      calledBy: "anyone",
      call: async (tend, input) => watch(tend, input),
    },
    unwatch: {
      says: "Ends what you wait for in a Slack thread or channel: a watch you set with slack.watch, and the wait for a reply to what you sent with slack.send_message. channel_id and where name the thread or channel, and ended in the answer says what ended.",
      input: {
        channel_id: "string",
        where: {
          type: "schema",
          schema: watchedCodec.schema,
          description: WATCHED_WORDS,
        },
      },
      onlyReads: false,
      reachesTendies: false,
      calledBy: "anyone",
      call: async (tend, input) => unwatched(tend, input),
    },
  },
  listens: [replies],
  words: {},
  publishes: {},
  base: "withProgramTools",
  supervises: null,
  redefines: {
    host: HOST,
    tools: {
      slack_send_message: { kind: "changed", to: "send_message" },
      slack_read_channel: { kind: "changed", to: "read_channel" },
      slack_read_thread: { kind: "changed", to: "read_thread" },
    },
  },
  skills: [],
  components: {},
  results: [],
  ended: async (tend, { tendy }) => {
    await forgetSeen(tend, tendy);
    await forgetWaits(tend, tendy);
  },
});
