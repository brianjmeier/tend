import {
  TEND_HAND,
  ABOUT_NOTHING,
  COMPACTING,
  COMPACTING_IDLE,
  CONTEXT_FACT,
  factsOf,
  isImage,
  letterFrom,
  MODEL_FACT,
  sameHand,
  shownModel,
  type Fact,
  type At,
  type HowSaid,
  type SaidFrom,
  type SwitchWhy,
  type Answer,
  type AnswerPick,
  type CallId,
  type KeptModels,
  type ModelId,
  type ProgramName,
  type Pressed,
  type MailAbout,
  type DraftHeld,
  type Goes,
  PERSON,
  type Hand,
  type Json,
  type FileFacts,
  type KeptFile,
  type LetterFrom,
  type LiveChange,
  type ProgramCan,
  type ProgramCommand,
  type ProgramWidget,
  type QueuedSay,
  type Refusal,
  type Seen,
  type RefusalKind,
  type Returned,
  type Row,
  type RunsOn,
  type SayId,
  seenLines,
  type SayWaits,
  type TendyId,
  type TurnEdge,
  type UsageReading,
  type WholePart,
  type WorkState,
} from "../../../../packages/protocol/src/index";
import {
  type After,
  type AskAnswer,
  type BackgroundWork,
  type Begun,
  type AskedId,
  type AskTaken,
  type Capabilities,
  type DeliveryFault,
  type Delivered as Taken,
  type Handover,
  type Delivery as ProgramDelivery,
  type Mode,
  type ProgramEvent,
  sameRoute,
  type Route,
  type Running,
  type SwitchAt,
  type TendyTurnEvent,
  type TurnEvent,
  type TurnEvents,
  type TurnLimits,
  type TurnOf,
  STOP_GRACE_MS,
} from "../../../../packages/programs/src/index";
import { FYI_NOT_WAITING } from "../../../../packages/tend/src/ports";
import { thrownWords, type World } from "../../../../packages/world/src/index";
import type { Attached } from "../attached/index";
import type { Report } from "../scope/task";
import { accountOf } from "../models/ledger";
import { assembler, type CallOf, type Moved } from "./assembler";
import { ownerAdmission, programAdmission } from "./admission";
import {
  identified,
  dispatchFence,
  withoutPeople,
  recoverDispatch,
  warnsOf,
  LOST_RECEIPT,
  pendingOpening,
  type PendingHeld,
  recoverOpening,
  SAYS_KEPT,
} from "./recover";
import { kept as keptOf } from "./caps";
import { dispatchAction, nextQueued } from "./dispatch";
import { DRAFT_FILE, readDraft, writeDraft } from "./draft";
import {
  HAND_OFF_BYTES,
  handOffText,
  HISTORY_FILE,
  NO_NOTICE,
  CUT_OFF_AFTER_WORK,
  noteWords,
  ofItselfCutOff,
  sinceStartOver,
  writtenText,
  type HandOff,
  type HandOffWhy,
  type Notice,
} from "./hand-off";
import type { Diagnostics } from "../diagnostics/index";
import { serially, type Serial } from "../scope/serial";
import {
  heldText,
  NOTHING_HELD,
  HELD_FILE,
  readHeld,
  writeHeld,
  type Held,
  type PutBack,
  type Unseen,
} from "./held";
import {
  heldUnscreened,
  isAskedAgain,
  isPerson,
  isSentByPerson,
  isSight,
  putBackUnscreened,
  shownOf,
  unscreened,
  unscreenedIn,
} from "./unscreened";
import { liveHub, type LiveNext } from "./live";
import { resting } from "./resting";
import { comingWords } from "./coming";
import { keptWidget } from "./widgets";
import {
  CARRY_ON_AFTER_MOVE,
  CONTINUE_WORDS,
  restoredContinuation,
  withdrawQueued,
} from "./withdraw";
export { CARRY_ON_AFTER_MOVE, CONTINUE_WORDS } from "./withdraw";
import { idleCompactionAt } from "./idle-compaction";
import {
  lastEdge,
  STOPPED_NOTE,
  TAIL_BYTES,
  transcript,
  type Cursor,
  type Edge,
  type Kept,
  type PersonLine,
  type Transcript,
  type TranscriptPage,
  type TurnRow,
  type WholeRead,
  WHOLES_BYTES,
} from "./transcript";
import type { Near } from "./word-index";

export type {
  Cursor,
  PersonLine,
  Row,
  TranscriptPage,
  TurnRow,
  WholeRead,
} from "./transcript";
export type { HandOffWhy } from "./hand-off";

export type LetterRow = { readonly words: string; readonly about: MailAbout };

export type Delivery = {
  readonly reminder?: number | null;
  readonly by: Hand;
  readonly words: string;
  readonly kind: "words" | "mail" | "wake" | "fyi" | "coming";
  readonly id: SayId | null;
  readonly goes: Goes;
  readonly files: readonly KeptFile[];
  readonly pointed: readonly string[];
  readonly letter: LetterRow | null;
  readonly pressed: Pressed | null;
  readonly from: SaidFrom;
  readonly seen: Seen | null;
};

export type Ready = (tendy: TendyId) => Promise<string | null>;

export type HeldWhy =
  | "stopped"
  | "stopping"
  | "compacting"
  | "switching"
  | "forking"
  | "ended"
  | "signedOut"
  | "paced";

export type Holding = {
  readonly providerChanged?: (tendy: TendyId, route: Route) => boolean;
  readonly reminded: (tendy: TendyId, round: number) => boolean;
  readonly forking: (tendy: TendyId) => boolean;
  readonly signedOut: (on: Route) => boolean;
  readonly paced: (
    tendy: TendyId,
  ) => boolean | ((delivery: Delivery) => boolean);
  readonly waitsFor: (tendy: TendyId, why: HeldWhy) => string;
};

export type Pace =
  | { readonly kind: "runs"; readonly automatic: boolean }
  | { readonly kind: "waits"; readonly order: number }
  | { readonly kind: "none" };

const RUNS: Pace = { kind: "runs", automatic: true };
const PERSONAL: Pace = { kind: "runs", automatic: false };

const NOT_PACED: Pace = { kind: "none" };

const WORDS_HELD: TurnEvent = { kind: "words-held" };

export type Delivered =
  | { readonly kind: "started" }
  | { readonly kind: "queued" }
  | { readonly kind: "steered" }
  | { readonly kind: "held"; readonly why: HeldWhy }
  | { readonly kind: "refused"; readonly refusal: Refusal };

export type Stopped = { readonly withdrawn: readonly Returned[] };

type Stopping = {
  readonly now: Stopped;
  readonly back: Promise<readonly Returned[]>;
};

const NOTHING_BACK: Promise<readonly Returned[]> = Promise.resolve([]);

export type Withdrawn =
  | {
      readonly kind: "taken";
      readonly words: string;
      readonly files: readonly KeptFile[];
    }
  | { readonly kind: "refused"; readonly refusal: Refusal };

export type Written =
  | { readonly kind: "wrote"; readonly words: string }
  | { readonly kind: "stopped" }
  | { readonly kind: "unasked"; readonly why: string };

export type Conversation = {
  /** Settles after the initial read or its error report. A failed read keeps program admission closed. */
  readonly initialRead: Promise<void>;
  /** Whether this message has already reached the owner, including before a restart. */
  knowsSay(id: SayId): Promise<boolean>;
  deliver(delivery: Delivery): Promise<Delivered>;
  answer(id: AskedId, answer: AskAnswer): Promise<AskTaken>;
  stop(by: Hand): Promise<Stopped>;
  withdraw(id: SayId, from: SaidFrom): Promise<Withdrawn>;
  forgetScreen(): Promise<void>;
  fyi(delivery: Delivery): Promise<Delivered>;
  unfyi(id: SayId, by: Hand): Promise<Withdrawn>;
  /** Tells a turn in progress of files the person shared that are still on their way, where its program takes words in a turn. */
  tellComing(): Promise<void>;
  /** The same for the answer to a call, so a program that takes no words in a turn hears it too. */
  coming(): string | null;
  steer(id: SayId): Promise<Delivered>;
  resume(by: Hand): Promise<void>;
  /** Goes on after a Stop for what the person sent when they had pressed Stop this often, unless they pressed it since. */
  resumeSent(stops: number): Promise<void>;
  carryOn(words: string): Promise<Delivered>;
  handOffTurn(words: string): Promise<Written>;
  rest(by: Hand): Promise<readonly Delivery[]>;
  retire(): Promise<readonly Delivery[]>;
  carry(): Promise<void>;
  notify(notice: string): Promise<void>;
  note(words: string, detail: Json): Promise<void>;
  switched(move: Switch): Promise<void>;
  /** Asks what a program refused again, or answers null when none of it is left to ask. */
  again(): Promise<Delivered | null>;
  /** Nobody asks again what a program refused more often than this. Answers whether there was any. */
  callOff(refusals: number): Promise<boolean>;
  compact(): Promise<Refusal | null>;
  compactWhenSettled(keep: string): Promise<Refusal | null>;
  offers(): Offers;
  state(): WorkState;
  pace(): Pace;
  background(): BackgroundWork;
  settled(): boolean;
  page(at: Cursor | null): Promise<TranscriptPage>;
  personLines(): Promise<readonly PersonLine[]>;
  unanswered(id: SayId): boolean;
};

export type Offers = {
  readonly can: ProgramCan;
  readonly commands: readonly ProgramCommand[];
};

type PointFound =
  | { readonly kind: "wentBack"; readonly words: string }
  | { readonly kind: "refused"; readonly refusal: Refusal };

export type GoneBack =
  | {
      readonly kind: "wentBack";
      readonly words: string;
      /** The draft that stood where the words stand now. */
      readonly replaced: string;
    }
  | { readonly kind: "refused"; readonly refusal: Refusal };

export type BroughtBack =
  | { readonly kind: "broughtBack" }
  | { readonly kind: "holds" }
  | { readonly kind: "refused"; readonly refusal: Refusal };

export const BACK_UNSETTLED =
  "Wait for the conversation to settle before going back to an earlier message.";

export const BACK_WORDS_WAIT =
  "Words wait to go into this conversation: take yours back, or let them go, before going back to an earlier message.";

export const BACK_NOT_YOURS =
  "That row is not a message of yours in this conversation, so there is nothing to go back to.";

export const BACK_CUT =
  "That message no longer stands: the conversation already went back before it.";

export const UNSETTLED_COMPACT =
  "Wait for the conversation to settle before compacting it.";

export const CANNOT_COMPACT = "This conversation's program cannot compact it.";

export const COMPACTING_NOW =
  "The conversation is compacting now; ask again once it has finished.";

const askedRow = (keep: string): TurnRow => ({
  kind: "note",
  words: `Asked to compact its conversation once the turn ends, keeping: ${keep}`,
  detail: null,
});

const carryOnAfter = (keep: string): string =>
  `Tend compacted your conversation as you asked. What you asked to keep:\n${keep}\n\nCarry on.`;

const compactionFailed = (keep: string, why: string): string =>
  `The compaction you asked for did not run: ${why}. Your conversation is as it was. What you asked to keep:\n${keep}\n\nCarry on.`;

const FAILED_BY_THE_PROGRAM = "the program said it failed";

export const UNSETTLED_CONTINUE =
  "Wait for the conversation to settle before carrying its interrupted turn on.";

export type Pages = {
  page(at: Cursor | null): Promise<TranscriptPage>;
  mark(): Promise<number>;
  upTo(point: number, before: number): Promise<TranscriptPage>;
  saying(words: string, point: number | null): Promise<readonly number[]>;
  near(words: string, point: number | null): Promise<Near>;
  personLines(): Promise<readonly PersonLine[]>;
  whole(row: number, part: WholePart, from: number): Promise<WholeRead>;
};

export type Switch = {
  readonly from: Route;
  readonly to: Route;
  readonly why: SwitchWhy;
  readonly frees: At | null;
  readonly said: string | null;
  readonly caveats: readonly string[];
};

type HandedWhy = Extract<
  HandOffWhy,
  { readonly kind: "moved" | "written" | "unnamed" }
>;

const isHanded = (why: HandOffWhy): why is HandedWhy =>
  why.kind === "moved" || why.kind === "written" || why.kind === "unnamed";

// Tend can retire a run while work is still in flight. The program then
// reports the same exit as it would on a crash.
export type WatchedProgram = Running & { readonly endedByTend?: AbortSignal };

type Change = () => Promise<Answer>;

export type Conversations = {
  whileReleased(tendy: TendyId, words: string, change: Change): Promise<Answer>;
  readonly recovered: ReadonlyMap<TendyId, Edge | null>;
  /** Capture the current program's right to start a call. Check it again after the gate awaits. */
  programAdmission(tendy: TendyId): () => boolean;
  drain(): Promise<void>;
  facts(tendy: TendyId, on: Route | null): readonly Fact[];
  widgets(tendy: TendyId): readonly ProgramWidget[];
  warning(tendy: TendyId): UsageReading | null;
  usage(on: Route): readonly UsageReading[];
  open(
    tendy: TendyId,
    running: WatchedProgram,
    can: Capabilities,
    limits: TurnLimits,
    on: Route,
  ): Conversation;
  of(tendy: TendyId): Conversation | null;
  stopPending(tendy: TendyId): Promise<Stopped>;
  resume(tendy: TendyId, by: Hand): Promise<void>;
  /** How often the person has pressed Stop on it, to know later whether what they sent came before one. */
  stops(tendy: TendyId): number;
  answer(tendy: TendyId, id: AskedId, answer: AskAnswer): Promise<AskTaken>;
  pages(tendy: TendyId): Pages;
  edge(tendy: TendyId): Edge | null;
  readEdges(tendies: readonly TendyId[]): Promise<readonly TendyId[]>;
  marked(tendy: TendyId, edge: TurnEdge): Promise<void>;
  wordsWaiting(tendy: TendyId): Promise<boolean>;
  live(tendy: TendyId): LiveNext;
  said(tendy: TendyId): string;
  note(tendy: TendyId, words: string): Promise<void>;
  picked(tendy: TendyId, picks: readonly AnswerPick[], at: At): Promise<void>;
  startedOver(tendy: TendyId): Promise<void>;
  goBack(
    tendy: TendyId,
    row: number,
    ended: () => Promise<Refusal | null>,
  ): Promise<GoneBack>;
  broughtBack(
    tendy: TendyId,
    kept: () => Promise<Refusal | null>,
  ): Promise<BroughtBack>;
  notify(tendy: TendyId, notice: string): Promise<void>;
  /** Takes the person's screen out of all that waits for a Tendy or may be sent to it again, whether its program runs or not. */
  forgetScreen(tendy: TendyId): Promise<void>;
  /** Keeps words for a Tendy whose program does not run, for its next run to take up in this order. */
  keepWords(tendy: TendyId, delivery: Delivery): Promise<Delivered>;
  fyi(tendy: TendyId, delivery: Delivery): Promise<Delivered>;
  unfyi(tendy: TendyId, id: SayId, by: Hand): Promise<Withdrawn>;
  handOff(tendy: TendyId, why: HandOffWhy, folder: string): Promise<void>;
  draft(tendy: TendyId): Promise<string>;
  keepDraft(tendy: TendyId, draft: string): Promise<void>;
  heldDraft(tendy: TendyId): Promise<DraftHeld>;
  replaceDraft(
    tendy: TendyId,
    version: string,
    draft: string,
  ): Promise<DraftHeld>;
  sent(tendy: TendyId): Promise<readonly string[]>;
  forget(tendy: TendyId): Promise<void>;
  events: TurnEvents;
};

export type Launcher = (
  tendy: TendyId,
  to: Route,
  handover: Handover,
) => Promise<string | null>;

export type Ender = (tendy: TendyId, waiting: readonly Delivery[]) => void;

