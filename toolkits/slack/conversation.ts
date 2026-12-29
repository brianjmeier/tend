import {
  isRecord,
  MCP_PROXY_RESULT,
  refused,
  shownKey,
  sleep,
  type Answer,
  type Json,
  type Tend,
  type TendyId,
  type Written,
} from "tend";

export const HOST = "mcp.slack.com";

export const CHANNEL_WINDOW = 15;

export const EMOJI_SEARCH_MS = 5_000;

const SEEN_AT_MOST = 1_200;

export type Place = {
  readonly channel: string;
  readonly thread: string | null;
};

export type Said =
  | {
      readonly kind: "said";
      readonly words: string;
      readonly structured: Json;
      readonly answer: Answer;
    }
  | { readonly kind: "refused"; readonly answer: Answer };

/** A message with something new in it. known is true when it was shown before and changed since. */
export type Post = {
  readonly ts: string;
  readonly by: string | null;
  readonly names: readonly string[];
  readonly known: boolean;
};

export type News = {
  readonly thread: readonly string[];
  readonly channel: readonly string[];
  readonly posts: readonly Post[];
};

export type Looked =
  | {
      readonly kind: "looked";
      readonly news: News;
      /** Each message Slack returned of the channel, newest first: its ts, or null where Tend cannot read it. */
      readonly read: readonly (string | null)[];
    }
  | { readonly kind: "refused"; readonly answer: Answer };

const textIn = (result: Json): string | null => {
  if (!isRecord(result) || !Array.isArray(result["content"])) return null;
  return result["content"]
    .flatMap((part) =>
      isRecord(part) && typeof part["text"] === "string" ? [part["text"]] : [],
    )
    .join("\n");
};

const messagesIn = (words: string): string => {
  try {
    const read: unknown = JSON.parse(words);
    return isRecord(read) && typeof read["messages"] === "string"
      ? read["messages"]
      : words;
  } catch {
    return words;
  }
};

export const ask = async (
  tend: Tend,
  tool: string,
  input: Json,
): Promise<Said> => {
  const answer = await tend.proxied(tool, input);
  if (answer.kind !== "done") return { kind: "refused", answer };
  const result = answer.done[MCP_PROXY_RESULT] ?? null;
  const words = textIn(result);
  if (words === null)
    return {
      kind: "refused",
      answer: refused(
        "unreachable",
        `Slack answered ${tool} in a shape this toolkit does not know, so nothing was done with it`,
      ),
    };
  if (isRecord(result) && result["isError"] === true)
    return {
      kind: "refused",
      answer: refused("unreachable", `Slack refused ${tool}: ${words}`),
    };
  const structured = isRecord(result)
    ? (result["structuredContent"] ?? null)
    : null;
  return { kind: "said", words, structured, answer };
};

const DRAWN = /:(tendy-[a-z0-9_-]+):/g;

export const drawingsIn = async (
  tend: Tend,
): Promise<ReadonlySet<string> | null> => {
  const answered = new AbortController();
  const late = sleep(
    tend.world.clock,
    EMOJI_SEARCH_MS,
    AbortSignal.any([tend.signal, answered.signal]),
  ).then(
    () => null,
    () => null,
  );
  try {
    const said = await Promise.race([
      ask(tend, "slack_search_emojis", { query: "tendy" }),
      late,
    ]);
    if (said === null || said.kind === "refused") return null;
    return new Set([...said.words.matchAll(DRAWN)].map((match) => match[1]!));
  } finally {
    answered.abort();
  }
};

export const blocksOf = (words: string): readonly string[] =>
  messagesIn(words)
    .split("\n\n")
    .map((block) => block.trim())
    .filter((block) => block !== "");

// Slack heads a message one way in a channel and another in a thread.
const HEADS = /^(?==== (?:Message from|THREAD) |--- Reply \d+ of \d+ ---)/m;

const STAMP = /^Message TS: (\d{10}\.\d{6})/m;

const WRITTEN_BY =
  /^(?:=== Message from .*\(([A-Z0-9]+)\) at |From: .*\(([A-Z0-9]+)\)$)/m;

export const namesIn = (words: string): readonly string[] =>
  [...words.matchAll(/<@([A-Z0-9]+)[|>]/g)].map((match) => match[1]!);

const bookOf = (tendy: TendyId, channel: string): string =>
  `seen:${tendy}:${channel}`;

