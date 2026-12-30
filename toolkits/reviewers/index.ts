import {
  readingState,
  receivedAll,
  receiverTool,
  START_ENDED,
  type Received as Batch,
  type ItemOutcome,
} from "../reading/index";
import { PATHS_AT_MOST, validTopic, validPath } from "../memory/limits";
import { byReviewCheck } from "../pr/acting";
import { wrongRisks } from "../pr/agreeing";
import { risksCodec } from "../pr/explained";
import { isAdr } from "../pr/gates";
import { hazardsCodec, type Hazards } from "../pr/hazards";
import { REVIEW_UNCHECKED } from "../pr/review";
import { ADR_LABEL, adrLabelOf, DEFAULT_RULINGS } from "../pr/rulings";
import { wrongReason } from "../pr/verdicts";
import {
  alive,
  answeredByThePerson,
  type InferToolInput,
  BOARD_CALL_REGIONS,
  TOOL_DEADLINE_MS,
  callerOf,
  decodedOr,
  decodeWith,
  defineToolkit,
  own,
  words,
  doneAll,
  done,
  flag,
  filledSince,
  isRecord,
  json,
  list,
  nullable,
  outcomeOf,
  refusal,
  refused,
  refusesNothing,
  REPOSITORY,
  resting,
  struct,
  githubProjectAt,
  text,
  valueOf,
  whole,
  getTendy,
  type Answer,
  type Decoder,
  type Ending,
  type Got,
  type Json,
  type Outcome,
  type Stored,
  type Tend,
  type TendyId,
} from "tend";

import { mayPass } from "../github/client";
import {
  receiptAt,
  recordPost,
  settled,
  type PostedAt,
  type Receipt,
  type Settlements,
} from "./receipts";

import {
  activeAttempts,
  attempt,
  matchesAttempt,
  submission,
  submissionOf,
  type Attempt,
  type AttemptKey,
  type Submission,
} from "./attempt";
import {
  publishOn,
  postOn,
  priorOf,
  type GitHubVerdict,
} from "./compatibility";
import * as checklist from "./checklist";
import {
  closeDecision,
  closeLabelled,
  decisionFor,
  hasLabelled,
  syncDecision,
  syncLabelled,
} from "./decision";
import {
  askToKeepReviewing,
  AUTO_REVIEW,
  AUTO_REVIEW_LABEL,
  noteOlder,
  OLD_AUTO_REVIEW,
} from "./keep-reviewing";
import * as manual from "./manual";
import { ownerOf, WATCH } from "./ownership";
import {
  queuedMemory,
  recordWithMemory,
  sendMemories,
  type Memory,
} from "./memory";
import { tally, type Update } from "./progress";
import {
  AUTHOR_RULES,
  authors,
  authorsBoard,
  authorsKey,
  isListed,
  NO_AUTHORS,
  sameLogin,
  withSeen,
  type Authors,
} from "./authors";
import { boardOf, type Posted, type Standing } from "./board";
import {
  draft as draftShape,
  dueOf,
  findingId,
  heldPosting,
  CHECK_A_FINDING,
  judgment,
  type Draft,
  type Posting,
} from "./checking";
import {
  linesOf,
  pathOf,
  splitReview,
  VERDICTS,
  wordsWith,
  type Patch,
  type Split,
  type Typed,
  type Verdict,
} from "./findings";
import {
  claimOf,
  eligibleOf,
  guard,
  guardianOf,
  hereOf,
  isSameRepository,
  refusedOf,
  seen,
  takenOf,
  waitedOn,
  type At,
  type Guard,
  type Head,
  type Known,
  type Pick,
  type Repository,
  type Seen,
  type Waiting,
} from "./guardians";
import {
  CLEARED,
  draftCard,
  DECISIONS,
  heldCard,
  hold,
  isHeld,
  HOLD_INPUT,
  explanation,
  heldHazards,
  wrongExplanation,
  type Explanation,
  reviewBoard,
  type HeldDraft,
  type HeldStanding,
  type Hold,
  type Settled,
} from "./hold";
import {
  asksOf,
  compactFacts,
  facts,
  intakeOf,
  isBot,
  isOurs,
  roundAt,
  shape,
  type Facts,
  type Intake,
} from "./intake";
import {
  choicesOf,
  REVIEW_CARRIES,
  setUpOf,
  tearDownOf,
  watchSetting,
} from "./setup";
import {
  HELD_FOR_THE_PERSON,
  uncarriedHereWords,
  type Uncarried,
  lostWords,
  refusedStartWords,
  reviewedAbout,
  unlistedWords,
  unseenWords,
  LOOKOUT_ENDS,
  adrWhy,
  ALREADY_POSTED,
  BACK_TO_REVIEWED,
  BEING_POSTED,
  RECORD_GONE,
  APPROVAL_KEPT,
  APPROVAL_ALREADY_KEPT,
  HELD_AGAIN,
  ONLY_ITS_OWN_PRESS,
  PRIVATE_REVIEW,
  REPOSITORY_MOVED,
  STOPPED,
  STOPPED_LETTER,
  AUTO_OFF,
  briefOf,
  CLEAR_LETTER,
  conflictWhy,
  DRAFT_WHY,
  failingWhy,
  UNKNOWN_WHY,
  waitLetter,
  waitsWords,
  CLOSED_ENDS,
  conflictLine,
  failingLine,
  headMovedWords,
  unmovedWords,
  heldLine,
  HOLD_TAKEN,
  needsYesWords,
  NOT_EXERCISED,
  NO_REASON,
  noRepositoryWords,
  NOT_A_TENDY,
  NOT_OPEN,
  NOTHING_HANDED,
  NOTHING_HELD,
  notAnAuthor,
  NOT_SEEN,
  NOT_WANTED,
  ONLY_HERE,
  ONLY_THE_PERSON,
  PRESS_MOVED,
  STARTED_BY_THE_PERSON,
  STARTS_ON_THE_NEXT_LOOK,
  TAKEN_OFF_BY_THE_PERSON,
  UNKEPT,
  allDroppedLetter,
  BEING_CHECKED,
  CHECKED_BEFORE,
  CHECKED_FIRST,
  CHECKER_FIRST,
  NOTHING_DRAFTED,
  NOTHING_TO_CHECK,
  notPostedLetter,
  ONLY_THE_PERSON_POSTS,
  unchangedLineWords,
  unchangedPathWords,
  unstartedWhy,
} from "./words";

export {
  ALREADY_POSTED,
  BEING_POSTED,
  adrWhy,
  NOTHING_HELD,
  ONLY_ITS_OWN_PRESS,
  REPOSITORY_MOVED,
  STOPPED,
  STOPPED_LETTER,
  APPROVAL_KEPT,
  APPROVAL_ALREADY_KEPT,
  ASK_INSTEAD,
  POST_ASKS,
  AUTO_OFF,
  NOT_WANTED,
  briefOf,
  CLEAR_LETTER,
  waitLetter,
  waitsWords,
  CLOSER_LOOK,
  notAnAuthor,
  ONLY_HERE,
  TAKEN_OFF_BY_THE_PERSON,
  CLOSED_ENDS,
  conflictLine,
  failingLine,
  headMovedWords,
  heldLine,
  HOLD_TAKEN,
  needsYesWords,
  NO_REASON,
  NOT_OPEN,
  ONLY_THE_PERSON,
  PRESS_MOVED,
  STARTED_BY_THE_PERSON,
  STARTS_ON_THE_NEXT_LOOK,
  UNKEPT,
} from "./words";

export const LOOK_MS = 5 * 60_000;

const BOARD_MS = 60_000;

const GARDEN = [
  'root = Stack("stack", [head, talk])',
  "head = Head([strips])",
  "strips = Strips()",
  'asks = Asks("inside")',
  'waiting = Proposals("asks")',
  'page = Page("canvas")',
  "regions = Regions()",
  'comments = Comments("right")',
];

const DESK = [
  ...GARDEN,
  'talk = Conversation("Talk", [asks, waiting, actions, pulls, page, regions, comments])',
  'actions = Stack("row", [manual, rules])',
  'manual = Listed("manual")',
  'rules = More("Approval rules", "users", [authors])',
  'authors = Columns("authors")',
  'pulls = Columns("pulls")',
].join("\n");

const REVIEW = [
  ...GARDEN,
  'talk = Conversation("Talk", [asks, waiting, held, page, regions, comments])',
  'held = Columns("held")',
].join("\n");

export { AUTO_REVIEW };

export { WATCH };

export const GUARDIANS = "reviewers.guardians";

export const GUARDING = ["off", "show", "hand"] as const;

type Guarding = (typeof GUARDING)[number];

const GUARDING_WORDS: Readonly<Record<Guarding, string>> = {
  off: "Off: every review is read here",
  show: "Show who would guard it, and read it here",
  hand: "Hand it to its guardian",
};

export const TAKE_MS = 60_000;

const MARK_MS = 5 * 60_000;

const FRESH_MS = MARK_MS + 2 * TAKE_MS;

const REMEMBERED_LINES = 6;

const REMEMBERED_AT_MOST = 600;

export const REVIEWER_ROLE = "reviewer";

export const CHECKER_ROLE = "reader";

const STARTED_HERE = [REVIEWER_ROLE, CHECKER_ROLE];

const GITHUB_VERDICT: Readonly<Record<Verdict, GitHubVerdict>> = {
  approve: "approve",
  changes: "request-changes",
};

const THEN = "reviewers.reviewed";

type Pull = Repository & { readonly number: number; readonly link: string };

type Reviewing = {
  readonly tendy: string;
  readonly head: string;
  readonly round: number;
  readonly assigned: number;
  readonly waits: string | null;
};

const postedAt = filledSince(
  { handedTo: null },
  struct<PostedAt>({
    head: text,
    round: whole,
    verdict: words<Verdict>(VERDICTS),
    by: words<Posted["by"]>(["reviewer", "person"]),
    handedTo: nullable(text),
  }),
);

type Kept = Pull &
  Settlements & {
    readonly review: Reviewing | null;
    readonly told: readonly string[];
    readonly asks: readonly string[];
    readonly hold: Hold | null;
    readonly pressed: At | null;
    readonly posting: Attempt | null;
    readonly otherHeads: readonly Attempt[];
    readonly lastSubmission: Submission | null;
  };

const kept = filledSince(
  {
    earlierPosts: [],
    otherHeads: [],
    lastSubmission: null,
    confirmedAttempt: null,
  },
  struct<Kept>({
    owner: text,
    repo: text,
    number: whole,
    link: text,
    review: nullable(
      struct<Reviewing>({
        tendy: text,
        head: text,
        round: whole,
        assigned: whole,
        waits: nullable(text),
      }),
    ),
    posted: nullable(postedAt),
    earlierPosts: list(
      struct<Receipt>({ posted: postedAt, confirmedAttempt: nullable(text) }),
    ),
    told: list(text),
    asks: list(text),
    hold: nullable(hold),
    pressed: nullable(struct<At>({ head: text, round: whole })),
    posting: nullable(attempt),
    otherHeads: list(attempt),
    confirmedAttempt: nullable(text),
    lastSubmission: nullable(submission),
  }),
);

type Listed =
  | { readonly kind: "read"; readonly facts: Facts }
  | { readonly kind: "failed"; readonly number: number };

const SETTLED: Outcome = { kind: "settled" };

const CANVAS = "canvas";

const drawnHere = (tend: Tend): boolean =>
  tend.madeBy.kind === "pressed" &&
  tend.madeBy.pressed.drawnBy.kind === "toolkit" &&
  String(tend.madeBy.pressed.drawnBy.toolkit) === "reviewers";

const watcherOf = (tend: Tend): TendyId | null => {
  const me = callerOf(tend);
  const role = me === null ? null : (getTendy(tend.roster(), me)?.role ?? null);
  return role === null || STARTED_HERE.includes(String(role)) ? null : me;
};

const prefixOf = (lookout: TendyId, repository: Repository): string =>
  `${lookout}/${repository.owner}/${repository.repo}#`.toLowerCase();

const keyOf = (
  lookout: TendyId,
  pull: Repository & { readonly number: number },
): string => `${prefixOf(lookout, pull)}${pull.number}`;

const isStartedBy = (tend: Tend, tendy: string, parent: string): boolean => {
  const entry = getTendy(tend.roster(), tendy as TendyId);
  return entry !== null && entry.parent === parent;
};

const keptIn = (raw: Json | null): Kept | null =>
  decodedOr<Kept | null>(kept, raw, null);

type Found = { readonly key: string; readonly kept: Kept | null };

const keptOf = async (tend: Tend, key: string): Promise<Kept | null> =>
  keptIn(await tend.store.get(key));

const keptAt = (
  tend: Tend,
  keys: readonly string[],
): Promise<readonly Found[]> =>
  Promise.all(
    keys.map(async (key) => ({ key, kept: await keptOf(tend, key) })),
  );

const lookoutOfKey = (key: string): string => key.slice(0, key.indexOf("/"));

const GUARDS = "guards ";

const guardsKey = (tendy: string): string => `${GUARDS}${tendy}`;

const ASK = "ask ";

const askPrefix = (guardian: string): string => `${ASK}${guardian} `;

const askKey = (guardian: string, record: string): string =>
  `${askPrefix(guardian)}${record}`;

const TOOK = "took ";

const tookPrefix = (guardian: string): string => `${TOOK}${guardian} `;

const tookKey = (guardian: string, record: string): string =>
  `${tookPrefix(guardian)}${record}`;

const PARTS = [
  "starting",
  "manual",
  "guard",
  "draft",
  "progress",
  "comment",
  "decision",
  "explanation",
  "hazards",
  "labelled",
] as const;

type Part = (typeof PARTS)[number];

const partKey = (part: Part, record: string): string => `${part} ${record}`;

const WORDED = [...PARTS.map((part) => partKey(part, "")), ASK, TOOK, GUARDS];

const isRecordKey = (key: string): boolean =>
  key.includes("#") && !WORDED.some((prefix) => key.startsWith(prefix));

type Reviewed = {
  readonly key: string;
  readonly kept: Kept;
  readonly review: Reviewing;
};

const recordsOfReviewer = async (
  tend: Tend,
  tendy: string,
): Promise<readonly Reviewed[]> => {
  const all = await keptAt(tend, (await tend.store.keys()).filter(isRecordKey));
  return all.flatMap(({ key, kept }) =>
    kept !== null && kept.review !== null && kept.review.tendy === tendy
      ? [{ key, kept, review: kept.review }]
      : [],
  );
};

const isOwnedBy = (tendy: string): ((key: string) => boolean) => {
  const records = `${tendy}/`.toLowerCase();
  const prefixes = [
    records,
    ...PARTS.map((part) => partKey(part, records)),
    askPrefix(tendy),
    tookPrefix(tendy),
  ];
  return (key) =>
    prefixes.some((prefix) => key.startsWith(prefix)) ||
    key === guardsKey(tendy);
};

type Chosen =
  | { readonly kind: "none" }
  | { readonly kind: "delayed" }
  | { readonly kind: "repository"; readonly repository: Repository }
  | { readonly kind: "unnamed"; readonly chosen: string };

const chosenOf = async (tend: Tend): Promise<Chosen> => {
  const read = tend.setting(REPOSITORY, text);
  return chosenRepository(tend, read.kind === "value" ? read.value : null);
};

const chosenRepository = async (tend: Tend, value: Json): Promise<Chosen> => {
  const chosen = typeof value === "string" ? value.trim() : "";
  if (chosen === "") return { kind: "none" };
  const repository = await githubProjectAt(tend.world, chosen, tend.signal);
  if (repository === "delayed") return { kind: "delayed" };
  return repository === null
    ? { kind: "unnamed", chosen }
    : {
        kind: "repository",
        repository: { owner: repository.owner, repo: repository.name },
      };
};

const listedOf = (item: Json): Listed | null => {
  if (!isRecord(item)) return null;
  if (item["item"] === "failed")
    return typeof item["number"] === "number"
      ? { kind: "failed", number: item["number"] }
      : null;
  const read = decodeWith(facts, item["facts"] ?? null);
  return read.kind === "decoded" ? { kind: "read", facts: read.value } : null;
};

const openNumber = (one: Listed): readonly number[] => {
  if (one.kind === "failed") return [one.number];
  return one.facts.state === "open" ? [one.facts.number] : [];
};

const pullOf = (repository: Repository, one: Facts): Pull => ({
  owner: repository.owner,
  repo: repository.repo,
  number: one.number,
  link: one.url,
});

const boardKey = (lookout: string): string => `${lookout}/board`.toLowerCase();

const labelKey = (lookout: string): string => `${lookout}/label`.toLowerCase();

const refusedKey = (lookout: string): string =>
  `${lookout}/refused`.toLowerCase();

const STOPPED_LOOK = "the call was cancelled: the daemon is stopping";

const lookRefusedWords = (why: string): string =>
  `GitHub refused the last look at the pull requests: ${why}`;

type LookRefused = { readonly why: string; readonly until: string | null };

const lookRefused = struct<LookRefused>({ why: text, until: nullable(text) });

const refusedLook = async (tend: Tend, lookout: string): Promise<void> => {
  const read = decodeWith(
    lookRefused,
    await tend.store.get(refusedKey(lookout)),
  );
  if (read.kind !== "decoded") return;
  if (read.value.until === null && read.value.why === STOPPED_LOOK) return;
  const words = lookRefusedWords(read.value.why);
  if (read.value.until !== null)
    throw resting(Date.parse(read.value.until), words);
  throw new Error(words);
};

type Snapshot = {
  readonly automatic: boolean;
  readonly repository: string;
  readonly pulls: readonly Facts[];
};

const snapshot = struct<Snapshot>({
  repository: text,
  pulls: list(facts),
  automatic: flag,
});

const authorsOf = async (tend: Tend, lookout: string): Promise<Authors> =>
  decodedOr(authors, await tend.store.get(authorsKey(lookout)), NO_AUTHORS);

const changedAuthors = (
  now: Json | null,
  change: (was: Authors) => Authors,
): Json | null => {
  if (now === null) return change(NO_AUTHORS);
  const read = decodeWith(authors, now);
  return read.kind === "decoded" ? change(read.value) : now;
};

const slugOf = ({ owner, repo }: Repository): string => `${owner}/${repo}`;

const optedIn = (choice: Json, repository: Repository | null): boolean =>
  repository !== null &&
  typeof choice === "string" &&
  choice.toLowerCase() === slugOf(repository).toLowerCase();

const adrLabelHere = (tend: Tend): string => {
  const read = adrLabelOf(tend);
  if (read.kind === "refused") throw new Error(read.refusal.why);
  return read.value;
};

const leavingLabel = (one: Facts, adrLabel: string): string | null =>
  isAdr(one, { adrLabel }) ? adrLabel : null;

const guardingOf = (value: Json): Guarding =>
  decodedOr(words<Guarding>(GUARDING), value, "off");

type Lookout = {
  readonly auto: boolean;
  readonly adrLabel: string;
  readonly repository: Repository | null;
};

