import {
  callerOf,
  decodeWith,
  flag,
  isRecord,
  list,
  nullable,
  refusal,
  shownKey,
  struct,
  tellOnce,
  text,
  whole,
  type Answer,
  type Json,
  type ListenerDeclaration,
  type Outcome,
  type Tend,
  type TendyId,
  type Written,
} from "tend";

import {
  CHANNEL_WINDOW,
  countOf,
  look,
  namesIn,
  newsWords,
  newWhereWords,
  sawNews,
  whereWords,
  type News,
  type Place,
} from "./conversation";

export const REPLY_LOOK_MS = 60_000;

export const LETTERS_APART_MS = 60 * 60_000;

export const WAIT_FOR_MS = 24 * 60 * 60_000;

const REST_FOR_MS = 7 * WAIT_FOR_MS;

const REPLY = "a reply in Slack";

export type Waits = "reply" | "watch";

const KINDS: readonly Waits[] = ["reply", "watch"];

type Question = {
  readonly asked: string;
  readonly by: string | null;
  readonly names: readonly string[];
  readonly anyone: boolean;
};

export type Wait = Place & {
  readonly kind: Waits;
  readonly since: number;
  readonly question: Question;
};

type Letter = {
  readonly at: number;
  readonly asked: string;
  readonly read: string;
};

const SETTLED: Outcome = { kind: "settled" };

const PREFIX: Readonly<Record<Waits, string>> = {
  reply: "wait",
  watch: "watch",
};

const waitsOf = (kind: Waits, tendy: TendyId): string =>
  `${PREFIX[kind]}:${tendy}:`;

const keyOf = (kind: Waits, tendy: TendyId, place: Place): string =>
  `${waitsOf(kind, tendy)}${place.channel}:${place.thread ?? "channel"}`;

const toldOf = (tendy: TendyId): string => `told:${tendy}`;

const letterKey = (tendy: TendyId, channel: string): string =>
  `letter:${tendy}:${channel}`;

export const stampAt = (ms: number): string => (ms / 1000).toFixed(6);

const questionCodec = struct<Question>({
  asked: text,
  by: nullable(text),
  names: list(text),
  anyone: flag,
});

const letterCodec = struct<Letter>({ at: whole, asked: text, read: text });

const waitIn = (kind: Waits, kept: Json | null): Wait | null => {
  if (!isRecord(kept)) return null;
  const { channel, thread, since } = kept;
  if (
    typeof channel !== "string" ||
    (typeof thread !== "string" && thread !== null) ||
    typeof since !== "number"
  )
    return null;
  const read = decodeWith(questionCodec, kept["question"] ?? null);
  const question =
    read.kind === "decoded"
      ? read.value
      : { asked: stampAt(since), by: null, names: [], anyone: true };
  return { kind, channel, thread, since, question };
};

const rest = (
  tend: Tend,
  tendy: TendyId,
  wait: Omit<Wait, "question">,
): Promise<Answer> =>
  tend.promise(
    tendy,
    keyOf(wait.kind, tendy, wait),
    REPLY,
    wait.since + REST_FOR_MS - tend.world.clock.now(),
    "result",
  );

export const waitHere = async (
  tend: Tend,
  kind: Waits,
  tendy: TendyId,
  { channel, thread }: Place,
  question: Question | null,
): Promise<Written> => {
  const since = tend.world.clock.now();
  const kept = await tend.store.put(keyOf(kind, tendy, { channel, thread }), {
    channel,
    thread,
    since,
    question,
  });
  if (kept.kind === "written" && kind === "reply")
    await rest(tend, tendy, { kind, channel, thread, since });
  return kept;
};

export const waitForReply = async (
  tend: Tend,
  tendy: TendyId,
  place: Place,
  message: string,
  { asked, by }: Pick<Question, "asked" | "by">,
): Promise<string | null> => {
  const key = keyOf("reply", tendy, place);
  const before = waitIn("reply", await tend.store.get(key))?.question;
  const names = namesIn(message);
  const question = {
    asked: before?.asked ?? asked,
    by,
    names: [...new Set([...(before?.names ?? []), ...names])],
    anyone: names.length === 0 || by === null || before?.anyone === true,
  };
  const kept = await waitHere(tend, "reply", tendy, place, question);
  return kept.kind === "written" ? waitingWords(place, question) : null;
};

export const endWaits = async (
  tend: Tend,
  tendy: TendyId,
  place: Place,
): Promise<readonly string[] | null> => {
  const keys = await tend.store.keys();
  const held = KINDS.filter((kind) => keys.includes(keyOf(kind, tendy, place)));
  for (const kind of held) {
    const key = keyOf(kind, tendy, place);
    if ((await tend.store.remove(key)).kind !== "written") return null;
    if (kind === "reply") await tend.unpromise(tendy, key, null);
  }
  return held.map(
    (kind) =>
      `You no longer ${kind === "reply" ? "wait for a reply in" : "watch"} ${whereWords(place)}.`,
  );
};

