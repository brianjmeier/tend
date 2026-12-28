import {
  callerOf,
  decodeWith,
  filledSince,
  flag,
  list,
  nullable,
  outcomeOf,
  refusesNothing,
  struct,
  text,
  TOOL_DEADLINE_MS,
  whole,
  words,
  type Json,
  type Outcome,
  type SettingDeclaration,
  type Tend,
} from "tend";

import { client, faultWords, type Client } from "../github/client";
import {
  COMMENT_WINDOW,
  loginKey,
  sameIdentity,
  sameLogin,
  tends,
  type Author,
  type CheckSeen,
  type PrFacts,
  type Review,
} from "../github/facts";
import { reviewsBy } from "../github/pulls";
import { forTender, type Tended } from "./tender";
import { askedSince, BOT_NUDGE, headMoved } from "./landing";
import { atWrite, type Local } from "./at-write";
import { commitWaits, recordOf, unedited, type Edited } from "./depends";
import { byWatch } from "./acting";
import { leftWords, unmoved, unmovedOf, watchNo } from "./outvoted-plan";
import { madeSinceHead } from "./owes";
import { passesButApprovals } from "./gates";
import {
  failedOf,
  fresh,
  readRefusal,
  SETTLED,
  type PrRef,
  type Refused,
  invalid,
} from "./reads";
import { change, keyOf, type PrRecord } from "./record";
import { BOT_ASK, botOf, namedIn } from "./rulings";
import {
  answeredRefusal,
  blank,
  commentsPath,
  postedOf,
  lost,
  sentOnce,
  short,
  urlOf,
  wrote,
  type Wrote,
} from "./send";

export const NUDGE_AFTER_MINUTES = ["15", "30", "60"] as const;

type NudgeAfter = (typeof NUDGE_AFTER_MINUTES)[number];

const NUDGE_AFTER_WORDS: Readonly<Record<NudgeAfter, string>> = {
  "15": "15 minutes",
  "30": "30 minutes",
  "60": "An hour",
};

export const NUDGE_AFTER = "pr.botNudgeAfter";

export const NUDGE_AFTER_SETTING: SettingDeclaration = {
  shownOn: "agent",
  job: "pullRequests",
  id: NUDGE_AFTER,
  label: "How old a head is, its checks green, before the review bot is asked",
  default: "15",
  control: {
    kind: "select",
    options: NUDGE_AFTER_MINUTES.map((value) => ({
      value,
      words: NUDGE_AFTER_WORDS[value],
    })),
  },
  refuses: refusesNothing,
  critical: null,
};

const MINUTE_MS = 60_000;

const AT_WORK =
  /\b(review in progress|reviewing|currently processing|is working|working on it|nothing to review|no (?:new )?(?:changes|files) to review|review (?:was )?skipped)\b/i;

const RATE_LIMITED =
  /\b(rate limit exceeded|rate[- ]limited|(?:review|usage) limits? (?:reached|exceeded|hit)|reached (?:the|your) (?:review|usage) limit|quota (?:exceeded|reached)|exceeded (?:the|your) quota|too many requests)\b/i;

const LIMIT_ENDS = /\b(?:(?:available|possible) in|wait)\s+([^.\n]*)/i;

const SPAN = /(\d+)\s*(hour|minute|second)s?\b/gi;

const SPAN_MS: Readonly<Record<string, number>> = {
  hour: 60 * MINUTE_MS,
  minute: MINUTE_MS,
  second: 1000,
};

const limitEnds = (body: string, at: number): number | null => {
  if (!RATE_LIMITED.test(body)) return null;
  const spans = [...(LIMIT_ENDS.exec(body)?.[1] ?? "").matchAll(SPAN)];
  return spans.length === 0
    ? null
    : spans.reduce(
        (end, [, n, unit]) =>
          end + Number(n) * (SPAN_MS[String(unit).toLowerCase()] ?? 0),
        at,
      );
};

export const RETRY_AFTER_MS = 15 * MINUTE_MS;

export const MOST_ASKS = 3;

const RESOLVE_BOT = "pr.resolveBot";

const ASK_BOT = "pr.askBot";

const NAME_THE_BOT =
  'Name the review bot once with @, as in "@lint-owl review".';

const refusesUnnamed = (value: Json): string | null => {
  if (typeof value !== "string") return NAME_THE_BOT;
  return value.trim() === "" || namedIn(value).length === 1
    ? null
    : NAME_THE_BOT;
};

export const BOT_ASK_SETTING: SettingDeclaration = {
  shownOn: "agent",
  job: "pullRequests",
  id: BOT_ASK,
  label:
    "The comment that asks the review bot to review a head, up to three times, 15 minutes apart",
  default: "",
  control: { kind: "text", trims: true },
  refuses: refusesUnnamed,
  critical: {
    why: "it is posted on pull requests in your name",
    runs: "never",
  },
};

