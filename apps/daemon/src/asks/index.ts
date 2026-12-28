import {
  type AskHeld,
  TEND_HAND,
  ABOUT_ANSWER,
  mailAbout,
  type MailAbout,
  ask as askCodec,
  isApproval,
  raisedInName,
  asidesOf,
  sameJson,
  orJoined,
  CallId,
  askedIn,
  askKeptOf,
  at as atCodec,
  closest,
  gardenProposal,
  growsFrom,
  decodeWith,
  filledSince,
  flag,
  isRecord,
  leftOptionOf,
  pickedReply,
  hand as handCodec,
  json,
  list,
  nullable,
  keptReply,
  ARGUMENT_WITHOUT_PAGE,
  lookRefusal,
  NO_ASK_KEYED,
  REVISE_THE_ASK,
  restated,
  revised,
  struct,
  text,
  union,
  whole,
  words,
  type Answer,
  type Answered,
  type AnsweredCall,
  type CallClosed,
  type AskedBy,
  type RaisedAs,
  type RaisedInName,
  type Answering,
  type Call,
  type AskKept,
  type CallArgument,
  type CallReply,
  type At,
  type Decoder,
  PERSON,
  type Hand,
  type Json,
  type KeptReply,
  keptReplyOf,
  type AnswerPick,
  type PickPage,
  type Question,
  raisedQuestion,
  statedQuestion,
  type Raising,
  type Refusal,
  type RegionId,
  type SaidFrom,
  type Revision,
  type SettingEdit,
  type Showing,
  SettingId,
  type StatedQuestion,
  TendyId,
  ToolkitId,
  answersOf,
  arguedPage,
  questionsOf,
  questionStates,
  sharedQuestions,
  MAP_CHANGED,
  mapRefusal,
  onMap,
  withQuestions,
  type SharedMap,
  questionsRefusal,
  waitOf,
  type Wait,
  type Wants,
  SIGN_IN_ASKS,
  type SignInLink,
} from "../../../../packages/protocol/src/index";
import { expiredChoices } from "../stored/choices";
import { answerRefusal } from "../../../../packages/programs/src/asking";
import {
  drawnBy,
  knownOf,
  raisingOf as drawnRaising,
  type Drawn,
  type KnownAsk,
} from "../../../../packages/tend/src/drawn-asks";
import type { DrawnAsk } from "../../../../packages/tend/src/describe";
import {
  canShareIn,
  sharedRefusal,
} from "../../../../packages/tend/src/open-asks";
import type { OfferedCall } from "../../../../packages/tend/src/offer";
import {
  ASK_RAISED_BY_ITS_TENDY,
  ASK_REVISED_BY_ITS_TENDY,
  LOOK_SHOWN_BY_ITS_TENDY,
} from "../../../../packages/tend/src/tend";
import {
  ANSWER_UNDER_WAY,
  callsOfOptions,
  raisingOf,
  type CodeRaising,
  type Trouble,
  type TroubleIn,
} from "../../../../packages/tend/src/trouble";
import {
  askedId,
  type AskAnswer,
  type Asked,
  type AskedQuestion,
  type AskTaken,
  type Reply,
  type TakenBack,
  type TendyTurnEvent,
} from "../../../../packages/programs/src/index";
import {
  done,
  queued,
  refusal,
  refused,
} from "../../../../packages/tend/src/answers";
import {
  getTendy,
  HOME_NAME,
  type Roster,
  type TendyLookup,
} from "../../../../packages/tend/src/ports";
import {
  type MachineId,
  nowAt,
  stampOf,
  type World,
} from "../../../../packages/world/src/index";
import type { Report } from "../scope/task";
import {
  parsePartKey,
  type Doc,
  type PartKey,
  type Writer,
} from "../state/index";
import type { Wake } from "../snoozes/index";
import { serially, singleFlight } from "../scope/serial";

const SEEN_AFTER_WAKING_MS = 24 * 60 * 60 * 1000;

export const ASKS_KEPT = 100;

export const PROGRAM_ANSWER_WITHIN_MS = 3_600_000;

export const SECRETS_ANSWER_WITHIN_MS = 86_400_000;

export const TAKEN_BACK: Readonly<Record<TakenBack, string>> = {
  program: "Its program took the question back.",
  "turn-ended": "The turn that asked it ended.",
  exited: "Its program ended.",
  stopped: "The turn that asked it was stopped.",
};

export const STARTED_AGAIN =
  "Tend started again, and no turn was left waiting on it.";

export const SIGN_IN_STARTED_AGAIN =
  "Tend started again before the person signed in, and the sign-in stopped with it. Ask again if you still need it.";

const SIGN_IN_OVER = "the sign-in ended before its card was drawn";

const TEND_CLOSER = "Tend";

export const PAST_DEADLINE =
  "Its program's deadline passed with no answer, so it was dismissed.";

const SAFE_CHOICE =
  "Where a choice is safe and can be undone, revise this ask with wait assumption naming it, and go on; where none is, wait.";

const asleepWaitsFor = (
  wake: Wake,
  what: string,
  safeChoice: "offered" | "none",
): string =>
  [
    `the person, who sees ${what} when ${wake.name} wakes at ${wake.when}.`,
    ...(safeChoice === "offered" ? [SAFE_CHOICE] : []),
  ].join(" ");

const safeChoiceOf = (wait: Wait): "offered" | "none" =>
  wait.kind === "blocks" ? "offered" : "none";

export const STATED_EMPTY = "Nothing it held waits any more.";

export const STATED_CHANGED = "what it holds changed";

export const SAID_INSTEAD =
  "The person said something to the Tendy now, which dismissed it.";

export const SHOWN_CHANGED = "what it shows changed";

export const LOOK_UNANSWERED =
  "a look asks the person to look, not to answer: they clear it once they have seen it";

const ranThenWords = (settled: string): string =>
  `What you picked was done, and then ${settled}`;

export type Chose = {
  readonly labels: readonly string[];
  readonly edits: readonly SettingEdit[];
  readonly words: string;
};

type TakenWhole =
  | { readonly kind: "taken"; readonly said: readonly (readonly string[])[] }
  | { readonly kind: "spoken" };

export type Taken =
  TakenWhole | { readonly kind: "refused"; readonly refusal: Refusal };

const NOTHING_TAKEN: TakenWhole = { kind: "taken", said: [] };

export const takenOf = (refused: Refusal | null): Taken =>
  refused === null
    ? { kind: "taken", said: [] }
    : { kind: "refused", refusal: refused };

export type Stated = Omit<CodeRaising, "questions"> & {
  readonly questions: readonly StatedQuestion[];
};

const REMINDER_LASTS_MS = 24 * 60 * 60 * 1000;

export const reminderStated = (
  key: string,
  context: string,
  questions: readonly StatedQuestion[],
  now: number,
): Stated => ({
  key,
  holdsUp: null,
  context,
  questions,
  wait: { kind: "nothing" },
  answerBy: stampOf(now + REMINDER_LASTS_MS),
});

export type AsksOptions = {
  readonly world: Pick<World, "clock" | "ids">;
  readonly writer: Writer;
  readonly lookup: Pick<TendyLookup, "get" | "now" | "watch">;
  readonly mail: (
    from: Hand,
    to: TendyId,
    body: string,
    key: string,
    about: MailAbout,
  ) => Promise<Answer>;
  readonly fyi: (garden: TendyId, words: string) => Promise<Answer>;
  readonly hold: (
    tendy: TendyId,
    garden: TendyId,
    id: SettingId,
    words: string,
  ) => string;
  /** Hands what the person typed or picked on a sign-in card to the step of the sign-in it shows. */
  readonly signIn: (
    at: SignInAt,
    given: string,
    ask: CallId,
  ) => Promise<SignInTold>;
  /** Tells the sign-in under this key that one of its cards ended however it ended, and whether other cards of it are still open. */
  readonly signInEnded: (key: string, otherCards: boolean) => Promise<void>;
  readonly picked: (
    tendy: TendyId,
    picks: readonly AnswerPick[],
    at: At,
  ) => Promise<void>;
  readonly resume: (tendy: TendyId) => Promise<Answer>;
  readonly holdsPage: (tendy: TendyId, region: RegionId) => boolean;
  readonly pageWords: (
    tendy: TendyId,
    region: RegionId,
  ) => { readonly words: string; readonly revision: number } | null;
  readonly program: (
    tendy: TendyId,
    asked: Asked["id"],
    answer: AskAnswer,
  ) => Promise<AskTaken>;
  readonly programAsks: AsyncIterable<TendyTurnEvent>;
  readonly touched: () => void;
  readonly wakes: (tendy: TendyId) => Wake | null;
  readonly pick: (
    tendy: TendyId,
    toolkit: ToolkitId,
    call: OfferedCall,
    words: string,
  ) => Promise<Answer>;
  /** The machine these cards are kept on. */
  readonly machine: MachineId;
  /** Whether a Tendy that is not on the roster has left for good, and is not only out of sight on the machine it ran on. */
  readonly hasLeft: (tendy: TendyId, machine: string) => boolean;
  /** Runs a call in the hand of the toolkit itself. */
  readonly gone: (toolkit: ToolkitId, call: OfferedCall) => Promise<Answer>;
  readonly inName: Readonly<Record<RaisedInName, InName>>;
  readonly overdue: (ask: Call) => void;
  readonly report: Report;
  readonly life: AbortSignal;
};

export type InName = {
  answering(ask: Call, chose: readonly Chose[]): Promise<Taken>;
  clearing(ask: Call): void;
  ended(ask: Call): void;
};

export type AnswerRead =
  | { readonly kind: "answered"; readonly answered: Answered }
  | { readonly kind: "refused"; readonly refusal: Refusal };

export type Waiting = {
  readonly ask: CallId;
  readonly since: At;
  readonly program: boolean;
};

/** Which sign-in a card is for, and the step of it the card shows. */
export type SignInAt = { readonly key: string; readonly step: string };

/** What a sign-in's card asks for: a pick its program waits for, or what its page gives the person. */
export type SignInShows =
  | {
      readonly kind: "asks";
      readonly step: string;
      readonly question: string;
      readonly picks: readonly string[];
    }
  | {
      readonly kind: "page";
      readonly step: string;
      readonly link: SignInLink;
      readonly question: string;
    };

export type SignInTold =
  | { readonly kind: "told"; readonly words: string }
  | { readonly kind: "goesOn" }
  | { readonly kind: "refused"; readonly why: string };

export type SignInAsking = {
  readonly context: string;
  /** Read at the moment the card is written, and null once the sign-in ended. */
  readonly shows: () => SignInShows | null;
  readonly key: string;
  readonly answerBy: At;
  readonly waitsFor: string;
};

export type SecretsAsking = {
  readonly garden: TendyId;
  readonly context: string;
  readonly secrets: readonly {
    readonly id: SettingId;
    readonly label: string;
  }[];
};

export const approvingOf = (
  asks: Pick<Asks, "open"> | null,
  tendy: TendyId,
): { readonly ask: CallId; readonly since: At } | null => {
  const call = asks
    ?.open()
    .find((one) => one.from === tendy && isApproval(one));
  return call === undefined ? null : { ask: call.id, since: call.raisedAt };
};

export type Asks = {
  raise(by: Hand, asked: Raising): Promise<Answer>;
  raiseAs(tendy: TendyId, raised: CodeRaising, by: RaisedAs): Promise<Answer>;
  raiseFor(
    toolkit: ToolkitId,
    tendy: TendyId,
    trouble: Trouble,
    named: TroubleIn,
  ): Promise<Answer>;
  raiseSecrets(tendy: TendyId, asking: SecretsAsking): Promise<Answer>;
  raiseSignIn(tendy: TendyId, asking: SignInAsking): Promise<Answer>;
  /** Shows this step on every open card of the sign-in under this key. */
  signInGoesOn(key: string, shows: SignInShows): Promise<void>;
  /** Closes every open card of the sign-in under this key but the one being answered, and tells each Tendy these words. */
  endSignIn(
    key: string,
    words: string,
    answering: CallId | null,
  ): Promise<void>;
  show(by: Hand, look: Showing): Promise<Answer>;
  showAs(tendy: TendyId, look: Showing, by: RaisedAs): Promise<Answer>;
  /** `stated` is read at the moment the card is written, after any answer to it under way. */
  stateAs(
    tendy: TendyId,
    key: string,
    stated: () => Stated | null,
    by: RaisedAs,
    identical: "keep" | "replace",
  ): Promise<void>;
  revise(by: Hand, revision: Revision): Promise<Answer>;
  known(tendy: TendyId, ask: CallId): KnownAsk | null;
  draw(
    tendy: TendyId,
    drawn: readonly DrawnAsk[],
    shown: readonly KnownAsk[],
    title: string,
  ): Promise<Drawn>;
  answer(
    answering: Answering,
    from: SaidFrom,
    note?: NoteWritten,
  ): Promise<AnswerRead>;
  answeredFrom(ask: CallId, garden: TendyId): Promise<Answer>;
  undo(ask: CallId): Promise<Refusal>;
  dismiss(ask: CallId, from: SaidFrom): Promise<Answer>;
  /** Whether an answer to it only gives the words back to the Tendy that asked, or closing it only takes a notice away. Where it does not, something is done because of it. */
  onlyTells(ask: CallId): boolean;
  dismissAll(tendy: TendyId, why: string): Promise<void>;
  leaving(tendy: TendyId, why: string): void;
  stays(tendy: TendyId): void;
  withdraw(by: Hand, ask: CallId, why: string): Promise<Answer>;
  close(
    by: Hand,
    ask: CallId,
    why: string,
    answeredElsewhere: string | null,
  ): Promise<Answer>;
  cleared(ask: CallId, how: ClearedByCode): Promise<void>;
  wroteTo(tendy: TendyId): Promise<void>;
  open(): readonly Call[];
  troubleOpen(toolkit: ToolkitId): readonly Call[];
  answered(): readonly AnsweredCall[];
  belongsTo(ask: CallId): TendyId | null;
  kept(ask: CallId): AskKept | null;
  standing(ask: string): AskHeld | null;
  waiting(tendy: TendyId): Waiting | null;
  keysOf(tendy: TendyId): readonly PartKey[];
  took(tendy: TendyId): Promise<void>;
  gave(tendy: TendyId): void;
  resume(): Promise<void>;
  stop(): Promise<void>;
};

