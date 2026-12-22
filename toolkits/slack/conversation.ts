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

const SEEN_AT_MOST = 600;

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

export type News = {
  readonly thread: readonly string[];
  readonly channel: readonly string[];
};

export type Looked =
  | { readonly kind: "looked"; readonly news: News }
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
    [...new Set([...keysIn(now), ...blocks.map(shownKey)])].slice(
      -SEEN_AT_MOST,
    ),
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
    limit: CHANNEL_WINDOW,
    response_format: "detailed",
  });
  if (channel.kind === "refused") return channel;
  const seen = new Set(
    keysIn(await tend.store.get(bookOf(tendy, place.channel))),
  );
  const fresh = (blocks: readonly string[]): readonly string[] =>
    blocks.filter((block) => !seen.has(shownKey(block)));
  const inThread = fresh(thread === null ? [] : blocksOf(thread.words));
  return {
    kind: "looked",
    news: {
      thread: inThread,
      channel: fresh(blocksOf(channel.words)).filter(
        (block) => !inThread.includes(block),
      ),
    },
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

export const forgetSeen = async (tend: Tend, tendy: TendyId): Promise<void> => {
  const books = (await tend.store.keys()).filter((key) =>
    key.startsWith(`seen:${tendy}:`),
  );
  for (const book of books) await tend.store.remove(book);
};
