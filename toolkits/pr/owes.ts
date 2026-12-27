import { shownKey } from "tend";

import {
  isTend,
  mention,
  sameLogin,
  tends,
  type Association,
  type PrFacts,
  type Review,
  type Thread,
} from "../github/facts";
import {
  isExcuse,
  isUpstream,
  sameBlock,
  type Excuse,
  type Upstream,
} from "./blocks";
import { clockWords } from "./until";
import { closesFence, opensFence, underOf } from "./fences";
import { isCiIn } from "./gates";
import { approvedByPerson, byAuthor, byPerson, latestOpinions } from "./hands";
import {
  type FindingVerdict,
  type Judged,
  type PrRecord,
  type Wait,
} from "./record";
import type { Rulings } from "./rulings";

export type Owing = "fix" | "answer" | "rebase";

export type Debt = {
  readonly owes: Owing;
  readonly to: string;
  readonly id: string;
  readonly why: string;
};

export type Finding = {
  readonly id: string;
  readonly to: string;
  readonly why: string;
};

export type Lapsed = { readonly finding: string; readonly why: string | null };

export type Owed =
  | {
      readonly kind: "nothing";
      readonly why: string;
      readonly followUps: readonly Debt[];
    }
  | {
      readonly kind: "owed";
      readonly debts: readonly Debt[];
      readonly followUps: readonly Debt[];
    };

const BLOCKING_BADGE = /\bP[12](?: Badge|-)/;

const hasLaterVerdictAtHead = (facts: PrFacts, review: Review): boolean => {
  const later = facts.reviews.slice(facts.reviews.indexOf(review) + 1);
  return later.some(
    (next) =>
      (next.state === "APPROVED" || next.state === "CHANGES_REQUESTED") &&
      next.by !== null &&
      review.by !== null &&
      !review.by.bot &&
      sameLogin(next.by.login, review.by.login) &&
      next.head === review.head,
  );
};

const ONLY_MARKERS = /^(?:\s*<!--(?!-?>)(?:(?!--!?>)[\s\S])*-->)+\s*$/;

const onlyMarkers = (words: string): boolean => ONLY_MARKERS.test(words);

const unquoted = (words: string): string => words.replace(/^> ?/gm, "");

const fromOthers = (
  facts: PrFacts,
  review: Review,
  reading: boolean,
): boolean => {
  const by = review.by;
  return (
    by === null ||
    (!byAuthor(facts, by) &&
      !tends(facts, by) &&
      (!by.bot || reading || BLOCKING_BADGE.test(review.body)))
  );
};

const hasWords = (body: string): boolean =>
  body.trim() !== "" && !onlyMarkers(body);

export const answerMarker = (finding: string): string =>
  `<!-- tend answers ${finding} -->`;

const standsAlone = (body: string, line: string): boolean => {
  let fence: string | null = null;
  let under = 0;
  for (const one of body.split(/\r?\n/)) {
    if (fence !== null) {
      if (closesFence(fence, one, under)) fence = null;
    } else {
      under = underOf(one, under);
      fence = opensFence(one, under);
      if (fence === null && one.trim() === line) return true;
    }
  }
  return false;
};

const answeredInConversation = (facts: PrFacts, finding: string): boolean =>
  facts.comments.some(
    (comment) =>
      (byAuthor(facts, comment.by) || isTend(facts, comment.by)) &&
      standsAlone(comment.body, answerMarker(finding)),
  );

const isCommentBy = (
  facts: PrFacts,
  review: Review,
  reading: boolean,
): boolean =>
  review.state === "COMMENTED" &&
  hasWords(review.body) &&
  fromOthers(facts, review, reading);

const isApprovalWithWords = (facts: PrFacts, review: Review): boolean =>
  review.state === "APPROVED" &&
  hasWords(review.body) &&
  review.by !== null &&
  byPerson(facts, review.by);

const blocksAsBot = (thread: Thread): boolean =>
  thread.openedIn === "CHANGES_REQUESTED" ||
  thread.severity === "P1" ||
  thread.severity === "P2";