export type ClearedByCode = Extract<CallClosed, "wrote" | "ran"> | "moved";

type Cleared = Exclude<CallClosed, "answered">;

type Letter = {
  readonly from: Hand;
  readonly key: string;
  readonly body: string;
  readonly about: MailAbout;
  readonly handed: boolean;
};

type State =
  | { readonly kind: "open" }
  | {
      readonly kind: "answered";
      readonly at: At;
      readonly replies: readonly KeptReply[];
      readonly order: number;
      readonly letter: Letter | null;
    }
  | {
      readonly kind: "withdrawn";
      readonly at: At;
      readonly why: string;
      readonly order: number;
    }
  | {
      readonly kind: "closed";
      readonly at: At;
      readonly why: string;
      readonly closer: string;
      readonly order: number;
      readonly letter: Letter | null;
    }
  | { readonly kind: "ended"; readonly at: At; readonly order: number }
  | {
      readonly kind: "handed";
      readonly at: At;
      readonly replies: readonly KeptReply[];
      readonly order: number;
    }
  | { readonly kind: "dismissed"; readonly at: At; readonly order: number }
  | {
      readonly kind: "settled";
      readonly at: At;
      readonly why: string;
      readonly order: number;
    }
  | {
      readonly kind: "cleared";
      readonly at: At;
      readonly how: Cleared;
      readonly order: number;
      readonly letter: Letter | null;
    };

type Settled = Exclude<State, { readonly kind: "open" }>;

type RaisedBy = "itself" | "code";

/** Who picked an option: the person, from here or not, or the time a card had, once it ran out. */
type PickedBy = SaidFrom | "time";
type NoteWritten = (tendy: TendyId, at: At) => Promise<void>;

type SecretsFor = {
  readonly garden: TendyId;
  readonly ids: readonly SettingId[];
};

type Typed = Pick<Part, "secrets" | "signIn">;

const UNTYPED: Typed = { secrets: null, signIn: null };

type PicksRun = {
  readonly toolkit: ToolkitId;
  readonly calls: readonly (OfferedCall | null)[];
};

/** Whom a card is for, with the machine each ran on when it was raised. */
type Gone = {
  readonly tendies: readonly {
    readonly tendy: TendyId;
    readonly machine: string;
  }[];
  readonly call: OfferedCall;
};

type Opened = Pick<
  Call,
  "askedBy" | "key" | "subject" | "map" | "context" | "wants"
>;

type Part = {
  readonly n: number;
  readonly asker: string;
  readonly ask: Call;
  readonly raisedBy: RaisedBy;
  readonly programId: string | null;
  readonly secrets: SecretsFor | null;
  readonly signIn: SignInAt | null;
  readonly runs: PicksRun | null;
  /** Whether it is this machine's own, and stays here wherever Home runs. Its toolkit tells whoever it was raised for, on whatever machine. */
  readonly stays: boolean;
  /** Whether one that stays was raised here for a garden on another machine, which hears the answer as it would there. */
  readonly afar: boolean;
  readonly whenGone: Gone | null;
  readonly state: State;
};

const letterCodec = struct<Letter>({
  from: handCodec,
  key: text,
  body: text,
  about: mailAbout,
  handed: flag,
});

const stateCodec = union<State>({
  open: {},
  answered: {
    at: atCodec,
    replies: list(keptReply),
    order: whole,
    letter: nullable(letterCodec),
  },
  withdrawn: { at: atCodec, why: text, order: whole },
  closed: {
    at: atCodec,
    why: text,
    closer: text,
    order: whole,
    letter: nullable(letterCodec),
  },
  ended: { at: atCodec, order: whole },
  handed: { at: atCodec, replies: list(keptReply), order: whole },
  dismissed: { at: atCodec, order: whole },
  settled: { at: atCodec, why: text, order: whole },
  cleared: {
    at: atCodec,
    how: words<Cleared>(["cleared", "wrote", "ran", "left"]),
    order: whole,
    letter: nullable(letterCodec),
  },
});

const secretsFor = struct<SecretsFor>({
  garden: TendyId,
  ids: list(SettingId),
});

const picksRun = struct<PicksRun>({
  toolkit: ToolkitId,
  calls: list(nullable(struct<OfferedCall>({ tool: text, input: json }))),
});

// A sign-in stops with Tend, so only which one it was is kept, as an older Tend keeps it.
const signInRead: Decoder<SignInAt> = {
  decode: (value, where, refuse) => ({
    key: text.decode(value, where, refuse),
    step: "",
  }),
};

const partCodec: Decoder<Part> = filledSince(
  { stays: false, afar: false, whenGone: null, signIn: null },
  struct<Part>({
    n: whole,
    asker: text,
    ask: askCodec,
    raisedBy: words<RaisedBy>(["itself", "code"]),
    programId: nullable(text),
    secrets: nullable(secretsFor),
    signIn: nullable(signInRead),
    runs: nullable(picksRun),
    stays: flag,
    afar: flag,
    whenGone: nullable(
      struct<Gone>({
        tendies: list(
          struct<Gone["tendies"][number]>({ tendy: TendyId, machine: text }),
        ),
        call: struct<OfferedCall>({ tool: text, input: json }),
      }),
    ),
    state: stateCodec,
  }),
);

const PREFIX = "asks/";

const SEEN = "asks-seen/";

const keptUnder = (prefix: string, id: CallId): PartKey => {
  const key = parsePartKey(`${prefix}${id}`);
  if (typeof key !== "string")
    throw new Error(`${id} cannot be kept on the state document`);
  return key;
};

const keyOf = (id: CallId): PartKey => keptUnder(PREFIX, id);

const answeredOf = (
  part: Part,
): readonly (AnsweredCall & { readonly order: number })[] => {
  const state = part.state;
  if (state.kind === "answered" || state.kind === "handed")
    return [
      {
        ask: part.ask,
        at: state.at,
        replies: state.replies,
        closed: "answered",
        order: state.order,
      },
    ];
  if (state.kind === "cleared")
    return [
      {
        ask: part.ask,
        at: state.at,
        replies: [],
        closed: state.how,
        order: state.order,
      },
    ];
  if (state.kind === "dismissed")
    return [
      {
        ask: part.ask,
        at: state.at,
        replies: [],
        closed: "cleared",
        order: state.order,
      },
    ];
  return [];
};

const seenKeyOf = (id: CallId): PartKey => keptUnder(SEEN, id);

const onPage = (part: Part): boolean => arguedPage(part.ask) !== null;

const orderOf = (part: Part): number =>
  part.state.kind === "open" ? 0 : part.state.order;

// Written only where it is so, so that an older Tend still reads every other card.
const asJson = ({ stays, afar, whenGone, signIn, ...part }: Part): Json =>
  ({
    ...part,
    ...(stays ? { stays } : {}),
    ...(afar ? { afar } : {}),
    ...(whenGone === null ? {} : { whenGone }),
    ...(signIn === null ? {} : { signIn: signIn.key }),
  }) as unknown as Json;

type Unread = {
  readonly key: PartKey;
  readonly id: CallId;
  readonly why: string;
};

type PartsRead = {
  readonly parts: readonly Part[];
  readonly unread: readonly Unread[];
  readonly converted: readonly Part[];
};

// Through 0.0.13 these fields lived on the call, including on looks that never wait.
const storedPart = (raw: Json | null): Json | null => {
  if (!isRecord(raw) || !isRecord(raw.ask) || !isRecord(raw.ask.wants))
    return raw;
  const { holdsUp, answerBy, overdue, argument, wants, ...call } = raw.ask;
  if (
    holdsUp === undefined ||
    answerBy === undefined ||
    overdue === undefined ||
    argument === undefined ||
    ["holdsUp", "answerBy", "overdue", "argument"].some((key) =>
      Object.hasOwn(wants, key),
    )
  )
    return raw;
  return {
    ...raw,
    ask: {
      ...call,
      wants:
        wants.kind === "look"
          ? wants
          : { ...wants, holdsUp, answerBy, overdue, argument },
    },
  };
};

const partsOf = (doc: Doc): PartsRead => {
  const read = doc
    .keys()
    .filter((key) => key.startsWith(PREFIX))
    .map((key) => {
      const raw = doc.part(key);
      const stored = storedPart(raw);
      return {
        key,
        read: decodeWith(partCodec, stored),
        converted: stored !== raw,
      };
    });
  return {
    converted: read.flatMap(({ read: one, converted }) =>
      converted && one.kind === "decoded" ? [one.value] : [],
    ),
    parts: read.flatMap(({ read: one }) =>
      one.kind === "decoded" ? [one.value] : [],
    ),
    unread: read.flatMap(({ key, read: one }) =>
      one.kind === "refused"
        ? [{ key, id: key.slice(PREFIX.length) as CallId, why: one.why }]
        : [],
    ),
  };
};

// A second operation in the same writer batch must see a revision or
// withdrawal even before the live ask list has been updated.
export const openQuestionsIn = (doc: Doc): readonly Call[] =>
  doc.keys().flatMap((key) => {
    if (!key.startsWith(PREFIX)) return [];
    const part = doc.part(key);
    if (!isRecord(part) || !isRecord(part.state) || part.state.kind !== "open")
      return [];
    const read = decodeWith(askCodec, part.ask);
    return read.kind === "decoded" ? [read.value] : [];
  });

export const UNREAD_CLEARED =
  "asks kept in a shape this build does not read were cleared";

const utc = (stamp: At): string => `${stamp.slice(11, 16)} UTC`;

const header = (tag: string, ask: Call): string =>
  `[${tag}] ${ask.id} — asked ${utc(ask.raisedAt)}${ask.subject === undefined ? "" : ` about ${ask.subject}`}${ask.context === "" ? "" : `, while: ${ask.context}`}`;

const isLook = (ask: Call): boolean => ask.wants.kind === "look";

const tellsNobody = (ask: Call): boolean =>
  ask.askedBy === "reminder" && waitOf(ask).kind === "nothing";

const assumed = (ask: Call): readonly string[] => {
  const waited = waitOf(ask);
  return waited.kind === "assumption"
    ? [`You went on assuming: ${waited.assumption}.`]
    : [];
};

const changeLines = (ask: Call): readonly string[] =>
  ask.changes.length === 0 || raisedInName(ask.askedBy) !== null
    ? []
    : [
        "You changed this question before it was answered:",
        ...ask.changes.map((change) => `- ${utc(change.at)}: ${change.why}`),
      ];

type Picked = Extract<CallReply, { readonly kind: "picked" | "edited" }>;

const isPicked = (reply: KeptReply): reply is Picked =>
  reply.kind === "picked" || reply.kind === "edited";

const theirWords = (words: string): readonly string[] =>
  words.trim() === ""
    ? []
    : [`   In their words: ${words.trim().replace(/\n/g, "\n   ")}`];

export const SKIPPED =
  "skipped: the person left it unanswered, so take none of its options, your lean included";

export const OWN_ANSWER =
  "none of its options: the person answered in their own words";

export const HIDDEN_ANSWER = "a hidden answer";

const answeredAs = (reply: KeptReply): string => {
  if (reply.kind === "withheld") return HIDDEN_ANSWER;
  if (reply.kind === "skipped") return SKIPPED;
  if (reply.kind === "words") return OWN_ANSWER;
  return reply.labels.join(", ");
};

// A written answer is the decision. Words attached to a pick or a skip
// belong to the asker alone and never enter another Tendy's context.
const priorDecision = (
  author: string,
  question: Question,
  reply: CallReply,
): string => {
  const asked = `- ${author} · ${question.question} →`;
  if (reply.kind === "skipped") return `${asked} left unanswered`;
  if (reply.kind === "words") return `${asked} “${reply.words.trim()}”`;
  const consequence = question.options.find(
    (option) => option.label === reply.labels[0],
  )?.consequence;
  return [
    `${asked} ${reply.labels.join(", ")}`,
    ...(consequence ? [`  ${consequence}`] : []),
  ].join("\n");
};