const isDirect = (channel: string): boolean => /^[DUW]/.test(channel);

const wakesWords = (place: Place, { anyone, by }: Question): string => {
  if (place.thread === null) return "what is new there";
  if (isDirect(place.channel))
    return "a reply there, or any new message in its channel";
  return anyone
    ? `a reply there, and what is new in its channel at most once an hour, at once when it is by someone you mentioned${by === null ? "" : " or mentions you"}`
    : "a reply there, or a new message in its channel that is by someone you mentioned or that mentions you";
};

const waitingWords = (place: Place, question: Question): string =>
  `You are waiting for a reply in ${whereWords(place)}. Tend looks every minute and mails you ${wakesWords(place, question)}. End your turn instead of waiting in it; slack.unwatch ends the wait.`;

export const watchingWords = (place: Place): string =>
  `You watch ${whereWords(place)}. Tend looks there and in its channel every minute and mails you what is new until you call slack.unwatch, so end your turn instead of waiting in it.`;

const endsWait = (wait: Wait, news: News): boolean =>
  wait.kind === "reply" &&
  (wait.thread === null ? countOf(news) : news.thread.length) > 0;

const channelDelivery = (wait: Wait, news: News, hourPassed: boolean) => {
  const { asked, by, names, anyone } = wait.question;
  let edit: string | null = null;
  for (const post of news.posts) {
    if (post.ts <= asked) continue;
    const forIt =
      isDirect(wait.channel) ||
      (post.by !== null && names.includes(post.by)) ||
      (by !== null && post.names.includes(by));
    if ((forIt && !post.known) || (hourPassed && (forIt || anyone)))
      return { wake: true, edit: null };
    if (forIt && (edit === null || post.ts < edit)) edit = post.ts;
  }
  return { wake: false, edit };
};

const waiting = async (tend: Tend): Promise<readonly Wait[] | null> => {
  const me = callerOf(tend);
  if (me === null) return null;
  const keys = await tend.store.keys();
  const kept = KINDS.flatMap((kind) =>
    keys
      .filter((key) => key.startsWith(waitsOf(kind, me)))
      .sort()
      .map((key) => ({ kind, key })),
  );
  const waits = (
    await Promise.all(
      kept.map(async ({ kind, key }) =>
        waitIn(kind, await tend.store.get(key)),
      ),
    )
  ).filter((wait): wait is Wait => wait !== null);
  return waits.length === 0 ? null : waits;
};

const standsWords = (wait: Wait, over: boolean): string => {
  if (wait.kind === "watch")
    return "You still watch it: slack.unwatch stops that.";
  return over
    ? "You are no longer waiting there. Read it, and decide what to do next."
    : "Nobody has replied in the thread, so you still wait there. If this answers you, slack.unwatch ends the wait.";
};

const heardWords = (
  wait: Wait,
  news: News,
  late: boolean,
  over: boolean,
  unreadFrom: string | null,
  others: readonly Place[],
): string =>
  [
    ...(countOf(news) === 0
      ? []
      : [
          `New in ${newWhereWords(wait, news)}, ${wait.kind === "watch" ? "which you watch" : "where you asked for a reply"}:`,
          newsWords(news),
        ]),
    ...(news.channel.length === 0 || others.length === 0
      ? []
      : [
          `You also wait for a reply in ${others.map(whereWords).join(" and ")}, and what is new in the channel may be for that.`,
        ]),
    ...(late
      ? [`A day has passed since you asked in ${whereWords(wait)}.`]
      : []),
    ...(unreadFrom === null
      ? []
      : [
          `Tend read only the latest ${CHANNEL_WINDOW} messages of the channel, so there may be an answer further back. slack.read_channel with oldest "${unreadFrom}" reads the rest, and its cursor each further page.`,
        ]),
    standsWords(wait, over),
  ].join("\n\n");

