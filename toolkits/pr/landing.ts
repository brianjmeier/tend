import {
  callerOf,
  decodeWith,
  flag,
  list,
  refusesNothing,
  struct,
  tendyAbove,
  text,
  union,
  whole,
  type Answer,
  type Json,
  type SettingDeclaration,
  type Tend,
} from "tend";

import { client, isAnsweredNo, type Client, type Read } from "../github/client";
import {
  absentOr,
  keptFacts,
  queueEntry,
  sameLogin,
  shape,
  type MergeMethod,
  type PrFacts,
} from "../github/facts";
import { commented, ownWords } from "../garden/voice";
import { withDismissals } from "./dismissals";
import {
  actingHand,
  actingOf,
  byBuildAndLand,
  byWatch,
  entryOf,
  namesOf,
  TENDY,
  thePerson,
  UNDRAWN_WORDS,
} from "./acting";
import {
  blockedRefusal,
  keepsDraft,
  blocksView,
  byWords,
  changedNote,
  drawnOnly,
  judge,
  lifted,
  liftedMail,
  movedNote,
  openAt,
  parseBlock,
  reasonWords,
  verdictSince,
  sameBlock,
  unmetOf,
  withoutLifted,
  withReason,
  type Judged,
  type Names,
  type Note,
  type Setting,
} from "./blocks";
import {
  commitWaits,
  loopRefusal,
  NO_FAR,
  recordOf,
  sameRepository,
  unedited,
  type Edited,
  type Far,
  type Repo,
  type Rewritten,
} from "./depends";
import { changeEnded } from "./ended";
import { keptChecked, stillChecking } from "./far";
import { changesStand, draftBlocks, landBlocks } from "./gates";
import {
  answeredWords,
  owedOf,
  WRITE_WORDS,
  type Done,
  type Owed,
  type Shown,
  type Write,
  mergesByItself,
} from "./owed";
import { madeSinceHead } from "./owes";
import { atWrite, localNow, ridingWords, type Local } from "./at-write";
import { replanned, unmoved, watchNo } from "./outvoted-plan";
import {
  fresh,
  isMissing,
  notOpen,
  repoPath,
  type PrRef,
  type Refused,
  invalid,
} from "./reads";
import {
  change,
  isTrain,
  keyOf,
  NOT_BLOCKED,
  readRecord,
  RECORD_PREFIX,
  refOfKey,
  type AnsweredNo,
  type Block,
  type Blocked,
  type Carried,
  type PrRecord,
  type SetBlock,
} from "./record";
import { sameReviewer, together } from "./reviewers";
import { spot, spottedKey } from "./hazards";
import { readStand } from "./stand";
import { everyChangeAsks, rulingsOf, type Rulings } from "./rulings";
import { finishWord } from "./word-status";
import {
  answeredRefusal,
  blank,
  BODY_LIMIT,
  clipped,
  commentsPath,
  denied,
  GITHUB_SAID_NO,
  named,
  pullPath,
  sentOnce,
  short,
  urlOf,
  wrote,
  wroteRefusal,
  type Wrote,
} from "./send";
import {
  agreementHolds,
  agreementKey,
  changeOf,
  decodeAgreement,
  isManualHold,
  type Hold as Held,
} from "./agreement";
import type { OlderOn, OnPull } from "./agreeing";
import {
  carriedBy,
  carriedNamed,
  mayLift,
  notYoursWords,
  olderOf,
  sameCarried,
} from "./older";
import { watcherOf } from "./open-pulls";
import { promiseWaits } from "./upstream";
import { actorRefusal, actRefusal, forTender, looksAfter } from "./tender";
import {
  judgingNow,
  judgingOf,
  unreadWords,
  asksNow,
  closeCards,
  YOU_TOOK_IT,
} from "./yes";
import { closedOf, howOf, type Closed } from "./tickets";
import {
  draftBy,
  draftHistory,
  historyOf,
  markPersonalDraft,
  reserveDraft,
  type FinishDraft,
  manualKey,
  rememberReady,
  type DraftHistory,
} from "./drafts";

const MUTATION: { readonly [W in Write]: string } = {
  dequeue:
    "mutation($id: ID!) { dequeuePullRequest(input: { id: $id }) { mergeQueueEntry { position } } }",
  draft:
    "mutation($id: ID!) { convertPullRequestToDraft(input: { pullRequestId: $id }) { pullRequest { isDraft } } }",
  ready:
    "mutation($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { pullRequest { isDraft } } }",
  autoMergeOff:
    "mutation($id: ID!) { disablePullRequestAutoMerge(input: { pullRequestId: $id }) { pullRequest { number } } }",
  autoMergeOn:
    "mutation($id: ID!, $method: PullRequestMergeMethod!) { enablePullRequestAutoMerge(input: { pullRequestId: $id, mergeMethod: $method }) { pullRequest { number } } }",
};

const ENQUEUE =
  "mutation($id: ID!, $head: GitObjectID!) { enqueuePullRequest(input: { pullRequestId: $id, expectedHeadOid: $head }) { mergeQueueEntry { position } } }";

export const MERGE_HOWS = ["squash", "merge", "rebase"] as const;

export type MergeHow = (typeof MERGE_HOWS)[number];

export const MERGE_WAYS = [...MERGE_HOWS, "queue"] as const;

export type MergeWay = (typeof MERGE_WAYS)[number];

const ownCode = (tend: Tend): boolean =>
  tend.caller.kind === "toolkit" || tend.caller.kind === "supervisor";

export const startedBy = (tend: Tend): readonly string[] => {
  const acting = actingOf(tend);
  if (acting.kind !== "tendy") return [];
  return tend
    .roster()
    .entries.flatMap((entry) =>
      tendyAbove(entry) === acting.tendy ? [`${TENDY}${entry.id}`] : [],
    );
};

type Judging =
  | {
      readonly kind: "judging";
      readonly rulings: Rulings;
      readonly record: PrRecord;
    }
  | Refused;

const judging = async (tend: Tend, ref: PrRef): Promise<Judging> => {
  const read = rulingsOf(tend);
  if (read.kind === "refused")
    return {
      kind: "refused",
      missingPull: false,
      refusing: "invalid",
      why: read.refusal.why,
    };
  const kept = await readRecord(tend, ref);
  return kept.kind === "refused"
    ? kept
    : { kind: "judging", rulings: read.rulings, record: kept.record };
};

const PRESS_METHOD: MergeMethod = "SQUASH";

const variablesOf = (
  facts: PrFacts,
  write: Write,
  method: MergeMethod,
): Json =>
  write === "autoMergeOn" ? { id: facts.id, method } : { id: facts.id };

const sendWrite = (
  tend: Tend,
  github: Client,
  facts: PrFacts,
  write: Write,
  method: MergeMethod,
): Promise<Read<Json>> =>
  sentOnce(tend, github, (within) =>
    within.graphql(MUTATION[write], variablesOf(facts, write, method)),
  );

type NoteClaim = "claimed" | "taken" | "changed";

const claimNote = async (
  tend: Tend,
  ref: PrRef,
  id: string,
  seen: ReadNow,
  write: Write,
): Promise<NoteClaim> => {
  const claimed = await atWrite<NoteClaim>(tend, ref, (local) => {
    const book = local.record.blocked;
    if (!stillOwed(tend, local, seen, write)) return unedited("changed");
    if (book === null || book.noted === id) return unedited("taken");
    return {
      ...unedited("claimed"),
      records: [
        {
          pull: ref,
          before: local.record,
          after: { ...local.record, blocked: { ...book, noted: id } },
        },
      ],
    };
  });
  return claimed.kind === "refused" ? "changed" : claimed.value;
};

const releaseNote = async (
  tend: Tend,
  ref: PrRef,
  id: string,
  was: string | null,
): Promise<void> => {
  await change(tend, ref, (record) => ({
    record:
      record.blocked === null || record.blocked.noted !== id
        ? record
        : { ...record, blocked: { ...record.blocked, noted: was } },
    value: null,
  }));
};

const posted = async (
  tend: Tend,
  github: Client,
  ref: PrRef,
  note: Note,
): Promise<string | null> => {
  const sent = await sentOnce(tend, github, (within) =>
    within.rest("POST", commentsPath(ref), { body: note.words }),
  );
  return sent.kind === "fault"
    ? wroteRefusal(sent.fault, ref, "the comment").why
    : null;
};

export const blockedNow = (tend: Tend, record: PrRecord, head: string) =>
  blocksView(openAt(record.blocked, head), namesOf(tend));

export type Given =
  | { readonly kind: "github" }
  | {
      readonly kind: "given";
      readonly facts: string;
      readonly open: readonly number[];
    };

export const READ_GITHUB: Given = { kind: "github" };

export const givenCodec = union<Given>({
  github: {},
  given: { facts: text, open: list(whole) },
});

export const GIVEN_SCHEMA: Json = {
  oneOf: [
    {
      type: "object",
      properties: { kind: { const: "github" } },
      required: ["kind"],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: {
        kind: { const: "given" },
        facts: { type: "string" },
        open: { type: "array", items: { type: "number" } },
      },
      required: ["kind", "facts", "open"],
      additionalProperties: false,
    },
  ],
};

type Seen =
  | {
      readonly kind: "seen";
      readonly facts: PrFacts;
      readonly open: readonly number[];
      readonly from: string;
    }
  | Refused;

