import type { MergeMethod } from "../github/facts";
import {
  blockedWords,
  keepsDraft,
  unmetOf,
  type Judged,
  type Names,
} from "./blocks";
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
  readonly queued: boolean;
  readonly autoMerge: boolean;
  readonly autoMergeMethod: MergeMethod | null;
};

const QUEUE_IGNORES_METHOD: MergeMethod = "SQUASH";

export type Stops = {
  readonly stacked: boolean;
  readonly adr: boolean;
  readonly changes: boolean;
  /** The change waits for the person's yes, which holds its merge and never its draft. */
  readonly yes: readonly string[];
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
  "auto-merge was on before Tend turned it off, but which way it merged was not kept, so Tend leaves it off rather than pick one: turn it on again with pr.autoMerge or on GitHub";

export const STACKED_WORDS =
  "stacked: auto-merge stays off until its base is the default branch";

export const ADR_WORDS =
  "an ADR: auto-merge stays off until the person turns it on again";

export const mergesByItself = ({
  autoMerge,
  queued,
}: Pick<Shown, "autoMerge" | "queued">): string | null => {
  if (autoMerge && queued)
    return "its auto-merge is still on and it is still in the merge queue";
  if (autoMerge) return "its auto-merge is still on";
  return queued ? "it is still in the merge queue" : null;
};

export const adrMergesWords = (why: string): string =>
  `ready: it is an ADR and ${why}, so GitHub could merge it without the person: they end that on GitHub or mark it ready`;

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

const standsInWay = (unmet: readonly Block[], stops: Stops): boolean =>
  unmet.length > 0 || stops.yes.length > 0 || stops.changes || stops.adr;

const readyMayGo = (
  book: Blocked,
  unmet: readonly Block[],
  shown: Shown,
  stops: Stops,
): boolean =>
  shown.draft &&
  book.drafted &&
  !keepsDraft(unmet) &&
  !(mergesByItself(shown) !== null && standsInWay(unmet, stops)) &&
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
  names: Names,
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
      requeue: now.requeue || takenOut(done),
      requeueMethod: requeueMethodOf(shown, done, now.requeueMethod),
      answeredNo: answeredSince(now, shown.head, done),
    });
  return {
    writes,
    waits: [
      ...unmet.map((block) => blockedWords(block, names)),
      ...stops.yes,
      ...standingNo(book, shown.head).map(answeredWords),
    ],
    next,
  };
};

const releaseOwed = (book: Blocked, shown: Shown, stops: Stops): Owed => {
  const itself = mergesByItself(shown);
  const readyOwed = shown.draft && book.drafted;
  const onOwed = book.requeue && !shown.autoMerge;
  const unkept = onOwed && book.requeueMethod === null;
  const readyGoes = readyMayGo(book, [], shown, stops);
  const stillDraft = shown.draft && !readyGoes;
  const onGoes =
    onOwed &&
    !stops.stacked &&
    !standsInWay([], stops) &&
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
    ...(readyOwed && itself !== null && stops.adr
      ? [adrMergesWords(itself)]
      : []),
    ...(readyOwed && itself !== null && stops.changes
      ? [changesMergeWords(itself)]
      : []),
    ...(onOwed && !unkept && stops.stacked ? [STACKED_WORDS] : []),
    ...(onOwed && !unkept && stops.adr ? [ADR_WORDS] : []),
    ...(onOwed && !unkept && stops.changes ? [CHANGES_WORDS] : []),
    ...(onOwed && !unkept && !stops.stacked && stillDraft
      ? [STILL_DRAFT_WORDS]
      : []),
    ...(unkept ? [UNKEPT_METHOD] : []),
    ...standingNo(book, shown.head).map(answeredWords),
  ];
  const readiedByHand = book.drafted && !shown.draft;
  const onByHand = book.requeue && shown.autoMerge;
  const next = (now: Blocked, done: Done): Blocked | null => {
    const took = (write: Write): boolean => done.accepted.includes(write);
    const refusedOn = done.answeredNo.some(
      (one) => one.write === "autoMergeOn",
    );
    const requeue =
      takenOut(done) ||
      (now.requeue &&
        !took("autoMergeOn") &&
        !onByHand &&
        !unkept &&
        !refusedOn);
    return settledOr({
      ...now,
      unmet: [],
      judgedAt: shown.head,
      drafted:
        took("draft") || (now.drafted && !took("ready") && !readiedByHand),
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
  names: Names,
): Owed => {
  const unmet = unmetOf(judged);
  const kept = book ?? NOT_BLOCKED;
  return unmet.length > 0 || stops.yes.length > 0
    ? waitOwed(kept, unmet, shown, stops, names)
    : releaseOwed(kept, shown, stops);
};
