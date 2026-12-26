import { stampOf as stamp } from "tend";

import { sameLogin, type PrFacts, type Review } from "../github/facts";
import {
  blocksChanged,
  movedToDraft,
  movedToReady,
  NAME,
} from "../garden/voice";
import { approvedByPerson } from "./hands";
import { wasChangeRequest } from "./outvoted";
import {
  setOf,
  type Block,
  type Blocked,
  type Reason,
  type ReasonKind,
  type SetBlock,
  type Write,
} from "./record";
import { reviewerOf, together } from "./reviewers";
import { clockWords, untilOf, untilWords } from "./until";

export const BLOCK_FORMS =
  "#<pr> like #41, a ticket key <team>-<number>, check: <check>, approvals: <n>, review: <login> or until <time in UTC>, like until 2026-12-28T09:00Z";

export const WORDS_AT_MOST = 200;

export type Names = (hand: string) => string;

export type Parsed =
  | { readonly kind: "block"; readonly block: Block }
  | { readonly kind: "refused"; readonly why: string };

const plain = (words: string): boolean => !/[\r\n<>]/.test(words);

const fits = (words: string): boolean =>
  words !== "" && plain(words) && [...words].length <= WORDS_AT_MOST;

const parsed = (block: Block): Parsed => ({ kind: "block", block });

const refusedWith = (why: string): Parsed => ({ kind: "refused", why });

const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9_-]{0,38})$/;

const TICKET = /^[A-Za-z][A-Za-z0-9]*-\d+$/;