const isBot = (facts: PrFacts, who: Author | null): boolean =>
  who !== null && who.bot && !tends(facts, who);

const lastOfEachBot = (
  facts: PrFacts,
  bot: string | null,
): readonly string[] => [
  ...new Map(
    facts.comments
      .filter(
        (one) =>
          isBot(facts, one.by) &&
          (bot === null || sameLogin(one.by.login, bot)),
      )
      .map((one) => [loginKey(one.by.login), one.body]),
  ).values(),
];

const atWork = (facts: PrFacts, bot: string | null): boolean =>
  lastOfEachBot(facts, bot).some(
    (body) => !RATE_LIMITED.test(body) && AT_WORK.test(body),
  );

export const nudgeStop = (
  facts: PrFacts,
  record: PrRecord,
  nudge: string,
  now: number,
  afterMs: number,
): string | null => {
  if (facts.state !== "open") return `it is ${facts.state}`;
  if (!passesButApprovals(facts)) return "its checks are not green at the head";
  if (facts.headAt === null || now - Date.parse(facts.headAt) < afterMs)
    return "its head is younger than the age that asks again";
  const review =
    [...facts.reviews].reverse().find((one) => isBot(facts, one.by)) ?? null;
  if (review !== null && review.head === facts.head)
    return "the review bot already reviewed the head";
  if (atWork(facts, null))
    return "a review bot's last comment says it is at work or has nothing to review";
  if (record.nudged === facts.head || askedSince(facts, nudge))
    return "someone asked the review bot since the push";
  if (record.nudgeRefused === facts.head)
    return "the ask was refused at this head, and the Tendy it was made for was told";
  return null;
};

export const afterMsOf = (tend: Tend): number | null => {
  const read = tend.setting(NUDGE_AFTER, words(NUDGE_AFTER_MINUTES));
  return read.kind === "value" ? Number(read.value) * MINUTE_MS : null;
};

const refusedLetter = (tended: Tended, head: string, why: string): string =>
  `The review bot was not asked again on ${tended.link} at ${short(head)}: ${why}`;

const callOnClock = async (
  tend: Tend,
  tended: Tended,
  head: string,
  call: typeof ASK_BOT | typeof RESOLVE_BOT,
  letter: (why: string) => string,
): Promise<Outcome> => {
  const asked = await tend.call(call, {
    owner: tended.owner,
    repo: tended.repo,
    number: tended.number,
    head,
  });
  const no = unmovedOf(asked);
  if (no === null || no.because !== "githubSaidNo") return outcomeOf(asked);
  const me = callerOf(tend);
  if (me === null) return SETTLED;
  const kept = await change(tend, tended, (now) =>
    forTender(tend, now)
      ? { record: { ...now, nudgeRefused: head }, value: true }
      : { record: now, value: false },
  );
  if (kept.kind === "refused") return failedOf(kept);
  if (!kept.value) return SETTLED;
  const told = await tend.mail(me, letter(no.why));
  return told.kind === "done" ? SETTLED : outcomeOf(told);
};

type Due = Omit<PrFacts, "comments" | "threads" | "reviews">;

// The watch can rule out a write locally. Only the writer requests the bot's
// own review list and checks completeness immediately before a post.
type BotSeen = {
  readonly whole: boolean | "unchecked";
  readonly heads: readonly string[];
};

type Uncertain = {
  readonly attempts: number;
  readonly login: string | null;
  readonly before: readonly string[];
  readonly body: string;
  readonly sending: string | null;
};
type Slot = {
  readonly at: number;
  readonly sent: boolean;
  readonly uncertain: Uncertain | null;
  readonly limited: number | null;
};

export type Asks = { readonly head: string; readonly slots: readonly Slot[] };

const ASKS_PREFIX = "bot-asks:";

const asksKey = (ref: PrRef): string =>
  `${ASKS_PREFIX}${ref.owner.toLowerCase()}/${ref.repo.toLowerCase()}#${ref.number}`;

const uncertain = filledSince(
  { sending: null, attempts: 1, login: null },
  struct<Uncertain>({
    attempts: whole,
    login: nullable(text),
    before: list(text),
    body: text,
    sending: nullable(text),
  }),
);
const keptSlot = filledSince(
  { uncertain: null, limited: null },
  struct<Slot>({
    at: whole,
    sent: flag,
    uncertain: nullable(uncertain),
    limited: nullable(whole),
  }),
);
const keptAsks = nullable(struct<Asks>({ head: text, slots: list(keptSlot) }));

type Moved<T> = { readonly kind: "moved"; readonly value: T } | Refused;

const unreadable = (key: string, why: string): Refused => ({
  kind: "refused",
  missingPull: false,
  refusing: "invalid",
  why: `what pr keeps under ${key} does not read as this version's asks (${why}), so it is left as it is`,
});

