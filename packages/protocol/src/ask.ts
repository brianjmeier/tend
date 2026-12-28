import { message, type MessageOf } from "./message";
import {
  at,
  filledSince,
  flag,
  json,
  kindFilledSince,
  list,
  nullable,
  isRecord,
  refined,
  sameJson,
  shaped,
  struct,
  text,
  union,
  whole,
  words,
  type At,
  type Shaped,
  type Json,
} from "./decode";
import type { Hand } from "./answer";
import { CallId, RegionId, SettingId, TendyId } from "./ids";
import type { WaitingCall } from "./procedures";
import { listedCritical, type ListedCritical } from "./settings";
import { unnamedReference, unnamedWords } from "./references";
import type { WorkState } from "./state";

export const askerOf = (by: Hand): TendyId | null =>
  by.kind === "tendy" ? by.tendy : null;

export type Whole = { readonly label: string; readonly consequence: string };

export type CallOption = {
  readonly label: string;
  readonly consequence: string;
  readonly lean: boolean;
  readonly whole: Whole | null;
  /** Closing the card, or its time running out, picks this option. */
  readonly whenLeft?: true;
};

const OPTION = {
  label: text,
  consequence: text,
  lean: flag,
  whole: nullable(struct<Whole>({ label: text, consequence: text })),
} as const;

const plainOption = struct<Omit<CallOption, "whenLeft">>(OPTION);

const optionWhenLeft = struct<Required<CallOption>>({
  ...OPTION,
  whenLeft: refined(flag, (value) =>
    value ? null : "must be true, or left out",
  ) as Shaped<true>,
});

// An older Tend refuses a field it does not know, so only the options that have it carry it.
const askOption = shaped<CallOption>(
  { option: plainOption.shape, orWith: optionWhenLeft.shape },
  (value, where, refuse) =>
    (isRecord(value) && Object.hasOwn(value, "whenLeft")
      ? optionWhenLeft
      : plainOption
    ).decode(value, where, refuse),
);

export type OwnWords = "none" | "shown" | "masked" | "each option";

export const ownWordsCodec = words<OwnWords>([
  "none",
  "shown",
  "masked",
  "each option",
]);

// What the daemon says of a proposed setting, for a page that cannot list it. `to` is the whole value in words, null where words would leave some of it out, and `effect` is what the change does where its value does not tell, as with Fallbacks, or tells it only beside all that stays, as with a list.
export type ProposedSays = {
  readonly label: string;
  readonly to: string | null;
  readonly effect: string | null;
  readonly critical: ListedCritical | null;
};

const PROPOSED_HERE = {
  label: text,
  to: nullable(text),
  critical: nullable(listedCritical),
} as const;

const PROPOSED_SAYS = { ...PROPOSED_HERE, effect: nullable(text) } as const;

export type ProposedRow =
  | {
      readonly kind: "setting";
      readonly id: SettingId;
      readonly value: Json;
      readonly now: string;
      readonly says: ProposedSays | null;
    }
  | {
      readonly kind: "secret";
      readonly id: SettingId;
      readonly label: string;
      readonly why: string | null;
    };

// What the person presses to write a set of settings a Tendy proposed.
export const SETTINGS_SAVE = "Save";

export type ProposedHere = Omit<ProposedSays, "effect"> & {
  readonly id: SettingId;
};

export type ProposedSettings =
  | {
      readonly kind: "garden";
      readonly garden: TendyId;
      readonly rows: readonly ProposedRow[];
    }
  | {
      readonly kind: "machine";
      readonly machine: string;
      readonly rows: readonly ProposedHere[];
    };

export type GardenProposal = Extract<
  ProposedSettings,
  { readonly kind: "garden" }
>;

export const gardenProposal = (
  settings: ProposedSettings | null,
): GardenProposal | null =>
  settings !== null && settings.kind === "garden" ? settings : null;

const proposedRow = union<ProposedRow>({
  setting: {
    id: SettingId,
    value: json,
    now: text,
    says: nullable(struct<ProposedSays>(PROPOSED_SAYS)),
  },
  secret: { id: SettingId, label: text, why: nullable(text) },
});

export const proposedSettings = filledSince(
  { kind: "garden" },
  union<ProposedSettings>({
    garden: {
      garden: TendyId,
      rows: list(kindFilledSince("setting", { says: null }, proposedRow)),
    },
    machine: {
      machine: text,
      rows: list(struct<ProposedHere>({ id: SettingId, ...PROPOSED_HERE })),
    },
  }),
);