const prOf = (trimmed: string, own: number): Parsed => {
  const pr = Number(trimmed.slice(1));
  if (!/^#\d+$/.test(trimmed) || pr < 1)
    return refusedWith(
      `"${trimmed}" names no pull request: write #<pr>, like #41`,
    );
  return pr === own
    ? refusedWith(`#${own} cannot wait for itself`)
    : parsed({ kind: "pr", pr });
};

const WAITS: {
  readonly [name: string]: (value: string, written: string) => Parsed;
} = {
  check: (value) =>
    fits(value)
      ? parsed({ kind: "check", check: value })
      : refusedWith(
          `a check is named in one line of at most ${WORDS_AT_MOST} characters, without <, > or a line break`,
        ),
  approvals: (value, written) => {
    const count = /^\d+$/.test(value) ? Number(value) : 0;
    return count < 1
      ? refusedWith(
          `"${written}" counts no approvals: write approvals: <n>, like approvals: 2`,
        )
      : parsed({ kind: "approvals", count });
  },
  review: (value, written) => {
    const login = reviewerOf(value);
    return LOGIN.test(login)
      ? parsed({ kind: "review", login })
      : refusedWith(
          `"${written}" names no person: write review: <login>, like review: kim`,
        );
  },
};

const namedOf = (trimmed: string): Parsed => {
  const [, name = "", value = ""] = /^([^:]*):(.*)$/s.exec(trimmed) ?? [];
  const read = Object.hasOwn(WAITS, name.trim()) ? WAITS[name.trim()] : null;
  return read == null
    ? refusedWith(
        `"${trimmed}" is nothing that ends by itself: write one of ${BLOCK_FORMS}. What proves the change, or needs the person, is named with pr.agree`,
      )
    : read(value.trim(), trimmed);
};

export const parseBlock = (written: string, own: number): Parsed => {
  const trimmed = written.trim();
  if (trimmed.startsWith("#")) return prOf(trimmed, own);
  if (TICKET.test(trimmed))
    return parsed({ kind: "ticket", ticket: trimmed.toUpperCase() });
  const at = untilOf(trimmed);
  return at === null ? namedOf(trimmed) : parsed({ kind: "until", at });
};

const keyOfBlock = (block: Block): string => JSON.stringify(block);

export const sameBlock = (one: Block, other: Block): boolean =>
  keyOfBlock(one) === keyOfBlock(other);

const atHead = (block: Block): boolean =>
  block.kind === "approvals" || block.kind === "check";

const approvalWords = (count: number): string =>
  `${count} ${count === 1 ? "approval" : "approvals"}`;

export const byWords = (block: Block): string => {
  if (block.kind === "pr") return `#${block.pr}`;
  if (block.kind === "ticket") return block.ticket;
  if (block.kind === "check") return `check: ${block.check}`;
  if (block.kind === "approvals") return `approvals: ${block.count}`;
  if (block.kind === "until") return untilWords(block.at);
  return `review: ${block.login}`;
};

export const endsWords = (block: Block): string => {
  if (block.kind === "pr") return `#${block.pr} merges`;
  if (block.kind === "ticket")
    return `${block.ticket} closes: done, canceled, a duplicate or gone`;
  if (block.kind === "check")
    return `its ${block.check} check passes at the head`;
  if (block.kind === "until") return `it is ${clockWords(block.at)}`;
  if (block.kind === "review")
    return `${block.login} approves it or asks for changes`;
  return `it has ${approvalWords(block.count)} at its head from people other than its author and ${NAME}`;
};

export const inert = (words: string): string =>
  words.replaceAll("@", "@\u200b").replaceAll("://", ":\u200b//");

const publicBy = (block: Block): string => {
  if (block.kind === "check") return `its ${inert(block.check)} check`;
  if (block.kind === "approvals")
    return `${approvalWords(block.count)} at this head`;
  if (block.kind === "review") return `a review by ${inert(block.login)}`;
  return byWords(block);
};

const publicEnds = (block: Block): string => {
  if (block.kind === "check") return `its ${inert(block.check)} check passes`;
  return endsWords(block);
};

const withAdded = (
  kept: readonly Block[],
  more: readonly Block[],
): readonly Block[] =>
  more.reduce<readonly Block[]>(
    (so, one) => (so.some((had) => sameBlock(had, one)) ? so : [...so, one]),
    kept,
  );

export type Changed =
  | { readonly kind: "blocked"; readonly blocked: Blocked }
  | { readonly kind: "refused"; readonly why: string };

export type Setting = {
  readonly by: string;
  readonly person: boolean;
  /** Whether by tends the pull request now, or heads its garden, whoever set its waits. */
  readonly tender: boolean;
  readonly at: number;
  readonly names: Names;
};

export const sameReason = (one: Reason, other: Reason): boolean =>
  one.kind === other.kind &&
  one.by === other.by &&
  (one.kind !== "train" || one.at === other.at);

const opened = (book: Blocked, set: SetBlock): Blocked => ({
  ...book,
  blocks: [...book.blocks, set],
  unmet: withAdded(book.unmet, [set.block]),
  judgedAt: null,
});

const dropped = (book: Blocked, block: Block): Blocked => ({
  ...book,
  blocks: book.blocks.filter((set) => !sameBlock(set.block, block)),
  unmet: book.unmet.filter((one) => !sameBlock(one, block)),
  judgedAt: null,
});

export const withSet = (
  book: Blocked,
  block: Block,
  reasons: readonly Reason[],
): Blocked => {
  const [first, ...more] = reasons;
  if (first === undefined) return dropped(book, block);
  const set = setOf(block, [first, ...more]);
  if (!book.blocks.some((kept) => sameBlock(kept.block, block)))
    return opened(book, set);
  return {
    ...book,
    blocks: book.blocks.map((kept) =>
      sameBlock(kept.block, block) ? set : kept,
    ),
  };
};

export const withReason = (
  book: Blocked,
  block: Block,
  reason: Reason,
): Blocked => {
  const kept = book.blocks.find((set) => sameBlock(set.block, block));
  if (kept === undefined) return opened(book, setOf(block, [reason]));
  const same = kept.reasons.find((one) => sameReason(one, reason));
  if (same === undefined)
    return withSet(book, block, [...kept.reasons, reason]);
  // A hand setting its wait on a ticket, pull request or review again renews it: one that aged out of excusing its tender, or whose review was left before, counts from now; other blocks keep when they were set.
  return reason.kind === "hand" &&
    (block.kind === "ticket" ||
      block.kind === "pr" ||
      block.kind === "review") &&
    reason.at > same.at
    ? withSet(
        book,
        block,
        kept.reasons.map((one) => (one === same ? reason : one)),
      )
    : book;
};

export const drawnOnly = (set: SetBlock): boolean =>
  set.reasons.every((one) => one.kind === "train");

const REASON_WORDS: { readonly [K in ReasonKind]: string } = {
  hand: "set it",
  train: "drew it on the merge train",
  earlier: "set it before Tend recorded why",
};

export const reasonWords = (reason: Reason, names: Names): string =>
  `${names(reason.by)} ${REASON_WORDS[reason.kind]}`;

export const holdersOf = (
  set: Pick<SetBlock, "reasons">,
  names: Names,
): string => together([...new Set(set.reasons.map((one) => names(one.by)))]);

const PERSON = "person";

/** Whoever tends a pull request now lifts what it waits for, so no wait outlives the Tendy that set it. What the person set stays theirs, and an arrow of the train comes off with the train. */
export const lifted = (
  book: Blocked,
  block: Block,
  setting: Setting,
): Changed => {
  const set = book.blocks.find((kept) => sameBlock(kept.block, block));
  const by = byWords(block);
  if (set === undefined)
    return { kind: "refused", why: `does not wait for ${by}` };
  if (setting.person) return { kind: "blocked", blocked: dropped(book, block) };
  if (!setting.tender)
    return {
      kind: "refused",
      why: `only the person, the Tendy that tends it or the one at the head of its garden lifts "${by}"`,
    };
  const left = set.reasons.filter(
    (one) => one.kind === "train" || one.by === PERSON,
  );
  return left.length === set.reasons.length
    ? {
        kind: "refused",
        why: `"${by}" stands because ${together(set.reasons.map((one) => reasonWords(one, setting.names)))}: ask the person`,
      }
    : { kind: "blocked", blocked: withSet(book, block, left) };
};

export const approvalsAtHead = (facts: PrFacts): number =>
  approvedByPerson(facts).filter((review) => review.head === facts.head).length;

const CLOCKS_APART_MS = 60_000;

const reviewsSince = (
  facts: PrFacts,
  login: string,
  at: number,
): readonly Review[] =>
  facts.reviews.filter(
    (review) =>
      review.by !== null &&
      !review.by.bot &&
      sameLogin(review.by.login, login) &&
      Date.parse(review.submittedAt ?? "") >= at - CLOCKS_APART_MS,
  );

// GitHub keeps each comment a person adds while still reading as a review of its own.
export const verdictSince = (
  facts: PrFacts,
  login: string,
  at: number,
): boolean =>
  reviewsSince(facts, login, at).some(
    (review) => review.state === "APPROVED" || wasChangeRequest(facts, review),
  );

export const commentedSince = (
  facts: PrFacts,
  login: string,
  at: number,
): boolean =>
  reviewsSince(facts, login, at).some((review) => review.state === "COMMENTED");

export type Judged = { readonly set: SetBlock; readonly met: boolean };

export const judge = (
  book: Blocked,
  facts: PrFacts,
  merged: ReadonlySet<number>,
): readonly Judged[] => {
  const met = ({ block, at }: SetBlock): boolean => {
    if (block.kind === "pr") return merged.has(block.pr);
    if (block.kind === "approvals")
      return approvalsAtHead(facts) >= block.count;
    if (block.kind === "review") return verdictSince(facts, block.login, at);
    if (block.kind === "check") return facts.passedChecks.includes(block.check);
    return false;
  };
  return book.blocks.map((set) => ({ set, met: met(set) }));
};

export const unmetOf = (judged: readonly Judged[]): readonly Block[] =>
  judged.filter((one) => !one.met).map((one) => one.set.block);

export const blockedWords = (block: Block): string =>
  `waits for ${byWords(block)}`;

export const blockedShort = (block: Block): string => {
  if (block.kind === "pr") return `waits for #${block.pr}`;
  if (block.kind === "ticket") return `waits for ${block.ticket}`;
  if (block.kind === "check") return "needs a check";
  if (block.kind === "approvals") return `needs ${approvalWords(block.count)}`;
  if (block.kind === "until") return `waits until ${clockWords(block.at)}`;
  return `waits for ${block.login}`;
};

export type Note = { readonly id: string; readonly words: string };

const idOf = (blocks: readonly Block[]): string =>
  blocks.map((block) => JSON.stringify(block)).join(";");

const firstOfEach = (set: SetBlock): readonly Reason[] =>
  set.reasons.filter(
    (one, at) => set.reasons.findIndex((other) => other.by === one.by) === at,
  );

const setterWords = (set: SetBlock, names: Names): string =>
  `set by ${together(firstOfEach(set).map((one) => `${inert(names(one.by))} at ${stamp(one.at)}`))}`;

export const movedNote = (
  judged: readonly Judged[],
  write: Write,
  head: string,
  names: Names,
): Note | null => {
  const unmet = judged.filter((one) => !one.met).map((one) => one.set);
  const keeping = draftingOf(unmet.map((set) => set.block));
  const drafting = unmet.filter((set) => keeping.includes(set.block));
  if (write === "draft" && drafting.length > 0) {
    const words = movedToDraft(
      drafting.map(
        (set) => `- ${publicBy(set.block)}, ${setterWords(set, names)}`,
      ),
      together(drafting.map((set) => publicEnds(set.block))),
    );
    return {
      id: `${head}:draft:${idOf(drafting.map((set) => set.block))}`,
      words,
    };
  }
  if (write === "ready" && judged.length > 0 && unmet.length === 0)
    return { id: `${head}:ready`, words: movedToReady };
  return null;
};

const waitsOn = (blocks: number, unmet: readonly string[]): string => {
  if (blocks === 0) return "Nothing blocks it now.";
  if (unmet.length === 0) return "Every block has ended now.";
  return `It waits for ${together(unmet)}.`;
};

const capitalized = (words: string): string =>
  `${words.slice(0, 1).toUpperCase()}${words.slice(1)}`;

const clearedWords = (set: SetBlock, by: string, names: Names): string => {
  const others = firstOfEach(set).filter((one) => one.by !== by);
  return others.length === 0
    ? publicBy(set.block)
    : `${publicBy(set.block)} for ${together(others.map((one) => inert(names(one.by))))}`;
};

export const changedNote = (
  by: string,
  at: number,
  kept: readonly SetBlock[],
  now: Blocked,
  names: Names,
): Note | null => {
  const before = kept.map((set) => set.block);
  const after = now.blocks.map((set) => set.block);
  const added = after
    .filter((block) => !before.some((one) => sameBlock(one, block)))
    .map((block) => publicBy(block));
  const removed = kept
    .filter((set) => !after.some((one) => sameBlock(one, set.block)))
    .map((set) => clearedWords(set, by, names));
  if (added.length === 0 && removed.length === 0) return null;
  const changed = [
    removed.length === 0 ? "" : `removed ${together(removed)}`,
    added.length === 0 ? "" : `added ${together(added)}`,
  ]
    .filter((part) => part !== "")
    .join(" and ");
  const unmet = now.blocks
    .filter((set) => now.unmet.some((one) => sameBlock(one, set.block)))
    .map((set) => publicBy(set.block));
  return {
    id: `set:${at}:${idOf(before)}>${idOf(after)}`,
    words: blocksChanged(
      capitalized(inert(names(by))),
      changed,
      waitsOn(after.length, unmet),
    ),
  };
};

export const unmetAt = (book: Blocked, head: string): readonly Block[] => {
  const stale =
    book.judgedAt === head
      ? []
      : book.blocks.filter((set) => atHead(set.block)).map((set) => set.block);
  return withAdded(book.unmet, stale);
};

export const openAt = (
  book: Blocked | null,
  head: string,
): readonly SetBlock[] => {
  if (book === null) return [];
  const open = unmetAt(book, head);
  return book.blocks.filter((set) =>
    open.some((one) => sameBlock(one, set.block)),
  );
};

export type Upstream = Extract<Block, { readonly kind: "pr" | "ticket" }>;

/** What sets aside what a pull request owes while it stands: work that lands first, or a time. */
export type Excuse = Extract<
  Block,
  { readonly kind: "pr" | "ticket" | "until" }
>;

export const isExcuse = (block: Block): block is Excuse =>
  isUpstream(block) || block.kind === "until";

export const isUpstream = (block: Block): block is Upstream =>
  block.kind === "pr" || block.kind === "ticket";

const draftingOf = (blocks: readonly Block[]): readonly Block[] => {
  const reviewed = blocks.some((block) => block.kind === "review");
  return blocks.filter(
    (block) => block.kind !== "review" && !(reviewed && isUpstream(block)),
  );
};

export const keepsDraft = (blocks: readonly Block[]): boolean =>
  draftingOf(blocks).length > 0;

export const blockedRefusal = (
  number: number,
  book: Blocked | null,
  head: string,
): string | null => {
  const open = openAt(book, head);
  if (open.length === 0) return null;
  const held = keepsDraft(open.map((set) => set.block))
    ? "merge, close, leave draft or turn auto-merge on"
    : "merge, close or turn auto-merge on";
  return `#${number} waits for ${open.map((set) => byWords(set.block)).join(", ")}: it does not ${held}, for anyone, the person included, until each wait ends. pr.view says what ends each; pr.unblock removes one`;
};

export const blocksView = (sets: readonly SetBlock[], names: Names) => {
  const keeping = draftingOf(sets.map((set) => set.block));
  return sets.map((set) => ({
    by: byWords(set.block),
    setBy: holdersOf(set, names),
    reasons: set.reasons.map((one) => reasonWords(one, names)),
    at: stamp(set.at),
    ends: endsWords(set.block),
    keepsDraft: keeping.includes(set.block),
  }));
};

export const withoutLifted = (
  book: Blocked,
  lifted: readonly SetBlock[],
): Blocked => {
  const gone = (block: Block): boolean =>
    lifted.some((one) => sameBlock(one.block, block));
  return {
    ...book,
    blocks: book.blocks.filter((set) => !gone(set.block)),
    unmet: book.unmet.filter((one) => !gone(one)),
  };
};

export const liftedMail = (
  set: SetBlock,
  number: number,
  why: string,
): string => `#${number} no longer waits for ${byWords(set.block)}: ${why}.`;