const awaitsAnswer = (facts: PrFacts, thread: Thread): boolean =>
  !thread.resolved &&
  !onlyMarkers(unquoted(thread.words)) &&
  !byAuthor(facts, thread.openedBy) &&
  !tends(facts, thread.openedBy) &&
  !byAuthor(facts, thread.lastBy) &&
  !tends(facts, thread.lastBy) &&
  (!thread.openedBy.bot || blocksAsBot(thread));

export const madeSinceHead = (facts: PrFacts, at: string | null): boolean =>
  at !== null &&
  facts.headAt !== null &&
  Date.parse(at) > Date.parse(facts.headAt);

const stacked = (facts: PrFacts): boolean =>
  facts.defaultBranch !== null && facts.baseRef !== facts.defaultBranch;

const rebase = (facts: PrFacts): readonly Debt[] => {
  if (facts.mergeable === "CONFLICTING")
    return [
      {
        owes: "rebase",
        to: facts.baseRef,
        id: `conflict:${facts.baseHead}`,
        why: `it conflicts with ${facts.baseRef}`,
      },
    ];
  if (stacked(facts) && facts.behindBase !== null && facts.behindBase > 0)
    return [
      {
        owes: "rebase",
        to: facts.baseRef,
        id: `behind:${facts.baseHead}`,
        why: `its base ${facts.baseRef} moved ${facts.behindBase} commits ahead of it`,
      },
    ];
  return [];
};

const always = (facts: PrFacts): readonly Debt[] => [
  ...rebase(facts),
  ...(facts.ci === "red" && !isCiIn(facts)
    ? [
        {
          owes: "fix" as const,
          to: "CI",
          id: `ci:${facts.head}`,
          why: "CI fails at the head",
        },
      ]
    : []),
];

type ChangeAsked = { readonly debt: Debt; readonly readable: boolean };

const waitsOnThread = (facts: PrFacts, review: Review): boolean =>
  facts.threads.some(
    (thread) =>
      awaitsAnswer(facts, thread) &&
      review.by !== null &&
      sameLogin(thread.openedBy.login, review.by.login),
  );

const changesAsked = (facts: PrFacts): readonly ChangeAsked[] =>
  latestOpinions(facts)
    .filter(
      (review) =>
        review.state === "CHANGES_REQUESTED" && review.head === facts.head,
    )
    .map((review) => ({
      debt: {
        owes: "fix",
        to: mention(review.by),
        id: `change:${review.id}`,
        why: `${mention(review.by)} requested changes at the head`,
      },
      readable: hasWords(review.body) && !waitsOnThread(facts, review),
    }));

type Left = {
  readonly debt: Debt;
  readonly atHead: Debt | null;
  readonly hasSay: boolean;
  readonly bot: boolean;
};

const leftOf = (
  debt: Debt,
  atHead: string | null,
  association: Association,
  bot: boolean,
): Left => ({
  debt,
  atHead: atHead === null ? null : { ...debt, why: `${debt.why}${atHead}` },
  hasSay: association !== "OTHER",
  bot,
});

const everyLeft = (facts: PrFacts, reading: boolean): readonly Left[] => [
  ...facts.reviews
    .filter((review) => isApprovalWithWords(facts, review))
    .map((review) =>
      leftOf(
        {
          owes: "fix",
          to: mention(review.by),
          id: `approval:${review.id}`,
          why: `${mention(review.by)} wrote more in their approval`,
        },
        null,
        review.association,
        review.by !== null && review.by.bot,
      ),
    ),
  ...facts.reviews
    .filter((review) => isCommentBy(facts, review, reading))
    .map((review) =>
      leftOf(
        {
          owes: "fix",
          to: mention(review.by),
          id: `comment-review:${review.id}`,
          why: `${mention(review.by)} left review comments`,
        },
        review.head === facts.head && !hasLaterVerdictAtHead(facts, review)
          ? " at the head"
          : null,
        review.association,
        review.by !== null && review.by.bot,
      ),
    ),
  ...facts.comments
    .filter(
      (comment) => byPerson(facts, comment.by) && !onlyMarkers(comment.body),
    )
    .map((comment) =>
      leftOf(
        {
          owes: "answer",
          to: mention(comment.by),
          id: `comment:${comment.id}`,
          why: `${mention(comment.by)} commented`,
        },
        madeSinceHead(facts, comment.at) ? " since the head was pushed" : null,
        comment.association,
        comment.by.bot,
      ),
    ),
  ...facts.threads
    .filter((thread) => awaitsAnswer(facts, thread))
    .map((thread) =>
      leftOf(
        {
          owes: "answer",
          to: mention(thread.openedBy),
          id: `thread:${thread.id}`,
          why: `${mention(thread.openedBy)}'s thread is unresolved`,
        },
        "",
        thread.association,
        thread.openedBy.bot,
      ),
    ),
];