const autoKey = (lookout: string): string => `${lookout}/auto`.toLowerCase();
const permit = struct({ owner: text, repo: text, until: whole, optedIn: flag });

const permissionFor = async (tend: Tend, lookout: string) => {
  const read = decodeWith(permit, await tend.store.get(autoKey(lookout)));
  return (repository: Repository | null) =>
    read.kind === "decoded" &&
    read.value.optedIn &&
    read.value.until > tend.world.clock.now() &&
    isSameRepository(repository, read.value);
};

const lookoutOf = async (
  tend: Tend,
  lookout: string,
  reviewer: string,
): Promise<Lookout> => {
  const seen = await snapshotOf(tend, lookout);
  const repository = seen === null ? null : repositoryOf(seen);
  const owner = repository && (await ownerOf(tend, slugOf(repository)));
  const here = owner?.id === lookout;
  return {
    auto:
      here &&
      owner.automatic &&
      (await permissionFor(tend, lookout))(repository),
    adrLabel: isStartedBy(tend, reviewer, lookout)
      ? adrLabelHere(tend)
      : decodedOr(
          text,
          await tend.store.get(labelKey(lookout)),
          DEFAULT_RULINGS.adrLabel,
        ),
    repository: here ? repository : null,
  };
};

const MAX_PENDING = 16;
const pendingCount = (was: Kept) =>
  was.otherHeads.length + Number(was.posting !== null);

const pendingAt = (was: Kept, head: string) =>
  was.posting?.head === head
    ? was.posting
    : (was.otherHeads.find((one) => one.head === head) ?? null);

const forHead = (was: Kept, head: string): Kept => {
  const posting = pendingAt(was, head);
  if (posting === was.posting) return was;
  const others = was.otherHeads.filter((one) => one.head !== head);
  return {
    ...was,
    posting,
    otherHeads: was.posting ? [...others, was.posting] : others,
  };
};

type Step = (now: Kept) => Kept;

const keepingFrom = async (
  tend: Tend,
  key: string,
  first: Kept | null,
  step: Step,
  answer: Answer,
): Promise<Answer> => {
  const seen = { kept: false };
  const written = await tend.store.transact((stored) => {
    const changes = new Map<string, Json | null>();
    const was = keptIn(stored.get(key)) ?? first;
    seen.kept = was !== null;
    if (was === null) return changes;
    let next = step(was);
    if (!next.review) return changes.set(key, next);
    const { head, round, tendy } = next.review;
    if (tendy !== was.review?.tendy || !isAt(was.review, head, round)) {
      if (isHeld(next.hold) && head === next.hold.head)
        next = { ...next, hold: { ...next.hold, words: null } };
      const name = partKey("draft", key);
      const draft = draftIn(stored.get(name));
      if (draft?.checking.kind === "held") changes.set(name, null);
      else if (draft)
        changes.set(name, { ...draft, checking: { kind: "closing" } });
    }
    if (head === was.review?.head) return changes.set(key, next);
    const assigned = forHead(next, head);
    return changes.set(
      key,
      assigned.posting
        ? {
            ...assigned,
            review: { ...next.review, round: assigned.posting.round },
          }
        : assigned,
    );
  });
  if (written.kind !== "written") return refused("unreachable", UNKEPT);
  return seen.kept ? answer : refused("gone", RECORD_GONE);
};

const keeping = (
  tend: Tend,
  key: string,
  step: Step,
  answer: Answer,
): Promise<Answer> => keepingFrom(tend, key, null, step, answer);

const withAsks = (now: Kept, asks: readonly string[]): readonly string[] => [
  ...new Set([...now.asks, ...asks]),
];

const ofReviewer =
  (tendy: string, change: (review: Reviewing) => Reviewing): Step =>
  (now) =>
    now.review !== null && now.review.tendy === tendy
      ? { ...now, review: change(now.review) }
      : now;

const waitsFor = (tendy: string, why: string | null): Step =>
  ofReviewer(tendy, (review) => ({ ...review, waits: why }));

type MayPost = (now: Kept, rules: Json | null) => Answer | null;

const claiming = async (
  tend: Tend,
  key: string,
  at: AttemptKey,
  mayPost: MayPost,
  review: Sending,
): Promise<Answer> => {
  const result: { answer: Answer } = { answer: refused("gone", RECORD_GONE) };
  const written = await tend.store.transact((stored) => {
    const changes = new Map<string, Json>();
    const was = keptIn(stored.get(key));
    if (was === null) return changes;
    const reviewer =
      review.by === "person" ? tend.caller.garden : review.reviewer;
    if (
      was.review?.tendy !== reviewer ||
      !isAt(was.review, at.head, at.round)
    ) {
      result.answer = refused("gone", NOTHING_HANDED);
      return changes;
    }
    if (
      review.by === "person" &&
      review.draft &&
      !sameDraft(review.draft, stored.get(review.draft.key))
    ) {
      result.answer = refused("gone", NOTHING_DRAFTED);
      return changes;
    }
    if (review.by === "person" && !review.draft) {
      const draft = draftIn(stored.get(partKey("draft", key)));
      if (currentDraft(was, draft) || legacyConflict(was, draft)) {
        result.answer = refused("gone", NOTHING_HELD);
        return changes;
      }
    }
    const refusal =
      mayPost(was, stored.get(authorsKey(lookoutOfKey(key)))) ??
      claimRefusal(was, at);
    result.answer = refusal ?? done("claimed", at.id);
    if (refusal !== null) return changes;
    const posting: Attempt = {
      ...at,
      started: tend.world.clock.now(),
      by: review.by,
      verdict: review.verdict,
      reviewer: was.review.tendy,
      memory: review.by === "reviewer" ? review.memory : null,
    };
    return changes.set(key, { ...forHead(was, at.head), posting });
  });
  return written.kind === "written"
    ? result.answer
    : refused("unreachable", UNKEPT);
};

const isAt = (one: At | null, head: string, round: number): boolean =>
  one !== null && one.head === head && one.round === round;

const claimRefusal = (was: Kept, at: At): Answer | null => {
  if (pendingAt(was, at.head)) return refused("invalid", BEING_POSTED);
  if (pendingCount(was) >= MAX_PENDING)
    return refused(
      "invalid",
      "Too many unresolved submissions on this pull request. Check GitHub before continuing.",
    );
  if (settled(was, at.head, at.round))
    return refused("invalid", ALREADY_POSTED);
  return null;
};

const released = (
  tend: Tend,
  key: string,
  at: AttemptKey,
  answer: Answer,
): Promise<Answer> =>
  keeping(
    tend,
    key,
    (now) =>
      matchesAttempt(now.posting, at)
        ? {
            ...now,
            posting: null,
            lastSubmission: submissionOf(
              now.posting,
              "refused",
              tend.world.clock.now(),
            ),
          }
        : now,
    answer,
  );

const sending = async (
  tend: Tend,
  key: string,
  at: AttemptKey,
  send: () => Promise<Answer>,
): Promise<Answer> => {
  const sent = await send();
  if (sent.kind === "done") return sent;
  if (sent.kind === "queued" && sent.condition.on.kind === "gate")
    return released(tend, key, at, sent);
  if (sent.kind !== "refused") return refused("unreachable", BEING_POSTED);
  const { kind, why } = sent.refusal;
  if (kind.kind === "unreachable") return sent;
  if (kind.kind !== "invalid" && kind.kind !== "denied")
    return refused("unreachable", BEING_POSTED);

  const answer =
    kind.kind === "denied" && why.startsWith(REVIEW_UNCHECKED)
      ? refused("unreachable", why)
      : sent;
  return released(tend, key, at, answer);
};

const assignedToAttempt = (now: Kept, pending: Attempt): boolean =>
  now.review?.tendy === pending.reviewer &&
  isAt(now.review, pending.head, pending.round);

const postedAs = (
  tend: Tend,
  now: Kept,
  at: AttemptKey,
  review: Sending,
  handedTo: string | null,
): Kept | null =>
  matchesAttempt(now.posting, at) && assignedToAttempt(now, now.posting)
    ? {
        ...now,
        ...recordPost(
          now,
          {
            head: at.head,
            round: at.round,
            verdict: review.verdict,
            by: review.by,
            handedTo,
          },
          null,
        ),
        hold: now.hold?.head === at.head ? null : now.hold,
        posting: null,
        lastSubmission: submissionOf(
          now.posting,
          "accepted",
          tend.world.clock.now(),
        ),
      }
    : null;

type Round = {
  readonly head: string;
  readonly round: number;
  readonly asks: readonly string[];
  readonly closer: boolean;
  readonly from: Head;
};

const briefFor = (was: Kept, at: Round): string =>
  briefOf(was.posted?.head ?? null, at.closer);

const reviewerAt =
  (tendy: string, at: At, assigned: number, asks: readonly string[]): Step =>
  (now) => ({
    ...now,
    review: { tendy, head: at.head, round: at.round, assigned, waits: null },
    asks: withAsks(now, asks),
  });

const nextAssigned = (was: Kept): number => (was.review?.assigned ?? 0) + 1;

const uncarriedOf = (tend: Tend): readonly Uncarried[] => {
  const startable = tend.startable();
  return REVIEW_CARRIES.filter(
    (one) =>
      !(startable.find((role) => role.role === one.role)?.holds ?? []).some(
        (call) => call.startsWith(`${one.toolkit}.`),
      ),
  ).map(({ role, name }) => ({ role, name }));
};

type UnitRound = { readonly round: number; readonly review: Json };

const unitRounds = nullable(
  shape<{ readonly rounds: readonly UnitRound[] }>({
    rounds: list(shape<UnitRound>({ round: whole, review: json })),
  }),
);

type Assigning = { readonly answer: Answer; readonly assigned: number };

type Assign = (more: string, reviewer: string | null) => Promise<Assigning>;

const startingRound = struct({ head: text, round: whole, until: whole });

const otherRound = (
  tend: Tend,
  stored: Stored,
  key: string,
  at: At,
): Answer | null => {
  const suffix = key.slice(key.indexOf("/"));
  for (const candidate of stored.keys()) {
    if (
      candidate === key ||
      !candidate.endsWith(suffix) ||
      !isRecordKey(candidate)
    )
      continue;
    const prior = keptIn(stored.get(candidate));
    if (!prior) continue;
    if (pendingAt(prior, at.head)) return refused("invalid", BEING_POSTED);
    if (settled(prior, at.head, at.round))
      return refused("invalid", ALREADY_POSTED);
    const review = prior.review;
    const starting = decodedOr(
      startingRound,
      stored.get(partKey("starting", candidate)),
      null,
    );
    if (
      (review &&
        review.head === at.head &&
        review.round >= at.round &&
        alive(tend, review.tendy)) ||
      (starting &&
        isAt(starting, at.head, at.round) &&
        starting.until > tend.world.clock.now())
    ) {
      const owner = lookoutOfKey(candidate);
      const name = getTendy(tend.roster(), owner as TendyId)?.name ?? owner;
      return refused(
        "invalid",
        `This round already has a review in ${name}. End that Reviewer before starting another here.`,
      );
    }
  }
  return null;
};

const checkRound = async (
  tend: Tend,
  key: string,
  at: At,
  claim: Json | null,
): Promise<Answer | null> => {
  const check: { blocked: Answer | null } = { blocked: null };
  const written = await tend.store.transact((stored) => {
    const current = decodedOr(
      startingRound,
      stored.get(partKey("starting", key)),
      null,
    );
    check.blocked =
      current && current.until > tend.world.clock.now()
        ? refused(
            "invalid",
            "A review assignment is already in progress here. Try again after it finishes.",
          )
        : otherRound(tend, stored, key, at);
    return claim && !check.blocked
      ? new Map([[partKey("starting", key), claim]])
      : new Map();
  });
  return written.kind === "written"
    ? check.blocked
    : refused("unreachable", UNKEPT);
};

const assignRound = async (
  tend: Tend,
  key: string,
  record: Kept,
  at: At,
  start: (assign: Assign) => Promise<Answer>,
): Promise<Answer> => {
  const claim = {
    head: at.head,
    round: at.round,
    until: tend.world.clock.now() + TOOL_DEADLINE_MS,
  };
  const blocked = await checkRound(tend, key, at, claim);
  if (blocked) return blocked;
  const assign: Assign = async (more, reviewer) => {
    const send = (round: number) =>
      tend.call("pr.assignReview", {
        ...refOf(record),
        role: REVIEWER_ROLE,
        round,
        reviewer,
        more,
        expectedHead: { kind: "exact", head: at.head },
        then: { kind: "tool", tool: THEN },
      });
    const assigned = nextAssigned(record);
    const uncarried = reviewer === null ? uncarriedOf(tend) : [];
    if (uncarried.length > 0)
      return {
        answer: refused("invalid", uncarriedHereWords(uncarried)),
        assigned,
      };
    const answer = await send(assigned);
    if (reviewer !== null) return { answer, assigned };
    const started = valueOf(answer, "reviewer", text);
    if (started.kind !== "value" || alive(tend, started.value))
      return { answer, assigned };
    const held = valueOf(answer, "key", text);
    if (held.kind !== "value") return { answer: held, assigned };
    const read = valueOf(
      await tend.call("review.reviewed", { key: held.value }),
      "reviewed",
      unitRounds,
    );
    if (read.kind !== "value") return { answer: read, assigned };
    const next = (read.value?.rounds.at(-1)?.round ?? assigned) + 1;
    return { answer: await send(next), assigned: next };
  };
  try {
    return await start(assign);
  } finally {
    await tend.store.update(partKey("starting", key), (now) =>
      isRecord(now) &&
      now.head === at.head &&
      now.round === at.round &&
      now.until === claim.until
        ? null
        : now,
    );
  }
};

const started = async (
  tend: Tend,
  key: string,
  was: Kept,
  at: Round,
): Promise<Answer> => {
  return assignRound(tend, key, was, at, async (assign) => {
    const { answer, assigned } = await assign(briefFor(was, at), null);
    const reviewer = valueOf(answer, "reviewer", text);
    if (reviewer.kind !== "value") return answer;
    return keeping(
      tend,
      key,
      reviewerAt(reviewer.value, at, assigned, at.asks),
      answer,
    );
  });
};

const whyNot = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.why : answer.kind;

type Seeing =
  | { readonly kind: "seen"; readonly seen: readonly Seen[] }
  | { readonly kind: "unseen"; readonly why: string };

type Look = {
  readonly me: TendyId;
  readonly repository: Repository;
  readonly guarding: Guarding;
  readonly adrLabel: string;
  readonly authors: Authors;
  readonly seeing: () => Promise<Seeing>;
  readonly marks: () => Promise<Marks>;
};

const readSeeing = async (tend: Tend): Promise<Seeing> => {
  const read = valueOf(
    await tend.call("memory.snapshot", {}),
    "tendies",
    list(seen),
  );
  return read.kind === "value"
    ? { kind: "seen", seen: read.value }
    : { kind: "unseen", why: whyNot(read) };
};

const readOnce = <T>(read: () => Promise<T>): (() => Promise<T>) => {
  const once: { read: Promise<T> | null } = { read: null };
  return () => {
    if (once.read === null) once.read = read();
    return once.read;
  };
};

type DiffPage = {
  readonly files: readonly Patch[];
  readonly remaining: readonly string[];
  readonly next: Json;
};

const diffPage = shape<DiffPage>({
  files: list(shape<Patch>({ path: text, patch: text })),
  remaining: list(text),
  next: json,
});

const pathsIn = (done: Json): readonly string[] | null => {
  const read = decodeWith(diffPage, done);
  return read.kind === "decoded"
    ? [
        ...new Set([
          ...read.value.files.map((one) => one.path),
          ...read.value.remaining,
        ]),
      ]
    : null;
};

const pathsOf = async (
  tend: Tend,
  pull: Pull,
): Promise<Got<readonly string[]>> => {
  const answer = await tend.call("pr.diff", {
    ...refOf(pull),
    page: 1,
    scope: { kind: "all" },
  });
  if (answer.kind !== "done") return answer;
  const paths = pathsIn(answer.done);
  return paths === null
    ? {
        kind: "refused",
        refusal: refusal("invalid", "pr.diff answered no files"),
      }
    : { kind: "value", value: paths };
};

const hazardsIn = async (tend: Tend, pull: Pull): Promise<Got<Hazards>> => {
  const answer = await tend.call("pr.hazards", refOf(pull));
  if (answer.kind !== "done") return answer;
  const read = decodeWith(hazardsCodec, answer.done);
  return read.kind === "decoded"
    ? { kind: "value", value: read.value }
    : {
        kind: "refused",
        refusal: refusal("invalid", `pr.hazards answered: ${read.why}`),
      };
};

type Mark = { readonly at: number; readonly uncarried: readonly Uncarried[] };

const markShape = shape<Mark>({
  at: whole,
  uncarried: list(shape<Uncarried>({ role: text, name: text })),
});

type Marks = {
  readonly taking: Known["taking"];
  readonly uncarried: Known["uncarried"];
};

const marksNow = async (tend: Tend): Promise<Marks> => {
  const since = tend.world.clock.now() - FRESH_MS;
  const keys = (await tend.store.keys()).filter((key) =>
    key.startsWith(GUARDS),
  );
  const read = await Promise.all(
    keys.map(async (key) => ({
      tendy: key.slice(GUARDS.length),
      mark: decodedOr<Mark | null>(markShape, await tend.store.get(key), null),
    })),
  );
  const fresh = read.flatMap((one) =>
    one.mark !== null && one.mark.at >= since
      ? [{ tendy: one.tendy, uncarried: one.mark.uncarried }]
      : [],
  );
  return {
    taking: fresh
      .filter((one) => one.uncarried.length === 0)
      .map((one) => one.tendy),
    uncarried: Object.fromEntries(
      fresh
        .filter((one) => one.uncarried.length > 0)
        .map((one) => [one.tendy, one.uncarried]),
    ),
  };
};

const counted = shape<{ readonly garden: string; readonly count: number }>({
  garden: text,
  count: whole,
});

const keptAbout = async (
  tend: Tend,
  paths: readonly string[],
): Promise<Known["kept"]> => {
  const answer = await tend.call("memory.recall", {
    about: "",
    touching: [...paths],
  });
  if (answer.kind !== "done") return {};
  const read = decodeWith(list(counted), answer.done["byGarden"] ?? null);
  if (read.kind !== "decoded") return {};
  return read.value.reduce<Record<string, number>>(
    (all, one) => ({
      ...all,
      [one.garden]: (all[one.garden] ?? 0) + one.count,
    }),
    {},
  );
};

const pickOf = async (
  tend: Tend,
  look: Look,
  was: Kept,
  at: Round,
): Promise<Pick> => {
  const seeing = await look.seeing();
  if (seeing.kind === "unseen")
    return { kind: "none", why: unseenWords(seeing.why) };
  const pull = {
    lookout: look.me,
    machine: String(tend.machine),
    repository: look.repository,
    head: at.from,
    paths: [],
  };
  if (eligibleOf(pull, seeing.seen).length === 0)
    return guardianOf(pull, {
      seen: seeing.seen,
      taking: [],
      uncarried: {},
      kept: {},
    });
  const listed = await pathsOf(tend, was);
  if (listed.kind !== "value")
    return { kind: "none", why: unlistedWords(whyNot(listed)) };
  const [marks, kept] = await Promise.all([
    look.marks(),
    keptAbout(tend, listed.value),
  ]);
  return guardianOf(
    { ...pull, paths: listed.value },
    { seen: seeing.seen, ...marks, kept },
  );
};

