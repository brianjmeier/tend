import type { MergeMethod } from "../github/facts";
import type { DraftBy } from "./drafts";
import { blockedWords, keepsDraft, unmetOf, type Judged } from "./blocks";
import {
  NOT_BLOCKED,
  type AnsweredNo,
  type Block,
  type Blocked,
  type Write,
} from "./record";

export type { Write } from "./record";

export const WRITE_WORDS: { readonly [W in Write]: string } = {
  dequeue: "out of the merge queue",
  draft: "draft",
  ready: "ready",
  autoMergeOff: "auto-merge off",
  autoMergeOn: "auto-merge on",
};

export type Shown = {
  readonly head: string;
  readonly draft: boolean;
  readonly draftBy: DraftBy;
  readonly queued: boolean;
  readonly autoMerge: boolean;
  readonly autoMergeMethod: MergeMethod | null;
};

const QUEUE_IGNORES_METHOD: MergeMethod = "SQUASH";

export type Stops = {
  readonly manual: boolean;
  readonly rerunning: boolean;
  readonly returned: boolean;
  readonly stacked: boolean;
  readonly changes: boolean;
  /** What a change that may leave draft still waits for: its proof, our Reviewer, the person's yes or a check that waits for approvals. Nothing may merge by itself meanwhile. */
  readonly own: readonly string[];
  readonly draftBlocks: readonly string[];
};

export type Done = {
  readonly accepted: readonly Write[];
  readonly answeredNo: readonly AnsweredNo[];
};

export const NOTHING_DONE: Done = { accepted: [], answeredNo: [] };

export type Owed = {
  readonly writes: readonly Write[];
  readonly waits: readonly string[];
  readonly next: (now: Blocked, done: Done) => Blocked | null;
};

export const UNKEPT_METHOD =
  "auto-merge was on before Tend turned it off, but which way it merged was not kept, so Tend leaves it off rather than pick one: turn it on again on GitHub";

export const STACKED_WORDS =
  "stacked: auto-merge stays off until its base is the default branch";

export const mergesByItself = ({
  autoMerge,
  queued,
}: Pick<Shown, "autoMerge" | "queued">): string | null => {
  if (autoMerge && queued)
    return "its auto-merge is still on and it is still in the merge queue";
  if (autoMerge) return "its auto-merge is still on";
  return queued ? "it is still in the merge queue" : null;
};

export const changesMergeWords = (why: string): string =>
  `ready: ${why}, so GitHub could merge it over the change request that stands`;

export const CHANGES_WORDS =
  "auto-merge stays off while a change request stands";

export const STILL_DRAFT_WORDS = "auto-merge stays off while it is a draft";

export const answeredWords = (no: AnsweredNo): string =>
  `${WRITE_WORDS[no.write]}: GitHub answered no at this head (${no.why}), so Tend sends it again only once the head changes`;

const settledOr = (book: Blocked): Blocked | null =>
  book.blocks.length === 0 && !book.drafted && !book.requeue ? null : book;

const standingNo = (book: Blocked, head: string): readonly AnsweredNo[] =>
  book.answeredNo.filter((one) => one.head === head);

const allowedAt =
  (book: Blocked, head: string) =>
  (write: Write): boolean =>
    !standingNo(book, head).some((one) => one.write === write);

const answeredSince = (
  now: Blocked,
  head: string,
  done: Done,
): readonly AnsweredNo[] => [
  ...standingNo(now, head).filter(
    (one) =>
      !done.accepted.includes(one.write) &&
      !done.answeredNo.some((no) => no.write === one.write),
  ),
  ...done.answeredNo,
];

type Over = Pick<Stops, "own" | "changes">;

const mergesOver = (
  isBlocked: boolean,
  { own, changes }: Over,
): string | null => {
  if (isBlocked)
    return "before the review it waits for: it is marked ready once that is over or the review is in";
  if (changes)
    return "over the change request that stands: answer that first, or the person marks it ready";
  return own.length > 0
    ? `over what it still waits for: ${own.join("; ")}`
    : null;
};

/** Why a draft that would merge by itself is not marked ready yet, or null where it may be. */
export const mergesTooSoon = (
  shown: Pick<Shown, "autoMerge" | "queued">,
  isBlocked: boolean,
  over: Over,
): string | null => {
  const itself = mergesByItself(shown);
  const what = mergesOver(isBlocked, over);
  return itself === null || what === null
    ? null
    : `${itself}, so GitHub could merge it ${what}`;
};

const readyMayGo = (
  book: Blocked,
  unmet: readonly Block[],
  shown: Shown,
  stops: Stops,
): boolean =>
  !stops.manual &&
  shown.draft &&
  shown.draftBy !== "hand" &&
  shown.draftBy !== "unknown" &&
  shown.draftBy !== "unread" &&
  !keepsDraft(unmet) &&
  mergesTooSoon(shown, unmet.length > 0, stops) === null &&
  stops.draftBlocks.length === 0 &&
  allowedAt(book, shown.head)("ready");

const draftWrites = (
  book: Blocked,
  unmet: readonly Block[],
  shown: Shown,
  stops: Stops,
): readonly Write[] => {
  const allowed = allowedAt(book, shown.head);
  const couldMerge =
    (shown.autoMerge && !allowed("autoMergeOff")) ||
    (shown.queued && !allowed("dequeue"));
  if (
    !shown.draft &&
    !stops.manual &&
    !stops.returned &&
    stops.draftBlocks.length > 0
  )
    return ["draft"];
  if (keepsDraft(unmet) || couldMerge)
    return shown.draft || book.drafted ? [] : ["draft"];
  return readyMayGo(book, unmet, shown, stops) ? ["ready"] : [];
};