const left = (facts: PrFacts, reading: boolean): readonly Left[] =>
  everyLeft(facts, reading).filter(
    (one) => !answeredInConversation(facts, one.debt.id),
  );

const feedback = (facts: PrFacts, reading: boolean): readonly Debt[] =>
  left(facts, reading).flatMap((one) =>
    one.atHead === null ? [] : [one.atHead],
  );

const leftAtAnyHead = (facts: PrFacts): readonly Debt[] =>
  left(facts, false).flatMap((one) =>
    (one.bot ? one.atHead !== null : one.hasSay) ? [one.debt] : [],
  );

export const READ_WITHIN_MS = 10 * 60_000;

export const lapsedOf = (
  waits: readonly Wait[],
  head: string,
  now: number,
): readonly Lapsed[] =>
  waits
    .filter((one) => one.head === head && now >= one.owedAt)
    .map((one) => ({ finding: one.finding, why: one.why }));

const keyedOf = (facts: PrFacts, finding: string): string | null => {
  const split = finding.indexOf(":");
  const kind = finding.slice(0, split);
  const id = finding.slice(split + 1);
  if (kind === "comment-review" || kind === "change")
    return facts.reviews.find((one) => one.id === id)?.body ?? null;
  if (kind === "comment")
    return facts.comments.find((one) => one.id === id)?.body ?? null;
  const thread =
    kind === "thread" ? facts.threads.find((one) => one.id === id) : undefined;
  if (thread !== undefined) return `${thread.replies}\n${thread.words}`;
  return null;
};

export const readKey = (facts: PrFacts, finding: string): string | null => {
  const words = keyedOf(facts, finding);
  return words === null ? null : shownKey(words);
};

type Owning = Exclude<FindingVerdict, "nothing">;

const VERDICT_OWES: { readonly [V in Owning]: Owing } = {
  "needs-change": "fix",
  "needs-answer": "answer",
};

const VERDICT_WORDS: { readonly [V in Owning]: string } = {
  "needs-change": "read as needing a change",
  "needs-answer": "read as needing an answer",
};

const verdictOn = (
  verdicts: readonly Judged[],
  facts: PrFacts,
  finding: string,
): Judged | null =>
  verdicts.find(
    (one) => one.finding === finding && one.read === readKey(facts, finding),
  ) ?? null;

const lapsedWords = (failed: Lapsed): string =>
  failed.why === null ? "not read in time" : `could not be read: ${failed.why}`;

const judgedDebt = (
  debt: Debt,
  judged: Judged | null,
  lapsed: readonly Lapsed[],
): readonly Debt[] => {
  const failed = lapsed.find((one) => one.finding === debt.id) ?? null;
  if (judged === null)
    return failed === null
      ? []
      : [{ ...debt, why: `${debt.why}; ${lapsedWords(failed)}` }];
  if (judged.verdict === "nothing") return [];
  return [
    {
      ...debt,
      owes: VERDICT_OWES[judged.verdict],
      why: `${debt.why}; ${VERDICT_WORDS[judged.verdict]}:\n> ${judged.why}`,
    },
  ];
};

const readNothing = (debt: Debt, judged: Judged | null): readonly Finding[] =>
  judged !== null && judged.verdict === "nothing"
    ? [{ id: debt.id, to: debt.to, why: `> ${judged.why}` }]
    : [];

const findingOf = (debt: Debt): Finding => ({
  id: debt.id,
  to: debt.to,
  why: debt.why,
});

const nothingWhy = (
  facts: PrFacts,
  left: readonly Debt[],
  unread: readonly Finding[],
): string => {
  if (left.length > 0)
    return writtenByTend(facts)
      ? `it is approved, so the ${left.length} things people left on it are follow-ups`
      : `it is approved and someone else wrote it, so the ${left.length} things people left on it are for its author`;
  if (facts.draft)
    return "it is a draft, which owes only a conflict with its base and red CI, and it has neither";
  if (unread.length > 0)
    return `its ${unread.length} comments and threads wait to be read before they are owed`;
  return "the Tendy that tends it owes nothing; what it waits on is in waits";
};