// The live stream carries every row at once. The lists follow a paced one within PACED_ROWS_MS, and any other at once.
const PACED: Readonly<Record<TurnRow["kind"], boolean>> = {
  turn: false,
  person: false,
  answer: false,
  agent: false,
  thinking: true,
  tool: true,
  mail: false,
  note: false,
  startedOver: false,
  wentBack: false,
  compacted: false,
  screen: false,
  switched: false,
};

export const PACED_ROWS_MS = 5_000;

export const STALL_SILENCE_MS = 15 * 60_000;

export const BACKGROUND_RECHECK_MS = 2 * 60 * 60_000;

export { SAYS_KEPT } from "./recover";

export const NO_LONGER_QUEUED =
  "That message is no longer queued; it may have been sent already.";

export const HANDED_BEFORE_RESTART =
  "Tend handed you this before it restarted, and you had not read it yet. Check whether you already acted on it.";

export const GIVEN_AGAIN =
  "You were cut off before you showed any sign of the words below, so here they are again. If you already have them, they are the same words, not new ones: do what they ask only once.";

export const FILES_GONE = "They came with files that Tend cannot give you now.";

export const noLongerAsked = (tendy: TendyId, id: AskedId): AskTaken => ({
  kind: "not-waiting",
  why: `${tendy}'s program no longer waits on the question ${id}`,
});

const STARTED: Delivered = { kind: "started" };
const QUEUED: Delivered = { kind: "queued" };
const STEERED: Delivered = { kind: "steered" };

const held = (why: HeldWhy): Delivered => ({ kind: "held", why });

const refused = (
  kind: RefusalKind,
  why: string,
): Extract<Delivered, { kind: "refused" }> => ({
  kind: "refused",
  refusal: { kind, why },
});

// Recovery and changes while resting happen before a program handoff.
// A live owner's later writes may follow a handoff and must stay distinct.
class RecoveryFailed extends Error {}

const failedRecovery = (cause: unknown): never => {
  throw new RecoveryFailed(thrownWords(cause), { cause });
};

export const recoveryRefusal = (error: unknown) => {
  if (!(error instanceof RecoveryFailed)) throw error;
  return refused(
    { kind: "unreachable" },
    `Tend could not recover the conversation (${error.message})`,
  );
};

const faultWords = (fault: DeliveryFault): string => {
  if (fault.kind === "busy") return "its program was still busy";
  if (fault.kind === "unsupported") return `its program takes no ${fault.mode}`;
  if (fault.kind === "refused") return fault.why;
  return "its program has ended";
};

type Handoff = Taken | { readonly kind: "uncertain" };

const refusedBy = (fault: Exclude<Handoff, { kind: "taken" }>): Delivered =>
  fault.kind === "uncertain"
    ? refused({ kind: "unreachable" }, LOST_RECEIPT)
    : fault.kind === "gone"
      ? refused({ kind: "gone" }, "the conversation's program has ended")
      : refused(
          { kind: "invalid" },
          `the program refused the words: ${faultWords(fault)}`,
        );

const howOf = ({ pressed, from }: Delivery): HowSaid =>
  pressed === null ? { kind: "typed", from } : { kind: "pressed", pressed };

const said = (delivery: Delivery): readonly TurnRow[] => {
  const files = delivery.files.map(factsOf);
  const { seen } = delivery;
  if (seen !== null && isSight(delivery))
    return [{ kind: "screen", ...seen, files }];
  if (!isPerson(delivery) || delivery.kind === "fyi")
    return [{ kind: "mail", from: delivery.by, ...shownOf(delivery) }];
  return [
    {
      kind: "person",
      words: shownOf(delivery).words,
      id: delivery.id,
      files,
      pointed: delivery.pointed,
      how: howOf(delivery),
    },
    ...(seen === null ? [] : [{ kind: "screen", ...seen, files: [] } as const]),
  ];
};

const answers = (row: TurnRow, ask: CallId): boolean =>
  (row.kind === "answer" && row.picks.some((one) => one.how.ask === ask)) ||
  (row.kind === "person" && row.how.kind === "answered" && row.how.ask === ask);

const isMarkAfter = (one: Row, at: At): boolean =>
  (one.row.kind === "wentBack" || one.row.kind === "startedOver") &&
  Date.parse(one.at) > Date.parse(at);

const returnedOf = (delivery: Delivery): Returned => ({
  words: shownOf(delivery).words,
  files: delivery.files,
});

export const limitsRefusal = (
  files: readonly KeptFile[],
  limits: TurnLimits,
): string | null => {
  if (files.length > limits.attachments)
    return `A prompt can carry at most ${limits.attachments} attachments.`;
  const images = files.filter(isImage).length;
  return images > limits.images
    ? `A prompt to this program can carry at most ${limits.images} images.`
    : null;
};

const goesNow = (delivery: Delivery): boolean => delivery.goes === "now";

const isSay =
  (id: SayId) =>
  (delivery: Delivery): boolean =>
    isPerson(delivery) && delivery.id === id;

const isQueued =
  (id: SayId) =>
  (delivery: Delivery): boolean =>
    delivery.id === id &&
    (isPerson(delivery) || delivery.kind === "mail" || delivery.kind === "fyi");

const goesOnWith = (delivery: Delivery): boolean =>
  delivery.kind === "wake" || shownOf(delivery).about.kind === "answer";

const isAnFyi = (delivery: Delivery): boolean => delivery.kind === "fyi";

const isContinue = (delivery: Delivery): boolean =>
  delivery.kind === "wake" && delivery.words === CONTINUE_WORDS;

const wakeOf = (words: string): Delivery => ({
  by: TEND_HAND,
  words,
  kind: "wake",
  id: null,
  goes: "now",
  files: [],
  pointed: [],
  letter: null,
  pressed: null,
  from: "here",
  seen: null,
});

const tellingOf = (words: string): Delivery => ({
  ...wakeOf(words),
  kind: "coming",
});

const handedBeforeRestart = (delivery: Delivery): Delivery =>
  delivery.kind === "mail" && !delivery.words.startsWith(HANDED_BEFORE_RESTART)
    ? { ...delivery, words: `${HANDED_BEFORE_RESTART}\n\n${delivery.words}` }
    : delivery;

const isPersonsWords = (delivery: Delivery): boolean =>
  isPerson(delivery) && !isAnFyi(delivery);

// A file the phone uploads again has a new id, and is the same file.
const comingAs = ({ name, mimeType, sizeBytes }: FileFacts): string =>
  JSON.stringify([name, mimeType, sizeBytes]);

const tellsOfComing = (delivery: Delivery): boolean =>
  delivery.kind === "coming";

const isFyi =
  (id: SayId) =>
  (delivery: Delivery): boolean =>
    delivery.id === id && delivery.kind === "fyi";

const FYI_WAITS: SayWaits = { kind: "fyi" };

const mayTakeBack = (delivery: Delivery, by: Hand): boolean =>
  by.kind === "person" || sameHand(delivery.by, by);

export const NOT_SAID_THERE =
  "A linked machine takes back only words said on one, so these still wait: take them back in Tend on the computer you sit at.";

const FYI_GONE: Withdrawn = {
  kind: "refused",
  refusal: { kind: { kind: "invalid" }, why: FYI_NOT_WAITING },
};

const UNREADABLE_HELD = "What this conversation held could not be read.";

export const NEVER_READ =
  "Tend could not get these words to a program: it ended twice before reading them.";

const compacted = (summary: string | null): Kept => {
  if (summary === null)
    return {
      row: { kind: "compacted", summary: { kind: "unsaid" } },
      wholes: [],
    };
  const made = keptOf(summary);
  return {
    row: {
      kind: "compacted",
      summary: { kind: "said", words: made.text, cut: made.cut },
    },
    wholes: made.whole === null ? [] : [{ part: "summary", text: made.whole }],
  };
};

const STARTED_OVER: TurnRow = { kind: "startedOver" };

const edgeOf = (edge: TurnEdge): TurnRow => ({ kind: "turn", edge });

const OPENED = edgeOf("opened");

export const ranOn = (route: Route, names: RouteNames): RunsOn => ({
  program: route.program,
  credential: route.credential,
  model: route.model,
  modelShown:
    route.model === null ? null : names.model(route.program, route.model),
  effort: route.effort,
});

const owedRows = async (
  kept: Transcript,
  why: HandOffWhy,
  names: RouteNames,
): Promise<readonly TurnRow[] | null> => {
  if (sinceStartOver(await kept.rows()).length === 0) return null;
  if (why.kind === "wentBack") return [];
  return [
    {
      kind: "note",
      words: noteWords(why, names.program),
      detail: why.kind === "unreopened" ? why.why : null,
    },
  ];
};

const backRefused = (why: string): GoneBack => ({
  kind: "refused",
  refusal: { kind: { kind: "invalid" }, why },
});

const pointOf = async (kept: Transcript, n: number): Promise<PointFound> => {
  const found = await kept.at(n);
  if (found.kind === "cut") return backRefused(BACK_CUT);
  if (
    found.kind === "none" ||
    found.row.row.kind !== "person" ||
    found.row.row.how.kind === "answered"
  )
    return backRefused(BACK_NOT_YOURS);
  const over =
    (await kept.standing())
      .filter((one) => one.row.kind === "startedOver")
      .at(-1)?.n ?? -1;
  return n > over
    ? { kind: "wentBack", words: found.row.row.words }
    : backRefused(BACK_NOT_YOURS);
};

const markerOf = (before: number): TurnRow => ({ kind: "wentBack", before });

const overAtEnd = (rows: readonly Row[]): number | null =>
  rows[
    rows.reduce(
      (last, one, at) => (one.row.kind === "startedOver" ? last : at),
      -1,
    ) + 1
  ]?.n ?? null;

type Ended = Extract<TurnEvent, { readonly kind: "ended" }>;

/** One thing a program was asked, the same one however often it is asked again. */
type Asked = {
  words: string | null;
  /** The same without the person's screen. */
  readonly unscreened: string | null;
  /** Whether a program had begun to act on it. */
  isBegun: boolean;
  refusals: number;
};

type Live = {
  workStarted?: boolean;
  readonly of: TurnOf;
  readonly begun: Begun;
  /** What it was asked and has no result for yet. */
  asked: readonly Asked[];
  /** Whether the program answers something of its own. */
  own: boolean;
  /** Whether a result in it was a refusal, and whether that was the last one. */
  refusal: "none" | "earlier" | "last";
  aborted: boolean;
  interrupted: boolean;
  cut: boolean;
  seen: boolean;
  unanswered: Returned | null;
  grace: unknown;
  given: Given | null;
};

type Given = {
  /** Null once it was the person's screen alone, and they took that back. */
  readonly delivery: Delivery | null;
  readonly fyis: readonly Delivery[];
  readonly notice: Notice;
  readonly again: boolean;
  readonly before: Unseen | null;
};

/** What Tend handed over waits behind a turn the program began itself. */
const isOvertaken = (live: Live): boolean =>
  live.own && live.given !== null && !live.seen;

const sameWords = (one: Delivery, other: Delivery): boolean =>
  one.id === other.id &&
  one.kind === other.kind &&
  one.words === other.words &&
  sameHand(one.by, other.by);

const fromSomeone = (delivery: Delivery): boolean =>
  isPerson(delivery) || (delivery.letter !== null && !isAskedAgain(delivery));

const joined = (said: readonly (string | null)[]): string | null => {
  const kept = said.filter((one) => one !== null);
  return kept.length === 0 ? null : kept.join("\n\n");
};

type Draining =
  | { readonly kind: "waiting"; readonly grace: unknown }
  | { readonly kind: "ending" };

const ENDING: Draining = { kind: "ending" };

type Owner = {
  readonly run: Serial;
  current: Owned | null;
  /** What programs refused, until it is asked again or called off. */
  refused: readonly Asked[];
  readonly transcript: Transcript;
  readonly says: Map<SayId, Promise<Delivered>>;
  readonly drafts: Serial;
  /** New with every write, so a save that comes late names one that is gone. */
  draftVersion: string;
  /** How often the person pressed Stop, whatever conversation was open. */
  stops: number;
  facts: readonly Fact[];
  saidOn: Route | null;
  widgets: readonly ProgramWidget[];
  warning: (UsageReading & { readonly fresh: boolean }) | null;
  moving: boolean;
  handed: HandedWhy | null;
  /** Rows of a new conversation that began during a move, told once the move is. */
  afterMove: readonly TurnRow[];
};

type Owned = {
  programAdmission(): () => boolean;
  readonly conversation: Conversation;
  supersede(): void;
  resting(): boolean;
  switchTo(
    to: Route,
    handover: Handover,
    at: SwitchAt,
  ): Promise<Refusal | null>;
  carry(): void;
  handOff(why: HandOffWhy, folder: string): Promise<void>;
  restToGoBack(row: number): Promise<PointFound>;
};

type Retiring = {
  readonly promise: Promise<readonly Delivery[]>;
  readonly resolve: (held: readonly Delivery[]) => void;
};

type Switching = {
  readonly to: Route;
  readonly handover: Handover;
  readonly answer: (refusal: Refusal | null) => void;
  begun: boolean;
  readonly at: SwitchAt;
};

type Writing = {
  readonly words: string[];
  readonly done: (written: Written) => void;
};

const STOPPED_WRITING: Written = { kind: "stopped" };

const BY_THE_PROGRAM: Begun = { kind: "program" };

type Parts = {
  readonly hasOpening: () => boolean;
  readonly world: Pick<World, "files" | "clock">;
  readonly tendy: TendyId;
  readonly running: WatchedProgram;
  readonly on: Route;
  readonly can: Capabilities;
  readonly limits: TurnLimits;
  readonly attached: Pick<Attached, "prepare" | "onTheirWay">;
  readonly ready: Ready;
  readonly holding: Holding;
  readonly callOf: CallOf;
  readonly life: AbortSignal;
  readonly owner: Owner;
  readonly heldAt: string;
  readonly readPending: () => Promise<PendingHeld>;
  readonly tell: (tendy: TendyId, event: TurnEvent) => void;
  readonly touched: () => void;
  readonly appended: (
    tendy: TendyId,
    rows: readonly Row[],
    items: readonly (string | null)[],
  ) => void;
  readonly grew: (tendy: TendyId, changes: readonly LiveChange[]) => void;
  readonly launch: Launcher;
  readonly end: Ender;
  readonly report: Report;
  readonly names: () => RouteNames;
  readonly timed: Diagnostics["held"];
  readonly heldNext: () => number;
  readonly measured: (reading: UsageReading) => void;
};

const STEERING: SayWaits = { kind: "steering" };

const queuedShownOf = (delivery: Delivery): LetterRow =>
  delivery.seen === null || !isSight(delivery)
    ? shownOf(delivery)
    : { words: seenLines(delivery.seen), about: ABOUT_NOTHING };

const sayOf = (delivery: Delivery, waits: SayWaits): readonly QueuedSay[] =>
  delivery.id !== null && isQueued(delivery.id)(delivery)
    ? [
        {
          id: delivery.id,
          from: delivery.by,
          words: queuedShownOf(delivery).words,
          about: queuedShownOf(delivery).about,
          files: delivery.files.map(factsOf),
          pointed: delivery.pointed,
          waits,
        },
      ]
    : [];

const queuedOf = (
  queue: readonly Delivery[],
  steering: SayId | null,
  waits: SayWaits,
): readonly QueuedSay[] =>
  queue.flatMap((delivery) =>
    sayOf(delivery, delivery.id === steering ? STEERING : waits),
  );

const queuedText = (queued: readonly QueuedSay[]): string =>
  JSON.stringify(queued);

