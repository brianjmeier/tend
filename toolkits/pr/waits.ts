import { callerOf, type Tend } from "tend";

import type { PrFacts } from "../github/facts";
import {
  among,
  askedFor,
  dueOf,
  requestsNow,
  staleOf,
  writtenAsTend,
  type Asked,
} from "./asking";
import {
  blockedShort,
  waitName,
  endsWords,
  holdersOf,
  openAt,
  type Names,
} from "./blocks";
import { botLogin, gates, waitsForApprovals, type GateName } from "./gates";
import { namesOf } from "./acting";
import { short } from "./send";
import {
  afterMsOf,
  botLookOf,
  moreMinutes,
  MOST_ASKS,
  type BotLook,
} from "./nudge";
import type { PrRef } from "./reads";
import type { PrRecord, SetBlock } from "./record";
import { sameReviewer } from "./reviewers";
import type { Rulings } from "./rulings";
import { tenderOf } from "./tender";
import type { Hold, Progress } from "./agreement";
import type { DraftBy } from "./drafts";
import type { WaitTone, Who } from "./wait-tones";

export type Wait = {
  readonly who: Who;
  readonly tone: WaitTone;
  readonly short: string;
  readonly line: string;
  readonly then: string | null;
};

export type Looks = {
  readonly bot: BotLook | null;
  readonly asked: Asked;
  readonly own: readonly Hold[];
  readonly draftBy: DraftBy;
};

const wait = (
  who: Who,
  tone: WaitTone,
  said: string,
  line: string,
  then: string | null,
): Wait => ({ who, tone, short: said, line, then });

const ORDINALS = ["1st", "2nd", "3rd"];

const ordinal = (n: number): string => ORDINALS[n - 1] ?? `${n}th`;

const botWait = (
  facts: PrFacts,
  look: BotLook,
  nudged: string | null,
): readonly Wait[] => {
  const next = look.next;
  if (next.kind === "reviewed") return [];
  const name = look.bot;
  const line = `${name} has not reviewed ${short(facts.head)}. Tend has spent ${next.asked} of its ${MOST_ASKS} asks at this head.`;
  if (next.kind === "checking")
    return [
      wait(
        "tend",
        "plain",
        `Checking the ask to ${name}`,
        line,
        "Tend checks GitHub for the last request before asking again.",
      ),
    ];
  if (next.kind === "young")
    return [
      wait(
        "tend",
        "plain",
        `Tend asked ${name}`,
        line,
        next.limited
          ? `It said its review limit was reached, so Tend asks it again in ${moreMinutes(next.ms)}. Do not ask it yourself.`
          : `It waits ${moreMinutes(next.ms)} for the review. Do not ask it yourself.`,
      ),
    ];
  if (next.kind === "resolves")
    return [
      wait(
        "tend",
        "plain",
        `Tend resolves ${name}`,
        line,
        "Tend asks it to resolve its threads on its next look, so it can merge without that review.",
      ),
    ];
  if (next.kind === "used")
    return nudged === facts.head
      ? []
      : [
          wait(
            "you",
            "waits",
            `${name} stuck: yours`,
            line,
            "Ask it once more, or merge without its review.",
          ),
        ];
  const when =
    next.stop === null
      ? "Tend asks it on its next look."
      : `Tend asks it once this no longer holds: ${next.stop}.`;
  return [
    wait(
      "tend",
      "plain",
      next.asked === 0 ? `Tend asks ${name}` : `Tend asked ${name}`,
      next.asked === 0
        ? `${name} has not reviewed ${short(facts.head)}.`
        : line,
      `${when} Do not ask it yourself.`,
    ),
  ];
};