const keysIn = (kept: Json | null): readonly string[] =>
  Array.isArray(kept)
    ? kept.filter((key): key is string => typeof key === "string")
    : [];

export const saw = (
  tend: Tend,
  tendy: TendyId,
  channel: string,
  blocks: readonly string[],
): Promise<Written> =>
  tend.store.update(bookOf(tendy, channel), (now) =>
    [
      ...new Set([
        ...keysIn(now),
        ...blocks.flatMap((block) => [
          shownKey(block),
          ...(STAMP.exec(block)?.slice(1) ?? []),
        ]),
      ]),
    ].slice(-SEEN_AT_MOST),
  );

export const sawNews = (
  tend: Tend,
  tendy: TendyId,
  channel: string,
  news: News,
): Promise<Written> =>
  saw(tend, tendy, channel, [...news.thread, ...news.channel]);

export const countOf = (news: News): number =>
  news.thread.length + news.channel.length;

export const look = async (
  tend: Tend,
  tendy: TendyId,
  place: Place,
): Promise<Looked> => {
  const thread =
    place.thread === null
      ? null
      : await ask(tend, "slack_read_thread", {
          channel_id: place.channel,
          message_ts: place.thread,
          response_format: "detailed",
        });
  if (thread !== null && thread.kind === "refused") return thread;
  const channel = await ask(tend, "slack_read_channel", {
    channel_id: place.channel,
    limit: CHANNEL_WINDOW + 1,
    response_format: "detailed",
  });
  if (channel.kind === "refused") return channel;
  const seen = new Set(
    keysIn(await tend.store.get(bookOf(tendy, place.channel))),
  );
  const freshIn = (messages: readonly string[]) =>
    messages.flatMap((message) => {
      const blocks = blocksOf(message);
      const unseen = blocks.filter((block) => !seen.has(shownKey(block)));
      if (unseen.length === 0) return [];
      const stamp = STAMP.exec(message);
      if (stamp === null) return [{ blocks: unseen, posts: [] }];
      const by = WRITTEN_BY.exec(message.slice(0, stamp.index));
      const known = seen.has(stamp[1]!);
      const post: Post = {
        ts: stamp[1]!,
        by: by?.[1] ?? by?.[2] ?? null,
        names: namesIn(message),
        known,
      };
      return [{ blocks: known ? unseen : blocks, posts: [post] }];
    });
  const inThread =
    thread === null ? [] : freshIn(messagesIn(thread.words).split(HEADS));
  const messages = messagesIn(channel.words).split(HEADS);
  const read = messages.filter((message) =>
    message.startsWith("=== Message from "),
  );
  // The extra timestamp distinguishes a full window from one with a gap.
  const inChannel = freshIn(
    read.length > CHANNEL_WINDOW ? messages.slice(0, -1) : messages,
  );
  const threadBlocks = inThread.flatMap(({ blocks }) => blocks);
  return {
    kind: "looked",
    news: {
      thread: threadBlocks,
      channel: inChannel
        .flatMap(({ blocks }) => blocks)
        .filter((block) => !threadBlocks.includes(block)),
      posts: [...inThread, ...inChannel].flatMap(({ posts }) => posts),
    },
    read: read.map((message) => STAMP.exec(message)?.[1] ?? null),
  };
};

const part = (title: string, blocks: readonly string[]): readonly string[] =>
  blocks.length === 0 ? [] : [`${title}\n\n${blocks.join("\n\n")}`];

export const newsWords = (news: News): string =>
  [
    ...part("In the thread:", news.thread),
    ...part("In the channel:", news.channel),
  ].join("\n\n");

export const whereWords = (place: Place): string =>
  place.thread === null
    ? `the Slack channel ${place.channel}`
    : `the Slack thread ${place.thread} of ${place.channel}`;

export const newWhereWords = (place: Place, news: News): string => {
  const where = whereWords(place);
  if (place.thread === null || news.channel.length === 0) return where;
  return news.thread.length === 0
    ? `the channel of ${where}`
    : `${where} and in its channel`;
};

export const forgetSeen = async (tend: Tend, tendy: TendyId): Promise<void> => {
  const books = (await tend.store.keys()).filter((key) =>
    key.startsWith(`seen:${tendy}:`),
  );
  for (const book of books) await tend.store.remove(book);
};