const guardOf = async (tend: Tend, key: string): Promise<Guard | null> =>
  decodedOr<Guard | null>(
    guard,
    await tend.store.get(partKey("guard", key)),
    null,
  );

const guardAt = (found: Guard | null, at: At): Guard | null =>
  found !== null && isAt(found, at.head, at.round) ? found : null;

const keptGuard = async (
  tend: Tend,
  key: string,
  kept: Guard,
  then: () => Promise<Answer>,
): Promise<Answer> => {
  const written = await tend.store.put(partKey("guard", key), kept);
  return written.kind === "written" ? then() : refused("unreachable", UNKEPT);
};

type Changed<T> =
  | { readonly kind: "won"; readonly now: T }
  | { readonly kind: "lost" }
  | { readonly kind: "unkept" };

const changedAt = async <T extends Json>(
  tend: Tend,
  key: string,
  decoder: Decoder<T>,
  change: (was: T | null) => T | null,
): Promise<Changed<T>> => {
  const result: { now: T | null } = { now: null };
  const written = await tend.store.update(key, (raw) => {
    result.now = change(decodedOr<T | null>(decoder, raw, null));
    return result.now ?? raw;
  });
  if (written.kind !== "written") return { kind: "unkept" };
  return result.now === null
    ? { kind: "lost" }
    : { kind: "won", now: result.now };
};

const guardChanged = (
  tend: Tend,
  key: string,
  change: (was: Guard | null) => Guard | null,
): Promise<Changed<Guard>> =>
  changedAt(tend, partKey("guard", key), guard, change);

const readHere = (
  tend: Tend,
  key: string,
  was: Kept,
  at: Round,
  why: string,
): Promise<Answer> =>
  keptGuard(
    tend,
    key,
    { kind: "here", head: at.head, round: at.round, why },
    () => started(tend, key, was, at),
  );

const movedHere = async (
  tend: Tend,
  key: string,
  was: Kept,
  at: Round,
  read: Guard,
  why: string,
): Promise<Answer> => {
  const changed = await guardChanged(tend, key, (now) =>
    hereOf(now, read, why),
  );
  if (changed.kind === "unkept") return refused("unreachable", UNKEPT);
  return changed.kind === "won"
    ? started(tend, key, was, at)
    : done("taken by its guardian", key);
};

type Taken = Extract<Guard, { readonly kind: "taken" }>;

const awaited = async (
  tend: Tend,
  look: Look,
  key: string,
  was: Kept,
  at: Round,
  waiting: Waiting,
): Promise<Answer> => {
  const marks = await look.marks();
  const waited = waitedOn(
    waiting,
    {
      alive: alive(tend, waiting.tendy),
      taking: marks.taking.includes(waiting.tendy),
      uncarried: marks.uncarried[waiting.tendy] ?? [],
    },
    tend.world.clock.now(),
  );
  return waited.kind === "back"
    ? movedHere(tend, key, was, at, waiting, waited.why)
    : done("asked", waiting.tendy);
};

const handed = (
  tend: Tend,
  key: string,
  was: Kept,
  at: Round,
  pick: Extract<Pick, { readonly kind: "guardian" }>,
): Promise<Answer> =>
  keptGuard(
    tend,
    key,
    {
      kind: "asked",
      head: at.head,
      round: at.round,
      tendy: pick.tendy,
      name: pick.name,
      reason: pick.reason,
      since: tend.world.clock.now(),
    },
    async () => {
      const asked = await tend.store.put(askKey(pick.tendy, key), {
        record: key,
        head: at.head,
        round: at.round,
        asks: [...at.asks],
        brief: briefFor(was, at),
      });
      return asked.kind === "written"
        ? done("asked", pick.tendy)
        : refused("unreachable", UNKEPT);
    },
  );

const wouldGuard = (
  tend: Tend,
  key: string,
  was: Kept,
  at: Round,
  pick: Pick,
): Promise<Answer> => {
  if (pick.kind === "none") return started(tend, key, was, at);
  return keptGuard(
    tend,
    key,
    {
      kind: "would",
      head: at.head,
      round: at.round,
      tendy: pick.tendy,
      name: pick.name,
      reason: pick.reason,
    },
    () => started(tend, key, was, at),
  );
};

const picked = async (
  tend: Tend,
  look: Look,
  key: string,
  was: Kept,
  at: Round,
): Promise<Answer> => {
  if (look.guarding === "off") return started(tend, key, was, at);
  const pick = await pickOf(tend, look, was, at);
  if (look.guarding === "show") return wouldGuard(tend, key, was, at, pick);
  return pick.kind === "guardian"
    ? handed(tend, key, was, at, pick)
    : readHere(tend, key, was, at, pick.why);
};

const guarded = (
  tend: Tend,
  look: Look,
  key: string,
  was: Kept,
  at: Round,
  found: Guard | null,
): Promise<Answer> => {
  if (found === null) return picked(tend, look, key, was, at);
  if (found.kind === "asked" || found.kind === "taking")
    return awaited(tend, look, key, was, at, found);
  if (found.kind === "refused")
    return movedHere(
      tend,
      key,
      was,
      at,
      found,
      refusedStartWords(found.name, found.why),
    );
  if (found.kind === "taken")
    return movedHere(tend, key, was, at, found, lostWords(found.name));
  return started(tend, key, was, at);
};

const lostOf = (
  tend: Tend,
  was: Kept,
  review: Reviewing | null,
  found: Guard | null,
): Taken | null => {
  if (
    review === null ||
    found === null ||
    found.kind !== "taken" ||
    found.reviewer !== review.tendy
  )
    return null;
  return alive(tend, review.tendy) || settled(was, review.head, review.round)
    ? null
    : found;
};

const moved = async (
  tend: Tend,
  key: string,
  was: Kept,
  review: Reviewing,
  at: Round,
): Promise<Answer> => {
  return assignRound(tend, key, was, at, async (assign) => {
    if (isHeld(was.hold)) {
      const closed = await closeDecision(
        tend,
        partKey("decision", key),
        "The pull request changed. The previous approval no longer applies.",
      );
      if (closed.kind === "refused") return closed;
    }
    const { answer, assigned } = await assign(briefFor(was, at), review.tendy);
    if (answer.kind === "refused") return answer;
    return keeping(
      tend,
      key,
      (now) => ({
        ...ofReviewer(review.tendy, (one) => ({
          ...one,
          head: at.head,
          round: at.round,
          assigned,
          waits: null,
        }))(now),
        asks: withAsks(now, at.asks),
      }),
      answer,
    );
  });
};

const cleared = async (
  tend: Tend,
  key: string,
  review: Reviewing,
): Promise<Answer> => {
  const mailed = await tend.assign(review.tendy as TendyId, CLEAR_LETTER, null);
  if (mailed.kind === "refused") return mailed;
  return keeping(tend, key, waitsFor(review.tendy, null), mailed);
};

const waiting = async (
  tend: Tend,
  key: string,
  was: Kept,
  why: string,
): Promise<Answer> => {
  const review = was.review;
  if (review === null || review.waits === why || !alive(tend, review.tendy))
    return done("not waiting", why);
  const mailed = await tend.mail(review.tendy as TendyId, waitLetter(why));
  if (mailed.kind === "refused") return mailed;
  return keeping(tend, key, waitsFor(review.tendy, why), mailed);
};

const roundGiven = async (
  tend: Tend,
  key: string,
  review: Reviewing,
): Promise<Answer> =>
  (await checkRound(tend, key, review, null)) ??
  tend.call("review.deliver", {
    reviewer: review.tendy,
    head: review.head,
    round: review.assigned,
  });

const reviewed = async (
  tend: Tend,
  look: Look,
  key: string,
  was: Kept,
  at: Round,
): Promise<Answer> => {
  const review = was.review;
  if (review?.head === at.head && review.round > at.round)
    return done("already", review.tendy);
  const living = review !== null && alive(tend, review.tendy);
  const found = await guardOf(tend, key);
  const lost = lostOf(tend, was, review, found);
  if (lost !== null)
    return movedHere(tend, key, was, at, lost, lostWords(lost.name));
  const ours =
    living &&
    (found === null || found.kind === "here" || found.kind === "would");
  if (review !== null && isAt(review, at.head, at.round))
    return ours ? roundGiven(tend, key, review) : done("already", review.tendy);
  if (living && found?.kind === "taken" && found.reviewer === review.tendy)
    return handed(tend, key, was, at, { ...found, kind: "guardian" });
  if (ours) return moved(tend, key, was, review, at);
  return guarded(tend, look, key, was, at, guardAt(found, at));
};

const atOf = (told: string): string => told.slice(told.lastIndexOf(" at "));

const answered = async (
  tend: Tend,
  key: string,
  was: Kept,
  told: string,
  words: string,
): Promise<Answer> => {
  if (was.told.includes(told)) return done("told", told);
  const owner = lookoutOfKey(key);
  if (callerOf(tend) === owner) {
    const current = await looking(tend);
    if (
      !current?.automatic ||
      current.chosen.kind !== "repository" ||
      !isSameRepository(current.chosen.repository, was)
    )
      return done("not told", told);
  } else {
    if (was.review === null) return done("not told", told);
    const lookout = await lookoutOf(tend, owner, was.review.tendy);
    if (!isSameRepository(lookout.repository, was))
      return refused("invalid", REPOSITORY_MOVED);
    if (!lookout.auto && !isAt(was.pressed, was.review.head, was.review.round))
      return done("not told", told);
  }
  const posted = valueOf(
    await tend.call("pr.reply", {
      owner: was.owner,
      repo: was.repo,
      number: was.number,
      replies: [{ outcome: "comment", body: words }],
    }),
    "posted",
    whole,
  );
  if (posted.kind !== "value") return posted;
  return posted.value === 1
    ? keeping(
        tend,
        key,
        (now) => ({
          ...now,
          told: [
            ...now.told.filter(
              (one) => one.endsWith(atOf(told)) && one !== told,
            ),
            told,
          ],
        }),
        done("told", told),
      )
    : done("unsaid", told);
};

const toldAndWaiting = async (
  tend: Tend,
  key: string,
  was: Kept,
  told: string,
  line: string,
  why: string,
): Promise<Answer> => {
  const said = await answered(tend, key, was, told, line);
  if (said.kind === "refused") return said;
  const now = (await keptOf(tend, key)) ?? was;
  return waiting(tend, key, now, why);
};

const firstSight = (pull: Pull, one: Facts): Kept => ({
  ...pull,
  review: null,
  posted: null,
  told: [],
  asks: one.tend === null ? [] : asksOf(one, one.tend, []),
  hold: null,
  pressed: null,
  posting: null,
  otherHeads: [],
  earlierPosts: [],
  confirmedAttempt: null,
  lastSubmission: null,
});

const recordOf = async (
  tend: Tend,
  key: string,
  pull: Pull,
  one: Facts,
): Promise<Kept | Answer> => {
  const found = await keptOf(tend, key);
  if (found !== null) return found;
  const first = firstSight(pull, one);
  const written = await keepingFrom(
    tend,
    key,
    first,
    (now) => now,
    done("seen", pull.link),
  );
  if (written.kind === "refused") return written;
  return (await keptOf(tend, key)) ?? refused("unreachable", UNKEPT);
};

const isKept = (found: Kept | Answer): found is Kept => "link" in found;

const stopped = async (
  tend: Tend,
  key: string,
  was: Kept,
  intake: Intake,
  now: At,
): Promise<Answer> => {
  const review = was.review;
  if (
    intake.kind !== "review" ||
    was.pressed === null ||
    review === null ||
    review.waits === STOPPED ||
    !alive(tend, review.tendy)
  )
    return done("not taken", was.link);
  if (isAt(review, now.head, now.round)) return done("not taken", was.link);
  const mailed = await tend.mail(review.tendy as TendyId, STOPPED_LETTER);
  if (mailed.kind === "refused") return mailed;
  return keeping(tend, key, waitsFor(review.tendy, STOPPED), mailed);
};

const ending = async (
  tend: Tend,
  tendy: TendyId,
  why: string,
): Promise<Answer> => {
  const drafts = (await draftsOf(tend)).filter(
    (one) => one.draft.reviewer === tendy,
  );
  await Promise.all(drafts.map((one) => retire(tend, one.key, one.draft)));
  return tend.roster().entries.some((entry) => entry.parent === tendy)
    ? done("waits", CHECKER_FIRST)
    : tend.end(tendy, why);
};

const isWaiting = (answer: Answer): boolean =>
  answer.kind === "done" && answer.done["waits"] !== undefined;

const endedHere = (
  tend: Tend,
  me: TendyId,
  tendy: string,
  why: string,
): Promise<Answer> =>
  isStartedBy(tend, tendy, me)
    ? ending(tend, tendy as TendyId, why)
    : Promise.resolve(done("left to its guardian", tendy));

const readyToResume = (
  tend: Tend,
  was: Kept,
  one: Facts,
  round: number,
  adrLabel: string,
): Reviewing | null => {
  const review = was.review;
  if (
    review === null ||
    review.waits === null ||
    !isAt(review, one.head, round) ||
    settled(was, one.head, round)
  )
    return null;
  if (
    one.tend === null ||
    one.fork ||
    !isOurs(one, one.tend) ||
    whyWaiting(one, adrLabel) !== null
  )
    return null;
  return alive(tend, review.tendy) ? review : null;
};

const alreadyReviewed = (was: Kept, one: Facts, intake: Intake) =>
  settled(was, one.head, roundAt(one)) ||
  ((intake.kind === "out" || intake.kind === "labelled") &&
    was.review?.head !== one.head &&
    !!receiptAt(was, one.head));

const taken = async (
  tend: Tend,
  look: Look,
  one: Facts,
  auto: boolean,
): Promise<Answer> => {
  const me = look.me;
  const pull = pullOf(look.repository, one);
  const key = keyOf(me, pull);
  const was = await recordOf(tend, key, pull, one);
  if (!isKept(was)) return was;
  const intake = intakeOf(one, was.asks, leavingLabel(one, look.adrLabel));
  const round = roundAt(one);
  const told = await syncLabelled(
    tend,
    key,
    auto && intake.kind === "labelled" && !settled(was, one.head, round)
      ? { one, intake }
      : null,
  );
  if (told.kind === "refused") return told;
  const pending = pendingAt(was, one.head);
  if (pending) {
    const reviewer = was.review;
    if (
      reviewer &&
      reviewer.head !== one.head &&
      (pending.reviewer === null || pending.reviewer === reviewer.tendy) &&
      alive(tend, reviewer.tendy) &&
      (auto || isAt(was.pressed, one.head, pending.round))
    )
      return moved(tend, key, was, reviewer, {
        head: one.head,
        round: pending.round,
        asks: [],
        closer: isListed(look.authors, one.author.login),
        from: headOf(one),
      });
    return done("unconfirmed", one.url);
  }
  if (
    (intake.kind === "review" ||
      intake.kind === "labelled" ||
      intake.kind === "out") &&
    alreadyReviewed(was, one, intake)
  ) {
    const review = was.review;
    if (
      review &&
      review.head !== one.head &&
      review.waits === null &&
      !pendingAt(was, review.head) &&
      !settled(was, review.head, review.round) &&
      getTendy(tend.roster(), review.tendy as TendyId)?.owing === "open"
    )
      return waiting(tend, key, was, BACK_TO_REVIEWED);
    if (review && settled(was, review.head, review.round))
      await roundGiven(tend, key, review);
    return done("already", was.link);
  }
  if (!auto && !isAt(was.pressed, one.head, round))
    return stopped(tend, key, was, intake, { head: one.head, round });
  if (intake.kind === "labelled")
    return waiting(tend, key, was, adrWhy(intake.label));
  const resume = readyToResume(tend, was, one, round, look.adrLabel);
  if (resume !== null) return cleared(tend, key, resume);
  if (!auto && intake.kind !== "review") return done("not taken", one.url);
  if (intake.kind === "conflicts")
    return toldAndWaiting(
      tend,
      key,
      was,
      `conflicts at ${one.head}`,
      conflictLine(intake.base),
      conflictWhy(intake.base),
    );
  if (intake.kind === "failing")
    return toldAndWaiting(
      tend,
      key,
      was,
      `failing at ${one.head}`,
      failingLine(intake.checks, one.head),
      failingWhy(intake.checks, one.head),
    );
  if (intake.kind === "review")
    return reviewed(tend, look, key, was, {
      head: one.head,
      round: intake.round,
      asks: intake.asks,
      closer: isListed(look.authors, one.author.login),
      from: headOf(one),
    });
  return done("not taken", one.url);
};

const headOf = (one: Facts): Head =>
  one.fork ? { kind: "fork" } : { kind: "here", branch: one.headRef };

const removed = async (
  tend: Tend,
  key: string,
  keys: readonly string[],
): Promise<void> => {
  const asked = keys.filter(
    (one) => one.startsWith(ASK) && one.endsWith(` ${key}`),
  );
  await Promise.all(
    [...PARTS.map((part) => partKey(part, key)), ...asked].map((one) =>
      retire(tend, one, null),
    ),
  );
  await tend.store.update(key, (raw) => {
    const was = keptIn(raw);
    if (!was || !pendingCount(was)) return null;
    const attempts = was.posting
      ? [...was.otherHeads, was.posting]
      : was.otherHeads;
    return {
      ...was,
      review: null,
      posting: null,
      posted: null,
      hold: null,
      pressed: null,
      confirmedAttempt: null,
      lastSubmission: null,
      asks: [],
      told: [],
      earlierPosts: [],
      otherHeads: attempts.map((one) => ({
        ...one,
        reviewer: one.reviewer ?? was.review?.tendy ?? null,
        memory: null,
      })),
    };
  });
};

const closed = async (
  tend: Tend,
  me: TendyId,
  key: string,
  was: Kept,
  keys: readonly string[],
): Promise<Answer> => {
  if (!was.review && was.otherHeads.length > 0) return done("closed", key);
  const tendy = was.review?.tendy ?? null;
  const ended =
    tendy !== null && alive(tend, tendy)
      ? await endedHere(tend, me, tendy, CLOSED_ENDS)
      : done("ended", key);
  if (ended.kind === "refused" || isWaiting(ended)) return ended;
  await removed(tend, key, keys);
  return ended;
};

const forgotten = async (
  tend: Tend,
  key: string,
  keys: readonly string[],
): Promise<Answer> => {
  await removed(tend, key, keys);
  return done("forgotten", key);
};

const inOrder = async <T>(
  all: readonly T[],
  each: (one: T) => Promise<Answer>,
): Promise<readonly Answer[]> => {
  const answers: Answer[] = [];
  for (const one of all) answers.push(await each(one));
  return answers;
};