const seenOf = async (
  tend: Tend,
  github: Client,
  ref: PrRef,
  given: Given,
): Promise<Seen> => {
  if (!ownCode(tend) || given.kind === "github") {
    const found = await fresh(tend, ref, "all", github);
    return found.kind === "found"
      ? { kind: "seen", facts: found.facts, open: [], from: "GitHub, read now" }
      : found;
  }
  const parsed = ((): Json | undefined => {
    try {
      return JSON.parse(given.facts) as Json;
    } catch {
      return undefined;
    }
  })();
  const read = parsed === undefined ? null : decodeWith(keptFacts, parsed);
  if (read === null || read.kind === "refused")
    return invalid(
      `facts must be one pull request's facts as github.pulls answers them, written as JSON${read === null ? "" : ` (${read.why})`}`,
    );
  if (read.value.number !== ref.number || read.value.head === "")
    return invalid(`the facts given are not ${named(ref)}'s at a head`);
  return {
    kind: "seen",
    facts: await withDismissals(tend, ref, read.value),
    open: given.open,
    from: "the facts given",
  };
};

const mergedPull = shape<{ readonly merged: boolean }>({ merged: flag });

type PullStands =
  | { readonly kind: "merged" }
  | { readonly kind: "unmerged" }
  | { readonly kind: "missing" }
  | { readonly kind: "trouble"; readonly why: string };

const standsOf = async (
  github: Client,
  ref: PrRef,
  number: number,
): Promise<PullStands> => {
  const read = await github.rest(
    "GET",
    `${repoPath(ref)}/pulls/${number}`,
    null,
  );
  if (read.kind === "fault" && isMissing(read.fault))
    return { kind: "missing" };
  if (read.kind === "fault")
    return {
      kind: "trouble",
      why: wroteRefusal(read.fault, { ...ref, number }, "the read").why,
    };
  const decoded = decodeWith(mergedPull, read.value);
  return decoded.kind === "decoded" && decoded.value.merged
    ? { kind: "merged" }
    : { kind: "unmerged" };
};

const missingWords = (ref: PrRef, number: number): string =>
  `#${number} is not a pull request GitHub shows in ${ref.owner}/${ref.repo}, so the block on it never ends by itself: remove it with pr.unblock #${number}`;

const prNumbers = (book: Blocked): readonly number[] =>
  book.blocks.flatMap((set) => (set.block.kind === "pr" ? [set.block.pr] : []));

type Afters = {
  readonly merged: readonly number[];
  readonly troubles: readonly string[];
  readonly missing: readonly string[];
};

const mergedSet = async (
  github: Client,
  ref: PrRef,
  book: Blocked,
  open: readonly number[],
): Promise<Afters> => {
  const merged: number[] = [...book.merged];
  const troubles: string[] = [];
  const missing: string[] = [];
  for (const number of prNumbers(book).filter(
    (one) => !merged.includes(one) && !open.includes(one),
  )) {
    const read = await standsOf(github, ref, number);
    if (read.kind === "merged") merged.push(number);
    if (read.kind === "missing") missing.push(missingWords(ref, number));
    if (read.kind === "trouble")
      troubles.push(
        `#${number} could not be read, so it counts unmerged: ${read.why}`,
      );
  }
  return { merged, troubles, missing };
};

type Failure = { readonly what: string; readonly why: string };

type Ending = { readonly set: SetBlock; readonly why: string };

type Moving = {
  readonly set: SetBlock;
  readonly to: string;
  readonly why: string;
};

type Lifted = {
  readonly record: PrRecord;
  readonly lifted: readonly string[];
  readonly failed: readonly Failure[];
};

export const endedBy = (
  book: Blocked,
  facts: PrFacts,
  now: number,
): readonly Ending[] =>
  book.blocks.flatMap((set) => {
    const { block, at } = set;
    if (block.kind === "until")
      return now >= block.at ? [{ set, why: "its time came" }] : [];
    if (block.kind === "check" && facts.passedChecks.includes(block.check))
      return [{ set, why: `its ${block.check} check passed` }];
    return block.kind === "review" && verdictSince(facts, block.login, at)
      ? [{ set, why: `${block.login} reviewed it` }]
      : [];
  });

export const hasTickets = (book: Blocked): boolean =>
  book.blocks.some((set) => set.block.kind === "ticket");

type Tickets = {
  readonly ending: readonly Ending[];
  readonly moving: readonly Moving[];
  readonly failed: readonly Failure[];
};

const LIFTS = ["done", "canceled"];

const unreadTicket = (closed: Closed): Failure => {
  const ticket = closed.ticket;
  if (closed.closing.kind === "gone")
    return {
      what: `the ticket ${ticket}`,
      why: `Linear answers it as gone, which a moved key, a lost permission or a Linear error look like too, so it does not lift: remove it with pr.unblock ${ticket} once it is truly gone`,
    };
  return {
    what: `the ticket ${ticket}`,
    why: `Linear answers it as ${howOf(closed.closing)}, which Tend cannot follow to an open ticket, so it does not lift`,
  };
};

const ticketOf = (set: SetBlock): string | null =>
  set.block.kind === "ticket" ? set.block.ticket : null;

const closedTickets = async (tend: Tend, book: Blocked): Promise<Tickets> => {
  const tickets = book.blocks.flatMap((set) =>
    set.block.kind === "ticket" ? [set.block.ticket] : [],
  );
  if (tickets.length === 0) return { ending: [], moving: [], failed: [] };
  const read = await closedOf(tend, tickets);
  if (read.kind === "refused")
    return {
      ending: [],
      moving: [],
      failed: [
        {
          what: "the tickets it waits for",
          why: `not read, so none lifts: ${read.why}`,
        },
      ],
    };
  const ending: Ending[] = [];
  const moving: Moving[] = [];
  const failed: Failure[] = [];
  for (const set of book.blocks) {
    const closed = read.closed.find((one) => one.ticket === ticketOf(set));
    if (closed === undefined) continue;
    const of = closed.closing.of;
    if (LIFTS.includes(closed.closing.kind))
      ending.push({
        set,
        why: `${closed.ticket} closed (${closed.closing.kind})`,
      });
    else if (
      closed.closing.kind === "duplicate" &&
      of !== null &&
      of !== closed.ticket
    )
      moving.push({
        set,
        to: of,
        why: `${closed.ticket} closed as a duplicate of ${of}`,
      });
    else failed.push(unreadTicket(closed));
  }
  return { ending, moving, failed };
};

export const tendyHolders = (set: SetBlock): readonly string[] => [
  ...new Set(
    set.reasons.flatMap((one) => (one.by.startsWith(TENDY) ? [one.by] : [])),
  ),
];

const toldHolders = async (
  tend: Tend,
  set: SetBlock,
  words: string,
): Promise<string | null> => {
  const hands = tendyHolders(set);
  if (hands.length === 0) return null;
  const live = hands.flatMap((hand) => {
    const entry = entryOf(tend, hand);
    return entry === null ? [] : [entry];
  });
  if (live.length === 0) return "its setter has ended, so nobody was told";
  const told: string[] = [];
  const untold: string[] = [];
  for (const entry of live) {
    const sent = await tend.mail(entry.id, words);
    if (sent.kind === "refused")
      untold.push(`${entry.name} was not told: ${sent.refusal.why}`);
    else told.push(entry.name);
  }
  return [
    told.length === 0
      ? ""
      : `${together(told)} ${told.length === 1 ? "was" : "were"} told`,
    ...untold,
  ]
    .filter((part) => part !== "")
    .join("; ");
};

const toldOf = async (
  tend: Tend,
  ref: PrRef,
  ended: Ending,
): Promise<string> => {
  const by = byWords(ended.set.block);
  const told = await toldHolders(
    tend,
    ended.set,
    liftedMail(ended.set, ref.number, ended.why),
  );
  return told === null ? by : `${by}: ${told}`;
};

const sameSet = (one: SetBlock, other: SetBlock): boolean =>
  sameBlock(one.block, other.block) &&
  JSON.stringify(one.reasons) === JSON.stringify(other.reasons);

const movedTo = (book: Blocked, moves: readonly Moving[]): Blocked =>
  moves.reduce(
    (so, one) =>
      one.set.reasons.reduce(
        (next, reason) =>
          withReason(next, { kind: "ticket", ticket: one.to }, reason),
        so,
      ),
    withoutLifted(
      book,
      moves.map((one) => one.set),
    ),
  );

const movedOf = async (
  tend: Tend,
  ref: PrRef,
  moved: Moving,
): Promise<string> => {
  const from = byWords(moved.set.block);
  const told = await toldHolders(
    tend,
    moved.set,
    `#${ref.number} now waits for ${moved.to}, not ${from}: ${moved.why}.`,
  );
  return told === null
    ? `${from}: now ${moved.to}`
    : `${from}: now ${moved.to}; ${told}`;
};

type Changes = {
  readonly gone: readonly Ending[];
  readonly moved: readonly Moving[];
};