const readAsks = async (
  tend: Pick<Tend, "store">,
  ref: PrRef,
): Promise<Moved<Asks | null>> => {
  const key = asksKey(ref);
  const read = decodeWith(keptAsks, await tend.store.get(key));
  return read.kind === "decoded"
    ? { kind: "moved", value: read.value }
    : unreadable(key, read.why);
};

const changeAsks = async <T>(
  tend: Pick<Tend, "store">,
  ref: PrRef,
  move: (asks: Asks | null) => {
    readonly asks: Asks | null;
    readonly value: T;
  },
): Promise<Moved<T>> => {
  const key = asksKey(ref);
  const outcome: { moved: Moved<T> | null } = { moved: null };
  const written = await tend.store.update(key, (now) => {
    const read = decodeWith(keptAsks, now);
    if (read.kind !== "decoded") {
      outcome.moved = unreadable(key, read.why);
      return now;
    }
    const moved = move(read.value);
    outcome.moved = { kind: "moved", value: moved.value };
    return moved.asks;
  });
  if (written.kind === "closed")
    return {
      kind: "refused",
      missingPull: false,
      refusing: "unreachable",
      why: `the call ended before pr could keep ${key}; nothing was kept`,
    };
  return (
    outcome.moved ?? {
      kind: "refused",
      missingPull: false,
      refusing: "unreachable",
      why: `the store did not change ${key}`,
    }
  );
};

const slotsAt = (asks: Asks | null, head: string): readonly Slot[] =>
  asks !== null && asks.head === head ? asks.slots : [];

const secondOf = (at: number): number => Math.floor(at / 1000) * 1000;

const confirmed = (at: number): Slot => ({
  at,
  sent: true,
  uncertain: null,
  limited: null,
});

const limitedOf = (
  facts: PrFacts,
  bot: string | null,
  slots: readonly Slot[],
): readonly Slot[] => {
  if (bot === null) return slots;
  const said = facts.comments
    .filter((one) => isBot(facts, one.by) && sameLogin(one.by.login, bot))
    .map((one) => ({
      body: one.body,
      at: Date.parse(one.edited ?? one.at ?? ""),
    }));
  return slots.map((slot, index) => {
    if (!slot.sent || slot.limited !== null) return slot;
    const next = slots[index + 1];
    const latest = said
      .filter(
        (one) =>
          one.at >= secondOf(slot.at) &&
          (next === undefined || one.at < secondOf(next.at)),
      )
      .reduce<(typeof said)[number] | null>(
        (last, one) => (last === null || one.at >= last.at ? one : last),
        null,
      );
    const until = latest === null ? null : limitEnds(latest.body, latest.at);
    return until === null ? slot : { ...slot, limited: until };
  });
};

const inFlight = (slot: Slot, now: number) =>
  (slot.uncertain === null || slot.uncertain.sending !== null) &&
  now - slot.at < TOOL_DEADLINE_MS;

const backingOff = (slot: Slot, now: number) => {
  const attempts = slot.uncertain?.attempts ?? 0;
  return (
    attempts >= 2 && now - slot.at < MINUTE_MS * 2 ** Math.min(6, attempts - 2)
  );
};

// An unanswered write is neither a confirmed comment nor permission to post
// again. Require a read spanning the attempt, and keep live senders exclusive.
const reconcile = (
  asks: Asks | null,
  facts: PrFacts,
  ask: string,
  readAt: number,
  complete = false,
): Asks | null => {
  const login = facts.tend;
  if (asks === null || asks.head !== facts.head || login === null) return asks;
  const found = asks.slots.flatMap((slot, index): Slot[] => {
    if (slot.sent) return [slot];
    const pending = slot.uncertain;
    // The HTTP timer starts only after the claim commits. A live sender
    // owns the claim until it settles or its enclosing tool is cancelled.
    if (inFlight(slot, readAt)) return [slot];
    const before = new Set(pending?.before);
    const body = pending?.body ?? ask;
    const sender = { login: pending?.login ?? login, bot: false };
    const next = asks.slots[index + 1];
    // The last surviving ID preserves order across clock skew and deletions.
    // Use local time only for old slots or a missing page boundary.
    let boundary = -1;
    for (const [i, comment] of facts.comments.entries())
      if (before.has(comment.id)) boundary = i;
    // A short page contained every old ID, so a new ID remains evidence
    // even if all the old comments were deleted.
    const ordered =
      pending !== null && (before.size < COMMENT_WINDOW || boundary >= 0);
    const matched = facts.comments.find(
      (comment, index) =>
        comment.at !== null &&
        sameIdentity(comment.by, sender) &&
        comment.body.trim() === body &&
        (ordered
          ? index > boundary
          : madeSinceHead(facts, comment.at) &&
            Date.parse(comment.at) >= secondOf(slot.at)) &&
        (!next || Date.parse(comment.at) < secondOf(next.at)),
    );
    if (matched?.at)
      return [confirmed(Math.max(slot.at, Date.parse(matched.at)))];
    // A second lost reply backs off transport retries, independently of
    // confirmed asks. A visible receipt always settles immediately.
    if (backingOff(slot, readAt)) return [slot];
    // A regular look reads only the latest comments. Only a complete
    // read at the point of retry can establish absence.
    return complete ? [] : [slot];
  });
  const slots = limitedOf(facts, botOf(ask), found);
  return slots.length === asks.slots.length &&
    slots.every((one, i) => one === asks.slots[i])
    ? asks
    : { head: asks.head, slots };
};