const remembered = (
  says: Map<SayId, Promise<Delivered>>,
  id: SayId,
  answer: Promise<Delivered>,
): void => {
  says.set(id, answer);
  for (const old of [...says.keys()].slice(
    0,
    Math.max(0, says.size - SAYS_KEPT),
  ))
    says.delete(old);
  void answer.then(
    (delivered) => {
      if (delivered.kind === "refused" && says.get(id) === answer)
        says.delete(id);
    },
    () => {
      if (says.get(id) === answer) says.delete(id);
    },
  );
};

const saidAlready = (rows: readonly TurnRow[], id: SayId): boolean =>
  rows.some((row) => row.kind === "person" && row.id === id);

const credentialWords = (
  { program, credential }: Route,
  names: RouteNames,
): string => {
  if (credential.kind === "tag") {
    const label = names.keyLabel?.(program, credential.name);
    if (label) return "the API key " + label;
  }
  if (credential.kind === "own") return "its own sign-in";
  return `${credential.kind === "home" ? "the account" : "the key"} ${credential.name}`;
};

export type RouteNames = {
  readonly keyLabel?: (program: ProgramName, tag: string) => string | null;
  readonly program: (program: ProgramName) => string;
  readonly model: (program: ProgramName, model: ModelId) => string;
};

export const routeNamesOf = (
  shown: (program: ProgramName) => string,
  kept: (program: ProgramName) => KeptModels | null,
  keyLabel?: RouteNames["keyLabel"],
): RouteNames => ({
  ...(keyLabel ? { keyLabel } : {}),
  program: shown,
  model: (program, model) =>
    shownModel(kept(program)?.listed?.models ?? [], model),
});

export const routeWords = (route: Route, names: RouteNames): string => {
  const tuned = [
    ...(route.model === null ? [] : [names.model(route.program, route.model)]),
    ...(route.effort === null ? [] : [route.effort]),
  ];
  return `${names.program(route.program)} on ${credentialWords(route, names)}${tuned.length === 0 ? "" : ` (${tuned.join(" · ")})`}`;
};

const busy = () =>
  refused(
    { kind: "denied" },
    "This Tendy has work in progress. Try again when it is idle.",
  );

const fyiOf = (words: string): Delivery => ({
  ...wakeOf(words),
  kind: "fyi",
  goes: "after",
});