export type SettingEdit = { readonly id: SettingId; readonly value: Json };

const settingEdit = struct<SettingEdit>({ id: SettingId, value: json });

/** The numbered question starts at 1, as in the person's card and the asker's letter. */
export type QuestionWhen = {
  readonly question: number;
  readonly option: string;
};

export type Question = {
  readonly question: string;
  readonly when?: QuestionWhen;
  readonly options: readonly CallOption[];
  readonly several: boolean;
  readonly ownWords: OwnWords;
  readonly settings: ProposedSettings | null;
};

const QUESTION = {
  question: text,
  options: list(askOption),
  several: flag,
  ownWords: ownWordsCodec,
  settings: nullable(proposedSettings),
};

const leanRefusal = ({ question, options }: Question): string | null => {
  const leans = options.filter((option) => option.lean).length;
  return leans > 1
    ? `${leans} options lean in ${JSON.stringify(question)}; at most one may`
    : null;
};

const plainQuestion = refined(
  struct<Omit<Question, "when">>(QUESTION),
  leanRefusal,
);
const when = struct<QuestionWhen>({ question: whole, option: text });
const linkedQuestion = refined(
  struct<Required<Question>>({ ...QUESTION, when }),
  leanRefusal,
);

export const question = shaped<Question>(
  { question: plainQuestion.shape, optional: { when: when.shape } },
  (value, where, refuse) =>
    (isRecord(value) && Object.hasOwn(value, "when")
      ? linkedQuestion
      : plainQuestion
    ).decode(value, where, refuse),
);

const linkRefusal = (questions: readonly RaisedQuestion[]): string | null => {
  for (const [at, one] of questions.entries()) {
    const link = one.when;
    if (link === undefined) continue;
    const parent = questions[link.question - 1];
    if (
      !Number.isSafeInteger(link.question) ||
      link.question < 1 ||
      parent === undefined ||
      link.question > at
    )
      return `question ${at + 1} needs when.question to name an earlier question, counting from 1`;
    if (
      link.option.trim() === "" ||
      parent.options.filter((option) => option.label === link.option).length !==
        1
    )
      return `question ${at + 1} needs when.option to match exactly one option label on question ${link.question}`;
  }
  return null;
};

export type Wait =
  | { readonly kind: "blocks" }
  | { readonly kind: "assumption"; readonly assumption: string }
  | { readonly kind: "nothing" };

export const wait = union<Wait>({
  blocks: {},
  assumption: { assumption: text },
  nothing: {},
});

export type LookAt =
  | { readonly kind: "page"; readonly region: RegionId }
  | { readonly kind: "link"; readonly url: string }
  | { readonly kind: "file"; readonly path: string }
  | { readonly kind: "none" };

export const lookAt = union<LookAt>({
  page: { region: RegionId },
  link: { url: text },
  file: { path: text },
  none: {},
});

export type Showing = {
  readonly key: string;
  readonly what: string;
  readonly context: string;
  readonly at: LookAt;
};

const OUTSIDE_LINK_BOUND = 8 * 1024;

