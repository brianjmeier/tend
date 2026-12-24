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
  type Proof,
  type Reason,
  type ReasonKind,
  type SetBlock,
  type Write,
} from "./record";
import { reviewerOf, together } from "./reviewers";

export const BLOCK_FORMS =
  "#<pr> like #41, a ticket like GAR-12, check: <check>, preview, testRecord, approvals: <n>, review: <login>, or <doer>: <what> where the doer is person or a Tendy's name";

export const WORDS_AT_MOST = 200;

export type Names = (hand: string) => string;

export type Doer = { readonly hand: string; readonly startedBy: string | null };

export type Doers = (name: string) => Doer | null;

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

const namedOf = (trimmed: string, doers: Doers): Parsed => {
  const colon = trimmed.indexOf(":");
  if (colon < 0)
    return refusedWith(
      `"${trimmed}" is not a block: write one of ${BLOCK_FORMS}`,
    );
  const name = trimmed.slice(0, colon).trim();
  const value = trimmed.slice(colon + 1).trim();
  if (name === "check")
    return fits(value)
      ? parsed({ kind: "check", check: value })
      : refusedWith(
          `a check is named in one line of at most ${WORDS_AT_MOST} characters, without <, > or a line break`,
        );
  if (name === "approvals") {
    const count = /^\d+$/.test(value) ? Number(value) : 0;
    return count < 1
      ? refusedWith(
          `"${trimmed}" counts no approvals: write approvals: <n>, like approvals: 2`,
        )
      : parsed({ kind: "approvals", count });
  }
  if (name === "review") {
    const login = reviewerOf(value);
    return LOGIN.test(login)
      ? parsed({ kind: "review", login })
      : refusedWith(
          `"${trimmed}" names no person: write review: <login>, like review: kim`,
        );
  }
  const doer = doers(name);
  if (doer === null)
    return refusedWith(
      `"${name}" names no doer: a doer is person or the name of a Tendy on the roster`,
    );
  return fits(value)
    ? parsed({
        kind: "action",
        doer: doer.hand,
        what: value,
        startedBy: doer.startedBy,
      })
    : refusedWith(
        `what is to be done is one line of at most ${WORDS_AT_MOST} characters, without <, > or a line break`,
      );
};

export const parseBlock = (
  written: string,
  own: number,
  doers: Doers,
): Parsed => {
  const trimmed = written.trim();
  if (trimmed.startsWith("#")) return prOf(trimmed, own);
  if (TICKET.test(trimmed))
    return parsed({ kind: "ticket", ticket: trimmed.toUpperCase() });
  if (trimmed === "preview" || trimmed === "testRecord")
    return parsed({ kind: trimmed });
  return namedOf(trimmed, doers);
};

const blockShaped = (trimmed: string): boolean =>
  trimmed.includes(":") ||
  trimmed.startsWith("#") ||
  TICKET.test(trimmed) ||
  trimmed === "preview" ||
  trimmed === "testRecord";

export const pressedBlock = (
  written: string,
  own: number,
  doers: Doers,
  presser: Doer,
): Parsed => {
  const what = written.trim();
  if (blockShaped(what)) return parseBlock(what, own, doers);
  return fits(what)
    ? parsed({
        kind: "action",
        doer: presser.hand,
        what,
        startedBy: presser.startedBy,
      })
    : refusedWith(
        `what is to be done is one line of at most ${WORDS_AT_MOST} characters, without <, > or a line break`,
      );
};

const keyOfBlock = (block: Block): string =>
  JSON.stringify(
    block.kind === "action"
      ? { kind: block.kind, doer: block.doer, what: block.what }
      : block,
  );

export const sameBlock = (one: Block, other: Block): boolean =>
  keyOfBlock(one) === keyOfBlock(other);

const atHead = (block: Block): boolean =>
  block.kind === "preview" ||
  block.kind === "testRecord" ||
  block.kind === "approvals" ||
  block.kind === "check";

const approvalWords = (count: number): string =>
  `${count} ${count === 1 ? "approval" : "approvals"}`;

export const byWords = (block: Block, names: Names): string => {
  if (block.kind === "pr") return `#${block.pr}`;
  if (block.kind === "ticket") return block.ticket;
  if (block.kind === "action") return `${names(block.doer)}: ${block.what}`;
  if (block.kind === "check") return `check: ${block.check}`;
  if (block.kind === "approvals") return `approvals: ${block.count}`;
  if (block.kind === "review") return `review: ${block.login}`;
  return block.kind;
};