const owned = ({
  hasOpening,
  world,
  tendy,
  running,
  on,
  can,
  limits,
  attached,
  ready,
  holding,
  callOf,
  life,
  owner,
  heldAt,
  readPending,
  tell,
  touched,
  appended,
  grew,
  launch,
  end,
  report,
  names,
  timed,
  heldNext,
  measured,
}: Parts): Owned => {
  const { clock, files } = world;
  const items = assembler(callOf, clock);
  let loaded = false;
  let queue: Delivery[] = [];
  let fyis: Delivery[] = [];
  let unread: Delivery[] = [];
  let owed: ((back: readonly Returned[]) => void) | null = null;
  let givenBack: Delivery[] = [];
  let stopped = false;
  let notice: Notice = NO_NOTICE;
  let putBack: PutBack | null = null;
  let unseen: Unseen | null = null;
  /** What the program has with the screen in it, and the person took that back since. */
  const takenBack = new WeakSet<Delivery>();
  let kept = "";
  let forStorage: PendingHeld["forStorage"];
  let turn: Live | null = null;
  /** What was steered in and not read by the end of its run. The program may begin a run for it yet. */
  let late: readonly Asked[] = [];
  const askedAgain = new WeakMap<Delivery, readonly Asked[]>();
  let draining: Draining | null = null;
  let continuing: Delivery | null = null;
  // Stop interrupts immediately, but its queue edits wait for the current
  // job. Even a dispatch entered *after* that interrupt (e.g. on finish)
  // must leave the words for the pending Stop.
  let stops = 0;
  let stoppedThrough = 0;
  let lastPersonStop = 0;
  let delivering = 0;
  let gone = false;
  let rested = false;
  let stalled = false;
  let closing = false;
  let compacting = false;
  let compactingIdle = false;
  let compactionAsked = false;
  let armed: string | null = null;
  let carrying: string | null = null;
  let commands: readonly ProgramCommand[] = [];
  let switching: Switching | null = null;
  let retiring: Retiring | null = null;
  let writing: Writing | null = null;
  let heard = clock.now();
  let silence: unknown = null;
  let steering: SayId | null = null;
  let shownQueue = queuedText([]);
  let inTurn = new Map<SayId, LetterFrom>();
  let afterTurn = new Map<SayId, LetterFrom>();
  let background: BackgroundWork = "none";
  let recheck: unknown = null;
  let opening = false;
  let pacedAt: number | null = null;
  /** The files the turn in progress knows are on their way. */
  let toldOf: ReadonlySet<string> = new Set();
  let cacheUntil: number | null = null;
  let idle: unknown = null;

  const afterNow = (): After => {
    if (queue.length > 0) return "queued";
    return background === "running" ? "background" : "nothing";
  };

  const unage = (): void => {
    if (recheck !== null) clock.clearTimeout(recheck);
    recheck = null;
  };

  const age = (): void => {
    unage();
    recheck = clock.setTimeout(() => {
      recheck = null;
      if (rested || gone) return;
      age();
      void running.recheckBackground().catch(programError);
    }, BACKGROUND_RECHECK_MS);
  };

  const backgroundIs = (work: BackgroundWork): void => {
    if (background === work) return;
    background = work;
    if (work === "running" && !life.aborted) age();
    else unage();
    tell(tendy, { kind: "background", work });
  };

  const took = (delivery: Delivery, mode: Mode): void => {
    if (delivery.id === null || delivery.kind !== "mail") return;
    const into = mode === "queue" ? afterTurn : inTurn;
    into.set(delivery.id, letterFrom(delivery.by, shownOf(delivery).about));
  };

  const mailHeld = (): readonly LetterFrom[] => {
    const waits = new Set([...queue, ...unread].map((one) => one.id));
    return [...inTurn].flatMap(([id, from]) => (waits.has(id) ? [] : [from]));
  };

  const leaveTurn = (live: Live): Pick<Ended, "mail" | "goesOn"> => {
    const mail = mailHeld();
    const goesOn =
      !live.interrupted && !gone && (armed !== null || queue.some(goesOnWith));
    if (live.of === "work" && !goesOn && !life.aborted) {
      const undecided = new Set(unread.map((one) => one.id));
      inTurn = new Map([
        ...[...inTurn].filter(([id]) => undecided.has(id)),
        ...afterTurn,
      ]);
      afterTurn = new Map();
    }
    return { mail, goesOn };
  };

  const { run } = owner;

  const otherHold = (): HeldWhy | null => {
    if (holding.forking(tendy)) return "forking";
    if (gone) return "ended";
    if (compacting) return "compacting";
    if (switching !== null) return "switching";
    if (draining !== null || (turn !== null && turn.aborted)) return "stopping";
    if (turn === null && stopped) return "stopped";
    if (turn === null && holding.signedOut(on)) return "signedOut";
    return null;
  };

  const holdNow = (): HeldWhy | null =>
    otherHold() ?? (turn === null && pacedAt !== null ? "paced" : null);

  const heldForPace = () => {
    let gate: ReturnType<Holding["paced"]> | undefined;
    return (delivery: Delivery): boolean => {
      gate ??= holding.paced(tendy);
      if (!(typeof gate === "function" ? gate(delivery) : gate)) return false;
      pacedAt ??= heldNext();
      return true;
    };
  };

  const heldForSignIn = (): boolean => {
    if (!holding.signedOut(on)) return false;
    if (queue.length > 0) tell(tendy, WORDS_HELD);
    return true;
  };

  const toSendAgain = (delivery: Delivery): readonly Delivery[] => {
    if (tellsOfComing(delivery)) return [];
    return takenBack.has(delivery) ? unscreened(delivery) : [delivery];
  };

  const asksOf = (delivery: Delivery): readonly Asked[] => {
    if (isAnFyi(delivery) || tellsOfComing(delivery)) return [];
    return (
      askedAgain.get(delivery) ?? [
        {
          words: joined(toSendAgain(delivery).map((one) => one.words)),
          unscreened: joined(unscreened(delivery).map((one) => one.words)),
          isBegun: false,
          refusals: 0,
        },
      ]
    );
  };

  const refuse = (asks: readonly Asked[]): void => {
    const added = asks.filter((one) => !owner.refused.includes(one));
    for (const one of added) one.refusals += 1;
    owner.refused = [...owner.refused, ...added];
  };

  const handBack = (words: Delivery, { fyis, notice }: Given): void => {
    queue = [words, ...queue];
    putBack = { words, fyis, notice };
  };

  const waitsNow = (): SayWaits => {
    const why = holdNow();
    return why === null
      ? { kind: "queued" }
      : { kind: "held", waitsFor: holding.waitsFor(tendy, why) };
  };

  const showQueue = (): void => {
    const queued = [
      ...unread.flatMap((delivery) => sayOf(delivery, STEERING)),
      ...queuedOf(queue, steering, waitsNow()),
      ...fyis.flatMap((delivery) => sayOf(delivery, FYI_WAITS)),
    ];
    const text = queuedText(queued);
    if (text === shownQueue) return;
    shownQueue = text;
    grew(tendy, [{ kind: "queued", queued }]);
  };

  const snapshot = (): Held => ({
    stopped,
    words: [
      ...unread
        .filter((delivery) => !isAnFyi(delivery))
        .flatMap(toSendAgain)
        .map(handedBeforeRestart),
      ...queue,
    ],
    notice,
    keep: armed,
    fyis: [...unread.filter(isAnFyi), ...fyis],
    putBack,
    reading: [...inTurn, ...afterTurn].map(([id, from]) => ({ id, from })),
    unseen,
  });
  // If the warning itself cannot be appended, later metadata or program
  // events must not overwrite the only durable evidence of handoff.
  const unrecorded = new Map<SayId, Delivery>();
  const fenced = (giving: readonly Delivery[]) =>
    dispatchFence(
      snapshot(),
      unrecorded.size ? [...unrecorded.values(), ...giving] : giving,
    );
  const keep = async (): Promise<void> => {
    showQueue();
    const now = fenced(unread);
    const text = heldText(now);
    if (!loaded || text === kept) return;
    // A refusal can come after replacement. Do not skip a later repair
    // merely because its contents match the last acknowledged snapshot.
    kept = "";
    const saved = forStorage?.(now) ?? now;
    await writeHeld(files, heldAt, saved);
    if (saved === now) forStorage = undefined;
    kept = text;
  };

  // Known from here on, so no call answered while a program still takes it tells it too.
  const takeUntold = (): Delivery | null => {
    const coming = attached.onTheirWay(tendy);
    const words = comingWords(coming);
    if (writing !== null || words === null) return null;
    // One line for a share, though its files set out one after another.
    if (coming.some((one) => toldOf.has(comingAs(one)))) return null;
    toldOf = new Set([...toldOf, ...coming.map(comingAs)]);
    return tellingOf(words);
  };

  const steerComing = async (): Promise<void> => {
    if (!steersNow()) return;
    const before = toldOf;
    const telling = takeUntold();
    if (telling === null) return;
    const answer = await sendInto(telling, "steer");
    if (answer.kind !== "taken") toldOf = before;
  };

  const job = <T>(work: () => Promise<T>, stopping?: number): Promise<T> =>
    run(async () => {
      // A failed recovery must not let the next job run against an empty
      // queue and overwrite the only remaining evidence of a handoff.
      try {
        await loadOnce();
      } finally {
        // A failed read still ends this Stop's place in the serial queue.
        // The next successful read respects the person's pause.
        if (stopping !== undefined) stoppedThrough = stopping;
      }
      const answer = await work();
      await steerComing();
      await keep();
      return answer;
    });

  const keepRows = async (
    rows: readonly Kept[],
    items: readonly (string | null)[],
  ): Promise<void> => {
    appended(tendy, await owner.transcript.keep(rows), items);
  };

  const write = (rows: readonly TurnRow[]): Promise<void> =>
    keepRows(
      rows.map((row) => ({ row, wholes: [] })),
      rows.map(() => null),
    );

  const move = async (steps: readonly Moved[]): Promise<void> => {
    grew(
      tendy,
      steps.flatMap((step): LiveChange[] => {
        if (step.kind === "opened")
          return [{ kind: "opened", open: step.open }];
        if (step.kind === "grew")
          return [{ kind: "grew", item: step.item, grown: step.grown }];
        return [];
      }),
    );
    const closed = steps.flatMap((step) => (step.kind === "row" ? [step] : []));
    for (const step of closed)
      if (writing !== null && step.row.kind === "agent")
        writing.words.push(step.row.words);
    await keepRows(
      closed.map((step) => ({ row: step.row, wholes: step.wholes })),
      closed.map((step) => step.item),
    );
  };

  const noted = (error: unknown): Promise<void> =>
    run(() =>
      write([
        {
          kind: "note",
          words: "Tend could not keep part of this conversation.",
          detail: String(error),
        },
      ]),
    ).then(
      () => undefined,
      () => undefined,
    );

  const programError = (error: unknown) =>
    life.aborted ? undefined : noted(error);

  const whileRunning = async <T>(
    ask: () => Promise<T>,
    refusal: NoInfer<T>,
  ): Promise<T> => {
    if (life.aborted) return refusal;
    const cut = Promise.withResolvers<T>();
    const stopped = () => cut.resolve(refusal);
    life.addEventListener("abort", stopped, { once: true });
    try {
      return await Promise.race([ask(), cut.promise]);
    } finally {
      life.removeEventListener("abort", stopped);
    }
  };

  const quiet = (): void => {
    if (silence !== null) clock.clearTimeout(silence);
    silence = null;
  };

  const settledNow = (): boolean =>
    !rested &&
    !gone &&
    turn === null &&
    draining === null &&
    !closing &&
    !compacting &&
    switching === null &&
    retiring === null &&
    writing === null &&
    delivering === 0 &&
    queue.length === 0;

  const contextNow = (): number =>
    owner.facts.find((fact) => fact.id === CONTEXT_FACT)?.gauge?.used ?? 0;

  const unidle = (): void => {
    if (idle !== null) clock.clearTimeout(idle);
    idle = null;
  };

  const idleAfter = (live: Live): void => {
    unidle();
    if (life.aborted) return;
    const until = cacheUntil;
    const at =
      live.of !== "work" ||
      live.aborted ||
      !can.compact ||
      until === null ||
      !settledNow()
        ? null
        : idleCompactionAt(until, contextNow(), clock.now());
    if (at === null) return;
    idle = clock.setTimeout(() => {
      idle = null;
      void job(async () => {
        if (
          cacheUntil !== until ||
          !settledNow() ||
          stopped ||
          background !== "none" ||
          holding.forking(tendy) ||
          holding.signedOut(on)
        )
          return;
        compactingIdle = (await compactNow()) === null;
        if (!compactingIdle) return;
        cacheUntil = null;
        touched();
      }).catch(noted);
    }, at - clock.now());
  };

  const ungrace = (live: Live): void => {
    if (live.grace !== null) clock.clearTimeout(live.grace);
    live.grace = null;
  };

  const intoTurn = (): Mode | null => {
    if (holding.forking(tendy)) return null;
    if (items.programIdle()) return "prompt";
    if (can.steer) return "steer";
    if (can.queue) return "queue";
    return null;
  };

  const settleWarning = (): void => {
    const warned = owner.warning;
    if (warned === null) return;
    owner.warning = warned.fresh ? { ...warned, fresh: false } : null;
  };

  const edgeAfter = (live: Live): readonly TurnRow[] => {
    if (life.aborted || (gone && !live.aborted)) return [];
    return [
      edgeOf(live.of === "work" && live.interrupted ? "stopped" : "ended"),
    ];
  };

  const restTurn = async (): Promise<void> => {
    const live = turn;
    const left = items.rest(
      live?.aborted === true ? { kind: "stopped" } : { kind: "whole" },
    );
    turn = null;
    const cutForMove = live?.cut === true && !live.interrupted && !gone;
    const overtaken =
      cutForMove && isOvertaken(live) ? (live.given?.delivery ?? null) : null;
    if (cutForMove && overtaken === null)
      continuing = tellToCarryOn(CARRY_ON_AFTER_MOVE);
    const verdictOwed = live?.aborted === true && live.interrupted && !gone;
    // Neither exit nor interruption proves that a steer was unread.
    // A person's Stop has its own drain and returns unanswered drafts.
    const interrupted = !verdictOwed && (live?.aborted === true || gone);
    const unstarted =
      live !== null && gone && !live.seen && !live.aborted ? live.given : null;
    const lostWords = unstarted?.delivery ?? null;
    const pending = interrupted ? unread.filter(identified) : [];
    if (pending.length) unread = unread.filter((one) => !identified(one));
    if (interrupted) unreadBack();
    const uncertain = lostWords !== null && identified(lostWords);
    if (uncertain) pending.unshift(lostWords);
    const waits = lostWords !== null && !uncertain && fromSomeone(lostWords);
    if (unstarted !== null && waits && !unstarted.again)
      handBack(lostWords, unstarted);
    if (live !== null && live.given !== null && writing === null) {
      if (unstarted !== null && waits) unseen = unstarted.before;
      if (uncertain && unseen) unseen = withoutPeople(unseen);
      if (live.aborted || !gone) unseen = null;
      if (overtaken !== null) {
        handBack(overtaken, live.given);
        unseen = live.given.before;
      }
    }
    if (pending.length) await uncertainHandoff(pending, live);
    if (!verdictOwed && live?.aborted !== true && !gone) {
      late = unread.flatMap(asksOf);
      if (live?.refusal === "last") refuse([...live.asked, ...late]);
      await writeUnread(live);
    }
    const leaving = live === null ? null : leaveTurn(live);
    quiet();
    stalled = false;
    if (live !== null) {
      ungrace(live);
      settleWarning();
    }
    closing = live !== null;
    try {
      await move(left);
      if (live !== null) {
        const lost: readonly TurnRow[] =
          unstarted?.again === true && !uncertain
            ? [
                {
                  kind: "note",
                  words: NEVER_READ,
                  detail: lostWords?.words ?? null,
                },
              ]
            : [];
        const closed = [
          ...(live.aborted && !cutForMove ? [STOPPED_NOTE] : []),
          ...lost,
          ...edgeAfter(live),
        ];
        if (closed.length > 0) await write(closed);
      }
    } finally {
      closing = false;
    }
    if (live !== null) wrote(live.aborted ? STOPPED_WRITING : null);
    if (live !== null && leaving !== null && !life.aborted)
      tell(tendy, {
        kind: "ended",
        ...(gone &&
        !running.endedByTend?.aborted &&
        !live.aborted &&
        live.of === "work" &&
        (uncertain || unstarted?.again || live.seen)
          ? {
              programIssue: uncertain
                ? "The program exited with delivery uncertain. Check the conversation before sending anything again."
                : unstarted?.again
                  ? NEVER_READ
                  : "The program exited before the turn finished.",
            }
          : {}),
        of: live.of,
        how: (live.aborted && !cutForMove) || gone ? "stopped" : "itself",
        on,
        begun: live.begun,
        after: afterNow(),
        ...leaving,
      });
    await dispatch();
    if (live !== null) idleAfter(live);
  };

  const wrote = (stoppedOr: Written | null): void => {
    const was = writing;
    if (was === null) return;
    writing = null;
    was.done(
      stoppedOr ?? { kind: "wrote", words: was.words.join("\n\n").trim() },
    );
  };

  const restIfStoppedAndOver = async (): Promise<void> => {
    if (turn?.aborted === true && (turn.interrupted || items.programIdle()))
      await restTurn();
  };

  const endRun = (): void => {
    unreadBack();
    end(tendy, [...queue]);
  };

  const outlasted = (was: Draining): void => {
    if (rested || draining !== was) return;
    draining = ENDING;
    settleStop();
    endRun();
  };

  const drain = (): void => {
    if (draining !== null) return;
    if (life.aborted || items.programIdle()) return settleStop();
    const grace = clock.setTimeout(() => {
      void job(async () => outlasted(was)).catch(noted);
    }, STOP_GRACE_MS);
    const was: Draining = { kind: "waiting", grace };
    draining = was;
    if (!compacting) return;
    compacting = false;
    compactingIdle = false;
    touched();
  };

  const drained = async (event: ProgramEvent): Promise<void> => {
    const was = draining;
    if (was === null) return;
    minded(event);
    if (event.kind === "steered-in") await readIn();
    if (event.kind === "context-reset")
      await keepRows([compacted(event.summary)], [null]);
    if (
      event.kind !== "exited" &&
      (event.kind !== "turn-ended" || was.kind === "ending")
    )
      return;
    draining = null;
    if (was.kind === "waiting") clock.clearTimeout(was.grace);
    settleStop();
    if (was.kind === "waiting" && gone) endRun();
    await dispatch();
  };

  const graced = (live: Live): void => {
    if (life.aborted || live.grace !== null) return;
    live.grace = clock.setTimeout(() => {
      live.grace = null;
      void job(async () => {
        if (turn !== live) return;
        void running.stop().catch(programError);
        await restTurn();
      }).catch(noted);
    }, STOP_GRACE_MS);
  };

  const interrupt = (live: Live, byPerson: boolean): void => {
    void running.stop().catch(programError);
    unseen = null;
    live.aborted = true;
    live.interrupted = byPerson;
    if (live.interrupted) drain();
    else graced(live);
  };

  const cutForSwitch = (): void => {
    const live = turn;
    if (
      live === null ||
      live.aborted ||
      live.of !== "work" ||
      writing !== null ||
      retiring !== null ||
      switching?.at !== "afterToolCall" ||
      switching.begun
    )
      return;
    live.cut = true;
    interrupt(live, false);
  };

  const onSilence = (): void => {
    silence = null;
    void job(async () => {
      const live = turn;
      if (live === null || stalled) return;
      const silentFor = clock.now() - heard;
      if (silentFor < STALL_SILENCE_MS) {
        listenFrom(heard);
        return;
      }
      stalled = true;
      tell(tendy, { kind: "stalled", silentForMs: silentFor });
      if (!live.aborted && !compacting) await steerWaiting();
    }).catch(noted);
  };

  const listenFrom = (since: number): void => {
    quiet();
    if (life.aborted) return;
    silence = clock.setTimeout(
      onSilence,
      Math.max(0, since + STALL_SILENCE_MS - clock.now()),
    );
  };

  const listen = (): void => {
    heard = clock.now();
    if (stalled) {
      stalled = false;
      tell(tendy, { kind: "working" });
    }
    listenFrom(heard);
  };

  const uncertainHandoff = async (
    affected: readonly (Delivery & { id: SayId })[],
    ending: Live | null = null,
  ) => {
    // Interrupting a live program must not requeue its other pending
    // steers for automatic replay. A person's Stop already owns its drain.
    const deliveries =
      turn === null ? affected : [...affected, ...unread.filter(identified)];
    if (turn !== null) unread = unread.filter((one) => !identified(one));
    // A batch can tear between people. Pin every ID before touching either
    // file. The restart reader reconciles any complete prefix by ID.
    stopped = true;
    // Revoke earlier tool admissions, sends and pending share completions.
    // A Stop already in the serial queue owns its generation until it runs.
    owner.stops += 1;
    if (stops === stoppedThrough) {
      stops += 1;
      stoppedThrough = stops;
    }
    for (const giving of deliveries) {
      unrecorded.set(giving.id, giving);
      queue = queue.filter((w) => !isSay(giving.id)(w));
      if (putBack?.words.id === giving.id) putBack = null;
      owner.says.set(
        giving.id,
        Promise.resolve(refused({ kind: "unreachable" }, LOST_RECEIPT)),
      );
    }
    if (turn !== null) interrupt(turn, true);
    if (ending !== null) {
      // restTurn owns the terminal edge even if the last batch failed.
      ending.aborted = true;
      ending.interrupted = true;
    }
    try {
      // On exit, the opening may be older than the normal resend window.
      // Fence it before appending the warning and closing the turn.
      if (gone) await keep();
      const recent = gone
        ? await owner.transcript.rows()
        : await owner.transcript.last(SAYS_KEPT);
      await write([
        ...deliveries.flatMap((giving): TurnRow[] => [
          ...(saidAlready(recent, giving.id) ? [] : said(giving)),
          {
            kind: "note",
            words: LOST_RECEIPT,
            detail: { deliveryUnconfirmed: giving.id },
          },
        ]),
        ...(turn === null && ending === null && draining === null
          ? [edgeOf("stopped")]
          : []),
      ]);
    } finally {
      await restIfStoppedAndOver();
    }
    for (const giving of deliveries) unrecorded.delete(giving.id);
  };

  const recordTaken = async (
    taken: readonly Delivery[],
    ending: Live | null = null,
  ): Promise<boolean> => {
    try {
      await write(taken.flatMap(said));
      return true;
    } catch (error) {
      const people = taken.filter(identified);
      if (!people.length) throw error;
      await uncertainHandoff(people, ending);
      return false;
    }
  };

  const given = async (
    text: string,
    files: readonly KeptFile[],
    pointed: readonly string[],
    mode: Mode,
    giving: Delivery,
  ): Promise<Handoff> => {
    const ready =
      files.length === 0 ? null : await attached.prepare(tendy, files);
    if (
      identified(giving) &&
      ready?.kind !== "refused" &&
      stops === stoppedThrough
    ) {
      kept = "";
      await writeHeld(world.files, heldAt, fenced([...unread, giving]));
    }
    // The adapter may act as soon as deliver is called. Check after all
    // preparation, with no await between this check and the handoff.
    if (stops !== stoppedThrough) return { kind: "busy" };
    if (ready?.kind === "refused") return ready;
    if (holding.providerChanged?.(tendy, on)) return { kind: "busy" };
    const delivery: ProgramDelivery = {
      text,
      mode,
      attachments: ready?.attachments ?? [],
      pointed,
    };
    try {
      const result = await whileRunning(() => running.deliver(delivery), {
        kind: "gone",
      });
      // A known exit is refused before dispatch. Inside the adapter,
      // "gone" can also mean a pipe write lost its acknowledgement.
      if (
        !identified(giving) ||
        (!life.aborted && (result.kind !== "gone" || result.beforeSend))
      )
        return result;
    } catch (error) {
      if (!identified(giving)) throw error;
    }
    if (!life.aborted) {
      await uncertainHandoff([giving]);
      return { kind: "uncertain" };
    }
    // Shutdown raced the adapter. Leave the durable handoff in place
    // instead of saving the ordinary queued snapshot on our way out.
    loaded = false;
    return { kind: "uncertain" };
  };

  const sendInto = async (delivery: Delivery, mode: Mode): Promise<Handoff> => {
    const answer = await given(
      delivery.words,
      delivery.files,
      delivery.pointed,
      mode,
      delivery,
    );
    if (answer.kind !== "taken") return answer;
    const queuedAt = queue.indexOf(delivery);
    if (queuedAt !== -1) queue.splice(queuedAt, 1);
    if (mode === "prompt") items.prompted();
    if (mode === "prompt") givenBack = [];
    took(delivery, mode);
    if (mode === "steer") unread.push(delivery);
    if (mode === "steer") showQueue();
    else if (!(await recordTaken([delivery]))) return { kind: "uncertain" };
    return answer;
  };

  const readIn = async (): Promise<void> => {
    const steered = unread.shift();
    const next = steered ?? givenBack.shift();
    if (next === undefined) return;
    if (steered !== undefined && turn !== null)
      turn.asked = [...turn.asked, ...asksOf(steered)];
    showQueue();
    await recordTaken([next]);
  };

  const writeUnread = async (ending: Live | null): Promise<void> => {
    const left = unread;
    unread = [];
    if (left.length === 0) return;
    showQueue();
    await recordTaken(left, ending);
  };

  const unreadBack = (): void => {
    fyis = [...unread.filter(isAnFyi), ...fyis];
    queue = [
      ...unread.filter((delivery) => !isAnFyi(delivery)).flatMap(toSendAgain),
      ...queue,
    ];
    unread = [];
  };

  const settleStop = (): void => {
    const waiting = owed;
    owed = null;
    const back = waiting === null ? [] : unread.filter(isPersonsWords);
    unread = unread.filter((delivery) => !back.includes(delivery));
    givenBack = back;
    unreadBack();
    showQueue();
    waiting?.(back.map(returnedOf));
  };

  const owe = (): Promise<readonly Returned[]> => {
    if (owed !== null) return NOTHING_BACK;
    const back = Promise.withResolvers<readonly Returned[]>();
    owed = back.resolve;
    return back.promise;
  };

  const steerWaiting = async (mode = intoTurn()): Promise<boolean> => {
    for (const next of queue.filter(goesNow)) {
      if (mode === null) return false;
      const answer = await sendInto(next, mode);
      if (answer.kind !== "taken") return false;
    }
    return true;
  };

  const waiting = (): Delivered =>
    holding.forking(tendy) ? held("forking") : QUEUED;

  const into = async (
    delivery: Delivery,
    selected?: Mode,
  ): Promise<Delivered> => {
    if (!goesNow(delivery)) {
      queue.push(delivery);
      return waiting();
    }
    const mode = selected ?? intoTurn();
    if (mode === null || !(await steerWaiting(mode))) {
      queue.push(delivery);
      return waiting();
    }
    const answer = await sendInto(delivery, mode);
    if (answer.kind === "taken") return mode === "queue" ? QUEUED : STEERED;
    if (answer.kind === "busy" || answer.kind === "unsupported") {
      queue.push(delivery);
      return QUEUED;
    }
    return refusedBy(answer);
  };

  const handedOff = async (
    handOff: HandOff,
    asked: readonly (SayId | null)[],
  ): Promise<string> => {
    const file = `${handOff.folder}/${HISTORY_FILE}`;
    if (handOff.why.kind === "written") return writtenText(handOff.why);
    const made = handOffText(
      (await owner.transcript.rows()).filter(
        (row) =>
          row.kind !== "person" || row.id === null || !asked.includes(row.id),
      ),
      handOff.why,
      file,
      HAND_OFF_BYTES,
    );
    if (made.whole !== null)
      await files.writePrivate(file, new TextEncoder().encode(made.whole));
    return made.text;
  };

  const begin = async (
    delivery: Delivery,
    since: number,
    purpose: "work" | "handoff",
  ): Promise<Delivered> => {
    opening = true;
    try {
      return await opened(delivery, since, purpose);
    } finally {
      opening = false;
    }
  };

  const opened = async (
    delivery: Delivery,
    since: number,
    purpose: "work" | "handoff",
  ): Promise<Delivered> => {
    const told = notice;
    const reading = fyis;
    const before = putBack;
    const again = before !== null && sameWords(before.words, delivery);
    const carried =
      before !== null &&
      (again || !queue.some((one) => sameWords(before.words, one)))
        ? before
        : null;
    const handOff =
      told.handOff ?? carried?.notice.handOff ?? unseen?.notice.handOff ?? null;
    const lead =
      handOff === null
        ? []
        : [
            await handedOff(handOff, [
              ...(again ? [delivery.id] : []),
              ...(unseen?.words.map((one) => one.id) ?? []),
            ]),
          ];
    const lost =
      unseen === null || purpose === "handoff"
        ? null
        : {
            ...unseen,
            words: unseen.words.filter(
              (one) => stillDue(one) && !sameWords(one, delivery),
            ),
          };
    const lostFiles = lost?.words.flatMap((one) => one.files) ?? [];
    const readied = await ready(tendy);
    if (retiring !== null) {
      if (purpose === "handoff")
        return refused({ kind: "invalid" }, UNSETTLED_CONTINUE);
      if (!queue.includes(delivery)) queue.unshift(delivery);
      return QUEUED;
    }
    const rode =
      carried === null
        ? []
        : [
            ...(carried.notice.words === null ? [] : [carried.notice.words]),
            ...carried.fyis.map((one) => one.words),
          ];
    const coming = purpose === "handoff" ? [] : attached.onTheirWay(tendy);
    const comingSaid = comingWords(coming);
    const tendSaid = [
      ...(told.words === null ? [] : [told.words]),
      ...(readied === null ? [] : [readied]),
      ...(comingSaid === null ? [] : [comingSaid]),
    ];
    const saidIn = (one: Unseen | null): readonly string[] =>
      one === null
        ? []
        : [
            ...(one.notice.words === null ? [] : [one.notice.words]),
            ...[...one.fyis, ...one.words].map((each) => each.words),
          ];
    const lostSaid = saidIn(lost);
    const lostWith = (files: "files" | "no files"): readonly string[] =>
      lostSaid.length === 0
        ? []
        : [
            GIVEN_AGAIN,
            ...lostSaid,
            ...(files === "no files" ? [FILES_GONE] : []),
          ];
    const asking = (files: "files" | "no files"): Promise<Handoff> =>
      given(
        [
          ...lead,
          ...rode,
          ...tendSaid,
          ...reading.map((one) => one.words),
          ...lostWith(files),
          delivery.words,
        ].join("\n\n"),
        [...(files === "files" ? lostFiles : []), ...delivery.files],
        [
          ...(lost?.words.flatMap((one) => one.pointed) ?? []),
          ...delivery.pointed,
        ],
        "prompt",
        delivery,
      );
    const whole = await asking("files");
    const answer =
      whole.kind === "refused" && lostFiles.length > 0
        ? await asking("no files")
        : whole;
    if (answer.kind === "busy") {
      if (purpose === "handoff")
        return refused({ kind: "invalid" }, UNSETTLED_CONTINUE);
      if (!queue.includes(delivery)) queue.unshift(delivery);
      return QUEUED;
    }
    if (answer.kind !== "taken") return refusedBy(answer);
    const queuedAt = queue.indexOf(delivery);
    if (queuedAt !== -1) queue.splice(queuedAt, 1);
    if (notice === told) notice = NO_NOTICE;
    if (carried !== null) putBack = null;
    toldOf = new Set(coming.map(comingAs));
    fyis = fyis.filter((one) => !reading.includes(one));
    took(delivery, "prompt");
    const givenNow = {
      fyis: [...(carried?.fyis ?? []), ...reading],
      notice: {
        handOff,
        words: joined([carried?.notice.words ?? null, told.words]),
      },
    };
    if (purpose === "work")
      unseen = {
        words: [
          ...(lost?.words ?? []),
          ...(isContinue(delivery) ? [] : [delivery]),
        ],
        fyis: [...(lost?.fyis ?? []), ...givenNow.fyis],
        notice: {
          handOff,
          words: joined([lost?.notice.words ?? null, givenNow.notice.words]),
        },
      };
    const live: Live = {
      of: "work",
      begun: delivery.by,
      asked:
        purpose === "handoff"
          ? []
          : [
              {
                words: joined(lostSaid),
                unscreened: joined(saidIn(unscreenedIn(lost))),
                isBegun: false,
                refusals: 0,
              },
              ...asksOf(delivery),
            ],
      own: false,
      refusal: "none",
      aborted: false,
      interrupted: false,
      cut: false,
      seen: false,
      unanswered: isPerson(delivery) ? returnedOf(delivery) : null,
      grace: null,
      given: {
        delivery,
        ...givenNow,
        again,
        before: lost,
      },
    };
    compactionAsked = false;
    turn = live;
    unidle();
    if (!isSentByPerson(delivery)) pacedAt = null;
    tell(tendy, { kind: "started", of: live.of, begun: live.begun });
    listen();
    showQueue();
    const openingRows: readonly TurnRow[] = [
      OPENED,
      ...tendSaid.map(
        (words) =>
          ({
            kind: "mail",
            from: TEND_HAND,
            words,
            about: ABOUT_NOTHING,
          }) as const,
      ),
      ...reading.flatMap(said),
      ...(again || isAskedAgain(delivery) ? [] : said(delivery)),
    ];
    // The serial job owns both writes even if one fails. A delayed held
    // replacement must never overtake a later Stop's acknowledged pause.
    try {
      const writes = await Promise.allSettled([keep(), write(openingRows)]);
      for (const result of writes)
        if (result.status === "rejected") throw result.reason;
    } catch (error) {
      // The provider already accepted these words. Losing the append must
      // not let a retry enter again even after the program signals a start.
      if (identified(delivery) && !life.aborted) {
        const recent = await owner.transcript.last(SAYS_KEPT).catch(() => []);
        if (!saidAlready(recent, delivery.id)) {
          await uncertainHandoff([delivery]);
          await keep();
        }
      }
      throw error;
    }
    if (since < stops && !live.aborted) {
      // A later peer Stop cannot undo a person's interruption of this send.
      interrupt(live, since < lastPersonStop);
    }
    await restIfStoppedAndOver();
    return STARTED;
  };

  const beginSwitch = (asked: Switching): void => {
    asked.begun = true;
    owner.moving = true;
    owner.handed = null;
    owner.afterMove = [];
    void launch(tendy, asked.to, asked.handover)
      .catch((error: unknown) => String(error))
      .then((why) => (life.aborted ? undefined : job(() => landed(asked, why))))
      .catch(noted);
  };

  const landed = async (
    asked: Switching,
    why: string | null,
  ): Promise<void> => {
    if (switching === asked) switching = null;
    owner.moving = false;
    if (why === null) {
      tell(tendy, { kind: "switched", route: asked.to });
      asked.answer(null);
      owner.current?.carry();
      return;
    }
    owner.handed = null;
    await write([
      {
        kind: "note",
        words: `Tend could not move this conversation to ${routeWords(asked.to, names())}, so it stays where it was: ${why}.`,
        detail: null,
      },
    ]);
    asked.answer({ kind: { kind: "unreachable" }, why });
    await dispatch();
  };

  const retired = (held: readonly Delivery[]): void => {
    const asked = retiring;
    if (asked === null) return;
    retiring = null;
    if (switching !== null && !switching.begun)
      switching.answer({
        kind: { kind: "gone" },
        why: `${tendy}'s conversation was retired before it moved`,
      });
    switching = null;
    rested = true;
    unidle();
    if (owner.current?.conversation === conversation) owner.current = null;
    asked.resolve(held);
  };

  const stillDue = (delivery: Delivery): boolean =>
    delivery.reminder == null || holding.reminded(tendy, delivery.reminder);

  const dispatch = async (): Promise<void> => {
    if (stops !== stoppedThrough) return;
    const action = dispatchAction({
      rested,
      compacting,
      active: turn !== null,
      draining: draining !== null,
      retiring: retiring !== null,
      switching,
      stopped,
      gone,
      forking: () => holding.forking(tendy),
      signedOut: heldForSignIn,
      armed: armed !== null,
    });
    if (action === "wait") return;
    if (action === "retire") return retired([...queue]);
    if (action === "switch") return beginSwitch(switching!);
    if (action === "compact") return compactArmed(armed!);
    const pick = nextQueued(queue, stillDue, isSentByPerson);
    queue = pick.queue;
    const at = pick.at(heldForPace());
    if (at >= 0) return takeNext(at);
  };

  const takeNext = async (at: number): Promise<void> => {
    const next = queue[at];
    if (!next) throw Error("Unknown queued delivery");
    // Keep the entry queued through preparation and the durable handoff.
    // A failed write must not shrink the live queue either.
    await begin(next, stoppedThrough, "work");
  };

  const delivered = async (
    delivery: Delivery,
    since: number,
  ): Promise<Delivered> => {
    if (rested)
      return refused({ kind: "gone" }, `${tendy}'s conversation is resting`);
    if (!stillDue(delivery)) return QUEUED;
    if (gone)
      return refused({ kind: "gone" }, "the conversation's program has ended");
    const before = since < stops;
    const overLimits = limitsRefusal(delivery.files, limits);
    if (overLimits !== null) return refused({ kind: "invalid" }, overLimits);
    if (isSight(delivery) && queue.some(isSight)) {
      queue = queue.filter((one) => !isSight(one));
      showQueue();
    }
    if (isPerson(delivery)) {
      if (!before) stopped = false;
      tell(tendy, {
        kind: "person-said",
        how: delivery.pressed === null ? "typed" : "pressed",
      });
    }
    if (stops !== stoppedThrough) {
      queue.push(delivery);
      return QUEUED;
    }
    if (compacting) {
      queue.push(delivery);
      return held("compacting");
    }
    if (turn === null && switching !== null) {
      queue.push(delivery);
      return held("switching");
    }
    if (turn === null && stopped) {
      queue.push(delivery);
      return held("stopped");
    }
    if (turn === null && holding.signedOut(on)) {
      queue.push(delivery);
      tell(tendy, WORDS_HELD);
      return held("signedOut");
    }
    if (draining !== null) {
      queue.push(delivery);
      return held("stopping");
    }
    if (turn === null && armed !== null && !stopped) {
      queue.push(delivery);
      await dispatch();
      return compacting ? held("compacting") : waiting();
    }
    if (turn === null && !holding.forking(tendy)) {
      if (isSentByPerson(delivery) && pacedAt !== null)
        return begin(delivery, since, "work");
      if (!isSentByPerson(delivery) && heldForPace()(delivery)) {
        queue.push(delivery);
        return held("paced");
      }
    }
    if (turn === null && (queue.length > 0 || holding.forking(tendy))) {
      queue.push(delivery);
      await dispatch();
      return waiting();
    }
    if (turn === null) return begin(delivery, since, "work");
    if (turn.aborted) {
      queue.push(delivery);
      return held("stopping");
    }
    return into(delivery);
  };

  const started = async (isOwn: boolean): Promise<void> => {
    if (turn === null) {
      const of = compactionAsked ? "compaction" : "work";
      const asked = isOwn ? [] : late;
      late = [];
      owner.refused = owner.refused.filter((one) => !asked.includes(one));
      turn = {
        of,
        begun: BY_THE_PROGRAM,
        asked,
        own: of === "work" && asked.length === 0,
        refusal: "none",
        aborted: false,
        interrupted: false,
        cut: false,
        seen: false,
        unanswered: null,
        grace: null,
        given: null,
      };
      toldOf = new Set();
      unidle();
      compactionAsked = false;
      await write([OPENED]);
      tell(tendy, { kind: "started", of, begun: BY_THE_PROGRAM });
    } else turn.own = isOwn;
    if (turn === null || turn.seen) return;
    if (!isOvertaken(turn)) {
      turn.seen = true;
      if (turn.given !== null && writing === null) unseen = null;
    }
    // A requested Stop is already queued behind this event. Let its own
    // job collect the unanswered draft. Only a prior pause owns a late start.
    if (!turn.aborted && stopped) {
      interrupt(turn, true);
    }
  };

  const minded = (event: ProgramEvent): boolean => {
    const over =
      event.kind === "context-reset" ||
      event.kind === "compaction-failed" ||
      (compacting && (event.kind === "turn-ended" || event.kind === "exited"));
    if (event.kind === "exited") {
      gone = true;
      backgroundIs("none");
    }
    if (event.kind === "background") backgroundIs(event.work);
    if (event.kind === "compaction-failed") compactionAsked = false;
    if (event.kind === "compacting") {
      compacting = true;
      tell(tendy, { kind: "compacting" });
    }
    if (over) {
      compacting = false;
      compactingIdle = false;
      carriedOn(event);
      touched();
    }
    if (event.kind === "cache-kept")
      cacheUntil = event.forMs === null ? null : clock.now() + event.forMs;
    if (event.kind === "facts" && event.facts.length > 0) {
      // The model can arrive before the first tokens, ahead of the full usage report.
      const modelOnly =
        event.facts.length === 1 && event.facts[0]?.id === MODEL_FACT;
      owner.facts =
        modelOnly && owner.saidOn !== null && sameRoute(owner.saidOn, on)
          ? [
              ...event.facts,
              ...owner.facts.filter(
                (fact) => fact.id === CONTEXT_FACT || fact.id === "cost",
              ),
            ]
          : event.facts;
      owner.saidOn = on;
      touched();
    }
    if (event.kind === "limit-warning") {
      const reading = {
        window: event.window,
        utilization: event.utilization,
        resets: event.resets,
      };
      owner.warning = { ...reading, fresh: true };
      measured(reading);
      touched();
    }
    if (event.kind === "resumable")
      tell(tendy, { kind: "resumable", token: event.token });
    if (event.kind === "commands") {
      commands = event.commands;
      touched();
    }
    if (event.kind === "ask-taken-back")
      tell(tendy, {
        kind: "ask-taken-back",
        id: event.id,
        because: event.because,
      });
    return over;
  };

  const read = async (event: ProgramEvent): Promise<void> => {
    if (rested) return;
    if (draining !== null) return drained(event);
    if (event.kind === "turn-started" || event.kind === "own-turn-started")
      await started(event.kind === "own-turn-started");
    if (event.kind === "steered-in") await readIn();
    const over = minded(event);
    if (
      turn &&
      ((event.kind === "text-delta" && event.text.length > 0) ||
        event.kind === "tool-input" ||
        event.kind === "tool-output" ||
        event.kind === "tool-edits" ||
        event.kind === "inner-calls" ||
        event.kind === "asked" ||
        (event.kind === "item-opened" &&
          event.what.kind !== "message" &&
          event.what.kind !== "thinking"))
    )
      turn.workStarted = true;
    if (event.kind === "widget") keepWidget(event);
    if (event.kind === "goes-on" && turn !== null) {
      if (!isOvertaken(turn)) {
        turn.asked = [];
        turn.own = false;
      }
      if (turn.refusal === "last") turn.refusal = "earlier";
    }
    if (event.kind === "model-refused") {
      const cutsOffOwn = turn?.own === true && turn.refusal !== "last";
      if (turn !== null) {
        if (!isOvertaken(turn)) refuse(turn.asked);
        turn.refusal = "last";
      }
      tell(tendy, {
        kind: "model-refused",
        refusal: event.refusal,
        said: event.said,
        on,
        ...(turn?.workStarted ? { workStarted: true } : {}),
      });
      if (cutsOffOwn)
        await write([
          {
            kind: "note",
            words: ofItselfCutOff(names().program(on.program)),
            detail: null,
          },
        ]);
    }
    if (event.kind === "asked")
      tell(tendy, { kind: "asked", asked: event.asked });
    if (turn !== null && event.kind === "item-opened" && !isOvertaken(turn)) {
      turn.unanswered = null;
      if (event.what.kind !== "message" && event.what.kind !== "thinking")
        for (const one of turn.asked) one.isBegun = true;
    }
    if (turn !== null) listen();
    const moved = items.read(event);
    await move(moved);
    if (
      moved.some((step) => step.kind === "row" && step.row.kind === "tool") &&
      !items.toolsOpen()
    ) {
      cutForSwitch();
    }
    if (items.resting()) await restTurn();
    if (event.kind === "exited" && !running.endedByTend?.aborted)
      tell(tendy, { kind: "program-exited" });
    await restIfStoppedAndOver();
    if (event.kind === "context-reset")
      await keepRows([compacted(event.summary)], [null]);
    if (over) {
      if (
        (event.kind === "context-reset" ||
          event.kind === "compaction-failed") &&
        turn?.of === "work" &&
        steersNow()
      )
        await steerWaiting();
      else await dispatch();
    }
  };

  const keepWidget = (
    said: Extract<ProgramEvent, { readonly kind: "widget" }>,
  ): void => {
    const kept = keptWidget(owner.widgets, said);
    if (kept.kind === "refused")
      report(`keeping a widget of ${tendy}'s program`, new Error(kept.why));
    if (kept.kind !== "kept") return;
    owner.widgets = kept.widgets;
    touched();
  };

  const stopNow = (by: Hand): Stopping => {
    const person = by.kind === "person";
    const live = turn;
    owner.refused = [];
    late = [];
    const result = withdrawQueued(queue, person, continuing, isPerson);
    const taken = result.taken.map(returnedOf);
    queue = result.queue;
    if (person) stopped = true;
    if (person) continuing = null;
    const back = person && unread.some(isPersonsWords) ? owe() : NOTHING_BACK;
    // Stop also restores an active, unanswered prompt to the composer.
    // Unlike queued words it has already crossed the adapter boundary.
    const unanswered =
      person && live !== null && live.unanswered !== null
        ? [live.unanswered]
        : [];
    if (person || live !== null) unseen = null;
    if (live !== null) {
      live.unanswered = null;
      live.aborted = true;
      live.interrupted = person;
    }
    if (live !== null && person) drain();
    if (live === null && person) settleStop();
    if (live !== null && !person) graced(live);
    tell(tendy, { kind: "stopped", by });
    showQueue();
    return { now: { withdrawn: [...unanswered, ...taken] }, back };
  };

  const steerRefusal = (live: Live | null): string | null => {
    if (live === null) return "No turn is running; it goes as the next turn.";
    if (!can.steer)
      return "This program cannot take a message mid-turn; it goes when the turn ends.";
    if (live.aborted)
      return "The turn is stopping; it goes when the next turn starts.";
    if (compacting)
      return "Wait for the program to finish compacting before steering.";
    if (switching !== null)
      return "The conversation's program is being switched; wait for it to settle before steering.";
    return null;
  };

  const tellToCarryOn = (words: string): Delivery => {
    const wake: Delivery = wakeOf(words);
    queue.unshift(wake);
    return wake;
  };

  const carriedOn = (event: ProgramEvent): void => {
    const keep = carrying;
    carrying = null;
    if (keep === null || event.kind === "exited") return;
    tellToCarryOn(
      event.kind === "compaction-failed"
        ? compactionFailed(keep, FAILED_BY_THE_PROGRAM)
        : carryOnAfter(keep),
    );
  };

  const compactArmed = async (keep: string): Promise<void> => {
    armed = null;
    const answer = await whileRunning(() => running.compact(keep), {
      kind: "gone",
    });
    if (answer.kind === "taken") {
      compacting = true;
      compactionAsked = true;
      carrying = keep;
      return;
    }
    if (answer.kind === "busy") {
      armed = keep;
      return;
    }
    if (answer.kind === "gone") return;
    tellToCarryOn(compactionFailed(keep, faultWords(answer)));
    await dispatch();
  };

  const compactWhenSettled = async (keep: string): Promise<Refusal | null> => {
    if (rested)
      return {
        kind: { kind: "gone" },
        why: `${tendy}'s conversation is resting`,
      };
    if (gone)
      return {
        kind: { kind: "gone" },
        why: "the conversation's program has ended",
      };
    if (!can.compact) return { kind: { kind: "invalid" }, why: CANNOT_COMPACT };
    if (compacting) return { kind: { kind: "invalid" }, why: COMPACTING_NOW };
    armed = keep;
    await write([askedRow(keep)]);
    await dispatch();
    return null;
  };

  const compactRefusal = (): Refusal | null => {
    if (rested)
      return {
        kind: { kind: "gone" },
        why: `${tendy}'s conversation is resting`,
      };
    if (gone)
      return {
        kind: { kind: "gone" },
        why: "the conversation's program has ended",
      };
    if (!can.compact) return { kind: { kind: "invalid" }, why: CANNOT_COMPACT };
    if (
      turn !== null ||
      draining !== null ||
      compacting ||
      switching !== null ||
      delivering > 0
    )
      return { kind: { kind: "invalid" }, why: UNSETTLED_COMPACT };
    return null;
  };

  const compactNow = async (): Promise<Refusal | null> => {
    const why = compactRefusal();
    if (why !== null) return why;
    const answer = await whileRunning(() => running.compact(null), {
      kind: "gone",
    });
    if (answer.kind === "taken") {
      compacting = true;
      compactionAsked = true;
      return null;
    }
    if (answer.kind === "gone")
      return {
        kind: { kind: "gone" },
        why: "the conversation's program has ended",
      };
    if (answer.kind === "busy")
      return { kind: { kind: "invalid" }, why: UNSETTLED_COMPACT };
    return {
      kind: { kind: "invalid" },
      why: `the program refused to compact: ${faultWords(answer)}`,
    };
  };

  const steerOne = async (id: SayId): Promise<Delivered> => {
    const at = queue.findIndex(isQueued(id));
    const delivery = queue[at];
    if (delivery === undefined)
      return refused({ kind: "invalid" }, NO_LONGER_QUEUED);
    if (holding.forking(tendy)) return held("forking");
    const why = steerRefusal(turn);
    if (why !== null) return refused({ kind: "invalid" }, why);
    steering = id;
    showQueue();
    try {
      const answer = await sendInto(delivery, "steer");
      if (answer.kind !== "taken") return refusedBy(answer);
      return STEERED;
    } finally {
      steering = null;
    }
  };

  const steersNow = (): boolean =>
    turn !== null &&
    !turn.aborted &&
    !compacting &&
    switching === null &&
    intoTurn() === "steer";

  const fyiOne = async (delivery: Delivery): Promise<Delivered> => {
    if (steersNow()) {
      const answer = await sendInto(delivery, "steer");
      if (answer.kind === "taken") return STEERED;
    }
    fyis = [...fyis, delivery];
    showQueue();
    return QUEUED;
  };

  const unfyiOne = (id: SayId, by: Hand): Withdrawn => {
    const delivery = fyis.find(isFyi(id));
    if (delivery === undefined || !mayTakeBack(delivery, by)) return FYI_GONE;
    fyis = fyis.filter((one) => one !== delivery);
    showQueue();
    return {
      kind: "taken",
      words: shownOf(delivery).words,
      files: delivery.files,
    };
  };

  const withdrawOne = (id: SayId, from: SaidFrom): Withdrawn => {
    const delivery = queue.find(isSay(id));
    const waits = delivery ?? fyis.find(isFyi(id));
    if (from === "linked" && waits !== undefined && waits.from !== "linked")
      return {
        kind: "refused",
        refusal: { kind: { kind: "denied" }, why: NOT_SAID_THERE },
      };
    if (delivery === undefined && fyis.some(isFyi(id)))
      return unfyiOne(id, PERSON);
    if (delivery === undefined)
      return {
        kind: "refused",
        refusal: { kind: { kind: "invalid" }, why: NO_LONGER_QUEUED },
      };
    queue = queue.filter((one) => one !== delivery);
    return {
      kind: "taken",
      words: shownOf(delivery).words,
      files: delivery.files,
    };
  };

  const forgetScreen = (): void => {
    queue = queue.flatMap(unscreened);
    // Until a program shows that it read what it was given, that may go out again.
    for (const delivery of unread) {
      takenBack.add(delivery);
      askedAgain.delete(delivery);
    }
    unseen = unscreenedIn(unseen);
    putBack = putBackUnscreened(putBack);
    if (turn !== null && turn.given !== null)
      turn.given = {
        ...turn.given,
        delivery:
          (turn.given.delivery === null
            ? []
            : unscreened(turn.given.delivery))[0] ?? null,
        before: unscreenedIn(turn.given.before),
      };
    for (const one of [...owner.refused, ...late, ...(turn?.asked ?? [])])
      one.words = one.unscreened;
  };

  const alreadyHere = async (id: SayId): Promise<Delivered | null> => {
    if (unrecorded.has(id))
      return refused({ kind: "unreachable" }, LOST_RECEIPT);
    if (unread.some(isSay(id))) return STEERED;
    if (queue.some(isSay(id))) return QUEUED;
    const recent = await owner.transcript.last(SAYS_KEPT);
    const warning = recent.find((row) => warnsOf(row, id));
    if (
      warning?.kind === "note" &&
      (saidAlready(recent, id) ||
        (await owner.transcript.rows()).some(
          (row) => row.kind === "person" && row.id === id,
        ))
    )
      return refused({ kind: "unreachable" }, warning.words);
    return saidAlready(recent, id) ? STARTED : null;
  };

  const listening = async (): Promise<void> => {
    for await (const event of running.events()) {
      if (rested || life.aborted) return;
      await job(() => timed("a program's events", () => read(event))).catch(
        noted,
      );
    }
    if (!gone && !life.aborted)
      await job(() => read({ kind: "exited", code: null })).catch(noted);
  };

  const load = async (): Promise<void> => {
    const read = await readPending();
    forStorage = read.forStorage;
    if (read.kind === "unreadable")
      await write([{ kind: "note", words: UNREADABLE_HELD, detail: read.why }]);
    const taken = read.kind === "read" ? read.held : NOTHING_HELD;
    queue = [...taken.words];
    continuing = restoredContinuation(queue);
    fyis = [...taken.fyis];
    stopped = taken.stopped;
    if (lastPersonStop > 0 && lastPersonStop <= stoppedThrough) stopped = true;
    notice = taken.notice;
    putBack = taken.putBack;
    unseen = taken.unseen;
    inTurn = new Map(taken.reading.map(({ id, from }) => [id, from]));
    armed = taken.keep;
    kept = heldText(taken);
    loaded = true;
    showQueue();
    if (!stopped) heldForSignIn();
  };
  // Only the owner queue starts a read. A failed read can be retried on
  // the next job. A successful one stays final, including when shutdown
  // disables writes by clearing loaded during a handoff.
  let loading: Promise<void> | null = null;
  const loadOnce = () =>
    (loading ??= load().catch((error: unknown) => {
      loading = null;
      return failedRecovery(error);
    }));
  const initialRead = run(loadOnce).catch(noted);
  void listening().catch(programError);
  life.addEventListener(
    "abort",
    () => {
      quiet();
      unidle();
      unage();
      if (switching !== null) {
        switching.answer({
          kind: { kind: "gone" },
          why: `${tendy}'s conversation stopped before it moved`,
        });
        switching = null;
        owner.moving = false;
      }
      if (turn !== null) ungrace(turn);
      if (draining?.kind === "waiting") clock.clearTimeout(draining.grace);
    },
    { once: true },
  );

  const conversation: Conversation = {
    initialRead,
    knowsSay: async (id) => {
      await (loading ?? run(loadOnce));
      return owner.says.has(id) || (await alreadyHere(id)) !== null;
    },
    answer: (id, answer) =>
      rested || gone
        ? Promise.resolve(noLongerAsked(tendy, id))
        : whileRunning(
            () => running.answer(id, answer),
            noLongerAsked(tendy, id),
          ),
    deliver: (delivery) => {
      const id = delivery.id;
      const known = id === null ? undefined : owner.says.get(id);
      if (known !== undefined) return known;
      const since = stops;
      delivering += 1;
      const answer = job(async () => {
        const already = id === null ? null : await alreadyHere(id);
        return already ?? (await delivered(delivery, since));
      }).finally(() => {
        delivering -= 1;
      });
      if (id !== null) remembered(owner.says, id, answer);
      return answer;
    },
    withdraw: (id, from) => job(async () => withdrawOne(id, from)),
    forgetScreen: () => job(async () => forgetScreen()),
    fyi: (delivery) => job(() => fyiOne(delivery)),
    unfyi: (id, by) => job(async () => unfyiOne(id, by)),
    tellComing: () => job(async () => {}),
    coming: () => {
      if (turn === null || turn.aborted) return null;
      const telling = takeUntold();
      if (telling === null) return null;
      void job(() => write(said(telling))).catch(noted);
      return telling.words;
    },
    steer: (id) => job(() => steerOne(id)),
    stop: async (by) => {
      stops += 1;
      const generation = stops;
      if (by.kind === "person") {
        owner.stops += 1;
        lastPersonStop = generation;
      }
      void running.stop().catch(programError);
      const answer = await job(async () => {
        // An automatic Continue can be requeued during preparation just
        // like a manual one. It may have arrived through ordinary delivery.
        if (
          by.kind === "person" &&
          (!continuing || !queue.includes(continuing))
        )
          continuing = restoredContinuation(queue);
        const closeCut = by.kind === "person" && turn === null && hasOpening();
        const stopping = stopNow(by);
        if (closeCut) await write([edgeOf("stopped")]);
        if (turn === null && (by.kind !== "person" || retiring || switching))
          await dispatch();
        else await restIfStoppedAndOver();
        return stopping;
      }, generation);
      return { withdrawn: [...answer.now.withdrawn, ...(await answer.back)] };
    },
    resume: () =>
      job(async () => {
        stopped = false;
        await dispatch();
      }),
    resumeSent: (sentWith) =>
      job(async () => {
        if (!stopped || owner.stops !== sentWith) return;
        stopped = false;
        await dispatch();
      }),
    carryOn: (words) =>
      job(async () => {
        const wake: Delivery = wakeOf(words);
        if (rested || gone)
          return refused(
            { kind: "gone" },
            "the conversation's program has ended",
          );
        if (draining !== null) {
          if (continuing !== null && queue.includes(continuing))
            return held("stopping");
          continuing = wake;
          queue.unshift(wake);
          stopped = false;
          return held("stopping");
        }
        if (
          turn !== null ||
          closing ||
          compacting ||
          switching !== null ||
          delivering > 0
        )
          return refused({ kind: "invalid" }, UNSETTLED_CONTINUE);
        if (continuing?.words === words && queue.includes(continuing))
          return QUEUED;
        const answer = await begin(wake, stops, "work");
        if (answer.kind === "refused") return answer;
        // A Stop during preparation can queue this wake even after the
        // previous turn drained. Keep its identity for withdrawal and retries.
        if (answer.kind === "queued") continuing = wake;
        stopped = false;
        await dispatch();
        return answer;
      }),
    rest: (by) =>
      job(async () => {
        if (rested) return [];
        // Let restTurn reconcile any unconfirmed steers before Start Over.
        if (turn === null || owed !== null) settleStop();
        if (switching !== null && !switching.begun)
          switching.answer({
            kind: { kind: "gone" },
            why: `${tendy}'s conversation was put to rest before it moved`,
          });
        switching = null;
        const live = turn;
        if (live !== null) {
          void running.stop().catch(programError);
          live.aborted = true;
          tell(tendy, { kind: "stopped", by });
        }
        retired([]);
        rested = true;
        unidle();
        await restTurn();
        if (owner.current?.conversation === conversation) owner.current = null;
        return [...queue];
      }),
    notify: (words) =>
      job(async () => {
        notice = { ...notice, words };
      }),
    retire: () => {
      const asked = retiring ?? Promise.withResolvers<readonly Delivery[]>();
      if (retiring === null && !rested) {
        retiring = asked;
        void job(dispatch).catch(noted);
      }
      if (rested && retiring === null) asked.resolve([]);
      return asked.promise;
    },
    carry: () => job(dispatch),
    note: (words, detail) =>
      job(() => write([{ kind: "note", words, detail }])),
    switched: (move) =>
      job(async () => {
        const handed = owner.handed;
        const after = owner.afterMove;
        owner.handed = null;
        owner.afterMove = [];
        const shown = names();
        await write([
          {
            kind: "switched",
            from: ranOn(move.from, shown),
            to: ranOn(move.to, shown),
            why: move.why,
            frees: move.frees,
            said: move.said,
            handed: handed === null ? null : noteWords(handed, shown.program),
            caveats: move.caveats,
          },
          ...after,
        ]);
      }),
    handOffTurn: async (words) => {
      const asked = Promise.withResolvers<Written>();
      const begun = await job(async (): Promise<Written | null> => {
        if (rested || gone)
          return {
            kind: "unasked",
            why: "the conversation's program has ended",
          };
        if (stopped)
          return { kind: "unasked", why: "the conversation was stopped" };
        if (
          turn !== null ||
          draining !== null ||
          closing ||
          compacting ||
          switching !== null ||
          delivering > 0 ||
          queue.length > 0
        )
          return { kind: "unasked", why: UNSETTLED_CONTINUE };
        const answer = await begin(wakeOf(words), stops, "handoff");
        if (answer.kind !== "started")
          return {
            kind: "unasked",
            why:
              answer.kind === "refused"
                ? answer.refusal.why
                : UNSETTLED_CONTINUE,
          };
        writing = { words: [], done: asked.resolve };
        return null;
      });
      return begun ?? asked.promise;
    },
    again: async () => {
      const asks = owner.refused.filter((one) => one.words !== null);
      owner.refused = [];
      if (asks.length === 0) return null;
      const checks = asks.some((one) => one.isBegun)
        ? [CUT_OFF_AFTER_WORK]
        : [];
      const left = asks.flatMap((one) => one.unscreened ?? []);
      const wake: Delivery = {
        ...wakeOf([...checks, ...asks.map((one) => one.words)].join("\n\n")),
        letter: {
          words: left.length === 0 ? "" : [...checks, ...left].join("\n\n"),
          about: ABOUT_NOTHING,
        },
      };
      askedAgain.set(wake, asks);
      const delivering = conversation.deliver(wake);
      await job(async () => {
        if ((await delivering).kind === "refused") return refuse(asks);
        for (const words of checks) await write(said(wakeOf(words)));
      }).catch(noted);
      return delivering;
    },
    callOff: (refusals) =>
      job(async () => {
        const off = owner.refused.filter((one) => one.refusals > refusals);
        owner.refused = owner.refused.filter((one) => !off.includes(one));
        if (turn !== null)
          turn.asked = turn.asked.filter((one) => !off.includes(one));
        return off.length > 0;
      }),
    compact: () => job(compactNow),
    compactWhenSettled: (keep) => job(() => compactWhenSettled(keep)),
    offers: () => ({
      can: { steer: can.steer, compact: can.compact },
      commands,
    }),
    state: () => {
      if (compacting)
        return {
          kind: "working",
          verb: compactingIdle ? COMPACTING_IDLE : COMPACTING,
          silentFor: null,
        };
      if (turn === null && !closing) return { kind: "idle" };
      return {
        kind: "working",
        verb: "working",
        silentFor: stalled ? clock.now() - heard : null,
      };
    },
    pace: () => {
      if (turn !== null) {
        const sent = turn.given?.delivery;
        return turn.begun.kind === "person" || (sent && isSentByPerson(sent))
          ? PERSONAL
          : RUNS;
      }
      if (opening) return RUNS;
      return pacedAt !== null && queue.length > 0 && otherHold() === null
        ? { kind: "waits", order: pacedAt }
        : NOT_PACED;
    },
    background: () => background,
    settled: settledNow,
    page: (at) => owner.transcript.page(at),
    personLines: () => owner.transcript.personLines(),
    unanswered: (id) =>
      queue.some((one) => one.id === id) || inTurn.has(id) || afterTurn.has(id),
  };

  return {
    conversation,
    programAdmission: () =>
      programAdmission(() => ({
        loaded,
        aborted: life.aborted,
        rested,
        gone,
        stopped,
        draining: draining !== null,
        stops,
        stoppedThrough,
      })),
    resting: () => rested,
    switchTo: (to, handover, at) => {
      const asked = Promise.withResolvers<Refusal | null>();
      void job(async () => {
        if (life.aborted || rested)
          return asked.resolve({
            kind: { kind: "gone" },
            why: `${tendy}'s conversation is resting`,
          });
        if (switching !== null)
          return asked.resolve({
            kind: { kind: "invalid" },
            why: `${tendy} is being moved already`,
          });
        switching = { to, handover, answer: asked.resolve, begun: false, at };
        await dispatch();
      }).catch((error: unknown) =>
        asked.resolve({ kind: { kind: "unreachable" }, why: String(error) }),
      );
      return asked.promise;
    },
    carry: () => {
      void job(dispatch).catch(noted);
    },
    handOff: (why, folder) =>
      job(async () => {
        const rows = await owedRows(owner.transcript, why, names());
        if (rows === null) return;
        if (owner.moving && isHanded(why)) owner.handed = why;
        else if (owner.moving) owner.afterMove = rows;
        else await write(rows);
        notice = { ...notice, handOff: { why, folder } };
      }),
    restToGoBack: (row) =>
      job(async () => {
        if (
          turn !== null ||
          draining !== null ||
          closing ||
          compacting ||
          switching !== null ||
          retiring !== null
        )
          return backRefused(BACK_UNSETTLED);
        if (queue.length > 0) return backRefused(BACK_WORDS_WAIT);
        const point = await pointOf(owner.transcript, row);
        if (point.kind === "refused") return point;
        rested = true;
        armed = null;
        quiet();
        unidle();
        if (owner.current?.conversation === conversation) owner.current = null;
        return point;
      }),
    supersede: () => {
      void run(async () => {
        if (rested) return;
        settleStop();
        if (switching !== null && !switching.begun)
          switching.answer({
            kind: { kind: "gone" },
            why: `${tendy}'s conversation was replaced before it moved`,
          });
        switching = null;
        retired([]);
        rested = true;
        unidle();
        wrote(STOPPED_WRITING);
        const live = turn;
        await move(items.rest({ kind: "stopped" }));
        turn = null;
        quiet();
        if (live !== null) {
          ungrace(live);
          tell(tendy, {
            kind: "ended",
            of: live.of,
            how: "stopped",
            on,
            begun: live.begun,
            after: afterNow(),
            mail: mailHeld(),
            goesOn: true,
          });
        }
      }).catch(noted);
    },
  };
};