const waitWrites = (
  book: Blocked,
  unmet: readonly Block[],
  shown: Shown,
  stops: Stops,
): readonly Write[] => [
  ...(shown.queued ? (["dequeue"] as const) : []),
  ...(shown.autoMerge ? (["autoMergeOff"] as const) : []),
  ...draftWrites(book, unmet, shown, stops),
];

const requeueMethodOf = (
  shown: Shown,
  done: Done,
  kept: MergeMethod | null,
): MergeMethod | null => {
  if (done.accepted.includes("autoMergeOff"))
    return shown.autoMergeMethod ?? kept;
  return done.accepted.includes("dequeue")
    ? (kept ?? QUEUE_IGNORES_METHOD)
    : kept;
};

const takenOut = (done: Done): boolean =>
  done.accepted.includes("autoMergeOff") || done.accepted.includes("dequeue");

const waitOwed = (
  book: Blocked,
  unmet: readonly Block[],
  shown: Shown,
  stops: Stops,
): Owed => {
  const writes = waitWrites(book, unmet, shown, stops).filter(
    allowedAt(book, shown.head),
  );
  const next = (now: Blocked, done: Done): Blocked | null =>
    settledOr({
      ...now,
      unmet,
      judgedAt: shown.head,
      drafted:
        done.accepted.includes("draft") ||
        (now.drafted &&
          !done.accepted.includes("ready") &&
          (shown.draft || keepsDraft(unmet))),
      requeue: !stops.manual && (now.requeue || takenOut(done)),
      requeueMethod: requeueMethodOf(shown, done, now.requeueMethod),
      answeredNo: answeredSince(now, shown.head, done),
    });
  return {
    writes,
    waits: [
      ...unmet.map((block) => blockedWords(block)),
      ...stops.own,
      ...standingNo(book, shown.head).map(answeredWords),
    ],
    next,
  };
};

const releaseOwed = (book: Blocked, shown: Shown, stops: Stops): Owed => {
  const itself = mergesByItself(shown);
  const readyOwed = shown.draft && !stops.manual;
  const onOwed = !stops.manual && book.requeue && !shown.autoMerge;
  const unkept = onOwed && book.requeueMethod === null;
  const readyGoes = readyMayGo(book, [], shown, stops);
  const stillDraft = shown.draft && !readyGoes;
  const onGoes =
    onOwed &&
    !stops.stacked &&
    mergesOver(false, stops) === null &&
    !unkept &&
    !stillDraft;
  const writes: readonly Write[] = [
    ...(readyGoes ? (["ready"] as const) : []),
    ...(onGoes ? (["autoMergeOn"] as const) : []),
  ];
  const waits = [
    ...(readyOwed && !readyGoes && stops.draftBlocks.length > 0
      ? [`ready: its gates keep it a draft: ${stops.draftBlocks.join("; ")}`]
      : []),
    ...(readyOwed && itself !== null && stops.changes
      ? [changesMergeWords(itself)]
      : []),
    ...(onOwed && !unkept && stops.stacked ? [STACKED_WORDS] : []),
    ...(onOwed && !unkept && stops.changes ? [CHANGES_WORDS] : []),
    ...(onOwed && !unkept && !stops.stacked && stillDraft
      ? [STILL_DRAFT_WORDS]
      : []),
    ...(unkept ? [UNKEPT_METHOD] : []),
    ...standingNo(book, shown.head).map(answeredWords),
  ];
  // Nothing holds it any more: only a draft of Tend's own, or one nobody can tell yet, is still Tend's to end.
  const stillTends =
    !stops.manual && (shown.draftBy === "tend" || shown.draftBy === "unread");
  const onByHand = book.requeue && shown.autoMerge;
  const next = (now: Blocked, done: Done): Blocked | null => {
    const took = (write: Write): boolean => done.accepted.includes(write);
    const refusedOn = done.answeredNo.some(
      (one) => one.write === "autoMergeOn",
    );
    const requeue =
      takenOut(done) ||
      (!stops.manual &&
        now.requeue &&
        !took("autoMergeOn") &&
        !onByHand &&
        !unkept &&
        !refusedOn);
    return settledOr({
      ...now,
      unmet: [],
      judgedAt: shown.head,
      drafted: took("draft") || (now.drafted && !took("ready") && stillTends),
      requeue,
      requeueMethod: requeue
        ? requeueMethodOf(shown, done, now.requeueMethod)
        : null,
      answeredNo: answeredSince(now, shown.head, done),
    });
  };
  return { writes, waits, next };
};

export const owedOf = (
  book: Blocked | null,
  judged: readonly Judged[],
  shown: Shown,
  stops: Stops,
): Owed => {
  const unmet = unmetOf(judged);
  const kept = book ?? NOT_BLOCKED;
  if (stops.rerunning && unmet.length === 0)
    return {
      writes: [],
      waits: stops.draftBlocks,
      next: (now) => settledOr({ ...now, unmet: [], judgedAt: shown.head }),
    };
  return unmet.length > 0 ||
    stops.own.length > 0 ||
    (!stops.manual &&
      (!shown.draft || shown.queued || shown.autoMerge) &&
      stops.draftBlocks.length > 0)
    ? waitOwed(kept, unmet, shown, stops)
    : releaseOwed(kept, shown, stops);
};