const repliedLines = (
  ask: Call,
  replies: readonly KeptReply[],
  said: readonly (readonly string[])[],
): readonly string[] => {
  const questions = questionsOf(ask);
  const asked = askedIn(ask);
  const states = questionStates(questions, replies);
  const linked =
    ask.map !== undefined || questions.some((one) => one.when !== undefined);
  return questions.flatMap((one, index) => {
    const [head, ...under] = asked[index]!.split("\n");
    const reply = replies[index]!;
    const condition =
      one.when === undefined
        ? ""
        : ` (if ${one.when.question} → “${one.when.option}”)`;
    const line = `${index + 1}. ${head}${condition} →`;
    if (states[index] === "excluded")
      return [`${line} does not apply, so take none of its options`];
    const consequence =
      linked && isPicked(reply)
        ? one.options.find((option) => reply.labels.includes(option.label))
            ?.consequence
        : null;
    return [
      `${line} ${answeredAs(reply)}`,
      ...[...under, ...(said[index] ?? [])].map((line) => `   ${line}`),
      ...(consequence ? [`   Shown with this choice: ${consequence}`] : []),
      ...(reply.kind === "withheld" ? [] : theirWords(reply.words)),
    ];
  });
};

const answeredFromBody = (
  ask: Call,
  asker: string,
  replies: readonly KeptReply[],
): string =>
  [
    `The person answered a question from ${asker} while in your garden. It was not yours, and ${asker} has the answer.`,
    ...(ask.subject === undefined ? [] : [ask.subject]),
    ...(ask.context === "" ? [] : [`Asked while: ${ask.context}`]),
    ...repliedLines(ask, replies, []),
  ].join("\n");

const answerBody = (
  ask: Call,
  replies: readonly KeptReply[],
  said: readonly (readonly string[])[],
): string =>
  [
    header("tend answer", ask),
    ...repliedLines(ask, replies, said),
    ...changeLines(ask),
    ...assumed(ask),
    ...(waitOf(ask).kind === "assumption"
      ? [
          "Check the work since then that relied on this, redo what the answer changes, and say what changed.",
        ]
      : []),
  ].join("\n");

const endedLetter = (
  ask: Call,
  tag: "cleared ask" | "closed ask",
  kind: "askCleared" | "askClosed",
  told: readonly string[],
): Pick<Letter, "body" | "about"> => ({
  body: [header(tag, ask), ...told].join("\n"),
  about: {
    kind,
    questions: askedIn(ask),
    told,
  },
});

const closedLetter = (
  ask: Call,
  closer: string,
  why: string,
  elsewhere: string | null,
): Pick<Letter, "body" | "about"> =>
  endedLetter(ask, "closed ask", "askClosed", [
    `Closed by ${closer}: ${why}`,
    ...(elsewhere === null ? [] : [`Answered elsewhere: ${elsewhere}`]),
    ...assumed(ask),
  ]);

const leftLetter = (
  ask: Call,
  replies: readonly CallReply[],
): Pick<Letter, "body" | "about"> =>
  endedLetter(ask, "closed ask", "askClosed", [
    ...repliedLines(ask, replies, []),
    "The person did not answer in time, which counts as that.",
  ]);

const secretsBody = (
  ask: Call,
  secrets: SecretsFor,
  handles: readonly string[],
): string =>
  [
    header("tend answer", ask),
    ...questionsOf(ask).map(
      (one, at) =>
        `${at + 1}. ${one.question} was typed by the person: pass ${JSON.stringify({ id: secrets.ids[at], secret: handles[at] })} in settings.change`,
    ),
    "You never see what they typed. Each handle is held for an hour, and until Tend starts again; nothing is kept until the person picks Save on your proposals card.",
  ].join("\n");

const countRefusal = (
  ask: Call,
  replies: readonly CallReply[],
): string | null => {
  const count = questionsOf(ask).length;
  return replies.length === count
    ? null
    : `${ask.id} asks ${count} question${count === 1 ? "" : "s"}, so it takes ${count} answer${count === 1 ? "" : "s"}, not ${replies.length}`;
};

const typedOf = (
  ask: Call,
  replies: readonly CallReply[],
): readonly string[] | string => {
  const wrong = countRefusal(ask, replies);
  if (wrong !== null) return wrong;
  const blank = questionsOf(ask).find((_, at) => {
    const reply = replies[at]!;
    return reply.kind !== "words" || reply.words.trim() === "";
  });
  return blank === undefined
    ? replies.map((reply) => (reply.kind === "words" ? reply.words : ""))
    : `Type ${blank.question} to answer: it is hidden as you type`;
};

const CLEARED = "The person will not answer this question and cleared it";

const ASK_AGAIN = "ask again only if you still need one";

const untaken = (ask: Call, assumed: boolean): string => {
  if (questionsOf(ask).some((one) => one.options.length > 0))
    return `: none of its options is taken, your lean${assumed ? " and what you assumed" : ""} included`;
  return assumed ? ", so what you assumed is not agreed either" : "";
};

// One message for the whole of it: what a Tendy did under an assumption is as unanswered as its options are.
const clearedTold = (ask: Call): string => {
  const waited = waitOf(ask);
  if (waited.kind !== "assumption")
    return `${CLEARED}${untaken(ask, false)}. Do not wait on an answer, and do not go ahead as if you had one; ${ASK_AGAIN}.`;
  const assumption = waited.assumption.trim().replace(/\.$/, "");
  return `${CLEARED}${untaken(ask, true)}. You went on assuming: ${assumption}. Reconsider what you did under that, and do not build further on it. Do not wait on an answer; ${ASK_AGAIN}.`;
};

const clearedLetter = (ask: Call): Pick<Letter, "body" | "about"> =>
  endedLetter(ask, "cleared ask", "askCleared", [clearedTold(ask)]);

const CLEARED_WORDS: Readonly<Record<Cleared, (part: Part, at: At) => string>> =
  {
    cleared: (part, at) =>
      `${part.ask.id} was cleared by the person at ${at}, without an answer`,
    wrote: (part, at) =>
      `${part.ask.id} was cleared at ${at}, when the person wrote to ${part.asker} again`,
    ran: (part, at) =>
      `${part.ask.id} was cleared at ${at}, when the call it asked about ran`,
    left: (part, at) =>
      `${part.ask.id} closed at ${at}, since the person did not answer in time`,
  };

const SETTING_MOVED = "the setting it asked about holds another value now";

const settledWords = (part: Part, settled: Settled): string => {
  const id = part.ask.id;
  if (settled.kind === "answered")
    return `${id} was answered at ${settled.at}, and the answer has gone to ${part.asker}`;
  if (settled.kind === "withdrawn")
    return `${id} was withdrawn by ${part.asker}: ${settled.why}`;
  if (settled.kind === "closed")
    return `${id} was closed by ${settled.closer}: ${settled.why}`;
  if (settled.kind === "handed")
    return `${id} was answered at ${settled.at}, and the answer has gone to ${part.asker}'s program`;
  if (settled.kind === "dismissed")
    return `${id} was dismissed at ${settled.at}`;
  if (settled.kind === "settled") return `${id} is closed: ${settled.why}`;
  if (settled.kind === "cleared")
    return CLEARED_WORDS[settled.how](part, settled.at);
  return `${id} was closed when ${part.asker}, which asked it, ended`;
};

const CLEARED_FOR_PERSON: Readonly<Record<Cleared, (asker: string) => string>> =
  {
    cleared: () => "this question was cleared without an answer",
    wrote: (asker) =>
      `this question was cleared when you wrote to ${asker} again`,
    ran: () => "the call this question was about has already run",
    left: () => "this question closed, since no answer came in time",
  };

/** What the person reads when they answer a question that is closed. A Tendy reads `settledWords`, which names the ask it can look up. */
const settledForPerson = ({ asker }: Part, settled: Settled): string => {
  if (settled.kind === "answered" || settled.kind === "handed")
    return "this question was already answered";
  if (settled.kind === "withdrawn")
    return `${asker} took this question back: ${settled.why}`;
  if (settled.kind === "closed")
    return `${settled.closer} closed this question: ${settled.why}`;
  if (settled.kind === "dismissed")
    return "this question was already dismissed";
  if (settled.kind === "settled")
    return `this question is closed: ${settled.why}`;
  if (settled.kind === "cleared") return CLEARED_FOR_PERSON[settled.how](asker);
  return `${asker}, which asked this question, has ended`;
};

const programQuestion = (one: Question): AskedQuestion => ({
  words: one.question,
  options: one.options.map((option) => ({
    label: option.label,
    description: option.consequence,
    recommended: option.lean,
  })),
  several: one.several,
  ownWords: one.ownWords === "each option" ? "shown" : one.ownWords,
});

const askedOf = (ask: Call): Asked => ({
  id: askedId(ask.id),
  title: ask.context,
  questions: questionsOf(ask).map(programQuestion),
  deadlineMs: null,
});

const tendyQuestion = (one: AskedQuestion): Question => ({
  question: one.words,
  options: one.options.map((option) => ({
    label: option.label,
    consequence: option.description,
    lean: option.recommended,
    whole: null,
  })),
  several: one.several,
  ownWords:
    one.ownWords === "shown" && one.options.length > 0 && !one.several
      ? "each option"
      : one.ownWords,
  settings: null,
});

const keptAt = (ask: Call, reply: CallReply, at: number): KeptReply =>
  keptReplyOf(questionsOf(ask)[at]?.ownWords ?? "none", reply);

const isHidden = (ask: Call, reply: CallReply, at: number): boolean =>
  keptAt(ask, reply, at).kind === "withheld";

const keptOf = (
  ask: Call,
  replies: readonly CallReply[],
): readonly KeptReply[] => replies.map((reply, at) => keptAt(ask, reply, at));

export const unwrittenAnswer = (
  asks: readonly Call[],
  answering: Answering,
): "hidden" | "unlisted" | null => {
  const ask = asks.find((one) => one.id === answering.ask);
  if (ask === undefined) return "unlisted";
  if (ask.map || answering.together) {
    if (!ask.map || ask.version !== answering.version || !answering.together)
      return "unlisted";
    const ids = new Set(answering.together.map((one) => one.ask));
    const group = sharedQuestions(
      ask.map,
      asks.filter((one) => ids.has(one.id)),
    );
    if (
      !ids.has(ask.id) ||
      !group ||
      !sameJson(group.together, answering.together) ||
      group.questions.length !== answering.replies.length
    )
      return "unlisted";
    return group.members.some(({ call, offset, count }) =>
      answering.replies
        .slice(offset, offset + count)
        .some((reply, at) => isHidden(call, reply, at)),
    )
      ? "hidden"
      : null;
  }
  return answering.replies.some((reply, at) => isHidden(ask, reply, at))
    ? "hidden"
    : null;
};

const offeredOf = (one: Question): string =>
  orJoined(one.options.map((option) => option.label));

const editsRefusal = (
  one: Question,
  reply: CallReply | null,
): string | null => {
  if (reply === null || reply.kind !== "edited") return null;
  const rows = gardenProposal(one.settings)?.rows ?? [];
  const idsOf = (kind: "setting" | "secret"): readonly string[] =>
    rows.flatMap((row) => (row.kind === kind ? [String(row.id)] : []));
  const secrets = idsOf("secret");
  const ids = reply.edits.map((edit) => String(edit.id));
  const stray = ids.find(
    (id) => !idsOf("setting").includes(id) && !secrets.includes(id),
  );
  if (stray !== undefined)
    return `${JSON.stringify(stray)} is not a setting ${JSON.stringify(one.question.split("\n")[0])} lets the person change before it is answered`;
  const typed = reply.edits.find(
    (edit) => secrets.includes(String(edit.id)) && edit.value !== null,
  );
  if (typed !== undefined)
    return `${JSON.stringify(typed.id)} is a secret the person typed: an answer only leaves it out, with null`;
  const twice = ids.find((id, at) => ids.indexOf(id) !== at);
  return twice === undefined
    ? null
    : `${JSON.stringify(twice)} is changed twice in one answer: change each setting once`;
};

const asideRefusal = (
  one: Question,
  reply: Extract<CallReply, { readonly kind: "words" | "skipped" }>,
): string | null =>
  reply.kind === "words" && reply.words.trim() === ""
    ? `${JSON.stringify(one.question)} was answered in your own words, and none were given: write them, or leave the question out`
    : null;

const pickRefusal = (one: Question, reply: CallReply): string | null => {
  const [label, ...more] =
    reply.kind === "picked" || reply.kind === "edited" ? reply.labels : [];
  if (
    label !== undefined &&
    more.length === 0 &&
    one.options.some((option) => option.label === label)
  )
    return null;
  const given =
    label === undefined || more.length > 0
      ? "Pick one option, with any words of yours under it, to answer"
      : `${JSON.stringify(label)} is not an answer to`;
  return `${given} ${JSON.stringify(one.question)}: answer ${offeredOf(one)}`;
};

const replyRefusal = (
  ask: Call,
  one: Question,
  reply: CallReply,
): string | null =>
  (reply.kind === "words" || reply.kind === "skipped") &&
  asidesOf(ask.askedBy, one) === "offered"
    ? asideRefusal(one, reply)
    : pickRefusal(one, reply);

const acceptedOf = (
  ask: Call,
  replies: readonly CallReply[],
): readonly CallReply[] | string => {
  const wrong = countRefusal(ask, replies);
  if (wrong !== null) return wrong;
  const questions = questionsOf(ask);
  const states = questionStates(questions, replies);
  for (const [at, one] of questions.entries()) {
    const reply = replies[at]!;
    if (states[at] === "excluded") {
      if (reply.kind !== "skipped" || reply.words !== "")
        return `Question ${at + 1} does not apply to these answers. Leave it out.`;
      continue;
    }
    const why = replyRefusal(ask, one, reply);
    if (why !== null) return why;
  }
  return replies;
};