type Listener = (told: TendyTurnEvent) => void;

const subscribed = (
  listeners: Set<Listener>,
  signal: AbortSignal,
): AsyncIterable<TendyTurnEvent> => {
  const queue: TendyTurnEvent[] = [];
  let head = 0;
  const wakes: (() => void)[] = [];
  const wake = (): void => {
    for (const woken of wakes.splice(0)) woken();
  };
  const listener: Listener = (heard) => {
    queue.push(heard);
    wake();
  };
  const onAbort = (): void => {
    listeners.delete(listener);
    wake();
  };
  if (!signal.aborted) {
    listeners.add(listener);
    signal.addEventListener("abort", onAbort, { once: true });
  }
  return (async function* () {
    try {
      while (!signal.aborted || head < queue.length) {
        if (head < queue.length) {
          const heard = queue[head]!;
          head += 1;
          if (head === queue.length) {
            queue.length = 0;
            head = 0;
          } else if (head >= 64 && head * 2 >= queue.length) {
            queue.splice(0, head);
            head = 0;
          }
          yield heard;
        } else {
          await new Promise<void>((resolve) => {
            wakes.push(resolve);
          });
        }
      }
    } finally {
      listeners.delete(listener);
      signal.removeEventListener("abort", onAbort);
    }
  })();
};