const liftEnded = async (
  tend: Tend,
  ref: PrRef,
  record: PrRecord,
  book: Blocked,
  facts: PrFacts,
): Promise<Lifted> => {
  const tickets = await closedTickets(tend, book);
  const ending = [
    ...endedBy(book, facts, tend.world.clock.now()),
    ...tickets.ending,
  ];
  if (ending.length === 0 && tickets.moving.length === 0)
    return { record, lifted: [], failed: tickets.failed };
  const changed = await change<Changes>(tend, ref, (now) => {
    const kept = now.blocked;
    if (kept === null) return { record: now, value: { gone: [], moved: [] } };
    const gone = ending.filter((one) =>
      kept.blocks.some((set) => sameSet(set, one.set)),
    );
    const moved = tickets.moving.filter((one) =>
      kept.blocks.some((set) => sameSet(set, one.set)),
    );
    const lifted = withoutLifted(
      kept,
      gone.map((one) => one.set),
    );
    return {
      record: { ...now, blocked: movedTo(lifted, moved) },
      value: { gone, moved },
    };
  });
  if (changed.kind === "refused")
    return {
      record,
      lifted: [],
      failed: [
        ...tickets.failed,
        { what: "the blocks that ended", why: `not lifted: ${changed.why}` },
      ],
    };
  const lifted: string[] = [];
  for (const one of changed.value.gone)
    lifted.push(await toldOf(tend, ref, one));
  for (const one of changed.value.moved)
    lifted.push(await movedOf(tend, ref, one));
  return { record: changed.record, lifted, failed: tickets.failed };
};

const sameJudging = (now: Blocked, judged: Blocked): boolean =>
  JSON.stringify(now.blocks) === JSON.stringify(judged.blocks);

type KeptAfter = { readonly blocked: Blocked | null; readonly same: boolean };

const keptAfter = (
  now: Blocked | null,
  plan: Planned,
  done: Done,
  merged: readonly number[],
): KeptAfter => {
  const base = now ?? NOT_BLOCKED;
  const same =
    (now === null && plan.book === null) ||
    (now !== null && plan.book !== null && sameJudging(now, plan.book));
  const next = plan.owed.next(base, done);
  if (next === null) return { blocked: null, same };
  const cached = [...new Set([...base.merged, ...merged])];
  return {
    blocked: same
      ? { ...next, merged: cached }
      : { ...next, unmet: base.unmet, judgedAt: null, merged: cached },
    same,
  };
};

type Answered = {
  readonly write: Write;
  readonly head: string;
  readonly says: string;
};

type Said = {
  readonly wrote: readonly string[];
  readonly answeredNo: readonly Answered[];
  readonly lifted: readonly string[];
  readonly blockedBy: readonly string[];
  readonly judgedFrom: string;
};

export type KeepAnswer =
  | ({ readonly kind: "settled" } & Said)
  | ({ readonly kind: "waits"; readonly waits: readonly string[] } & Said)
  | ({
      readonly kind: "failed";
      readonly failed: readonly Failure[];
      readonly waits: readonly string[];
      readonly again: string;
    } & Said)
  | Refused;

export const LOOKS_AGAIN =
  "a look tries again while automations are on in the looker's garden and Safety lets the call through; otherwise call pr.keepBlocks once the trouble clears";

export const NOBODY_LOOKS =
  "nothing looks at it again by itself: call pr.keepBlocks once the trouble clears";

const againOf = async (
  tend: Tend,
  ref: PrRef,
  record: PrRecord,
): Promise<string> =>
  (await watcherOf(tend, ref, record)) === null ? NOBODY_LOOKS : LOOKS_AGAIN;

const answerOf = async (
  tend: Tend,
  ref: PrRef,
  record: PrRecord,
  said: Said,
  waits: readonly string[],
  failed: readonly Failure[],
): Promise<KeepAnswer> => {
  if (failed.length > 0)
    return {
      kind: "failed",
      failed,
      waits,
      again: await againOf(tend, ref, record),
      ...said,
    };
  return waits.length === 0
    ? { kind: "settled", ...said }
    : { kind: "waits", waits, ...said };
};

const NOTHING_SAID = { wrote: [], answeredNo: [], lifted: [], blockedBy: [] };

const notOpenKeep = async (
  tend: Tend,
  ref: PrRef,
  record: PrRecord,
  facts: PrFacts,
  from: string,
): Promise<KeepAnswer> => {
  if (facts.state === "closed")
    return answerOf(
      tend,
      ref,
      record,
      { ...NOTHING_SAID, judgedFrom: from },
      [
        `#${ref.number} is closed: nothing is written to it, and its blocks stay for a reopen`,
      ],
      [],
    );
  const forgot = await change(tend, ref, (now) => ({
    record: forgotten(now),
    value: null,
  }));
  await changeEnded(tend, ref, record.tending, facts);
  const failed =
    forgot.kind === "refused"
      ? [{ what: "what blocked it", why: `not forgotten: ${forgot.why}` }]
      : [];
  return answerOf(
    tend,
    ref,
    record,
    {
      ...NOTHING_SAID,
      judgedFrom: `${from}: #${ref.number} merged, so nothing is written to it and what blocked it is forgotten`,
    },
    [],
    failed,
  );
};

const shownOf = (
  facts: PrFacts,
  drafted: boolean,
  { made, seen, wasReady }: DraftHistory,
): Shown => ({
  head: facts.head,
  draft: facts.draft,
  draftBy: draftBy(facts, made, drafted, seen, wasReady),
  queued: facts.queuePosition !== null,
  autoMerge: facts.autoMerge,
  autoMergeMethod: facts.autoMergeMethod,
});

export type Planned = {
  readonly owed: Owed;
  readonly judged: readonly Judged[];
  readonly book: Blocked | null;
};

export const planned = (
  record: PrRecord,
  facts: PrFacts,
  merged: readonly number[],
  rulings: Rulings,
  names: Names,
  own: readonly Held[],
  history: DraftHistory,
): Planned => {
  const book = record.blocked === null ? null : { ...record.blocked, merged };
  const judged = book === null ? [] : judge(book, facts, new Set(merged));
  const blocks = draftBlocks(facts, rulings, false);
  const owed = owedOf(
    book,
    judged,
    shownOf(facts, book?.drafted === true, history),
    {
      stacked: blocks.some((one) => one.gate === "unstacked"),
      changes: changesStand(facts, rulings),
      returned: history.returned,
      rerunning:
        history.verified &&
        !facts.draft &&
        facts.ci === "running" &&
        own.every((one) => one.who === "ci") &&
        blocks.every((one) => one.gate === "ciGreen"),
      manual: own.some(isManualHold),
      own: own.filter((one) => !isManualHold(one)).map((one) => one.line),
      draftBlocks: [
        ...blocks.map((one) => one.why),
        ...own.filter((one) => one.holds === "draft").map((one) => one.line),
      ],
    },
  );
  return { owed, judged, book };
};

type Sent = {
  readonly accepted: readonly Write[];
  readonly answeredNo: readonly AnsweredNo[];
  readonly failed: readonly Failure[];
  readonly changed: boolean;
  readonly undone: boolean;
};

type ReadNow = { readonly facts: PrFacts; readonly merged: readonly number[] };

// What the agreement holds as it is kept at the write; one that does not read holds everything.
const ownAt = (
  tend: Tend,
  local: Local,
  facts: PrFacts,
  rulings: Rulings,
): readonly Held[] => {
  const judging = judgingOf(
    tend,
    local.kept,
    local.pull,
    local.record,
    facts,
    rulings,
  );
  return "kind" in judging
    ? [{ who: "tend", line: judging.why, holds: "draft" }]
    : agreementHolds(judging);
};

const olderRefusal = (
  tend: Tend,
  local: Local,
  facts: PrFacts,
): Refused | null => {
  if (local.record.carried.length === 0) return null;
  const key = agreementKey(changeOf(local.pull, facts));
  const read = decodeAgreement(key, local.kept(key));
  if (read.kind === "refused") return read;
  const older = olderOf(tend, local.record.carried, read.agreement, facts.head);
  return older.length === 0
    ? null
    : denied(older.map((one) => `${one.by}: ${one.ends}`).join("; "));
};

const stillOwed = (
  tend: Tend,
  local: Local,
  seen: ReadNow,
  write: Write,
): boolean => {
  const read = rulingsOf(tend);
  if (read.kind === "refused") return false;
  const now = planned(
    local.record,
    seen.facts,
    seen.merged,
    read.rulings,
    namesOf(tend),
    ownAt(tend, local, seen.facts, read.rulings),
    historyOf(local.kept, local.pull, seen.facts),
  );
  return (
    now.owed.writes.includes(write) &&
    (write !== "autoMergeOn" || local.riding === "free" || thePerson(tend))
  );
};

type Pressed = { readonly on: boolean; readonly presses: number };

const pressedKey = (ref: PrRef): string => `auto-merge-pressed:${keyOf(ref)}`;

const pressedIn = (local: Local): Pressed => {
  const read = decodeWith(
    struct<Pressed>({ on: flag, presses: whole }),
    local.kept(pressedKey(local.pull)),
  );
  return read.kind === "decoded" ? read.value : { on: false, presses: 0 };
};

type Standing = {
  readonly pressed: Pressed;
  readonly draft: FinishDraft | null;
};

const holdsStand = async (
  tend: Tend,
  ref: PrRef,
  seen: ReadNow,
  write: Write,
): Promise<Standing | null> => {
  const cleared = await atWrite<Standing | null>(tend, ref, (local) => {
    if (!stillOwed(tend, local, seen, write)) return unedited(null);
    const edit =
      write === "draft"
        ? reserveDraft(tend, local, seen.facts, "tend")
        : unedited(null);
    return { ...edit, value: { pressed: pressedIn(local), draft: edit.value } };
  });
  return cleared.kind === "committed" ? cleared.value : null;
};

const PRESSED_OFF =
  "auto-merge off, which the person pressed while Tend's auto-merge on was on its way";