const endedWhy = (
  state: "merged" | "closed",
  followUps: readonly Debt[],
): string =>
  followUps.length === 0
    ? `it is ${state}`
    : `it is merged, and its approval stood when it merged, so the ${followUps.length} things people left on it are follow-ups`;

export type Sorted = {
  readonly owed: Owed;
  readonly unread: readonly Finding[];
  readonly readAsNothing: readonly Finding[];
  readonly standing: readonly string[];
};

const unsettled = (facts: PrFacts): readonly string[] =>
  facts.mergeable === "UNKNOWN" ? [`conflict:${facts.baseHead}`] : [];

const approvedOnce = (facts: PrFacts, rulings: Rulings): boolean =>
  rulings.followUpsOnceApproved && approvedByPerson(facts).length > 0;

const writtenByTend = (facts: PrFacts): boolean => isTend(facts, facts.author);

const sorted = (
  facts: PrFacts,
  rulings: Rulings,
  verdicts: readonly Judged[],
  lapsed: readonly Lapsed[],
): Sorted => {
  if (facts.state !== "open") {
    const followUps =
      facts.state === "merged" &&
      approvedOnce(facts, rulings) &&
      writtenByTend(facts)
        ? leftAtAnyHead(facts)
        : [];
    return {
      owed: {
        kind: "nothing",
        why: endedWhy(facts.state, followUps),
        followUps,
      },
      unread: [],
      readAsNothing: [],
      standing: [],
    };
  }
  const judgedOf = (debt: Debt): Judged | null =>
    verdictOn(verdicts, facts, debt.id);
  const owing = always(facts);
  const changes = changesAsked(facts);
  const readChanges =
    rulings.readFirst && !facts.draft
      ? changes.filter((one) => one.readable).map((one) => one.debt)
      : [];
  const owedChanges = changes
    .map((one) => one.debt)
    .filter(
      (debt) =>
        !readChanges.includes(debt) || judgedOf(debt)?.verdict !== "nothing",
    );
  const approved = approvedOnce(facts, rulings);
  const reading = rulings.readFirst && !approved;
  const asked = facts.draft ? [] : feedback(facts, reading);
  const owedAsked = reading
    ? asked.flatMap((debt) => judgedDebt(debt, judgedOf(debt), lapsed))
    : asked;
  const read = [...readChanges, ...(reading ? asked : [])];
  const unread = read
    .filter(
      (debt) =>
        judgedOf(debt) === null &&
        !lapsed.some((one) => one.finding === debt.id),
    )
    .map(findingOf);
  const readAsNothing = read.flatMap((debt) =>
    readNothing(debt, judgedOf(debt)),
  );
  const debts = facts.draft
    ? owing
    : [...owing, ...owedChanges, ...(approved ? [] : owedAsked)];
  const left = approved && !facts.draft ? leftAtAnyHead(facts) : [];
  const followUps = writtenByTend(facts) ? left : [];
  const standing = [
    ...[...owing, ...owedChanges, ...feedback(facts, reading)].map(
      (debt) => debt.id,
    ),
    ...unsettled(facts),
  ].filter((id) => !debts.some((debt) => debt.id === id));
  return {
    owed:
      debts.length === 0
        ? { kind: "nothing", why: nothingWhy(facts, left, unread), followUps }
        : { kind: "owed", debts, followUps },
    unread,
    readAsNothing,
    standing,
  };
};

export const findings = sorted;

// How long a wait excuses its tender: past it the work is owed again, and the tender says again what it waits for if it still does.
const WAIT_LASTS_DAYS = 3;

export const WAIT_LASTS_MS = WAIT_LASTS_DAYS * 24 * 60 * 60_000;

export const WAIT_LASTS_WORDS = `${WAIT_LASTS_DAYS} days`;

type Excusing = { readonly block: Excuse; readonly ends: number };