export const conversations = (
  world: Pick<World, "files" | "clock" | "ids">,
  under: string,
  attached: Pick<Attached, "prepare" | "onTheirWay">,
  ready: Ready,
  holding: Holding,
  callOf: CallOf,
  life: AbortSignal,
  touch: () => void,
  launch: Launcher,
  end: Ender,
  report: Report,
  names: (tendy: TendyId) => RouteNames,
  timed: Diagnostics["held"],
): Conversations => {
  let owed: unknown = null;
  const settled = (): void => {
    if (owed !== null) world.clock.clearTimeout(owed);
    owed = null;
  };
  const touched = (): void => {
    settled();
    touch();
  };
  const touchedSoon = (): void => {
    if (owed !== null || life.aborted) return;
    owed = world.clock.setTimeout(touched, PACED_ROWS_MS);
  };
  life.addEventListener("abort", settled, { once: true });
  const listeners = new Set<Listener>();
  const owners = new Map<TendyId, Owner>();
  const rest = resting(world.clock, life);
  const spoken = new Map<TendyId, string>();
  let heldLast = 0;
  const heldNext = (): number => (heldLast += 1);
  const readings = new Map<string, ReadonlyMap<string, UsageReading>>();
  const accountKey = (on: Route): string => JSON.stringify(accountOf(on));
  const measuredOn =
    (on: Route) =>
    (reading: UsageReading): void => {
      if (reading.resets === null) return;
      const key = accountKey(on);
      readings.set(
        key,
        new Map(readings.get(key)).set(reading.window, reading),
      );
    };

  const tell = (tendy: TendyId, event: TurnEvent): void => {
    for (const listener of listeners) listener({ tendy, event });
    touched();
  };

  const hub = liveHub(world.ids);

  const rowsAt = (tendy: TendyId): string => `${under}/${tendy}/rows.ndjson`;
  const heldAt = (tendy: TendyId): string => `${under}/${tendy}/${HELD_FILE}`;
  const savedHeld = (tendy: TendyId) => readHeld(world.files, heldAt(tendy));
  const savePending = (tendy: TendyId, held: Held) =>
    writeHeld(world.files, heldAt(tendy), held);
  const draftAt = (tendy: TendyId): string => `${under}/${tendy}/${DRAFT_FILE}`;

  const heard = (tendy: TendyId, changes: readonly LiveChange[]): void => {
    hub.told(tendy, changes);
  };

  const edges = new Map<TendyId, Edge>();
  const recovered = new Map<TendyId, Edge | null>();

  const appended = (
    tendy: TendyId,
    rows: readonly Row[],
    items: readonly (string | null)[],
  ): void => {
    if (rows.length === 0) return;
    const agent = rows
      .map(({ row }) => row)
      .filter((row) => row.kind === "agent")
      .at(-1);
    if (agent?.kind === "agent") spoken.set(tendy, agent.words);
    for (const { row, at } of rows) {
      if (row.kind === "turn") edges.set(tendy, { edge: row.edge, at });
      if (row.kind === "startedOver" || row.kind === "wentBack")
        edges.delete(tendy);
    }
    hub.told(
      tendy,
      rows.flatMap((row, at): LiveChange[] => {
        const item = items[at] ?? null;
        return item === null
          ? [{ kind: "row", row }]
          : [
              { kind: "row", row },
              { kind: "closed", item },
            ];
      }),
    );
    if (rows.every(({ row }) => PACED[row.kind])) touchedSoon();
    else touched();
  };

  const nothingClosed = (rows: readonly Row[]): readonly null[] =>
    rows.map(() => null);

  const ownerOf = (tendy: TendyId): Owner => {
    const found = owners.get(tendy);
    if (found !== undefined) return found;
    const made: Owner = {
      run: serially(),
      current: null,
      refused: [],
      transcript: transcript(
        world.files,
        world.clock,
        rowsAt(tendy),
        WHOLES_BYTES,
        report,
        rest,
      ),
      says: new Map(),
      drafts: serially(),
      draftVersion: world.ids.mint(),
      stops: 0,
      facts: [],
      saidOn: null,
      widgets: [],
      warning: null,
      moving: false,
      handed: null,
      afterMove: [],
    };
    owners.set(tendy, made);
    return made;
  };

  type Owing = {
    readonly rows: readonly TurnRow[];
    readonly change: (now: Notice) => Notice;
  };

  const owedWhileResting = (
    tendy: TendyId,
    owing: (kept: Transcript) => Promise<Owing | null>,
  ): Promise<void> => {
    const owner = ownerOf(tendy);
    return owner.run(async () => {
      const owed = await owing(owner.transcript);
      if (owed === null) return;
      const read = await pendingOf(tendy);
      const rows: readonly TurnRow[] = [
        ...(read.kind === "unreadable"
          ? [
              {
                kind: "note",
                words: UNREADABLE_HELD,
                detail: read.why,
              } as const,
            ]
          : []),
        ...owed.rows,
      ];
      const made = await owner.transcript.append(rows);
      appended(tendy, made, nothingClosed(made));
      const was = read.kind === "read" ? read.held : NOTHING_HELD;
      const next = { ...was, notice: owed.change(was.notice) };
      await savePending(tendy, read.forStorage?.(next) ?? next);
    });
  };

  // An owner may have stopped before its final write succeeded. Recover
  // attempted deliveries before a replacement, Stop, Resume or Start Over
  // can treat them as waiting words or clear the evidence of handoff.
  // Each caller holds the owner's serial queue.
  const readForChange = async (tendy: TendyId): Promise<PendingHeld> => {
    const read = await pendingOf(tendy);
    if (read.kind !== "read") return read;
    let taken = read.held;
    const opened = edges.get(tendy)?.edge === "opened";
    if (taken.unseen && (taken.stopped || opened)) {
      const owner = ownerOf(tendy);
      await recoverDispatch(
        taken,
        opened,
        () => owner.transcript,
        async (next) => {
          await savePending(tendy, next);
          taken = next;
        },
        said,
        edgeOf("stopped"),
        async (rows) => {
          const made = await owner.transcript.append(rows);
          appended(tendy, made, nothingClosed(made));
        },
      );
    }
    return { ...read, held: taken };
  };

  const heldWhileResting = <T>(
    tendy: TendyId,
    change: (was: Held) => {
      readonly held: Held;
      readonly answer: T;
      readonly close?: boolean;
    },
  ): Promise<T> => {
    const owner = ownerOf(tendy);
    return owner.run(async () => {
      const read = await readForChange(tendy).catch(failedRecovery);
      const was = read.kind === "read" ? read.held : NOTHING_HELD;
      const changed = change(was);
      if (changed.close !== undefined && read.kind === "unreadable")
        throw new RecoveryFailed(read.why);
      if (changed.held !== was)
        await savePending(
          tendy,
          read.forStorage?.(changed.held) ?? changed.held,
        ).catch(failedRecovery);
      if (changed.close) {
        const rows = await owner.transcript.append([edgeOf("stopped")]);
        appended(tendy, rows, [null]);
      }
      hub.told(tendy, [
        {
          kind: "queued",
          queued: [
            ...queuedOf(changed.held.words, null, { kind: "queued" }),
            ...changed.held.fyis.flatMap((one) => sayOf(one, FYI_WAITS)),
          ],
        },
      ]);
      return changed.answer;
    });
  };

  const forgetCarried = async (tendy: TendyId): Promise<void> => {
    const read = await readForChange(tendy);
    if (
      read.kind === "read" &&
      (read.held.keep !== null ||
        read.held.putBack !== null ||
        read.held.unseen !== null)
    )
      await savePending(tendy, {
        ...read.held,
        keep: null,
        putBack: null,
        unseen: null,
      });
  };

  const pointWhileResting = (
    tendy: TendyId,
    row: number,
  ): Promise<PointFound> => {
    const owner = ownerOf(tendy);
    return owner.run(async (): Promise<PointFound> => {
      const read = await pendingOf(tendy);
      if (read.kind === "read" && read.held.words.length > 0)
        return backRefused(BACK_WORDS_WAIT);
      return pointOf(owner.transcript, row);
    });
  };

  // Called in the turn of the draft's own queue.
  const putDraft = async (tendy: TendyId, draft: string): Promise<void> => {
    await writeDraft(world.files, draftAt(tendy), draft);
    ownerOf(tendy).draftVersion = world.ids.mint();
  };

  const draftNow = async (tendy: TendyId): Promise<DraftHeld> => ({
    version: ownerOf(tendy).draftVersion,
    draft: await readDraft(world.files, draftAt(tendy)),
  });

  const keepDraft = (tendy: TendyId, draft: string): Promise<void> =>
    ownerOf(tendy).drafts(() => putDraft(tendy, draft));

  const replaceDraft = (
    tendy: TendyId,
    version: string,
    draft: string,
  ): Promise<DraftHeld> => {
    const owner = ownerOf(tendy);
    return owner.drafts(async () => {
      if (version !== owner.draftVersion) return draftNow(tendy);
      await putDraft(tendy, draft);
      return { version: owner.draftVersion, draft };
    });
  };

  const written = (
    tendy: TendyId,
    writing: (kept: Transcript) => Promise<readonly Row[]>,
  ): Promise<void> => {
    const owner = ownerOf(tendy);
    return owner.run(async () => {
      const made = await writing(owner.transcript);
      appended(tendy, made, nothingClosed(made));
    });
  };

  const openOwned = (tendy: TendyId): Owned | null => {
    const current = owners.get(tendy)?.current ?? null;
    return current === null || current.resting() ? null : current;
  };

  const of = (tendy: TendyId): Conversation | null => {
    const current = owners.get(tendy)?.current ?? null;
    return current === null || current.resting() ? null : current.conversation;
  };

  // With a preceding stopped edge, only the unfinished opening distinguishes
  // this handoff from a stale queue left before Stop answered. Preserve that
  // evidence across a second restart while the owner is waiting to launch.
  const pendingOf = (tendy: TendyId): Promise<PendingHeld> => {
    const read = savedHeld(tendy);
    const mark = recovered.get(tendy);
    if (mark?.edge !== "stopped" || mark !== edges.get(tendy)) return read;
    return read.then(async (pending) => {
      if (pending.kind !== "read") return pending;
      const held = await recoverOpening(
        pending.held,
        false,
        () => ownerOf(tendy).transcript,
      );
      return pendingOpening(pending.held, held);
    });
  };

  const readEdge = async (tendy: TendyId) => {
    const last = await lastEdge(world.files, rowsAt(tendy), TAIL_BYTES);
    const pending = await savedHeld(tendy);
    if (pending.kind !== "read") return last;
    const mark = last.kind === "edge" ? last.edge : null;
    // Previous versions also put identified prompts back after an exit.
    // Their own queue marker records an attempted delivery, not a refusal.
    const back = pending.held.putBack;
    let saved = pending.held;
    if (
      back &&
      identified(back.words) &&
      saved.words.some(isSay(back.words.id))
    ) {
      const before = saved.unseen;
      const carried = new Set(before?.fyis.map((fyi) => fyi.id));
      saved = dispatchFence(
        {
          ...saved,
          putBack: null,
          unseen: {
            words: before?.words ?? [],
            fyis: [
              ...(before?.fyis ?? []),
              ...back.fyis.filter(
                (fyi) => fyi.id === null || !carried.has(fyi.id),
              ),
            ],
            notice: {
              words: joined([before?.notice.words ?? null, back.notice.words]),
              handOff: back.notice.handOff ?? before?.notice.handOff ?? null,
            },
          },
        },
        [back.words],
      );
      await savePending(tendy, saved);
    }
    if (
      await recoverDispatch(
        saved,
        mark?.edge === "opened",
        () => ownerOf(tendy).transcript,
        (next) => savePending(tendy, next),
        said,
        edgeOf("stopped"),
      )
    )
      return lastEdge(world.files, rowsAt(tendy), TAIL_BYTES);
    if (pending.held.stopped) return last;
    const held = await recoverOpening(
      pending.held,
      mark?.edge === "opened",
      () => ownerOf(tendy).transcript,
    );
    const missingAfterStop =
      mark?.edge === "stopped" && held.words.length > pending.held.words.length;
    if (!missingAfterStop && held !== pending.held)
      await savePending(tendy, held);
    // A stopped edge alone cannot tell us whether an older queue was
    // withdrawn. Only a missing opening proves a new handoff in that case.
    if (
      mark?.edge !== "opened" &&
      held.words.some(
        (one) => identified(one) || one.kind === "mail" || one.kind === "wake",
      ) &&
      (mark?.edge !== "stopped" || missingAfterStop)
    )
      recovered.set(tendy, mark);
    return last;
  };

  return {
    recovered,
    whileReleased: (tendy, words, change) => {
      const owner = ownerOf(tendy);
      return owner.run(async () => {
        const pending = await readForChange(tendy);
        if (pending.kind === "unreadable")
          return refused({ kind: "unreachable" }, pending.why);
        const held = pending.kind === "read" ? pending.held : NOTHING_HELD;
        if (
          owner.moving ||
          openOwned(tendy) ||
          held.words.length ||
          held.unseen ||
          held.putBack ||
          life.aborted
        )
          return busy();
        const answer = await change();
        if (answer.kind === "done") {
          const next = { ...held, fyis: [...held.fyis, fyiOf(words)] };
          await savePending(tendy, pending.forStorage?.(next) ?? next);
        }
        return answer;
      });
    },
    programAdmission: (tendy) =>
      ownerAdmission(() => owners.get(tendy)?.current),
    drain: async () => {
      await Promise.all(
        [...owners.values()].map(async (owner) => {
          let last;
          do {
            last = owner.run.drain();
            await last;
          } while (last !== owner.run.drain());
          await owner.drafts.drain();
        }),
      );
    },
    facts: (tendy, on) => {
      const owner = owners.get(tendy);
      if (owner === undefined) return [];
      return on !== null && owner.saidOn !== null && sameRoute(owner.saidOn, on)
        ? owner.facts
        : owner.facts.filter((fact) => fact.id !== MODEL_FACT);
    },
    widgets: (tendy) => owners.get(tendy)?.widgets ?? [],
    warning: (tendy) => {
      const warned = owners.get(tendy)?.warning ?? null;
      return warned === null
        ? null
        : {
            window: warned.window,
            utilization: warned.utilization,
            resets: warned.resets,
          };
    },
    usage: (on) => [...(readings.get(accountKey(on))?.values() ?? [])],
    answer: (tendy, id, answer) =>
      of(tendy)?.answer(id, answer) ??
      Promise.resolve(noLongerAsked(tendy, id)),
    open: (tendy, running, can, limits, on) => {
      const owner = ownerOf(tendy);
      owner.current?.supersede();
      hub.reset(tendy);
      const made = owned({
        hasOpening: () => edges.get(tendy)?.edge === "opened",
        world,
        tendy,
        running,
        on,
        can,
        limits,
        attached,
        ready,
        holding,
        callOf,
        life,
        owner,
        heldAt: heldAt(tendy),
        readPending: () => readForChange(tendy),
        tell,
        touched,
        appended,
        grew: heard,
        launch,
        end,
        report,
        names: () => names(tendy),
        timed,
        heldNext,
        measured: measuredOn(on),
      });
      owner.current = made;
      return made.conversation;
    },
    of,
    // A restart may be waiting for automation settings or a program launch.
    // Use the same serial queue as open so it cannot load a pre-Stop snapshot.
    stopPending: (tendy) => {
      // A share can be in flight before the first launch or queue entry.
      // Pause the next program and keep that share from lifting the pause.
      ownerOf(tendy).stops += 1;
      return heldWhileResting<Stopped>(tendy, (was) => {
        const close = edges.get(tendy)?.edge === "opened";
        const { taken, queue } = withdrawQueued(
          [...was.words],
          true,
          restoredContinuation(was.words),
          isPerson,
        );
        return {
          close,
          held: {
            ...was,
            stopped: true,
            words: queue,
            unseen: null,
            putBack:
              was.putBack && isPerson(was.putBack.words) ? null : was.putBack,
          },
          answer: { withdrawn: taken.map(returnedOf) },
        };
      });
    },
    resume: (tendy, by) =>
      of(tendy)?.resume(by) ??
      heldWhileResting(tendy, (was) => ({
        held: was.stopped ? { ...was, stopped: false } : was,
        answer: undefined,
      })),
    stops: (tendy) => ownerOf(tendy).stops,
    pages: (tendy) => {
      const { transcript: kept } = ownerOf(tendy);
      return {
        page: (at) => kept.page(at),
        mark: () => kept.mark(),
        upTo: (point, before) => kept.upTo(point, before),
        saying: (words, point) => kept.saying(words, point),
        near: (words, point) => kept.near(words, point),
        personLines: () => kept.personLines(),
        whole: (row, part, from) => kept.whole(row, part, from),
      };
    },
    edge: (tendy) => edges.get(tendy) ?? null,
    readEdges: async (tendies) => {
      const read = await Promise.all(
        tendies.map(async (tendy) => [tendy, await readEdge(tendy)] as const),
      );
      for (const [tendy, last] of read)
        if (last.kind === "edge") edges.set(tendy, last.edge);
      return read.flatMap(([tendy, last]) =>
        last.kind === "unmarked" ? [tendy] : [],
      );
    },
    wordsWaiting: async (tendy) => {
      const read = await pendingOf(tendy);
      return (
        read.kind === "read" && !read.held.stopped && read.held.words.length > 0
      );
    },
    live: (tendy) => (since, signal) => {
      const { transcript: kept } = ownerOf(tendy);
      return hub.next(tendy, since, () => kept.page(null), signal);
    },
    said: (tendy) => spoken.get(tendy) ?? "",
    note: (tendy, words) =>
      written(tendy, async (kept) =>
        kept.append([{ kind: "note", words, detail: null }]),
      ),
    marked: async (tendy, edge) => {
      await written(tendy, async (kept) => kept.append([edgeOf(edge)]));
      // Boot marks previously unmarked histories after readEdges.
      if (recovered.get(tendy) === null) {
        if (edge === "ended") recovered.set(tendy, edges.get(tendy)!);
        else recovered.delete(tendy);
      }
    },
    picked: (tendy, picks, at) =>
      written(tendy, async (kept) =>
        (await kept.answersAndMarks()).some(
          (one) =>
            picks.some((pick) => answers(one.row, pick.how.ask)) ||
            isMarkAfter(one, at),
        )
          ? []
          : kept.appendAt(at, [{ kind: "answer", picks }]),
      ),
    startedOver: (tendy) => {
      const owner = ownerOf(tendy);
      owner.facts = [];
      owner.saidOn = null;
      owner.widgets = [];
      owner.warning = null;
      return written(tendy, async (kept) => {
        await forgetCarried(tendy);
        await kept.dropWholes();
        return kept.append([STARTED_OVER]);
      });
    },
    notify: (tendy, words) => {
      const open = of(tendy);
      if (open !== null) return open.notify(words);
      return owedWhileResting(tendy, async () => ({
        rows: [],
        change: (now) => ({ ...now, words }),
      }));
    },
    forgetScreen: (tendy) => {
      const open = of(tendy);
      if (open !== null) return open.forgetScreen();
      return heldWhileResting(tendy, (was) => ({
        held: heldUnscreened(was),
        answer: undefined,
      }));
    },
    keepWords: async (tendy, delivery) => {
      const { id } = delivery;
      const recent = await ownerOf(tendy).transcript.last(SAYS_KEPT);
      if (id !== null && saidAlready(recent, id)) return STARTED;
      const open = of(tendy);
      if (open !== null) return open.deliver(delivery);
      return heldWhileResting(tendy, (was) => ({
        held:
          id !== null && was.words.some(isSay(id))
            ? was
            : {
                ...was,
                stopped: was.stopped && !isPerson(delivery),
                words: [...was.words, delivery],
              },
        answer: QUEUED,
      }));
    },
    fyi: (tendy, delivery) => {
      const open = of(tendy);
      if (open !== null) return open.fyi(delivery);
      return heldWhileResting(tendy, (was) => ({
        held: { ...was, fyis: [...was.fyis, delivery] },
        answer: QUEUED,
      }));
    },
    unfyi: (tendy, id, by) => {
      const open = of(tendy);
      if (open !== null) return open.unfyi(id, by);
      return heldWhileResting(
        tendy,
        (was): { readonly held: Held; readonly answer: Withdrawn } => {
          const delivery = was.fyis.find(isFyi(id));
          if (delivery === undefined || !mayTakeBack(delivery, by))
            return { held: was, answer: FYI_GONE };
          return {
            held: { ...was, fyis: was.fyis.filter((one) => one !== delivery) },
            answer: {
              kind: "taken",
              words: shownOf(delivery).words,
              files: delivery.files,
            },
          };
        },
      );
    },
    handOff: (tendy, why, folder) => {
      const open = openOwned(tendy);
      if (open !== null) return open.handOff(why, folder);
      return owedWhileResting(tendy, async (kept) => {
        const rows = await owedRows(kept, why, names(tendy));
        if (rows === null) return null;
        const owner = ownerOf(tendy);
        const handing = owner.moving && isHanded(why);
        if (handing) owner.handed = why;
        return {
          rows: handing ? [] : rows,
          change: (now) => ({ ...now, handOff: { why, folder } }),
        };
      });
    },
    goBack: async (tendy, row, ended) => {
      const asked = ownerOf(tendy).draftVersion;
      const open = openOwned(tendy);
      const gone =
        open !== null
          ? await open.restToGoBack(row)
          : await pointWhileResting(tendy, row);
      if (gone.kind === "refused") return gone;
      const refusal = await ended();
      if (refusal !== null) return { kind: "refused", refusal };
      await written(tendy, async (kept) => {
        await forgetCarried(tendy);
        return kept.append([markerOf(row)]);
      });
      const owner = ownerOf(tendy);
      owner.facts = [];
      owner.saidOn = null;
      owner.widgets = [];
      owner.warning = null;
      hub.reset(tendy);
      const replaced = await owner.drafts(async () => {
        // Whatever was saved since this was asked for is newer than the message.
        if (owner.draftVersion !== asked) return "";
        const { draft } = await draftNow(tendy);
        await putDraft(tendy, gone.words);
        return draft;
      });
      return { ...gone, replaced };
    },
    broughtBack: (tendy, kept) => {
      const owner = ownerOf(tendy);
      return owner.run(async (): Promise<BroughtBack> => {
        const read = await pendingOf(tendy);
        const over = overAtEnd(await owner.transcript.standing());
        if (
          over === null ||
          (read.kind === "read" && read.held.words.length > 0)
        )
          return { kind: "holds" };
        const refusal = await kept();
        if (refusal !== null) return { kind: "refused", refusal };
        const made = await owner.transcript.append([markerOf(over)]);
        appended(tendy, made, nothingClosed(made));
        hub.reset(tendy);
        return { kind: "broughtBack" };
      });
    },
    draft: (tendy) =>
      ownerOf(tendy)
        .drafts.drain()
        .then(() => readDraft(world.files, draftAt(tendy))),
    keepDraft,
    heldDraft: (tendy) => ownerOf(tendy).drafts(() => draftNow(tendy)),
    replaceDraft,
    sent: (tendy) => ownerOf(tendy).transcript.sent(),
    forget: async (tendy) => {
      const owner = owners.get(tendy);
      if (owner !== undefined) {
        await Promise.all([owner.run.drain(), owner.drafts.drain()]);
        rest.forget(owner.transcript);
      }
      owners.delete(tendy);
      spoken.delete(tendy);
      edges.delete(tendy);
      await world.files.remove(`${under}/${tendy}`);
      hub.forget(tendy);
    },
    events: {
      subscribe: (signal) => subscribed(listeners, signal),
      switch: async (tendy, to, handover, at) => {
        const current = owners.get(tendy)?.current ?? null;
        if (current === null || current.resting())
          return {
            kind: { kind: "gone" },
            why: `${tendy} has no conversation here`,
          };
        return current.switchTo(to, handover, at);
      },
      stop: async (tendy, by) => {
        const found = of(tendy);
        if (found === null)
          return {
            kind: { kind: "gone" },
            why: `${tendy} has no conversation here`,
          };
        await found.stop(by);
        return null;
      },
    },
  };
};