const firstRefused = (answers: readonly Answer[]): Outcome => {
  const failed = answers.find((one) => one.kind === "refused");
  return failed === undefined ? SETTLED : outcomeOf(failed);
};

type Watching = {
  readonly chosen: Exclude<Chosen, { kind: "none" }>;
  readonly guarding: Guarding;
  readonly automatic: boolean;
  readonly choice: Json;
  readonly adrLabel: string;
};

const notesOlder = async (tend: Tend, me: TendyId): Promise<Answer> => {
  const board = await tend.store.get(boardKey(me));
  return noteOlder(
    tend,
    me,
    isRecord(board) && !Object.hasOwn(board, "automatic"),
  );
};

const looking = async (tend: Tend): Promise<Watching | null> => {
  const me = watcherOf(tend);
  if (me === null || (await watchSetting(tend, me, WATCH)).here !== true)
    return null;
  const [repo, mode, approval, label] = await Promise.all([
    watchSetting(tend, me, REPOSITORY),
    watchSetting(tend, me, GUARDIANS),
    watchSetting(tend, me, AUTO_REVIEW),
    watchSetting(tend, me, ADR_LABEL),
  ]);
  const chosen = await chosenRepository(tend, repo.now);
  if (chosen.kind === "none") return null;
  const owner =
    chosen.kind === "repository"
      ? await ownerOf(tend, slugOf(chosen.repository))
      : null;
  if (chosen.kind === "repository" && owner?.id !== me) return null;
  return {
    chosen,
    guarding: guardingOf(mode.now),
    automatic:
      owner?.automatic === true &&
      chosen.kind === "repository" &&
      optedIn(approval.here, chosen.repository),
    choice: approval.here,
    adrLabel: decodedOr(text, label.now, DEFAULT_RULINGS.adrLabel),
  };
};

type DueLook = {
  readonly me: TendyId;
  readonly watch: Watching | null;
  readonly older: Answer;
};

const dueLook = async (tend: Tend): Promise<DueLook | null> => {
  const me = watcherOf(tend);
  if (me === null) return null;
  const watch = await looking(tend);
  if (
    watch === null &&
    !hasLabelled(tend) &&
    (await tend.store.get(autoKey(me))) === null
  )
    return null;
  const older =
    watch === null ? done("checked", true) : await notesOlder(tend, me);
  return { me, watch, older };
};

const lookThen = async (
  tend: Tend,
  { me, watch, older }: DueLook,
): Promise<Outcome> => {
  const until = tend.world.clock.now() + LOOK_MS;
  const key = autoKey(me);
  if (
    (await tend.store.get(key)) !== null &&
    (await tend.store.remove(key)).kind !== "written"
  )
    return outcomeOf(refused("unreachable", UNKEPT));
  if (watch === null)
    return firstRefused([await closeLabelled(tend, () => true)]);
  const { chosen, automatic } = watch;
  if (chosen.kind === "delayed") return SETTLED;
  const asked =
    older.kind === "refused"
      ? older
      : await askToKeepReviewing(
          tend,
          me,
          chosen.kind === "repository" ? slugOf(chosen.repository) : null,
          watch.choice,
        );
  if (chosen.kind === "unnamed")
    return outcomeOf(refused("invalid", noRepositoryWords(chosen.chosen)));
  const repository = chosen.repository;
  const pass = await tend.call("github.pulls", repository);
  if (
    pass.kind === "refused" &&
    pass.refusal.kind.kind === "unreachable" &&
    pass.refusal.why === STOPPED_LOOK
  )
    return outcomeOf(pass);
  if (
    pass.kind === "done" &&
    pass.done.delayed === true &&
    typeof pass.done.why === "string"
  ) {
    const saved = await tend.store.put(refusedKey(me), {
      why: pass.done.why,
      until: null,
    });
    return saved.kind === "written"
      ? SETTLED
      : outcomeOf(refused("unreachable", UNKEPT));
  }
  const read = valueOf(pass, "items", list(json));
  if (read.kind === "refused")
    await tend.store.put(refusedKey(me), {
      why: read.refusal.why,
      until:
        read.refusal.kind.kind === "resting" ? read.refusal.kind.until : null,
    });
  if (read.kind !== "value") return outcomeOf(read);
  if ((await tend.store.get(refusedKey(me))) !== null)
    await tend.store.remove(refusedKey(me));
  const current = await looking(tend);
  if (
    current?.chosen.kind !== "repository" ||
    !isSameRepository(current.chosen.repository, repository)
  )
    return SETTLED;
  const items = read.value
    .map(listedOf)
    .filter((one): one is Listed => one !== null);
  const open = new Set(
    items
      .flatMap((one) => openNumber(one))
      .map((number) => keyOf(me, { ...repository, number })),
  );
  const shown = items.flatMap((one) =>
    one.kind === "read" && one.facts.state === "open"
      ? [compactFacts(one.facts)]
      : [],
  );
  const auto = automatic && current.automatic;
  const written = await tend.store.put(boardKey(me), {
    automatic: auto,
    repository: `${repository.owner}/${repository.repo}`,
    pulls: shown,
  });
  const labelKept = await tend.store.put(labelKey(me), current.adrLabel);
  if (written.kind !== "written" || labelKept.kind !== "written")
    return outcomeOf(refused("unreachable", UNKEPT));
  const others = shown
    .filter(
      (one) =>
        !isBot(one.author) && !sameLogin(one.author.login, one.tend ?? ""),
    )
    .map((one) => one.author.login);
  const seenAuthors: { now: Authors } = { now: NO_AUTHORS };
  const noted = await tend.store.update(authorsKey(me), (now) =>
    changedAuthors(now, (was) => {
      seenAuthors.now = withSeen(was, others);
      return seenAuthors.now;
    }),
  );
  if (noted.kind !== "written")
    return outcomeOf(refused("unreachable", UNKEPT));
  if (
    auto &&
    (await tend.store.put(key, { ...repository, until, optedIn: true }))
      .kind !== "written"
  )
    return outcomeOf(refused("unreachable", UNKEPT));
  const look: Look = {
    me,
    repository,
    guarding: current.guarding,
    adrLabel: current.adrLabel,
    authors: seenAuthors.now,
    seeing: readOnce(() => readSeeing(tend)),
    marks: readOnce(() => marksNow(tend)),
  };
  const reviewing = await inOrder(shown, (one) => taken(tend, look, one, auto));
  const keys = await tend.store.keys();
  const records = `${me}/`.toLowerCase();
  const gone = keys.filter(
    (key) => key.startsWith(records) && key.includes("#") && !open.has(key),
  );
  const ending = await inOrder(
    await keptAt(tend, gone),
    ({ key, kept: was }) =>
      was === null
        ? forgotten(tend, key, keys)
        : closed(tend, me, key, was, keys),
  );
  const over = await closeLabelled(tend, (record) => !open.has(record));
  return firstRefused([...reviewing, ...ending, over, asked]);
};

type Ask = {
  readonly record: string;
  readonly head: string;
  readonly round: number;
  readonly asks: readonly string[];
  readonly brief: string;
};

const ask = struct<Ask>({
  record: text,
  head: text,
  round: whole,
  asks: list(text),
  brief: text,
});

type Took = { readonly reviewer: string };

const tookShape = struct<Took>({ reviewer: text });

const dropped = async (tend: Tend, key: string): Promise<Answer> => {
  await tend.store.remove(key);
  return done("dropped", key);
};

const overWhy = (
  tend: Tend,
  recordKey: string,
  record: Kept | null,
): string | null => {
  if (record === null || (record.review === null && pendingCount(record) > 0))
    return alive(tend, lookoutOfKey(recordKey)) ? CLOSED_ENDS : LOOKOUT_ENDS;
  return null;
};

const refusedTake = async (
  tend: Tend,
  me: TendyId,
  key: string,
  asked: Ask,
  answer: Answer,
): Promise<Answer> => {
  const changed = await guardChanged(tend, asked.record, (now) =>
    refusedOf(now, me, asked, whyNot(answer)),
  );
  if (changed.kind === "unkept") return refused("unreachable", UNKEPT);
  await tend.store.remove(key);
  return answer.kind === "refused"
    ? answer
    : refused("invalid", whyNot(answer));
};

const tookUp = async (
  tend: Tend,
  me: TendyId,
  key: string,
): Promise<Answer> => {
  const asked = decodedOr<Ask | null>(ask, await tend.store.get(key), null);
  const record = asked === null ? null : await keptOf(tend, asked.record);
  if (asked === null || record === null) return dropped(tend, key);
  const owner = await ownerOf(tend, slugOf(record));
  if (
    owner?.id !== lookoutOfKey(asked.record) ||
    (!owner.automatic && !isAt(record.pressed, asked.head, asked.round))
  )
    return dropped(tend, key);
  return assignRound(tend, asked.record, record, asked, async (assign) => {
    const claimed = await guardChanged(tend, asked.record, (now) =>
      claimOf(now, me, asked, tend.world.clock.now()),
    );
    if (claimed.kind === "unkept") return refused("unreachable", UNKEPT);
    if (claimed.kind === "lost") return dropped(tend, key);
    const { answer, assigned } = await assign(asked.brief, null);
    const reviewer = valueOf(answer, "reviewer", text);
    if (reviewer.kind !== "value")
      return refusedTake(tend, me, key, asked, answer);
    const took = await tend.store.put(tookKey(me, asked.record), {
      reviewer: reviewer.value,
    });
    if (took.kind !== "written") return refused("unreachable", UNKEPT);
    const kept = await keeping(
      tend,
      asked.record,
      reviewerAt(reviewer.value, asked, assigned, asked.asks),
      answer,
    );
    if (kept.kind === "refused") return kept;
    const taken = await guardChanged(tend, asked.record, (now) =>
      takenOf(now, me, asked, reviewer.value),
    );
    if (taken.kind === "unkept") return refused("unreachable", UNKEPT);
    await tend.store.remove(key);
    return answer;
  });
};

const guardedOver = async (
  tend: Tend,
  me: TendyId,
  key: string,
): Promise<Answer> => {
  const took = decodedOr<Took | null>(
    tookShape,
    await tend.store.get(key),
    null,
  );
  const reviewer = took === null ? null : took.reviewer;
  if (reviewer === null || !alive(tend, reviewer)) return dropped(tend, key);
  const recordKey = key.slice(tookPrefix(me).length);
  const why = overWhy(tend, recordKey, await keptOf(tend, recordKey));
  if (why === null) return done("guarding", reviewer);
  const ended = await ending(tend, reviewer as TendyId, why);
  if (ended.kind === "refused" || isWaiting(ended)) return ended;
  await tend.store.remove(key);
  return ended;
};

const isFreshMark = (
  now: number,
  uncarried: readonly Uncarried[],
  was: Json | null,
): boolean => {
  const mark = decodedOr<Mark | null>(markShape, was, null);
  return (
    mark !== null &&
    now - mark.at < MARK_MS &&
    JSON.stringify(mark.uncarried) === JSON.stringify(uncarried)
  );
};

const markedNow =
  (now: number, uncarried: readonly Uncarried[]) =>
  (was: Json | null): Json =>
    isFreshMark(now, uncarried, was)
      ? was
      : { at: now, uncarried: [...uncarried] };

const marking = async (
  tend: Tend,
  me: TendyId,
  uncarried: readonly Uncarried[],
): Promise<"kept" | "unkept"> => {
  const now = tend.world.clock.now();
  if (isFreshMark(now, uncarried, await tend.store.get(guardsKey(me))))
    return "kept";
  const marked = await tend.store.update(
    guardsKey(me),
    markedNow(now, uncarried),
  );
  return marked.kind === "written" ? "kept" : "unkept";
};

const takeThen = async (tend: Tend, me: TendyId): Promise<Outcome> => {
  const keys = await tend.store.keys();
  const requested = await inOrder(
    keys.filter((key) => key.startsWith(manual.prefix(me))),
    (key) => runRequest(tend, me, key),
  );
  const uncarried = uncarriedOf(tend);
  const took =
    uncarried.length > 0
      ? []
      : await inOrder(
          keys.filter((key) => key.startsWith(askPrefix(me))),
          (key) => tookUp(tend, me, key),
        );
  const over = await inOrder(
    keys.filter((key) => key.startsWith(tookPrefix(me))),
    (key) => guardedOver(tend, me, key),
  );
  if (took.some((one) => one.kind === "refused")) return firstRefused(took);
  if ((await marking(tend, me, uncarried)) === "unkept")
    return outcomeOf(refused("unreachable", UNKEPT));
  return firstRefused([...requested, ...took, ...over]);
};

type Mine = Reviewed & { readonly me: TendyId; readonly lookout: TendyId };

const mineOf = async (tend: Tend): Promise<Mine | Answer> => {
  const me = callerOf(tend);
  if (me === null) return refused("denied", NOT_A_TENDY);
  const mine = (await recordsOfReviewer(tend, me))[0] ?? null;
  return mine === null
    ? refused("gone", NOTHING_HANDED)
    : { ...mine, me, lookout: lookoutOfKey(mine.key) as TendyId };
};

const isMine = (found: Mine | Answer): found is Mine => "kept" in found;

const refOf = (pull: Pull) => ({
  owner: pull.owner,
  repo: pull.repo,
  number: pull.number,
});

type Viewed = { readonly kind: "facts"; readonly facts: Facts };

const viewed = async (tend: Tend, pull: Pull): Promise<Viewed | Answer> => {
  const read = valueOf(
    await tend.call("pr.view", { ...refOf(pull), reading: "review" }),
    "facts",
    json,
  );
  if (read.kind !== "value") return read;
  const decoded = decodeWith(facts, read.value);
  return decoded.kind === "decoded"
    ? { kind: "facts", facts: decoded.value }
    : refused(
        "unreachable",
        `the pull request ${pull.link} could not be read: ${decoded.why}`,
      );
};

const standsAt = (tend: Tend, me: TendyId): string => {
  const at = tend.readingOf(me);
  return at.kind === "commit" ? at.commit : "";
};

type Passed = {
  readonly kind: "passed";
  readonly answer: Answer;
  readonly told: boolean;
};

const passed = (answer: Answer, told: boolean): Passed => ({
  kind: "passed",
  answer,
  told,
});

const answerOf = (view: Passed | Answer): Answer =>
  view.kind === "passed" ? view.answer : view;

const movedUnder = async (
  tend: Tend,
  found: Mine,
  now: Facts,
): Promise<Passed> => {
  const at = { head: now.head, round: roundAt(now) };
  const result = await assignRound(
    tend,
    found.key,
    found.kept,
    at,
    async (assign) => {
      if (isHeld(found.kept.hold)) {
        const closed = await syncDecision(
          tend,
          partKey("decision", found.key),
          null,
        );
        if (closed.kind === "refused") return closed;
      }
      const more = briefOf(
        found.kept.posted?.head ?? null,
        isListed(await authorsOf(tend, found.lookout), now.author.login),
      );
      const { answer, assigned } = await assign(more, found.review.tendy);
      if (answer.kind === "refused")
        return refused("invalid", unmovedWords(now.head, answer.refusal.why));
      return keeping(
        tend,
        found.key,
        ofReviewer(found.review.tendy, (one) => ({
          ...one,
          ...at,
          assigned,
          waits: null,
        })),
        answer,
      );
    },
  );
  if (result.kind !== "done") return passed(result, false);
  if (isHeld(found.kept.hold)) await tend.draw(CANVAS, CLEARED, "own");
  return passed(refused("invalid", headMovedWords(now.head)), true);
};

const headRead = shape<{ readonly head: string }>({ head: text });

const reassigned = async (
  tend: Tend,
  found: Mine,
  more: string,
): Promise<Answer> => {
  return assignRound(
    tend,
    found.key,
    found.kept,
    found.review,
    async (assign) => {
      const { answer, assigned } = await assign(more, found.review.tendy);
      if (answer.kind === "refused") return answer;
      return keeping(
        tend,
        found.key,
        ofReviewer(found.review.tendy, (one) => ({ ...one, assigned })),
        answer,
      );
    },
  );
};

const SETTLED_BY: Readonly<Record<Verdict, Settled>> = {
  approve: "approved",
  changes: "changes asked",
};

const assignedDraft = (was: Kept, draft: Draft | null): draft is Draft =>
  draft !== null &&
  was.review?.tendy === draft.reviewer &&
  isAt(was.review, draft.head, draft.round) &&
  !settled(was, draft.head, draft.round);

const currentDraft = (was: Kept, draft: Draft | null): draft is Draft =>
  assignedDraft(was, draft) && draft.checking.kind !== "closing";

const legacyConflict = (was: Kept, draft: Draft | null) =>
  assignedDraft(was, draft) &&
  draft.id === "legacy" &&
  draft.verdict === "changes" &&
  isHeld(was.hold) &&
  was.hold.id === "legacy" &&
  was.hold.head === draft.head
    ? was.hold
    : null;

const heldDraftOf = (was: Kept, draft: Draft | null): HeldDraft | null =>
  currentDraft(was, draft) && draft.checking.kind === "held"
    ? { id: draft.id, head: draft.head, why: draft.checking.why }
    : null;

const resolvable = (
  was: Kept,
  reviewer: string,
  time: number,
  head: string,
): (Attempt & AttemptKey) | null => {
  const pending = pendingAt(was, head);
  if (
    !pending?.id ||
    pending.started === null ||
    time - pending.started < TOOL_DEADLINE_MS ||
    activeAttempts.has(pending.id) ||
    pending.reviewer !== reviewer ||
    was.review?.tendy !== reviewer ||
    (pending === was.posting && !assignedToAttempt(was, pending))
  )
    return null;
  return { ...pending, id: pending.id };
};

const identifyOlderClaim = async (tend: Tend, mine: Mine): Promise<Answer> =>
  keeping(
    tend,
    mine.key,
    (now) => {
      const old = now.posting;
      if (
        !old ||
        old.id !== null ||
        old.started !== null ||
        old.verdict !== null ||
        old.reviewer !== null ||
        old.by !== null ||
        old.memory !== null ||
        now.review?.tendy !== mine.me ||
        !isAt(now.review, old.head, old.round)
      )
        return now;
      return {
        ...now,
        posting: {
          ...old,
          id: tend.world.ids.mint(),
          started: tend.world.clock.now(),
          reviewer: mine.me,
        },
      };
    },
    done("waiting", true),
  );

const standingHere = (
  time: number,
  was: Kept,
  review: Reviewing,
  now: Facts,
  drafted: HeldDraft | null,
  checklist: readonly string[],
): HeldStanding => {
  if (pendingAt(was, now.head))
    return {
      kind: "unconfirmed",
      choice: resolvable(was, review.tendy, time, now.head),
    };
  if (drafted !== null && drafted.head === now.head)
    return { kind: "drafted", draft: drafted };
  const held = was.hold;
  if (isHeld(held) && held.head === now.head)
    return { kind: "held", hold: held, checklist };
  if (isHeld(held)) return { kind: "settled", what: "moved" };
  const receipt = receiptAt(was, now.head);
  if (
    receipt &&
    (now.head !== review.head || receipt.posted.round >= review.round)
  )
    return {
      kind: "settled",
      what: receipt.posted.handedTo
        ? "private"
        : receipt.confirmedAttempt !== null
          ? "confirmed"
          : SETTLED_BY[receipt.posted.verdict],
    };
  return { kind: "none" };
};