const CHECKING = "Tend is checking whether the previous request reached GitHub";

const countAt = (asks: Asks | null, head: string, now: number) => {
  const slots = slotsAt(asks, head);
  const posted = slots.filter((one) => one.sent);
  const last = posted.at(-1);
  const free = Math.min(
    MOST_ASKS,
    posted.filter((one) => one.limited !== null).length,
  );
  const named = last?.limited ?? null;
  const floor = last === undefined ? 0 : last.at + RETRY_AFTER_MS;
  return {
    asked: posted.length - free,
    checking: posted.length !== slots.length,
    limited: named !== null && named > floor,
    wait: Math.max(0, Math.max(named ?? 0, floor) - now),
  };
};

export const moreMinutes = (ms: number): string => {
  const n = Math.max(1, Math.ceil(ms / MINUTE_MS));
  return n === 1 ? "1 more minute" : `${n} more minutes`;
};

const othersGreen = (
  checks: readonly CheckSeen[],
  approvalChecks: readonly string[],
  bot: string,
): boolean =>
  checks.every(
    (one) =>
      one.ci === "green" ||
      approvalChecks.includes(one.name) ||
      (one.by !== null && sameLogin(one.by, bot)),
  );

const botRunning = (checks: readonly CheckSeen[], bot: string): boolean =>
  checks.some(
    (one) => one.ci === "running" && one.by !== null && sameLogin(one.by, bot),
  );

const botStop = (facts: Due, seen: BotSeen, bot: string): string | null => {
  const at = short(facts.head);
  if (facts.state !== "open") return `it is ${facts.state}`;
  if (seen.whole === false)
    return `GitHub lists only part of the review bot's reviews at ${at}, so a review by the bot there cannot be ruled out`;
  if (facts.checks === null)
    return `it has more checks than GitHub lists at ${at}, so the review bot's own cannot be told apart from the others`;
  if (botRunning(facts.checks, bot))
    return `the review bot's own check is running at ${at}`;
  if (!othersGreen(facts.checks, facts.approvalChecks, bot))
    return `a check other than the review bot's own is not done and green at ${at}`;
  if (seen.heads.includes(facts.head))
    return `the review bot already reviewed ${at}`;
  return null;
};

const askGates = (
  facts: Due,
  seen: BotSeen,
  bot: string,
  now: number,
  afterMs: number,
): string | null => {
  const at = short(facts.head);
  const stop = botStop(facts, seen, bot);
  if (stop !== null) return stop;
  if (facts.draft) return `it is a draft at ${at}`;
  if (facts.mergeable === "CONFLICTING") return `it has conflicts at ${at}`;
  if (facts.headAt === null || now - Date.parse(facts.headAt) < afterMs)
    return `its head ${at} is younger than the age that asks the review bot`;
  return null;
};

const askCount = (
  head: string,
  count: ReturnType<typeof countAt>,
): string | null => {
  if (count.checking) return CHECKING;
  if (count.asked >= MOST_ASKS)
    return `the review bot was asked three times at ${short(head)}`;
  if (count.wait > 0)
    return count.limited
      ? `the review bot said its review limit was reached after the last ask at ${short(head)}, so it is asked again in ${moreMinutes(count.wait)}`
      : `the last ask at ${short(head)} is less than 15 minutes old`;
  return null;
};

const resolveRipe = (
  facts: Due,
  seen: BotSeen,
  count: ReturnType<typeof countAt>,
  bot: string,
): boolean =>
  !count.checking &&
  count.asked >= MOST_ASKS &&
  !count.wait &&
  botStop(facts, seen, bot) === null;

const theBot =
  (bot: string) =>
  (one: Review): boolean =>
    one.by !== null && one.by.bot && sameLogin(one.by.login, bot);

const botHeads = (reviews: readonly Review[], bot: string): readonly string[] =>
  reviews
    .filter(theBot(bot))
    .flatMap((one) => (one.head === null ? [] : [one.head]));

const BOT_REVIEWS_WITHIN_MS = 15_000;

// A truncated watch can miss a review that the bot-specific query sees.
// This observation can only defer another watch call, never permit a write.
const holdKey = (ref: PrRef) => `bot-review-hold:${keyOf(ref)}`;
const holdScope = (facts: PrFacts, bot: string) =>
  JSON.stringify([facts.head, loginKey(bot), facts.tend, facts.whole]);