const hear = async (tend: Tend, me: TendyId, wait: Wait): Promise<Outcome> => {
  const key = keyOf(wait.kind, me, wait);
  const pastItsDay =
    wait.kind === "reply" && tend.world.clock.now() - wait.since >= WAIT_FOR_MS;
  if (wait.kind === "reply" && !pastItsDay) await rest(tend, me, wait);
  const looked = await look(tend, me, wait);
  const current = await tend.store.get(key);
  if (current === null) {
    if (wait.kind === "reply") await tend.unpromise(me, key, null);
    return SETTLED;
  }
  if (looked.kind === "refused") {
    if (pastItsDay) await tend.unpromise(me, key, null);
    return looked.answer.kind === "refused"
      ? { kind: "failed", refusal: looked.answer.refusal }
      : {
          kind: "failed",
          refusal: refusal(
            "unreachable",
            `${whereWords(wait)} could not be read`,
          ),
        };
  }
  const { news, read } = looked;
  const now = tend.world.clock.now();
  const last = decodeWith(
    letterCodec,
    await tend.store.get(letterKey(me, wait.channel)),
  );
  const letter =
    last.kind === "decoded" && last.value.at > wait.since ? last.value : null;
  const hourPassed = letter === null || now - letter.at >= LETTERS_APART_MS;
  const replied = endsWait(wait, news);
  const late = pastItsDay && !replied;
  const over = pastItsDay || replied;
  const { asked } = wait.question;
  const told = letter !== null && letter.asked <= asked ? letter : null;
  const through = isRecord(current) ? current["through"] : null;
  const lastTold = told?.read ?? asked;
  const from =
    typeof through === "string" && through > lastTold ? through : lastTold;
  const readAll =
    read.length < CHANNEL_WINDOW ||
    (read.length === CHANNEL_WINDOW && !read.includes(null)) ||
    read.some((ts) => ts !== null && ts <= from);
  const saysNoMore = wait.kind === "watch" || replied;
  const pending = isRecord(current) ? current["pendingEdit"] : null;
  const missedEdit =
    typeof pending === "string" &&
    !read.slice(0, CHANNEL_WINDOW).includes(pending);
  const gap = (!readAll || missedEdit) && !saysNoMore;
  const { wake, edit } = saysNoMore
    ? { wake: countOf(news) > 0, edit: null }
    : channelDelivery(wait, news, hourPassed);
  const newest = read.find((ts) => ts !== null) ?? from;
  const progress = (fields: Record<string, Json>) =>
    tend.store.update(key, (held) =>
      isRecord(held) && held["since"] === wait.since
        ? { ...held, ...fields }
        : held,
    );
  if (!wake && !(gap && hourPassed) && !pastItsDay) {
    const earlier =
      edit !== null && (typeof pending !== "string" || edit < pending);
    const advanced = readAll && !wait.question.anyone && newest > from;
    if (earlier || advanced)
      await progress({
        ...(earlier ? { pendingEdit: edit } : {}),
        ...(advanced ? { through: newest } : {}),
      });
    return SETTLED;
  }
  const others = ((await waiting(tend)) ?? []).filter(
    (one) =>
      one.kind === "reply" &&
      one.channel === wait.channel &&
      (wait.kind === "watch" || one.thread !== wait.thread),
  );
  const unreadFrom = gap ? (missedEdit ? asked : from) : null;
  const words = heardWords(wait, news, late, over, unreadFrom, others);
  const mailed = await tellOnce(
    {
      store: tend.store,
      mail: (to, body) =>
        over ? tend.unpromise(to, key, body) : tend.mail(to, body),
    },
    toldOf(me),
    me,
    `${key}@${wait.since}:${shownKey(words)}`,
    words,
  );
  if (mailed.kind === "unsaid")
    return { kind: "failed", refusal: refusal("unreachable", mailed.why) };
  await sawNews(tend, me, wait.channel, news);
  await tend.store.transact((stored) => {
    const changes = new Map<string, Json | null>();
    if (news.channel.length > 0 || gap) {
      changes.set(letterKey(me, wait.channel), {
        at: now,
        asked: saysNoMore && !readAll ? newest : asked,
        read: newest,
      });
      const delivered = new Set(news.posts.map((post) => post.ts));
      for (const other of others) {
        const otherKey = keyOf(other.kind, me, other);
        const held = stored.get(otherKey);
        if (!isRecord(held) || held["since"] !== other.since) continue;
        const ts = held["pendingEdit"];
        if (
          typeof ts === "string" &&
          (delivered.has(ts) || (unreadFrom !== null && ts > unreadFrom))
        )
          changes.set(otherKey, { ...held, pendingEdit: null });
      }
    }
    const held = stored.get(key);
    if (isRecord(held) && held["since"] === wait.since) {
      if (over) changes.set(key, null);
      else if (pending)
        changes.set(key, { ...held, pendingEdit: null, through: newest });
    }
    return changes;
  });
  return SETTLED;
};

const hearAll = async (
  tend: Tend,
  waits: readonly Wait[],
): Promise<Outcome> => {
  const me = callerOf(tend);
  if (me === null) return SETTLED;
  const outcomes: Outcome[] = [];
  for (const wait of waits) outcomes.push(await hear(tend, me, wait));
  return outcomes.find((outcome) => outcome.kind !== "settled") ?? SETTLED;
};

export const replies: ListenerDeclaration<readonly Wait[]> = {
  id: "replies",
  every: REPLY_LOOK_MS,
  when: waiting,
  then: hearAll,
};

export const forgetWaits = async (
  tend: Tend,
  tendy: TendyId,
): Promise<void> => {
  const keys = (await tend.store.keys()).filter(
    (key) =>
      key.startsWith(waitsOf("reply", tendy)) ||
      key.startsWith(waitsOf("watch", tendy)) ||
      key.startsWith(letterKey(tendy, "")) ||
      key === toldOf(tendy),
  );
  for (const key of keys) await tend.store.remove(key);
};
