/// <reference lib="esnext.temporal" />
import {
  decodeWith,
  doneAll,
  flag,
  nullable,
  refused,
  struct,
  text,
  union,
  type Answer,
  type InferToolInput,
  type Tend,
} from "tend";
import { ask } from "./conversation";
import { checked, type ReadState } from "./read-state";
import { pageOf, type Hit } from "./search";

export const SEARCH = "slack_search_public_and_private";
const SEARCH_CALLS = 5;
const SEARCH_MS = 30_000;
const PAGE_BREAK_CHARS = 24_000;

type Since =
  { readonly kind: "dayBefore" } | { readonly kind: "at"; readonly at: string };

type Until =
  { readonly kind: "now" } | { readonly kind: "at"; readonly at: string };

const sinceCodec = union<Since>({ dayBefore: {}, at: { at: text } });

const untilCodec = union<Until>({ now: {}, at: { at: text } });

export const activityInput = {
  since: {
    type: "schema",
    schema: sinceCodec.schema,
    description:
      'where the time starts, inclusive: { kind: "dayBefore" } for 24 hours before until, or { kind: "at", at }',
  },
  until: {
    type: "schema",
    schema: untilCodec.schema,
    description:
      'where the time ends, exclusive: { kind: "now" }, or { kind: "at", at }',
  },
  cursor: {
    type: "schema",
    schema: nullable(text).schema,
    description:
      "the cursor a former answer's next named, or null for the first part",
  },
  check_read_state: "boolean",
} as const;

type Request = {
  readonly since: Since;
  readonly until: Until;
  readonly cursor: string | null;
  readonly check_read_state: boolean;
};

const requestCodec = struct<Request>({
  since: sinceCodec,
  until: untilCodec,
  cursor: nullable(text),
  check_read_state: flag,
});
type Window = {
  readonly since: Temporal.Instant;
  readonly until: Temporal.Instant;
};
type Progress =
  | { readonly coverage: "end_of_search"; readonly next: null }
  | {
      readonly coverage: "more";
      readonly next: Request;
      readonly not_read: { readonly since: string; readonly until: string };
    }
  | {
      readonly coverage: "incomplete";
      readonly next: Request | null;
      readonly problem: string;
    };

const moment = (value: string, zone: string) => {
  if (/^\d{4}-\d\d-\d\d$/.test(value))
    return Temporal.PlainDate.from(value).toZonedDateTime(zone).toInstant();
  return Temporal.Instant.from(value);
};

const windowOf = (tend: Tend, input: Request): Window | null => {
  const clock = tend.world.clock;
  const now = Temporal.Instant.fromEpochMilliseconds(clock.now());
  try {
    const until =
      input.until.kind === "now" ? now : moment(input.until.at, clock.zone());
    const since =
      input.since.kind === "dayBefore"
        ? until.subtract({ hours: 24 })
        : moment(input.since.at, clock.zone());
    if (
      Temporal.Instant.compare(since, until) >= 0 ||
      Temporal.Instant.compare(until, now) > 0
    )
      return null;
    return { since, until };
  } catch {
    return null;
  }
};

const instantOf = (ts: string) =>
  Temporal.Instant.fromEpochNanoseconds(BigInt(ts.replace(".", "")) * 1000n);

const beforeSecond = (until: Temporal.Instant) =>
  until.round({ smallestUnit: "second", roundingMode: "ceil" })
    .epochMilliseconds / 1000;

const oldestOf = (hits: Map<string, Hit>) =>
  [...hits.values()].map((hit) => hit.ts).sort()[0];

const readUntil = (oldest: string | undefined, { until }: Window) =>
  oldest === undefined ? until : instantOf(oldest).add({ microseconds: 1 });

const more = (
  window: Window,
  earlier: Temporal.Instant,
  next: Request,
): Progress => ({
  coverage: "more",
  next,
  not_read: { since: window.since.toString(), until: earlier.toString() },
});

const atSearchCap = (
  hits: Map<string, Hit>,
  window: Window,
  resume: Request,
): Progress => {
  const oldest = oldestOf(hits);
  const earlier = readUntil(oldest, window);
  if (beforeSecond(earlier) >= beforeSecond(window.until)) {
    return {
      coverage: "incomplete",
      next: null,
      problem:
        "Slack capped the search and a narrower time range could skip messages.",
    };
  }
  for (const [key, hit] of hits) if (hit.ts === oldest) hits.delete(key);
  return more(window, earlier, {
    ...resume,
    until: { kind: "at", at: earlier.toString() },
  });
};

const SLACK_ZONE_SLACK_HOURS = 48;

type SearchForm = "filters" | "query";

const search = (
  tend: Tend,
  { since, until }: Window,
  cursor: string | null,
  form: SearchForm,
) => {
  const filters = `after:${since.subtract({ hours: SLACK_ZONE_SLACK_HOURS }).toString().slice(0, 10)}`;
  return ask(tend, SEARCH, {
    ...(form === "query"
      ? { query: filters }
      : { filters, keywords: [], natural_language_query: "" }),
    after: String(Math.floor(since.epochMilliseconds / 1000)),
    before: String(beforeSecond(until)),
    only_my_channels: true,
    channel_types: "public_channel,private_channel,im,mpim",
    content_types: "messages",
    include_context: false,
    include_bots: true,
    sort: "timestamp",
    sort_dir: "desc",
    response_format: "detailed",
    limit: 20,
    ...(cursor === null ? {} : { cursor }),
  });
};