const pickedOf = (
  ask: Call,
  replies: readonly CallReply[],
): readonly string[] | string => {
  const accepted = acceptedOf(ask, replies);
  return typeof accepted === "string"
    ? accepted
    : accepted.flatMap((reply) => (isPicked(reply) ? reply.labels : []));
};

const pickedLabels = (reply: KeptReply | undefined): Picked | null =>
  reply !== undefined && isPicked(reply) && reply.labels.length > 0
    ? reply
    : null;

const picksOf = (
  ask: Call,
  replies: readonly KeptReply[],
  page: PickPage,
  from: SaidFrom,
): readonly AnswerPick[] =>
  questionsOf(ask).flatMap((one, at): AnswerPick[] => {
    const picked = pickedLabels(replies[at]);
    if (
      picked === null ||
      !picked.labels.every((label) =>
        one.options.some((option) => option.label === label),
      )
    )
      return [];
    const options = one.options.map((option) => ({
      label: option.label,
      consequence: option.consequence,
    }));
    return [
      {
        line: picked.labels.join(", "),
        how: {
          kind: "answered",
          from,
          ask: ask.id,
          context: ask.context,
          question: one.question,
          options,
          picked: picked.labels,
          words: picked.words,
          page,
        },
      },
    ];
  });

export const skippedWords = (words: string): string =>
  words.trim() === ""
    ? "The person skipped this question."
    : `The person skipped this question: ${words.trim()}`;

const plainReply = (reply: CallReply): Reply => {
  if (reply.kind === "skipped")
    return { kind: "words", words: skippedWords(reply.words) };
  return reply.kind === "words"
    ? reply
    : { kind: "picked", labels: reply.labels };
};

const spokenReply = (reply: CallReply): Reply =>
  reply.kind !== "words" &&
  reply.kind !== "skipped" &&
  reply.words.trim() !== ""
    ? { kind: "words", words: `${reply.labels.join(", ")}: ${reply.words}` }
    : plainReply(reply);

const statedAs =
  (by: AskedBy) =>
  (one: StatedQuestion): Question => ({
    ...statedQuestion(one),
    // Nobody is told how a reminder is answered, so no words are asked for under it.
    ...(by === "reminder" ? { ownWords: "none" } : {}),
  });

export const statedSame = (ask: Call, raised: Stated): boolean =>
  ask.context === raised.context &&
  ask.subject === raised.subject &&
  sameJson(
    questionsOf(ask) as unknown as Json,
    raised.questions.map(statedAs(ask.askedBy)) as unknown as Json,
  );

