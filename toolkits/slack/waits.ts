import {
  callerOf,
  isRecord,
  refusal,
  shownKey,
  tellOnce,
  type Answer,
  type Json,
  type ListenerDeclaration,
  type Outcome,
  type Tend,
  type TendyId,
  type Written,
} from "tend";

import {
  countOf,
  look,
  newsWords,
  sawNews,
  whereWords,
  type News,
  type Place,
} from "./conversation";

export const REPLY_LOOK_MS = 60_000;

export const WAIT_FOR_MS = 24 * 60 * 60_000;

// The look that ends the wait ends the rest too. This is longer, so a machine that was off for days looks for the reply before the rest runs out.
const REST_FOR_MS = 7 * WAIT_FOR_MS;

const REPLY = "a reply in Slack";

export type Waits = "reply" | "watch";

export type Wait = Place & { readonly kind: Waits; readonly since: number };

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

const waitIn = (kind: Waits, kept: Json | null): Wait | null => {
  if (!isRecord(kept)) return null;
  const { channel, thread, since } = kept;
  return typeof channel === "string" &&
    (typeof thread === "string" || thread === null) &&
    typeof since === "number"
    ? { kind, channel, thread, since }
    : null;
};

/** Tells Tend, at each look, that its Tendy rests on the reply, so that a promise cut short comes back. */
const rest = (tend: Tend, tendy: TendyId, wait: Wait): Promise<Answer> =>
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
): Promise<Written> => {
  const since = tend.world.clock.now();
  const kept = await tend.store.put(keyOf(kind, tendy, { channel, thread }), {
    channel,
    thread,
    since,
  });
  if (kept.kind === "written" && kind === "reply")
    await rest(tend, tendy, { kind, channel, thread, since });
  return kept;
};

export const watches = async (
  tend: Tend,
  tendy: TendyId,
  place: Place,
): Promise<boolean> =>
  (await tend.store.get(keyOf("watch", tendy, place))) !== null;

export const unwatch = (
  tend: Tend,
  tendy: TendyId,
  place: Place,
): Promise<Written> => tend.store.remove(keyOf("watch", tendy, place));

export const waitingWords = (place: Place): string =>
  `You are waiting for a reply in ${whereWords(place)}. Tend looks there and in its channel every minute and mails you what is new, so end your turn instead of waiting in it.`;

export const watchingWords = (place: Place): string =>
  `You watch ${whereWords(place)}. Tend looks there and in its channel every minute and mails you what is new until you call slack.unwatch, so end your turn instead of waiting in it.`;

const endsWait = (wait: Wait, news: News): boolean =>
  wait.kind === "reply" &&
  (wait.thread === null ? countOf(news) : news.thread.length) > 0;

const waiting = async (tend: Tend): Promise<readonly Wait[] | null> => {
  const me = callerOf(tend);
  if (me === null) return null;
  const keys = await tend.store.keys();
  const kept = (["reply", "watch"] as const).flatMap((kind) =>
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

const watchedWords = (wait: Wait, news: News): string =>
  [
    `New in ${whereWords(wait)}, which you watch:`,
    newsWords(news),
    "You still watch it: slack.unwatch stops that.",
  ].join("\n\n");

const heardWords = (
  wait: Wait,
  news: News,
  late: boolean,
  over: boolean,
): string =>
  wait.kind === "watch"
    ? watchedWords(wait, news)
    : [
        ...(countOf(news) === 0
          ? []
          : [
              `New in ${whereWords(wait)}, where you asked for a reply:`,
              newsWords(news),
            ]),
        ...(late
          ? [`Nobody has replied in a day in ${whereWords(wait)}.`]
          : []),
        over
          ? "You are no longer waiting there. Read it, and decide what to do next."
          : "You are still waiting for a reply in the thread.",
      ].join("\n\n");

const hear = async (tend: Tend, me: TendyId, wait: Wait): Promise<Outcome> => {
  const key = keyOf(wait.kind, me, wait);
  const pastItsDay =
    wait.kind === "reply" && tend.world.clock.now() - wait.since >= WAIT_FOR_MS;
  if (wait.kind === "reply" && !pastItsDay) await rest(tend, me, wait);
  const looked = await look(tend, me, wait);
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
  if (countOf(looked.news) === 0 && !pastItsDay) return SETTLED;
  const replied = endsWait(wait, looked.news);
  const late = pastItsDay && !replied;
  const over = pastItsDay || replied;
  const words = heardWords(wait, looked.news, late, over);
  const told = await tellOnce(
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
  if (told.kind === "unsaid")
    return { kind: "failed", refusal: refusal("unreachable", told.why) };
  await sawNews(tend, me, wait.channel, looked.news);
  if (over) await tend.store.remove(key);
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
      key === toldOf(tendy),
  );
  for (const key of keys) await tend.store.remove(key);
};