const NO_REVIEW = reviewBoard(
  "this Reviewer's pull request",
  { number: 0, link: "", title: "", author: "" },
  { kind: "none" },
);

const heldRead = async (tend: Tend): Promise<Json> => {
  const mine = (await recordsOfReviewer(tend, tend.caller.garden))[0] ?? null;
  if (mine === null) return NO_REVIEW;
  const lookout = lookoutOfKey(mine.key);
  await refusedLook(tend, lookout);
  const seen = await snapshotOf(tend, lookout);
  const now =
    seen === null
      ? null
      : (seen.pulls.find((one) => one.number === mine.kept.number) ?? null);
  if (seen === null || now === null) return NO_REVIEW;
  const drafted = heldDraftOf(mine.kept, await draftOf(tend, mine.key));
  const standing = standingHere(
    tend.world.clock.now(),
    mine.kept,
    mine.review,
    now,
    drafted,
    isHeld(mine.kept.hold)
      ? await checklist.evidence(tend, mine.key, mine.review)
      : [],
  );
  const current =
    standing.kind === "none" && mine.review.head === now.head
      ? await checklist.checksAt(tend, mine.key, mine.review)
      : null;
  const shown: HeldStanding =
    current?.reviewer === mine.review.tendy
      ? { kind: "checking", progress: tally(current.run) }
      : standing;
  return reviewBoard(
    seen.repository,
    {
      number: now.number,
      link: mine.kept.link,
      title: now.title,
      author: now.author.login,
    },
    shown,
  );
};

type Resolution = {
  readonly pullRequest: string;
  readonly head: string;
  readonly attempt: string;
  readonly decision: (typeof DECISIONS)[number];
};

const resolveSubmission = async (
  tend: Tend,
  input: Resolution,
): Promise<Answer> => {
  if (
    tend.caller.kind !== "person" ||
    !drawnHere(tend) ||
    tend.madeBy.kind !== "pressed" ||
    tend.madeBy.pressed.region !== "held" ||
    tend.madeBy.pressed.tool !== "reviewers.resolveSubmission"
  )
    return refused("denied", ONLY_ITS_OWN_PRESS);
  const chosen = tend.madeBy.pressed.input;
  if (
    !isRecord(chosen) ||
    chosen.attempt !== input.attempt ||
    chosen.head !== input.head ||
    chosen.decision !== input.decision ||
    chosen.pullRequest !== input.pullRequest
  )
    return refused("denied", ONLY_ITS_OWN_PRESS);
  const reviewer = tend.caller.garden;
  const stale = refused(
    "gone",
    "This submission is no longer waiting for that decision. Refresh the Reviewer’s board.",
  );
  const found = (await recordsOfReviewer(tend, reviewer)).find(
    ({ kept }) =>
      kept.link === input.pullRequest &&
      pendingAt(kept, input.head)?.id === input.attempt,
  );
  if (!found) return stale;
  const { key } = found;
  const confirmed = input.decision === "posted";
  let resolved = false;
  const written = await tend.store.transact((stored) => {
    const changes = new Map<string, Json>();
    const was = keptIn(stored.get(key));
    if (!was || was.link !== input.pullRequest) return changes;
    const time = tend.world.clock.now();
    const pending = resolvable(was, reviewer, time, input.head);
    if (!pending || pending.id !== input.attempt || pending.head !== input.head)
      return changes;
    const seen = snapshotIn(stored.get(boardKey(lookoutOfKey(key))));
    if (
      !seen ||
      !isSameRepository(repositoryOf(seen), was) ||
      !seen.pulls.some(
        (one) =>
          one.number === was.number &&
          one.head === pending.head &&
          one.state === "open",
      )
    )
      return changes;
    const { head, round, by, verdict, memory } = pending;
    const next = {
      ...was,
      posting: was.posting?.head === head ? null : was.posting,
      otherHeads: was.otherHeads.filter((one) => one.head !== head),
      lastSubmission: submissionOf(pending, input.decision, time),
    };
    if (confirmed) {
      if (!by || !verdict || (by === "reviewer") !== (memory !== null))
        return changes;
      changes.set(key, {
        ...next,
        ...recordPost(
          was,
          { head, round, by, verdict, handedTo: null },
          pending.id,
        ),
        hold: was.hold?.head === head ? null : was.hold,
      });
      if (memory) changes.set(...queuedMemory(tend, stored, reviewer, memory));
      if (by === "person" && was.posting?.head === head)
        changes.set(partKey("decision", key), "confirmed/" + pending.id);
      const name = partKey("draft", key);
      const draft = draftIn(stored.get(name));
      if (draft && draft.reviewer === reviewer && isAt(draft, head, round))
        changes.set(name, { ...draft, checking: { kind: "closing" } });
    } else changes.set(key, next);
    resolved = true;
    return changes;
  });
  if (written.kind !== "written") return refused("unreachable", UNKEPT);
  if (!resolved) return stale;
  return doneAll({
    resolved: input.decision,
    attempt: input.attempt,
    notice: confirmed
      ? "Marked as posted based on your confirmation. No review was sent."
      : "Retry allowed. The Reviewer can now submit this review again.",
  });
};

const pulledOf = (kept: Kept, view: Facts) => ({
  link: kept.link,
  title: view.title,
  number: kept.number,
});

type Sending = {
  readonly verdict: Verdict;
  readonly words: string;
  readonly comments: readonly Typed[];
} & (
  | { readonly by: "person"; readonly draft: Drafted; readonly checklist: null }
  | {
      readonly by: "person";
      readonly draft: null;
      readonly checklist: readonly string[];
    }
  | {
      readonly by: "reviewer";
      readonly reviewer: TendyId;
      readonly memory: Memory;
    }
);

const reviewSent = async (
  tend: Tend,
  key: string,
  pull: Pull,
  at: At,
  mayPost: MayPost,
  review: Sending,
): Promise<Answer> => {
  const id = tend.world.ids.mint();
  activeAttempts.add(id);
  try {
    const target = { head: at.head, round: at.round, id };
    const claim = await claiming(tend, key, target, mayPost, review);
    if (claim.kind !== "done") return claim;
    return await sendClaimed(tend, key, pull, target, mayPost, review);
  } finally {
    activeAttempts.delete(id);
  }
};

const sendClaimed = async (
  tend: Tend,
  key: string,
  pull: Pull,
  at: AttemptKey,
  mayPost: MayPost,
  review: Sending,
): Promise<Answer> => {
  const decline = (answer: Answer) => released(tend, key, at, answer);
  const checked =
    review.by === "person" && review.draft === null
      ? review.checklist
      : await checklist.evidence(tend, key, at);
  const now = await keptOf(tend, key);
  if (now?.review === null || now === null)
    return decline(refused("gone", NOTHING_HANDED));
  const lookout = await lookoutOf(tend, lookoutOfKey(key), now.review.tendy);
  if (!isSameRepository(lookout.repository, pull))
    return decline(refused("invalid", REPOSITORY_MOVED));
  if (
    review.by !== "person" &&
    !lookout.auto &&
    !isAt(now.pressed, at.head, at.round)
  )
    return decline(refused("invalid", AUTO_OFF));
  const prior = await priorOf(tend, key);
  const draft = review.by === "person" ? review.draft : null;
  const [latest, rules, raw] = await Promise.all([
    keptOf(tend, key),
    review.by === "reviewer" && review.verdict === "approve"
      ? tend.store.get(authorsKey(lookoutOfKey(key)))
      : null,
    draft && tend.store.get(draft.key),
  ]);
  if (!latest || !matchesAttempt(latest.posting, at))
    return refused("gone", NOTHING_HANDED);
  if (!assignedToAttempt(latest, latest.posting))
    return decline(refused("gone", NOTHING_HANDED));
  if (draft && !sameDraft(draft, raw))
    return decline(refused("gone", NOTHING_DRAFTED));
  const stale = mayPost(latest, rules);
  if (stale) return decline(stale);
  const sent = await sending(tend, key, at, () =>
    postOn(
      tend,
      key,
      refOf(pull),
      at.head,
      GITHUB_VERDICT[review.verdict],
      review.words,
      review.comments,
      checked,
      prior,
    ),
  );
  if (sent.kind !== "done") return sent;
  const handedTo =
    typeof sent.done.handedTo === "string" ? sent.done.handedTo : null;
  if (
    review.by === "person" &&
    !handedTo &&
    sent.done.reviewed !== GITHUB_VERDICT[review.verdict]
  )
    return refused("unreachable", BEING_POSTED);
  const answer = handedTo ? sent : done("posted", review.verdict);
  if (review.by === "person") {
    let current = false;
    const saved = await keeping(
      tend,
      key,
      (now) => {
        const posted = postedAs(tend, now, at, review, handedTo);
        current = posted !== null;
        return posted ?? now;
      },
      answer,
    );
    return current
      ? saved
      : refused(
          "gone",
          "The review was accepted but the local assignment changed. Check GitHub before taking further action.",
        );
  }
  const saved = await recordWithMemory(
    tend,
    review.reviewer,
    key,
    (raw) => {
      const now = keptIn(raw);
      return now === null ? null : postedAs(tend, now, at, review, handedTo);
    },
    review.memory,
    answer,
  );
  if (saved.kind === "refused" && saved.refusal.kind.kind === "gone")
    return doneAll({
      ...(handedTo ? sent.done : { posted: review.verdict }),
      left: "The review was accepted after the assignment changed. No review memory was saved.",
    });
  return saved;
};

const firstLines = (said: string): string =>
  linesOf(said)
    .slice(0, REMEMBERED_LINES)
    .join("\n")
    .slice(0, REMEMBERED_AT_MOST);

const memoryOf = async (
  tend: Tend,
  found: Mine,
  outcome: string,
  said: string,
): Promise<Memory> => {
  const paths = await pathsOf(tend, found.kept);
  const topic = reviewedAbout(found.kept.link, outcome);
  return {
    about: validTopic(topic)
      ? topic
      : reviewedAbout(`#${found.kept.number}`, outcome),
    words: firstLines(said),
    paths:
      paths.kind === "value"
        ? paths.value.filter(validPath).slice(0, PATHS_AT_MOST)
        : [],
  };
};

const stillAssigned = (now: Kept, found: Mine, head: string) =>
  now.review?.tendy === found.me &&
  now.review.assigned === found.review.assigned &&
  isAt(now.review, head, found.review.round);

const posted = async (
  tend: Tend,
  found: Mine,
  view: Facts,
  verdict: Verdict,
  posting: Posting,
): Promise<Answer> => {
  const written = await reviewSent(
    tend,
    found.key,
    found.kept,
    { head: view.head, round: found.review.round },
    (now, current) => {
      if (!stillAssigned(now, found, view.head))
        return refused("gone", NOTHING_HANDED);
      if (verdict !== "approve") return null;
      const rules = decodedOr(authors, current, NO_AUTHORS);
      if (now.hold?.head === view.head || isListed(rules, view.author.login))
        return refused(
          "invalid",
          "A hold was added before posting. Leave the approval again for the person to review.",
        );
      return null;
    },
    {
      verdict,
      words: posting.summary,
      comments: posting.comments,
      by: "reviewer",
      reviewer: found.me,
      memory: await memoryOf(
        tend,
        found,
        verdict,
        wordsWith(posting.summary, posting.comments),
      ),
    },
  );
  if (written.kind !== "done" || written.done["left"] !== undefined)
    return written;
  if (isHeld(found.kept.hold)) await tend.draw(CANVAS, CLEARED, "own");
  await sendMemories(tend, found.me);
  return written;
};

const explanationOf = async (
  tend: Tend,
  key: string,
  hold: Hold | null,
): Promise<Explanation | null> => {
  if (hold === null) return null;
  const saved = decodedOr(
    explanation,
    await tend.store.get(partKey("explanation", key)),
    null,
  );
  return saved?.id === hold.id ? saved.facts : null;
};

const hazardsAt = async (
  tend: Tend,
  key: string,
  hold: Hold,
): Promise<Hazards | null> => {
  const saved = decodedOr(
    heldHazards,
    await tend.store.get(partKey("hazards", key)),
    null,
  );
  return saved?.id === hold.id ? saved.hazards : null;
};

const hazardsShown = async (
  tend: Tend,
  { key, kept }: Mine,
  hold: Hold,
): Promise<Hazards | null> => {
  const saved = await hazardsAt(tend, key, hold);
  if (saved !== null) return saved;
  const read = await hazardsIn(tend, kept);
  if (read.kind !== "value") return null;
  await tend.store.put(partKey("hazards", key), {
    id: hold.id,
    hazards: read.value,
  });
  return read.value;
};

const keptForThePerson = async (
  tend: Tend,
  found: Mine,
  view: Facts,
  was: Omit<Hold, "id">,
  hazards: Hazards,
  posting: Posting,
): Promise<Answer> => {
  if (isHeld(found.kept.hold) && found.kept.hold.head === view.head)
    return refused("invalid", APPROVAL_ALREADY_KEPT);
  const said = wordsWith(posting.summary, posting.comments);
  const held = { ...was, id: tend.world.ids.mint(), words: said };
  const facts =
    found.kept.hold?.head === view.head
      ? await explanationOf(tend, found.key, found.kept.hold)
      : null;
  const written = await recordWithMemory(
    tend,
    found.me,
    found.key,
    (raw, changes) => {
      const now = keptIn(raw);
      if (
        !now ||
        !stillAssigned(now, found, view.head) ||
        now.hold?.id !== found.kept.hold?.id ||
        claimRefusal(now, found.review) !== null ||
        (isHeld(now.hold) && now.hold.head === view.head)
      )
        return null;
      if (facts)
        changes.set(partKey("explanation", found.key), { id: held.id, facts });
      changes.set(partKey("hazards", found.key), { id: held.id, hazards });
      return { ...now, hold: held };
    },
    await memoryOf(tend, found, HELD_FOR_THE_PERSON, said),
    done("held", held.head),
  );
  if (written.kind === "refused") return written;
  const drawn = await tend.draw(
    CANVAS,
    heldCard(pulledOf(found.kept, view), held),
    "own",
  );
  if (drawn.kind === "refused") return drawn;
  const decision = await syncDecision(
    tend,
    partKey("decision", found.key),
    decisionFor(
      pulledOf(found.kept, view),
      held,
      found.review.round,
      tend.world.clock.now(),
      facts,
      hazards,
      await checklist.evidence(tend, found.key, found.review),
    ),
  );
  if (decision.kind === "refused") return decision;
  const told = await waitingComment(
    tend,
    found,
    { ...found.kept, hold: held },
    view.head,
  );
  if (told.kind === "refused") return told;
  await sendMemories(tend, found.me);
  const again = await reassigned(tend, found, HELD_AGAIN);
  return again.kind === "refused" ? again : done("kept", APPROVAL_KEPT);
};

const whyWaiting = (view: Facts, adrLabel: string): string | null => {
  if (view.draft) return DRAFT_WHY;
  const leaves = leavingLabel(view, adrLabel);
  if (leaves !== null) return adrWhy(leaves);
  if (view.mergeable === "CONFLICTING") return conflictWhy(view.baseRef);
  if (view.mergeable !== "MERGEABLE") return UNKNOWN_WHY;
  if (view.ci === "red") return failingWhy(view.failedChecks, view.head);
  return null;
};

const offWords = (kept: Kept): string =>
  kept.pressed === null ? AUTO_OFF : STOPPED;

const postedAlready = (kept: Kept, round: number, view: Facts): boolean =>
  roundAt(view) > round || settled(kept, view.head, round);

const postableAt = async (
  tend: Tend,
  kept: Kept,
  at: At,
  moved: (now: Facts) => Promise<Passed>,
  lookout: Lookout,
): Promise<Viewed | Passed | Answer> => {
  if (!isSameRepository(lookout.repository, kept))
    return refused("invalid", REPOSITORY_MOVED);
  const view = await viewed(tend, kept);
  if (view.kind !== "facts") return view;
  if (view.facts.state !== "open") return refused("gone", NOT_OPEN);
  if (view.facts.head !== at.head) return moved(view.facts);
  if (pendingAt(kept, at.head))
    return passed(refused("invalid", BEING_POSTED), false);
  if (postedAlready(kept, at.round, view.facts))
    return passed(refused("invalid", ALREADY_POSTED), false);
  return view;
};

const waitRefusal = (why: string): Answer => refused("invalid", why);

const reviewWait = (why: string): Answer => done("reviewWait", why);

const viewBeforePosting = async (
  tend: Tend,
  found: Mine,
  at: At,
  onWait: (why: string) => Answer,
): Promise<Viewed | Passed | Answer> => {
  const lookout = await lookoutOf(tend, found.lookout, found.review.tendy);
  const view = await postableAt(
    tend,
    found.kept,
    at,
    async (now) => {
      if (
        !alreadyReviewed(
          found.kept,
          now,
          intakeOf(now, found.kept.asks, leavingLabel(now, lookout.adrLabel)),
        )
      )
        return movedUnder(tend, found, now);
      const paused = await keeping(
        tend,
        found.key,
        (current) =>
          stillAssigned(current, found, at.head)
            ? waitsFor(found.me, BACK_TO_REVIEWED)(current)
            : current,
        onWait(waitsWords(BACK_TO_REVIEWED)),
      );
      return passed(paused, false);
    },
    lookout,
  );
  if (view.kind !== "facts") return view;
  if (
    !lookout.auto &&
    !isAt(found.kept.pressed, view.facts.head, found.review.round)
  )
    return keeping(
      tend,
      found.key,
      waitsFor(found.review.tendy, offWords(found.kept)),
      onWait(offWords(found.kept)),
    );
  const why = whyWaiting(view.facts, lookout.adrLabel);
  if (why !== null)
    return keeping(
      tend,
      found.key,
      waitsFor(found.review.tendy, why),
      onWait(waitsWords(why)),
    );
  return view;
};

const viewBeforeProgress = async (
  tend: Tend,
  found: Mine,
): Promise<Viewed | Answer> => {
  const view = await viewBeforePosting(tend, found, found.review, reviewWait);
  if (view.kind === "facts") return view;
  const answer = answerOf(view);
  const why = answer.kind === "done" ? answer.done["reviewWait"] : null;
  if (typeof why !== "string") return answer;
  const paused = await tend.call("review.pause", { why });
  return paused.kind === "done" ? refused("invalid", why) : paused;
};