export const endsWords = (block: Block, names: Names): string => {
  if (block.kind === "pr") return `#${block.pr} merges`;
  if (block.kind === "ticket")
    return `${block.ticket} closes: done, canceled, a duplicate or gone`;
  if (block.kind === "action")
    return `${block.doer === "person" ? "the person" : `${names(block.doer)} or the person`} marks it done with pr.unblock`;
  if (block.kind === "check")
    return `its ${block.check} check passes at the head, or the person removes it`;
  if (block.kind === "review")
    return `${block.login} approves it or asks for changes`;
  if (block.kind === "preview")
    return "a preview round passes at its head and is recorded with pr.proved";
  if (block.kind === "testRecord")
    return "a test record is posted at its head and recorded with pr.proved";
  return `it has ${approvalWords(block.count)} at its head from people other than its author and ${NAME}`;
};

export const inert = (words: string): string =>
  words.replaceAll("@", "@\u200b").replaceAll("://", ":\u200b//");

const publicBy = (block: Block, names: Names): string => {
  if (block.kind === "action")
    return `an action for ${inert(names(block.doer))}`;
  if (block.kind === "check") return `its ${inert(block.check)} check`;
  if (block.kind === "preview") return "a preview round at this head";
  if (block.kind === "testRecord") return "a test record at this head";
  if (block.kind === "approvals")
    return `${approvalWords(block.count)} at this head`;
  if (block.kind === "review") return `a review by ${inert(block.login)}`;
  return byWords(block, names);
};

const publicEnds = (block: Block, names: Names): string => {
  if (block.kind === "action")
    return `${inert(names(block.doer))} marks the action done`;
  if (block.kind === "check") return `its ${inert(block.check)} check passes`;
  return endsWords(block, names);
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
  readonly started: readonly string[];
  readonly at: number;
  readonly names: Names;
  readonly live: (hand: string) => boolean;
};