export const openAsks = async (options: AsksOptions): Promise<Asks> => {
  const {
    world,
    writer,
    lookup,
    mail,
    fyi,
    hold,
    picked,
    resume,
    holdsPage,
    pageWords,
    program,
    programAsks,
    touched,
    pick,
    inName,
    report,
    life,
  } = options;
  const heldOf = (ask: Call): InName | null => {
    const name = raisedInName(ask.askedBy);
    return name === null ? null : inName[name];
  };
  const shownName = (tendy: TendyId, kept: string): string => {
    const now = lookup.get(tendy);
    if (now === null) return kept;
    return now.parent === null ? HOME_NAME : now.name;
  };
  const askerNow = (part: Part): string => shownName(part.ask.from, part.asker);
  const named = (part: Part): Part => ({ ...part, asker: askerNow(part) });
  const parts = new Map<CallId, Part>();
  let openParts: readonly Part[] = [];
  const waiting = new Map<TendyId, Waiting>();
  const updateParts = (
    changed: readonly Part[],
    dropped: readonly Part[],
  ): void => {
    changed.forEach((part) => parts.set(part.ask.id, part));
    dropped.forEach((part) => parts.delete(part.ask.id));
    openParts = [...parts.values()]
      .filter((part) => part.state.kind === "open")
      .sort((a, b) => a.n - b.n);
    waiting.clear();
    openParts.forEach(({ ask }) => {
      if (waitOf(ask).kind !== "blocks") return;
      const first = waiting.get(ask.from);
      const program = ask.askedBy === "program";
      if (first === undefined || (program && !first.program))
        waiting.set(ask.from, { ask: ask.id, since: ask.raisedAt, program });
    });
  };
  const readParts = async (): Promise<readonly Part[]> => {
    const { parts: read, unread, converted } = partsOf(writer.doc());
    if (converted.length > 0)
      await writer.commit(
        () =>
          new Map(converted.map((part) => [keyOf(part.ask.id), asJson(part)])),
      );
    if (unread.length === 0) return read;
    report(
      UNREAD_CLEARED,
      new Error(unread.map((one) => `${one.key}: ${one.why}`).join("\n")),
    );
    await writer
      .commit(
        () =>
          new Map<PartKey, Json | null>(
            unread.flatMap(({ key, id }) => [
              [key, null] as const,
              [seenKeyOf(id), null] as const,
            ]),
          ),
      )
      .catch((error: unknown) =>
        report(
          "the asks kept in a shape this build does not read were not cleared",
          error,
        ),
      );
    return read;
  };
  updateParts(await readParts(), []);
  const sending = new Set<Promise<void>>();
  const { pending: answering, run: answerOnce } = singleFlight<
    CallId,
    AnswerRead
  >();
  const deadlines = new Map<CallId, unknown>();
  const serial = serially();

  const closedBranch = (
    part: Part,
    why: string,
    order: number,
  ): Part & { state: Settled } => ({
    ...part,
    state: {
      kind: "closed",
      at: nowAt(world.clock),
      why,
      order,
      closer: TEND_CLOSER,
      letter: {
        from: TEND_HAND,
        key: `ask-closed-${part.ask.id}`,
        ...closedLetter(part.ask, TEND_CLOSER, why, null),
        handed: false,
      },
    },
  });

  // Settle dangling branches in the same write that removed or replaced
  // their parent. An unrelated contribution on the same map stays open.
  const lostBranches = (updates: readonly Part[]): readonly Part[] => {
    const changed = new Map(updates.map((part) => [part.ask.id, part]));
    const lost: Part[] = [];
    let order = Math.max(nextOrder() - 1, ...updates.map(orderOf));
    for (const parent of changed.values()) {
      for (const part of openParts) {
        const after = part.ask.map?.after;
        if (
          after?.ask !== parent.ask.id ||
          changed.has(part.ask.id) ||
          writer.doc().part(keyOf(part.ask.id)) === null
        )
          continue;
        if (
          parent.state.kind === "open" &&
          after.version === parent.ask.version
        )
          continue;
        const closed = closedBranch(
          part,
          "The question this branch followed is no longer open in that version. No choice was made for your branch. Check the map before asking again.",
          ++order,
        );
        lost.push(closed);
        changed.set(part.ask.id, closed);
      }
    }
    return lost;
  };

  const keep = async (
    updates: readonly Part[],
    starting = false,
  ): Promise<void> => {
    const lost = updates.some(
      (part) => part.ask.map || parts.get(part.ask.id)?.ask.map,
    )
      ? lostBranches(updates)
      : [];
    const changed = [...updates, ...lost];
    const others = [...parts.values()].filter(
      (part) => !changed.some((one) => one.ask.id === part.ask.id),
    );
    const all = [...others, ...changed];
    const settled = all
      .filter((part) => part.state.kind !== "open")
      .sort((a, b) => orderOf(b) - orderOf(a));
    // History is bounded, but undelivered mail must survive a restart.
    const dropped = settled
      .slice(ASKS_KEPT)
      .filter((part) => letterOf(part)?.handed !== false);
    const unseen = [
      ...changed.filter((part) => part.state.kind !== "open"),
      ...dropped,
    ]
      .filter(onPage)
      .map((part) => [seenKeyOf(part.ask.id), null] as const);
    await writer.commit(
      (doc) =>
        new Map<PartKey, Json | null>([
          ...changed.map((part) => [keyOf(part.ask.id), asJson(part)] as const),
          ...dropped.map((part) => [keyOf(part.ask.id), null] as const),
          ...unseen,
          ...expiredChoices(
            doc,
            openParts.map((p) => p.ask),
            all.filter((p) => p.state.kind === "open").map((p) => p.ask),
          ),
        ]),
    );
    updateParts(changed, dropped);
    touched();
    for (const part of lost) {
      disarm(part.ask.id);
      asleep.delete(part.ask.id);
      if (!starting) send(part);
    }
  };

  const nextOrder = (): number =>
    Math.max(0, ...[...parts.values()].map(orderOf)) + 1;

  const letterOf = (part: Part): Letter | null =>
    part.state.kind === "answered" ||
    part.state.kind === "closed" ||
    part.state.kind === "cleared"
      ? part.state.letter
      : null;

  const handed = (id: CallId): Promise<void> =>
    serial(async () => {
      const part = parts.get(id);
      if (part === undefined) return;
      const state = part.state;
      const letter = letterOf(part);
      if (
        letter === null ||
        (state.kind !== "answered" &&
          state.kind !== "closed" &&
          state.kind !== "cleared")
      )
        return;
      await keep([
        { ...part, state: { ...state, letter: { ...letter, handed: true } } },
      ]);
    });

  const seenWhenAsked = async (ask: Call): Promise<void> => {
    const region = arguedPage(ask);
    const seen = region === null ? null : pageWords(ask.from, region);
    await writer.commit(
      () => new Map<PartKey, Json | null>([[seenKeyOf(ask.id), seen]]),
    );
  };

  const pageNow = (ask: Call): PickPage => {
    const region = arguedPage(ask);
    if (region === null) return { kind: "none" };
    const now = pageWords(ask.from, region);
    const seen = writer.doc().part(seenKeyOf(ask.id));
    return now !== null && JSON.stringify(now) === JSON.stringify(seen)
      ? { kind: "shown", words: now.words }
      : { kind: "unkept", region };
  };

  const heardPicks = async (
    ask: Call,
    replies: readonly KeptReply[],
    at: At,
    page: PickPage,
    from: SaidFrom,
  ): Promise<void> => {
    const picks = picksOf(ask, replies, page, from);
    if (picks.length > 0)
      await picked(ask.from, picks, at).catch((error: unknown) =>
        report(
          `the answer to ${ask.id} was not kept in ${ask.from}'s conversation`,
          error,
        ),
      );
  };

  const send = (part: Part): void => {
    const letter = letterOf(part);
    if (letter === null || letter.handed) return;
    const sent = mail(
      letter.from,
      part.ask.from,
      letter.body,
      letter.key,
      letter.about,
    )
      .then(() => handed(part.ask.id))
      .catch((error: unknown) =>
        report(`the answer to ${part.ask.id} was not handed to mail`, error),
      );
    sending.add(sent);
    void sent.finally(() => sending.delete(sent)).catch(() => undefined);
  };

  const found = (id: CallId): Part | Refusal => {
    const part = parts.get(id);
    if (part !== undefined) return part;
    return refusal(
      { kind: "unknown", closest: closest(id, [...parts.keys()]) },
      `no ask ${id} was raised`,
    );
  };

  const isPart = (seen: Part | Refusal): seen is Part => "ask" in seen;

  const signInsEnded = (ended: readonly Part[]): void =>
    ended.forEach((part) => {
      if (part.signIn === null) return;
      const { key } = part.signIn;
      void options
        .signInEnded(
          key,
          openParts.some(
            (one) => one.signIn?.key === key && one.ask.id !== part.ask.id,
          ),
        )
        .catch((error: unknown) =>
          report(`the sign-in of ${part.ask.id} was not stopped`, error),
        );
    });

  const settle = async (part: Part, state: Settled): Promise<Part> => {
    const next: Part = { ...part, state };
    disarm(part.ask.id);
    asleep.delete(part.ask.id);
    await keep([next]);
    signInsEnded([next]);
    return next;
  };

  const settledBy = (part: Part, why: string): Promise<Part> =>
    settle(part, {
      kind: "settled",
      at: nowAt(world.clock),
      why,
      order: nextOrder(),
    });

  const closedByTend = (part: Part, why: string): Promise<Part> =>
    settle(part, closedBranch(part, why, nextOrder()).state);

  const asProgram = (part: Part, answer: AskAnswer): Promise<AskTaken> =>
    program(part.ask.from, askedId(part.programId ?? part.ask.id), answer);

  const dismissNow = async (
    part: Part,
    why: string | null,
  ): Promise<Answer> => {
    const taken = await asProgram(part, { kind: "dismissed" });
    if (taken.kind === "refused") return refused("invalid", taken.why);
    if (taken.kind === "not-waiting") await settledBy(part, taken.why);
    else if (why === null)
      await settle(part, {
        kind: "dismissed",
        at: nowAt(world.clock),
        order: nextOrder(),
      });
    else await settledBy(part, why);
    return done("dismissed", part.ask.id);
  };

  const tells = (part: Part): boolean =>
    isLook(part.ask)
      ? !isApproval(part.ask)
      : part.ask.askedBy !== "program" &&
        part.secrets === null &&
        part.signIn === null &&
        part.runs === null &&
        heldOf(part.ask) === null;

  const openOf = (id: CallId): Part | null => {
    const part = parts.get(id);
    return part !== undefined && part.state.kind === "open" ? part : null;
  };

  const pastDeadline = (id: CallId): void => {
    deadlines.delete(id);
    void serial(async () => {
      const part = openOf(id);
      if (part !== null) await dismissNow(part, PAST_DEADLINE);
    }).catch((error: unknown) =>
      report(`${id} was not dismissed at its deadline`, error),
    );
  };

  const leftOption = (part: Part): string | null =>
    leftOptionOf(part.ask)?.label ?? null;

  /** Words of their own, or none, are no answer such a card runs, so they count as leaving it. */
  const orAsLeft = (given: Answering): Answering => {
    const part = openOf(given.ask);
    const left = part === null ? null : leftOption(part);
    return left === null
      ? given
      : {
          ...given,
          replies: given.replies.map((reply) =>
            reply.kind === "words" || reply.kind === "skipped"
              ? pickedReply(left, reply.words)
              : reply,
          ),
        };
  };

  /** Answers a card with the option that leaving it picks. Null when it has none, or is no longer open. */
  const leave = (id: CallId, by: PickedBy): Promise<AnswerRead> | null => {
    const part = openOf(id);
    const label = part === null ? null : leftOption(part);
    return part === null || label === null
      ? null
      : answerAs(
          {
            ask: id,
            version: part.ask.version,
            replies: [pickedReply(label, "")],
          },
          by,
        );
  };

  const pastItsTime = async (id: CallId): Promise<void> => {
    deadlines.delete(id);
    const left = await leave(id, "time")?.catch(
      (error: unknown): AnswerRead => ({
        kind: "refused",
        refusal: refusal("unreachable", String(error)),
      }),
    );
    if (left?.kind === "answered") return;
    if (left !== undefined)
      report(
        `${id} was left past its time, and what that picks was not run`,
        new Error(left.refusal.why),
      );
    await serial(async () => {
      const part = openOf(id);
      const answers = part === null ? null : answersOf(part.ask.wants);
      if (part === null || answers === null || answers.overdue) return;
      await keep([
        {
          ...part,
          ask: { ...part.ask, wants: { ...answers, overdue: true } },
        },
      ]);
      options.overdue(part.ask);
    }).catch((error: unknown) =>
      report(`${id} was not marked past its time`, error),
    );
  };

  // What leaving a card runs is up only once the daemon resumes.
  let isUp = false;
  const asleep = new Set<CallId>();
  const isAsleep = (part: Part): boolean =>
    leftOption(part) !== null && options.wakes(part.ask.from) !== null;

  const disarm = (id: CallId): void => {
    const deadline = deadlines.get(id);
    if (deadline !== undefined) world.clock.clearTimeout(deadline);
    deadlines.delete(id);
  };

  /** Nobody sees the card of a snoozed garden, so its time stands still, and it has a day from the wake. */
  const followsSleep = (): void => {
    for (const part of openParts) {
      const { id } = part.ask;
      if (isAsleep(part) === asleep.has(id)) continue;
      if (isAsleep(part)) {
        asleep.add(id);
        disarm(id);
        continue;
      }
      asleep.delete(id);
      void serial(async () => {
        const woken = openOf(id);
        const answers = woken === null ? null : answersOf(woken.ask.wants);
        if (woken === null || answers === null) return;
        const answerBy = stampOf(
          Math.max(
            Date.parse(answers.answerBy),
            world.clock.now() + SEEN_AFTER_WAKING_MS,
          ),
        );
        const seen: Part = {
          ...woken,
          ask: { ...woken.ask, wants: { ...answers, answerBy } },
        };
        await keep([seen]);
        timed(seen);
      }).catch((error: unknown) =>
        report(`${id} was not given its time after the wake`, error),
      );
    }
  };

  const isGone = ({ ask, whenGone }: Part): boolean =>
    whenGone !== null &&
    (whenGone.tendies.some(({ tendy, machine }) => {
      const now = lookup.get(tendy);
      return now === null
        ? options.hasLeft(tendy, machine)
        : now.machine !== machine;
    }) ||
      // The one it was raised for counts too, as it does on every other card.
      (whenGone.tendies.every(({ tendy }) => tendy !== ask.from) &&
        lookup.get(ask.from) === null));

  /** Closes the cards of those who are gone. One that is being answered is looked at again after that. */
  const followsGone = (): void => {
    if (!isUp) return;
    for (const { ask } of openParts.filter(isGone))
      void serial(async () => {
        const part = openOf(ask.id);
        if (part === null || answering.has(ask.id) || !isGone(part))
          return null;
        await settle(part, {
          kind: "ended",
          at: nowAt(world.clock),
          order: nextOrder(),
        });
        return part;
      })
        .then(async (part) => {
          if (part === null || part.runs === null || part.whenGone === null)
            return;
          const told = await options.gone(
            part.runs.toolkit,
            part.whenGone.call,
          );
          if (told.kind === "refused") throw new Error(told.refusal.why);
        })
        .catch((error: unknown) =>
          report(`${ask.id} was not closed for those who are gone`, error),
        );
  };

  const timed = (part: Part): void => {
    const answers = answersOf(part.ask.wants);
    if (leftOption(part) !== null && (!isUp || asleep.has(part.ask.id))) return;
    if (
      answers === null ||
      part.ask.askedBy === "program" ||
      tellsNobody(part.ask) ||
      part.state.kind !== "open" ||
      answers.overdue
    )
      return;
    disarm(part.ask.id);
    deadlines.set(
      part.ask.id,
      world.clock.setTimeout(
        () => void pastItsTime(part.ask.id),
        Math.max(0, Date.parse(answers.answerBy) - world.clock.now()),
      ),
    );
  };

  const raiseProgram = (tendy: TendyId, asked: Asked): Promise<void> =>
    serial(async () => {
      const id = CallId.spelled(`ask-${world.ids.mint()}`);
      const n = Math.max(0, ...[...parts.values()].map((part) => part.n)) + 1;
      const now = world.clock.now();
      const ask: Call = {
        id,
        from: tendy,
        askedBy: "program",
        key: null,
        version: 1,
        changes: [],
        context: asked.title,
        wants: {
          kind: "answer",
          questions: asked.questions.map(tendyQuestion),
          wait: { kind: "blocks" },
          holdsUp: null,
          answerBy: stampOf(
            now + (asked.deadlineMs ?? PROGRAM_ANSWER_WITHIN_MS),
          ),
          overdue: false,
          argument: { kind: "none" },
        },
        raisedAt: stampOf(now),
      };
      await keep([
        {
          n,
          asker: lookup.get(tendy)?.name ?? tendy,
          ask,
          raisedBy: "code",
          programId: asked.id,
          secrets: null,
          signIn: null,
          runs: null,
          stays: false,
          afar: false,
          whenGone: null,
          state: { kind: "open" },
        },
      ]);
      if (asked.deadlineMs !== null)
        deadlines.set(
          id,
          world.clock.setTimeout(() => pastDeadline(id), asked.deadlineMs),
        );
    });

  const programPart = (tendy: TendyId, id: string): Part | null =>
    openParts.find(
      (part) => part.ask.from === tendy && part.programId === id,
    ) ?? null;

  const takenBack = (
    tendy: TendyId,
    id: string,
    because: TakenBack,
  ): Promise<void> =>
    serial(async () => {
      const part = programPart(tendy, id);
      if (part !== null) await settledBy(part, TAKEN_BACK[because]);
    });

  const heard = async (told: TendyTurnEvent): Promise<void> => {
    const event = told.event;
    if (event.kind === "asked") await raiseProgram(told.tendy, event.asked);
    if (event.kind === "ask-taken-back")
      await takenBack(told.tendy, event.id, event.because);
  };

  const following = async (): Promise<void> => {
    for await (const told of programAsks)
      await heard(told).catch((error: unknown) =>
        report(`a question from ${told.tendy}'s program was not kept`, error),
      );
  };

  type Raised = Omit<Raising, "questions"> & {
    readonly questions: readonly Question[];
  };

  // A handoff may update the roster before it transfers the ask records.
  const localAuthor = (id: TendyId) => {
    const author = lookup.get(id);
    return author?.machine === options.machine ? author : null;
  };

  const raisedOf = (raised: Raising): Raised => ({
    ...raised,
    questions: raised.questions.map(raisedQuestion),
  });

  const opening = async (
    tendy: TendyId,
    opened: Opened,
    raisedBy: RaisedBy,
    typed: Typed,
    runs: PicksRun | null,
    told: (id: CallId) => Answer,
    stays = false,
    whenGone: Gone | null = null,
  ): Promise<Answer> => {
    const asker = lookup.get(tendy);
    if (asker === null)
      return refused(
        "gone",
        `${tendy} is not on the roster, so nothing would hear the answer`,
      );
    const id = CallId.spelled(`ask-${world.ids.mint()}`);
    const isAfar = !stays && asker.machine !== options.machine;
    const n = Math.max(0, ...[...parts.values()].map((part) => part.n)) + 1;
    const ask: Call = {
      ...opened,
      id,
      from: tendy,
      version: 1,
      changes: [],
      raisedAt: nowAt(world.clock),
    };
    const part: Part = {
      n,
      asker: asker.name,
      ask,
      raisedBy,
      programId: null,
      ...typed,
      runs,
      stays: stays || isAfar,
      afar: isAfar,
      whenGone,
      state: { kind: "open" },
    };
    await keep([part]);
    await seenWhenAsked(ask);
    followsSleep();
    timed(part);
    return told(id);
  };

  const waitsOn =
    (waitsFor: string) =>
    (id: CallId): Answer =>
      queued(waitsFor, { kind: "asks", asks: [id] });

  const waitsForOwn = (
    tendy: TendyId,
    what: string,
    safeChoice: "offered" | "none",
    awake: string,
    map?: SharedMap,
  ): string => {
    const wake = options.wakes(tendy);
    if (wake !== null) return asleepWaitsFor(wake, what, safeChoice);
    if (map) {
      for (const { ask } of openParts) {
        if (!onMap(ask, map)) continue;
        const paused = options.wakes(ask.from);
        if (paused !== null)
          return asleepWaitsFor(paused, "the shared map", safeChoice);
      }
    }
    return awake;
  };

  const raising = async (
    tendy: TendyId,
    raised: Raised,
    raisedBy: RaisedBy,
    askedBy: AskedBy,
    runs: PicksRun | null,
    waitsFor: string,
    stays = false,
    whenGone: Gone | null = null,
  ): Promise<Answer> => {
    const unasked = questionsRefusal(raised.questions);
    if (unasked !== null) return refused("invalid", unasked);
    if (raised.map !== undefined) {
      if (
        raisedBy !== "itself" ||
        askedBy !== "tendy" ||
        runs !== null ||
        raised.questions.some(
          (one) =>
            one.settings !== null ||
            one.options.some((option) => option.whenLeft),
        )
      )
        return refused(
          "invalid",
          "Only a Tendy's own questions can join a shared map.",
        );
      const wrong = sharedRefusal(
        localAuthor(tendy),
        raised.map,
        openParts.map((part) => part.ask),
      );
      if (wrong !== null) return refused("invalid", wrong);
    }
    const { key, holdsUp, context, questions, wait, answerBy, argument } =
      raised;
    return opening(
      tendy,
      {
        askedBy,
        key,
        ...(raised.map === undefined ? {} : { map: raised.map }),
        ...(raised.subject === undefined ? {} : { subject: raised.subject }),
        context,
        wants: {
          kind: "answer",
          questions,
          wait,
          holdsUp,
          answerBy,
          overdue: false,
          argument,
        },
      },
      raisedBy,
      UNTYPED,
      runs,
      waitsOn(waitsFor),
      stays,
      whenGone,
    );
  };

  const CODE_WAITS_FOR = "the person to answer";

  const raisedByCode = (
    tendy: TendyId,
    raised: Omit<Raised, "argument">,
    by: RaisedAs,
    runs: PicksRun | null,
    stays: boolean,
    whenGone: Gone | null,
  ): Promise<Answer> =>
    raising(
      tendy,
      { ...raised, argument: { kind: "none" } },
      "code",
      by,
      runs,
      CODE_WAITS_FOR,
      stays,
      whenGone,
    );

  const openTrouble = (
    toolkit: ToolkitId,
    tendy: TendyId,
    key: string,
  ): Part | null =>
    openParts.find(
      (part) =>
        part.runs?.toolkit === toolkit &&
        part.ask.from === tendy &&
        part.ask.key === key,
    ) ?? null;

  const raiseAs = (
    tendy: TendyId,
    raised: CodeRaising,
    by: RaisedAs,
  ): Promise<Answer> =>
    serial(() =>
      raisedByCode(
        tendy,
        { ...raised, questions: raised.questions.map(raisedQuestion) },
        by,
        null,
        false,
        null,
      ),
    );

  const goneOf = ({ whenGone }: Trouble): Gone | null =>
    whenGone === undefined
      ? null
      : {
          tendies: whenGone.tendies.map((tendy) => ({
            tendy,
            machine: lookup.get(tendy)?.machine ?? "",
          })),
          call: whenGone.call,
        };

  const raiseFor = (
    toolkit: ToolkitId,
    tendy: TendyId,
    trouble: Trouble,
    named: TroubleIn,
  ): Promise<Answer> => {
    const raised = raisingOf(trouble);
    return serial(async () => {
      const open =
        named === "tendy" ? null : openTrouble(toolkit, tendy, raised.key);
      return open === null
        ? raisedByCode(
            tendy,
            { ...raised, questions: raised.questions.map(raisedQuestion) },
            "tendy",
            { toolkit, calls: callsOfOptions(trouble) },
            named === "machine",
            goneOf(trouble),
          ).finally(followsGone)
        : queued(CODE_WAITS_FOR, { kind: "asks", asks: [open.ask.id] });
    });
  };

  const raiseSecrets = (
    tendy: TendyId,
    asking: SecretsAsking,
  ): Promise<Answer> =>
    serial(() =>
      opening(
        tendy,
        {
          askedBy: "tendy",
          key: null,
          context: asking.context,
          wants: {
            kind: "secret",
            signIn: null,
            questions: asking.secrets.map((one) => ({
              question: one.label,
              options: [],
              several: false,
              ownWords: "masked",
              settings: null,
            })),
            wait: { kind: "blocks" },
            holdsUp: null,
            answerBy: stampOf(world.clock.now() + SECRETS_ANSWER_WITHIN_MS),
            overdue: false,
            argument: { kind: "none" },
          },
        },
        "code",
        {
          secrets: {
            garden: asking.garden,
            ids: asking.secrets.map((one) => one.id),
          },
          signIn: null,
        },
        null,
        waitsOn(waitsForOwn(tendy, "them", "none", "the person to type them")),
      ),
    );

  const signInCard = (
    shows: SignInShows,
    answerBy: At,
  ): Pick<Call, "key" | "wants"> => {
    const waits = {
      wait: { kind: "blocks" },
      holdsUp: null,
      answerBy,
      overdue: false,
      argument: { kind: "none" },
    } as const;
    const question = {
      question: shows.question,
      several: false,
      settings: null,
    };
    return shows.kind === "asks"
      ? {
          key: SIGN_IN_ASKS,
          wants: {
            kind: "answer",
            questions: [
              {
                ...question,
                options: shows.picks.map((label) => ({
                  label,
                  consequence: "",
                  lean: false,
                  whole: null,
                })),
                ownWords: "none",
              },
            ],
            ...waits,
          },
        }
      : {
          key: null,
          wants: {
            kind: "secret",
            signIn: shows.link,
            questions: [{ ...question, options: [], ownWords: "masked" }],
            ...waits,
          },
        };
  };

  const raiseSignIn = (tendy: TendyId, asking: SignInAsking): Promise<Answer> =>
    serial(async () => {
      const waits = waitsOn(waitsForOwn(tendy, "it", "none", asking.waitsFor));
      const held = openParts.find(
        (one) => one.signIn?.key === asking.key && one.ask.from === tendy,
      );
      if (held !== undefined) return waits(held.ask.id);
      const shows = asking.shows();
      if (shows === null) return refused("gone", SIGN_IN_OVER);
      return opening(
        tendy,
        {
          askedBy: "tendy",
          context: asking.context,
          ...signInCard(shows, asking.answerBy),
        },
        "code",
        { secrets: null, signIn: { key: asking.key, step: shows.step } },
        null,
        waits,
      );
    });

  const endSignIn = (
    key: string,
    words: string,
    answering: CallId | null,
  ): Promise<void> =>
    serial(async () => {
      const ended = openParts.filter(
        (one) => one.signIn?.key === key && one.ask.id !== answering,
      );
      for (const part of ended) send(await closedByTend(part, words));
    });

  const changedTo = async (part: Part, ask: Call): Promise<void> => {
    const next: Part = { ...part, ask };
    await keep([next]);
    await seenWhenAsked(next.ask);
    timed(next);
  };

  const signInGoesOn = (key: string, shows: SignInShows): Promise<void> =>
    serial(async () => {
      for (const part of openParts.filter((one) => one.signIn?.key === key))
        await changedTo(
          { ...part, signIn: { key, step: shows.step } },
          {
            ...part.ask,
            ...signInCard(shows, answersOf(part.ask.wants)!.answerBy),
            version: part.ask.version + 1,
          },
        );
    });

  const revisedTo = (part: Part, revision: Revision): Promise<void> =>
    changedTo(part, revised(part.ask, revision, nowAt(world.clock)));

  type Stating =
    | { readonly kind: "stated" }
    | { readonly kind: "answering"; readonly done: Promise<AnswerRead> };

  const STATED: Stating = { kind: "stated" };

  const statedNow = (
    tendy: TendyId,
    key: string,
    stated: () => Stated | null,
    by: RaisedAs,
    identical: "keep" | "replace",
  ): Promise<Stating> =>
    serial(async () => {
      const part = openParts.find(
        (one) =>
          one.ask.from === tendy &&
          one.ask.askedBy === by &&
          one.ask.key === key,
      );
      const done = part && answering.get(part.ask.id);
      if (done !== undefined) return { kind: "answering", done };
      const raised = stated();
      const questions =
        raised === null ? [] : raised.questions.map(statedAs(by));
      const unasked =
        raised === null ? null : questionsRefusal(raised.questions);
      if (unasked !== null) throw new Error(unasked);
      if (part === undefined) {
        if (raised !== null)
          await raisedByCode(
            tendy,
            { ...raised, questions },
            by,
            null,
            false,
            null,
          );
        return STATED;
      }
      if (raised === null) await settledBy(part, STATED_EMPTY);
      else if (identical !== "keep" || !statedSame(part.ask, raised))
        await changedTo(
          part,
          restated(
            part.ask,
            {
              ...raised,
              questions,
              argument: { kind: "none" },
              change: STATED_CHANGED,
            },
            nowAt(world.clock),
          ),
        );
      return STATED;
    });

  const stateAs = async (
    tendy: TendyId,
    key: string,
    stated: () => Stated | null,
    by: RaisedAs,
    identical: "keep" | "replace",
  ): Promise<void> => {
    let stating = await statedNow(tendy, key, stated, by, identical);
    while (stating.kind === "answering") {
      await stating.done.catch(() => undefined);
      stating = await statedNow(tendy, key, stated, by, identical);
    }
  };

  const ownKeyed =
    (tendy: TendyId, key: string) =>
    (part: Part): boolean =>
      part.ask.from === tendy &&
      part.raisedBy === "itself" &&
      part.ask.key === key &&
      !isLook(part.ask);

  const keyed = (tendy: TendyId, key: string): Part | null =>
    openParts.find(ownKeyed(tendy, key)) ?? null;

  const noneOpen = (tendy: TendyId, key: string): Answer => {
    const last = [...parts.values()]
      .filter(ownKeyed(tendy, key))
      .sort((a, b) => b.n - a.n)[0];
    if (last === undefined || last.state.kind !== "answered")
      return refused("invalid", NO_ASK_KEYED(key));
    return refused(
      "gone",
      `${last.ask.id} was answered at ${last.state.at} before your change landed, and its answer is on its way to you: wait for it`,
    );
  };

  const argumentRefusal = (
    tendy: TendyId,
    argument: CallArgument,
  ): Answer | null =>
    argument.kind === "page" && !holdsPage(tendy, argument.region)
      ? refused("invalid", ARGUMENT_WITHOUT_PAGE(argument.region))
      : null;

  const raisedOwn = async (tendy: TendyId, asked: Raising): Promise<Answer> => {
    const same = keyed(tendy, asked.key);
    if (same !== null)
      return refused("invalid", REVISE_THE_ASK(asked.key, same.ask.id));
    const pageless = argumentRefusal(tendy, asked.argument);
    if (pageless !== null) return pageless;
    const raised = raisedOf(asked);
    return raising(
      tendy,
      raised,
      "itself",
      "tendy",
      null,
      waitsForOwn(
        tendy,
        "it",
        safeChoiceOf(raised.wait),
        "the person to answer",
        raised.map,
      ),
    );
  };

  const raiseOwn = (tendy: TendyId, asked: Raising): Promise<Answer> =>
    serial(() => raisedOwn(tendy, asked));

  const raise = (by: Hand, asked: Raising): Promise<Answer> =>
    by.kind === "tendy"
      ? raiseOwn(by.tendy, asked)
      : Promise.resolve(refused("denied", ASK_RAISED_BY_ITS_TENDY));

  const shown = (id: CallId): Answer => done("shown", id);

  const showing = async (
    tendy: TendyId,
    look: Showing,
    raisedBy: RaisedBy,
    askedBy: AskedBy,
  ): Promise<Answer> => {
    const unopened = lookRefusal(look.at);
    if (unopened !== null) return refused("invalid", unopened);
    const wants: Wants = { kind: "look", what: look.what, at: look.at };
    const open = openParts.find(
      (part) =>
        part.ask.from === tendy &&
        part.raisedBy === raisedBy &&
        part.ask.askedBy === askedBy &&
        part.ask.key === look.key &&
        isLook(part.ask),
    );
    if (open === undefined)
      return opening(
        tendy,
        { askedBy, key: look.key, context: look.context, wants },
        raisedBy,
        UNTYPED,
        null,
        shown,
      );
    if (
      open.ask.context === look.context &&
      sameJson(open.ask.wants as unknown as Json, wants as unknown as Json)
    )
      return shown(open.ask.id);
    const at = nowAt(world.clock);
    await changedTo(open, {
      ...open.ask,
      context: look.context,
      wants,
      version: open.ask.version + 1,
      changes: [
        ...open.ask.changes,
        { at, why: SHOWN_CHANGED, options: "changed" },
      ],
    });
    return shown(open.ask.id);
  };

  const show = (by: Hand, look: Showing): Promise<Answer> =>
    serial(async () => {
      if (by.kind !== "tendy")
        return refused("denied", LOOK_SHOWN_BY_ITS_TENDY);
      return (
        (look.at.kind === "page"
          ? argumentRefusal(by.tendy, { kind: "page", region: look.at.region })
          : null) ?? showing(by.tendy, look, "itself", "tendy")
      );
    });

  const showAs = (
    tendy: TendyId,
    look: Showing,
    by: RaisedAs,
  ): Promise<Answer> => serial(() => showing(tendy, look, "code", by));

  const revise = (by: Hand, revision: Revision): Promise<Answer> =>
    serial(async () => {
      if (by.kind !== "tendy")
        return refused("denied", ASK_REVISED_BY_ITS_TENDY);
      const part = keyed(by.tendy, revision.key);
      if (part === null) return noneOpen(by.tendy, revision.key);
      const unasked = questionsRefusal(revision.questions);
      if (unasked !== null) return refused("invalid", unasked);
      const map = revision.map;
      if (map !== undefined) {
        if (
          revision.questions.some((one) =>
            one.options.some((option) => option.whenLeft),
          )
        )
          return refused(
            "invalid",
            "A shared question needs an explicit answer.",
          );
        const wrong = sharedRefusal(
          localAuthor(by.tendy),
          map,
          openParts.map((part) => part.ask),
          part.ask.id,
        );
        if (wrong !== null) return refused("invalid", wrong);
      }
      const pageless = argumentRefusal(by.tendy, revision.argument);
      if (pageless !== null) return pageless;
      await revisedTo(part, revision);
      return queued(
        waitsForOwn(
          by.tendy,
          "the changed question",
          safeChoiceOf(revision.wait),
          "the person to answer the changed question",
          revision.map,
        ),
        { kind: "asks", asks: [part.ask.id] },
      );
    });

  const knownPart = (part: Part): KnownAsk =>
    knownOf(part.ask, part.state.kind === "open");

  const known = (tendy: TendyId, ask: CallId): KnownAsk | null => {
    const part = parts.get(ask);
    return part === undefined ||
      part.ask.from !== tendy ||
      part.raisedBy !== "itself"
      ? null
      : knownPart(part);
  };

  const draw = (
    tendy: TendyId,
    drawn: readonly DrawnAsk[],
    shown: readonly KnownAsk[],
    title: string,
  ): Promise<Drawn> =>
    serial(() =>
      drawnBy(
        drawn,
        shown,
        (key) => {
          const part = keyed(tendy, key);
          return part === null ? null : knownPart(part);
        },
        (one) => raisedOwn(tendy, drawnRaising(one, title, world.clock.now())),
      ),
    );

  const changedSince = (part: Part): string => {
    const last = part.ask.changes.at(-1);
    const why = last === undefined ? "" : ` at ${utc(last.at)}: ${last.why}`;
    return `Your answer was not sent, because ${askerNow(part)} changed this question since you read it${why}. The card now shows the question as it stands; answer that one.`;
  };

  const ranPick = async (
    part: Part,
    runs: PicksRun,
    picked: readonly Picked[],
  ): Promise<Taken> => {
    const label = picked[0]?.labels[0];
    const call =
      runs.calls[
        questionsOf(part.ask)[0]?.options.findIndex(
          (option) => option.label === label,
        ) ?? -1
      ] ?? null;
    if (call === null) return takenOf(null);
    const ran = await pick(
      part.ask.from,
      runs.toolkit,
      call,
      picked[0]?.words ?? "",
    );
    return takenOf(ran.kind === "refused" ? ran.refusal : null);
  };

  const taking = async (
    part: Part,
    replies: readonly CallReply[],
  ): Promise<Taken> => {
    const picked = replies.filter(isPicked);
    const held = heldOf(part.ask);
    if (held !== null)
      return held.answering(
        part.ask,
        picked.map((one) => ({
          labels: one.labels,
          edits: one.kind === "edited" ? one.edits : [],
          words: one.words,
        })),
      );
    return part.runs === null
      ? takenOf(null)
      : ranPick(part, part.runs, picked);
  };

  type Begun =
    | { readonly kind: "read"; readonly read: AnswerRead }
    | {
        readonly kind: "taking";
        readonly part: Part;
        readonly replies: readonly CallReply[];
      }
    | {
        readonly kind: "signingIn";
        readonly part: Part;
        readonly at: SignInAt;
        readonly given: string;
        readonly replies: readonly KeptReply[];
      };

  const read = (answered: AnswerRead): Begun => ({
    kind: "read",
    read: answered,
  });

  const refusedRead = (why: Refusal): Begun =>
    read({ kind: "refused", refusal: why });

  // A map is one answer by the person and one durable commit, with one
  // private letter and conversation entry per ask. No option runs a tool.
  const answerMap = async (
    map: SharedMap,
    given: Answering,
    by: PickedBy,
    note?: NoteWritten,
  ): Promise<Begun> => {
    const open = openParts.map((part) => part.ask);
    const group = sharedQuestions(map, open);
    if (
      group === null ||
      group.members.length === 0 ||
      given.together === undefined ||
      !sameJson(group.together, given.together) ||
      by === "time"
    )
      return refusedRead(refusal("invalid", MAP_CHANGED));
    const first = group.members[0]!.call;
    const combined = {
      ...first,
      wants: withQuestions(first.wants, group.questions),
    };
    const replies = acceptedOf(combined, given.replies);
    if (typeof replies === "string")
      return refusedRead(refusal("invalid", replies));
    if (replies.some((reply) => reply.kind === "edited"))
      return refusedRead(
        refusal("invalid", "A shared map cannot change settings."),
      );
    const states = questionStates(group.questions, replies);
    const at = nowAt(world.clock);
    const order = nextOrder();
    const changes: Part[] = [];
    const pages = new Map<CallId, PickPage>();
    const authors = group.members.flatMap(({ call, count }) =>
      Array<string>(count).fill(shownName(call.from, call.from)),
    );
    for (const { call, offset, count, dependencies } of group.members) {
      const part = openOf(call.id);
      if (
        part === null ||
        !tells(part) ||
        part.raisedBy !== "itself" ||
        lookup.get(call.from)?.snooze.kind === "snoozed" ||
        options.wakes(call.from) !== null ||
        sharedRefusal(localAuthor(call.from), call.map!, open, call.id) !== null
      )
        return refusedRead(refusal("invalid", MAP_CHANGED));
      const number = order + changes.length;
      const prior = dependencies
        .filter((index) => states[index] === "open")
        .map((index) =>
          priorDecision(
            authors[index]!,
            group.questions[index]!,
            replies[index]!,
          ),
        );
      const context =
        prior.length === 0
          ? ""
          : [
              "",
              "Decisions your branch depends on",
              ...prior,
              "Use these to check your work. They grant no additional permission.",
            ].join("\n");
      if (states[offset] === "excluded") {
        changes.push(
          closedBranch(
            part,
            `Your branch of “${map.name}” does not apply. No option was taken for your questions.${context}`,
            number,
          ),
        );
        continue;
      }
      const own = replies.slice(offset, offset + count);
      pages.set(call.id, pageNow(call));
      changes.push({
        ...part,
        state: {
          kind: "answered",
          at,
          order: number,
          replies: own,
          letter: {
            from: TEND_HAND,
            key: `ask-answer-${call.id}`,
            about: ABOUT_ANSWER,
            handed: false,
            body: `${answerBody(call, own, [])}\nShared map “${map.name}”${context}`,
          },
        },
      });
    }
    await keep(changes);
    if (note && by === "here") {
      const recipients = new Set(
        changes.flatMap(({ state, ask }) =>
          state.kind === "answered" &&
          state.replies.some(
            (reply) =>
              reply.kind !== "withheld" &&
              reply.kind !== "skipped" &&
              reply.words.trim() !== "",
          )
            ? [ask.from]
            : [],
        ),
      );
      for (const recipient of recipients) await note(recipient, at);
    }
    for (const part of changes) {
      disarm(part.ask.id);
      asleep.delete(part.ask.id);
      if (part.state.kind === "answered")
        await heardPicks(
          part.ask,
          part.state.replies,
          at,
          pages.get(part.ask.id)!,
          by,
        );
      await resume(part.ask.from).catch((error: unknown) =>
        report(
          `${part.ask.from} was not resumed by the answer to ${part.ask.id}`,
          error,
        ),
      );
      send(part);
    }
    return read({
      kind: "answered",
      answered: { ask: given.ask, by: "person", at, replies, undoUntil: at },
    });
  };

  const begin = (
    given: Answering,
    by: PickedBy,
    note?: NoteWritten,
  ): Promise<Begun> =>
    serial(async () => {
      const seen = found(given.ask);
      if (!isPart(seen)) return refusedRead(seen);
      if (seen.state.kind !== "open")
        return refusedRead(
          refusal("gone", settledForPerson(named(seen), seen.state)),
        );
      if (isLook(seen.ask))
        return refusedRead(refusal("invalid", LOOK_UNANSWERED));
      if (answering.has(seen.ask.id))
        return refusedRead(refusal("invalid", ANSWER_UNDER_WAY));
      if (given.version !== seen.ask.version)
        return refusedRead(refusal("invalid", changedSince(seen)));
      if (seen.ask.map !== undefined)
        return answerMap(seen.ask.map, given, by, note);
      if (given.together !== undefined)
        return refusedRead(refusal("invalid", MAP_CHANGED));
      const edited = questionsOf(seen.ask)
        .map((one, at) => editsRefusal(one, given.replies[at] ?? null))
        .find((why): why is string => why !== null);
      if (edited !== undefined) return refusedRead(refusal("invalid", edited));
      if (seen.ask.askedBy === "program")
        return read(await answerProgram(seen, given.replies, by));
      if (seen.secrets !== null)
        return read(await answerSecrets(seen, seen.secrets, given.replies));
      if (seen.signIn !== null) {
        const own =
          seen.ask.wants.kind === "secret"
            ? typedOf(seen.ask, given.replies)
            : pickedOf(seen.ask, given.replies);
        return typeof own === "string"
          ? refusedRead(refusal("invalid", own))
          : {
              kind: "signingIn",
              part: seen,
              at: seen.signIn,
              given: own[0]!,
              replies: keptOf(seen.ask, given.replies),
            };
      }
      const accepted = acceptedOf(seen.ask, given.replies);
      if (typeof accepted === "string")
        return refusedRead(refusal("invalid", accepted));
      if (tells(seen))
        return read(await answered(seen, given, accepted, NOTHING_TAKEN, by));
      return { kind: "taking", part: seen, replies: accepted };
    });

  const settledAfter = (
    given: Answering,
    replies: readonly CallReply[],
    taken: TakenWhole,
    by: PickedBy,
  ): Promise<AnswerRead> =>
    serial(async () => {
      const now = found(given.ask);
      if (!isPart(now)) return { kind: "refused", refusal: now };
      if (now.state.kind !== "open")
        return {
          kind: "refused",
          refusal: refusal(
            "gone",
            ranThenWords(settledForPerson(named(now), now.state)),
          ),
        };
      return answered(now, given, replies, taken, by);
    });

  const answer = (
    answering: Answering,
    from: SaidFrom,
    note?: NoteWritten,
  ): Promise<AnswerRead> => answerAs(orAsLeft(answering), from, note);

  const answerAs = async (
    given: Answering,
    by: PickedBy,
    note?: NoteWritten,
  ): Promise<AnswerRead> => {
    const begun = await begin(given, by, note);
    if (begun.kind === "read") return begun.read;
    if (begun.kind === "signingIn")
      return answerOnce(given.ask, () => answerSignIn(begun));
    const answered = answerOnce(given.ask, async () => {
      const taken = await taking(begun.part, begun.replies);
      if (taken.kind === "refused")
        return { kind: "refused", refusal: taken.refusal };
      return settledAfter(given, begun.replies, taken, by);
    });
    void answered.then(followsGone, followsGone);
    return answered;
  };

  const answered = async (
    seen: Part,
    given: Answering,
    replies: readonly CallReply[],
    taken: TakenWhole,
    by: PickedBy,
  ): Promise<AnswerRead> => {
    const now = nowAt(world.clock);
    const wasLeft = by === "time";
    const untold = tellsNobody(seen.ask) || (seen.stays && !seen.afar);
    const letter: Letter | null =
      untold || taken.kind === "spoken"
        ? null
        : {
            from: TEND_HAND,
            key: `ask-answer-${seen.ask.id}`,
            ...(wasLeft
              ? leftLetter(seen.ask, replies)
              : {
                  body: answerBody(seen.ask, replies, taken.said),
                  about: ABOUT_ANSWER,
                }),
            handed: false,
          };
    const page = pageNow(seen.ask);
    const closing = { at: now, order: nextOrder(), letter };
    const settled = await settle(
      seen,
      wasLeft
        ? { kind: "cleared", how: "left", ...closing }
        : { kind: "answered", replies, ...closing },
    );
    if (taken.kind !== "spoken" && !wasLeft && !seen.stays)
      await heardPicks(seen.ask, given.replies, now, page, by);
    if (!untold)
      await resume(seen.ask.from).catch((error: unknown) =>
        report(
          `${seen.ask.from} was not resumed by the answer to ${seen.ask.id}`,
          error,
        ),
      );
    send(settled);
    return {
      kind: "answered",
      answered: {
        ask: seen.ask.id,
        by: "person",
        at: now,
        replies: given.replies,
        undoUntil: now,
      },
    };
  };

  const answerSecrets = async (
    part: Part,
    secrets: SecretsFor,
    given: readonly CallReply[],
  ): Promise<AnswerRead> => {
    const typed = typedOf(part.ask, given);
    if (typeof typed === "string")
      return { kind: "refused", refusal: refusal("invalid", typed) };
    const handles = typed.map((words, at) =>
      hold(part.ask.from, secrets.garden, secrets.ids[at]!, words),
    );
    return answeredHidden(
      part,
      secretsBody(part.ask, secrets, handles),
      keptOf(part.ask, given),
    );
  };

  const answerSignIn = async (
    begun: Extract<Begun, { readonly kind: "signingIn" }>,
  ): Promise<AnswerRead> => {
    const { at, given, replies } = begun;
    const told = await options.signIn(at, given, begun.part.ask.id);
    if (told.kind === "refused")
      return { kind: "refused", refusal: refusal("invalid", told.why) };
    if (told.kind === "goesOn")
      return answeredNow(begun.part, nowAt(world.clock), replies);
    return serial(async () => {
      const now = found(begun.part.ask.id);
      if (!isPart(now)) return { kind: "refused", refusal: now };
      if (now.state.kind !== "open")
        return {
          kind: "refused",
          refusal: refusal("gone", settledForPerson(named(now), now.state)),
        };
      return answeredHidden(
        now,
        answerBody(now.ask, replies, [[told.words]]),
        replies,
      );
    });
  };

  const answeredNow = (
    part: Part,
    at: At,
    replies: readonly KeptReply[],
  ): AnswerRead => ({
    kind: "answered",
    answered: { ask: part.ask.id, by: "person", at, replies, undoUntil: at },
  });

  const answeredHidden = async (
    part: Part,
    body: string,
    replies: readonly KeptReply[],
  ): Promise<AnswerRead> => {
    const now = nowAt(world.clock);
    const letter: Letter = {
      from: TEND_HAND,
      key: `ask-answer-${part.ask.id}`,
      body,
      about: ABOUT_ANSWER,
      handed: false,
    };
    const settled = await settle(part, {
      kind: "answered",
      at: now,
      replies,
      order: nextOrder(),
      letter,
    });
    await resume(part.ask.from).catch((error: unknown) =>
      report(
        `${part.ask.from} was not resumed by the answer to ${part.ask.id}`,
        error,
      ),
    );
    send(settled);
    return answeredNow(part, now, replies);
  };

  const answerProgram = async (
    part: Part,
    given: readonly CallReply[],
    by: PickedBy,
  ): Promise<AnswerRead> => {
    const asked = askedOf(part.ask);
    const replies = given.map(spokenReply);
    const wrong = answerRefusal(asked, {
      kind: "replies",
      replies: given.map(plainReply),
    });
    if (wrong !== null)
      return { kind: "refused", refusal: refusal("invalid", wrong) };
    const taken = await asProgram(part, { kind: "replies", replies });
    if (taken.kind === "refused")
      return { kind: "refused", refusal: refusal("invalid", taken.why) };
    if (taken.kind === "not-waiting") {
      await settledBy(part, taken.why);
      return { kind: "refused", refusal: refusal("gone", taken.why) };
    }
    const now = nowAt(world.clock);
    const kept = keptOf(part.ask, given);
    await settle(part, {
      kind: "handed",
      at: now,
      replies: kept,
      order: nextOrder(),
    });
    if (by !== "time")
      await heardPicks(part.ask, given, now, pageNow(part.ask), by);
    return {
      kind: "answered",
      answered: {
        ask: part.ask.id,
        by: "person",
        at: now,
        replies: kept,
        undoUntil: now,
      },
    };
  };

  const hearsOf = (garden: TendyId, ask: Call): boolean =>
    ask.askedBy !== "reminder" &&
    garden !== ask.from &&
    growsFrom(
      (id) => lookup.get(id as TendyId)?.parent ?? undefined,
      garden,
      ask.from,
    );

  const answeredFrom = async (id: CallId, garden: TendyId): Promise<Answer> => {
    const part = found(id);
    if (!isPart(part)) return { kind: "refused", refusal: part };
    const { state, ask } = part;
    if (ask.map)
      return refused(
        "denied",
        "Shared answers and their notes are delivered only through the map.",
      );
    if (!hearsOf(garden, ask))
      return refused(
        "denied",
        `${garden} does not grow under the Tendy that asked ${id}, so it is not told the answer`,
      );
    return state.kind === "answered" || state.kind === "handed"
      ? fyi(garden, answeredFromBody(ask, askerNow(part), state.replies))
      : refused("invalid", `${id} has no answer to tell ${garden}`);
  };

  const undo = (id: CallId): Promise<Refusal> =>
    serial(async () => {
      const seen = found(id);
      if (!isPart(seen)) return seen;
      if (seen.state.kind === "answered")
        return refusal(
          "gone",
          `the answer has already gone to ${askerNow(seen)}`,
        );
      if (seen.state.kind === "handed")
        return refusal(
          "gone",
          `the answer has already gone to ${askerNow(seen)}'s program`,
        );
      if (seen.state.kind !== "open")
        return refusal("gone", settledWords(named(seen), seen.state));
      return refusal("invalid", `${id} has no answer to take back`);
    });

  const withdrawNow = async (part: Part, why: string): Promise<Answer> => {
    await settle(part, {
      kind: "withdrawn",
      at: nowAt(world.clock),
      why,
      order: nextOrder(),
    });
    return done("withdrawn", part.ask.id);
  };

  const isRaiser = (part: Part, by: Hand): boolean =>
    by.kind === "tendy" && by.tendy === part.ask.from;

  const settledOrOpen = (id: CallId): Part | Answer => {
    const seen = found(id);
    if (!isPart(seen)) return { kind: "refused", refusal: seen };
    if (seen.state.kind !== "open")
      return refused("gone", settledWords(named(seen), seen.state));
    if (answering.has(id)) return refused("invalid", ANSWER_UNDER_WAY);
    return seen;
  };

  const isOpenPart = (seen: Part | Answer): seen is Part => "ask" in seen;

  /** Whether only the person clears it: Tend asks in a name, or leaving the card is their answer. */
  const isTheirsToClear = (part: Part): boolean =>
    raisedInName(part.ask.askedBy) !== null || leftOption(part) !== null;

  const raisedByTend = (part: Part): Answer =>
    refused(
      "denied",
      `${part.ask.id} was raised by Tend in ${askerNow(part)}'s name, so only the person clears it`,
    );

  const clearNow = async (part: Part): Promise<Answer> => {
    const letter: Letter | null =
      raisedInName(part.ask.askedBy) === null && !isLook(part.ask)
        ? {
            from: TEND_HAND,
            key: `ask-cleared-${part.ask.id}`,
            ...clearedLetter(part.ask),
            handed: false,
          }
        : null;
    send(
      await settle(part, {
        kind: "cleared",
        at: nowAt(world.clock),
        how: "cleared",
        order: nextOrder(),
        letter,
      }),
    );
    heldOf(part.ask)?.clearing(part.ask);
    return done("cleared", part.ask.id);
  };

  const byPerson = (part: Part): Promise<Answer> =>
    part.ask.askedBy === "program" ? dismissNow(part, null) : clearNow(part);

  const withdraw = (by: Hand, id: CallId, why: string): Promise<Answer> =>
    serial(async () => {
      const seen = settledOrOpen(id);
      if (!isOpenPart(seen)) return seen;
      if (by.kind === "person") return byPerson(seen);
      if (!isRaiser(seen, by))
        return refused(
          "denied",
          `${id} is ${askerNow(seen)}'s to withdraw; another Tendy closes it, saying why`,
        );
      if (isTheirsToClear(seen)) return raisedByTend(seen);
      return withdrawNow(seen, why);
    });

  const close = (
    by: Hand,
    id: CallId,
    why: string,
    elsewhere: string | null,
  ): Promise<Answer> =>
    serial(async () => {
      const seen = settledOrOpen(id);
      if (!isOpenPart(seen)) return seen;
      if (isTheirsToClear(seen) && by.kind === "tendy")
        return raisedByTend(seen);
      if (isRaiser(seen, by)) return withdrawNow(seen, why);
      if (by.kind !== "tendy")
        return refused(
          "denied",
          `${id} is closed by a Tendy, in its own hand, or withdrawn by ${askerNow(seen)}`,
        );
      if (why.trim() === "")
        return refused(
          "invalid",
          `closing ${askerNow(seen)}'s ask needs a why: say what made it stale or where it was answered`,
        );
      const closer = shownName(by.tendy, by.tendy);
      const letter: Letter | null = isLook(seen.ask)
        ? null
        : {
            from: by,
            key: `ask-closed-${id}`,
            ...closedLetter(seen.ask, closer, why, elsewhere),
            handed: false,
          };
      send(
        await settle(seen, {
          kind: "closed",
          at: nowAt(world.clock),
          why,
          closer,
          order: nextOrder(),
          letter,
        }),
      );
      return done("closed", id);
    });

  const dismiss = async (id: CallId, from: SaidFrom): Promise<Answer> => {
    const left = await leave(id, from);
    if (left === null) return withdraw(PERSON, id, "");
    return left.kind === "answered" ? done("cleared", id) : left;
  };

  const cleared = (id: CallId, how: ClearedByCode): Promise<void> =>
    serial(async () => {
      const part = openOf(id);
      if (
        part === null ||
        raisedInName(part.ask.askedBy) === null ||
        answering.has(id)
      )
        return;
      if (how === "moved") {
        await settledBy(part, SETTING_MOVED);
        return;
      }
      await settle(part, {
        kind: "cleared",
        at: nowAt(world.clock),
        how,
        order: nextOrder(),
        letter: null,
      });
    });

  const wroteTo = (tendy: TendyId): Promise<void> =>
    serial(async () => {
      const looks = openParts.filter(
        (part) => part.ask.from === tendy && isLook(part.ask),
      );
      if (looks.length > 0)
        await settleAll(looks, (_part, at, order) => ({
          kind: "cleared",
          at,
          how: "wrote",
          order,
          letter: null,
        }));
    });

  const dismissAll = (tendy: TendyId, why: string): Promise<void> =>
    serial(async () => {
      for (const part of openParts.filter(
        (one) => one.ask.from === tendy && one.ask.askedBy === "program",
      ))
        await dismissNow(part, why);
    });

  const settleAll = async (
    settling: readonly Part[],
    stateOf: (part: Part, at: At, order: number) => Settled,
  ): Promise<void> => {
    const now = nowAt(world.clock);
    const first = nextOrder();
    await keep(
      settling.map((part, index) => ({
        ...part,
        state: stateOf(part, now, first + index),
      })),
    );
    signInsEnded(settling);
  };

  const reasons = new Map<TendyId, string>();

  const leaving = (tendy: TendyId, why: string): void => {
    reasons.set(tendy, why);
  };

  const stays = (tendy: TendyId): void => {
    reasons.delete(tendy);
  };

  // The roster and the ask records can move in separate commits. Recheck
  // the durable set at startup and at handoff, including peers imported in
  // the same transfer whose in-memory records have not been loaded yet.
  const outOfScope = (part: Part): boolean => {
    const { map, from } = part.ask;
    const who = lookup.get(from);
    return map !== undefined && who !== null && !canShareIn(who, map);
  };
  const reconcileMaps = async (starting = false) => {
    const mapped = openParts.filter((one) => one.ask.map !== undefined);
    if (!mapped.length) return;
    const saved = partsOf(writer.doc())
      .parts.filter((one) => one.state.kind === "open")
      .map((one) => one.ask);
    const ids = new Set(saved.map((ask) => ask.id));
    const stale = mapped.filter((part) => {
      const { id, map } = part.ask;
      return (
        ids.has(id) &&
        (outOfScope(part) || mapRefusal(map!, saved, id) !== null)
      );
    });
    if (!stale.length) return;
    const next = nextOrder();
    const closed = stale.map((part, i) =>
      closedBranch(
        part,
        "This question no longer belongs to the same map after a move or change of access. No answer was given. Check garden.peers before asking again.",
        next + i,
      ),
    );
    await keep(closed, starting);
    for (const part of closed) {
      disarm(part.ask.id);
      asleep.delete(part.ask.id);
      if (!starting) send(part);
    }
  };

  const left = (roster: Roster): void => {
    const gone = openParts.filter(
      (part) =>
        part.whenGone === null && getTendy(roster, part.ask.from) === null,
    );
    const why = new Map(
      [...reasons].filter(([tendy]) => getTendy(roster, tendy) === null),
    );
    why.forEach((_why, tendy) => reasons.delete(tendy));
    if (!gone.length && !openParts.some(outOfScope)) return;
    void serial(async () => {
      await reconcileMaps();
      const still = gone.filter(
        (part) => parts.get(part.ask.id)?.state.kind === "open",
      );
      if (still.length === 0) return;
      await settleAll(still, (part, at, order) => {
        const said = why.get(part.ask.from);
        return said === undefined
          ? { kind: "ended", at, order }
          : { kind: "settled", at, why: said, order };
      });
      still.forEach((part) => heldOf(part.ask)?.ended(part.ask));
    }).catch((error: unknown) =>
      report("the asks of a Tendy that ended were not closed", error),
    );
  };

  await reconcileMaps(true);
  lookup.watch(left, life);

  const stale = openParts.filter((part) => part.ask.askedBy === "program");
  if (stale.length > 0)
    await settleAll(stale, (_part, at, order) => ({
      kind: "settled",
      at,
      why: STARTED_AGAIN,
      order,
    }));
  for (const part of openParts.filter((one) => one.signIn !== null))
    await closedByTend(part, SIGN_IN_STARTED_AGAIN);
  lookup.watch(followsSleep, life);
  lookup.watch(followsGone, life);
  openParts.forEach(timed);
  void following().catch((error: unknown) =>
    report("the questions of programs were not followed", error),
  );
  const disarmAll = (): void => {
    deadlines.forEach((deadline) => world.clock.clearTimeout(deadline));
    deadlines.clear();
  };
  life.addEventListener("abort", disarmAll, { once: true });

  return {
    raise,
    raiseAs,
    raiseFor,
    raiseSecrets,
    raiseSignIn,
    signInGoesOn,
    endSignIn,
    show,
    showAs,
    stateAs,
    revise,
    known,
    draw,
    answer,
    answeredFrom,
    undo,
    dismiss,
    onlyTells: (id) => {
      const part = openOf(id);
      return part === null || tells(part);
    },
    dismissAll,
    leaving,
    stays,
    withdraw,
    close,
    cleared,
    wroteTo,
    open: () => openParts.map((part) => part.ask),
    troubleOpen: (toolkit) =>
      openParts
        .filter((part) => part.runs?.toolkit === toolkit)
        .map((part) => part.ask),
    answered: () =>
      [...parts.values()]
        .flatMap(answeredOf)
        .sort((a, b) => b.order - a.order)
        .slice(0, ASKS_KEPT)
        .map(({ order: _order, ...one }) => one),
    belongsTo: (id) => parts.get(id)?.ask.from ?? null,
    kept: (id) => {
      const part = parts.get(id);
      return part === undefined
        ? null
        : askKeptOf(part.ask, part.state.kind === "open");
    },
    standing: (id) => {
      const part = parts.get(id as CallId);
      return part === undefined
        ? null
        : { from: part.ask.from, state: part.state.kind };
    },
    waiting: (tendy) => waiting.get(tendy) ?? null,
    keysOf: (tendy) =>
      [...parts.values()]
        .filter((part) => part.ask.from === tendy && !part.stays)
        .map((part) => keyOf(part.ask.id)),
    took: async (tendy) => {
      const taken = (await readParts()).filter(
        (part) => part.ask.from === tendy,
      );
      updateParts(taken, []);
      await serial(() => reconcileMaps());
      followsSleep();
      taken.filter((part) => openOf(part.ask.id) !== null).forEach(timed);
      touched();
    },
    gave: (tendy) => {
      const given = [...parts.values()].filter(
        (part) => part.ask.from === tendy && !part.stays,
      );
      given.forEach((part) => disarm(part.ask.id));
      const before = openParts.map((p) => p.ask);
      updateParts([], given);
      if (
        expiredChoices(
          writer.doc(),
          before,
          openParts.map((p) => p.ask),
        ).length
      )
        void writer
          .commit(
            (doc) => new Map(expiredChoices(doc, before, openQuestionsIn(doc))),
          )
          .catch((error: unknown) =>
            report("Could not remove the transferred board picks", error),
          );
      if (given.some((part) => part.ask.map)) {
        void serial(() => reconcileMaps()).catch((error: unknown) =>
          report(
            "Shared questions could not be reconciled after a transfer",
            error,
          ),
        );
      }
      touched();
    },
    resume: async () => {
      parts.forEach(send);
      isUp = true;
      followsGone();
      openParts.filter((part) => leftOption(part) !== null).forEach(timed);
    },
    stop: async () => {
      disarmAll();
      await Promise.allSettled([...answering.values(), ...sending]);
      await serial.drain();
    },
  };
};