const holdShape = struct<{ scope: string; at: number; reviewed: boolean }>({
  scope: text,
  at: whole,
  reviewed: flag,
});
const reviewHold = async (
  tend: Tend,
  ref: PrRef,
  facts: PrFacts,
  bot: string,
) => {
  const kept = await tend.store.get(holdKey(ref));
  if (kept === null) return null;
  const hold = decodeWith(holdShape, kept);
  if (hold.kind !== "decoded" || hold.value.scope !== holdScope(facts, bot))
    return null;
  const elapsed = tend.world.clock.now() - hold.value.at;
  // Recheck a partial result after one skipped watch. Even a confirmed
  // review expires, in case GitHub later removes it.
  const wait = hold.value.reviewed ? 90 * MINUTE_MS : 30 * MINUTE_MS;
  return elapsed >= 0 && elapsed < wait ? hold.value : null;
};

const seenOf = async (
  tend: Tend,
  github: Client,
  ref: PrRef,
  facts: PrFacts,
  bot: string,
): Promise<
  | {
      readonly kind: "seen";
      readonly seen: BotSeen;
      readonly lastComment: string | null;
    }
  | Refused
> => {
  const read = await github.within(BOT_REVIEWS_WITHIN_MS, (bounded) =>
    reviewsBy(bounded, ref, ref.number, loginKey(bot)),
  );
  if (read.kind === "fault") return readRefusal(ref, read.fault);
  const seen = {
    whole:
      read.value.whole && (read.value.reviews.some(theBot(bot)) || facts.whole),
    heads: botHeads([...read.value.reviews, ...facts.reviews], bot),
  };
  const reviewed = seen.heads.includes(facts.head);
  if (byWatch(tend) && (reviewed || !seen.whole))
    await tend.store.put(holdKey(ref), {
      scope: holdScope(facts, bot),
      at: tend.world.clock.now(),
      reviewed,
    });
  return { kind: "seen", lastComment: read.value.lastComment, seen };
};

export type BotNext =
  | { readonly kind: "reviewed" }
  | { readonly kind: "checking"; readonly asked: number }
  | {
      readonly kind: "young";
      readonly asked: number;
      readonly ms: number;
      readonly limited: boolean;
    }
  | { readonly kind: "resolves"; readonly asked: number }
  | { readonly kind: "used"; readonly asked: number }
  | {
      readonly kind: "asks";
      readonly asked: number;
      readonly stop: string | null;
    };

export type BotLook = { readonly bot: string; readonly next: BotNext };

const resolvingOf = (
  facts: PrFacts,
  record: PrRecord,
  resolve: string,
  bot: string,
): boolean =>
  resolve !== "" &&
  record.nudged !== facts.head &&
  !askedSince(facts, resolve) &&
  !atWork(facts, bot);

const botNext = (
  facts: PrFacts,
  seen: BotSeen,
  asks: Asks | null,
  bot: string,
  now: number,
  afterMs: number,
  resolving: boolean,
): BotNext => {
  if (seen.heads.includes(facts.head)) return { kind: "reviewed" };
  const count = countAt(asks, facts.head, now);
  const { asked, wait, checking, limited } = count;
  const stop = askGates(facts, seen, bot, now, afterMs);
  if (checking && stop === null) return { kind: "checking", asked };
  if (wait > 0) return { kind: "young", asked, ms: wait, limited };
  if (asked >= MOST_ASKS)
    return resolving && resolveRipe(facts, seen, count, bot)
      ? { kind: "resolves", asked }
      : { kind: "used", asked };
  return { kind: "asks", asked, stop };
};

export const botLookAt = (
  facts: PrFacts,
  record: PrRecord,
  bot: string,
  asks: Asks | null,
  now: number,
  afterMs: number,
  resolve: string,
): BotLook => ({
  bot: loginKey(bot),
  next: botNext(
    facts,
    { whole: facts.whole, heads: botHeads(facts.reviews, bot) },
    asks,
    bot,
    now,
    afterMs,
    resolvingOf(facts, record, resolve, bot),
  ),
});

export const botLookOf = async (
  tend: Tend,
  ref: PrRef,
  facts: PrFacts,
  record: PrRecord,
): Promise<BotLook | null> => {
  const bot = botOf(settingOf(tend, BOT_ASK));
  const afterMs = afterMsOf(tend);
  if (bot === null || afterMs === null) return null;
  const hold = await reviewHold(tend, ref, facts, bot);
  if (hold?.reviewed) return { bot: loginKey(bot), next: { kind: "reviewed" } };
  const asks = await readAsks(tend, ref);
  return botLookAt(
    hold ? { ...facts, whole: false } : facts,
    record,
    bot,
    asks.kind === "moved"
      ? reconcile(
          asks.value,
          facts,
          settingOf(tend, BOT_ASK),
          tend.world.clock.now(),
        )
      : null,
    tend.world.clock.now(),
    afterMs,
    settingOf(tend, BOT_NUDGE),
  );
};

export const settingOf = (tend: Tend, id: string): string => {
  const read = tend.setting(id, text);
  return read.kind === "value" ? read.value.trim() : "";
};