const pressedOffSince = async (
  tend: Tend,
  github: Client,
  ref: PrRef,
  facts: PrFacts,
  before: Pressed,
): Promise<"kept" | "undone" | Failure> => {
  const local = await localNow(tend, ref);
  const now = local.kind === "committed" ? pressedIn(local.value) : before;
  if (now.presses === before.presses || now.on) return "kept";
  const off = await sendWrite(
    tend,
    github,
    facts,
    "autoMergeOff",
    PRESS_METHOD,
  );
  return off.kind === "read"
    ? "undone"
    : {
        what: PRESSED_OFF,
        why: `${wroteRefusal(off.fault, ref, WRITE_WORDS.autoMergeOff).why}: auto-merge is on, so turn it off again`,
      };
};

const written = async (
  tend: Tend,
  github: Client,
  ref: PrRef,
  plan: Planned,
  seen: ReadNow,
): Promise<Sent> => {
  const facts = seen.facts;
  const accepted: Write[] = [];
  const answeredNo: AnsweredNo[] = [];
  const failed: Failure[] = [];
  const state = { noted: plan.book?.noted ?? null };
  const method = plan.book?.requeueMethod ?? PRESS_METHOD;
  const readyFirst = plan.owed.writes.includes("ready");
  for (const write of plan.owed.writes) {
    const skipped =
      write === "autoMergeOn" && readyFirst && !accepted.includes("ready");
    if (skipped && failed.some((one) => one.what === WRITE_WORDS.ready))
      failed.push({
        what: WRITE_WORDS[write],
        why: "not sent: the ready before it did not go through",
      });
    const stood = skipped ? null : await holdsStand(tend, ref, seen, write);
    if (!skipped && stood === null)
      return { accepted, answeredNo, failed, changed: true, undone: false };
    const sent = skipped
      ? null
      : await sendWrite(tend, github, facts, write, method);
    if (sent !== null) await stood?.draft?.(sent);
    if (sent !== null && sent.kind === "fault" && isAnsweredNo(sent.fault))
      answeredNo.push({
        write,
        head: facts.head,
        why: wroteRefusal(sent.fault, ref, WRITE_WORDS[write]).why,
      });
    if (sent !== null && sent.kind === "fault" && !isAnsweredNo(sent.fault))
      failed.push({
        what: WRITE_WORDS[write],
        why: wroteRefusal(sent.fault, ref, WRITE_WORDS[write]).why,
      });
    if (sent !== null && sent.kind === "read") {
      accepted.push(write);
      if (write === "ready") await rememberReady(tend, ref, facts);
      const pressed =
        write === "autoMergeOn" && stood !== null
          ? await pressedOffSince(tend, github, ref, facts, stood.pressed)
          : "kept";
      if (pressed === "undone")
        return { accepted, answeredNo, failed, changed: true, undone: true };
      if (pressed !== "kept") failed.push(pressed);
      const note = movedNote(plan.judged, write, facts.head, namesOf(tend));
      const claim =
        note === null || note.id === state.noted
          ? "taken"
          : await claimNote(tend, ref, note.id, seen, write);
      if (claim === "changed")
        return { accepted, answeredNo, failed, changed: true, undone: false };
      const ours = note !== null && claim === "claimed";
      const trouble =
        note === null || !ours ? null : await posted(tend, github, ref, note);
      if (note !== null && trouble !== null)
        await releaseNote(tend, ref, note.id, state.noted);
      if (note !== null && ours && trouble === null) state.noted = note.id;
      if (trouble !== null)
        failed.push({ what: "the comment saying why", why: trouble });
    }
  }
  return { accepted, answeredNo, failed, changed: false, undone: false };
};

const onRefusedWords = (ref: PrRef, facts: PrFacts, no: AnsweredNo): string =>
  facts.mergeable === "MERGEABLE"
    ? `auto-merge was on before the wait, and GitHub will not turn it back on because ${named(ref)} can merge now: merging it is its tender's or the person's`
    : `auto-merge was on before the wait, and GitHub answered no to turning it back on (${no.why}): Tend leaves it off, and turning it on or merging it is its tender's or the person's`;

const saysOf = (ref: PrRef, facts: PrFacts, no: AnsweredNo): string =>
  no.write === "autoMergeOn"
    ? onRefusedWords(ref, facts, no)
    : answeredWords(no);

type Pass = { readonly answer: KeepAnswer; readonly again: boolean };

const branchOf = async (
  tend: Pick<Tend, "store">,
  ref: PrRef,
  record: PrRecord,
): Promise<string | null> =>
  record.tending?.branch ?? (await readStand(tend, ref))?.branch ?? null;

// A record that does not know its branch yet is told by who tends it.
const isOnBranch = async (
  tend: Tend,
  ref: PrRef,
  record: PrRecord,
  branch: string,
): Promise<boolean> => {
  if (record.tending?.fork === true) return false;
  const known = await branchOf(tend, ref, record);
  return known === null ? forTender(tend, record) : known === branch;
};

/** What a version before agreements still holds the pull requests of a branch for, at whatever head. */
export const olderOnBranch: OlderOn = async (
  tend,
  { owner, repo, branch },
  kept,
) => {
  const keys = (await tend.store.keys()).filter((key) =>
    key.startsWith(RECORD_PREFIX),
  );
  const found = await Promise.all(
    keys.map(async (key): Promise<readonly OnPull[]> => {
      const ref = refOfKey(key);
      if (ref === null || !sameRepository(ref, { ...ref, owner, repo }))
        return [];
      const read = await readRecord(tend, ref);
      if (
        read.kind === "refused" ||
        read.record.carried.length === 0 ||
        !(await isOnBranch(tend, ref, read.record, branch))
      )
        return [];
      return olderOf(tend, read.record.carried, kept, null).map((older) => ({
        on: ref,
        older,
      }));
    }),
  );
  return found.flat();
};

/** Whether a change's own agreement may hold it, told from what is kept, so GitHub is read only then. */
export const mayHoldItself = async (
  tend: Tend,
  ref: PrRef,
  record: PrRecord,
  rulings: Rulings,
): Promise<boolean> => {
  if (everyChangeAsks(rulings, tend.world.clock.now()) || asksNow(tend, ref))
    return true;
  const fork = record.tending?.fork === true;
  const branch = await branchOf(tend, ref, record);
  if (branch === null && !fork) return false;
  const change = { ...ref, fork, headRef: branch ?? "" };
  return (
    (await tend.store.get(agreementKey(change))) !== null ||
    (await tend.store.get(spottedKey(change))) !== null
  );
};

const keepOnce = async (
  tend: Tend,
  ref: PrRef,
  given: Given,
): Promise<Pass> => {
  const answer = (kept: KeepAnswer): Pass => ({ answer: kept, again: false });
  const ready = await judging(tend, ref);
  if (ready.kind === "refused") return answer(ready);
  const record = ready.record;
  if (
    record.blocked === null &&
    !(await mayHoldItself(tend, ref, record, ready.rulings))
  )
    return answer({
      kind: "settled",
      ...NOTHING_SAID,
      judgedFrom: "nothing: nothing blocks it",
    });
  const github = client(tend);
  const seen = await seenOf(tend, github, ref, given);
  if (seen.kind === "refused") return answer(seen);
  const facts = seen.facts;
  if (facts.state !== "open")
    return answer(await notOpenKeep(tend, ref, record, facts, seen.from));
  const names = namesOf(tend);
  const judged = await judgingNow(tend, ref, record, facts, ready.rulings);
  if ("kind" in judged) return answer(judged);
  const lifted = await liftEnded(
    tend,
    ref,
    record,
    record.blocked ?? NOT_BLOCKED,
    facts,
  );
  if (lifted.lifted.length > 0)
    await promiseWaits(tend, ref, lifted.record, true);
  const book = lifted.record.blocked;
  const afters =
    book === null
      ? { merged: [], troubles: [], missing: [] }
      : await mergedSet(github, ref, book, seen.open);
  const plan = planned(
    lifted.record,
    facts,
    afters.merged,
    ready.rulings,
    names,
    agreementHolds(judged),
    await draftHistory(tend, ref, facts),
  );
  const sent = await written(tend, github, ref, plan, {
    facts,
    merged: afters.merged,
  });
  const done: Done = { accepted: sent.accepted, answeredNo: sent.answeredNo };
  const failed: Failure[] = [
    ...lifted.failed,
    ...afters.troubles.map((why) => ({
      what: "a pull request it waits for",
      why,
    })),
    ...sent.failed,
  ];
  if (
    judged.manual &&
    (sent.accepted.includes("autoMergeOff") ||
      sent.accepted.includes("dequeue")) &&
    tend.caller.kind === "tendy"
  ) {
    const notice = await tend.show({
      key: `manual-wait:${keyOf(ref)}`,
      what: `${facts.title}: automatic landing stopped`,
      context: `${facts.url} is manual. Tend stopped automatic landing because ${plan.owed.waits.join("; ")}. After the wait ends, only you can turn auto-merge back on or rejoin the queue in Tend.`,
      at: { kind: "none" },
    });
    if (notice.kind === "refused")
      failed.push({
        what: "the notice that automatic landing stopped",
        why: notice.refusal.why,
      });
  }
  const stored =
    plan.book !== null || sent.accepted.length > 0 || sent.answeredNo.length > 0
      ? await change(tend, ref, (now) => {
          const after = keptAfter(now.blocked, plan, done, afters.merged);
          return {
            record: { ...now, blocked: after.blocked },
            value: after.same,
          };
        })
      : null;
  if (stored !== null && stored.kind === "refused")
    failed.push({
      what: "what the keep judged",
      why: `not kept: ${stored.why}`,
    });
  const answered = sent.answeredNo.map((no) => ({
    write: no.write,
    head: no.head,
    says: saysOf(ref, facts, no),
  }));
  const said = {
    wrote: [
      ...sent.accepted,
      ...(sent.undone ? ["autoMergeOff" as const] : []),
    ].map((write) => WRITE_WORDS[write]),
    answeredNo: answered,
    lifted: lifted.lifted,
    blockedBy: unmetOf(plan.judged).map((block) => byWords(block)),
    judgedFrom: seen.from,
  };
  const kept = await answerOf(
    tend,
    ref,
    record,
    said,
    [...plan.owed.waits, ...afters.missing, ...answered.map((one) => one.says)],
    failed,
  );
  return {
    answer: kept,
    again:
      sent.changed ||
      sent.answeredNo.some(
        (no) => no.write === "autoMergeOff" || no.write === "dequeue",
      ) ||
      (stored !== null && stored.kind === "changed" && !stored.value),
  };
};