const flushProgress = (tend: Tend, found: Mine, held: boolean) =>
  checklist.flush(
    tend,
    found.key,
    found.review,
    found.me,
    held,
    async (snapshot, line) => {
      const view = await viewBeforeProgress(tend, found);
      if (view.kind !== "facts") return view;
      const facts = view.facts;
      if (
        facts.fork ||
        facts.tend === null ||
        sameLogin(facts.author.login, facts.tend) ||
        isBot(facts.author)
      )
        return refused("denied", NOT_WANTED);
      return publishOn(tend, found.key, refOf(found.kept), snapshot, line);
    },
  );

const recordProgress = async (
  tend: Tend,
  input: Update & { head: string },
): Promise<Answer> => {
  const found = await mineOf(tend);
  if (!isMine(found)) return found;
  const { review, me } = found;
  if (input.head !== review.head || standsAt(tend, me) !== review.head)
    return refused(
      "invalid",
      "Report progress only for your assigned head in its checkout.",
    );
  if (review.waits !== null) {
    const view = await viewBeforeProgress(tend, found);
    if (view.kind !== "facts") return view;
    const resumed = await cleared(tend, found.key, review);
    if (resumed.kind === "refused") return resumed;
  }
  const answer = await checklist.record(
    tend,
    found.key,
    review,
    me,
    input,
    (stored) => {
      const kept = keptIn(stored.get(found.key));
      if (!kept || !stillAssigned(kept, found, review.head))
        return refused("gone", NOTHING_HANDED);
      const blocked = claimRefusal(kept, review);
      if (blocked !== null) return blocked;
      if (
        (isHeld(kept.hold) && kept.hold.head === review.head) ||
        currentDraft(kept, draftIn(stored.get(partKey("draft", found.key))))
      )
        return refused(
          "invalid",
          "The review was submitted. Wait for the next assignment.",
        );
      return null;
    },
  );
  if (answer.kind !== "done") return answer;
  const sent = await flushProgress(tend, found, false);
  if (sent?.kind === "refused")
    return doneAll({ ...answer.done, delayed: sent.refusal.why });
  return answer;
};

const waitingComment = async (
  tend: Tend,
  found: Mine,
  kept: Kept,
  head: string,
): Promise<Answer> => {
  const sent = await flushProgress(tend, found, true);
  return (
    sent ?? answered(tend, found.key, kept, `held at ${head}`, heldLine(head))
  );
};

const uncheckedRisk = (why: string): Hold["risks"][number] => ({
  risk: `Nobody checked its findings: ${why}`,
  prevention: null,
});

const delivered = async (
  tend: Tend,
  found: Mine,
  view: Facts,
  approves: Hazards | null,
  posting: Posting,
  unchecked: string | null,
): Promise<Answer> => {
  if (approves === null) return posted(tend, found, view, "changes", posting);
  const hold =
    found.kept.hold !== null && found.kept.hold.head === view.head
      ? found.kept.hold
      : null;
  const listed = isListed(
    await authorsOf(tend, found.lookout),
    view.author.login,
  );
  const held = listed
    ? {
        head: view.head,
        reasons: [...(hold?.reasons ?? []), "author on your list" as const],
        risks: hold?.risks ?? [],
        words: null,
      }
    : hold;
  if (held !== null)
    return keptForThePerson(
      tend,
      found,
      view,
      unchecked === null
        ? held
        : { ...held, risks: [...held.risks, uncheckedRisk(unchecked)] },
      approves,
      posting,
    );
  return posted(tend, found, view, "approve", posting);
};

const needsYes = ({ whole, files }: Hazards): Answer | null => {
  const asking = files.filter((one) => one.needsYes);
  return whole && asking.length === 0
    ? null
    : refused("invalid", needsYesWords(asking.map((one) => one.path)));
};

const approvalOf = (
  tend: Tend,
  found: Mine,
  verdict: Verdict,
): Promise<Got<Hazards | null>> =>
  verdict === "approve"
    ? hazardsIn(tend, found.kept)
    : Promise.resolve({ kind: "value", value: null });

type Received = {
  readonly verdict: Verdict;
  readonly summary: string;
  readonly findings: readonly Typed[];
};

const received = shape<Received>({
  verdict: words<Verdict>(VERDICTS),
  summary: text,
  findings: list(shape<Typed>({ path: text, line: whole, body: text })),
});

const waitOver = async (
  tend: Tend,
  found: Mine,
  answer: Answer,
): Promise<Answer> =>
  answer.kind !== "done" || found.review.waits === null
    ? answer
    : keeping(tend, found.key, waitsFor(found.review.tendy, null), answer);

const reviewedOf = async (
  tend: Tend,
  input: {
    readonly key: string;
    readonly change: Json;
    readonly round: number;
    readonly review: Json;
  },
): Promise<Answer> => {
  const found = await mineOf(tend);
  if (!isMine(found)) return found;
  if (input.round !== found.review.assigned)
    return refused(
      "gone",
      "This review belongs to an earlier assignment. Read the current assignment before posting.",
    );
  const review = decodeWith(received, input.review);
  if (review.kind !== "decoded") return refused("invalid", review.why);
  const change = decodeWith(headRead, input.change);
  if (change.kind !== "decoded") return refused("invalid", change.why);
  const approves = await approvalOf(tend, found, review.value.verdict);
  const view = await viewBeforePosting(
    tend,
    found,
    {
      head: change.value.head,
      round: found.review.round,
    },
    reviewWait,
  );
  if (view.kind !== "facts") return answerOf(view);
  if (approves.kind !== "value") return approves;
  const unheld =
    found.kept.hold?.head === view.facts.head ? null : approves.value;
  if (unheld !== null) {
    const refusal = claimRefusal(found.kept, found.review) ?? needsYes(unheld);
    if (refusal !== null) return refusal;
  }
  const incomplete = await checklist.finish(
    tend,
    found.key,
    found.review,
    found.me,
    unheld !== null,
  );
  if (incomplete !== null) return incomplete;
  if (review.value.findings.length === 0)
    return waitOver(
      tend,
      found,
      await delivered(
        tend,
        found,
        view.facts,
        approves.value,
        { summary: review.value.summary, comments: [] },
        null,
      ),
    );
  const patches = await patchesFrom(tend, found.kept, review.value.findings);
  if (patches.kind !== "value") return patches;
  const split = splitReview(review.value.findings, patches.value);
  if (split.kind === "wrong") return refused("invalid", wrongWords(split));
  return waitOver(
    tend,
    found,
    await drafted(
      tend,
      found,
      view.facts,
      review.value.verdict,
      review.value.summary,
      split,
    ),
  );
};

const DRAFT = partKey("draft", "");

type Drafted = { readonly key: string; readonly draft: Draft };

const sameDraft = (mine: Drafted, raw: Json | null) => {
  const draft = draftIn(raw);
  return (
    draft?.checking.kind === "held" &&
    draft.id === mine.draft.id &&
    draft.reviewer === mine.draft.reviewer &&
    isAt(draft, mine.draft.head, mine.draft.round)
  );
};

const draftIn = (raw: Json | null): Draft | null =>
  decodedOr<Draft | null>(draftShape, raw, null);

const draftOf = async (tend: Tend, record: string): Promise<Draft | null> =>
  draftIn(await tend.store.get(partKey("draft", record)));

const draftsAt = async (
  tend: Tend,
  keys: readonly string[],
): Promise<readonly Drafted[]> => {
  const read = await Promise.all(
    keys
      .filter((key) => key.startsWith(DRAFT))
      .map(async (key) => ({ key, draft: draftIn(await tend.store.get(key)) })),
  );
  return read.flatMap((one) =>
    one.draft === null ? [] : [{ key: one.key, draft: one.draft }],
  );
};

const draftsOf = async (tend: Tend): Promise<readonly Drafted[]> =>
  draftsAt(tend, await tend.store.keys());

const recordOfDraft = (key: string): string => key.slice(DRAFT.length);

const draftChanged = async (
  tend: Tend,
  key: string,
  change: (was: Draft) => Draft | null,
): Promise<Draft | null> => {
  const changed = await changedAt(tend, key, draftShape, (was) =>
    was === null ? null : change(was),
  );
  return changed.kind === "won" ? changed.now : null;
};

const retire = async (
  tend: Tend,
  key: string,
  expected: Draft | null,
): Promise<void> => {
  if (!key.startsWith(DRAFT)) {
    await tend.store.remove(key);
    return;
  }
  await tend.store.update(key, (raw) => {
    const draft = draftIn(raw);
    if (
      expected !== null &&
      (draft === null ||
        draft.id !== expected.id ||
        draft.reviewer !== expected.reviewer ||
        !isAt(draft, expected.head, expected.round))
    )
      return raw;
    return draft !== null && alive(tend, draft.reviewer)
      ? { ...draft, checking: { kind: "closing" } }
      : null;
  });
};

const patchesFrom = async (
  tend: Tend,
  pull: Pull,
  findings: readonly Typed[],
): Promise<Got<readonly Patch[]>> => {
  const paths = findings.map(pathOf);
  const answer = await tend.call("pr.diff", {
    ...refOf(pull),
    page: 1,
    scope: { kind: "some", paths },
  });
  if (answer.kind !== "done") return answer;
  const read = decodeWith(diffPage, answer.done);
  if (read.kind !== "decoded")
    return {
      kind: "refused",
      refusal: refusal("invalid", `pr.diff answered no patches: ${read.why}`),
    };
  if (read.value.next !== null)
    return {
      kind: "refused",
      refusal: refusal(
        "unreachable",
        "The requested patches were incomplete. Try the review again.",
      ),
    };
  return { kind: "value", value: read.value.files };
};

const wrongWords = (
  split: Extract<Split, { readonly kind: "wrong" }>,
): string => {
  const wrong = split.wrong;
  if (wrong.kind === "unchanged path")
    return unchangedPathWords(split.words, wrong.path);
  return unchangedLineWords(split.words, wrong.path, wrong.line);
};

const checkerKey = (draft: Draft): string =>
  `checker of ${draft.link} at ${draft.head} after ${draft.round} reviews there`;

const assignDraft = (
  tend: Tend,
  mine: Drafted,
  findings: Draft["findings"],
): Promise<Answer> => {
  const { draft } = mine;
  const key = checkerKey(draft);
  const items = findings.map((one, at) => ({
    id: findingId(at),
    words: `${draft.link} at ${draft.head}\n${one.words}\n${one.lines}`,
    asks: CHECK_A_FINDING,
    about: mine.key,
  }));
  return tend.call("reading.assign", {
    key,
    under: "caller",
    adopt: "none",
    once: key,
    items,
    then: "reviewers.checked",
  });
};

const heldDraft = async (
  tend: Tend,
  found: Mine,
  mine: Drafted,
  why: string,
): Promise<Answer> => {
  const { key, draft } = mine;
  const before =
    draft.checking.kind === "holding"
      ? draft
      : await draftChanged(tend, key, (was) =>
          was.id === draft.id &&
          was.checking.kind === draft.checking.kind &&
          was.reviewer === draft.reviewer &&
          isAt(was, draft.head, draft.round)
            ? { ...was, checking: { kind: "holding", why } }
            : null,
        );
  if (before === null) return refused("unreachable", UNKEPT);
  const closed = await assignDraft(tend, mine, []);
  if (closed.kind !== "done") return closed;
  const drawn = await tend.draw(
    CANVAS,
    draftCard(before.link, why, wordsOfPosting(heldPosting(before))),
    "own",
  );
  if (drawn.kind === "refused") return drawn;
  const told = await waitingComment(tend, found, found.kept, before.head);
  if (told.kind === "refused") return told;
  const held = await draftChanged(tend, key, (was) =>
    was.id === before.id &&
    was.checking.kind === "holding" &&
    was.reviewer === before.reviewer &&
    isAt(was, before.head, before.round)
      ? { ...was, checking: { kind: "held", why } }
      : null,
  );
  return held === null ? refused("unreachable", UNKEPT) : done("held", why);
};

const wordsOfPosting = (posting: Posting): string =>
  wordsWith(posting.summary, posting.comments);

const drafted = async (
  tend: Tend,
  found: Mine,
  view: Facts,
  verdict: Verdict,
  summary: string,
  split: Extract<Split, { readonly kind: "split" }>,
): Promise<Answer> => {
  const key = partKey("draft", found.key);
  const fresh: Draft = {
    id: tend.world.ids.mint(),
    link: found.kept.link,
    reviewer: found.review.tendy,
    head: view.head,
    round: found.review.round,
    verdict,
    summary,
    findings: split.findings.map((one) => ({ ...one, judged: null })),
    checking: { kind: "starting", since: tend.world.clock.now() },
  };
  const previous = await draftOf(tend, found.key);
  if (previous !== null) {
    const latest = await keptOf(tend, found.key);
    if (!latest || !stillAssigned(latest, found, fresh.head))
      return refused("gone", NOTHING_HANDED);
    if (
      previous.checking.kind !== "closing" &&
      isAt(previous, fresh.head, fresh.round)
    )
      return refused("invalid", BEING_CHECKED);
    if (previous.reviewer !== fresh.reviewer) {
      await retire(tend, key, previous);
      return refused("unreachable", BEING_CHECKED);
    }
    const closed = await assignDraft(tend, { key, draft: previous }, []);
    if (closed.kind !== "done") return closed;
  }
  let answer: Answer = refused("gone", NOTHING_HANDED);
  let superseded = false;
  const written = await tend.store.transact((stored) => {
    const changes = new Map<string, Json>();
    const now = keptIn(stored.get(found.key));
    if (!now || !stillAssigned(now, found, fresh.head)) return changes;
    const was = draftIn(stored.get(key));
    if (was && was.id !== previous?.id) {
      answer = refused("invalid", BEING_CHECKED);
      return changes;
    }
    const blocked = claimRefusal(now, fresh);
    if (blocked) {
      answer = blocked;
      return changes;
    }
    if (isHeld(now.hold) && now.hold.head === fresh.head) {
      if (verdict === "approve") {
        answer = refused("invalid", APPROVAL_ALREADY_KEPT);
        return changes;
      }
      changes.set(found.key, { ...now, hold: { ...now.hold, words: null } });
      superseded = true;
    }
    answer = done("kept", CHECKED_FIRST);
    return changes.set(key, fresh);
  });
  if (written.kind !== "written") return refused("unreachable", UNKEPT);
  if (superseded) {
    await tend.draw(CANVAS, CLEARED, "own");
    await syncDecision(tend, partKey("decision", found.key), null);
  }
  return answer;
};

const checked = async (
  tend: Tend,
  input: Batch,
  reader: TendyId,
): Promise<Answer> => {
  const key = input.answers[0]?.about;
  if (
    typeof key !== "string" ||
    !key.startsWith(DRAFT) ||
    input.answers.some((one) => one.about !== key)
  )
    return refused("gone", NOTHING_TO_CHECK);
  const outcomes: ItemOutcome[] = [];
  const changed = await changedAt(tend, key, draftShape, (draft) => {
    if (draft === null || checkerKey(draft) !== input.key) return null;
    if (draft.checking.kind === "starting") {
      for (const { item } of input.answers)
        outcomes.push({
          kind: "refused",
          item,
          why: "The draft is still being assigned. Answer again once it is ready.",
        });
      return draft;
    }
    if (draft.checking.kind !== "reading" || draft.checking.reader !== reader)
      return null;
    const findings = [...draft.findings];
    const positions = new Map(findings.map((_, at) => [findingId(at), at]));
    for (const { item, answer } of input.answers) {
      const at = positions.get(item);
      if (at === undefined) {
        outcomes.push({ kind: "gone", item, why: NOTHING_TO_CHECK });
        continue;
      }
      const given = decodedOr(judgment, answer, null);
      if (given === null) {
        outcomes.push({
          kind: "refused",
          item,
          why: "Answer { verdict, why }: needs-change, needs-answer or nothing and why.",
        });
        continue;
      }
      const wrong = wrongReason(given.why);
      if (wrong !== null) {
        outcomes.push({ kind: "refused", item, why: wrong });
        continue;
      }
      const finding = findings[at]!;
      const judged = { verdict: given.verdict, why: given.why.trim() };
      if (
        finding.judged !== null &&
        (finding.judged.verdict !== judged.verdict ||
          finding.judged.why !== judged.why)
      ) {
        outcomes.push({
          kind: "gone",
          item,
          why: "This finding already has a verdict.",
        });
        continue;
      }
      findings[at] = { ...finding, judged };
      outcomes.push({ kind: "kept", item });
    }
    return { ...draft, findings };
  });
  if (changed.kind === "unkept") return refused("unreachable", UNKEPT);
  return changed.kind === "lost"
    ? refused("gone", NOTHING_TO_CHECK)
    : receivedAll(outcomes);
};

export { CHECKED_MS } from "../review-approval";

const forgetDraft = async (
  tend: Tend,
  key: string,
  draft: Draft,
): Promise<void> => {
  await tend.store.update(key, (raw) => {
    const now = draftIn(raw);
    return now !== null &&
      now.id === draft.id &&
      isAt(now, draft.head, draft.round) &&
      now.reviewer === draft.reviewer
      ? null
      : raw;
  });
};

type Again = "reassign" | "tell";

const isGone = (answer: Answer): boolean =>
  answer.kind === "refused" && answer.refusal.kind.kind === "gone";

const unposted = async (
  tend: Tend,
  mine: Drafted,
  answer: Answer,
  again: Again,
): Promise<Outcome> => {
  if (answer.kind === "queued" || mayPass(answer)) return outcomeOf(answer);
  const words = notPostedLetter(mine.draft.link, whyNot(answer));
  const told =
    again === "reassign" && !isGone(answer)
      ? await toldAgain(tend, mine, words)
      : await tend.mail(mine.draft.reviewer as TendyId, words);
  if (told.kind === "refused") return outcomeOf(told);
  return draftDropped(tend, mine);
};

const draftDropped = async (tend: Tend, mine: Drafted): Promise<Outcome> => {
  const closed = await assignDraft(tend, mine, []);
  if (closed.kind !== "done") {
    await retire(tend, mine.key, mine.draft);
    return outcomeOf(closed);
  }
  await forgetDraft(tend, mine.key, mine.draft);
  return SETTLED;
};

const stillReading = async (tend: Tend, found: Mine, mine: Drafted) => {
  if (found.key !== recordOfDraft(mine.key)) return false;
  const current = await draftOf(tend, found.key);
  return currentDraft(found.kept, current) && current.id === mine.draft.id;
};

const toldAgain = async (
  tend: Tend,
  mine: Drafted,
  words: string,
): Promise<Answer> => {
  const found = await mineOf(tend);
  if (isMine(found) && !(await stillReading(tend, found, mine)))
    return done("superseded", true);
  const again = isMine(found) ? await reassigned(tend, found, words) : null;
  if (again !== null && (again.kind !== "refused" || mayPass(again)))
    return again;
  return tend.mail(mine.draft.reviewer as TendyId, words);
};