const actionRefusal = (
  block: Extract<Block, { readonly kind: "action" }>,
  by: string,
  setting: Setting,
): string | null => {
  if (block.doer === setting.by) return null;
  if (setting.live(block.doer))
    return `only ${block.doer === "person" ? "the person" : `${setting.names(block.doer)} or the person`} marks "${by}" done`;
  if (block.startedBy !== null && block.startedBy === setting.by) return null;
  const starter =
    block.startedBy === null
      ? ""
      : ` or ${setting.names(block.startedBy)}, which started it,`;
  return `"${by}" is for a Tendy that has ended, so only the person${starter} marks it done`;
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

const ownReason = (reason: Reason, setting: Setting): boolean =>
  reason.kind !== "train" &&
  (reason.by === setting.by || setting.started.includes(reason.by));

const REASON_WORDS: { readonly [K in ReasonKind]: string } = {
  hand: "set it",
  train: "drew it on the merge train",
  earlier: "set it before Tend recorded why",
};

export const reasonWords = (reason: Reason, names: Names): string =>
  `${names(reason.by)} ${REASON_WORDS[reason.kind]}`;

export const holdersOf = (set: SetBlock, names: Names): string =>
  together([...new Set(set.reasons.map((one) => names(one.by)))]);

const othersRefusal = (set: SetBlock, setting: Setting): string => {
  const by = byWords(set.block, setting.names);
  return `only the person, whoever set it or the Tendy that started its setter removes "${by}"; ${together(set.reasons.map((one) => reasonWords(one, setting.names)))}: keep it, or ask the person`;
};

export const lifted = (
  book: Blocked,
  block: Block,
  setting: Setting,
): Changed => {
  const set = book.blocks.find((kept) => sameBlock(kept.block, block));
  if (set === undefined)
    return {
      kind: "refused",
      why: `does not wait for ${byWords(block, setting.names)}`,
    };
  if (setting.person) return { kind: "blocked", blocked: dropped(book, block) };
  const by = byWords(block, setting.names);
  const withoutOwn = (): Changed => ({
    kind: "blocked",
    blocked: withSet(
      book,
      block,
      set.reasons.filter((one) => !ownReason(one, setting)),
    ),
  });
  if (block.kind === "action") {
    // A hold the person is to clear is lifted by whoever set it for them, once they say so: the person rarely finds the press on another board.
    if (
      block.doer === "person" &&
      set.reasons.some((one) => ownReason(one, setting))
    )
      return withoutOwn();
    const barred = actionRefusal(block, by, setting);
    return barred === null
      ? { kind: "blocked", blocked: dropped(book, block) }
      : { kind: "refused", why: barred };
  }
  if (block.kind === "check")
    return {
      kind: "refused",
      why: `"${by}" lifts by itself when its check passes at the head; removing it by hand is the person's`,
    };
  if (!set.reasons.some((one) => ownReason(one, setting)))
    return { kind: "refused", why: othersRefusal(set, setting) };
  return withoutOwn();
};

export const withProof = (book: Blocked, proof: Proof): Changed => {
  if (!book.blocks.some((set) => set.block.kind === proof.kind))
    return {
      kind: "refused",
      why: `does not wait for ${proof.kind}: add it with pr.block first`,
    };
  return {
    kind: "blocked",
    blocked: {
      ...book,
      proofs: [
        ...book.proofs.filter((kept) => kept.kind !== proof.kind),
        proof,
      ],
      judgedAt: null,
    },
  };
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
  const proved = (kind: Proof["kind"]): boolean =>
    book.proofs.some((kept) => kept.kind === kind && kept.head === facts.head);
  const met = ({ block, at }: SetBlock): boolean => {
    if (block.kind === "pr") return merged.has(block.pr);
    if (block.kind === "approvals")
      return approvalsAtHead(facts) >= block.count;
    if (block.kind === "review") return verdictSince(facts, block.login, at);
    if (block.kind === "check") return facts.passedChecks.includes(block.check);
    if (block.kind === "ticket" || block.kind === "action") return false;
    return proved(block.kind);
  };
  return book.blocks.map((set) => ({ set, met: met(set) }));
};

export const unmetOf = (judged: readonly Judged[]): readonly Block[] =>
  judged.filter((one) => !one.met).map((one) => one.set.block);

export const blockedWords = (block: Block, names: Names): string =>
  `waits for ${byWords(block, names)}`;

export const blockedShort = (block: Block): string => {
  if (block.kind === "pr") return `waits for #${block.pr}`;
  if (block.kind === "ticket") return `waits for ${block.ticket}`;
  if (block.kind === "action")
    return block.doer === "person" ? "needs the person" : "needs a Tendy";
  if (block.kind === "check") return "needs a check";
  if (block.kind === "approvals") return `needs ${approvalWords(block.count)}`;
  if (block.kind === "review") return `waits for ${block.login}`;
  return block.kind === "preview" ? "needs a preview" : "needs test record";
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
        (set) => `- ${publicBy(set.block, names)}, ${setterWords(set, names)}`,
      ),
      together(drafting.map((set) => publicEnds(set.block, names))),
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

const clearedWords = (
  set: SetBlock,
  started: readonly string[],
  names: Names,
): string => {
  const forStarted = firstOfEach(set).filter((one) => started.includes(one.by));
  return forStarted.length === 0
    ? publicBy(set.block, names)
    : `${publicBy(set.block, names)} for ${together(forStarted.map((one) => inert(names(one.by))))}`;
};

export const changedNote = (
  by: string,
  at: number,
  kept: readonly SetBlock[],
  now: Blocked,
  started: readonly string[],
  names: Names,
): Note | null => {
  const before = kept.map((set) => set.block);
  const after = now.blocks.map((set) => set.block);
  const added = after
    .filter((block) => !before.some((one) => sameBlock(one, block)))
    .map((block) => publicBy(block, names));
  const removed = kept
    .filter((set) => !after.some((one) => sameBlock(one, set.block)))
    .map((set) => clearedWords(set, started, names));
  if (added.length === 0 && removed.length === 0) return null;
  const changed = [
    removed.length === 0 ? "" : `removed ${together(removed)}`,
    added.length === 0 ? "" : `added ${together(added)}`,
  ]
    .filter((part) => part !== "")
    .join(" and ");
  const unmet = now.blocks
    .filter((set) => now.unmet.some((one) => sameBlock(one, set.block)))
    .map((set) => publicBy(set.block, names));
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
  names: Names,
): string | null => {
  const open = openAt(book, head);
  if (open.length === 0) return null;
  const held = keepsDraft(open.map((set) => set.block))
    ? "merge, close, leave draft or turn auto-merge on"
    : "merge, close or turn auto-merge on";
  return `#${number} waits for ${open.map((set) => byWords(set.block, names)).join(", ")}: it does not ${held}, for anyone, the person included, until each wait ends. pr.view says what ends each; pr.unblock removes one`;
};

export type Hold = Extract<Block, { readonly kind: "action" }>;

export const isHold = (block: Block): block is Hold =>
  block.kind === "action" && block.doer === "person";

export const blocksView = (sets: readonly SetBlock[], names: Names) => {
  const keeping = draftingOf(sets.map((set) => set.block));
  return sets.map((set) => ({
    by: byWords(set.block, names),
    setBy: holdersOf(set, names),
    reasons: set.reasons.map((one) => reasonWords(one, names)),
    at: stamp(set.at),
    ends: endsWords(set.block, names),
    byThePerson: isHold(set.block),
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
  names: Names,
): string =>
  `#${number} no longer waits for ${byWords(set.block, names)}: ${why}.`;