const personWaits = (
  facts: PrFacts,
  asked: Asked,
  now: number,
  afterMs: number | null,
): readonly Wait[] => {
  const at = short(facts.head);
  const due = dueOf(facts, asked);
  const canAsk = requestsNow(facts, now, afterMs);
  const stale = staleOf(facts);
  const yours = (login: string, why: string): Wait =>
    wait(
      "you",
      "waits",
      `${login}: ask yourself`,
      `${login} reviewed an older head, not ${at}${why}`,
      `Ask ${login} for a review yourself.`,
    );
  const older = stale.flatMap((login): readonly Wait[] => {
    if (among(due, login) && !writtenAsTend(facts))
      return [
        yours(
          login,
          ". Tend asks again only on pull requests its own login opened.",
        ),
      ];
    if (among(due, login))
      return [
        wait(
          "tend",
          "plain",
          `Tend re-requests ${login}`,
          `${login} reviewed an older head, not ${at}.`,
          canAsk
            ? "Tend asks again on its next look."
            : "Tend asks again once the checks allow it.",
        ),
      ];
    if (among(asked.refused, login) && !among(facts.requestedReviewers, login))
      return [yours(login, ", and GitHub refused Tend's request.")];
    if (!among(facts.requestedReviewers, login))
      return [
        yours(
          login,
          `. Tend asked ${login} once, the request was taken off and ${login} has not reviewed since, so Tend does not ask again.`,
        ),
      ];
    return [
      wait(
        "reviewer",
        "plain",
        `${login} re-requested`,
        `${login} reviewed an older head and is asked again to review ${at}.`,
        null,
      ),
    ];
  });
  const requested = facts.requestedReviewers
    .filter(
      (login) =>
        !botLogin(login) &&
        !among(stale, login) &&
        !facts.reviews.some(
          (review) =>
            review.head === facts.head &&
            review.by !== null &&
            sameReviewer(review.by.login, login),
        ),
    )
    .map((login) =>
      wait(
        "reviewer",
        "plain",
        `${login} requested`,
        `${login} is asked to review ${at} and has not yet.`,
        null,
      ),
    );
  return [...older, ...requested];
};

const GATE_WAIT: {
  readonly [G in Exclude<GateName, "ready">]: (
    facts: PrFacts,
    why: string,
  ) => Wait;
} = {
  readWhole: (_facts, why) =>
    wait("tend", "plain", "reviews partly read", why, null),
  approved: (_facts, why) =>
    wait("reviewer", "plain", "needs approval", why, null),
  changesAnswered: (_facts, why) =>
    wait("reviewer", "warn", "changes asked", why, null),
  ciGreen: (facts, why) =>
    waitsForApprovals(facts)
      ? wait("reviewer", "plain", "an approvals check is red", why, null)
      : facts.askedChecks.length > 0
        ? wait("ci", "plain", "a check is red", why, null)
        : facts.ci === "red"
          ? wait("ci", "warn", "CI red", why, "Its tender is told what failed.")
          : wait(
              "ci",
              "plain",
              facts.ci === "running" ? "CI running" : "no CI yet",
              why,
              null,
            ),
  noConflict: (facts, why) =>
    facts.mergeable === "CONFLICTING"
      ? wait(
          "tend",
          "warn",
          `conflicts with ${facts.baseRef}`,
          why,
          "Its tender owes a rebase.",
        )
      : wait("tend", "plain", "checking conflicts", why, null),
  unstacked: (_facts, why) => wait("tend", "plain", "stacked", why, null),
  notHeld: (_facts, why) =>
    wait(
      "reviewer",
      "plain",
      "held by a reviewer",
      why,
      "Tend lands it once the hold ends or its hours pass; the person may merge it before.",
    ),
};

const gateWaits = (
  facts: PrFacts,
  rulings: Rulings,
  people: boolean,
  now: number,
): readonly Wait[] =>
  gates(facts, rulings, now).gates.flatMap((one) =>
    one.passes || one.gate === "ready" || (people && one.gate === "approved")
      ? []
      : [GATE_WAIT[one.gate](facts, one.why)],
  );

export const CHECKING: ReadonlySet<GateName> = new Set([
  "ciGreen",
  "noConflict",
]);

export const TENDS_DRAFT =
  "Tend marks it ready once the agreed verification and any required yes are in.";

export const DRAFT_BY_HAND = "Tend asks before it marks this draft ready.";

const draftWaits = (
  facts: PrFacts,
  rulings: Rulings,
  now: number,
  by: DraftBy,
): readonly Wait[] => [
  wait(
    "draft",
    "plain",
    "draft",
    "It is a draft.",
    by === "unread"
      ? "Tend will check the draft history again."
      : by === "hand"
        ? DRAFT_BY_HAND
        : TENDS_DRAFT,
  ),
  ...gates(facts, rulings, now).gates.flatMap((one) =>
    !one.passes && one.gate !== "ready" && CHECKING.has(one.gate)
      ? [GATE_WAIT[one.gate](facts, one.why)]
      : [],
  ),
];

export const READY: Wait = wait(
  "you",
  "ok",
  "ready to merge",
  "Nothing it waits on is left.",
  "Tend can land the verified change.",
);

const blockWait = (set: SetBlock, names: Names): Wait => {
  const name = waitName(set);
  const line = `It waits for ${name}, set by ${holdersOf(set, names)}.`;
  const end =
    set.title && set.block.kind === "ticket"
      ? "the ticket closes"
      : set.title && set.block.kind === "pr"
        ? "the change merges"
        : endsWords(set.block);
  const then = `It stops waiting once ${end}.`;
  return wait(
    "tend",
    "plain",
    set.title ? `waits for ${name}` : blockedShort(set.block),
    line,
    then,
  );
};