const postChecked = async (
  tend: Tend,
  mine: Drafted,
  posting: Posting,
  unchecked: string | null,
): Promise<Outcome> => {
  const found = await mineOf(tend);
  if (!isMine(found)) return unposted(tend, mine, found, "tell");
  const receipt = receiptAt(found.kept, mine.draft.head);
  if (receipt?.confirmedAttempt && receipt.posted.round === mine.draft.round)
    return SETTLED;
  if (pendingAt(found.kept, mine.draft.head))
    return found.kept.posting?.id === null
      ? outcomeOf(await identifyOlderClaim(tend, found))
      : SETTLED;
  if (!(await stillReading(tend, found, mine))) return draftDropped(tend, mine);
  const approves = await approvalOf(tend, found, mine.draft.verdict);
  const view = await viewBeforePosting(
    tend,
    found,
    {
      head: mine.draft.head,
      round: mine.draft.round,
    },
    waitRefusal,
  );
  if (view.kind === "passed")
    return view.told
      ? draftDropped(tend, mine)
      : unposted(tend, mine, view.answer, "tell");
  if (view.kind !== "facts") return unposted(tend, mine, view, "reassign");
  if (approves.kind !== "value")
    return unposted(tend, mine, approves, "reassign");
  if (approves.value !== null && found.kept.hold?.head !== mine.draft.head) {
    const refusal =
      needsYes(approves.value) ??
      ((await checklist.exercised(tend, found.key, found.review))
        ? null
        : refused("invalid", NOT_EXERCISED));
    if (refusal !== null) return unposted(tend, mine, refusal, "reassign");
  }
  const sent = await delivered(
    tend,
    found,
    view.facts,
    approves.value,
    posting,
    unchecked,
  );
  if (sent.kind !== "done") return unposted(tend, mine, sent, "reassign");
  return draftDropped(tend, mine);
};

const droppedAll = async (
  tend: Tend,
  mine: Drafted,
  reasons: readonly { readonly finding: string; readonly why: string }[],
): Promise<Outcome> => {
  const told = await toldAgain(
    tend,
    mine,
    allDroppedLetter(mine.draft.link, reasons),
  );
  if (told.kind === "refused") return outcomeOf(told);
  return draftDropped(tend, mine);
};

const checkedThen = async (
  tend: Tend,
  mine: Drafted,
): Promise<Outcome | null> => {
  const { key, draft } = mine;
  if (draft.id === "legacy" && draft.verdict === "changes") {
    const record = recordOfDraft(key);
    const repaired = await tend.store.transact((stored) => {
      const changes = new Map<string, Json>();
      const now = keptIn(stored.get(record));
      if (!now) return changes;
      const hold = legacyConflict(now, draftIn(stored.get(key)));
      if (hold) changes.set(record, { ...now, hold: { ...hold, words: null } });
      return changes;
    });
    if (repaired.kind !== "written")
      return outcomeOf(refused("unreachable", UNKEPT));
  }
  if (draft.checking.kind === "closing") return draftDropped(tend, mine);
  const status =
    draft.checking.kind === "reading"
      ? await tend.call("reading.reader", { key: checkerKey(draft) })
      : null;
  if (status !== null && status.kind !== "done") return outcomeOf(status);
  const state = status === null ? null : valueOf(status, "state", readingState);
  if (state !== null && state.kind !== "value")
    return outcomeOf(refused("unreachable", UNKEPT));
  const due = dueOf(
    draft,
    state === null ? { kind: "idle" } : state.value,
    tend.world.clock.now(),
  );
  if (due.kind === "wait") return null;
  if (due.kind === "post") return postChecked(tend, mine, due.posting, null);
  if (due.kind === "dropped") return droppedAll(tend, mine, due.reasons);
  const found = await mineOf(tend);
  if (!isMine(found)) return SETTLED;
  if (
    found.key !== recordOfDraft(key) ||
    !isAt(found.review, draft.head, draft.round)
  )
    return draftDropped(tend, mine);
  if (
    due.kind === "hold" &&
    draft.verdict === "approve" &&
    found.kept.hold?.head === draft.head
  )
    return postChecked(tend, mine, heldPosting(draft), due.why);
  if (due.kind === "hold")
    return outcomeOf(await heldDraft(tend, found, mine, due.why));
  const started = await assignDraft(tend, mine, draft.findings);
  if (started.kind !== "done") return outcomeOf(started);
  const assigned = valueOf(started, "state", readingState);
  if (assigned.kind !== "value")
    return outcomeOf(refused("unreachable", UNKEPT));
  if (assigned.value.kind === "unstarted") {
    const why = assigned.value.why;
    return outcomeOf(
      await heldDraft(
        tend,
        found,
        mine,
        why === START_ENDED ? CHECKED_BEFORE : unstartedWhy(why),
      ),
    );
  }
  const reader = valueOf(started, "reader", text);
  if (reader.kind !== "value") return SETTLED;
  const reading = await draftChanged(tend, key, (was) =>
    was.id === draft.id &&
    was.checking.kind === "starting" &&
    was.reviewer === draft.reviewer &&
    isAt(was, draft.head, draft.round)
      ? {
          ...was,
          checking: {
            kind: "reading",
            reader: reader.value,
            since: was.checking.since,
          },
        }
      : null,
  );
  return reading === null ? outcomeOf(refused("unreachable", UNKEPT)) : SETTLED;
};

const checkDecision = async (tend: Tend, found: Mine): Promise<Answer> => {
  if (found.kept.posting?.id === null) return identifyOlderClaim(tend, found);
  const key = partKey("decision", found.key);
  const held = found.kept.hold;
  if (
    isHeld(held) &&
    held.head === found.review.head &&
    found.kept.posting?.head !== held.head
  ) {
    const seen = await snapshotOf(tend, found.lookout);
    const pull = seen?.pulls.find((one) => one.number === found.kept.number);
    if (pull === undefined) return done("waiting", true);
    if (pull.head === held.head)
      return syncDecision(
        tend,
        key,
        decisionFor(
          pulledOf(found.kept, pull),
          held,
          found.review.round,
          tend.world.clock.now(),
          await explanationOf(tend, found.key, held),
          await hazardsShown(tend, found, held),
          await checklist.evidence(tend, found.key, found.review),
        ),
      );
  }
  const closed = await syncDecision(tend, key, null);
  if (closed.kind === "refused") return closed;
  const marker = await tend.store.get(key);
  if (marker !== null) {
    if (
      typeof marker === "string" &&
      marker.startsWith("confirmed/") &&
      marker !== "confirmed/" + found.kept.confirmedAttempt
    )
      return closed;
    if (
      found.kept.posted?.by === "person" &&
      isAt(found.kept.posted, found.review.head, found.review.round) &&
      !found.kept.hold &&
      !found.kept.posting &&
      !currentDraft(found.kept, await draftOf(tend, found.key))
    ) {
      const cleared = await tend.draw(CANVAS, CLEARED, "own");
      if (cleared.kind === "refused") return cleared;
    }
    await tend.store.update(key, (now) =>
      JSON.stringify(now) === JSON.stringify(marker) ? null : now,
    );
  }
  return closed;
};

const finishCheck = async (tend: Tend): Promise<Answer> => {
  if (
    tend.caller.kind !== "tendy" ||
    tend.caller.role !== REVIEWER_ROLE ||
    !byReviewCheck(tend)
  )
    return refused(
      "denied",
      "Only the assigned reviewer's listener finishes a draft check.",
    );
  const pending = await sendMemories(tend, tend.caller.who.tendy);
  const checked = await finishDraft(tend);
  return checked.kind === "done" && pending ? pending : checked;
};

const finishDraft = async (tend: Tend): Promise<Answer> => {
  const me = callerOf(tend);
  const started = me && getTendy(tend.roster(), me);
  const mine = (await draftsOf(tend)).find(
    ({ draft }) => draft.reviewer === callerOf(tend),
  );
  const outcome = mine === undefined ? null : await checkedThen(tend, mine);
  if (outcome === null) {
    const found = await mineOf(tend);
    if (!isMine(found)) return done("waiting", true);
    const decision = await checkDecision(tend, found);
    if (decision.kind === "refused") return decision;
    if (found.review.waits !== null)
      return started?.owing === "open" &&
        started.generation === getTendy(tend.roster(), found.me)?.generation
        ? tend.call("review.pause", { why: found.review.waits })
        : done("waiting", true);
    if (
      !checklist.live(tend) ||
      claimRefusal(found.kept, found.review) !== null
    )
      return done("waiting", true);
    return (await flushProgress(tend, found, false)) ?? done("waiting", true);
  }
  if (outcome.kind === "failed")
    return { kind: "refused", refusal: outcome.refusal };
  if (outcome.kind === "parked")
    return { kind: "queued", condition: outcome.condition };
  if (outcome.kind === "crashed") return refused("unreachable", outcome.words);
  return done("checked", true);
};

type Ready = {
  readonly key: string;
  readonly kept: Kept;
  readonly at: At;
  readonly reviewer: string;
  readonly send: () => Promise<Answer>;
};

const isReady = (found: Ready | Answer): found is Ready => "send" in found;

const personPosts = async (
  tend: Tend,
  notThePerson: string,
  ready: () => Promise<Ready | Answer>,
): Promise<Answer> => {
  if (tend.caller.kind !== "person") return refused("denied", notThePerson);
  const offered = answeredByThePerson(tend, "reviewers");
  if (!drawnHere(tend) && !offered)
    return refused("denied", ONLY_ITS_OWN_PRESS);
  const found = await ready();
  if (!isReady(found)) return found;
  const view = await postableAt(
    tend,
    found.kept,
    found.at,
    async () => passed(refused("invalid", PRESS_MOVED), false),
    await lookoutOf(tend, lookoutOfKey(found.key), found.reviewer),
  );
  if (view.kind !== "facts") return answerOf(view);
  const sent = await found.send();
  if (sent.kind !== "done") return sent;
  if (!offered) {
    if (isHeld(found.kept.hold))
      await closeDecision(
        tend,
        partKey("decision", found.key),
        "Approved on the Reviewer’s board.",
      );
    const cleared = await tend.draw(CANVAS, CLEARED, "own");
    if (cleared.kind === "done" && isHeld(found.kept.hold))
      await tend.store.remove(partKey("decision", found.key));
  }
  if (typeof sent.done.handedTo === "string")
    return doneAll({ ...sent.done, notice: PRIVATE_REVIEW });
  const verdict = sent.done.posted;
  if (verdict !== "approve" && verdict !== "changes")
    return refused("unreachable", BEING_POSTED);
  const verb = verdict === "approve" ? "Approved" : "Requested changes on";
  return doneAll({
    ...sent.done,
    notice: `${verb} #${found.kept.number} on GitHub.`,
  });
};

const draftHeldAt = async (
  tend: Tend,
  link: string,
  head: string,
): Promise<Drafted | null> =>
  (await draftsOf(tend)).find(
    (one) =>
      one.draft.reviewer === tend.caller.garden &&
      one.draft.link === link &&
      one.draft.head === head &&
      one.draft.checking.kind === "held",
  ) ?? null;

type HoldPress = {
  readonly pullRequest: string;
  readonly head: string;
  readonly hold: string;
};

const draftReady = async (
  tend: Tend,
  input: HoldPress,
): Promise<Ready | Answer> => {
  const mine = await draftHeldAt(tend, input.pullRequest, input.head);
  const record = mine === null ? null : recordOfDraft(mine.key);
  const kept = record === null ? null : await keptOf(tend, record);
  if (
    mine === null ||
    mine.draft.id !== input.hold ||
    record === null ||
    kept === null ||
    !currentDraft(kept, mine.draft)
  )
    return refused("gone", NOTHING_DRAFTED);
  const at = { head: mine.draft.head, round: mine.draft.round };
  const send = async (): Promise<Answer> => {
    const posting = heldPosting(mine.draft);
    const sent = await reviewSent(tend, record, kept, at, () => null, {
      verdict: mine.draft.verdict,
      words: posting.summary,
      comments: posting.comments,
      by: "person",
      draft: mine,
      checklist: null,
    });
    if (sent.kind !== "done") return sent;
    await forgetDraft(tend, mine.key, mine.draft);
    return sent;
  };
  return { key: record, kept, at, reviewer: mine.draft.reviewer, send };
};

const personPostsHeld = (tend: Tend, input: HoldPress): Promise<Answer> =>
  personPosts(tend, ONLY_THE_PERSON_POSTS, () => draftReady(tend, input));

const holdOf = async (
  tend: Tend,
  input: InferToolInput<typeof HOLD_INPUT>,
): Promise<Answer> => {
  const found = await mineOf(tend);
  if (!isMine(found)) return found;
  if (input.reasons.length === 0) return refused("invalid", NO_REASON);
  const facts = input.explain;
  const why = wrongExplanation(facts);
  if (why) return refused("invalid", why);
  const risks = decodeWith(risksCodec, input.risks);
  if (risks.kind !== "decoded")
    return refused("invalid", `risks does not read: ${risks.why}`);
  const wrong = wrongRisks(risks.value);
  if (wrong !== null) return refused("invalid", wrong);
  const held = {
    id: tend.world.ids.mint(),
    head: standsAt(tend, found.me),
    reasons: [...new Set(input.reasons)],
    risks: risks.value,
    words: null,
  };
  let saved = false;
  const written = await tend.store.transact((stored) => {
    const now = keptIn(stored.get(found.key));
    if (!now || !stillAssigned(now, found, held.head)) return new Map();
    saved = true;
    return new Map<string, Json>([
      [found.key, { ...now, hold: held }],
      [partKey("explanation", found.key), { id: held.id, facts }],
    ]);
  });
  if (written.kind !== "written") return refused("unreachable", UNKEPT);
  return saved ? done("held", HOLD_TAKEN) : refused("gone", NOTHING_HANDED);
};

const HELD_INPUT = {
  pullRequest: "string",
  head: "string",
  hold: "string",
  checklist: { type: "array", items: "string", optional: true },
} as const;

const heldAt = async (
  tend: Tend,
  input: InferToolInput<typeof HELD_INPUT>,
  request: string | null,
): Promise<Ready | Answer> => {
  const found =
    (await recordsOfReviewer(tend, tend.caller.garden)).find(
      ({ kept }) =>
        kept.link === input.pullRequest &&
        isHeld(kept.hold) &&
        kept.hold.head === input.head &&
        kept.hold.id === input.hold,
    ) ?? null;
  const hold = found === null ? null : found.kept.hold;
  if (found === null || !isHeld(hold)) return refused("gone", NOTHING_HELD);
  const at = { head: hold.head, round: found.review.round };
  return {
    key: found.key,
    kept: found.kept,
    at,
    reviewer: found.review.tendy,
    send: () =>
      reviewSent(
        tend,
        found.key,
        found.kept,
        at,
        (now) =>
          isHeld(now.hold) &&
          now.hold.head === at.head &&
          now.hold.id === hold.id
            ? null
            : refused("gone", NOTHING_HELD),
        {
          verdict: request === null ? "approve" : "changes",
          words: request ?? hold.words,
          comments: [],
          by: "person",
          draft: null,
          checklist: input.checklist ?? [],
        },
      ),
  };
};

const personApproves = (
  tend: Tend,
  input: InferToolInput<typeof HELD_INPUT>,
): Promise<Answer> =>
  personPosts(tend, ONLY_THE_PERSON, () => heldAt(tend, input, null));

const snapshotOf = async (
  tend: Tend,
  garden: string,
): Promise<Snapshot | null> =>
  snapshotIn(await tend.store.get(boardKey(garden)));

const snapshotIn = (value: Json | null): Snapshot | null => {
  return decodedOr<Snapshot | null>(
    snapshot,
    isRecord(value) ? { automatic: false, ...value } : value,
    null,
  );
};

const repositoryOf = (snapshot: Snapshot): Repository | null => {
  const [owner, repo, ...rest] = snapshot.repository.split("/");
  return owner === undefined ||
    repo === undefined ||
    owner === "" ||
    repo === "" ||
    rest.length > 0
    ? null
    : { owner, repo };
};

const standingOf = async (
  tend: Tend,
  isAlive: (tendy: string) => boolean,
  garden: TendyId,
  repository: Repository,
  one: Facts,
  adrLabel: string,
): Promise<Standing> => {
  const pull = pullOf(repository, one);
  const key = keyOf(garden, pull);
  const [found, guarded, draft] = await Promise.all([
    keptOf(tend, key),
    guardOf(tend, key),
    draftOf(tend, key),
  ]);
  const was = found === null ? firstSight(pull, one) : found;
  const review = was.review;
  const reviewer =
    review !== null && isAlive(review.tendy) ? review.tendy : null;
  const receipt = receiptAt(was, one.head);
  const round = roundAt(one);
  const reading =
    review !== null &&
    !settled(was, review.head, review.round) &&
    (!receipt || review.head === one.head)
      ? reviewer
      : null;
  const intake = intakeOf(one, was.asks, leavingLabel(one, adrLabel));
  const pending = pendingAt(was, one.head);
  const current =
    reading === null || review === null || review.head !== one.head
      ? null
      : await checklist.checksAt(tend, key, review);
  const progress =
    current !== null && current.reviewer === reading
      ? tally(current.run)
      : null;
  return {
    facts: one,
    intake,
    reading,
    reviewer:
      pending?.reviewer && pending.reviewer !== reviewer ? null : reviewer,
    progress,
    posted: receipt?.posted ?? null,
    unconfirmed: pending !== null,
    confirmed: !!receipt?.confirmedAttempt,
    told: was.told.includes(`${intake.kind} at ${one.head}`),
    hold: was.hold,
    covered:
      isAt(was.pressed, one.head, round) || settled(was, one.head, round),
    guard: guarded,
    drafted: heldDraftOf(was, draft),
  };
};

const pullsOf = async (tend: Tend): Promise<Json> => {
  const garden = tend.caller.garden;
  await refusedLook(tend, garden);
  const seen = await snapshotOf(tend, garden);
  const repository = seen === null ? null : repositoryOf(seen);
  if (seen === null || repository === null)
    return boardOf("this garden's repository", false, []);
  const approval = tend.setting(AUTO_REVIEW, text);
  const adrLabel = adrLabelHere(tend);
  const roster = tend.roster();
  const isAlive = (tendy: string): boolean =>
    getTendy(roster, tendy as TendyId) !== null;
  return boardOf(
    seen.repository,
    seen.automatic &&
      approval.kind === "value" &&
      optedIn(approval.value, repository),
    await Promise.all(
      seen.pulls.map((one) =>
        standingOf(tend, isAlive, garden, repository, one, adrLabel),
      ),
    ),
  );
};

const manualReview = async (
  tend: Tend,
  repository: Repository,
  number: number,
  adrLabel: string,
): Promise<Facts | Answer> => {
  const link = `https://github.com/${repository.owner}/${repository.repo}/pull/${number}`;
  const view = await viewed(tend, { ...repository, number, link });
  if (view.kind !== "facts") return view;
  const one = view.facts;
  if (manual.numberOf(one.url, repository) !== number || one.number !== number)
    return refused("invalid", REPOSITORY_MOVED);
  const why = manual.unavailable(one) ?? whyWaiting(one, adrLabel);
  return why === null ? one : refused("invalid", why);
};