const needsQuery = (answer: Answer) =>
  answer.kind === "refused" &&
  /(?:required|missing|provide).{0,40}\bquery\b|\bquery\b\W+(?:is |field )?required/i.test(
    answer.refusal.why,
  );

const conversationsOf = (
  newest: readonly Hit[],
  state: ((hit: Hit) => ReadState) | null,
) => {
  const messageOf = (hit: Hit) => ({
    ts: hit.ts,
    at: instantOf(hit.ts).toString(),
    author: hit.author,
    thread_ts: hit.thread_ts,
    text: hit.text,
    ...(hit.permalink === null ? {} : { permalink: hit.permalink }),
    ...(state === null ? {} : { read_state: state(hit) }),
  });
  const groups = new Map<
    string,
    {
      channel_id: string;
      name: string;
      messages: ReturnType<typeof messageOf>[];
    }
  >();
  for (const hit of newest) {
    const { channel_id, name } = hit;
    const group = groups.get(channel_id) ?? { channel_id, name, messages: [] };
    group.messages.unshift(messageOf(hit));
    groups.set(channel_id, group);
  }
  return [...groups.values()];
};

export const whatsNew = async (
  tend: Tend,
  asked: InferToolInput<typeof activityInput>,
): Promise<Answer> => {
  const decoded = decodeWith(requestCodec, asked);
  if (decoded.kind === "refused")
    return refused(
      "invalid",
      `since is { kind: "dayBefore" } or { kind: "at", at }, until is { kind: "now" } or { kind: "at", at }, cursor is text or null, and check_read_state is true or false: ${decoded.why}`,
    );
  const input = decoded.value;
  const window = windowOf(tend, input);
  if (window === null)
    return refused(
      "invalid",
      "Use YYYY-MM-DD or a timestamp with its zone. since must precede until, which cannot be in the future.",
    );
  const { since, until } = window;
  const bounds = { since: since.toString(), until: until.toString() };
  const resume: Request = {
    since: { kind: "at", at: bounds.since },
    until: { kind: "at", at: bounds.until },
    cursor: null,
    check_read_state: input.check_read_state,
  };
  const hits = new Map<string, Hit>();
  const stop = tend.world.clock.monotonic() + SEARCH_MS;
  const finish = async (progress: Progress) => {
    const newest = [...hits.values()].sort((a, b) => b.ts.localeCompare(a.ts));
    const checkUntil = progress.coverage === "incomplete" ? 0 : stop;
    const state = input.check_read_state
      ? await checked(tend, newest, checkUntil)
      : null;
    return doneAll({
      ...bounds,
      ...progress,
      conversations: conversationsOf(newest, state),
    });
  };
  const cursors = new Set<string>();
  let cursor = input.cursor;
  let form: SearchForm = "filters";
  let calls = 0;
  let chars = 0;
  while (true) {
    if (cursor !== null) cursors.add(cursor);
    let answer = await search(tend, window, cursor, form);
    calls++;
    if (calls === 1 && answer.kind === "refused" && needsQuery(answer.answer)) {
      form = "query";
      answer = await search(tend, window, cursor, form);
      calls++;
    }
    if (answer.kind === "refused") {
      if (
        cursor === null ||
        hits.size === 0 ||
        answer.answer.kind !== "refused"
      )
        return answer.answer;
      return finish({
        coverage: "incomplete",
        next: { ...resume, cursor },
        problem: answer.answer.refusal.why,
      });
    }
    const page = pageOf(answer);
    if (page === null) {
      const problem =
        "Tend could not read Slack's search results or pagination. Some messages may be missing.";
      if (!hits.size) return refused("unreachable", problem);
      return finish({ coverage: "incomplete", next: null, problem });
    }
    for (const hit of page.hits) {
      const at = instantOf(hit.ts);
      const key = `${hit.channel_id}:${hit.ts}`;
      if (
        Temporal.Instant.compare(at, since) >= 0 &&
        Temporal.Instant.compare(at, until) < 0 &&
        !hits.has(key)
      ) {
        hits.set(key, hit);
        chars += hit.text.length;
      }
    }
    if (page.pagination.kind === "end")
      return finish({ coverage: "end_of_search", next: null });
    if (page.pagination.kind === "cap")
      return finish(atSearchCap(hits, window, resume));
    cursor = page.pagination.cursor;
    if (cursors.has(cursor))
      return finish({
        coverage: "incomplete",
        next: null,
        problem:
          "Slack repeated its search cursor. Older messages may be missing.",
      });
    if (
      calls >= SEARCH_CALLS ||
      chars >= PAGE_BREAK_CHARS ||
      tend.world.clock.monotonic() >= stop
    )
      return finish(
        more(window, readUntil(oldestOf(hits), window), { ...resume, cursor }),
      );
  }
};