// What the window hands to the browser, as native/shell/src/outside.rs decides it.
export const opensOutside = (address: string): boolean =>
  new TextEncoder().encode(address).length <= OUTSIDE_LINK_BOUND &&
  /^(?:https?:\/\/[^/?#]|mailto:.)/.test(address) &&
  !/[\s\p{Cc}]/u.test(address);

const NAMED_ADDRESS_BOUND = 80;

const cutAddress = (address: string): string =>
  address.length <= NAMED_ADDRESS_BOUND
    ? address
    : `${address.slice(0, NAMED_ADDRESS_BOUND)}…`;

export const LOOK_NEVER_OPENS = (address: string): string =>
  `the person could not open ${JSON.stringify(cutAddress(address))}: a link starts with https://, http:// or mailto: and has no spaces. For a file give at the kind file with its absolute path, for something you made put it up with board.page and give the kind page, then show again`;

export const lookRefusal = (at: LookAt): string | null =>
  at.kind === "link" && !opensOutside(at.url) ? LOOK_NEVER_OPENS(at.url) : null;

export const plainShowing = (
  key: string,
  what: string,
  context: string,
): Showing => ({ key, what, context, at: { kind: "none" } });

export type CallTrouble =
  | {
      readonly kind: "refused";
      readonly call: WaitingCall;
      readonly why: string;
    }
  | { readonly kind: "unrevived"; readonly why: string }
  | { readonly kind: "chooses"; readonly to: string }
  | {
      readonly kind: "stalled";
      readonly state: Extract<WorkState, { readonly kind: "missed" }>;
    };

export type CallArgument =
  | { readonly kind: "none" }
  | { readonly kind: "page"; readonly region: RegionId };

export const askArgument = union<CallArgument>({
  none: {},
  page: { region: RegionId },
});

export const ARGUMENT_WITHOUT_PAGE = (region: string): string =>
  `the argument names the region ${JSON.stringify(region)} of your board, which holds no page of yours: put the page up there with board.page first, or give the argument kind none`;

export type Waiting = {
  readonly holdsUp: string | null;
  readonly answerBy: At;
  readonly overdue: boolean;
  readonly argument: CallArgument;
};

export type SignInOpens = "atOnce" | "fromTheCard";

export const SIGN_IN_OPENS: readonly SignInOpens[] = ["atOnce", "fromTheCard"];

export type SignInLink = { readonly url: string; readonly opens: SignInOpens };

const signInLinkFields = struct<SignInLink>({
  url: text,
  opens: words(SIGN_IN_OPENS),
});

const signInLink: Shaped<SignInLink> = shaped(
  { either: ["text", signInLinkFields.shape] },
  (value, where, refuse) =>
    typeof value === "string"
      ? { url: value, opens: "fromTheCard" }
      : signInLinkFields.decode(value, where, refuse),
);

export type Wants =
  | ({
      readonly kind: "answer";
      readonly questions: readonly Question[];
      readonly wait: Wait;
    } & Waiting)
  | ({
      readonly kind: "secret";
      readonly signIn: SignInLink | null;
      readonly questions: readonly Question[];
      readonly wait: Wait;
    } & Waiting)
  | ({
      readonly kind: "signIn";
      readonly url: string;
      readonly questions: readonly Question[];
      readonly wait: Wait;
    } & Waiting)
  | { readonly kind: "look"; readonly what: string; readonly at: LookAt }
  | { readonly kind: "trouble"; readonly trouble: CallTrouble };

/** The key of a sign-in's card while its program asks the person yes or no before its page. */
export const SIGN_IN_ASKS = "signIn.asks";

export const isSignIn = ({
  key,
  wants,
}: Pick<Call, "key" | "wants">): boolean =>
  wants.kind === "signIn" ||
  (wants.kind === "secret" && wants.signIn !== null) ||
  (wants.kind === "answer" && key === SIGN_IN_ASKS);

export type Answers = Extract<
  Wants,
  { readonly kind: "answer" | "secret" | "signIn" }
>;

export type KeptWants = Exclude<Wants, { readonly kind: "trouble" }>;

const waiting = {
  holdsUp: nullable(text),
  answerBy: at,
  overdue: flag,
  argument: askArgument,
};

const keptWants = union<KeptWants>({
  answer: { questions: refined(list(question), linkRefusal), wait, ...waiting },
  secret: {
    signIn: nullable(signInLink),
    questions: list(plainQuestion),
    wait,
    ...waiting,
  },
  signIn: { url: text, questions: list(plainQuestion), wait, ...waiting },
  look: { what: text, at: lookAt },
});

/** The option that leaving a card picks, or null when leaving it answers nothing. */
export const leftOptionOf = (call: Pick<Call, "wants">): CallOption | null =>
  questionsOf(call)[0]?.options.find(isWhenLeft) ?? null;

export const answersOf = (wants: Wants): Answers | null =>
  wants.kind === "answer" || wants.kind === "secret" || wants.kind === "signIn"
    ? wants
    : null;

export const questionsOf = (call: Pick<Call, "wants">): readonly Question[] =>
  answersOf(call.wants)?.questions ?? [];

export const withQuestions = <W extends Wants>(
  wants: W,
  questions: readonly Question[],
): W => (answersOf(wants) === null ? wants : { ...wants, questions });

/** What a card asks, as it is called anywhere but on the card. What a program said stays on its sign-in card, which draws it plain. */
export const askedIn = (call: Pick<Call, "key" | "wants">): readonly string[] =>
  questionsOf(call).map(({ question }) =>
    isSignIn(call) ? question.split("\n")[0]! : question,
  );

export const arguedPage = (call: Pick<Call, "wants">): RegionId | null => {
  const answers = answersOf(call.wants);
  return answers !== null && answers.argument.kind === "page"
    ? answers.argument.region
    : null;
};

const NOTHING: Wait = { kind: "nothing" };

export const waitOf = (call: Pick<Call, "wants">): Wait =>
  answersOf(call.wants)?.wait ?? NOTHING;

export const askPage = (wants: Wants): string | null => {
  if (wants.kind === "secret") return wants.signIn?.url ?? null;
  if (wants.kind === "signIn") return wants.url;
  return null;
};

export const signInHost = (url: string): string | null => {
  try {
    const parsed = new URL(url);
    const plain =
      parsed.protocol === "https:" &&
      parsed.username === "" &&
      parsed.password === "";
    return plain && parsed.hostname !== "" ? parsed.hostname : null;
  } catch {
    return null;
  }
};

export type AskedBy =
  "tendy" | "program" | "safety" | "reminder" | "proposal" | "tend";

export const askedByCodec = words<AskedBy>([
  "tendy",
  "program",
  "safety",
  "reminder",
  "proposal",
]);

export type RaisedInName = Extract<AskedBy, "safety" | "reminder" | "proposal">;

export const raisedInName = (askedBy: AskedBy): RaisedInName | null =>
  askedBy === "tendy" || askedBy === "program" || askedBy === "tend"
    ? null
    : askedBy;

export type RaisedAs = Exclude<AskedBy, "program" | "tend">;

export type OptionsChanged = "changed" | "kept";

export type CallChange = {
  readonly at: At;
  readonly why: string;
  readonly options: OptionsChanged;
};

const askChange = struct<CallChange>({
  at,
  why: text,
  options: words<OptionsChanged>(["changed", "kept"]),
});

export type AskVersion = { readonly ask: CallId; readonly version: number };
export type SharedMap = {
  readonly name: string;
  readonly garden: TendyId;
  readonly after: (AskVersion & QuestionWhen) | null;
};
const ASK_VERSION = { ask: CallId, version: whole };
const sharedMap = struct<SharedMap>({
  name: text,
  garden: TendyId,
  after: nullable(
    struct<AskVersion & QuestionWhen>({
      ...ASK_VERSION,
      question: whole,
      option: text,
    }),
  ),
});

export type Call = {
  readonly id: CallId;
  readonly from: TendyId;
  readonly askedBy: AskedBy;
  readonly key: string | null;
  readonly version: number;
  readonly changes: readonly CallChange[];
  readonly subject?: string;
  readonly map?: SharedMap;
  readonly context: string;
  readonly raisedAt: At;
  readonly wants: Wants;
};

export type KeptCall = Omit<Call, "wants"> & { readonly wants: KeptWants };

export const isKept = (call: Call): call is KeptCall =>
  call.wants.kind !== "trouble";

const CALL = {
  id: CallId,
  from: TendyId,
  askedBy: askedByCodec,
  key: nullable(text),
  version: whole,
  changes: list(askChange),
  context: text,
  raisedAt: at,
  wants: keptWants,
};

const plainCall = struct<Omit<Call, "subject" | "map">>(CALL);
const titledCall = struct<Required<Omit<Call, "map">>>({
  ...CALL,
  subject: text,
});
const mappedCall = struct<Required<Omit<Call, "subject">>>({
  ...CALL,
  map: sharedMap,
});
const titledMap = struct<Required<Call>>({
  ...CALL,
  subject: text,
  map: sharedMap,
});
export const ask = shaped<Call>(
  {
    ...(plainCall.shape as object),
    optional: { subject: text.shape, map: sharedMap.shape },
  },
  (value, where, refuse) => {
    const titled = isRecord(value) && Object.hasOwn(value, "subject");
    const mapped = isRecord(value) && Object.hasOwn(value, "map");
    const codec = mapped
      ? titled
        ? titledMap
        : mappedCall
      : titled
        ? titledCall
        : plainCall;
    return codec.decode(value, where, refuse);
  },
);

export type StatedQuestion = Omit<Question, "ownWords">;

export const statedQuestion = (one: StatedQuestion): Question => ({
  ...one,
  ownWords: "each option",
});

export type RaisedQuestion = Omit<StatedQuestion, "settings">;

const isWhenLeft = (option: CallOption): boolean => option.whenLeft === true;

export const raisedQuestion = (one: RaisedQuestion): Question => ({
  ...statedQuestion({ ...one, settings: null }),
  // Words of the person's own would be neither of the answers such a card runs.
  ...(one.options.some(isWhenLeft) ? { ownWords: "none" } : {}),
});

export type Raising = Pick<Call, "context" | "subject" | "map"> &
  Omit<Waiting, "overdue"> & {
    readonly key: string;
    readonly questions: readonly RaisedQuestion[];
    readonly wait: Wait;
  };

export type Revision = Raising & { readonly change: string };

export const NO_OPTIONS =
  "every question needs at least one option, under which the person picks and writes: give each question its options and ask again";

export const lacksOptions = (questions: readonly RaisedQuestion[]): boolean =>
  questions.some((one) => one.options.length === 0);

export const NO_QUESTIONS =
  "an ask needs at least one question, with the options the person picks from: give it its questions and ask again";

export const questionsRefusal = (
  questions: readonly RaisedQuestion[],
): string | null => {
  if (questions.length === 0) return NO_QUESTIONS;
  return lacksOptions(questions) ? NO_OPTIONS : linkRefusal(questions);
};

// In the order the card shows them, so what the question names is known in all that stands under it.
const readOnCard = (raising: Raising): readonly string[] => {
  const options = raising.questions.flatMap((one) => one.options);
  return [
    raising.map?.name ?? "",
    raising.subject ?? "",
    ...raising.questions.map((one) => one.question),
    raising.context,
    raising.holdsUp ?? "",
    ...options.map((one) => one.label),
    ...options.map((one) => one.consequence),
    ...options.flatMap((one) =>
      one.whole === null ? [] : [one.whole.label, one.whole.consequence],
    ),
    raising.wait.kind === "assumption" ? raising.wait.assumption : "",
  ];
};

const unnamedIn = (texts: readonly string[]): string | null => {
  const reference = unnamedReference(texts);
  return reference === null ? null : unnamedWords(reference);
};

// For words a Tendy writes in its own call, where it can write them again. A listener or a toolkit is never held to it, as its refused card would reach nobody.
export const askUnnamed = (raising: Raising): string | null =>
  unnamedIn(readOnCard(raising));

export const revisionUnnamed = (revision: Revision): string | null =>
  unnamedIn([...readOnCard(revision), revision.change]);

export const lookUnnamed = (look: Showing): string | null =>
  unnamedIn([look.what, look.context]);

export type AnsweredBy = "person" | "tendy";

export type CallReply =
  | {
      readonly kind: "picked";
      readonly labels: readonly string[];
      readonly words: string;
    }
  | {
      readonly kind: "edited";
      readonly labels: readonly string[];
      readonly words: string;
      readonly edits: readonly SettingEdit[];
    }
  | { readonly kind: "words"; readonly words: string }
  | { readonly kind: "skipped"; readonly words: string };

export const askReply = union<CallReply>({
  picked: { labels: list(text), words: text },
  edited: { labels: list(text), words: text, edits: list(settingEdit) },
  words: { words: text },
  skipped: { words: text },
});

export type Asides = "offered" | "none";

export const asidesOf = (askedBy: AskedBy, question: Question): Asides =>
  raisedInName(askedBy) === null &&
  question.ownWords === "each option" &&
  question.options.length > 0
    ? "offered"
    : "none";

export type KeptReply = CallReply | { readonly kind: "withheld" };

export type QuestionState = "open" | "waiting" | "excluded";

// A child can only follow an actual pick on an open branch. A draft further
// down a branch that no longer applies cannot open any of its descendants.
export const questionStates = (
  questions: readonly Pick<Question, "when">[],
  replies: readonly (KeptReply | null)[],
): readonly QuestionState[] => {
  const states: QuestionState[] = [];
  for (const { when } of questions) {
    if (when === undefined) {
      states.push("open");
      continue;
    }
    const parent = when.question - 1;
    const reply = replies[parent];
    if (states[parent] !== "open") states.push(states[parent] ?? "excluded");
    else if (reply === null || reply === undefined) states.push("waiting");
    else
      states.push(
        (reply.kind === "picked" || reply.kind === "edited") &&
          reply.labels.includes(when.option)
          ? "open"
          : "excluded",
      );
  }
  return states;
};

export const keptReply = union<KeptReply>({
  picked: { labels: list(text), words: text },
  edited: { labels: list(text), words: text, edits: list(settingEdit) },
  words: { words: text },
  skipped: { words: text },
  withheld: {},
});

export const keptReplyOf = (ownWords: OwnWords, reply: CallReply): KeptReply =>
  ownWords === "masked" && reply.kind === "words"
    ? { kind: "withheld" }
    : reply;

export const pickedReply = (label: string, words: string): CallReply => ({
  kind: "picked",
  labels: [label],
  words,
});

export type Answered = {
  readonly ask: CallId;
  readonly by: AnsweredBy;
  readonly at: At;
  readonly replies: readonly KeptReply[];
  readonly undoUntil: At;
};

export const answered = struct<Answered>({
  ask: CallId,
  by: words<AnsweredBy>(["person", "tendy"]),
  at,
  replies: list(keptReply),
  undoUntil: at,
});

export type CallClosed = "answered" | "cleared" | "wrote" | "ran" | "left";

export const askClosed = words<CallClosed>([
  "answered",
  "cleared",
  "wrote",
  "ran",
  "left",
]);

export type AnsweredCall = {
  readonly ask: Call;
  readonly at: At;
  readonly replies: readonly KeptReply[];
  readonly closed: CallClosed;
};

export const answeredAsk: Shaped<AnsweredCall> = struct<AnsweredCall>({
  ask,
  at,
  replies: list(keptReply),
  closed: askClosed,
});

const REPLY_FIELDS = {
  ...ASK_VERSION,
  replies: list(askReply),
};
const singleAnswer = message(REPLY_FIELDS);
const together = list(struct<AskVersion>(ASK_VERSION));
const sharedAnswer = message({ ...REPLY_FIELDS, together });
export type Answering = MessageOf<typeof singleAnswer> & {
  readonly together?: readonly AskVersion[];
};
export const answering = shaped<Answering>(
  { ...(singleAnswer.shape as object), optional: { together: together.shape } },
  (value, where, refuse) =>
    (isRecord(value) && Object.hasOwn(value, "together")
      ? sharedAnswer
      : singleAnswer
    ).decode(value, where, refuse),
);

export type Dismissing = { readonly ask: CallId };

export const dismissing = struct<Dismissing>({ ask: CallId });

export const REVISE_THE_ASK = (key: string, id: CallId): string =>
  `you already have an open ask keyed ${JSON.stringify(key)}, ${id}: change it in place with messages.revise, giving what changed and why, or withdraw it before you ask again`;

export const NO_ASK_KEYED = (key: string): string =>
  `you have no open ask keyed ${JSON.stringify(key)} to change: raise it with messages.ask, or revise one of your own open asks by its key`;

const choicesOf = (questions: readonly Question[]): string =>
  JSON.stringify(
    questions.map((one) => [
      one.when?.question,
      one.when?.option,
      one.options.map((option) => option.label),
    ]),
  );

export type Restating = Omit<Revision, "questions"> & {
  readonly questions: readonly Question[];
};

export const revised = (ask: Call, revision: Revision, at: At): Call =>
  restated(
    ask,
    { ...revision, questions: revision.questions.map(raisedQuestion) },
    at,
  );

const answersRestated = (
  wants: Wants,
  { questions, wait, holdsUp, answerBy, argument }: Restating,
): Answers => {
  const restating = {
    questions,
    wait,
    holdsUp,
    answerBy,
    argument,
    overdue: false,
  };
  const answers = answersOf(wants);
  return answers === null
    ? { kind: "answer", ...restating }
    : { ...answers, ...restating };
};

export const restated = (ask: Call, revision: Restating, at: At): Call => {
  const { map: _prevMap, subject: _prevSubject, ...rest } = ask;
  return {
    ...rest,
    ...(revision.map === undefined ? {} : { map: revision.map }),
    ...(revision.subject === undefined ? {} : { subject: revision.subject }),
    context: revision.context,
    wants: answersRestated(ask.wants, revision),
    version: ask.version + 1,
    changes: [
      ...ask.changes,
      {
        at,
        why: revision.change,
        options:
          sameJson(ask.map ?? null, revision.map ?? null) &&
          choicesOf(questionsOf(ask)) === choicesOf(revision.questions)
            ? "kept"
            : "changed",
      },
    ],
  };
};