const joined = (first: KeepAnswer, then: KeepAnswer): KeepAnswer => {
  if (first.kind === "refused" || then.kind === "refused") return then;
  return {
    ...then,
    wrote: [...first.wrote, ...then.wrote],
    lifted: [...first.lifted, ...then.lifted],
    answeredNo: [...first.answeredNo, ...then.answeredNo],
  };
};

export const keep = async (
  tend: Tend,
  ref: PrRef,
  given: Given,
): Promise<KeepAnswer> => {
  const first = await keepOnce(tend, ref, given);
  if (!first.again) return first.answer;
  const then = await keepOnce(tend, ref, READ_GITHUB);
  return joined(first.answer, then.answer);
};

const failedWords = (
  kept: Extract<KeepAnswer, { readonly kind: "failed" }>,
): string => {
  const wrote =
    kept.wrote.length === 0
      ? "nothing was written"
      : `${kept.wrote.join(", ")} went through`;
  return `${kept.failed.map((one) => `${one.what}: ${one.why}`).join("; ")}; ${wrote}; ${kept.again}`;
};

const unreachable = (why: string): Refused => ({
  kind: "refused",
  missingPull: false,
  refusing: "unreachable",
  why,
});

const saidOf = (
  kept: Exclude<KeepAnswer, Refused>,
): { readonly [field: string]: Json } => {
  const base = {
    kept: kept.kind,
    wrote: kept.wrote,
    answeredNo: kept.answeredNo,
    lifted: kept.lifted,
    blockedBy: kept.blockedBy,
    judgedFrom: kept.judgedFrom,
  };
  return kept.kind === "settled"
    ? { ...base, waits: [] }
    : { ...base, waits: kept.waits };
};

export const keepAnswer = (ref: PrRef, kept: KeepAnswer): Wrote => {
  if (kept.kind === "refused") return kept;
  if (kept.kind === "failed")
    return unreachable(`not kept whole: ${failedWords(kept)}`);
  return wrote(saidOf(kept));
};

export const keepBlocks = async (
  tend: Tend,
  ref: PrRef,
  given: Given,
): Promise<Wrote> => keepAnswer(ref, await keep(tend, ref, given));

const blocksAnswer = async (
  tend: Tend,
  ref: PrRef,
  kept: KeepAnswer,
  more: readonly Failure[],
): Promise<Wrote> => {
  const now = await readRecord(tend, ref);
  if (now.kind === "refused") return now;
  const book = now.record.blocked;
  const blocks = blocksView(openAt(book, lastJudged(book)), namesOf(tend));
  const notes = more.map((one) => `${one.what}: ${one.why}`);
  if (kept.kind === "refused")
    return unreachable(
      `the blocks are written, but nothing was judged: ${[kept.why, ...notes].join("; ")}; ${await againOf(tend, ref, now.record)}`,
    );
  if (kept.kind === "failed")
    return unreachable(
      `the blocks are written, but not kept whole: ${[failedWords(kept), ...notes].join("; ")}`,
    );
  if (notes.length > 0)
    return unreachable(
      `the blocks are written and kept, but ${notes.join("; ")}`,
    );
  return wrote({ blocks, ...saidOf(kept) });
};

export type Moved =
  | { readonly kind: "moved"; readonly answer: Wrote; readonly kept: boolean }
  | Refused;

export type BlockEdit =
  | { readonly kind: "add"; readonly block: Block }
  | { readonly kind: "remove"; readonly block: Block };

export const settingOf = (
  tend: Tend,
  by: string,
  record: PrRecord | null,
): Setting => ({
  by,
  person: thePerson(tend),
  tender: record !== null && looksAfter(tend, record),
  at: tend.world.clock.now(),
  names: namesOf(tend),
});

const drawnOnlyWords = (
  pull: PrRef,
  on: number,
  by: string,
  names: Names,
): string =>
  `${named(pull)} waits for #${on} only because ${names(by)} drew it on the merge train: take the arrow off with pr.trainUnedge`;

const blocksWritten = (
  pull: PrRef,
  record: PrRecord,
  next: Blocked,
  stillWaits: string | null,
): Edited<string | null> => ({
  ...unedited(stillWaits),
  records: [{ pull, before: record, after: { ...record, blocked: next } }],
});

export const stillWaitsWords = (
  pull: PrRef,
  set: SetBlock,
  names: Names,
): string =>
  `${named(pull)} still waits for ${byWords(set.block)}: ${set.reasons.map((one) => reasonWords(one, names)).join(", ")}`;

const removed = (
  pull: PrRef,
  record: PrRecord,
  target: Block,
  setting: Setting,
): Edited<string | null> | Refused => {
  const book = record.blocked ?? NOT_BLOCKED;
  const kept = book.blocks.find((set) => sameBlock(set.block, target));
  const drawer = kept?.reasons.find(isTrain);
  if (
    target.kind === "pr" &&
    !setting.person &&
    kept !== undefined &&
    drawnOnly(kept) &&
    drawer !== undefined
  )
    return denied(drawnOnlyWords(pull, target.pr, drawer.by, setting.names));
  const result = lifted(book, target, setting);
  if (result.kind === "refused") return denied(result.why);
  const left = result.blocked.blocks.find((set) =>
    sameBlock(set.block, target),
  );
  return blocksWritten(
    pull,
    record,
    result.blocked,
    left === undefined ? null : stillWaitsWords(pull, left, setting.names),
  );
};

export const blocksEdited = (
  repo: Repo,
  pull: PrRef,
  edit: BlockEdit,
  setting: Setting,
  far: Far,
): Edited<string | null> | Refused => {
  const read = recordOf(repo, pull);
  if (read.kind === "refused") return read;
  const record = read.record;
  const target = edit.block;
  if (edit.kind === "remove") return removed(pull, record, target, setting);
  if (target.kind === "pr") {
    const loop = loopRefusal(
      repo,
      { waits: pull, on: { ...pull, number: target.pr } },
      far,
    );
    if (loop !== null) return invalid(loop);
  }
  return blocksWritten(
    pull,
    record,
    withReason(record.blocked ?? NOT_BLOCKED, target, {
      kind: "hand",
      by: setting.by,
      at: setting.at,
    }),
    null,
  );
};

export const settleMoved = async (
  tend: Tend,
  moved: Rewritten,
  by: string,
  at: number,
): Promise<Wrote> => {
  const names = namesOf(tend);
  const kept = await keep(tend, moved.pull, READ_GITHUB);
  const now = await readRecord(tend, moved.pull);
  if (now.kind === "refused") return now;
  const note = changedNote(
    by,
    at,
    (moved.before.blocked ?? NOT_BLOCKED).blocks,
    now.record.blocked ?? NOT_BLOCKED,
    names,
  );
  const trouble =
    note === null ? null : await posted(tend, client(tend), moved.pull, note);
  return blocksAnswer(
    tend,
    moved.pull,
    kept,
    trouble === null
      ? []
      : [{ what: "the comment saying what changed", why: trouble }],
  );
};

export const moveBlocks = async (
  tend: Tend,
  ref: PrRef,
  edit: BlockEdit,
): Promise<Moved> => {
  const by = actingHand(tend);
  if (by === null) return denied(UNDRAWN_WORDS);
  const kept = await readRecord(tend, ref);
  if (kept.kind === "refused") return kept;
  const setting = settingOf(tend, by, kept.record);
  const committed =
    edit.kind === "add" && edit.block.kind === "pr"
      ? await keptChecked(
          tend,
          { waits: ref, on: { ...ref, number: edit.block.pr } },
          (repo, far) => blocksEdited(repo, ref, edit, setting, far),
        )
      : await commitWaits(tend, ref, (repo) =>
          blocksEdited(repo, ref, edit, setting, NO_FAR),
        );
  if (committed.kind === "refused") return committed;
  const settled = await settleMoved(tend, committed.moved[0]!, by, setting.at);
  const answer =
    settled.kind === "done" && committed.value !== null
      ? wrote({ ...settled.done, stillWaits: committed.value })
      : settled;
  return {
    kind: "moved",
    answer: stillChecking(answer, committed),
    kept: answer.kind === "done",
  };
};