const nothing = (ref: PrRef, why: string): Wrote =>
  wrote({ posted: null, done: `#${ref.number}: ${why}; nothing was posted` });

const settledClaim = (
  asks: Asks | null,
  head: string,
  sending: string,
  result: Slot | null,
): Asks | null => {
  if (
    !asks ||
    asks.head !== head ||
    asks.slots.at(-1)?.uncertain?.sending !== sending
  )
    return asks;
  const earlier = asks.slots.slice(0, -1);
  return { head, slots: result === null ? earlier : [...earlier, result] };
};

const ASK_WHAT = "the comment asking the review bot for a review";

export const askBot = async (
  tend: Tend,
  ref: PrRef,
  head: string,
): Promise<Wrote> => {
  const ask = settingOf(tend, BOT_ASK);
  if (blank(ask))
    return invalid(
      `${BOT_ASK} is empty: no comment asks the review bot for a review; the person sets it in settings`,
    );
  const bot = botOf(ask);
  const afterMs = afterMsOf(tend);
  if (bot === null)
    return invalid(
      `${BOT_ASK} does not name one review bot with @; the person sets it in settings`,
    );
  if (afterMs === null)
    return invalid(
      `the value chosen for ${NUDGE_AFTER} is not one of ${NUDGE_AFTER_MINUTES.join(", ")}; choose it again in settings`,
    );
  const github = client(tend);
  const readAt = tend.world.clock.now();
  const snapshot = await readAsks(tend, ref);
  if (snapshot.kind === "refused") return snapshot;
  const unresolved = slotsAt(snapshot.value, head).filter((slot) => !slot.sent);
  const pendingReceipt = unresolved.length > 0;
  const previous = unresolved[0]?.uncertain;
  const before = await fresh(
    tend,
    ref,
    pendingReceipt ? { since: new Set(previous?.before) } : "all",
    github,
  );
  if (before.kind !== "found") return before;
  const facts = before.facts;
  if (facts.head !== head)
    return wrote({ posted: null, done: headMoved(ref, head, facts.head) });
  const seen = await seenOf(tend, github, ref, facts, bot);
  if (seen.kind === "refused") return seen;
  const now = tend.world.clock.now();
  const stop = askGates(facts, seen.seen, bot, now, afterMs);
  if (stop !== null) return nothing(ref, stop);
  // The final bot review query also observes the newest comment. A newer
  // ID invalidates an earlier observation of absence.
  if (
    pendingReceipt &&
    seen.lastComment !== null &&
    !facts.comments.some((c) => c.id === seen.lastComment)
  )
    return nothing(ref, CHECKING);
  const key = asksKey(ref);
  const sending = tend.world.ids.mint();
  const evidence = {
    attempts: (previous?.attempts ?? 0) + 1,
    login: facts.tend,
    before: facts.comments.slice(-COMMENT_WINDOW).map((one) => one.id),
    body: ask,
  };
  const pending: Slot = {
    at: now,
    sent: false,
    uncertain: { ...evidence, sending },
    limited: null,
  };
  const claim = await commitWaits<string | null>(tend, ref, (repo) => {
    const kept = byWatch(tend) ? recordOf(repo, ref) : null;
    if (kept?.kind === "refused") return kept;
    if (kept !== null && !forTender(tend, kept.record))
      return unedited(leftWords(ref));
    if (settingOf(tend, BOT_ASK) !== ask || afterMsOf(tend) !== afterMs)
      return unedited(
        "the person changed the review bot settings while this pull request was being read",
      );
    const read = decodeWith(keptAsks, repo.kept(key));
    if (read.kind !== "decoded") return unreadable(key, read.why);
    if (JSON.stringify(snapshot.value) !== JSON.stringify(read.value))
      return unedited(
        "the asks changed while this pull request was being read",
      );
    const asks = reconcile(read.value, facts, ask, readAt, pendingReceipt);
    const why = askCount(facts.head, countAt(asks, facts.head, now));
    return {
      ...unedited(why),
      others: new Map([
        [
          key,
          (why === null
            ? {
                head: facts.head,
                slots: [...slotsAt(asks, facts.head), pending],
              }
            : asks) as unknown as Json,
        ],
      ]),
    };
  });
  if (claim.kind === "refused") return claim;
  if (claim.value !== null) return nothing(ref, claim.value);
  const sent = await sentOnce(tend, github, (within) =>
    within.rest("POST", commentsPath(ref), { body: ask }),
  );
  const posted = sent.kind === "read" ? postedOf(sent.value) : null;
  const uncertain =
    sent.kind === "read"
      ? posted === null
      : lost(sent.fault) || sent.fault.kind === "decode";
  const result: Slot | null =
    posted !== null
      ? confirmed(now)
      : uncertain
        ? {
            at: now,
            sent: false,
            uncertain: { ...evidence, sending: null },
            limited: null,
          }
        : null;
  const kept = await changeAsks(tend, ref, (asks) => ({
    asks: settledClaim(asks, facts.head, sending, result),
    value: null,
  }));
  if (posted !== null) {
    const done = `Asked the review bot for a review on #${ref.number} at ${short(facts.head)}`;
    return wrote({
      posted: posted.url,
      done:
        kept.kind === "refused"
          ? `${done}. Tend will check GitHub before retrying because it could not save the response.`
          : done,
    });
  }
  if (kept.kind === "refused") return kept;
  if (uncertain || sent.kind === "read")
    return wrote({
      posted: null,
      uncertain: `${sent.kind === "read" ? "GitHub did not identify the posted comment" : faultWords(sent.fault)}, so ${ASK_WHAT} may or may not be on #${ref.number}. No ask or wait counts until GitHub confirms the comment. Tend checks before retrying.`,
    });
  return watchNo(tend, answeredRefusal(sent.fault, ref, ASK_WHAT));
};