// Set by hand, not an arrow the merge train drew nor a block kept from before reasons were. A time ends when it comes; work that lands first excuses for a while after a hand last named it.
const excusesIn = (record: PrRecord): readonly Excusing[] => {
  const book = record.blocked;
  if (book === null) return [];
  return book.blocks.flatMap(({ block, reasons }) => {
    const hands = reasons.flatMap((one) =>
      one.kind === "hand" ? [one.at] : [],
    );
    if (
      !isExcuse(block) ||
      hands.length === 0 ||
      !book.unmet.some((one) => sameBlock(one, block))
    )
      return [];
    const ends =
      block.kind === "until" ? block.at : Math.max(...hands) + WAIT_LASTS_MS;
    return [{ block, ends }];
  });
};

/** What excuses its tender now, and until when: the last of them to end, as one alone excuses it. */
export const excusedNow = (
  record: PrRecord,
  now: number,
): { readonly by: readonly Excuse[]; readonly until: number } | null => {
  const standing = excusesIn(record).filter((one) => now < one.ends);
  return standing.length === 0
    ? null
    : {
        by: standing.map((one) => one.block),
        until: Math.max(...standing.map((one) => one.ends)),
      };
};

/** Work that has not landed for longer than a wait lasts. A time that came is no wait any more. */
export const expiredOf = (record: PrRecord, now: number): readonly Upstream[] =>
  excusesIn(record).flatMap(({ block, ends }) =>
    now >= ends && isUpstream(block) ? [block] : [],
  );

export const upstreamWords = (upstream: readonly Upstream[]): string =>
  upstream
    .map((block) => (block.kind === "ticket" ? block.ticket : `#${block.pr}`))
    .join(" and ");

const isTime = (
  block: Excuse,
): block is Extract<Excuse, { readonly kind: "until" }> =>
  block.kind === "until";

/** What must come first, as what a pull request waits for reads: a time, then work that lands. */
export const firstWords = (by: readonly Excuse[]): string => {
  const lands = by.filter(isUpstream);
  return [
    ...by.filter(isTime).map((one) => clockWords(one.at)),
    ...(lands.length === 0 ? [] : [`${upstreamWords(lands)} to land`]),
  ].join(" and ");
};

export const waitingWhy = (by: readonly Excuse[]): string => {
  const lands = by.some(isUpstream) ? ` or ${WAIT_LASTS_WORDS} pass` : "";
  return `it waits for ${firstWords(by)}, so nothing is owed until that ends${lands}; what still stands is owed again then`;
};

const waitingOn = (found: Sorted, by: readonly Excuse[]): Sorted => {
  const held = found.owed.kind === "owed" ? found.owed.debts : [];
  if (by.length === 0 || (held.length === 0 && found.unread.length === 0))
    return found;
  return {
    owed: {
      kind: "nothing",
      why: waitingWhy(by),
      followUps: found.owed.followUps,
    },
    unread: [],
    readAsNothing: found.readAsNothing,
    standing: [
      ...new Set([
        ...found.standing,
        ...held.map((debt) => debt.id),
        ...found.unread.map((one) => one.id),
      ]),
    ],
  };
};

// What its tender owes now, as every reader of the record judges it: nothing while it waits for work that lands first or for a time.
export const owedFindings = (
  facts: PrFacts,
  rulings: Rulings,
  record: PrRecord,
  now: number,
): Sorted =>
  waitingOn(
    sorted(
      facts,
      rulings,
      record.verdicts,
      lapsedOf(record.waits, facts.head, now),
    ),
    facts.state === "open" ? (excusedNow(record, now)?.by ?? []) : [],
  );

export const owes = (
  facts: PrFacts,
  rulings: Rulings,
  verdicts: readonly Judged[],
  lapsed: readonly Lapsed[],
): Owed => sorted(facts, rulings, verdicts, lapsed).owed;

export const unread = (
  facts: PrFacts,
  rulings: Rulings,
  verdicts: readonly Judged[],
  lapsed: readonly Lapsed[],
): readonly Finding[] => sorted(facts, rulings, verdicts, lapsed).unread;

export const readAsNothing = (
  facts: PrFacts,
  rulings: Rulings,
  verdicts: readonly Judged[],
  lapsed: readonly Lapsed[],
): readonly Finding[] => sorted(facts, rulings, verdicts, lapsed).readAsNothing;