// A ticket its branch names is the one it closes by merging, as a branch is cut from its ticket: waiting for it would never end.
export const namesTicket = (branch: string, ticket: string): boolean =>
  new RegExp(`(^|[^a-z0-9])${ticket.toLowerCase()}($|[^0-9])`).test(
    branch.toLowerCase(),
  );

export const ownTicketWords = (ref: PrRef, ticket: string): string =>
  `${ticket} is the ticket ${named(ref)} itself closes, named in its branch, so waiting for it would never end: wait for the work that must land first, or ask the person`;

const ticketRefusal = async (
  tend: Tend,
  ref: PrRef,
  block: Block,
): Promise<Refused | null> => {
  if (block.kind !== "ticket") return null;
  const kept = await readRecord(tend, ref);
  const branch = kept.kind === "kept" ? kept.record.tending?.branch : null;
  if (
    branch !== null &&
    branch !== undefined &&
    namesTicket(branch, block.ticket)
  )
    return invalid(ownTicketWords(ref, block.ticket));
  const read = await closedOf(tend, [block.ticket]);
  if (read.kind === "refused")
    return unreachable(
      `Tend cannot tell whether ${block.ticket} is open, so nothing waits for it: ${read.why}`,
    );
  const closed = read.closed.find((one) => one.ticket === block.ticket);
  if (closed === undefined) return null;
  return invalid(
    closed.closing.kind === "gone"
      ? `${block.ticket} is not a ticket Linear knows, so nothing waits for it`
      : `${block.ticket} is closed already (${howOf(closed.closing)}), so nothing waits for it`,
  );
};

const pullRefusal = async (
  tend: Tend,
  ref: PrRef,
  block: Block,
): Promise<Refused | null> => {
  if (block.kind !== "pr") return null;
  const stands = await standsOf(client(tend), ref, block.pr);
  if (stands.kind === "missing")
    return invalid(
      `#${block.pr} is not a pull request in ${ref.owner}/${ref.repo}, so nothing waits for it`,
    );
  return stands.kind === "trouble"
    ? unreachable(
        `Tend cannot tell whether #${block.pr} is a pull request in ${ref.owner}/${ref.repo}, so nothing waits for it: ${stands.why}`,
      )
    : null;
};

export const notAskedWords = (ref: PrRef, login: string): string =>
  `${login} is not asked to review ${named(ref)} now, so nothing waits for their review: ask them first with pr.requestReview`;

export const ownReviewWords = (login: string): string =>
  `Tend itself reviews as ${login}, so it cannot tell the person's own review from its own: say with pr.agree what needs them, and Tend asks them itself`;

const reviewRefusal = async (
  tend: Tend,
  ref: PrRef,
  block: Block,
): Promise<Refused | null> => {
  if (block.kind !== "review") return null;
  const found = await fresh(tend, ref, "review");
  if (found.kind !== "found") return found;
  const { tend: own, requestedReviewers } = found.facts;
  if (own !== null && sameLogin(own, block.login))
    return invalid(ownReviewWords(block.login));
  return requestedReviewers.some((one) => sameReviewer(one, block.login))
    ? null
    : invalid(notAskedWords(ref, block.login));
};

const UNTIL_AT_MOST_MS = 7 * 24 * 60 * 60_000;

export const UNTIL_WORDS =
  "a wait ends at a time still to come, at most 7 days from now";

const untilRefusal = (tend: Tend, block: Block): Refused | null => {
  if (block.kind !== "until") return null;
  const left = block.at - tend.world.clock.now();
  return left > 0 && left <= UNTIL_AT_MOST_MS ? null : invalid(UNTIL_WORDS);
};

const blockRefusal = async (
  tend: Tend,
  ref: PrRef,
  block: Block,
): Promise<Refused | null> =>
  untilRefusal(tend, block) ??
  (await ticketRefusal(tend, ref, block)) ??
  (await pullRefusal(tend, ref, block)) ??
  (await reviewRefusal(tend, ref, block));

// A wait on work that must land first, or on a person's review: a block of a kind that ends by itself, so its end wakes whoever waits.
export const notTendedWords = (ref: PrRef): string =>
  `only the Tendy that tends ${named(ref)}, or the one at the head of its garden, says what it waits for`;

export const waitFor = async (
  tend: Tend,
  ref: PrRef,
  on: string,
): Promise<Wrote> => {
  const read = parseBlock(on, ref.number);
  if (read.kind === "refused") return invalid(read.why);
  if (tend.caller.kind === "tendy") {
    const kept = await readRecord(tend, ref);
    if (kept.kind === "refused") return kept;
    if (!looksAfter(tend, kept.record)) return denied(notTendedWords(ref));
  }
  const refused = await blockRefusal(tend, ref, read.block);
  if (refused !== null) return refused;
  if (read.block.kind === "ticket") {
    const kept = await readRecord(tend, ref);
    if (kept.kind === "refused") return kept;
    if ((kept.record.tending?.branch ?? null) === null) {
      const found = await fresh(tend, ref, "all");
      if (found.kind !== "found") return found;
      if (namesTicket(found.facts.headRef, read.block.ticket))
        return invalid(ownTicketWords(ref, read.block.ticket));
    }
  }
  const moved = await moveBlocks(tend, ref, { kind: "add", block: read.block });
  return upstreamAfter(
    tend,
    ref,
    moved.kind === "moved" ? moved.answer : moved,
  );
};

const upstreamAfter = async (
  tend: Tend,
  ref: PrRef,
  wrote: Wrote,
): Promise<Wrote> => {
  if (wrote.kind === "refused") return wrote;
  const kept = await readRecord(tend, ref);
  if (kept.kind === "kept") await promiseWaits(tend, ref, kept.record, true);
  return wrote;
};

const notBlockedWords = (
  tend: Tend,
  ref: PrRef,
  written: string,
  { blocked: book, carried }: PrRecord,
): string => {
  const now = [
    ...(book ?? NOT_BLOCKED).blocks.map((set) => byWords(set.block)),
    ...carried.map((one) => carriedBy(tend, one)),
  ];
  return now.length === 0
    ? `nothing blocks #${ref.number}`
    : `#${ref.number} does not wait for ${written.trim()}; it waits for ${now.join(", ")}`;
};

const namedBlock = (
  ref: PrRef,
  book: Blocked | null,
  written: string,
): Block | null => {
  const blocks = (book ?? NOT_BLOCKED).blocks;
  const shown = blocks.find((set) => byWords(set.block) === written.trim());
  if (shown !== undefined) return shown.block;
  const read = parseBlock(written, ref.number);
  return read.kind === "block" &&
    blocks.some((set) => sameBlock(set.block, read.block))
    ? read.block
    : null;
};

const liftOlder = async (
  tend: Tend,
  ref: PrRef,
  older: Carried,
): Promise<Wrote> => {
  if (!mayLift(tend, older)) return denied(notYoursWords(tend, older));
  const lifted = await change(tend, ref, (now) => ({
    record: {
      ...now,
      carried: now.carried.filter((one) => !sameCarried(one, older)),
    },
    value: null,
  }));
  return lifted.kind === "refused"
    ? lifted
    : blocksAnswer(tend, ref, await keep(tend, ref, READ_GITHUB), []);
};

export const unblock = async (
  tend: Tend,
  ref: PrRef,
  written: string,
): Promise<Wrote> => {
  const kept = await readRecord(tend, ref);
  if (kept.kind === "refused") return kept;
  const older = carriedNamed(tend, kept.record.carried, written);
  if (older !== null) return liftOlder(tend, ref, older);
  const target = namedBlock(ref, kept.record.blocked, written);
  if (target === null)
    return invalid(notBlockedWords(tend, ref, written, kept.record));
  const moved = await moveBlocks(tend, ref, { kind: "remove", block: target });
  return upstreamAfter(
    tend,
    ref,
    moved.kind === "moved" ? moved.answer : moved,
  );
};

const blocksRefusal = (
  ref: PrRef,
  what: string,
  whys: readonly string[],
): string | null =>
  whys.length === 0
    ? null
    : `#${ref.number} does not ${what}: ${whys.join("; ")}`;

const forgotten = (now: PrRecord): PrRecord => ({
  ...now,
  carried: [],
  blocked: null,
  nudged: null,
  nudgeRefused: null,
  verdicts: [],
});

const enqueuedShape = shape({
  enqueuePullRequest: shape({ mergeQueueEntry: absentOr(queueEntry, null) }),
});

export const githubSaidNo = (answer: Answer): string | null =>
  answer.kind === "refused" &&
  answer.refusal.kind.kind === "denied" &&
  answer.refusal.why.startsWith(GITHUB_SAID_NO)
    ? answer.refusal.why.slice(GITHUB_SAID_NO.length)
    : null;

type FinishPress = (sent: Read<Json> | null) => Promise<void>;

const personalPress = (tend: Tend, ref: PrRef) => {
  const key = manualKey(ref);
  const token = thePerson(tend) ? tend.world.ids.mint() : null;
  const start = (kept: Json | null): Json | null =>
    token !== null && (kept === null || Array.isArray(kept))
      ? [...(kept ?? []), token]
      : kept;
  const finish: FinishPress = async (sent) => {
    if (token === null) return;
    const refused = sent?.kind === "fault" && isAnsweredNo(sent.fault);
    await tend.store.update(key, (now) => {
      if (now === null || (Array.isArray(now) && !now.includes(token)))
        return now;
      if (!refused) return "person";
      if (!Array.isArray(now)) return now;
      const remaining = now.filter((one) => one !== token);
      return remaining.length === 0 ? null : remaining;
    });
    if (!refused && (await tend.store.get(key)) !== null)
      await closeCards(tend, ref, YOU_TOOK_IT);
  };
  return { key, start, finish };
};