export const askedLetter = (
  tended: Tended,
  head: string,
  why: string,
): string =>
  `The review bot was not asked for a review on ${tended.link} at ${short(head)}: ${why}`;

const observeReceipts = async (
  tend: Tend,
  ref: PrRef,
  facts: PrFacts,
): Promise<Moved<Asks | null>> => {
  const snapshot = await readAsks(tend, ref);
  if (snapshot.kind === "refused") return snapshot;
  const asks = reconcile(
    snapshot.value,
    facts,
    settingOf(tend, BOT_ASK),
    tend.world.clock.now(),
  );
  if (asks === snapshot.value) return snapshot;
  return changeAsks(tend, ref, (current) => {
    const next =
      JSON.stringify(current) === JSON.stringify(snapshot.value)
        ? asks
        : current;
    return { asks: next, value: next };
  });
};

const resolveHeld = (
  tend: Tend,
  facts: PrFacts,
  record: PrRecord,
  asks: Asks | null,
  seen: BotSeen | null,
): string | null => {
  const afterMs = afterMsOf(tend);
  if (afterMs === null)
    return `the value chosen for ${NUDGE_AFTER} is not one of ${NUDGE_AFTER_MINUTES.join(", ")}`;
  const ask = settingOf(tend, BOT_ASK);
  const resolve = settingOf(tend, BOT_NUDGE);
  const now = tend.world.clock.now();
  if (ask === "") return nudgeStop(facts, record, resolve, now, afterMs);
  const bot = botOf(ask);
  if (bot === null || seen === null)
    return `${BOT_ASK} does not name one review bot with @`;
  return resolvingOf(facts, record, resolve, bot) &&
    resolveRipe(
      facts,
      seen,
      countAt(reconcile(asks, facts, ask, now), facts.head, now),
      bot,
    )
    ? null
    : `no resolve is due at ${short(facts.head)}`;
};

type Seen = { readonly kind: "seen"; readonly seen: BotSeen | null } | Refused;

const botSeen = async (
  tend: Tend,
  github: Client,
  ref: PrRef,
  facts: PrFacts,
): Promise<Seen> => {
  const bot = botOf(settingOf(tend, BOT_ASK));
  return bot === null
    ? { kind: "seen", seen: null }
    : seenOf(tend, github, ref, facts, bot);
};

type ResolveDue =
  | { readonly kind: "due" }
  | { readonly kind: "held"; readonly why: string }
  | Refused;

const resolveDue = async (
  tend: Tend,
  ref: PrRef,
  facts: PrFacts,
  record: PrRecord,
): Promise<ResolveDue> => {
  const seen = await botSeen(tend, client(tend), ref, facts);
  if (seen.kind === "refused") return seen;
  const asks = await readAsks(tend, ref);
  if (asks.kind === "refused") return asks;
  const why = resolveHeld(tend, facts, record, asks.value, seen.seen);
  return why === null ? { kind: "due" } : { kind: "held", why };
};

export const resolveOnClockFrom = async (
  tend: Tend,
  tended: Tended,
  facts: PrFacts,
  record: PrRecord,
): Promise<Outcome> => {
  const due = await resolveDue(tend, tended, facts, record);
  if (due.kind === "refused") return failedOf(due);
  if (due.kind === "held") return SETTLED;
  return callOnClock(tend, tended, facts.head, RESOLVE_BOT, (why) =>
    refusedLetter(tended, facts.head, why),
  );
};