const elsewhere = async (
  tend: Tend,
  repository: Repository,
): Promise<Answer | null> => {
  const owner = await ownerOf(tend, slugOf(repository));
  if (!owner)
    return refused(
      "invalid",
      "Turn on watching and Listeners before requesting a review.",
    );
  if (owner.id === tend.caller.garden) return null;
  const name = getTendy(tend.roster(), owner.id)?.name ?? owner.id;
  return refused(
    "invalid",
    `Request this review in ${name}, which handles reviews for ${slugOf(repository)}.`,
  );
};

const requestOf = async (
  tend: Tend,
  { pr }: { pr: string },
): Promise<Answer> => {
  if (tend.caller.kind !== "person" || !drawnHere(tend))
    return refused("denied", ONLY_ITS_OWN_PRESS);
  const garden = tend.caller.garden;
  const choice = await chosenOf(tend);
  if (choice.kind !== "repository")
    return refused("invalid", "Choose a GitHub repository for this garden.");
  const repo = choice.repository;
  const blockedHere = await elsewhere(tend, repo);
  if (blockedHere) return blockedHere;
  const number = manual.numberOf(pr, repo);
  if (number === null)
    return refused(
      "invalid",
      `Enter a PR number or a GitHub pull request URL for ${repo.owner}/${repo.repo}.`,
    );
  const one = await manualReview(tend, repo, number, adrLabelHere(tend));
  if ("kind" in one) return one;
  const key = keyOf(garden, { ...repo, number });
  const was = await keptOf(tend, key);
  const round = roundAt(one);
  const busy = await checkRound(tend, key, { head: one.head, round }, null);
  if (busy) return busy;
  if (was !== null) {
    const blocked = claimRefusal(was, { head: one.head, round });
    if (blocked !== null) return blocked;
    const review = was.review;
    if (
      review !== null &&
      isAt(review, one.head, round) &&
      alive(tend, review.tendy) &&
      review.waits === null
    )
      return refused(
        "invalid",
        "This review is already open. Select the PR title to chat with its Reviewer.",
      );
  }
  const asked: manual.Request = {
    ...repo,
    number,
    head: one.head,
    round,
    why: null,
  };
  const saved = await tend.store.put(partKey("manual", key), asked);
  return saved.kind === "written"
    ? doneAll({
        requested: manual.QUEUED,
        notice: `Review requested for #${number}.`,
      })
    : refused("unreachable", UNKEPT);
};

const dispatchManual = async (
  tend: Tend,
  me: TendyId,
  asked: manual.Request,
): Promise<Answer> => {
  const watch = await looking(tend);
  if (watch === null || watch.chosen.kind === "delayed")
    return refused(
      "invalid",
      "Turn on watching for this garden before requesting a review.",
    );
  if (
    watch.chosen.kind !== "repository" ||
    !isSameRepository(watch.chosen.repository, asked)
  )
    return refused("invalid", REPOSITORY_MOVED);
  const repository = watch.chosen.repository;
  const one = await manualReview(
    tend,
    repository,
    asked.number,
    watch.adrLabel,
  );
  if ("kind" in one) return one;
  if (one.head !== asked.head || roundAt(one) !== asked.round)
    return refused(
      "invalid",
      "This PR changed after you requested a review. Check the latest version and try again.",
    );
  const key = keyOf(me, asked);
  const was = await recordOf(tend, key, pullOf(repository, one), one);
  if (!isKept(was)) return was;
  const blocked = claimRefusal(was, asked);
  if (blocked !== null) return blocked;
  const authors = await authorsOf(tend, me);
  const look: Look = {
    me,
    repository,
    guarding: watch.guarding,
    adrLabel: watch.adrLabel,
    authors,
    seeing: readOnce(() => readSeeing(tend)),
    marks: readOnce(() => marksNow(tend)),
  };
  const compact = compactFacts(one);
  await notesOlder(tend, me);
  const saved = await tend.store.update(boardKey(me), (raw) => {
    const before = snapshotIn(raw);
    const others =
      before !== null && isSameRepository(repositoryOf(before), repository)
        ? before.pulls
            .filter((pull) => pull.number !== compact.number)
            .map(compactFacts)
        : [];
    return {
      automatic: watch.automatic,
      repository: `${repository.owner}/${repository.repo}`,
      pulls: [compact, ...others],
    };
  });
  const labelKept = await tend.store.put(labelKey(me), watch.adrLabel);
  if (saved.kind !== "written" || labelKept.kind !== "written")
    return refused("unreachable", UNKEPT);
  const at = { head: one.head, round: asked.round };
  const pressed = await keeping(
    tend,
    key,
    (now) => ({ ...now, pressed: at }),
    done("requested", one.url),
  );
  if (pressed.kind !== "done") return pressed;
  const next: Round = {
    ...at,
    asks: one.tend === null ? [] : asksOf(one, one.tend, was.asks),
    closer: isListed(authors, one.author.login),
    from: headOf(one),
  };
  if (
    was.review !== null &&
    !alive(tend, was.review.tendy) &&
    isAt(was.review, at.head, at.round)
  )
    return started(tend, key, was, next);
  return reviewed(tend, look, key, was, next);
};

const runRequest = async (
  tend: Tend,
  me: TendyId,
  key: string,
): Promise<Answer> => {
  const asked = manual.read(await tend.store.get(key));
  if (asked === null || asked.why !== null) return done("skipped", true);
  const result = await dispatchManual(tend, me, asked);
  const saved = await tend.store.update(key, (raw) => {
    const current = manual.read(raw);
    if (current === null || !isAt(current, asked.head, asked.round)) return raw;
    return result.kind === "done" ? null : { ...current, why: whyNot(result) };
  });
  return saved.kind === "written"
    ? done("handled", true)
    : refused("unreachable", UNKEPT);
};

const startOf = async (
  tend: Tend,
  input: { readonly pullRequest: string },
): Promise<Answer> => {
  if (tend.caller.kind !== "person")
    return refused("denied", STARTED_BY_THE_PERSON);
  if (!drawnHere(tend)) return refused("denied", ONLY_ITS_OWN_PRESS);
  const garden = tend.caller.garden;
  const seen = await snapshotOf(tend, garden);
  const one =
    seen === null
      ? null
      : (seen.pulls.find((pull) => pull.url === input.pullRequest) ?? null);
  const repository = seen === null ? null : repositoryOf(seen);
  if (seen === null || one === null || repository === null)
    return refused("gone", NOT_SEEN);
  const blockedHere = await elsewhere(tend, repository);
  if (blockedHere) return blockedHere;
  const pull = pullOf(repository, one);
  const key = keyOf(garden, pull);
  const was = (await keptOf(tend, key)) ?? firstSight(pull, one);
  const intake = intakeOf(one, was.asks, leavingLabel(one, adrLabelHere(tend)));
  if (intake.kind !== "review" || settled(was, one.head, intake.round))
    return refused("invalid", NOT_WANTED);
  const busy = await checkRound(
    tend,
    key,
    { head: one.head, round: intake.round },
    null,
  );
  if (busy) return busy;
  return keepingFrom(
    tend,
    key,
    was,
    (now) => ({ ...now, pressed: { head: one.head, round: intake.round } }),
    done("asked", STARTS_ON_THE_NEXT_LOOK),
  );
};

const listOwner = async (tend: Tend): Promise<string | null> => {
  if (tend.caller.kind === "person") return tend.caller.garden;
  const me = callerOf(tend);
  return me !== null && (await snapshotOf(tend, me)) !== null ? me : null;
};

type Change =
  | { readonly kind: "changed"; readonly login: string }
  | { readonly kind: "refused"; readonly answer: Answer };

const listChanged = async (
  tend: Tend,
  author: string,
  on: boolean,
): Promise<Answer> => {
  if (tend.caller.kind === "person" && !drawnHere(tend))
    return refused("denied", ONLY_ITS_OWN_PRESS);
  if (tend.caller.kind !== "person" && !on)
    return refused("denied", TAKEN_OFF_BY_THE_PERSON);
  const garden = await listOwner(tend);
  if (garden === null) return refused("denied", ONLY_HERE);
  const change: { current: Change } = {
    current: { kind: "refused", answer: refused("unreachable", UNKEPT) },
  };
  const written = await tend.store.update(authorsKey(garden), (now) =>
    changedAuthors(now, (was) => {
      const login = was.seen.find((one) => sameLogin(one, author)) ?? null;
      change.current =
        login === null
          ? {
              kind: "refused",
              answer: refused("invalid", notAnAuthor(author, was.seen)),
            }
          : { kind: "changed", login };
      const others = was.listed.filter(
        (one) => login === null || !sameLogin(one, login),
      );
      return {
        ...was,
        listed: on && login !== null ? [...others, login] : others,
      };
    }),
  );
  if (written.kind !== "written") return refused("unreachable", UNKEPT);
  const result: Change = change.current;
  if (result.kind === "refused") return result.answer;
  return done(on ? "added" : "taken off", result.login);
};

const authorsRead = async (tend: Tend): Promise<Json> => {
  const garden = tend.caller.garden;
  await refusedLook(tend, garden);
  const seen = await snapshotOf(tend, garden);
  return authorsBoard(
    await authorsOf(tend, garden),
    seen === null ? [] : seen.pulls,
  );
};

const ended = async (tend: Tend, { tendy }: Ending): Promise<void> => {
  const keys = await tend.store.keys();
  const written = (await draftsAt(tend, keys))
    .filter((one) => one.draft.reviewer === tendy)
    .map((one) => one.key);
  const spent = [...keys.filter(isOwnedBy(tendy)), ...written];
  await Promise.all(spent.map((key) => retire(tend, key, null)));
};

export default defineToolkit({
  id: "reviewers",
  name: "Reviewers",
  jobs: [],
  needs:
    "Carried by the Gardener of a garden that reviews other people's pull requests, beside pr and github, with Review approval on its Reviewer: reviewers.setUp proposes all of it for a repository.",
  settings: [
    {
      shownOn: "page",
      job: "pullRequests",
      id: AUTO_REVIEW,
      gardenOnly: true,
      label: AUTO_REVIEW_LABEL,
      default: "off",
      control: { kind: "text", trims: true },
      refuses: (value) =>
        value === "off" ||
        (typeof value === "string" &&
          /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value))
          ? null
          : "Choose off or the GitHub owner/repository in the garden that watches it.",
      critical: {
        why: "it posts reviews of pull requests in your name. Each repository needs your yes, also where automatic reviews were on before Tend was updated",
        runs: "never",
      },
    },
    {
      shownOn: "agent",
      job: "pullRequests",
      id: OLD_AUTO_REVIEW,
      label: "Old automatic reviews",
      default: false,
      control: { kind: "toggle" },
      refuses: (value) =>
        value === false
          ? null
          : "Automatic reviews are now turned on for one repository at a time, by the person, in the garden that watches it.",
      critical: {
        why: "a machine with an older Tend still posts reviews in your name where it is on",
        runs: "never",
      },
    },
    {
      shownOn: "page",
      job: "pullRequests",
      id: checklist.LIVE,
      label: "Show live review progress on GitHub",
      default: false,
      control: { kind: "toggle" },
      refuses: refusesNothing,
      critical: {
        why: "it posts and updates a public checklist under your GitHub account",
        runs: "never",
      },
    },
    {
      shownOn: "page",
      job: "pullRequests",
      id: WATCH,
      gardenOnly: true,
      label: "Watch this repository's pull requests here",
      default: false,
      control: { kind: "toggle" },
      refuses: refusesNothing,
      critical: null,
    },
    {
      shownOn: "page",
      job: "pullRequests",
      id: GUARDIANS,
      label:
        "Guardians: a Tendy that changes the same files reviews a pull request in its own garden",
      default: "off",
      control: {
        kind: "select",
        options: GUARDING.map((value) => ({
          value,
          words: GUARDING_WORDS[value],
        })),
      },
      refuses: refusesNothing,
      critical: null,
    },
  ],
  secrets: [],
  tools: {
    setUpChoices: {
      says: "What reviewers.setUp needs the person to choose: each repository a linked machine holds, with the garden that would review it, and the ways Guardians may take a review. Ask the person once with these choices, then call reviewers.setUp with what they picked.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) =>
        choicesOf(
          tend,
          GUARDING.map((value) => ({ value, words: GUARDING_WORDS[value] })),
        ),
    },
    setUp: {
      says: "Sets up a garden in yours that reviews the pull requests other people open in one repository, from the person's choices in reviewers.setUpChoices: it starts the garden once, chooses its repository, and proposes its settings as one card for the person's Save. Asked again it does only what is still missing. Automatic reviews stay off: only the person turns them on.",
      input: {
        machine: {
          type: "string",
          description: "The machine, as reviewers.setUpChoices names it.",
        },
        repository: {
          type: "string",
          description:
            "The repository on that machine, as reviewers.setUpChoices lists it.",
        },
        guardians: {
          type: "string",
          enum: [...GUARDING],
          description: "How Guardians may take a review, as the person picked.",
        },
      },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => setUpOf(tend, input),
    },
    tearDown: {
      says: "Ends the garden reviewers.setUp made for a repository, and keeps why. What its Reviewers posted on GitHub stays. Asked when there is none, it ends nothing.",
      input: {
        repository: {
          type: "string",
          description:
            "The repository whose reviews should stop, as it was set up.",
        },
      },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => tearDownOf(tend, input.repository),
    },
    addAuthor: {
      says: "Require the person to confirm every approval for this author. Reviewers check the linked ticket and security more closely. The person or this garden's Lookout may set this rule for an author seen here.",
      input: {
        author: {
          type: "string",
          description: "The login of an author this garden has seen.",
        },
      },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => listChanged(tend, input.author, true),
    },
    removeAuthor: {
      says: `Only the person can allow routine approvals again. Ask them to choose “Allow routine approvals” for this author under “${AUTHOR_RULES}”. Risky approvals still require confirmation.`,
      input: {
        author: {
          type: "string",
          description: "The login of an author on the list.",
        },
      },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => listChanged(tend, input.author, false),
    },
    request: {
      says: "Only the person can request a review or re-review from the reviews board. Give a PR number or GitHub pull request URL for this garden’s repository.",
      input: { pr: { type: "string", description: manual.FIELD } },
      onlyReads: false,
      calledBy: "anyone",
      call: requestOf,
    },
    start: {
      says: "Starts the review of a pull request this garden is waiting to review while automatic reviews are off, for the person alone: its press is on the pull request's row of the garden's board.",
      input: { pullRequest: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: startOf,
    },
    requestChanges: {
      says: "Only the person answering the held review question can post its proposed change request for that version.",
      input: { ...HELD_INPUT, request: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) =>
        answeredByThePerson(tend, "reviewers")
          ? personPosts(tend, ONLY_THE_PERSON_POSTS, () =>
              heldAt(tend, input, input.request),
            )
          : refused("denied", ONLY_ITS_OWN_PRESS),
    },
    approve: {
      says: "Posts a held approval as it was kept, for the person alone: its press is on the board of the Reviewer that held it.",
      input: HELD_INPUT,
      onlyReads: false,
      calledBy: "anyone",
      call: personApproves,
    },
    resolveSubmission: {
      says: "Only the person can resolve an unconfirmed submission on the Reviewer’s board. Record their confirmation that it was posted, or let it be tried again despite the risk of a duplicate.",
      input: {
        pullRequest: "string",
        head: "string",
        attempt: "string",
        decision: { type: "string", enum: DECISIONS },
      },
      onlyReads: false,
      calledBy: "anyone",
      call: resolveSubmission,
    },
    postHeld: {
      says: "Posts a review held for the person as it was kept, with every finding its check did not drop, for the person alone: its press is on the board of the Reviewer that wrote it.",
      input: { pullRequest: "string", head: "string", hold: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: personPostsHeld,
    },
    progress: {
      says: checklist.PROGRESS,
      input: checklist.INPUT,
      onlyReads: false,
      calledBy: "toolkit:review-approval",
      call: recordProgress,
    },
    reviewed: {
      says: "Receives the review of a Reviewer this toolkit assigned, inside its review.post, and posts it on the pull request once this garden's checks pass: findings are each checked against the lines they cite first, and an approval may be held for the person.",
      input: {
        key: "string",
        change: { type: "schema", schema: { type: "object" } },
        round: "number",
        review: { type: "schema", schema: { type: "object" } },
      },
      onlyReads: false,
      calledBy: "toolkit:review",
      call: reviewedOf,
    },
    finishCheck: {
      says: "The assigned reviewer's listener checks whether the draft is ready to post.",
      input: {},
      onlyReads: false,
      calledBy: "toolkit:review-approval",
      call: finishCheck,
    },
    hold: {
      says: 'Holds your approval of the commit your checkout stands at for the person, by your skill post-or-hold: the reasons that apply, and each risk with what prevents it. Then leave "approve" with review.post; it is kept, not posted.',
      input: HOLD_INPUT,
      onlyReads: false,
      calledBy: "toolkit:review-approval",
      call: holdOf,
    },
    checked: {
      ...receiverTool(
        "Keeps verdicts on a review draft from reading.answer.",
        NOTHING_TO_CHECK,
        checked,
      ),
      calledBy: "toolkit:reading",
    },
  },
  listens: [
    { id: "look", every: LOOK_MS, when: dueLook, then: lookThen },
    {
      id: "take",
      every: TAKE_MS,
      when: async (tend) => watcherOf(tend),
      then: takeThen,
    },
  ],
  words: {},
  publishes: {
    manual: { shape: "list", every: BOARD_MS, params: [], read: manual.form },
    pulls: {
      shape: "list",
      every: BOARD_MS,
      params: [],
      read: async (tend) => pullsOf(tend),
    },
    authors: { shape: "list", every: BOARD_MS, params: [], read: authorsRead },
    held: { shape: "list", every: BOARD_MS, params: [], read: heldRead },
  },
  base: false,
  supervises: null,
  skills: [],
  components: {
    desk: {
      params: [],
      regions: [
        {
          id: "manual",
          title: manual.TITLE,
          component: "bound-list",
          source: own("reviewers.manual"),
        },
        {
          id: "pulls",
          title: "Pull requests",
          component: "bound-list",
          source: own("reviewers.pulls"),
        },
        {
          id: "authors",
          title: AUTHOR_RULES,
          component: "bound-list",
          source: own("reviewers.authors"),
        },
        {
          id: "canvas",
          title: null,
          component: "canvas",
          source: own("garden.canvas"),
        },
        ...BOARD_CALL_REGIONS,
        {
          id: "conversation",
          title: null,
          component: "conversation",
          source: own("garden.conversation"),
        },
      ],
      template: DESK,
    },
    review: {
      params: [],
      regions: [
        {
          id: "held",
          title: "Your decision",
          component: "bound-list",
          source: own("reviewers.held"),
        },
        {
          id: "canvas",
          title: null,
          component: "canvas",
          source: own("garden.canvas"),
        },
        ...BOARD_CALL_REGIONS,
        {
          id: "conversation",
          title: null,
          component: "conversation",
          source: own("garden.conversation"),
        },
      ],
      template: REVIEW,
    },
  },
  results: [],
  ended,
});