const atPress = async (
  tend: Tend,
  ref: PrRef,
  decide: (local: Local) => Edited<null> | Refused,
) => {
  const { key, start, finish } = personalPress(tend, ref);
  const cleared = await atWrite(tend, ref, (local) => {
    const edit = decide(local);
    if (edit.kind === "refused") return edit;
    const others = new Map(edit.others);
    const kept = local.kept(key);
    const next = start(kept);
    if (next !== kept) others.set(key, next);
    return { ...edit, others, value: local.record };
  });
  return cleared.kind === "refused" ? cleared : { ...cleared, finish };
};

const enqueued = async (
  tend: Tend,
  github: Client,
  ref: PrRef,
  facts: PrFacts,
  finish: FinishPress | null,
): Promise<Wrote> => {
  const sent = await sentOnce(tend, github, (within) =>
    within.graphql(ENQUEUE, { id: facts.id, head: facts.head }),
  );
  await finish?.(sent);
  if (sent.kind === "fault")
    return answeredRefusal(sent.fault, ref, "adding it to the merge queue");
  const read = decodeWith(enqueuedShape, sent.value);
  return wrote({
    queued: ref.number,
    head: facts.head,
    position:
      read.kind === "decoded"
        ? (read.value.enqueuePullRequest.mergeQueueEntry?.position ?? null)
        : null,
  });
};

const AT_THE_HEAD: Readonly<Record<"merge" | "dismiss", string>> = {
  merge: "merge the head you mean; nothing was merged",
  dismiss: "dismiss at the head you mean; nothing was dismissed",
};

export const headMovedWords = (
  number: number,
  asked: string,
  shown: string,
  verb: "merge" | "dismiss",
): string =>
  `#${number} is at ${short(shown)} now, not ${short(asked)} as asked: read it again with pr.view, and ${AT_THE_HEAD[verb]}`;

const merged = async (
  tend: Tend,
  ref: PrRef,
  record: PrRecord,
  facts: PrFacts,
  how: MergeHow,
  saidNo: (no: Refused) => Promise<Wrote>,
  finish: FinishPress | null,
): Promise<Wrote> => {
  const sent = await sentOnce(tend, client(tend), (within) =>
    within.rest("PUT", `${pullPath(ref)}/merge`, {
      merge_method: how,
      sha: facts.head,
    }),
  );
  await finish?.(sent);
  if (sent.kind === "fault")
    return saidNo(answeredRefusal(sent.fault, ref, "the merge"));
  const forgot = await change(tend, ref, (now) => ({
    record: forgotten(now),
    value: now.tending,
  }));
  await changeEnded(
    tend,
    ref,
    forgot.kind === "refused" ? record.tending : forgot.value,
    { ...facts, state: "merged" },
  );
  return wrote({
    merged: ref.number,
    head: facts.head,
    how,
    ...(forgot.kind === "refused"
      ? {
          troubles: [
            `merged, but what blocked it was not forgotten: ${forgot.why}`,
          ],
        }
      : {}),
  });
};

const checksRunAgain = async (
  tend: Tend,
  ref: PrRef,
  head: string,
  no: Refused,
): Promise<Wrote> => {
  if (no.refusing !== "denied") return no;
  const again = await fresh(tend, ref, "all");
  return again.kind === "found" &&
    again.facts.head === head &&
    again.facts.ci === "running"
    ? unmoved(
        "changed",
        `${named(ref)}'s checks run again at ${short(head)}, and GitHub merges it only once they pass; nothing was merged`,
      )
    : watchNo(tend, no);
};

const watchMerge = async (
  tend: Tend,
  ref: PrRef,
  how: MergeWay,
  head: string,
): Promise<Wrote> => {
  const github = client(tend);
  const found = await fresh(tend, ref, "all", github);
  if (found.kind !== "found") return found;
  const facts = found.facts;
  const cleared = await atWrite<{
    readonly record: PrRecord;
    readonly stop: Wrote | null;
  }>(tend, ref, (local) =>
    unedited({
      record: local.record,
      stop: replanned(
        tend,
        local,
        ref,
        facts,
        (now) => now.kind === "land" && now.head === head && now.how === how,
        `land it at ${short(head)} by ${how}`,
        "merged",
      ),
    }),
  );
  if (cleared.kind === "refused") return cleared;
  if (cleared.value.stop !== null) return cleared.value.stop;
  const saidNo = (no: Refused): Promise<Wrote> =>
    checksRunAgain(tend, ref, facts.head, no);
  if (how === "queue") {
    const queued = await enqueued(tend, github, ref, facts, null);
    return queued.kind === "refused" ? saidNo(queued) : queued;
  }
  return merged(tend, ref, cleared.value.record, facts, how, saidNo, null);
};

const noQueueWords = (number: number): string =>
  `#${number}'s base branch takes no merge queue: merge it by squash, merge or rebase; nothing was merged`;

export const merge = async (
  tend: Tend,
  ref: PrRef,
  how: MergeWay,
  head: string,
): Promise<Wrote> => {
  if (byWatch(tend)) return watchMerge(tend, ref, how, head);
  if (!thePerson(tend) && !byBuildAndLand(tend)) return denied(ONLY_LANDING);
  const who = await actRefusal(tend, ref, "merges");
  if (who !== null) return who;
  const ruled = rulingsOf(tend);
  if (ruled.kind === "refused") return invalid(ruled.refusal.why);
  const person = thePerson(tend);
  const github = client(tend);
  const found = await fresh(tend, ref, "all", github);
  if (found.kind !== "found") return found;
  const facts = found.facts;
  if (facts.head !== head)
    return invalid(headMovedWords(ref.number, head, facts.head, "merge"));
  const unread = person
    ? null
    : await spot(tend, ref, changeOf(ref, facts), facts, ruled.rulings);
  if (unread !== null)
    return unreachable(
      `#${ref.number} does not land yet: ${unreadWords(unread)}`,
    );
  const cleared = await atPress(tend, ref, (local) => {
    const now = rulingsOf(tend);
    if (now.kind === "refused") return invalid(now.refusal.why);
    const gated = blocksRefusal(
      ref,
      "land yet",
      landBlocks(facts, now.rulings, person, tend.world.clock.now()).map(
        (one) => one.why,
      ),
    );
    const held = blockedRefusal(ref.number, local.record.blocked, facts.head);
    const own = person ? [] : ownAt(tend, local, facts, now.rulings);
    const waits = blocksRefusal(
      ref,
      "land yet",
      own.map((one) => one.line),
    );
    return (
      actorRefusal(tend, ref, local.record.tending, "merges") ??
      (person ? olderRefusal(tend, local, facts) : null) ??
      (waits === null ? null : denied(waits)) ??
      (gated === null ? null : denied(gated)) ??
      (held === null ? null : denied(held)) ??
      (person || local.riding === "free"
        ? null
        : denied(
            `${ridingWords(ref.number, local.riding)}: ask the person; nothing was merged`,
          )) ??
      (facts.queuePosition === null && !facts.mergeQueue && how === "queue"
        ? invalid(noQueueWords(ref.number))
        : unedited(null))
    );
  });
  if (cleared.kind === "refused") return cleared;
  if (facts.queuePosition !== null) {
    await cleared.finish(null);
    return wrote({
      queued: ref.number,
      head: facts.head,
      position: facts.queuePosition,
    });
  }
  if (facts.mergeQueue || how === "queue")
    return enqueued(tend, github, ref, facts, cleared.finish);
  return merged(
    tend,
    ref,
    cleared.value,
    facts,
    how,
    async (no) => no,
    cleared.finish,
  );
};

export const ONLY_THE_OPENING =
  "pr.close's comment is only Tendy's opening, which Tend writes itself: give the words after it, or no comment; nothing was closed";

const lastJudged = (book: Blocked | null): string =>
  book === null ? "" : (book.judgedAt ?? "");

export const close = async (
  tend: Tend,
  ref: PrRef,
  comment: string | null,
): Promise<Wrote> => {
  if (comment !== null && !blank(comment) && blank(ownWords(comment)))
    return invalid(ONLY_THE_OPENING);
  const kept = await atWrite(tend, ref, (local) => {
    const held = blockedRefusal(
      ref.number,
      local.record.blocked,
      lastJudged(local.record.blocked),
    );
    return (
      actorRefusal(tend, ref, local.record.tending, "closes") ??
      (held === null ? null : denied(held)) ??
      unedited(local)
    );
  });
  if (kept.kind === "refused") return kept;
  const github = client(tend);
  const closed = await sentOnce(tend, github, (within) =>
    within.rest("PATCH", pullPath(ref), { state: "closed" }),
  );
  if (closed.kind === "fault")
    return wroteRefusal(closed.fault, ref, "closing it");
  const closer = callerOf(tend);
  const forgot = await change(tend, ref, (now) => ({
    record: {
      ...forgotten(now),
      // A close is not the end of a change: reopened, it is held for whatever an earlier version held it for.
      carried: now.carried,
      claim: null,
      tending:
        closer !== null && now.tending?.tendy === closer ? null : now.tending,
    },
    value: null,
  }));
  await finishWord(tend, ref, kept.value.record.tending, "closed");
  const troubles: { readonly [field: string]: Json } =
    forgot.kind === "refused"
      ? {
          troubles: [
            `closed, but what blocked it was not forgotten: ${forgot.why}`,
          ],
        }
      : {};
  const url = urlOf(closed.value);
  if (comment === null || blank(comment))
    return wrote({ closed: true, url, comment: null, ...troubles });
  const said = await sentOnce(tend, github, (within) =>
    within.rest("POST", commentsPath(ref), {
      body: clipped(commented(comment), BODY_LIMIT),
    }),
  );
  if (said.kind === "fault")
    return wrote({
      closed: true,
      url,
      comment: null,
      why: `it is closed, but its comment was not posted: ${wroteRefusal(said.fault, ref, "the comment").why}`,
      ...troubles,
    });
  return wrote({ closed: true, url, comment: urlOf(said.value), ...troubles });
};