export const askOnClock = async (
  tend: Tend,
  tended: Tended,
  facts: PrFacts,
  record: PrRecord,
  ask: string,
  resolve: string,
): Promise<Outcome> => {
  const afterMs = afterMsOf(tend);
  if (afterMs === null || record.nudgeRefused === facts.head) return SETTLED;
  const letter = (why: string): string => askedLetter(tended, facts.head, why);
  const bot = botOf(ask);
  if (bot === null)
    return callOnClock(tend, tended, facts.head, ASK_BOT, letter);
  const looked = await observeReceipts(tend, tended, facts);
  if (looked.kind === "refused") return failedOf(looked);
  const now = tend.world.clock.now();
  if (
    slotsAt(looked.value, facts.head).some(
      (slot) => !slot.sent && (inFlight(slot, now) || backingOff(slot, now)),
    )
  )
    return SETTLED;
  const next = botNext(
    facts,
    { whole: "unchecked", heads: botHeads(facts.reviews, bot) },
    looked.value,
    bot,
    now,
    afterMs,
    resolvingOf(facts, record, resolve, bot),
  );
  if (
    next.kind !== "resolves" &&
    next.kind !== "checking" &&
    !(next.kind === "asks" && next.stop === null)
  )
    return SETTLED;
  if (await reviewHold(tend, tended, facts, bot)) return SETTLED;
  if (next.kind === "resolves")
    return callOnClock(tend, tended, facts.head, RESOLVE_BOT, (why) =>
      refusedLetter(tended, facts.head, why),
    );
  return callOnClock(tend, tended, facts.head, ASK_BOT, letter);
};

const nudgesOf = (facts: PrFacts, nudge: string): number =>
  facts.comments.filter(
    (comment) => tends(facts, comment.by) && comment.body.trim() === nudge,
  ).length;

const RESOLVE_WHAT = "the comment asking the review bot";

const alreadyAsked = (ref: PrRef, head: string): Wrote =>
  wrote({
    posted: null,
    done: `#${ref.number}: the review bot was already asked at ${short(head)}; nothing was posted`,
  });

const resolveClaim =
  (
    tend: Tend,
    ref: PrRef,
    facts: PrFacts,
    body: string,
    seen: BotSeen | null,
  ) =>
  (local: Local): Edited<Wrote | null> | Refused => {
    const head = facts.head;
    if (settingOf(tend, BOT_NUDGE) !== body)
      return unedited(
        wrote({
          posted: null,
          done: `#${ref.number}: the person changed ${BOT_NUDGE} while this pull request was being read; nothing was posted`,
        }),
      );
    if (byWatch(tend)) {
      if (!forTender(tend, local.record))
        return unedited(
          unmoved("changed", `${leftWords(ref)}; nothing was posted`),
        );
      const asks = decodeWith(keptAsks, local.kept(asksKey(ref)));
      if (asks.kind !== "decoded") return unreadable(asksKey(ref), asks.why);
      const held = resolveHeld(tend, facts, local.record, asks.value, seen);
      if (held !== null)
        return unedited(
          unmoved("changed", `#${ref.number}: ${held}; nothing was posted`),
        );
    }
    if (local.record.nudged === head) return unedited(alreadyAsked(ref, head));
    return {
      ...unedited(null),
      records: [
        {
          pull: ref,
          before: local.record,
          after: { ...local.record, nudged: head },
        },
      ],
    };
  };

export const resolveBot = async (
  tend: Tend,
  ref: PrRef,
  head: string,
  nudge: string,
): Promise<Wrote> => {
  if (blank(nudge))
    return invalid(
      `${BOT_NUDGE} is empty: no comment asks the review bot to resolve its threads; the person sets it in settings`,
    );
  const github = client(tend);
  const before = await fresh(tend, ref, "all", github);
  if (before.kind !== "found") return before;
  const facts = before.facts;
  if (facts.head !== head)
    return wrote({ posted: null, done: headMoved(ref, head, facts.head) });
  const body = nudge.trim();
  if (askedSince(facts, body)) return alreadyAsked(ref, head);
  const watch = byWatch(tend);
  const seen = watch
    ? await botSeen(tend, github, ref, facts)
    : { kind: "seen" as const, seen: null };
  if (seen.kind === "refused") return seen;
  const claimed = await atWrite<Wrote | null>(
    tend,
    ref,
    resolveClaim(tend, ref, facts, body, seen.seen),
  );
  if (claimed.kind === "refused") return claimed;
  if (claimed.value !== null) return claimed.value;
  const sent = await sentOnce(tend, github, (within) =>
    within.rest("POST", commentsPath(ref), { body }),
  );
  if (sent.kind === "read")
    return wrote({
      posted: urlOf(sent.value),
      done: `Asked the review bot to resolve its threads on #${ref.number} at ${short(head)}`,
    });
  const after = await fresh(tend, ref, "all", github);
  if (
    after.kind === "found" &&
    nudgesOf(after.facts, body) > nudgesOf(facts, body)
  )
    return wrote({
      posted: null,
      done: `Asked the review bot to resolve its threads on #${ref.number} at ${short(head)}`,
    });
  const released = await change(tend, ref, (record) => ({
    record: record.nudged === head ? { ...record, nudged: null } : record,
    value: null,
  }));
  return released.kind === "refused"
    ? released
    : watchNo(tend, answeredRefusal(sent.fault, ref, RESOLVE_WHAT));
};