const OWN_WHO: { readonly [W in Hold["who"]]: Who } = {
  tender: "you",
  ourReviewer: "ourReviewer",
  ci: "ci",
  turn: "tend",
  bot: "bot",
  reviewer: "reviewer",
  person: "person",
  queue: "queue",
  tend: "tend",
};

const OWN_THEN: { readonly [W in Hold["who"]]: string | null } = {
  tender: null,
  ourReviewer: "It goes on once the garden's own Reviewer accepts this head.",
  ci: null,
  turn: null,
  bot: null,
  reviewer: null,
  person: "Tend asks the person itself; nothing is asked of them elsewhere.",
  queue: null,
  tend: null,
};

const ownWait = (hold: Hold): Wait => {
  const { who, line } = hold;
  return wait(
    OWN_WHO[who],
    who === "person" ? "waits" : "plain",
    line,
    `It waits: ${line}.`,
    OWN_THEN[who],
  );
};

export const waitsOf = (
  facts: PrFacts,
  record: PrRecord,
  rulings: Rulings,
  looks: Looks,
  now: number,
  afterMs: number | null,
  names: Names,
): readonly Wait[] => {
  if (facts.state !== "open") return [];
  const blocked = [
    ...openAt(record.blocked, facts.head).map((set) => blockWait(set, names)),
    ...looks.own.map(ownWait),
  ];
  if (facts.draft)
    return [...blocked, ...draftWaits(facts, rulings, now, looks.draftBy)];
  if (facts.queuePosition !== null)
    return [
      ...blocked,
      wait(
        "queue",
        "ok",
        `${ordinal(facts.queuePosition)} in queue`,
        `It is ${ordinal(facts.queuePosition)} in the merge queue.`,
        "It merges by itself.",
      ),
    ];
  const bot =
    looks.bot === null ? [] : botWait(facts, looks.bot, record.nudged);
  const approved = gates(facts, rulings, now).gates.some(
    (one) => one.gate === "approved" && one.passes,
  );
  const people = approved ? [] : personWaits(facts, looks.asked, now, afterMs);
  const gated = gateWaits(facts, rulings, people.length > 0, now);
  const broken = (one: Wait): boolean =>
    one.tone === "warn" && one.who !== "reviewer";
  const waits = [
    ...blocked,
    ...gated.filter(broken),
    ...bot,
    ...people,
    ...gated.filter((one) => !broken(one)),
  ];
  return waits.length === 0 ? [READY] : waits;
};

export const waitsShownTo = (
  tend: Tend,
  record: PrRecord,
  waits: readonly Wait[],
): readonly Wait[] => {
  const tender = tenderOf(tend, record.tending);
  return tender !== null && tender === callerOf(tend)
    ? waits
    : waits.filter((one) => one.who !== "you");
};

export const waitsNow = async (
  tend: Tend,
  ref: PrRef,
  record: PrRecord,
  { judging, own, next, source }: Progress,
): Promise<readonly Wait[]> => {
  const { facts, rulings, now, draftBy } = judging;
  const [bot, asked] = await Promise.all([
    botLookOf(tend, ref, facts, record),
    askedFor(tend, ref),
  ]);
  const waits = waitsOf(
    facts,
    record,
    rulings,
    { bot, asked, own, draftBy },
    now,
    afterMsOf(tend),
    namesOf(tend),
  );
  if (!next) return [];
  const who = OWN_WHO[next.who];
  const short = next.line;
  const lead = (row: Wait) => [
    { ...row, who, short },
    ...waits.filter((one) => one !== row),
  ];
  switch (source.kind) {
    case "land":
      return waits;
    case "ready":
      return [{ ...waits[0]!, who, short }, ...waits.slice(1)];
    case "dependency":
    case "requirement": {
      const sets = openAt(record.blocked, facts.head);
      const index =
        source.kind === "dependency"
          ? sets.indexOf(source.set)
          : sets.length + own.indexOf(source.hold);
      return lead(waits[index]!);
    }
    case "repair": {
      const failure = waits.find(
        (one) => one.tone === "warn" && one.who !== "reviewer",
      );
      return failure
        ? lead(failure)
        : [wait(who, "warn", short, short, null), ...waits];
    }
    case "gate": {
      const detail = waits.find((row) => row.who === who);
      return detail
        ? lead(detail)
        : [wait(who, "plain", short, short, null), ...waits];
    }
  }
};