export const ONLY_LANDING =
  "Only the person or Tend’s own look marks a pull request ready or merges it. A Tendy shows the agreed proof with pr.proved.";

export const ready = async (tend: Tend, ref: PrRef): Promise<Wrote> => {
  if (!thePerson(tend) && !byBuildAndLand(tend)) return denied(ONLY_LANDING);
  const ruled = rulingsOf(tend);
  if (ruled.kind === "refused") return invalid(ruled.refusal.why);
  const github = client(tend);
  const found = await fresh(tend, ref, "all", github);
  if (found.kind !== "found") return found;
  const facts = found.facts;
  const closed = notOpen(ref, facts.state, "it is not marked ready");
  if (closed !== null) return closed;
  const cleared = await atPress(tend, ref, (local) => {
    if (!facts.draft) return unedited(null);
    const now = rulingsOf(tend);
    if (now.kind === "refused") return invalid(now.refusal.why);
    const older = thePerson(tend) ? olderRefusal(tend, local, facts) : null;
    if (older !== null) return older;
    const own = thePerson(tend) ? [] : ownAt(tend, local, facts, now.rulings);
    const gated = blocksRefusal(ref, "leave draft, so it stays one", [
      ...draftBlocks(facts, now.rulings, thePerson(tend)).map((one) => one.why),
      ...own.filter((one) => one.holds === "draft").map((one) => one.line),
    ]);
    const book = local.record.blocked;
    const open = openAt(book, facts.head);
    const itself = mergesByItself({
      autoMerge: facts.autoMerge,
      queued: facts.queuePosition !== null,
    });
    const held = keepsDraft(open.map((set) => set.block))
      ? blockedRefusal(ref.number, book, facts.head)
      : itself !== null
        ? mergesTooSoon(
            ref.number,
            itself,
            open.length > 0,
            !thePerson(tend) && changesStand(facts, now.rulings),
          )
        : null;
    const refusal = gated ?? held;
    return refusal === null ? unedited(null) : denied(refusal);
  });
  if (cleared.kind === "refused") return cleared;
  if (!facts.draft) {
    await cleared.finish(null);
    return wrote({
      ready: ref.number,
      sent: false,
      why: `#${ref.number} is not a draft; nothing was sent`,
    });
  }
  const sent = await sendWrite(tend, github, facts, "ready", PRESS_METHOD);
  await cleared.finish(sent);
  if (sent.kind === "fault")
    return wroteRefusal(sent.fault, ref, "marking it ready");
  if (!thePerson(tend)) await rememberReady(tend, ref, facts);
  return wrote({ ready: ref.number, sent: true });
};

const mergesTooSoon = (
  number: number,
  itself: string,
  awaitsReview: boolean,
  awaitsAnswer: boolean,
): string | null => {
  const stays = `#${number} stays a draft: ${itself}, so GitHub could merge it`;
  if (awaitsReview)
    return `${stays} before the review it waits for: it is marked ready once that is over or the review is in`;
  return awaitsAnswer
    ? `${stays} over the change request that stands: answer that first, or the person marks it ready`
    : null;
};

type Drafting =
  | {
      readonly kind: "drafted";
      readonly sent: boolean;
      readonly dequeued: boolean;
    }
  | Refused;

// Out of the merge queue, where it stands in one. null where GitHub has done it or there was nothing to do.
const outOfQueue = async (
  tend: Tend,
  github: Client,
  ref: PrRef,
  facts: PrFacts,
  finish: FinishPress,
): Promise<Refused | null> => {
  if (facts.queuePosition === null) return null;
  const out = await sendWrite(tend, github, facts, "dequeue", PRESS_METHOD);
  await finish(out);
  return out.kind === "fault"
    ? wroteRefusal(out.fault, ref, "taking it out of the merge queue")
    : null;
};

const drafting = async (tend: Tend, ref: PrRef): Promise<Drafting> => {
  const github = client(tend);
  const found = await fresh(tend, ref, "all", github);
  if (found.kind !== "found") return found;
  const { facts } = found;
  const person = thePerson(tend);
  const press = personalPress(tend, ref);
  if (person) {
    const kept = await tend.store.update(press.key, press.start);
    if (kept.kind === "closed")
      return unreachable(
        `The call ended before pr could keep ${named(ref)}; nothing was sent`,
      );
  } else if (facts.queuePosition !== null || facts.draft) {
    const checked = await localNow(tend, ref);
    if (checked.kind === "refused") return checked;
  }
  const stuck = await outOfQueue(tend, github, ref, facts, press.finish);
  if (stuck !== null) return stuck;
  const reserved =
    !person && !facts.draft
      ? await atWrite(tend, ref, (local) =>
          reserveDraft(tend, local, facts, "tendy"),
        )
      : null;
  if (reserved?.kind === "refused") return reserved;
  const sent = facts.draft
    ? null
    : await sendWrite(tend, github, facts, "draft", PRESS_METHOD);
  if (sent !== null && reserved !== null) await reserved.value(sent);
  if (facts.queuePosition === null) await press.finish(sent);
  if (sent !== null && sent.kind === "fault")
    return wroteRefusal(sent.fault, ref, "the move to draft");
  if (person) await markPersonalDraft(tend, ref, facts);
  return {
    kind: "drafted",
    sent: sent !== null,
    dequeued: facts.queuePosition !== null,
  };
};

export const draft = async (tend: Tend, ref: PrRef): Promise<Wrote> => {
  if (actingHand(tend) === null) return denied(UNDRAWN_WORDS);
  const made = await drafting(tend, ref);
  return made.kind === "refused"
    ? made
    : wrote({ draft: ref.number, sent: made.sent, dequeued: made.dequeued });
};

export const autoMerge = async (
  tend: Tend,
  ref: PrRef,
  on: boolean,
): Promise<Wrote> => {
  if (!thePerson(tend))
    return denied(
      `only the person turns #${ref.number}'s auto-merge on or off`,
    );
  const github = client(tend);
  const found = await fresh(tend, ref, "all", github);
  if (found.kind !== "found") return found;
  const facts = found.facts;
  if (on && facts.draft)
    return denied(`#${ref.number} is a draft: mark it ready first`);
  const cleared = await atPress(tend, ref, (local) => {
    const book = local.record.blocked;
    const older = on ? olderRefusal(tend, local, facts) : null;
    if (older !== null) return older;
    const held = on ? blockedRefusal(ref.number, book, facts.head) : null;
    if (held !== null) return denied(held);
    const pressed = new Map<string, Json | null>([
      [pressedKey(ref), { on, presses: pressedIn(local).presses + 1 }],
    ]);
    const records =
      on || book === null
        ? []
        : [
            {
              pull: ref,
              before: local.record,
              after: { ...local.record, blocked: { ...book, requeue: false } },
            },
          ];
    return { ...unedited(null), records, others: pressed };
  });
  if (cleared.kind === "refused") return cleared;
  const stuck = on
    ? null
    : await outOfQueue(tend, github, ref, facts, cleared.finish);
  if (stuck !== null) return stuck;
  const write: Write = on ? "autoMergeOn" : "autoMergeOff";
  const sent =
    facts.autoMerge === on
      ? null
      : await sendWrite(tend, github, facts, write, PRESS_METHOD);
  if (on || facts.queuePosition === null) await cleared.finish(sent);
  if (sent !== null && sent.kind === "fault")
    return wroteRefusal(sent.fault, ref, WRITE_WORDS[write]);
  const changed = on
    ? await change(tend, ref, (now) => ({
        record: {
          ...now,
          blocked:
            now.blocked === null ? null : { ...now.blocked, requeue: false },
        },
        value: null,
      }))
    : null;
  if (changed !== null && changed.kind === "refused") return changed;
  return wrote({
    autoMerge: on,
    sent: sent !== null,
    dequeued: !on && facts.queuePosition !== null,
  });
};

export const BOT_NUDGE = "pr.botNudge";

export const BOT_NUDGE_SETTING: SettingDeclaration = {
  shownOn: "agent",
  job: "pullRequests",
  id: BOT_NUDGE,
  label: "The comment that asks the review bot to resolve its threads",
  default: "",
  control: { kind: "text", trims: true },
  refuses: refusesNothing,
  critical: {
    why: "it is posted on pull requests in your name",
    runs: "never",
  },
};

export const askedSince = (facts: PrFacts, nudge: string): boolean =>
  facts.comments.some(
    (comment) =>
      comment.body.trim() === nudge && madeSinceHead(facts, comment.at),
  );

export const headMoved = (ref: PrRef, head: string, now: string): string =>
  `#${ref.number} is at ${short(now)} now, not ${short(head)} as asked; nothing was posted`;
